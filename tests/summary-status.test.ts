/**
 * Regression tests: the Product Manager summary and the dashboard use the same
 * status-aware counts (step 3 fix). Open and in-review findings count;
 * dismissed and resolved findings stay in the data but are not counted.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { activeForSynthesis, isActiveStatus } from "../lib/agents/carry-forward";
import { validateFindings, validateRisk } from "../lib/agents/guardrails";
import { runPrechecks } from "../lib/agents/prechecks";
import { signalToFinding } from "../lib/agents/specialists";
import { pmRules, riskRules, type IdFinding } from "../lib/agents/synthesis";
import { scoreProducts } from "../lib/scoring";
import type { Finding, RiskOutput } from "../lib/types";
import { buildSampleContext } from "../scripts/eval-rules";

/** One rules-mode assessment of the sample (the orchestrator's rules path, without the store). */
function sampleRun() {
  const ctx = buildSampleContext();
  const pre = runPrechecks(ctx);
  const signalMap = new Map(pre.signals.map((s) => [s.check_id, s]));
  const phaseA: IdFinding[] = [];
  for (const agent of ["data_quality", "compliance", "integration"] as const) {
    validateFindings(pre.signals.filter((s) => s.domain === agent).map(signalToFinding), ctx, signalMap).findings.forEach((f, i) => phaseA.push({ ...f, id: `${agent}-${i + 1}`, agent }));
  }
  const out = riskRules(ctx, phaseA);
  const vr = validateRisk(out, phaseA);
  const extra = validateFindings(out.additional_findings, ctx, signalMap).findings.map((f, i) => ({ ...f, finding_type: "potential_risk" as const, id: `risk-${i + 1}`, agent: "risk" }));
  const all: IdFinding[] = [...phaseA, ...extra];
  const risk: RiskOutput = { ranking: vr.ranking, summary: out.summary };
  const rankBy = new Map(vr.ranking.map((r) => [r.finding_id, r]));
  const rows = (status: Record<string, Finding["status"]> = {}) =>
    all.map((f) => ({ id: f.id, severity: f.severity, affected_skus: f.affected_skus, launch_blocker: rankBy.get(f.id)?.launch_blocker ?? false, status: status[f.id] ?? ("open" as const) }));
  /** What the orchestrator now does: status-aware scores, synthesis over active findings only. */
  const assess = (status: Record<string, Finding["status"]> = {}) => {
    const r = rows(status);
    const scores = scoreProducts(ctx.products.map((p) => p.sku), r);
    const view = activeForSynthesis(all, r, risk);
    return { scores, view, pm: pmRules(ctx, view.active, view.risk, scores, pre.quality, view.excluded) };
  };
  // A launch blocker that is the only blocker on its product, so closing it changes that product's status.
  const blockers = vr.ranking.filter((x) => x.launch_blocker).map((x) => all.find((f) => f.id === x.finding_id)!);
  const sole = blockers.filter((b) => b.affected_skus.length === 1 && blockers.filter((o) => o.affected_skus.includes(b.affected_skus[0])).length === 1);
  return { ctx, all, risk, blockers, sole, assess };
}
const headlineOf = (scores: { status: string }[]) => {
  const n = (s: string) => scores.filter((x) => x.status === s).length;
  return `${n("blocked")} of ${scores.length} products blocked, ${n("at_risk")} at risk, ${n("ready")} ready`;
};

test("1. activeForSynthesis keeps open and in-review findings, leaves out dismissed and resolved, and filters the ranking", () => {
  const findings = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }];
  const statuses = [{ id: "a", status: "open" as const }, { id: "b", status: "in_review" as const }, { id: "c", status: "dismissed" as const }, { id: "d", status: "resolved" as const }];
  const risk: RiskOutput = { summary: "s", ranking: ["a", "b", "c", "d", "e"].map((id, i) => ({ finding_id: id, rank: i + 1, launch_blocker: true, launch_impact: "x", rationale: "y" })) } as RiskOutput;
  const v = activeForSynthesis(findings, statuses, risk);
  assert.deepEqual(v.active.map((f) => f.id), ["a", "b", "e"], "a finding without a status row counts as open");
  assert.deepEqual(v.risk.ranking.map((r) => r.finding_id), ["a", "b", "e"]);
  assert.deepEqual(v.excluded, { dismissed: 1, resolved: 1 });
  assert.equal(risk.ranking.length, 5, "the input ranking is not modified");
  assert.deepEqual(["open", "in_review", "dismissed", "resolved"].map((s) => isActiveStatus(s as Finding["status"])), [true, true, false, false]);
});

