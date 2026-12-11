import "server-only";
import { isValidGtin } from "@/lib/gtin";
import { EVIDENCE_LABELS, ruleApplies } from "@/lib/rules";
import type { ActionType, EditableProductField, EvidenceRef, FindingType, Product, QualityScores, Severity } from "@/lib/types";
import { ref, type RunContext } from "./context";

/**
 * Deterministic pre-checks.
 *
 * These are facts computed by code, so they can be trusted. Every check has a stable
 * id (`domain.code:SKU:field`) so findings can cite it and runs can be compared.
 * A `verified_error` finding is only accepted by the guardrail validator if it cites
 * at least one signal whose kind is `verified_error`.
 */
export interface Signal {
  check_id: string;
  domain: "data_quality" | "compliance" | "integration";
  code: string;
  kind: FindingType;
  severity: Severity;
  sku: string | null;
  field: string | null;
  title: string;
  message: string;
  refs: EvidenceRef[];
  recommendation: {
    action_type: ActionType;
    summary: string;
    proposed_change?: { sku: string; field: EditableProductField; proposed_value: string; source_ref: string };
  };
}

export interface PrecheckResult {
  signals: Signal[];
  quality: QualityScores;
  /** per-category median weight, given to the DQ agent for plausibility judgements */
  categoryWeightMedian: Record<string, number>;
}

const REQUIRED_FIELDS: (keyof Product)[] = [
  "category", "brand", "supplier_id", "gtin", "description", "weight_kg", "length_cm", "width_cm", "height_cm",
  "country_of_origin", "hs_code", "target_launch_date",
];

/** Demo configuration: which system is the system of record for a field. */
export const SYSTEM_OF_RECORD: Partial<Record<string, "ERP" | "PIM">> = {
  hs_code: "ERP", // trade compliance maintained in ERP
  country_of_origin: "ERP",
  list_price_eur: "ERP",
  // weight_kg: no master — physical measurement must be verified
};

const FIELD_SEVERITY: Partial<Record<string, Severity>> = {
  gtin: "high", hs_code: "high", country_of_origin: "high", supplier_id: "high", target_launch_date: "high",
  description: "medium", weight_kg: "medium", length_cm: "low", width_cm: "low", height_cm: "low", category: "high", brand: "low",
};

const OWNER_HINT: Partial<Record<string, string>> = {
  gtin: "Master data team", hs_code: "Trade compliance", country_of_origin: "Trade compliance", description: "Content team",
  weight_kg: "Supply chain", supplier_id: "Sourcing", category: "Product management",
};

const FIELD_LABEL: Record<string, string> = {
  gtin: "GTIN", hs_code: "HS code", country_of_origin: "country of origin", weight_kg: "weight", list_price_eur: "list price",
  length_cm: "length", width_cm: "width", height_cm: "height", supplier_id: "supplier", target_launch_date: "launch date",
};
export const label = (f: string) => FIELD_LABEL[f] ?? f.replace(/_/g, " ");
const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");
const show = (v: unknown) => (blank(v) ? "(empty)" : String(v));

export function daysBetween(from: string, to: string) {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86_400_000);
}

