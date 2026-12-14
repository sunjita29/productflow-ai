import "server-only";
import { callStructured, claudeEnabled, MODEL, StructuredOutputError } from "@/lib/ai/claude";
import { getStore, newId, nowIso } from "@/lib/db/store";
import { averageReadiness, scoreProducts } from "@/lib/scoring";
import type { AgentName, AgentRun, AgentTask, Finding, PMAssessment, Recommendation, RiskOutput, RunMode } from "@/lib/types";
import { activeForSynthesis, carryForward } from "./carry-forward";
import { buildContext, type RunContext } from "./context";
import { uncoveredSignals, validateFindings, validatePM, validateRisk, type ValidatedFinding } from "./guardrails";
import { runPrechecks, type Signal } from "./prechecks";
import { PMOut, RiskOut, SpecialistOutput } from "./schemas";
import { signalToFinding, SPECIALISTS } from "./specialists";
import { pmRules, pmUserPrompt, PM_SYSTEM, riskRules, riskUserPrompt, RISK_SYSTEM, type IdFinding } from "./synthesis";

const PHASE: Record<AgentName, AgentTask["phase"]> = { data_quality: "A", compliance: "A", integration: "A", risk: "B", product_manager: "C" };

/** Creates the run and its task records. Execution happens separately (see executeRun). */
export async function createRun(datasetId: string, requestedMode?: RunMode): Promise<AgentRun> {
  const store = getStore();
  const mode: RunMode = requestedMode === "rules" || !claudeEnabled() ? "rules" : "claude";
  const run: AgentRun = {
    id: newId(), dataset_id: datasetId, mode, model: mode === "claude" ? MODEL : null, status: "running",
    started_at: nowIso(), completed_at: null, duration_ms: null, products_analyzed: 0, products_skipped: 0,
    assessment: null, risk: null, scores: null, error: null,
  };
  await store.insert("agent_runs", [run]);
  await store.insert("agent_tasks", (Object.keys(PHASE) as AgentName[]).map((agent) => ({
    id: newId(), run_id: run.id, agent, phase: PHASE[agent], status: "queued" as const, mode_used: null, started_at: null, completed_at: null,
    duration_ms: null, attempts: 0, input_tokens: null, output_tokens: null, input_summary: null, output_summary: null, validation_notes: [], error: null,
  })));
  return run;
}

/** Runs one agent step with timing, token accounting, a rules-mode fallback and task logging. */
async function step<T>(runId: string, agent: AgentName, mode: RunMode, inputSummary: string, opts: {
  claude: () => Promise<{ value: T; attempts: number; inputTokens: number; outputTokens: number; notes: string[] }>;
  rules: () => { value: T; notes: string[] };
  summarize: (v: T) => string;
}): Promise<T> {
  const store = getStore();
  const task = (await store.list("agent_tasks", { run_id: runId, agent }))[0];
  const t0 = Date.now();
  await store.update("agent_tasks", task.id, { status: "running", started_at: nowIso(), input_summary: inputSummary });
  const finish = (patch: Partial<AgentTask>) => store.update("agent_tasks", task.id, { completed_at: nowIso(), duration_ms: Date.now() - t0, ...patch });

  if (mode === "claude") {
    try {
      const r = await opts.claude();
      await finish({ status: "succeeded", mode_used: "claude", attempts: r.attempts, input_tokens: r.inputTokens, output_tokens: r.outputTokens, output_summary: opts.summarize(r.value), validation_notes: r.notes });
      return r.value;
    } catch (err) {
      // Fall back to the deterministic implementation and record exactly why.
      const r = opts.rules();
      const e = err as Partial<StructuredOutputError> & Error;
      await finish({ status: "fallback", mode_used: "rules", attempts: e.attempts ?? 1, input_tokens: e.inputTokens ?? null, output_tokens: e.outputTokens ?? null, error: `Claude call failed, rules fallback used: ${e.message}`, output_summary: opts.summarize(r.value), validation_notes: r.notes });
      return r.value;
    }
  }
  const r = opts.rules();
  await finish({ status: "succeeded", mode_used: "rules", attempts: 1, output_summary: opts.summarize(r.value), validation_notes: r.notes });
  return r.value;
}

