/**
 * Guardrail tests: feed the validator deliberately bad "LLM" output and check that
 * fabricated references, invented values and unsupported "verified" claims are caught.
 * Run: npm run test:guardrails
 */
import assert from "node:assert/strict";
import sample from "../data/sample-dataset.json";
import defectsJson from "../data/sample-defects.json";
import { DEFAULT_RULES } from "../lib/rules";
import type { RunContext } from "../lib/agents/context";
import { runPrechecks } from "../lib/agents/prechecks";
import { validateFindings, validatePM, validateRisk, uncoveredSignals } from "../lib/agents/guardrails";
import { signalToFinding } from "../lib/agents/specialists";
import { PMOut, RiskOut, SpecialistOutput, type FindingOut } from "../lib/agents/schemas";
import { toolSchema } from "../lib/ai/claude";
import type { Product } from "../lib/types";

const toNum = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
const toStr = (v: unknown) => (v === "" || v === null || v === undefined ? null : String(v));
const products = (sample.products as Record<string, unknown>[]).map((p) => ({
  ...p, id: String(p.sku), dataset_id: "d", updated_at: "", target_markets: String(p.target_markets).split(";"),
  weight_kg: toNum(p.weight_kg), length_cm: toNum(p.length_cm), width_cm: toNum(p.width_cm), height_cm: toNum(p.height_cm), list_price_eur: toNum(p.list_price_eur),
  gtin: toStr(p.gtin), description: toStr(p.description), hs_code: toStr(p.hs_code), country_of_origin: toStr(p.country_of_origin), battery_type: toStr(p.battery_type), ip_rating: toStr(p.ip_rating), supplier_id: toStr(p.supplier_id),
})) as unknown as Product[];
const erp = (sample.erp_records as Record<string, unknown>[]).map((e) => ({ ...e, id: String(e.erp_material_id), dataset_id: "d", weight_kg: toNum(e.weight_kg), list_price_eur: toNum(e.list_price_eur) })) as never[];
const suppliers = sample.suppliers.map((s) => ({ ...s, id: s.supplier_id, dataset_id: "d", certifications: s.certifications ? s.certifications.split(";") : [] })) as never[];
const evidence = (sample.evidence as Record<string, unknown>[]).map((e) => ({ ...e, id: String(e.doc_id), dataset_id: "d", expiry_date: toStr(e.expiry_date) })) as never[];
const rules = DEFAULT_RULES.map((r) => ({ ...r, id: r.rule_id }));

const index = new Map<string, Record<string, unknown>>();
products.forEach((p) => index.set(`PIM:${p.sku}`, p as never));
(erp as { erp_material_id: string }[]).forEach((e) => index.set(`ERP:${e.erp_material_id}`, e as never));
(evidence as { doc_id: string }[]).forEach((e) => index.set(`EVID:${e.doc_id}`, e as never));
rules.forEach((r) => index.set(`RULE:${r.rule_id}`, r as never));
const ctx: RunContext = { dataset: { id: "d", name: "test", description: null, source: "sample", product_count: products.length, created_at: "" }, today: "2026-12-10", products, skipped: 0, erp, suppliers, evidence, rules, index, skus: new Set(products.map((p) => p.sku)) };

const pre = runPrechecks(ctx);
const signals = new Map(pre.signals.map((s) => [s.check_id, s]));
let passed = 0;
const test = (name: string, fn: () => void) => { fn(); passed++; console.log(`  ✓ ${name}`); };

console.log(`Pre-checks: ${pre.signals.length} signals`, pre.quality);

const base: FindingOut = { title: "Test finding", description: "A description long enough.", finding_type: "potential_risk", severity: "medium", confidence: 0.8, evidence: [{ record_ref: "PIM:PF-1003", field: "description", observed_value: null }], check_ids: [], affected_skus: ["PF-1003"], recommendation: { action_type: "investigate", summary: "Check it." } };

