import "server-only";
import type { PMAssessment, ProductScore, QualityScores, RiskOutput, Severity } from "@/lib/types";
import { daysBetween } from "./prechecks";
import type { RunContext } from "./context";
import type { ValidatedFinding } from "./guardrails";
import { SHARED_GUARDRAILS } from "./specialists";
import type { FindingOut, RiskOut } from "./schemas";

export type IdFinding = ValidatedFinding & { id: string; agent: string };

const SEV_W: Record<Severity, number> = { critical: 100, high: 60, medium: 25, low: 5 };

function daysToLaunch(ctx: RunContext, skus: string[]) {
  const ds = skus
    .map((s) => ctx.products.find((p) => p.sku === s)?.target_launch_date)
    .filter((d): d is string => Boolean(d))
    .map((d) => daysBetween(ctx.today, d));
  return ds.length ? Math.min(...ds) : null;
}

// ---------------------------------------------------------------- Risk agent
export const RISK_SYSTEM = `You are the Risk & Prioritisation Agent in ProductFlow AI.
Responsibility: turn the validated specialist findings into a ranked launch-blocker list.
Consider severity, confidence, finding type, days to launch, number of affected products, target markets and supplier risk tier.
A launch blocker is something that, if unresolved, should stop the product from launching on its planned date. Critical findings are always blockers (company policy). Be selective with high findings: block only when the launch is near or a market gate is involved.
You MUST NOT change, merge or re-score specialist findings. You only rank them, by finding_id, and explain launch impact.
You may add up to 10 additional findings about supplier or schedule risk (e.g. a high-risk-tier supplier with no certifications supplying products that launch soon). They must be potential_risk, cite SUP: and/or PIM: records, and must not duplicate existing findings.
Rank at most 40 findings, most important first; omit low-impact housekeeping.
${SHARED_GUARDRAILS}`;

export function riskUserPrompt(ctx: RunContext, findings: IdFinding[]) {
  const products = ctx.products.map((p) => ({
    sku: p.sku, record_ref: `PIM:${p.sku}`, supplier_id: p.supplier_id, target_markets: p.target_markets, lifecycle_stage: p.lifecycle_stage,
    target_launch_date: p.target_launch_date, days_to_launch: p.target_launch_date ? daysBetween(ctx.today, p.target_launch_date) : null,
  }));
  const fs = findings.map((f) => ({ finding_id: f.id, agent: f.agent, title: f.title, finding_type: f.finding_type, severity: f.severity, confidence: f.confidence, affected_skus: f.affected_skus, recommendation: f.recommendation.summary }));
  return `Today: ${ctx.today}

<findings>
${JSON.stringify(fs)}
</findings>

<products>
${JSON.stringify(products)}
</products>

<suppliers>
${JSON.stringify(ctx.suppliers.map((s) => ({ record_ref: `SUP:${s.supplier_id}`, supplier_id: s.supplier_id, name: s.name, country: s.country, risk_tier: s.risk_tier, certifications: s.certifications })))}
</suppliers>`;
}

export function riskRules(ctx: RunContext, findings: IdFinding[]): RiskOut {
  const scored = findings.map((f) => {
    const days = daysToLaunch(ctx, f.affected_skus);
    const urgency = days === null ? 0.9 : days <= 30 ? 1.5 : days <= 60 ? 1.25 : days <= 120 ? 1 : 0.8;
    const breadth = Math.min(30, (f.affected_skus.length - 1) * 10);
    const score = SEV_W[f.severity] * f.confidence * urgency + breadth;
    const blocker = f.severity === "critical" || (f.severity === "high" && f.finding_type !== "potential_risk" && days !== null && days <= 60);
    return { f, days, score, blocker };
  });
  scored.sort((a, b) => b.score - a.score);
  const ranking = scored
    .filter((s) => s.f.severity !== "low")
    .slice(0, 40)
    .map((s) => ({
      finding_id: s.f.id,
      launch_blocker: s.blocker,
      launch_impact: s.days === null ? "Launch date unknown" : `${s.days} days to earliest affected launch`,
      rationale: `${s.f.severity} ${s.f.finding_type.replace(/_/g, " ")} · priority score ${s.score.toFixed(0)}${s.blocker ? " · meets blocker policy" : ""}`,
    }));

  const additional: FindingOut[] = [];
  for (const sup of ctx.suppliers.filter((s) => s.risk_tier === "high")) {
    const prods = ctx.products.filter((p) => p.supplier_id === sup.supplier_id);
    if (!prods.length) continue;
    const soon = daysToLaunch(ctx, prods.map((p) => p.sku));
    const noCerts = sup.certifications.length === 0;
    additional.push({
      title: `High-risk supplier ${sup.name} supplies ${prods.length} product(s)`,
      description: `${sup.supplier_id} is rated risk tier "high"${noCerts ? " and holds no recorded certifications" : ""}. Earliest dependent launch is in ${soon ?? "an unknown number of"} days.`,
      finding_type: "potential_risk",
      severity: noCerts && soon !== null && soon <= 90 ? "high" : "medium",
      confidence: 0.75,
      evidence: [{ record_ref: `SUP:${sup.supplier_id}`, field: "risk_tier", observed_value: "high" }, ...prods.map((p) => ({ record_ref: `PIM:${p.sku}`, field: "supplier_id", observed_value: sup.supplier_id }))],
      check_ids: [],
      affected_skus: prods.map((p) => p.sku),
      recommendation: { action_type: "investigate", summary: "Sourcing to confirm supplier audit status and a contingency supplier for near-term launches.", proposed_change: null },
    });
  }
  const blockers = ranking.filter((r) => r.launch_blocker).length;
  return { ranking, additional_findings: additional, summary: `${findings.length} findings prioritised by severity × confidence × launch urgency. ${blockers} meet the launch-blocker policy (all critical findings, plus high-severity verified/missing items within 60 days of launch).` };
}

