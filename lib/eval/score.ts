/**
 * Offline evaluation scoring (ROADMAP M3.3 part 1).
 *
 * Pure functions: no store, no network, no Claude client. Scores agent
 * findings against the generator's ground truth (data/sample-defects.json).
 *
 * The strict matcher below is a deliberate COPY of the one in
 * scripts/test-guardrails.ts (decision D2a). tests/eval.test.ts checks that
 * both give the same result on the sample; move it to one place later (D2b).
 */
import { SAMPLE_REFERENCE_DATE } from "@/lib/reference-date";
import type { EvidenceRef, FindingType, Severity } from "@/lib/types";

/** The generator's fixed date (scripts/generate-sample-data.ts TODAY). Planted defects are defined relative to it. */
export const EVAL_DATE = SAMPLE_REFERENCE_DATE; // "2026-12-10"

export interface Defect { sku: string; system: string; field: string; defect: string }

/** Structural fields of a pre-check signal that the matcher uses (no message text). */
export interface SignalLike { check_id: string; code: string; sku: string | null; field: string | null; refs: EvidenceRef[] }

/** Structural fields of a finding that scoring uses. */
export interface FindingLike {
  agent: string;
  title: string;
  check_ids: string[];
  finding_type: FindingType;
  severity: Severity;
}

/** Agents whose findings are scored against the ground truth (decision D6). Other agents' findings are listed as out of scope. */
export const SCORED_AGENTS = ["data_quality", "compliance", "integration"] as const;