test("drops findings whose evidence refers to non-existent records", () => {
  const r = validateFindings([{ ...base, evidence: [{ record_ref: "PIM:PF-9999" }, { record_ref: "EVID:DOC-FAKE" }] }], ctx, signals);
  assert.equal(r.findings.length, 0);
});
test("removes unknown SKUs and invented check ids", () => {
  const r = validateFindings([{ ...base, affected_skus: ["PF-1003", "PF-4242"], check_ids: ["DQ.made_up:PF-1003:x"] }], ctx, signals);
  assert.deepEqual(r.findings[0].affected_skus, ["PF-1003"]);
  assert.deepEqual(r.findings[0].check_ids, []);
});
test("downgrades verified_error without a deterministic verification check", () => {
  const r = validateFindings([{ ...base, finding_type: "verified_error" }], ctx, signals);
  assert.equal(r.findings[0].finding_type, "potential_risk");
});
test("keeps verified_error when backed by a verified check", () => {
  const id = [...signals.values()].find((s) => s.kind === "verified_error" && s.sku)!;
  const r = validateFindings([{ ...base, finding_type: "verified_error", check_ids: [id.check_id], evidence: id.refs, affected_skus: [id.sku!] }], ctx, signals);
  assert.equal(r.findings[0].finding_type, "verified_error");
});
test("corrects misquoted observed values", () => {
  const r = validateFindings([{ ...base, evidence: [{ record_ref: "PIM:PF-1002", field: "gtin", observed_value: "1234567890128" }] }], ctx, signals);
  assert.equal(r.findings[0].evidence[0].observed_value, "7350040701410");
});
test("rejects a proposed value that does not exist in the source record (fabrication)", () => {
  const erpRef = "ERP:" + (erp as { sku: string; erp_material_id: string }[]).find((e) => e.sku === "PF-1009")!.erp_material_id;
  const r = validateFindings([{ ...base, recommendation: { action_type: "update_field", summary: "x", proposed_change: { sku: "PF-1009", field: "hs_code", proposed_value: "99999999", source_ref: erpRef } } }], ctx, signals);
  assert.equal(r.findings[0].recommendation.action_type, "investigate");
  assert.equal(r.findings[0].recommendation.proposed_change, null);
});
test("accepts a proposed value copied from the source record", () => {
  const e = (erp as { sku: string; erp_material_id: string; hs_code: string }[]).find((x) => x.sku === "PF-1009")!;
  const r = validateFindings([{ ...base, recommendation: { action_type: "update_field", summary: "x", proposed_change: { sku: "PF-1009", field: "hs_code", proposed_value: e.hs_code, source_ref: `ERP:${e.erp_material_id}` } } }], ctx, signals);
  assert.equal(r.findings[0].recommendation.action_type, "update_field");
});
test("update_field without any sourced value becomes request_information", () => {
  const r = validateFindings([{ ...base, recommendation: { action_type: "update_field", summary: "Set a description" } }], ctx, signals);
  assert.equal(r.findings[0].recommendation.action_type, "request_information");
});
test("coverage guard reports signals the agent ignored", () => {
  const dq = pre.signals.filter((s) => s.domain === "data_quality");
  assert.equal(uncoveredSignals([], dq).length, dq.length);
  assert.equal(uncoveredSignals(dq.map(signalToFinding), dq).length, 0);
});
test("rules-mode findings all pass validation unchanged", () => {
  const r = validateFindings(pre.signals.map(signalToFinding), ctx, signals);
  assert.equal(r.findings.length, pre.signals.length);
  assert.equal(r.notes.length, 0, r.notes.join("\n"));
});
test("risk: unknown finding ids removed, critical findings forced to blocker", () => {
  const r = validateRisk({ summary: "s".repeat(12), ranking: [{ finding_id: "nope", launch_blocker: true, launch_impact: "", rationale: "" }, { finding_id: "a", launch_blocker: false, launch_impact: "", rationale: "" }], additional_findings: [] }, [{ id: "a", severity: "critical" }, { id: "b", severity: "low" }]);
  assert.deepEqual(r.ranking.map((x) => [x.finding_id, x.launch_blocker]), [["a", true]]);
});
test("PM cannot mark a blocked product ready", () => {
  const r = validatePM({ overall_status: "ready", headline: "All good here", executive_summary: "Everything looks ready to go.", top_blockers: [{ finding_id: "ghost", why_it_matters: "" }], decisions_needed: [], open_questions: [], product_verdicts: [{ sku: "PF-1001", verdict: "ready", reason: "fine" }] }, new Set(["f1"]), [{ sku: "PF-1001", readiness: 40, status: "blocked", counts: { critical: 1, high: 0, medium: 0, low: 0 }, blockers: 1 }]);
  assert.equal(r.assessment.product_verdicts[0].verdict, "blocked");
  assert.equal(r.assessment.overall_status, "at_risk");
  assert.equal(r.assessment.top_blockers.length, 0);
});

