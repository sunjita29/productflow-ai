/**
 * Tests for the offline rules-mode evaluation (lib/eval/score.ts, scripts/eval-rules.ts; ROADMAP M3.3 part 1).
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  baselineHolds, EVAL_DATE, EXCEPTIONS, MATCHER_SELF_CHECKS, matches, pct, REVIEWED_EXTRAS, runMatcherSelfChecks, scoreFindings, SIGNAL_CODE,
  type Defect, type FindingLike, type SignalLike,
} from "../lib/eval/score";
import { evaluate, renderReport, REPORT_PATH, runEvalCli } from "../scripts/eval-rules";

const ROOT = process.cwd();
const sig = (o: Partial<SignalLike>): SignalLike => ({ check_id: "X", code: "missing_field", sku: "PF-1", field: "gtin", refs: [], ...o });
const fnd = (o: Partial<FindingLike>): FindingLike => ({ agent: "data_quality", title: "t", check_ids: ["X"], finding_type: "missing_information", severity: "high", ...o });
const def = (o: Partial<Defect>): Defect => ({ sku: "PF-1", system: "PIM", field: "gtin", defect: "missing_gtin", ...o });

test("1. matcher: a warning about another field or of another type on the same product does not match", () => {
  const d = def({});
  assert.equal(matches(d, sig({})), true);
  assert.equal(matches(d, sig({ field: "description" })), false);
  assert.equal(matches(d, sig({ code: "invalid_gtin_format" })), false);
  assert.equal(matches(d, sig({ sku: "PF-2" })), false);
});

test("2. matcher: an orphan ERP warning matches only the ERP record whose own sku field holds the planted SKU", () => {
  const d = def({ sku: "PF-1099", system: "ERP", field: "record", defect: "orphan_erp_record" });
  const orphan = (sku: string) => sig({ check_id: "INT.orphan_erp:MAT-1:record", code: "orphan_erp_record", sku: null, field: null, refs: [{ record_ref: "ERP:MAT-1", field: "sku", observed_value: sku }] });
  assert.equal(matches(d, orphan("PF-1099")), true);
  assert.equal(matches(d, orphan("PF-1098")), false);
});

test("3. matcher: a missing-in-ERP warning for another SKU does not match", () => {
  const d = def({ sku: "PF-1007", system: "ERP", field: "record", defect: "missing_in_erp" });
  const s = (sku: string) => sig({ check_id: `INT.missing_in_erp:${sku}:record`, code: "missing_in_erp", sku, field: null });
  assert.equal(matches(d, s("PF-1007")), true);
  assert.equal(matches(d, s("PF-1001")), false);
});

test("4. one finding can satisfy at most one planted defect", () => {
  const r = scoreFindings([def({}), def({})], [sig({})], [fnd({})]);
  assert.equal(r.independent, 2);
  assert.equal(r.detected, 1);
  assert.equal(r.missed.length, 1);
  assert.equal(r.matched, 1);
});

test("5. only specialist findings that cite a matching warning count; risk-step findings are out of scope", () => {
  const r = scoreFindings([def({})], [sig({})], [fnd({ agent: "risk" }), fnd({ check_ids: ["UNKNOWN"] })]);
  assert.equal(r.detected, 0);
  assert.equal(r.scored, 1);
  assert.deepEqual(r.outOfScope, [{ agent: "risk", title: "t" }]);
  assert.deepEqual(r.unexplained, [{ check_ids: ["UNKNOWN"], title: "t" }]);
});

test("6. an unmatched, unreviewed finding is unexplained and breaks the baseline; a listed reviewed extra that is not produced is stale", () => {
  const r = scoreFindings([def({})], [sig({}), sig({ check_id: "Y", field: "brand" })], [fnd({}), fnd({ check_ids: ["Y"] })]);
  assert.equal(r.detected, 1);
  assert.equal(r.unexplained.length, 1);
  assert.deepEqual(r.staleReviewedExtras, REVIEWED_EXTRAS.map((x) => x.check_id));
  assert.equal(baselineHolds(r), false);
});

test("7. percentages: one decimal, n/a for an empty denominator", () => {
  assert.equal(pct(59, 59), "100.0%");
  assert.equal(pct(59, 60), "98.3%");
  assert.equal(pct(1, 3), "33.3%");
  assert.equal(pct(0, 0), "n/a");
});

test("8. sample baseline: 59/59 detected, PF-1012 as documented, 59/60 matched, 1 reviewed extra, 0 unexplained", () => {
  const { pipeline: p, result: r } = evaluate();
  assert.equal(r.evalDate, EVAL_DATE);
  assert.equal(r.planted, 60);
  assert.equal(r.independent, 59);
  assert.equal(r.detected, 59);
  assert.deepEqual(r.missed, []);
  assert.deepEqual(r.exceptions.map((e) => [e.defect.sku, e.defect.field, e.defect.defect, e.status]), [["PF-1012", "FOOD_CONTACT", "evidence_pending_review", "superseded as documented"]]);
  assert.equal(r.scored, 60);
  assert.equal(r.matched, 59);
  assert.deepEqual(r.reviewedExtras.map((x) => x.check_id), ["INT.mismatch:PF-1022:hs_code"]);
  assert.deepEqual(r.unexplained, []);
  assert.deepEqual(r.staleReviewedExtras, []);
  assert.deepEqual(r.unknownLabels, []);
  assert.equal(r.outOfScope.length, 2);
  assert.ok(r.outOfScope.every((x) => x.agent === "risk"));
  assert.equal(p.signals.length, 60);
  assert.equal(p.validatorNotes, 0);
  assert.equal(p.uncovered, 0);
  assert.equal(baselineHolds(r), true);
});

test("9. the matcher copy agrees with scripts/test-guardrails.ts (decision D2a drift check)", () => {
  const src = readFileSync(path.join(ROOT, "scripts", "test-guardrails.ts"), "utf8");
  const block = src.slice(src.indexOf("const SIGNAL_CODE"), src.indexOf("};", src.indexOf("const SIGNAL_CODE")));
  const pairs = Object.fromEntries([...block.matchAll(/(\w+): "(\w+)"/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(pairs, SIGNAL_CODE);
  for (const x of EXCEPTIONS) {
    assert.ok(src.includes(`sku: "${x.sku}", system: "${x.system}", field: "${x.field}", defect: "${x.defect}"`), `exception ${x.sku} missing from test-guardrails.ts`);
    assert.ok(src.includes(`code: "${x.expected.code}", doc: "${x.expected.doc}"`));
  }
});

test("10. the result uses the fixed evaluation date, not the real date", (t) => {
  const report = () => { const { ctx, pipeline, result } = evaluate(); return renderReport(result, pipeline, ctx.products.length); };
  const now = report();
  for (const fake of ["2027-03-01T12:00:00Z", "2026-01-01T00:00:00Z"]) {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(fake) });
    assert.equal(report(), now, `report changed when the clock reads ${fake}`);
    t.mock.timers.reset();
  }
  // The date does matter to the rules, which is why it is fixed:
  assert.notEqual(evaluate("2027-03-01").pipeline.signals.length, evaluate().pipeline.signals.length);
});

test("11. the evaluation cannot reach the Claude client or the orchestrator (static import graph)", () => {
  const seenFiles = new Set<string>();
  const packages = new Set<string>();
  const resolve = (from: string, spec: string) => {
    const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : path.resolve(path.dirname(from), spec);
    return [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((c) => existsSync(c) && c.match(/\.tsx?$/));
  };
  const walk = (file: string) => {
    if (seenFiles.has(file)) return;
    seenFiles.add(file);
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/(?:from\s+|import\s+|import\()["']([^"']+)["']/g)) {
      const spec = m[1];
      if (spec.startsWith(".") || spec.startsWith("@/")) { const f = resolve(file, spec); assert.ok(f, `cannot resolve ${spec} from ${file}`); walk(f!); }
      else packages.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
    }
  };
  walk(path.join(ROOT, "scripts", "eval-rules.ts"));
  const rel = [...seenFiles].map((f) => path.relative(ROOT, f).replace(/\\/g, "/"));
  assert.ok(rel.includes("lib/eval/score.ts"));
  assert.ok(!rel.includes("lib/ai/claude.ts"), "lib/ai/claude.ts must not be reachable");
  assert.ok(!rel.includes("lib/agents/orchestrator.ts"), "lib/agents/orchestrator.ts must not be reachable");
  assert.ok(!packages.has("@anthropic-ai/sdk"), "@anthropic-ai/sdk must not be reachable");
});

test("12. evaluating and rendering write nothing (the report file is only written with --write)", () => {
  const reportFile = path.join(ROOT, REPORT_PATH);
  const before = existsSync(reportFile) ? readFileSync(reportFile, "utf8") : null;
  const dataBefore = existsSync(path.join(ROOT, ".data"));
  const { ctx, pipeline, result } = evaluate();
  renderReport(result, pipeline, ctx.products.length);
  assert.equal(existsSync(reportFile) ? readFileSync(reportFile, "utf8") : null, before);
  assert.equal(existsSync(path.join(ROOT, ".data")), dataBefore);
});

// ---- Built-in matcher self-checks (run by `npm run eval:rules` before scoring)

// Deliberately weakened matchers. Each wraps the real matcher and drops one rule,
// so the self-checks are tested against realistic mistakes.
const WEAKENED: Record<string, (d: Defect, s: SignalLike) => boolean> = {
  "field ignored": (d, s) => matches(d, { ...s, field: d.field === "record" ? s.field : d.field }),
  "signal type ignored": (d, s) => matches(d, { ...s, code: SIGNAL_CODE[d.defect] }),
  "product ignored": (d, s) => matches(d, { ...s, sku: s.sku === null ? null : d.sku }),
  "orphan special case loosened": (d, s) => d.defect === "orphan_erp_record" ? s.code === "orphan_erp_record" : matches(d, s),
  "missing-in-ERP special case loosened": (d, s) => d.defect === "missing_in_erp" ? s.code === "missing_in_erp" : matches(d, s),
  "always matches": () => true,
  "never matches": () => false,
};

test("13. the real matcher passes every built-in self-check, and the checks cover each required case", () => {
  assert.deepEqual(runMatcherSelfChecks(), []);
  const names = MATCHER_SELF_CHECKS.map((c) => c.name).join(" | ");
  for (const part of ["different field", "different signal type", "another product", "orphan ERP", "missing in ERP"]) assert.ok(names.includes(part), `no self-check for: ${part}`);
  assert.ok(MATCHER_SELF_CHECKS.some((c) => c.expected) && MATCHER_SELF_CHECKS.some((c) => !c.expected), "needs both positive and negative examples");
});

test("14. every weakened matcher fails at least one self-check", () => {
  for (const [name, weak] of Object.entries(WEAKENED)) assert.ok(runMatcherSelfChecks(weak).length > 0, `self-checks did not catch: ${name}`);
});

test("15. eval:rules stops with exit code 1 and no report when a self-check fails; succeeds with the real matcher", () => {
  for (const [name, weak] of Object.entries(WEAKENED)) {
    const r = runEvalCli(["node", "eval-rules.ts"], weak);
    assert.equal(r.exitCode, 1, name);
    assert.equal(r.stdout, "", `${name}: no report may be printed`);
    assert.match(r.stderr, /Matcher self-checks FAILED/);
  }
  const ok = runEvalCli(["node", "eval-rules.ts"]);
  assert.equal(ok.exitCode, 0);
  assert.match(ok.stdout, /Matcher self-checks: 9\/9 passed before scoring/);
  assert.match(ok.stdout, /Baseline holds: \*\*yes\*\*/);
});