test("2. with no review yet, the summary is unchanged from before the fix", () => {
  const { all, risk, assess } = sampleRun();
  const { pm, scores } = assess();
  const blockers = risk.ranking.filter((r) => r.launch_blocker).length;
  assert.ok(pm.executive_summary.includes(`produced ${all.length} findings, of which ${blockers} are launch blockers.`));
  assert.doesNotMatch(pm.executive_summary, /not counted/);
  assert.equal(pm.headline, headlineOf(scores));
});

test("3. dismissed and resolved blockers are not counted in the headline, the blocker count or the top blockers", () => {
  const { all, risk, sole, assess } = sampleRun();
  assert.ok(sole.length >= 2, "the sample has products with a single blocker");
  const [dismissed, resolved] = sole;
  const open = assess();
  const { pm, scores, view } = assess({ [dismissed.id]: "dismissed", [resolved.id]: "resolved" });
  // Same counts as the dashboard's live calculation (scoreProducts over current statuses)
  assert.equal(pm.headline, headlineOf(scores));
  assert.notEqual(pm.headline, open.pm.headline, "closing two sole blockers changes the headline");
  assert.equal(scores.filter((s) => s.status === "blocked").length, open.scores.filter((s) => s.status === "blocked").length - 2);
  const totalBlockers = risk.ranking.filter((r) => r.launch_blocker).length;
  assert.ok(pm.executive_summary.includes(`produced ${all.length} findings; 1 dismissed and 1 resolved in earlier reviews are not counted, leaving ${all.length - 2} open, of which ${totalBlockers - 2} are launch blockers.`));
  for (const id of [dismissed.id, resolved.id]) {
    assert.ok(!pm.top_blockers.some((b) => b.finding_id === id), `${id} listed as a top blocker`);
    assert.ok(!pm.decisions_needed.some((d) => d.finding_ids.includes(id)), `${id} referenced by a decision`);
    assert.ok(!pm.open_questions.some((q) => q.finding_ids.includes(id)), `${id} referenced by an open question`);
  }
  assert.ok(pm.top_blockers.every((b) => view.activeIds.has(b.finding_id)));
});

test("4. in-review findings still count as open, exactly like open ones", () => {
  const { sole, assess } = sampleRun();
  const open = assess();
  const reviewed = assess({ [sole[0].id]: "in_review", [sole[1].id]: "in_review" });
  assert.equal(reviewed.pm.headline, open.pm.headline);
  assert.deepEqual(reviewed.scores, open.scores);
  assert.equal(reviewed.pm.executive_summary, open.pm.executive_summary);
  assert.deepEqual(reviewed.pm.top_blockers, open.pm.top_blockers);
});

test("5. the orchestrator scores carried rows and gives the synthesis only active findings; the dashboard filters top blockers", () => {
  const orch = readFileSync(path.join(process.cwd(), "lib", "agents", "orchestrator.ts"), "utf8");
  assert.match(orch, /scoreProducts\(ctx\.products\.map\(\(p\) => p\.sku\), rows\)/);
  assert.match(orch, /const view = activeForSynthesis\(all, rows, risk\)/);
  assert.match(orch, /pmRules\(ctx, view\.active, view\.risk, productScores, pre\.quality, view\.excluded\)/);
  assert.match(orch, /pmUserPrompt\(ctx, view\.active, view\.risk, productScores, pre\.quality\)/);
  assert.match(orch, /validatePM\(res\.data, view\.activeIds, productScores\)/);
  assert.ok(orch.indexOf("const rows = carried?.findings") < orch.indexOf("scoreProducts("), "carry-over is applied before scoring");
  assert.match(orch, /risk: RiskOutput = \{ ranking: riskResult\.ranking/, "the stored risk ranking is the full detection result");
  const page = readFileSync(path.join(process.cwd(), "app", "page.tsx"), "utf8");
  assert.match(page, /const topBlockers = \(a\?\.top_blockers \?\? \[\]\)\.filter\(\(b\) => \{ const f = fById\.get\(b\.finding_id\); return !!f && isActiveStatus\(f\.status\); \}\)/);
  assert.match(page, /\{summaryStale && <p/);
});
