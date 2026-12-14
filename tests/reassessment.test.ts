/**
 * End-to-end reassessment test (ROADMAP M3.2, portfolio step 3).
 *
 * Runs the real orchestrator twice in rules mode on the synthetic sample, with
 * the review in between done through the app's real API route handlers (called
 * as functions; no server is started). Uses the local JSON store in a fresh
 * folder in the operating system's temp directory: the project's own .data/
 * folder is never touched, and no API key or network is used.
 * Run: npm test
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findingKey } from "../lib/agents/carry-forward";
import { scoreProducts } from "../lib/scoring";
import type { Action, AgentRun, AuditEntry, Finding, Recommendation } from "../lib/types";

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"] as const;
const REVIEWER = "Test Reviewer";
const call = (handler: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>, id: string, body: unknown) =>
  handler(new Request("http://localhost/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

describe("reassessment keeps review decisions (temporary local store, rules mode)", () => {
  const projectRoot = process.cwd();
  const projectDb = path.join(projectRoot, ".data", "db.json");
  const snapshot = () => (existsSync(projectDb) ? readFileSync(projectDb, "utf8") : null);
  let projectDbBefore: string | null;
  let tmp: string;
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
  type Db = { findings: Finding[]; recommendations: Recommendation[]; actions: Action[]; audit_log: AuditEntry[]; agent_runs: AgentRun[] };
  const db = (): Db => JSON.parse(readFileSync(path.join(tmp, ".data", "db.json"), "utf8"));

  before(() => {
    projectDbBefore = snapshot();
    for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    tmp = mkdtempSync(path.join(tmpdir(), "productflow-reassess-"));
    process.chdir(tmp);
  });

  after(() => {
    process.chdir(projectRoot);
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    rmSync(tmp, { recursive: true, force: true });
    for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; }
  });

  test("1. decisions, statuses and action links survive a second assessment; history is kept; nothing is duplicated", async () => {
    const sample = JSON.parse(readFileSync(path.join(projectRoot, "data", "sample-dataset.json"), "utf8"));
    const { createDataset } = await import("../lib/import");
    const { createRun, executeRun } = await import("../lib/agents/orchestrator");
    const { POST: review } = await import("../app/api/recommendations/[id]/route");
    const { PATCH: setFinding } = await import("../app/api/findings/[id]/route");
    const { PATCH: setAction } = await import("../app/api/actions/[id]/route");
    const { POST: applyChange } = await import("../app/api/actions/[id]/apply/route");

    const { dataset } = await createDataset(sample.name, sample.description, "sample", { products: sample.products, erp_records: sample.erp_records, suppliers: sample.suppliers, evidence: sample.evidence });
    assert.ok(dataset);

    // ---- Run 1
    const run1 = await createRun(dataset.id, "rules");
    await executeRun(run1.id);
    const d1 = db();
    assert.equal(d1.agent_runs.find((r) => r.id === run1.id)?.status, "completed");
    const f1 = d1.findings.filter((f) => f.run_id === run1.id);
    const r1 = d1.recommendations.filter((r) => r.run_id === run1.id);
    assert.ok(f1.length >= 60);
    assert.ok(!d1.audit_log.some((a) => a.event === "review_carried_forward"), "nothing to carry on the first run");

    // ---- Review between runs, through the real routes
    const corrections = r1.filter((r) => r.proposed_change);
    const others = r1.filter((r) => !r.proposed_change && f1.find((f) => f.id === r.finding_id)?.agent !== "risk");
    const [toApply, toKeep] = corrections;
    // Dismiss a launch blocker, so the summary check below is meaningful
    const toDismissRec = others.find((r) => f1.find((f) => f.id === r.finding_id)!.launch_blocker)!;
    const [toReject, toClose] = others.filter((r) => r !== toDismissRec);
    assert.ok(toApply && toKeep && toReject && toClose && toDismissRec);

    for (const r of [toApply, toKeep, toClose]) assert.equal((await call(review, r.id, { decision: "approve", reviewer: REVIEWER, owner: "Data steward" })).status, 200);
    assert.equal((await call(review, toReject.id, { decision: "reject", reviewer: REVIEWER, note: "Not a real problem" })).status, 200);
    assert.equal((await call(setFinding, toDismissRec.finding_id, { status: "dismissed", actor: REVIEWER })).status, 200);
    const actionFor = (recId: string) => db().actions.find((a) => a.recommendation_id === recId)!;
    const aApply = actionFor(toApply.id), aKeep = actionFor(toKeep.id), aClose = actionFor(toClose.id);
    assert.equal((await call(applyChange, aApply.id, { actor: REVIEWER })).status, 200);
    assert.equal((await call(setAction, aClose.id, { actor: REVIEWER, status: "done", resolution_note: "Evidence requested from supplier" })).status, 200);
    const before2 = db();
    const run1Rows = JSON.stringify({ f: before2.findings.filter((f) => f.run_id === run1.id), r: before2.recommendations.filter((r) => r.run_id === run1.id) });

    // ---- Run 2
    const run2 = await createRun(dataset.id, "rules");
    await executeRun(run2.id);
    const d2 = db();
    assert.equal(d2.agent_runs.find((r) => r.id === run2.id)?.status, "completed");
    const f2 = d2.findings.filter((f) => f.run_id === run2.id);
    const r2 = d2.recommendations.filter((r) => r.run_id === run2.id);
    const succ = (f: Finding) => f2.find((x) => findingKey(x) === findingKey(f));
    const recOf = (f: Finding | undefined) => r2.find((r) => r.finding_id === f?.id);
    const old = (id: string) => f1.find((f) => f.id === id)!;

    // Approval kept, finding still in review, action re-linked to the new finding and recommendation
    const kept = succ(old(toKeep.finding_id));
    assert.ok(kept);
    assert.equal(kept.status, "in_review");
    assert.equal(recOf(kept)?.status, "approved");
    assert.equal(recOf(kept)?.reviewer, REVIEWER);
    const aKeep2 = d2.actions.find((a) => a.id === aKeep.id)!;
    assert.deepEqual([aKeep2.finding_id, aKeep2.recommendation_id], [kept.id, recOf(kept)!.id]);

    // Rejection kept; the finding stays open
    const rej = succ(old(toReject.finding_id));
    assert.equal(recOf(rej)?.status, "rejected");
    assert.equal(recOf(rej)?.review_note, "Not a real problem");
    assert.equal(rej?.status, "open");

    // Dismissed and resolved statuses kept; the closed action follows its finding
    const dismissed = succ(old(toDismissRec.finding_id));
    assert.equal(dismissed?.status, "dismissed");
    assert.equal(dismissed?.launch_blocker, true, "the dismissed blocker stays in the detection results");
    const closed = succ(old(toClose.finding_id));
    assert.equal(closed?.status, "resolved");
    assert.equal(d2.actions.find((a) => a.id === aClose.id)?.finding_id, closed?.id);

    // The stored scores and the Product Manager summary use the same status-aware counts as the dashboard
    const runRow = d2.agent_runs.find((r) => r.id === run2.id)!;
    const live = scoreProducts(runRow.scores!.products.map((p) => p.sku), f2);
    assert.deepEqual(runRow.scores!.products, live);
    const n = (s: string) => live.filter((x) => x.status === s).length;
    assert.equal(runRow.assessment!.headline, `${n("blocked")} of ${live.length} products blocked, ${n("at_risk")} at risk, ${n("ready")} ready`);
    assert.match(runRow.assessment!.executive_summary, /1 dismissed and 1 resolved in earlier reviews are not counted/);
    const closedIds = new Set(f2.filter((f) => f.status === "dismissed" || f.status === "resolved").map((f) => f.id));
    assert.ok(runRow.assessment!.top_blockers.every((b) => !closedIds.has(b.finding_id)), "no dismissed or resolved finding is a top blocker");
    assert.ok(runRow.risk!.ranking.some((r) => r.finding_id === dismissed!.id), "the full risk ranking is kept");

    // The applied correction fixed the data: no successor, and its action stays on the historical finding
    assert.equal(succ(old(toApply.finding_id)), undefined);
    const aApply2 = d2.actions.find((a) => a.id === aApply.id)!;
    assert.deepEqual([aApply2.finding_id, aApply2.recommendation_id, aApply2.change_applied], [toApply.finding_id, toApply.id, true]);

    // Run 1 rows unchanged, nothing duplicated, no new actions
    assert.equal(JSON.stringify({ f: d2.findings.filter((f) => f.run_id === run1.id), r: d2.recommendations.filter((r) => r.run_id === run1.id) }), run1Rows);
    assert.equal(d2.actions.length, 3);
    assert.equal(new Set(f2.map((f) => f.id)).size, f2.length);
    assert.equal(r2.length, f2.length);
    assert.equal(new Set(r2.map((r) => r.finding_id)).size, r2.length, "one recommendation per finding");
    assert.equal(f2.length, f1.length - 1, "only the fixed finding is gone");
    assert.equal(r2.filter((r) => r.status === "pending").length, f2.length - 3, "only undecided recommendations are pending");

    // Audit trail
    const carried = d2.audit_log.find((a) => a.event === "review_carried_forward" && a.entity_id === run2.id);
    assert.equal(carried?.detail.from_run_id, run1.id);
    assert.equal(carried?.detail.matched, f2.length);
    assert.equal(carried?.detail.actions_relinked, 2);
    assert.equal(carried?.detail.unmatched_previous, 1);
    assert.equal(d2.audit_log.filter((a) => a.event === "relinked").length, 2);
  });

  test("2. the project's own .data/ folder was not touched", () => {
    assert.equal(snapshot(), projectDbBefore);
  });
});
