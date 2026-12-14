import Link from "next/link";
import { ArrowRight, Bot, CircleHelp, Gavel } from "lucide-react";
import { AgentBadge, ReadinessBadge, SeverityBadge, TypeBadge } from "@/components/badges";
import { FindingsByAgentChart, LaunchesByMonthChart, QualityChart } from "@/components/dashboard-charts";
import { EmptyState } from "@/components/empty-state";
import { KpiCard, PageHeader } from "@/components/page-header";
import { RunAssessmentButton } from "@/components/run-assessment-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AGENTS, AGENT_ORDER } from "@/lib/agents/registry";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getLatestCompletedRun } from "@/lib/queries";
import { averageReadiness, scoreProducts } from "@/lib/scoring";
import { daysUntil, formatDate, formatDateTime } from "@/lib/utils";
import { claudeEnabled } from "@/lib/ai/claude";
import { referenceDate } from "@/lib/reference-date";
import { isRulesOutput, RULES_MODE_EXPLAINER, RULES_OUTPUT_LABEL } from "@/lib/mode-wording";
import { isActiveStatus } from "@/lib/agents/carry-forward";

export default async function DashboardPage() {
  const { active } = await getActiveDataset();
  if (!active) return (<><PageHeader title="Portfolio readiness" description={claudeEnabled() ? "Assess product data quality, cross-system consistency and compliance evidence readiness with specialised AI agents." : `Assess product data quality, cross-system consistency and compliance evidence readiness with specialised agents. ${RULES_MODE_EXPLAINER}`} /><EmptyState title="No product data yet" body="Load the synthetic sample portfolio (34 products across PIM, ERP and a compliance evidence store) or upload your own CSVs in the data workspace." /></>);

  const run = await getLatestCompletedRun(active.id);
  if (!run || !run.scores) return (<><PageHeader title="Portfolio readiness" description={active.name} actions={<RunAssessmentButton datasetId={active.id} claude={claudeEnabled()} />} /><EmptyState title="No assessment yet" body={`Run the multi-agent assessment to analyse this dataset. Specialist agents run in parallel; the risk and product manager agents synthesise their findings.${claudeEnabled() ? "" : ` ${RULES_MODE_EXPLAINER}`}`} cta="none" /></>);

  const asOf = referenceDate(active); // the date the results are "as of"
  const store = getStore();
  const [findings, products, pendingRecs, actions, tasks] = await Promise.all([
    store.list("findings", { run_id: run.id }),
    store.list("products", { dataset_id: active.id }),
    store.list("recommendations", { run_id: run.id, status: "pending" }),
    store.list("actions", { dataset_id: active.id }),
    store.list("agent_tasks", { run_id: run.id }),
  ]);
  // Which implementation produced the synthesis and the ranking (a Claude run can fall back to rules per agent).
  const rulesBy = (agent: string) => isRulesOutput(tasks.find((t) => t.agent === agent)?.mode_used, run.mode);
  const scores = scoreProducts(run.scores.products.map((p) => p.sku), findings); // live: reflects resolved findings
  const bySku = new Map(scores.map((s) => [s.sku, s]));
  const open = findings.filter((f) => f.status === "open" || f.status === "in_review");
  const blockers = open.filter((f) => f.launch_blocker).sort((a, b) => (a.priority_rank ?? 999) - (b.priority_rank ?? 999));
  const count = (s: string) => scores.filter((p) => p.status === s).length;

  const months = new Map<string, { month: string; blocked: number; at_risk: number; ready: number; sort: string }>();
  for (const p of products) {
    const s = bySku.get(p.sku);
    if (!s || !p.target_launch_date) continue;
    const key = p.target_launch_date.slice(0, 7);
    const m = months.get(key) ?? { month: new Date(key + "-01").toLocaleDateString("en-GB", { month: "short", year: "2-digit" }), blocked: 0, at_risk: 0, ready: 0, sort: key };
    m[s.status]++;
    months.set(key, m);
  }
  const byAgent = AGENT_ORDER.filter((a) => a !== "product_manager").map((a) => {
    const fs = open.filter((f) => f.agent === a);
    return { agent: AGENTS[a].short, critical: fs.filter((f) => f.severity === "critical").length, high: fs.filter((f) => f.severity === "high").length, medium: fs.filter((f) => f.severity === "medium").length, low: fs.filter((f) => f.severity === "low").length };
  });
  const q = run.scores.quality;
  const quality = [
    { dimension: "Completeness", value: q.completeness, hint: "Required PIM fields populated" },
    { dimension: "Validity", value: q.validity, hint: "Values passing format checks (GTIN, HS code, dimensions, weight plausibility)" },
    { dimension: "Consistency", value: q.consistency, hint: "Compared PIM↔ERP values that match" },
    { dimension: "Evidence coverage", value: q.evidence_coverage, hint: "Required evidence on file, approved and not expired (demo rules)" },
  ];
  const upcoming = products.filter((p) => p.target_launch_date).sort((a, b) => a.target_launch_date!.localeCompare(b.target_launch_date!)).slice(0, 8);
  const a = run.assessment;
  const fById = new Map(findings.map((f) => [f.id, f]));
  // Only findings that are still open or in review are shown as blockers.
  const topBlockers = (a?.top_blockers ?? []).filter((b) => { const f = fById.get(b.finding_id); return !!f && isActiveStatus(f.status); });
  // The summary text was written when the run finished; flag it when review changes since then moved the live figures.
  const summaryStale = run.scores.products.some((p, i) => p.status !== scores[i]?.status || p.readiness !== scores[i]?.readiness);

  return (
    <>
      <PageHeader
        title="Portfolio readiness"
        description={<>{active.name} · last assessed {formatDateTime(run.completed_at)} · {run.mode === "claude" ? `Claude (${run.model})${run.status === "completed_with_errors" ? ", rules fallback on some agents" : ""}` : "rules mode"}{active.source === "sample" && <> · results as of {formatDate(asOf)} (fixed date for the synthetic sample)</>}</>}
        actions={<RunAssessmentButton datasetId={active.id} claude={claudeEnabled()} />}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiCard label="Avg readiness" value={<>{averageReadiness(scores)}<span className="text-muted-foreground text-base font-normal">/100</span></>} sub="Deterministic score" />
        <KpiCard label="Ready" value={count("ready")} sub={`of ${scores.length} products`} tone="good" />
        <KpiCard label="At risk" value={count("at_risk")} sub="Open high/medium issues" />
        <KpiCard label="Blocked" value={count("blocked")} sub="Has a launch blocker" tone={count("blocked") ? "critical" : "default"} />
        <KpiCard label="Open launch blockers" value={blockers.length} sub={`${open.length} open issues total`} tone={blockers.length ? "critical" : "default"} />
        <KpiCard label="Pending approvals" value={pendingRecs.length} sub={`${actions.filter((x) => x.status !== "done").length} actions in flight`} />
      </div>

      {a && (
        <Card className="mt-5">
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <Bot className="size-4 text-[#2a4fd6]" />
              <CardTitle>Readiness assessment</CardTitle>
              <ReadinessBadge status={a.overall_status} />
              <span className="text-muted-foreground text-xs">{rulesBy("product_manager") ? `Product Manager Agent · ${RULES_OUTPUT_LABEL}` : "Product Manager Agent synthesis"}</span>
            </div>
            <CardDescription className="text-foreground mt-1 text-base font-medium">{a.headline}</CardDescription>
            {summaryStale && <p className="mt-1 text-xs text-amber-800">This summary was written when the assessment finished. Review changes since then (dismissed, resolved or reopened issues) are reflected in the live figures above, not in this text.</p>}
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-5">
            <div className="min-w-0 lg:col-span-3">
              <p className="text-sm leading-relaxed text-slate-700">{a.executive_summary}</p>
              {a.decisions_needed.length > 0 && (
                <div className="mt-4">
                  <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><Gavel className="size-3.5" />Decisions needed</h4>
                  <ul className="space-y-2">
                    {a.decisions_needed.map((d, i) => (
                      <li key={i} className="bg-muted/60 rounded-md px-3 py-2 text-sm"><span>{d.decision}</span> <span className="text-muted-foreground">· {d.owner_role}</span></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <div className="min-w-0 lg:col-span-2">
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Top blockers</h4>
              <ul className="space-y-2">
                {topBlockers.map((b) => { const f = fById.get(b.finding_id); return f ? (
                  <li key={b.finding_id}><Link href={`/issues?finding=${f.id}`} className="hover:bg-muted/60 block rounded-md border px-3 py-2"><div className="flex items-center gap-2"><SeverityBadge severity={f.severity} /><span className="truncate text-sm font-medium">{f.title}</span></div><p className="text-muted-foreground mt-1 line-clamp-2 text-xs">{b.why_it_matters}</p></Link></li>
                ) : null; })}
                {!topBlockers.length && <li className="text-muted-foreground text-sm">No open blockers.</li>}
              </ul>
              {a.open_questions.length > 0 && (
                <>
                  <h4 className="mt-4 mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><CircleHelp className="size-3.5" />Open questions</h4>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{a.open_questions.slice(0, 4).map((q2, i) => <li key={i}>{q2.question}</li>)}</ul>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Card><CardHeader><CardTitle className="text-sm">Products by launch month and readiness</CardTitle><CardDescription>Count of products, coloured by current readiness status</CardDescription></CardHeader><CardContent><LaunchesByMonthChart data={[...months.values()].sort((x, y) => x.sort.localeCompare(y.sort))} /></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Open issues by agent and severity</CardTitle><CardDescription>Risk distribution across specialist agents</CardDescription></CardHeader><CardContent><FindingsByAgentChart data={byAgent} /></CardContent></Card>
        <Card><CardHeader><CardTitle className="text-sm">Data quality by dimension</CardTitle><CardDescription>Computed by deterministic pre-checks, % passing</CardDescription></CardHeader><CardContent><QualityChart data={quality} /></CardContent></Card>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-sm">Upcoming launches</CardTitle><CardDescription>Next eight products by launch date</CardDescription></CardHeader>
          <CardContent className="px-2">
            <Table>
              <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Launch</TableHead><TableHead className="w-36">Readiness</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
              <TableBody>
                {upcoming.map((p) => { const s = bySku.get(p.sku); const d = daysUntil(p.target_launch_date, new Date(asOf)); return (
                  <TableRow key={p.id}>
                    <TableCell><Link href={`/products/${p.sku}`} className="font-medium hover:underline">{p.name}</Link><div className="text-muted-foreground font-mono text-xs">{p.sku}</div></TableCell>
                    <TableCell className="tabular text-sm">{formatDate(p.target_launch_date)}<div className="text-muted-foreground text-xs">{d !== null ? (d < 0 ? `${-d} days ago` : `in ${d} days`) : ""}</div></TableCell>
                    <TableCell>{s ? <div className="flex items-center gap-2"><Progress value={s.readiness} className="h-1.5" indicatorClassName={s.status === "blocked" ? "bg-[#dc3c3d]" : s.status === "at_risk" ? "bg-[#fbb315]" : "bg-[#0aac23]"} /><span className="tabular w-7 text-right text-xs">{s.readiness}</span></div> : "—"}</TableCell>
                    <TableCell>{s ? <ReadinessBadge status={s.status} /> : <span className="text-muted-foreground text-xs">Not analysed</span>}</TableCell>
                  </TableRow>
                ); })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Launch blockers by priority</CardTitle><CardDescription>{rulesBy("risk") ? `Ranked by the Risk & Prioritisation Agent · ${RULES_OUTPUT_LABEL}` : "Ranked by the Risk & Prioritisation Agent"}</CardDescription></CardHeader>
          <CardContent className="px-2">
            <Table>
              <TableHeader><TableRow><TableHead>#</TableHead><TableHead>Issue</TableHead><TableHead>Type</TableHead><TableHead>Agent</TableHead></TableRow></TableHeader>
              <TableBody>
                {blockers.slice(0, 8).map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="tabular text-muted-foreground text-xs">{f.priority_rank ?? "—"}</TableCell>
                    <TableCell><Link href={`/issues?finding=${f.id}`} className="line-clamp-1 text-sm font-medium hover:underline">{f.title}</Link><div className="mt-0.5 flex items-center gap-1.5"><SeverityBadge severity={f.severity} /><span className="text-muted-foreground font-mono text-xs">{f.affected_skus.slice(0, 3).join(", ")}{f.affected_skus.length > 3 ? ` +${f.affected_skus.length - 3}` : ""}</span></div></TableCell>
                    <TableCell><TypeBadge type={f.finding_type} /></TableCell>
                    <TableCell><AgentBadge agent={f.agent} /></TableCell>
                  </TableRow>
                ))}
                {!blockers.length && <TableRow><TableCell colSpan={4} className="text-muted-foreground py-6 text-center text-sm">No open launch blockers.</TableCell></TableRow>}
              </TableBody>
            </Table>
            {blockers.length > 8 && <Link href="/issues?blockers=1" className="text-primary mt-3 ml-3 inline-flex items-center gap-1 text-sm">View all {blockers.length} blockers <ArrowRight className="size-3.5" /></Link>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
