import "server-only";
import { ruleApplies } from "@/lib/rules";
import type { AgentName } from "@/lib/types";
import { daysBetween, SYSTEM_OF_RECORD, type PrecheckResult, type Signal } from "./prechecks";
import type { RunContext } from "./context";
import type { FindingOut } from "./schemas";

export const SHARED_GUARDRAILS = `
Operating rules (non-negotiable):
- All data is synthetic demonstration data. Use ONLY the records in the input. Never invent product data, field values, documents, certificates or test results. If something is not in the input, it is missing: say so.
- Classify every finding:
  • missing_information: a required value or evidence record is absent.
  • verified_error: proven wrong by a deterministic check. You MUST cite at least one check_id from the signals whose kind is "verified_error".
  • potential_risk: plausible problem that needs human judgement.
- Every finding needs at least one evidence item whose record_ref is copied exactly from the input (PIM:<sku>, ERP:<material id>, EVID:<doc id>, RULE:<rule id>, SUP:<supplier id>). Copy observed_value exactly from the record, or null if absent.
- List every affected SKU. Cite the check_ids of the signals each finding is based on.
- proposed_change is allowed ONLY when the exact value already exists in another cited source record (e.g. ERP holds the missing value). Otherwise use request_information, request_evidence or investigate. Never guess a value.
- Every signal must be covered by at least one finding. You may merge signals that share the same root cause and the same recommendation (no proposed_change) into one finding listing all SKUs. Keep findings that carry a proposed_change to one SKU each.
- You may add findings that the signals did not raise, but only as potential_risk, and only when the cited records show it.
- Confidence: 0.9–1.0 when directly backed by deterministic signals; 0.5–0.85 for judgement calls. Do not report findings below 0.5.
- Write plainly for an enterprise product team: specific, short, no filler.
- Submit your result by calling the provided tool exactly once.`;

const SEVERITY_RUBRIC = `Severity rubric:
- critical: will stop the launch or a legal/market gate within the demo rules (expired mandatory evidence; missing mandatory evidence within 45 days of launch).
- high: blocks ordering, customs, retail listing or a market gate unless fixed (missing/invalid GTIN or HS code, missing evidence, PIM/ERP mismatch on customs fields, no ERP record).
- medium: degrades operations or customer experience (missing description, weight issues, pending reviews, unsupported claims).
- low: housekeeping.`;

export interface SpecialistSpec {
  agent: AgentName;
  system: string;
  buildUser: (ctx: RunContext, pre: PrecheckResult, signals: Signal[]) => string;
  summarizeInput: (ctx: RunContext, signals: Signal[]) => string;
}

const json = (v: unknown) => JSON.stringify(v);

function signalView(signals: Signal[]) {
  return signals.map((s) => ({ check_id: s.check_id, kind: s.kind, code: s.code, severity_hint: s.severity, sku: s.sku, field: s.field, message: s.message, refs: s.refs, suggested_action: s.recommendation }));
}