async function runSpecialist(runId: string, mode: RunMode, agent: "data_quality" | "compliance" | "integration", ctx: RunContext, pre: ReturnType<typeof runPrechecks>, signalMap: Map<string, Signal>) {
  const spec = SPECIALISTS[agent];
  const signals = pre.signals.filter((s) => s.domain === agent);
  const rulesFindings = () => validateFindings(signals.map(signalToFinding), ctx, signalMap);

  return step<ValidatedFinding[]>(runId, agent, mode, spec.summarizeInput(ctx, signals), {
    claude: async () => {
      const res = await callStructured({
        system: spec.system, user: spec.buildUser(ctx, pre, signals), schema: SpecialistOutput,
        toolName: "submit_findings", toolDescription: "Submit the complete list of findings for this assessment.",
      });
      const v = validateFindings(res.data.findings, ctx, signalMap);
      // Coverage guard: any deterministic signal the model did not address becomes a rules finding.
      const missed = uncoveredSignals(v.findings, signals);
      const extra = validateFindings(missed.map(signalToFinding), ctx, signalMap).findings.map((f) => ({ ...f, guardrail_notes: [...f.guardrail_notes, "added by coverage guard: signal not addressed by the agent"] }));
      const notes = [...v.notes, ...(missed.length ? [`coverage guard added ${missed.length} finding(s) for unaddressed signals`] : []), ...(res.data.notes ? [`agent note: ${res.data.notes}`] : [])];
      return { value: [...v.findings, ...extra], attempts: res.attempts, inputTokens: res.inputTokens, outputTokens: res.outputTokens, notes };
    },
    rules: () => { const v = rulesFindings(); return { value: v.findings, notes: v.notes }; },
    summarize: (fs) => `${fs.length} findings (${fs.filter((f) => f.severity === "critical").length} critical, ${fs.filter((f) => f.severity === "high").length} high)`,
  });
}