console.log(`\n${passed} guardrail tests passed`);

// ---------------------------------------------------------------------------
// Strict defect detection against the generator's ground truth
// (data/sample-defects.json). A planted defect only counts as detected when a
// pre-check signal matches it on product, field AND signal type. A signal on
// the same product about something else does not count, and each signal can
// satisfy at most one planted defect.
// ---------------------------------------------------------------------------
type Defect = { sku: string; system: string; field: string; defect: string };
type Sig = (typeof pre.signals)[number];
const defects = defectsJson as Defect[];

// Original target: 60 planted defects (PRD §7). Verified result: 59 are
// independently detectable, plus 1 documented exception (below).
const PLANTED_DEFECTS = 60;

// Each defect label maps to exactly one signal code. Labels not listed here
// fail the test, so new defect types cannot slip through unchecked.
const SIGNAL_CODE: Record<string, string> = {
  missing_description: "missing_field", missing_weight: "missing_field", missing_hs_code: "missing_field",
  missing_gtin: "missing_field", missing_country_of_origin: "missing_field",
  invalid_gtin_checksum: "invalid_gtin_checksum", invalid_gtin_format: "invalid_gtin_format",
  weight_unit_error_grams: "weight_outlier", implausible_dimension: "non_positive_dimension",
  invalid_hs_code_format: "invalid_hs_code_format", waterproof_claim_without_ip_rating: "claim_without_rating",
  unknown_supplier: "unknown_supplier", battery_type_missing: "battery_type_missing",
  weight_mismatch: "weight_kg_mismatch", hs_code_mismatch: "hs_code_mismatch",
  country_mismatch: "country_of_origin_mismatch", price_mismatch: "list_price_eur_mismatch",
  erp_status_blocked: "erp_status_blocked", missing_in_erp: "missing_in_erp", orphan_erp_record: "orphan_erp_record",
  evidence_missing: "evidence_missing", evidence_pending_review: "evidence_pending_review",
  evidence_expired: "evidence_expired", evidence_expires_before_launch: "evidence_expires_before_launch",
};

// Documented, intentional exceptions: planted defects the pre-checks are
// designed NOT to report separately.
//
// PF-1012 FOOD_CONTACT: document DOC-7748 has two planted problems: it expired
// on 2026-10-31 AND its review status is pending_review. Pre-checks raise one
// signal per evidence requirement and report the higher-priority problem
// (expired, critical) instead of also raising "pending review" (medium).
// See ARCHITECTURE §14.
const EXCEPTIONS = [
  {
    sku: "PF-1012", system: "EVID", field: "FOOD_CONTACT", defect: "evidence_pending_review",
    reason: "same document is expired; only the higher-priority expired warning is raised",
    expected: { code: "evidence_expired", doc: "EVID:DOC-7748" },
  },
];
const isException = (d: Defect) => EXCEPTIONS.some((x) => x.sku === d.sku && x.field === d.field && x.defect === d.defect);

// Does this signal detect this specific defect? Structural fields only (no message text).
const matches = (d: Defect, s: Sig): boolean => {
  const code = SIGNAL_CODE[d.defect];
  if (!code || s.code !== code) return false;
  if (d.defect === "orphan_erp_record")
    // An orphan ERP record has no PIM product. It must be the signal raised for the
    // ERP record whose own `sku` field holds exactly this SKU.
    return s.sku === null && s.field === null && s.check_id.startsWith("INT.orphan_erp:") &&
      s.refs.some((r) => r.record_ref.startsWith("ERP:") && r.field === "sku" && r.observed_value === d.sku);
  if (d.defect === "missing_in_erp")
    return s.sku === d.sku && s.field === null && s.check_id === `INT.missing_in_erp:${d.sku}:record`;
  return s.sku === d.sku && s.field === d.field;
};