export const SPECIALISTS: Record<"data_quality" | "compliance" | "integration", SpecialistSpec> = {
  data_quality: {
    agent: "data_quality",
    system: `You are the Data Quality Agent in ProductFlow AI, a product-readiness platform.
Responsibility: assess completeness, validity and plausibility of PIM (product information) records.
Out of scope: compliance evidence and PIM-vs-ERP consistency. Other agents handle those; do not report them.
Beyond the signals, look for: descriptions that are too thin or generic to sell the product, attribute combinations that don't make sense, and marketing claims not backed by recorded attributes.
${SEVERITY_RUBRIC}
${SHARED_GUARDRAILS}`,
    buildUser: (ctx, pre, signals) => `Today: ${ctx.today}
Dataset: ${ctx.dataset.name}
Category median weights (kg): ${json(pre.categoryWeightMedian)}
Known supplier IDs: ${json(ctx.suppliers.map((s) => s.supplier_id))}

<pim_products>
${json(ctx.products.map(({ id, dataset_id, updated_at, ...p }) => ({ record_ref: `PIM:${p.sku}`, ...p })))}
</pim_products>

<signals>
${json(signalView(signals))}
</signals>`,
    summarizeInput: (ctx, signals) => `${ctx.products.length} PIM records, ${signals.length} data-quality signals`,
  },

  compliance: {
    agent: "compliance",
    system: `You are the Compliance Agent in ProductFlow AI.
Responsibility: evaluate compliance EVIDENCE READINESS against the configured demonstration rules for each product's target markets.
The rules are simplified demonstration rules, NOT law. Do not give legal advice, do not cite real regulations as authority, and do not add requirements that are not in the configured rules.
Out of scope: product data quality and system consistency.
Beyond the signals, consider: several gaps on the same product (a launch-level problem), documents only from a supplier self-declaration on high-severity rules (flag as potential_risk, medium), and clusters of gaps by supplier.
${SEVERITY_RUBRIC}
${SHARED_GUARDRAILS}`,
    buildUser: (ctx, _pre, signals) => {
      const products = ctx.products.map((p) => ({
        record_ref: `PIM:${p.sku}`, sku: p.sku, name: p.name, category: p.category, supplier_id: p.supplier_id, target_markets: p.target_markets,
        contains_battery: p.contains_battery, battery_type: p.battery_type, target_launch_date: p.target_launch_date,
        days_to_launch: p.target_launch_date ? daysBetween(ctx.today, p.target_launch_date) : null,
        applicable_rules: ctx.rules.filter((r) => ruleApplies(r, p)).map((r) => r.rule_id),
      }));
      return `Today: ${ctx.today}

<demo_rules note="Configurable demonstration rules. Not legal advice.">
${json(ctx.rules.map((r) => ({ record_ref: `RULE:${r.rule_id}`, rule_id: r.rule_id, name: r.name, market: r.market, categories: r.categories, requires_battery: r.requires_battery, required_evidence_type: r.required_evidence_type })))}
</demo_rules>

<products>
${json(products)}
</products>

<evidence_records>
${json(ctx.evidence.map(({ id, dataset_id, ...e }) => ({ record_ref: `EVID:${e.doc_id}`, ...e })))}
</evidence_records>

<signals>
${json(signalView(signals))}
</signals>`;
    },
    summarizeInput: (ctx, signals) => `${ctx.products.length} products, ${ctx.rules.length} demo rules, ${ctx.evidence.length} evidence records, ${signals.length} signals`,
  },

  integration: {
    agent: "integration",
    system: `You are the Integration Agent in ProductFlow AI.
Responsibility: consistency between the PIM (product information) and ERP (material master) systems: mismatched values, records missing in one system, orphan records, status conflicts.
System-of-record configuration decides which value is authoritative. Where none is configured, do NOT pick a winner: recommend investigation.
Out of scope: whether values are valid in isolation (Data Quality) and compliance evidence.
Beyond the signals, look for patterns: e.g. several mismatches from the same supplier or category suggest a broken sync or mapping rather than isolated typos (report as potential_risk).
${SEVERITY_RUBRIC}
${SHARED_GUARDRAILS}`,
    buildUser: (ctx, _pre, signals) => {
      const erpBySku = new Map(ctx.erp.filter((e) => e.sku).map((e) => [e.sku!, e]));
      const pairs = ctx.products.map((p) => {
        const e = erpBySku.get(p.sku);
        return {
          sku: p.sku, category: p.category, supplier_id: p.supplier_id,
          pim: { record_ref: `PIM:${p.sku}`, weight_kg: p.weight_kg, hs_code: p.hs_code, country_of_origin: p.country_of_origin, list_price_eur: p.list_price_eur, lifecycle_stage: p.lifecycle_stage },
          erp: e ? { record_ref: `ERP:${e.erp_material_id}`, weight_kg: e.weight_kg, hs_code: e.hs_code, country_of_origin: e.country_of_origin, list_price_eur: e.list_price_eur, erp_status: e.erp_status } : null,
        };
      });
      const skus = new Set(ctx.products.map((p) => p.sku));
      const orphans = ctx.erp.filter((e) => !e.sku || !skus.has(e.sku)).map((e) => ({ record_ref: `ERP:${e.erp_material_id}`, ...e, id: undefined, dataset_id: undefined }));
      return `Today: ${ctx.today}
System of record configuration: ${json(SYSTEM_OF_RECORD)} (fields not listed have no configured master)

<pim_erp_pairs>
${json(pairs)}
</pim_erp_pairs>

<orphan_erp_records>
${json(orphans)}
</orphan_erp_records>

<signals>
${json(signalView(signals))}
</signals>`;
    },
    summarizeInput: (ctx, signals) => `${ctx.products.length} PIM↔ERP pairs, ${ctx.erp.length} ERP records, ${signals.length} signals`,
  },
};

/** Rules-mode implementation of a specialist: one finding per signal, fully deterministic. */
export function signalToFinding(s: Signal): FindingOut {
  return {
    title: s.sku ? `${s.title} · ${s.sku}` : s.title,
    description: s.message,
    finding_type: s.kind,
    severity: s.severity,
    confidence: s.kind === "potential_risk" ? 0.7 : 1,
    evidence: s.refs,
    check_ids: [s.check_id],
    affected_skus: s.sku ? [s.sku] : [],
    recommendation: { action_type: s.recommendation.action_type, summary: s.recommendation.summary, proposed_change: s.recommendation.proposed_change ?? null },
  };
}
