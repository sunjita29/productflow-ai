import "server-only";
import { EDITABLE_PRODUCT_FIELDS, type ProductScore } from "@/lib/types";
import type { RunContext } from "./context";
import type { Signal } from "./prechecks";
import type { FindingOut, PMOut, RiskOut } from "./schemas";

export interface ValidatedFinding extends FindingOut {
  guardrail_notes: string[];
}

const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : Array.isArray(v) ? v.join(";") : String(v));
const sameValue = (a: string | null, b: string | null) => {
  if (a === null || b === null) return a === b;
  if (a.trim() === b.trim()) return true;
  const na = Number(a), nb = Number(b);
  return Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 1e-9;
};

/**
 * Validates specialist findings against the run's record index and pre-check signals.
 * Every rule below enforces a product guardrail, and every intervention is recorded
 * on the finding (guardrail_notes) and on the agent task, so reviewers can see it.
 */
export function validateFindings(raw: FindingOut[], ctx: RunContext, signals: Map<string, Signal>) {
  const taskNotes: string[] = [];
  const out: ValidatedFinding[] = [];

  raw.forEach((f, i) => {
    const notes: string[] = [];
    const label = `Finding ${i + 1} ("${f.title.slice(0, 60)}")`;

    // 1. Traceability: every evidence reference must exist in the provided data.
    const evidence = f.evidence.filter((e) => ctx.index.has(e.record_ref));
    const unknownRefs = f.evidence.length - evidence.length;
    if (unknownRefs) notes.push(`${unknownRefs} evidence reference(s) not found in source data were removed`);
    if (!evidence.length) { taskNotes.push(`${label} dropped: no evidence reference matches a source record`); return; }

    // 2. Observed values must match the record. Quoted values cannot be invented.
    for (const e of evidence) {
      if (!e.field || e.observed_value === undefined) continue;
      const rec = ctx.index.get(e.record_ref)!;
      if (!(e.field in rec)) continue;
      const actual = str(rec[e.field]);
      if (!sameValue(str(e.observed_value), actual)) {
        notes.push(`observed_value for ${e.record_ref}.${e.field} corrected from "${e.observed_value}" to "${actual ?? "(empty)"}"`);
        e.observed_value = actual;
      }
    }

    // 3. Affected SKUs must exist; PIM refs imply affected SKUs.
    const skus = new Set(f.affected_skus.filter((s) => ctx.skus.has(s)));
    if (skus.size < new Set(f.affected_skus).size) notes.push("unknown SKUs removed from affected_skus");
    evidence.forEach((e) => { if (e.record_ref.startsWith("PIM:")) skus.add(e.record_ref.slice(4)); });

    // 4. Cited checks must exist.
    const checkIds = f.check_ids.filter((c) => signals.has(c));
    if (checkIds.length < f.check_ids.length) notes.push(`${f.check_ids.length - checkIds.length} unknown check_id(s) removed`);

    // 5. "Verified" needs a deterministic check behind it.
    let findingType = f.finding_type;
    if (findingType === "verified_error" && !checkIds.some((c) => signals.get(c)!.kind === "verified_error")) {
      findingType = "potential_risk";
      notes.push("downgraded verified_error → potential_risk: no deterministic verification check cited");
    }

    // 6. A proposed value must already exist in a cited source record.
    let recommendation = { ...f.recommendation };
    const pc = recommendation.proposed_change;
    if (pc) {
      const src = ctx.index.get(pc.source_ref);
      const srcVal = src ? str(src[pc.field]) : null;
      const pimVal = ctx.index.get(`PIM:${pc.sku}`);
      const problems: string[] = [];
      if (!ctx.skus.has(pc.sku)) problems.push("unknown SKU");
      if (!(EDITABLE_PRODUCT_FIELDS as readonly string[]).includes(pc.field)) problems.push("field not editable");
      if (!src) problems.push("source record not found");
      else if (pc.source_ref === `PIM:${pc.sku}`) problems.push("source is the record being changed");
      else if (!sameValue(srcVal, pc.proposed_value)) problems.push(`value "${pc.proposed_value}" not present in ${pc.source_ref}.${pc.field}`);
      if (pimVal && sameValue(str(pimVal[pc.field]), pc.proposed_value)) problems.push("proposed value equals current value");
      if (problems.length) {
        notes.push(`proposed change removed (${problems.join(", ")}); action changed to investigate`);
        recommendation = { action_type: "investigate", summary: recommendation.summary, proposed_change: null };
      } else {
        recommendation.proposed_change = { ...pc, proposed_value: srcVal! };
      }
    } else if (recommendation.action_type === "update_field") {
      notes.push("update_field without a sourced value changed to request_information");
      recommendation = { ...recommendation, action_type: "request_information" };
    }

    if (notes.length) taskNotes.push(`${label}: ${notes.join("; ")}`);
    out.push({ ...f, finding_type: findingType, evidence, affected_skus: [...skus], check_ids: checkIds, recommendation, guardrail_notes: notes });
  });

  return { findings: out, notes: taskNotes };
}

