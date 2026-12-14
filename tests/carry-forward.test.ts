/**
 * Tests for review carry-over between assessments (lib/agents/carry-forward.ts; ROADMAP M3.2, portfolio step 3).
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { carryForward, findingKey, sameRecommendation } from "../lib/agents/carry-forward";
import type { Action, Finding, Recommendation } from "../lib/types";
import { buildSampleContext, runRulesPipeline } from "../scripts/eval-rules";

const F = (id: string, run: string, check_ids: string[], o: Partial<Finding> = {}): Finding => ({
  id, run_id: run, dataset_id: "d", agent: "integration", title: `t-${id}`, description: "", finding_type: "verified_error", severity: "high",
  confidence: 1, evidence: [], check_ids, affected_skus: ["PF-1"], recommendation: "", status: "open", launch_blocker: false, priority_rank: null,
  guardrail_notes: [], created_at: "2026-12-10T00:00:00Z", ...o,
});
const R = (id: string, finding: Finding, o: Partial<Recommendation> = {}): Recommendation => ({
  id, finding_id: finding.id, run_id: finding.run_id, dataset_id: "d", action_type: "update_field", summary: "copy ERP value",
  proposed_change: { system: "PIM", sku: "PF-1", field: "weight_kg", current_value: "1.2", proposed_value: "1.5", source_ref: "ERP:M1" },
  status: "pending", reviewer: null, review_note: null, reviewed_at: null, created_at: "2026-12-10T00:00:00Z", ...o,
});
const A = (id: string, rec: Recommendation, o: Partial<Action> = {}): Action => ({
  id, recommendation_id: rec.id, finding_id: rec.finding_id, dataset_id: "d", title: "t", owner: "Data steward", due_date: null, status: "todo",
  resolution_note: null, change_applied: false, created_at: "2026-12-10T00:00:00Z", updated_at: "2026-12-10T00:00:00Z", ...o,
});
const approved = { status: "approved" as const, reviewer: "Product Lead (demo)", review_note: "ok", reviewed_at: "2026-12-11T09:00:00Z" };
const rejected = { status: "rejected" as const, reviewer: "Product Lead (demo)", review_note: "ERP is wrong", reviewed_at: "2026-12-11T09:00:00Z" };

test("1. findings match on agent plus the set of check_ids; without check_ids, on agent + exact title + SKUs", () => {
  const k = (o: Partial<Finding>) => findingKey({ agent: "integration", check_ids: [], title: "", affected_skus: [], ...o });
  assert.equal(k({ check_ids: ["b", "a", "a"], title: "anything" }), "integration|a,b");
  assert.equal(k({ check_ids: ["a", "b"], title: "x" }), k({ check_ids: ["b", "a"], title: "y" }), "with check_ids the title does not matter");
  assert.notEqual(k({ check_ids: ["a"] }), k({ agent: "risk", check_ids: ["a"] }));
  // Fallback for findings without check_ids (the risk agent's supplier risks)
  const sup = { agent: "risk" as const, title: "High-risk supplier S supplies 2 product(s)" };
  assert.equal(k({ ...sup, affected_skus: ["PF-2", "PF-1"] }), k({ ...sup, affected_skus: ["PF-1", "PF-2"] }));
  assert.notEqual(k({ ...sup, affected_skus: ["PF-1"] }), k({ ...sup, affected_skus: ["PF-1", "PF-2"] }), "different products: no match");
  assert.notEqual(k({ ...sup, affected_skus: ["PF-1"] }), k({ ...sup, title: "High-risk supplier T supplies 2 product(s)", affected_skus: ["PF-1"] }));
  assert.equal(k({ title: "no ids, no SKUs" }), null);
  assert.equal(k({ title: "  ", affected_skus: ["PF-1"] }), null);
});

test("2. an approval carries over, the finding stays in review, and its action is re-linked to the new finding", () => {
  const pf = F("p1", "run1", ["INT.mismatch:PF-1:weight_kg"], { status: "in_review" });
  const pr = R("pr1", pf, approved);
  const act = A("a1", pr);
  const nf = F("n1", "run2", ["INT.mismatch:PF-1:weight_kg"]);
  const nr = R("nr1", nf);
  const out = carryForward({ findings: [pf], recommendations: [pr], actions: [act] }, { findings: [nf], recommendations: [nr] });
  assert.equal(out.matched, 1);
  assert.equal(out.findings[0].status, "in_review");
  assert.deepEqual({ ...out.recommendations[0] }, { ...nr, ...approved });
  assert.deepEqual(out.actionRelinks, [{ action_id: "a1", from_finding_id: "p1", to_finding_id: "n1", from_recommendation_id: "pr1", to_recommendation_id: "nr1" }]);
  assert.deepEqual(out.links, [{ from_finding_id: "p1", to_finding_id: "n1", status: "in_review", decision: "approved" }]);
});

test("3. a rejection carries over; the finding stays open and no action is re-linked", () => {
  const pf = F("p1", "run1", ["X"]);
  const pr = R("pr1", pf, rejected);
  const nf = F("n1", "run2", ["X"]);
  const out = carryForward({ findings: [pf], recommendations: [pr], actions: [] }, { findings: [nf], recommendations: [R("nr1", nf)] });
  assert.equal(out.recommendations[0].status, "rejected");
  assert.equal(out.recommendations[0].review_note, "ERP is wrong");
  assert.equal(out.findings[0].status, "open");
  assert.deepEqual(out.actionRelinks, []);
});

test("4. dismissed and resolved statuses carry over, also without a decision", () => {
  const prev = [F("p1", "run1", ["A"], { status: "dismissed" }), F("p2", "run1", ["B"], { status: "resolved" })];
  const next = [F("n1", "run2", ["A"]), F("n2", "run2", ["B"])];
  const out = carryForward(
    { findings: prev, recommendations: prev.map((f, i) => R(`pr${i}`, f)), actions: [] },
    { findings: next, recommendations: next.map((f, i) => R(`nr${i}`, f)) },
  );
  assert.deepEqual(out.findings.map((f) => f.status), ["dismissed", "resolved"]);
  assert.ok(out.recommendations.every((r) => r.status === "pending"));
});

test("5. a resolved finding keeps its closed action, re-linked to the new finding", () => {
  const pf = F("p1", "run1", ["X"], { status: "resolved" });
  const pr = R("pr1", pf, approved);
  const act = A("a1", pr, { status: "done", resolution_note: "evidence requested" });
  const nf = F("n1", "run2", ["X"]);
  const out = carryForward({ findings: [pf], recommendations: [pr], actions: [act] }, { findings: [nf], recommendations: [R("nr1", nf)] });
  assert.equal(out.findings[0].status, "resolved");
  assert.equal(out.actionRelinks.length, 1);
});

test("6. a changed recommendation needs a fresh decision: nothing carried, action stays on the old finding", () => {
  const pf = F("p1", "run1", ["X"], { status: "in_review" });
  const pr = R("pr1", pf, approved);
  const nf = F("n1", "run2", ["X"]);
  const changed = R("nr1", nf, { proposed_change: { ...pr.proposed_change!, current_value: "1.3" } });
  const out = carryForward({ findings: [pf], recommendations: [pr], actions: [A("a1", pr)] }, { findings: [nf], recommendations: [changed] });
  assert.equal(sameRecommendation(pr, changed), false);
  assert.equal(out.recommendations[0].status, "pending");
  assert.equal(out.findings[0].status, "open", "in review came from the approval, which did not carry");
  assert.deepEqual(out.actionRelinks, []);
  assert.equal(sameRecommendation(pr, R("x", nf, { action_type: "investigate" })), false);
});

test("7. unmatched findings are left alone: old ones are reported, new ones stay open and pending", () => {
  const gone = F("p1", "run1", ["FIXED"], { status: "in_review" });
  const noIds = F("p2", "run1", [], { status: "dismissed" });
  const prev = [gone, noIds];
  const next = [F("n1", "run2", ["NEW"]), F("n2", "run2", [])];
  const nextRecs = next.map((f, i) => R(`nr${i}`, f));
  const out = carryForward({ findings: prev, recommendations: [R("pr1", gone, approved), R("pr2", noIds)], actions: [A("a1", R("pr1", gone, approved))] }, { findings: next, recommendations: nextRecs });
  assert.equal(out.matched, 0);
  assert.deepEqual(out.unmatchedPrevious, ["p1", "p2"]);
  assert.deepEqual(out.findings, next);
  assert.deepEqual(out.recommendations, nextRecs);
  assert.deepEqual(out.actionRelinks, []);
});

test("8. no duplicates: same rows out as in, ambiguous keys skipped, inputs not modified", () => {
  const prev = [F("p1", "run1", ["DUP"], { status: "dismissed" }), F("p2", "run1", ["DUP"], { status: "resolved" }), F("p3", "run1", ["U"], { status: "dismissed" })];
  const next = [F("n1", "run2", ["DUP"]), F("n2", "run2", ["U"])];
  const nextRecs = next.map((f, i) => R(`nr${i}`, f));
  const snapshot = JSON.stringify({ prev, next, nextRecs });
  const out = carryForward({ findings: prev, recommendations: [], actions: [] }, { findings: next, recommendations: nextRecs });
  assert.deepEqual(out.ambiguousKeys, ["integration|DUP"]);
  assert.deepEqual(out.findings.map((f) => [f.id, f.status]), [["n1", "open"], ["n2", "dismissed"]]);
  assert.deepEqual(out.recommendations.map((r) => r.id), ["nr0", "nr1"]);
  assert.equal(JSON.stringify({ prev, next, nextRecs }), snapshot);
});

test("9. on the real sample, every rules-mode finding is matched one-to-one between two runs", () => {
  const toRows = (run: string) => {
    const p = runRulesPipeline(buildSampleContext());
    const findings = p.findings.map((f) => F(`${run}-${f.id}`, run, f.check_ids, { agent: f.agent as Finding["agent"], title: f.title }));
    const recommendations = p.findings.map((f, i) => {
      const pc = f.recommendation.proposed_change;
      return R(`${run}-rec-${f.id}`, findings[i], { action_type: f.recommendation.action_type, proposed_change: pc ? { system: "PIM", sku: pc.sku, field: pc.field, current_value: null, proposed_value: pc.proposed_value, source_ref: pc.source_ref } : null });
    });
    return { findings, recommendations };
  };
  const r1 = toRows("run1");
  const r2 = toRows("run2");
  // Decide everything in run 1: approve even, reject odd, and dismiss every third finding.
  r1.recommendations = r1.recommendations.map((r, i) => ({ ...r, ...(i % 2 ? rejected : approved) }));
  r1.findings = r1.findings.map((f, i) => ({ ...f, status: i % 3 === 0 ? "dismissed" : i % 2 ? "open" : "in_review" }));
  const actions = r1.recommendations.filter((r) => r.status === "approved").map((r, i) => A(`a${i}`, r));
  const out = carryForward({ ...r1, actions }, r2);
  assert.ok(r1.findings.length >= 60);
  assert.deepEqual(out.ambiguousKeys, []);
  assert.equal(out.matched, r1.findings.length);
  assert.deepEqual(out.unmatchedPrevious, []);
  assert.deepEqual(out.recommendations.map((r) => r.status), r1.recommendations.map((r) => r.status));
  assert.deepEqual(out.findings.map((f) => f.status), r1.findings.map((f) => f.status));
  assert.equal(out.actionRelinks.length, actions.length);
  assert.equal(new Set(out.actionRelinks.map((r) => r.action_id)).size, actions.length, "each action re-linked once");
});

test("10. the orchestrator saves the carried rows and re-links actions after the previous completed run", () => {
  const src = readFileSync(path.join(process.cwd(), "lib", "agents", "orchestrator.ts"), "utf8");
  assert.match(src, /r\.id !== runId && \(r\.status === "completed" \|\| r\.status === "completed_with_errors"\)/);
  assert.match(src, /const rows = carried\?\.findings \?\? findingRows;/);
  assert.match(src, /store\.insert\("findings", rows\)/);
  assert.match(src, /store\.insert\("recommendations", carried\?\.recommendations \?\? recs\)/);
  assert.match(src, /store\.update\("actions", r\.action_id, \{ finding_id: r\.to_finding_id, recommendation_id: r\.to_recommendation_id/);
  assert.equal((src.match(/store\.insert\("findings"/g) ?? []).length, 1, "findings are inserted once per run");
  assert.doesNotMatch(src, /store\.insert\("actions"/, "the orchestrator never creates actions");
  assert.doesNotMatch(src, /deleteWhere/, "nothing from earlier runs is deleted");
});