// Self-checks on the matcher: unrelated warnings must not count.
{
  const pf1012Country = pre.signals.find((s) => s.sku === "PF-1012" && s.code === "country_of_origin_mismatch")!;
  assert.ok(pf1012Country, "expected PF-1012 country mismatch signal for matcher self-check");
  assert.equal(matches({ sku: "PF-1012", system: "EVID", field: "FOOD_CONTACT", defect: "evidence_pending_review" }, pf1012Country), false, "unrelated signal on same SKU must not match");
  const orphan = pre.signals.find((s) => s.code === "orphan_erp_record")!;
  assert.ok(orphan, "expected an orphan ERP signal for matcher self-check");
  assert.equal(matches({ sku: "PF-1098", system: "ERP", field: "record", defect: "orphan_erp_record" }, orphan), false, "orphan signal for another ERP record must not match");
  const missingErp = pre.signals.find((s) => s.code === "missing_in_erp")!;
  assert.ok(missingErp, "expected a missing-in-ERP signal for matcher self-check");
  assert.equal(matches({ sku: "PF-1001", system: "ERP", field: "record", defect: "missing_in_erp" }, missingErp), false, "missing-in-ERP signal for another SKU must not match");
}

const unknownLabels = [...new Set(defects.map((d) => d.defect))].filter((l) => !SIGNAL_CODE[l]);
assert.deepEqual(unknownLabels, [], `defect labels with no signal mapping: ${unknownLabels.join(", ")}`);

// Every documented exception must still exist in the ground truth.
for (const x of EXCEPTIONS)
  assert.ok(defects.some(isException), `stale exception: ${x.sku} ${x.field} ${x.defect} is no longer in sample-defects.json`);

// One-to-one matching: each signal can be used for at most one planted defect.
const used = new Set<Sig>();
const detected: Defect[] = [], missed: Defect[] = [];
const independent = defects.filter((d) => !isException(d));
for (const d of independent) {
  const s = pre.signals.find((sig) => !used.has(sig) && matches(d, sig));
  if (s) { used.add(s); detected.push(d); } else missed.push(d);
}

// Exceptions: the higher-priority warning must be present, and the suppressed one absent.
const exceptionProblems: string[] = [];
for (const x of EXCEPTIONS) {
  const expected = pre.signals.find((s) => s.sku === x.sku && s.field === x.field && s.code === x.expected.code && s.refs.some((r) => r.record_ref === x.expected.doc));
  if (!expected) exceptionProblems.push(`${x.sku} ${x.field}: expected ${x.expected.code} warning on ${x.expected.doc} not found`);
  if (pre.signals.some((s) => matches(x, s)))
    exceptionProblems.push(`${x.sku} ${x.field}: ${x.defect} is now reported separately; remove it from EXCEPTIONS and update the docs`);
}

console.log(`\nPlanted defects (original target): ${defects.length} (expected ${PLANTED_DEFECTS})`);
console.log(`Defect detection (strict: same product + field + signal type, one signal per defect): ${detected.length}/${independent.length}`);
for (const x of EXCEPTIONS) console.log(`  documented exception: ${x.sku} ${x.field} ${x.defect} (${x.reason})`);
console.log(`  ${exceptionProblems.length ? "✗" : "✓"} PF-1012 FOOD_CONTACT reports the expired-document warning (DOC-7748)`);
if (missed.length) console.log("  not detected:", missed.map((d) => `${d.sku}:${d.field}:${d.defect}`).join(", "));
exceptionProblems.forEach((p) => console.log(`  ✗ ${p}`));

assert.equal(defects.length, PLANTED_DEFECTS, "number of planted defects changed; review the ground truth and the docs");
assert.equal(independent.length, PLANTED_DEFECTS - EXCEPTIONS.length, "unexpected number of independently detectable defects");
assert.equal(missed.length, 0, `${missed.length} planted defect(s) not detected`);
assert.deepEqual(exceptionProblems, [], "documented exception check failed");
console.log(`\nDefect detection passed: ${detected.length}/${independent.length} strict, plus ${EXCEPTIONS.length} documented exception (of ${PLANTED_DEFECTS} planted)`);