// ---------------------------------------------------------------- PM agent
export const PM_SYSTEM = `You are the Product Manager Agent in ProductFlow AI: the synthesis agent that writes the consolidated launch-readiness assessment for product leadership.
Inputs: validated findings from the specialist agents, the risk ranking, and deterministic readiness scores.
Rules:
- Scores and product statuses are computed by the platform. Do not change or recompute them. Explain them.
- Never mark a product "ready" if the platform status is "blocked".
- Reference findings only by the finding_id values given. Do not introduce facts that are not in the input.
- Separate clearly what is MISSING (needs someone to supply information), what is WRONG (verified errors) and what is a RISK (judgement).
- decisions_needed: concrete decisions a human must take (e.g. slip a launch, accept a risk, approve a batch of data corrections), with an owner role.
- open_questions: information gaps only humans can close.
- product_verdicts: one per product listed in product_scores, with a one-line reason.
- Compliance rules are demonstration rules, not legal advice; say so if you discuss compliance.
- Tone: crisp executive brief. Lead with the decision-relevant facts.
Submit by calling the provided tool exactly once.`;

export function pmUserPrompt(ctx: RunContext, findings: IdFinding[], risk: RiskOutput, scores: ProductScore[], quality: QualityScores) {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const ranked = risk.ranking.map((r) => ({ ...r, finding: (() => { const f = byId.get(r.finding_id)!; return { agent: f.agent, title: f.title, type: f.finding_type, severity: f.severity, affected_skus: f.affected_skus, recommendation: f.recommendation.summary }; })() }));
  const counts = { total: findings.length, by_severity: {} as Record<string, number>, by_type: {} as Record<string, number>, by_agent: {} as Record<string, number> };
  findings.forEach((f) => { counts.by_severity[f.severity] = (counts.by_severity[f.severity] ?? 0) + 1; counts.by_type[f.finding_type] = (counts.by_type[f.finding_type] ?? 0) + 1; counts.by_agent[f.agent] = (counts.by_agent[f.agent] ?? 0) + 1; });
  const unranked = findings.filter((f) => !risk.ranking.some((r) => r.finding_id === f.id)).map((f) => ({ finding_id: f.id, title: f.title, severity: f.severity, type: f.finding_type, affected_skus: f.affected_skus }));
  return `Today: ${ctx.today}
Dataset: ${ctx.dataset.name} (${ctx.products.length} products analysed${ctx.skipped ? `, ${ctx.skipped} not analysed due to run cap` : ""})

<quality_scores note="computed, percentages">${JSON.stringify(quality)}</quality_scores>
<finding_counts>${JSON.stringify(counts)}</finding_counts>
<risk_summary>${risk.summary}</risk_summary>
<ranked_findings>${JSON.stringify(ranked)}</ranked_findings>
<other_findings>${JSON.stringify(unranked)}</other_findings>
<product_scores note="computed by the platform">${JSON.stringify(scores.map((s) => ({ ...s, name: ctx.products.find((p) => p.sku === s.sku)?.name, launch: ctx.products.find((p) => p.sku === s.sku)?.target_launch_date })))}</product_scores>`;
}