export async function executeRun(runId: string) {
  const store = getStore();
  const run = await store.get("agent_runs", runId);
  if (!run) return;
  const t0 = Date.now();
  try {
    const ctx = await buildContext(run.dataset_id);
    const pre = runPrechecks(ctx);
    const signalMap = new Map(pre.signals.map((s) => [s.check_id, s]));
    await store.update("agent_runs", runId, { products_analyzed: ctx.products.length, products_skipped: ctx.skipped });

    // ---- Phase A: independent specialists in parallel
    const [dq, cmp, intg] = await Promise.all([
      runSpecialist(runId, run.mode, "data_quality", ctx, pre, signalMap),
      runSpecialist(runId, run.mode, "compliance", ctx, pre, signalMap),
      runSpecialist(runId, run.mode, "integration", ctx, pre, signalMap),
    ]);
    const phaseA: IdFinding[] = [
      ...dq.map((f) => ({ ...f, id: newId(), agent: "data_quality" })),
      ...cmp.map((f) => ({ ...f, id: newId(), agent: "compliance" })),
      ...intg.map((f) => ({ ...f, id: newId(), agent: "integration" })),
    ];

    // ---- Phase B: risk & prioritisation over validated findings
    const riskResult = await step<{ ranking: RiskOutput["ranking"]; summary: string; extra: IdFinding[] }>(runId, "risk", run.mode, `${phaseA.length} findings, ${ctx.products.length} products, ${ctx.suppliers.length} suppliers`, {
      claude: async () => {
        const res = await callStructured({ system: RISK_SYSTEM, user: riskUserPrompt(ctx, phaseA), schema: RiskOut, toolName: "submit_prioritisation", toolDescription: "Submit the ranked launch-blocker list and any additional supplier/schedule risks.", maxTokens: 12000 });
        return { ...finalizeRisk(res.data), attempts: res.attempts, inputTokens: res.inputTokens, outputTokens: res.outputTokens };
      },
      rules: () => finalizeRisk(riskRules(ctx, phaseA)),
      summarize: (v) => `${v.ranking.length} ranked, ${v.ranking.filter((r) => r.launch_blocker).length} blockers, ${v.extra.length} supplier/schedule risks`,
    });
    function finalizeRisk(out: RiskOut) {
      const vr = validateRisk(out, phaseA);
      const extraV = validateFindings(out.additional_findings, ctx, signalMap);
      const extra = extraV.findings.map((f) => {
        if (f.finding_type === "potential_risk") return { ...f, id: newId(), agent: "risk" };
        return { ...f, finding_type: "potential_risk" as const, id: newId(), agent: "risk", guardrail_notes: [...f.guardrail_notes, "risk agent may only add potential_risk findings; type changed"] };
      });
      return { value: { ranking: vr.ranking, summary: out.summary, extra }, notes: [...vr.notes, ...extraV.notes] };
    }

    const all = [...phaseA, ...riskResult.extra];
    const rankBy = new Map(riskResult.ranking.map((r) => [r.finding_id, r]));
    const ts = nowIso();
    const findingRows: Finding[] = all.map((f) => ({
      id: f.id, run_id: runId, dataset_id: run.dataset_id, agent: f.agent as AgentName, title: f.title, description: f.description,
      finding_type: f.finding_type, severity: f.severity, confidence: f.confidence, evidence: f.evidence, check_ids: f.check_ids,
      affected_skus: f.affected_skus, recommendation: f.recommendation.summary, status: "open",
      launch_blocker: rankBy.get(f.id)?.launch_blocker ?? false, priority_rank: rankBy.get(f.id)?.rank ?? null,
      guardrail_notes: f.guardrail_notes, created_at: ts,
    }));

    // ---- Recommendations (pending human approval, unless a decision carries over)
    const pimBySku = new Map(ctx.products.map((p) => [p.sku, p]));
    const recs: Recommendation[] = all.map((f) => {
      const pc = f.recommendation.proposed_change;
      return {
        id: newId(), finding_id: f.id, run_id: runId, dataset_id: run.dataset_id, action_type: f.recommendation.action_type, summary: f.recommendation.summary,
        proposed_change: pc ? { system: "PIM", sku: pc.sku, field: pc.field, current_value: (() => { const v = (pimBySku.get(pc.sku) as unknown as Record<string, unknown>)?.[pc.field]; return v === null || v === undefined || v === "" ? null : String(v); })(), proposed_value: pc.proposed_value, source_ref: pc.source_ref } : null,
        status: "pending", reviewer: null, review_note: null, reviewed_at: null, created_at: ts,
      };
    });
    // Review carry-over (M3.2): decisions and statuses from the previous completed run move to matching findings.
    const prevRun = (await store.list("agent_runs", { dataset_id: run.dataset_id }, { orderBy: "started_at", ascending: false }))
      .find((r) => r.id !== runId && (r.status === "completed" || r.status === "completed_with_errors"));
    const carried = prevRun
      ? carryForward(
          { findings: await store.list("findings", { run_id: prevRun.id }), recommendations: await store.list("recommendations", { run_id: prevRun.id }), actions: await store.list("actions", { dataset_id: run.dataset_id }) },
          { findings: findingRows, recommendations: recs },
        )
      : null;
    const rows = carried?.findings ?? findingRows;

    // ---- Deterministic scores: status-aware, like the dashboard (dismissed/resolved findings do not count)
    const productScores = scoreProducts(ctx.products.map((p) => p.sku), rows);
    const risk: RiskOutput = { ranking: riskResult.ranking, summary: riskResult.summary };
    const scores = { products: productScores, quality: pre.quality, average_readiness: averageReadiness(productScores) };

    // ---- Phase C: product manager synthesis over open and in-review findings only
    const view = activeForSynthesis(all, rows, risk);
    const closed = view.excluded.dismissed + view.excluded.resolved;
    const assessment = await step<PMAssessment>(runId, "product_manager", run.mode, `${view.active.length} findings${closed ? ` (${closed} dismissed/resolved not counted)` : ""}, ${view.risk.ranking.length} ranked, ${productScores.length} product scores`, {
      claude: async () => {
        const res = await callStructured({ system: PM_SYSTEM, user: pmUserPrompt(ctx, view.active, view.risk, productScores, pre.quality), schema: PMOut, toolName: "submit_assessment", toolDescription: "Submit the consolidated readiness assessment.", maxTokens: 12000 });
        const v = validatePM(res.data, view.activeIds, productScores);
        return { value: v.assessment, attempts: res.attempts, inputTokens: res.inputTokens, outputTokens: res.outputTokens, notes: v.notes };
      },
      rules: () => ({ value: pmRules(ctx, view.active, view.risk, productScores, pre.quality, view.excluded), notes: [] }),
      summarize: (a) => `${a.overall_status.toUpperCase()}: ${a.headline}`,
    });

    // ---- Persist findings and recommendations
    await store.insert("findings", rows);
    await store.insert("recommendations", carried?.recommendations ?? recs);
    if (prevRun && carried) {
      for (const r of carried.actionRelinks) {
        await store.update("actions", r.action_id, { finding_id: r.to_finding_id, recommendation_id: r.to_recommendation_id, updated_at: nowIso() });
        await store.insert("audit_log", [{ id: newId(), entity: "action", entity_id: r.action_id, event: "relinked", actor: "orchestrator", detail: { from_run_id: prevRun.id, to_run_id: runId, from_finding_id: r.from_finding_id, to_finding_id: r.to_finding_id, from_recommendation_id: r.from_recommendation_id, to_recommendation_id: r.to_recommendation_id }, at: nowIso() }]);
      }
      await store.insert("audit_log", [{ id: newId(), entity: "agent_run", entity_id: runId, event: "review_carried_forward", actor: "orchestrator", detail: {
        from_run_id: prevRun.id, matched: carried.matched, statuses_carried: carried.links.filter((l) => l.status !== "open").length,
        decisions_carried: carried.links.filter((l) => l.decision).length, actions_relinked: carried.actionRelinks.length,
        unmatched_previous: carried.unmatchedPrevious.length, ambiguous_keys: carried.ambiguousKeys, links: carried.links,
      }, at: nowIso() }]);
    }

    const tasks = await store.list("agent_tasks", { run_id: runId });
    const degraded = tasks.some((t) => t.status === "fallback" || t.status === "failed");
    await store.update("agent_runs", runId, { status: degraded ? "completed_with_errors" : "completed", completed_at: nowIso(), duration_ms: Date.now() - t0, assessment, risk, scores });
    await store.insert("audit_log", [{ id: newId(), entity: "agent_run", entity_id: runId, event: "run_completed", actor: "orchestrator", detail: { mode: run.mode, findings: findingRows.length, recommendations: recs.length, degraded }, at: nowIso() }]);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    for (const t of await store.list("agent_tasks", { run_id: runId })) {
      if (t.status === "queued" || t.status === "running") await store.update("agent_tasks", t.id, { status: "failed", error: `Run aborted: ${message}`, completed_at: nowIso() });
    }
    await store.update("agent_runs", runId, { status: "failed", completed_at: nowIso(), duration_ms: Date.now() - t0, error: message });
  }
}