// ---------------------------------------------------------------------------
// Strict tool schema compatibility (offline; no API call).
// Checks the exact input_schema lib/ai/claude.ts sends with strict: true against the
// strict tool use rules: every object has additionalProperties: false; no unsupported
// keywords; no recursion. Also checks that zod still enforces the limits that strict
// mode cannot express (they are only moved into descriptions in the tool schema).
// ---------------------------------------------------------------------------
const UNSUPPORTED = ["minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "maxItems", "pattern", "$ref", "$defs", "$schema", "not", "if", "then", "else", "patternProperties", "dependentSchemas"];
const SUPPORTED_FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"]);
const strictProblems = (schema: unknown): string[] => {
  const problems: string[] = [];
  const walk = (n: unknown, path: string) => {
    if (!n || typeof n !== "object") return;
    const node = n as Record<string, unknown>;
    if (node.type === "object" && node.additionalProperties !== false) problems.push(`${path || "(root)"}: object without additionalProperties: false`);
    if (node.additionalProperties !== undefined && node.additionalProperties !== false) problems.push(`${path || "(root)"}: additionalProperties is not false`);
    for (const k of UNSUPPORTED) if (k in node) problems.push(`${path || "(root)"}: unsupported keyword ${k}`);
    if (node.minItems !== undefined && node.minItems !== 0 && node.minItems !== 1) problems.push(`${path}: minItems ${node.minItems} (only 0 or 1 supported)`);
    if (typeof node.format === "string" && !SUPPORTED_FORMATS.has(node.format)) problems.push(`${path}: unsupported format ${node.format}`);
    if (node.properties) for (const [k, c] of Object.entries(node.properties as Record<string, unknown>)) walk(c, `${path}.${k}`);
    if (node.items) walk(node.items, `${path}[]`);
    for (const key of ["anyOf", "allOf", "oneOf"]) if (Array.isArray(node[key])) (node[key] as unknown[]).forEach((c) => walk(c, path));
  };
  walk(schema, "");
  return problems;
};
const TOOL_SCHEMAS = [
  { tool: "submit_findings (Data Quality, Compliance, Integration)", schema: SpecialistOutput },
  { tool: "submit_prioritisation (Risk)", schema: RiskOut },
  { tool: "submit_assessment (Product Manager)", schema: PMOut },
];
console.log("\nStrict tool schema compatibility:");
let strictOk = 0;
for (const { tool, schema } of TOOL_SCHEMAS) {
  const sent = toolSchema(schema);
  const problems = strictProblems(sent);
  assert.equal((sent as { type?: string }).type, "object", `${tool}: root must be an object`);
  if (problems.length) { console.log(`  ✗ ${tool}`); problems.forEach((p) => console.log(`      ${p}`)); }
  else { strictOk++; console.log(`  ✓ ${tool}`); }
}
// Self-check: the checker must reject a schema that is not strict-compatible.
assert.ok(strictProblems({ type: "object", properties: { a: { type: "string", maxLength: 5 } } }).length >= 2, "strict checker self-test failed");
// Limits removed from the tool schema must still be enforced by zod.
const longTitle = { title: "x".repeat(161), description: "A description long enough.", finding_type: "potential_risk", severity: "low", confidence: 1.5, evidence: [{ record_ref: "PIM:PF-1001" }], check_ids: [], affected_skus: [], recommendation: { action_type: "investigate", summary: "Check it." } };
const zodIssues = SpecialistOutput.safeParse({ findings: [longTitle] });
assert.ok(!zodIssues.success && zodIssues.error.issues.some((i) => i.path.includes("title")) && zodIssues.error.issues.some((i) => i.path.includes("confidence")), "zod must still enforce maxLength and maximum");
console.log("  ✓ zod still enforces limits removed from the tool schema (title maxLength, confidence maximum)");
assert.equal(strictOk, TOOL_SCHEMAS.length, "tool schema(s) not compatible with strict tool use");
console.log(`\nStrict tool schema compatibility passed: ${strictOk}/${TOOL_SCHEMAS.length} schemas`);