/**
 * `findings`, `risk` and `scores` should cover only open and in-review findings
 * (see activeForSynthesis). `excluded` counts the dismissed and resolved findings
 * left out by earlier reviews; when any exist, the summary says so.
 */
export function pmRules(ctx: RunContext, findings: IdFinding[], risk: RiskOutput, scores: ProductScore[], quality: QualityScores, excluded: { dismissed: number; resolved: number } = { dismissed: 0, resolved: 0 }): PMAssessment {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const blocked = scores.filter((s) => s.status === "blocked");
  const atRisk = scores.filter((s) => s.status === "at_risk");
  const ready = scores.filter((s) => s.status === "ready");
  const launch = (sku: string) => ctx.products.find((p) => p.sku === sku)?.target_launch_date ?? null;
  const nearBlocked = blocked.filter((s) => { const d = launch(s.sku); return d !== null && daysBetween(ctx.today, d) <= 45; });
  const overall: PMAssessment["overall_status"] = nearBlocked.length ? "blocked" : blocked.length || atRisk.length ? "at_risk" : "ready";
  const blockers = risk.ranking.filter((r) => r.launch_blocker);
  const updates = findings.filter((f) => f.recommendation.proposed_change);
  const evidenceGaps = findings.filter((f) => f.recommendation.action_type === "request_evidence");
  const infoGaps = findings.filter((f) => f.recommendation.action_type === "request_information");

  const decisions: PMAssessment["decisions_needed"] = [];
  if (nearBlocked.length) decisions.push({ decision: `Decide whether to hold or re-plan launch for ${nearBlocked.map((s) => s.sku).join(", ")} (blocked, launching within 45 days).`, owner_role: "Product lead", finding_ids: blockers.filter((b) => byId.get(b.finding_id)!.affected_skus.some((s) => nearBlocked.some((n) => n.sku === s))).map((b) => b.finding_id).slice(0, 20) });
  if (updates.length) decisions.push({ decision: `Review ${updates.length} sourced data corrections proposed by the agents (values copied from ERP).`, owner_role: "Master data lead", finding_ids: updates.map((f) => f.id).slice(0, 20) });
  if (evidenceGaps.length) decisions.push({ decision: `Prioritise ${evidenceGaps.length} compliance evidence requests with suppliers and test labs.`, owner_role: "Compliance lead", finding_ids: evidenceGaps.map((f) => f.id).slice(0, 20) });

  return {
    overall_status: overall,
    headline: `${blocked.length} of ${scores.length} products blocked, ${atRisk.length} at risk, ${ready.length} ready`,
    executive_summary: [
      excluded.dismissed + excluded.resolved
        ? `Assessment of ${scores.length} products in "${ctx.dataset.name}" produced ${findings.length + excluded.dismissed + excluded.resolved} findings; ${excluded.dismissed} dismissed and ${excluded.resolved} resolved in earlier reviews are not counted, leaving ${findings.length} open, of which ${blockers.length} are launch blockers.`
        : `Assessment of ${scores.length} products in "${ctx.dataset.name}" produced ${findings.length} findings, of which ${blockers.length} are launch blockers.`,
      `Data completeness is ${quality.completeness}%, validity ${quality.validity}%, PIM↔ERP consistency ${quality.consistency}% and compliance evidence coverage ${quality.evidence_coverage}% against the configured demo rules (not legal advice).`,
      `${findings.filter((f) => f.finding_type === "missing_information").length} findings are missing information, ${findings.filter((f) => f.finding_type === "verified_error").length} are verified errors and ${findings.filter((f) => f.finding_type === "potential_risk").length} are potential risks needing judgement.`,
      nearBlocked.length ? `Most urgent: ${nearBlocked.map((s) => s.sku).join(", ")} launch within 45 days with open blockers.` : "No blocked product launches within the next 45 days.",
    ].join(" "),
    top_blockers: blockers.slice(0, 5).map((b) => ({ finding_id: b.finding_id, why_it_matters: `${byId.get(b.finding_id)!.title}. ${b.launch_impact}.` })),
    decisions_needed: decisions,
    open_questions: infoGaps.slice(0, 6).map((f) => ({ question: `${f.title}: ${f.recommendation.summary}`, finding_ids: [f.id] })),
    product_verdicts: scores.map((s) => {
      const top = findings.filter((f) => f.affected_skus.includes(s.sku)).sort((a, b) => SEV_W[b.severity] - SEV_W[a.severity])[0];
      return { sku: s.sku, verdict: s.status, reason: top ? `Readiness ${s.readiness}; top issue: ${top.title}` : `Readiness ${s.readiness}; no open findings` };
    }),
  };
}