// Each defect label maps to exactly one signal code (same table as scripts/test-guardrails.ts).
export const SIGNAL_CODE: Record<string, string> = {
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

/**
 * Documented exceptions: planted defects the pre-checks are designed NOT to
 * report separately (same as scripts/test-guardrails.ts; ARCHITECTURE §14).
 */
export const EXCEPTIONS = [
  {
    sku: "PF-1012", system: "EVID", field: "FOOD_CONTACT", defect: "evidence_pending_review",
    reason: "same document is expired; only the higher-priority expired warning is raised",
    expected: { code: "evidence_expired", doc: "EVID:DOC-7748" },
  },
];

/**
 * Reviewed findings that are correct but were not planted (decision D3).
 * Anything unmatched and not listed here counts as unexplained.
 */
export const REVIEWED_EXTRAS = [
  {
    check_id: "INT.mismatch:PF-1022:hs_code",
    reason: "consequence of the planted invalid HS code on PF-1022: PIM and ERP really hold different HS codes",
  },
];

export const isException = (d: Defect) => EXCEPTIONS.some((x) => x.sku === d.sku && x.field === d.field && x.defect === d.defect);

/** Does this signal detect this specific defect? Structural fields only. */
export function matches(d: Defect, s: SignalLike): boolean {
  const code = SIGNAL_CODE[d.defect];
  if (!code || s.code !== code) return false;
  if (d.defect === "orphan_erp_record")
    // An orphan ERP record has no PIM product: it must be the signal for the ERP record whose own `sku` field holds this SKU.
    return s.sku === null && s.field === null && s.check_id.startsWith("INT.orphan_erp:") &&
      s.refs.some((r) => r.record_ref.startsWith("ERP:") && r.field === "sku" && r.observed_value === d.sku);
  if (d.defect === "missing_in_erp")
    return s.sku === d.sku && s.field === null && s.check_id === `INT.missing_in_erp:${d.sku}:record`;
  return s.sku === d.sku && s.field === d.field;
}

/**
 * Built-in self-checks for the strict matcher. `npm run eval:rules` runs them
 * before scoring, so a weakened matcher cannot produce a "baseline holds"
 * report on its own (on the sample, a looser matcher can still reach the same
 * totals). These are examples fed to `matches()`; they do not re-implement it.
 */
export const MATCHER_SELF_CHECKS: { name: string; defect: Defect; signal: SignalLike; expected: boolean }[] = (() => {
  const d: Defect = { sku: "PF-1", system: "PIM", field: "gtin", defect: "missing_gtin" };
  const s: SignalLike = { check_id: "DQ.missing_field:PF-1:gtin", code: "missing_field", sku: "PF-1", field: "gtin", refs: [] };
  const orphanDefect: Defect = { sku: "PF-1099", system: "ERP", field: "record", defect: "orphan_erp_record" };
  const orphan = (erpSku: string | null, o: Partial<SignalLike> = {}): SignalLike => ({
    check_id: "INT.orphan_erp:MAT-1:record", code: "orphan_erp_record", sku: null, field: null,
    refs: [{ record_ref: "ERP:MAT-1", field: "sku", observed_value: erpSku }], ...o,
  });
  const missingDefect: Defect = { sku: "PF-1007", system: "ERP", field: "record", defect: "missing_in_erp" };
  const missing = (sku: string): SignalLike => ({ check_id: `INT.missing_in_erp:${sku}:record`, code: "missing_in_erp", sku, field: null, refs: [] });
  return [
    { name: "same product, field and signal type matches", defect: d, signal: s, expected: true },
    { name: "same product, different field does not match", defect: d, signal: { ...s, field: "description" }, expected: false },
    { name: "same product and field, different signal type does not match", defect: d, signal: { ...s, code: "invalid_gtin_format" }, expected: false },
    { name: "warning for another product does not match", defect: d, signal: { ...s, sku: "PF-2" }, expected: false },
    { name: "orphan ERP: the ERP record holding the planted SKU matches", defect: orphanDefect, signal: orphan("PF-1099"), expected: true },
    { name: "orphan ERP: another ERP record does not match", defect: orphanDefect, signal: orphan("PF-1098"), expected: false },
    { name: "orphan ERP: a warning tied to a product does not match", defect: orphanDefect, signal: orphan("PF-1099", { sku: "PF-1099" }), expected: false },
    { name: "missing in ERP: the planted SKU matches", defect: missingDefect, signal: missing("PF-1007"), expected: true },
    { name: "missing in ERP: another SKU does not match", defect: missingDefect, signal: missing("PF-1001"), expected: false },
  ];
})();

/** Run the self-checks against a matcher (the real one by default). Returns the names of failed checks. */
export function runMatcherSelfChecks(matcher: (d: Defect, s: SignalLike) => boolean = matches): string[] {
  return MATCHER_SELF_CHECKS.filter((c) => matcher(c.defect, c.signal) !== c.expected)
    .map((c) => `${c.name} (expected ${c.expected ? "match" : "no match"})`);
}

export type ExceptionStatus = "superseded as documented" | "now reported separately" | "expected warning missing";

export interface EvalResult {
  evalDate: string;
  planted: number;
  independent: number;
  detected: number;
  missed: Defect[];
  exceptions: { defect: Defect; reason: string; status: ExceptionStatus }[];
  byLabel: Record<string, { planted: number; detected: number }>;
  bySystem: Record<string, { planted: number; detected: number }>;
  scored: number;
  matched: number;
  reviewedExtras: { check_id: string; title: string; reason: string }[];
  unexplained: { check_ids: string[]; title: string }[];
  staleReviewedExtras: string[];
  unknownLabels: string[];
  outOfScope: { agent: string; title: string }[];
  byType: Record<string, number>;
  bySeverity: Record<string, number>;
}

/**
 * Score findings against planted defects.
 * A defect is detected when an unused scored finding cites (via check_ids) a
 * signal that strictly matches it. Each finding can satisfy at most one defect.
 */
export function scoreFindings(defects: Defect[], signals: SignalLike[], findings: FindingLike[], evalDate: string = EVAL_DATE): EvalResult {
  const signalById = new Map(signals.map((s) => [s.check_id, s]));
  const scoredFindings = findings.filter((f) => (SCORED_AGENTS as readonly string[]).includes(f.agent));
  const outOfScope = findings.filter((f) => !(SCORED_AGENTS as readonly string[]).includes(f.agent)).map((f) => ({ agent: f.agent, title: f.title }));
  const used = new Set<number>();
  const cites = (f: FindingLike, d: Defect) => f.check_ids.some((id) => { const s = signalById.get(id); return !!s && matches(d, s); });
  const assign = (d: Defect) => {
    const i = scoredFindings.findIndex((f, k) => !used.has(k) && cites(f, d));
    if (i >= 0) used.add(i);
    return i >= 0;
  };

  const tally = (m: Record<string, { planted: number; detected: number }>, k: string, hit: boolean) => {
    m[k] ??= { planted: 0, detected: 0 };
    m[k].planted++;
    if (hit) m[k].detected++;
  };
  const byLabel: EvalResult["byLabel"] = {};
  const bySystem: EvalResult["bySystem"] = {};
  const independentDefects = defects.filter((d) => !isException(d));
  const missed: Defect[] = [];
  let detected = 0;
  for (const d of independentDefects) {
    const hit = assign(d);
    if (hit) detected++; else missed.push(d);
    tally(byLabel, d.defect, hit);
    tally(bySystem, d.system, hit);
  }

  const exceptions = defects.filter(isException).map((d) => {
    const x = EXCEPTIONS.find((e) => e.sku === d.sku && e.field === d.field && e.defect === d.defect)!;
    let status: ExceptionStatus;
    if (assign(d)) status = "now reported separately";
    else {
      const expected = scoredFindings.some((f) => f.check_ids.some((id) => {
        const s = signalById.get(id);
        return !!s && s.code === x.expected.code && s.sku === d.sku && s.field === d.field && s.refs.some((r) => r.record_ref === x.expected.doc);
      }));
      status = expected ? "superseded as documented" : "expected warning missing";
    }
    return { defect: d, reason: x.reason, status };
  });

  const reviewedExtras: EvalResult["reviewedExtras"] = [];
  const unexplained: EvalResult["unexplained"] = [];
  scoredFindings.forEach((f, i) => {
    if (used.has(i)) return;
    const r = REVIEWED_EXTRAS.find((x) => f.check_ids.includes(x.check_id));
    if (r) reviewedExtras.push({ check_id: r.check_id, title: f.title, reason: r.reason });
    else unexplained.push({ check_ids: f.check_ids, title: f.title });
  });
  const staleReviewedExtras = REVIEWED_EXTRAS.filter((x) => !reviewedExtras.some((r) => r.check_id === x.check_id)).map((x) => x.check_id);

  const count = (key: "finding_type" | "severity") => scoredFindings.reduce<Record<string, number>>((m, f) => ((m[f[key]] = (m[f[key]] ?? 0) + 1), m), {});

  return {
    evalDate,
    planted: defects.length,
    independent: independentDefects.length,
    detected,
    missed,
    exceptions,
    byLabel,
    bySystem,
    scored: scoredFindings.length,
    matched: used.size - exceptions.filter((e) => e.status === "now reported separately").length,
    reviewedExtras,
    unexplained,
    staleReviewedExtras,
    unknownLabels: [...new Set(defects.map((d) => d.defect))].filter((l) => !SIGNAL_CODE[l]).sort(),
    outOfScope,
    byType: count("finding_type"),
    bySeverity: count("severity"),
  };
}

/** True when the baseline holds: everything detected, exceptions as documented, nothing unexplained or stale. */
export function baselineHolds(r: EvalResult): boolean {
  return r.detected === r.independent && r.missed.length === 0 && r.unexplained.length === 0 &&
    r.staleReviewedExtras.length === 0 && r.unknownLabels.length === 0 &&
    r.exceptions.every((e) => e.status === "superseded as documented");
}

/** Percentage with one decimal; "n/a" when the denominator is 0. */
export const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${(Math.round((n / d) * 1000) / 10).toFixed(1)}%`);