function median(xs: number[]) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function runPrechecks(ctx: RunContext): PrecheckResult {
  const signals: Signal[] = [];
  const erpBySku = new Map(ctx.erp.filter((e) => e.sku).map((e) => [e.sku!, e]));
  const supplierIds = new Set(ctx.suppliers.map((s) => s.supplier_id));

  // ---- Data quality -------------------------------------------------------
  let requiredTotal = 0, requiredFilled = 0, validityTotal = 0, validityPass = 0;
  const weights: Record<string, number[]> = {};
  ctx.products.forEach((p) => { if (typeof p.weight_kg === "number" && p.category) (weights[p.category] ??= []).push(p.weight_kg); });
  const categoryWeightMedian = Object.fromEntries(Object.entries(weights).map(([c, w]) => [c, median(w)]));

  for (const p of ctx.products) {
    const pim = ref.pim(p.sku);
    const erp = erpBySku.get(p.sku);

    for (const f of REQUIRED_FIELDS) {
      requiredTotal++;
      if (!blank(p[f])) { requiredFilled++; continue; }
      const erpVal = erp ? (erp as unknown as Record<string, unknown>)[f] : undefined;
      const canFill = erp && !blank(erpVal);
      signals.push({
        check_id: `DQ.missing_field:${p.sku}:${f}`, domain: "data_quality", code: "missing_field", kind: "missing_information",
        severity: FIELD_SEVERITY[f] ?? "medium", sku: p.sku, field: f,
        title: `Missing ${label(f)}`,
        message: `PIM record ${p.sku} has no value for required field "${f}".${canFill ? ` ERP record ${erp!.erp_material_id} holds "${erpVal}".` : ""}`,
        refs: [{ record_ref: pim, field: f, observed_value: null, note: "required field is empty" }, ...(canFill ? [{ record_ref: ref.erp(erp!.erp_material_id), field: f, observed_value: String(erpVal) }] : [])],
        recommendation: canFill
          ? { action_type: "update_field", summary: `Copy ${f} from ERP (${erpVal}) into PIM after verification.`, proposed_change: { sku: p.sku, field: f as EditableProductField, proposed_value: String(erpVal), source_ref: ref.erp(erp!.erp_material_id) } }
          : { action_type: "request_information", summary: `Request ${label(f)} from ${OWNER_HINT[f] ?? "the product owner"}. No source system holds this value.` },
      });
    }
    if (!p.target_markets.length) {
      signals.push({ check_id: `DQ.missing_field:${p.sku}:target_markets`, domain: "data_quality", code: "missing_field", kind: "missing_information", severity: "high", sku: p.sku, field: "target_markets", title: "Missing target markets", message: `No target markets for ${p.sku}; compliance readiness cannot be evaluated.`, refs: [{ record_ref: pim, field: "target_markets", observed_value: null }], recommendation: { action_type: "request_information", summary: "Product management to confirm target markets." } });
    }

    if (!blank(p.gtin)) {
      validityTotal++;
      if (isValidGtin(p.gtin)) validityPass++;
      else {
        const fmt = !/^\d{8}$|^\d{12,14}$/.test(p.gtin!);
        signals.push({ check_id: `DQ.invalid_gtin:${p.sku}:gtin`, domain: "data_quality", code: fmt ? "invalid_gtin_format" : "invalid_gtin_checksum", kind: "verified_error", severity: "high", sku: p.sku, field: "gtin", title: fmt ? "GTIN has invalid length/format" : "GTIN check digit is invalid", message: `GTIN "${p.gtin}" on ${p.sku} fails ${fmt ? "the GS1 length/format rule (8, 12, 13 or 14 digits)" : "the GS1 check-digit calculation"}. Retail listings will reject it.`, refs: [{ record_ref: pim, field: "gtin", observed_value: p.gtin }], recommendation: { action_type: "request_information", summary: "Master data team to re-issue or correct the GTIN from the GS1 allocation register." } });
      }
    }
    if (!blank(p.hs_code)) {
      validityTotal++;
      if (/^\d{6,10}$/.test(p.hs_code!)) validityPass++;
      else {
        const fix = erp && erp.hs_code && /^\d{6,10}$/.test(erp.hs_code) ? erp : null;
        signals.push({ check_id: `DQ.invalid_hs_code:${p.sku}:hs_code`, domain: "data_quality", code: "invalid_hs_code_format", kind: "verified_error", severity: "high", sku: p.sku, field: "hs_code", title: "HS code has invalid format", message: `HS code "${p.hs_code}" on ${p.sku} is not 6–10 digits.${fix ? ` ERP holds "${fix.hs_code}".` : ""}`, refs: [{ record_ref: pim, field: "hs_code", observed_value: p.hs_code }, ...(fix ? [{ record_ref: ref.erp(fix.erp_material_id), field: "hs_code", observed_value: fix.hs_code }] : [])], recommendation: fix ? { action_type: "update_field", summary: `Replace with ERP HS code ${fix.hs_code} (ERP is system of record for HS codes).`, proposed_change: { sku: p.sku, field: "hs_code", proposed_value: fix.hs_code!, source_ref: ref.erp(fix.erp_material_id) } } : { action_type: "request_information", summary: "Trade compliance to provide the correct HS code." } });
      }
    }
    for (const d of ["length_cm", "width_cm", "height_cm"] as const) {
      if (typeof p[d] === "number") {
        validityTotal++;
        if (p[d]! > 0) validityPass++;
        else signals.push({ check_id: `DQ.non_positive_dimension:${p.sku}:${d}`, domain: "data_quality", code: "non_positive_dimension", kind: "verified_error", severity: "medium", sku: p.sku, field: d, title: `Dimension ${d.replace("_cm", "")} is ${p[d]}`, message: `${p.sku} has ${d} = ${p[d]}; physical dimensions must be greater than zero.`, refs: [{ record_ref: pim, field: d, observed_value: String(p[d]) }], recommendation: { action_type: "request_information", summary: "Supply chain to re-measure packaged dimensions." } });
      }
    }
    if (typeof p.weight_kg === "number" && p.category) {
      validityTotal++;
      const med = categoryWeightMedian[p.category];
      if (med && p.weight_kg > med * 10) {
        const erpW = erp?.weight_kg;
        const looksLikeGrams = typeof erpW === "number" && Math.abs(p.weight_kg / 1000 - erpW) / erpW < 0.05;
        signals.push({ check_id: `DQ.weight_outlier:${p.sku}:weight_kg`, domain: "data_quality", code: "weight_outlier", kind: "potential_risk", severity: "medium", sku: p.sku, field: "weight_kg", title: "Weight is implausible for category", message: `${p.sku} weighs ${p.weight_kg} kg; the ${p.category} median is ${med.toFixed(2)} kg.${looksLikeGrams ? ` ERP shows ${erpW} kg. This looks like a grams-to-kg unit error.` : ""}`, refs: [{ record_ref: pim, field: "weight_kg", observed_value: String(p.weight_kg) }, ...(erp && typeof erpW === "number" ? [{ record_ref: ref.erp(erp.erp_material_id), field: "weight_kg", observed_value: String(erpW) }] : [])], recommendation: looksLikeGrams ? { action_type: "update_field", summary: `Likely unit error; align to ERP value ${erpW} kg after verification.`, proposed_change: { sku: p.sku, field: "weight_kg", proposed_value: String(erpW), source_ref: ref.erp(erp!.erp_material_id) } } : { action_type: "investigate", summary: "Supply chain to verify the weight." } });
      } else validityPass++;
    }
    if (p.contains_battery === true && blank(p.battery_type)) {
      signals.push({ check_id: `DQ.battery_type_missing:${p.sku}:battery_type`, domain: "data_quality", code: "battery_type_missing", kind: "missing_information", severity: "medium", sku: p.sku, field: "battery_type", title: "Battery type not specified", message: `${p.sku} is flagged as containing a battery but battery_type is empty; battery-specific rules and transport classification depend on it.`, refs: [{ record_ref: pim, field: "contains_battery", observed_value: "true" }, { record_ref: pim, field: "battery_type", observed_value: null }], recommendation: { action_type: "request_information", summary: "Engineering to confirm battery chemistry and configuration." } });
    }
    if (p.description && /waterproof|water[- ]resistant|splash[- ]proof/i.test(p.description) && blank(p.ip_rating)) {
      signals.push({ check_id: `DQ.unsupported_claim:${p.sku}:description`, domain: "data_quality", code: "claim_without_rating", kind: "potential_risk", severity: "medium", sku: p.sku, field: "description", title: "Water-resistance claim without IP rating", message: `Description of ${p.sku} claims water resistance but no IP rating is recorded to substantiate it.`, refs: [{ record_ref: pim, field: "description", observed_value: p.description }, { record_ref: pim, field: "ip_rating", observed_value: null }], recommendation: { action_type: "investigate", summary: "Confirm IP test result, or remove the claim from marketing copy." } });
    }
    if (!blank(p.supplier_id) && ctx.suppliers.length && !supplierIds.has(p.supplier_id!)) {
      signals.push({ check_id: `DQ.unknown_supplier:${p.sku}:supplier_id`, domain: "data_quality", code: "unknown_supplier", kind: "verified_error", severity: "high", sku: p.sku, field: "supplier_id", title: "Supplier not found in supplier master", message: `${p.sku} references supplier "${p.supplier_id}", which does not exist in the supplier master.`, refs: [{ record_ref: pim, field: "supplier_id", observed_value: p.supplier_id }], recommendation: { action_type: "request_information", summary: "Sourcing to confirm the supplier and onboard it or correct the reference." } });
    }
    if (p.target_launch_date && p.target_launch_date < ctx.today && p.lifecycle_stage !== "launched") {
      signals.push({ check_id: `DQ.launch_date_past:${p.sku}:target_launch_date`, domain: "data_quality", code: "launch_date_past", kind: "potential_risk", severity: "medium", sku: p.sku, field: "target_launch_date", title: "Launch date is in the past", message: `${p.sku} has launch date ${p.target_launch_date} but lifecycle stage "${p.lifecycle_stage}".`, refs: [{ record_ref: pim, field: "target_launch_date", observed_value: p.target_launch_date }], recommendation: { action_type: "request_information", summary: "Product management to confirm the revised launch date." } });
    }
  }

  // ---- Integration (PIM vs ERP) ----------------------------------------------
  let cmpTotal = 0, cmpMatch = 0;
  for (const p of ctx.products) {
    const pim = ref.pim(p.sku);
    const e = erpBySku.get(p.sku);
    if (!e) {
      signals.push({ check_id: `INT.missing_in_erp:${p.sku}:record`, domain: "integration", code: "missing_in_erp", kind: "missing_information", severity: "high", sku: p.sku, field: null, title: "No ERP material record", message: `${p.sku} exists in PIM but has no ERP material record, so it cannot be ordered, costed or shipped.`, refs: [{ record_ref: pim, note: "no ERP record references this SKU" }], recommendation: { action_type: "request_information", summary: "ERP master data team to create the material record." } });
      continue;
    }
    const er = ref.erp(e.erp_material_id);
    const compare = (field: "weight_kg" | "hs_code" | "country_of_origin" | "list_price_eur", same: (a: unknown, b: unknown) => boolean, severity: Severity) => {
      const a = p[field], b = e[field];
      if (blank(a) || blank(b)) return; // missing values are DQ's job, not a mismatch
      cmpTotal++;
      if (same(a, b)) { cmpMatch++; return; }
      const master = SYSTEM_OF_RECORD[field];
      signals.push({
        check_id: `INT.mismatch:${p.sku}:${field}`, domain: "integration", code: `${field}_mismatch`, kind: "verified_error", severity,
        sku: p.sku, field, title: `${cap(label(field))} differs between PIM and ERP`,
        message: `PIM has ${show(a)}, ERP ${e.erp_material_id} has ${show(b)}.${master ? ` ${master} is configured as system of record for ${field}.` : " No system of record is configured for this field, so the correct value must be verified."}`,
        refs: [{ record_ref: pim, field, observed_value: String(a) }, { record_ref: er, field, observed_value: String(b) }],
        recommendation: master === "ERP"
          ? { action_type: "update_field", summary: `Align PIM to ERP value ${b}.`, proposed_change: { sku: p.sku, field: field as EditableProductField, proposed_value: String(b), source_ref: er } }
          : { action_type: "investigate", summary: "Data steward to verify which value is correct and update the wrong system." },
      });
    };
    // a weight outlier was already raised for this SKU by DQ; don't double-count it
    if (!signals.some((s) => s.check_id === `DQ.weight_outlier:${p.sku}:weight_kg`))
      compare("weight_kg", (a, b) => Math.abs(Number(a) - Number(b)) / Math.max(Number(b), 0.001) <= 0.05, Math.abs(Number(p.weight_kg) - Number(e.weight_kg)) / Math.max(Number(e.weight_kg), 0.001) > 0.3 ? "high" : "medium");
    compare("hs_code", (a, b) => String(a) === String(b), "high");
    compare("country_of_origin", (a, b) => String(a).toUpperCase() === String(b).toUpperCase(), "high");
    compare("list_price_eur", (a, b) => Math.abs(Number(a) - Number(b)) < 0.01, "medium");
    if (e.erp_status === "blocked" && p.lifecycle_stage !== "discontinued") {
      signals.push({ check_id: `INT.erp_blocked:${p.sku}:erp_status`, domain: "integration", code: "erp_status_blocked", kind: "potential_risk", severity: "high", sku: p.sku, field: "erp_status", title: "Material blocked in ERP", message: `ERP material ${e.erp_material_id} is "blocked" while PIM lifecycle is "${p.lifecycle_stage}". Orders cannot be placed.`, refs: [{ record_ref: er, field: "erp_status", observed_value: "blocked" }, { record_ref: pim, field: "lifecycle_stage", observed_value: p.lifecycle_stage }], recommendation: { action_type: "investigate", summary: "Supply chain to confirm why the material is blocked." } });
    }
  }
  const allPimSkus = new Set(ctx.products.map((p) => p.sku));
  for (const e of ctx.erp) {
    if (e.sku && allPimSkus.has(e.sku)) continue;
    signals.push({ check_id: `INT.orphan_erp:${e.erp_material_id}:record`, domain: "integration", code: "orphan_erp_record", kind: "verified_error", severity: "low", sku: null, field: null, title: "ERP record has no PIM product", message: `ERP material ${e.erp_material_id} references SKU "${e.sku ?? "(none)"}", which does not exist in PIM.`, refs: [{ record_ref: ref.erp(e.erp_material_id), field: "sku", observed_value: e.sku }], recommendation: { action_type: "investigate", summary: "Confirm whether the material is obsolete or the PIM record is missing." } });
  }

  // ---- Compliance evidence vs demo rules --------------------------------------
  let reqTotal = 0, reqMet = 0;
  for (const p of ctx.products) {
    const pim = ref.pim(p.sku);
    const days = p.target_launch_date ? daysBetween(ctx.today, p.target_launch_date) : null;
    for (const r of ctx.rules) {
      if (!ruleApplies(r, p)) continue;
      reqTotal++;
      const docs = ctx.evidence.filter((e) => e.sku === p.sku && e.evidence_type === r.required_evidence_type);
      const label = EVIDENCE_LABELS[r.required_evidence_type] ?? r.required_evidence_type;
      const rr = ref.rule(r.rule_id);
      if (!docs.length) {
        signals.push({ check_id: `CMP.missing_evidence:${p.sku}:${r.rule_id}`, domain: "compliance", code: "evidence_missing", kind: "missing_information", severity: days !== null && days <= 45 ? "critical" : "high", sku: p.sku, field: r.required_evidence_type, title: `${label} missing`, message: `No ${label} on file for ${p.sku} (required by demo rule ${r.rule_id} for ${r.market === "ALL" ? "all markets" : r.market}).${days !== null ? ` Launch in ${days} days.` : ""}`, refs: [{ record_ref: rr, note: r.rationale }, { record_ref: pim, field: "target_markets", observed_value: p.target_markets.join(";") }], recommendation: { action_type: "request_evidence", summary: `Request ${label} from the supplier or test lab.` } });
        continue;
      }
      // prefer the best document: approved & latest expiry
      const best = [...docs].sort((a, b) => (b.review_status === "approved" ? 1 : 0) - (a.review_status === "approved" ? 1 : 0) || (b.expiry_date ?? "9999").localeCompare(a.expiry_date ?? "9999"))[0];
      const er = ref.evid(best.doc_id);
      if (best.expiry_date && best.expiry_date < ctx.today) {
        signals.push({ check_id: `CMP.expired_evidence:${p.sku}:${r.rule_id}`, domain: "compliance", code: "evidence_expired", kind: "verified_error", severity: "critical", sku: p.sku, field: r.required_evidence_type, title: `${label} expired`, message: `${best.doc_id} expired on ${best.expiry_date}.`, refs: [{ record_ref: er, field: "expiry_date", observed_value: best.expiry_date }, { record_ref: rr }], recommendation: { action_type: "request_evidence", summary: `Obtain a renewed ${label}.` } });
        continue;
      }
      if (best.expiry_date && p.target_launch_date && best.expiry_date < p.target_launch_date) {
        signals.push({ check_id: `CMP.expires_before_launch:${p.sku}:${r.rule_id}`, domain: "compliance", code: "evidence_expires_before_launch", kind: "potential_risk", severity: "high", sku: p.sku, field: r.required_evidence_type, title: `${label} expires before launch`, message: `${best.doc_id} expires ${best.expiry_date}, before the planned launch on ${p.target_launch_date}.`, refs: [{ record_ref: er, field: "expiry_date", observed_value: best.expiry_date }, { record_ref: pim, field: "target_launch_date", observed_value: p.target_launch_date }, { record_ref: rr }], recommendation: { action_type: "request_evidence", summary: `Start renewal of ${label} now.` } });
        reqMet++;
        continue;
      }
      if (best.review_status !== "approved") {
        signals.push({ check_id: `CMP.pending_review:${p.sku}:${r.rule_id}`, domain: "compliance", code: "evidence_pending_review", kind: "potential_risk", severity: "medium", sku: p.sku, field: r.required_evidence_type, title: `${label} not yet reviewed`, message: `${best.doc_id} is on file but its review status is "${best.review_status ?? "unknown"}".`, refs: [{ record_ref: er, field: "review_status", observed_value: best.review_status }, { record_ref: rr }], recommendation: { action_type: "investigate", summary: "Compliance team to review and approve the document." } });
        continue;
      }
      reqMet++;
    }
  }

  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 100);
  return {
    signals,
    categoryWeightMedian,
    quality: {
      completeness: pct(requiredFilled, requiredTotal),
      validity: pct(validityPass, validityTotal),
      consistency: pct(cmpMatch, cmpTotal),
      evidence_coverage: pct(reqMet, reqTotal),
    },
  };
}