/** Signals not covered by any finding. The orchestrator turns these into rule findings so nothing is silently lost. */
export function uncoveredSignals(findings: { check_ids: string[] }[], signals: Signal[]) {
  const covered = new Set(findings.flatMap((f) => f.check_ids));
  return signals.filter((s) => !covered.has(s.check_id));
}

export function validateRisk(raw: RiskOut, findings: { id: string; severity: string }[]) {
  const notes: string[] = [];
  const byId = new Map(findings.map((f) => [f.id, f]));
  const seen = new Set<string>();
  const ranking = raw.ranking.filter((r) => {
    if (!byId.has(r.finding_id)) { notes.push(`ranking entry for unknown finding ${r.finding_id} removed`); return false; }
    if (seen.has(r.finding_id)) return false;
    seen.add(r.finding_id);
    return true;
  });
  // Policy (configurable): critical findings always block launch, regardless of model judgement.
  for (const f of findings) {
    if (f.severity !== "critical") continue;
    const r = ranking.find((x) => x.finding_id === f.id);
    if (!r) { ranking.push({ finding_id: f.id, launch_blocker: true, launch_impact: "Critical finding", rationale: "Added by policy: critical findings are launch blockers." }); notes.push(`critical finding ${f.id} was not ranked; appended as blocker by policy`); }
    else if (!r.launch_blocker) { r.launch_blocker = true; notes.push(`critical finding ${f.id} forced to launch_blocker by policy`); }
  }
  return { ranking: ranking.map((r, i) => ({ ...r, rank: i + 1 })), notes };
}

export function validatePM(raw: PMOut, findingIds: Set<string>, scores: ProductScore[]) {
  const notes: string[] = [];
  const keep = (ids: string[]) => ids.filter((id) => findingIds.has(id));
  const statusBySku = new Map(scores.map((s) => [s.sku, s.status]));
  const top_blockers = raw.top_blockers.filter((b) => findingIds.has(b.finding_id));
  if (top_blockers.length < raw.top_blockers.length) notes.push("top_blockers referencing unknown findings removed");
  const product_verdicts = raw.product_verdicts
    .filter((v) => statusBySku.has(v.sku))
    .map((v) => {
      const computed = statusBySku.get(v.sku)!;
      if (computed === "blocked" && v.verdict !== "blocked") {
        notes.push(`${v.sku}: verdict "${v.verdict}" overridden to "blocked" (computed blockers exist)`);
        return { ...v, verdict: "blocked" as const, reason: `${v.reason} [Overridden: open launch blockers]` };
      }
      return v;
    });
  let overall = raw.overall_status;
  if (overall === "ready" && scores.some((s) => s.status === "blocked")) { overall = "at_risk"; notes.push("overall_status 'ready' overridden: products with blockers exist"); }
  return {
    assessment: {
      ...raw,
      overall_status: overall,
      top_blockers,
      decisions_needed: raw.decisions_needed.map((d) => ({ ...d, finding_ids: keep(d.finding_ids) })),
      open_questions: raw.open_questions.map((q) => ({ ...q, finding_ids: keep(q.finding_ids) })),
      product_verdicts,
    },
    notes,
  };
}
