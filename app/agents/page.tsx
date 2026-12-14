import Link from "next/link";
import { AGENT_DOT, StatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { RunAssessmentButton } from "@/components/run-assessment-button";
import { RunMonitor } from "@/components/run-monitor";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { claudeEnabled } from "@/lib/ai/claude";
import { AGENTS, AGENT_ORDER } from "@/lib/agents/registry";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getRuns, getRunWithTasks } from "@/lib/queries";
import { runHistoryRow } from "@/lib/run-history";

export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { active } = await getActiveDataset();
  const ai = claudeEnabled();
  const header = (
    <PageHeader
      title="Agent activity"
      description="Each assessment runs a fixed DAG: three specialists in parallel, then risk prioritisation, then product-manager synthesis. Every step is logged with timing, tokens, fallbacks and guardrail interventions."
      actions={active && (<>{ai && <RunAssessmentButton datasetId={active.id} claude={ai} mode="rules" label="Run in rules mode" />}<RunAssessmentButton datasetId={active.id} claude={ai} label={ai ? "Run with Claude" : "Run assessment"} /></>)}
    />
  );
  if (!active) return (<>{header}<EmptyState title="No dataset" body="Load the sample dataset to run the agents." /></>);

  const runs = await getRuns(active.id);
  const { run: runParam } = await searchParams;
  const selected = runs.find((r) => r.id === runParam) ?? runs[0];
  const detail = selected ? await getRunWithTasks(selected.id) : null;
  const store = getStore();
  const counts = new Map<string, number>();
  for (const r of runs.slice(0, 10)) counts.set(r.id, (await store.list("findings", { run_id: r.id })).length);

  return (
    <>
      {header}
      {!ai && <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">No <code>ANTHROPIC_API_KEY</code> is configured on the server, so agents run their deterministic rules implementation. Add a key to <code>.env.local</code> to run them with Claude.</p>}
      <Card>
        <CardHeader><CardTitle className="text-sm">{selected ? `Run ${selected.id.slice(0, 8)}` : "No runs yet"}</CardTitle><CardDescription>Execution pipeline</CardDescription></CardHeader>
        <CardContent>{detail ? <RunMonitor initial={detail} /> : <p className="text-muted-foreground text-sm">Start an assessment to see the agents work.</p>}</CardContent>
      </Card>

      {runs.length > 0 && (
        <Card className="mt-5">
          <CardHeader><CardTitle className="text-sm">Run history</CardTitle></CardHeader>
          <CardContent className="px-2">
            {/* Narrow screens: one stacked card per run, same fields as the table (no sideways scrolling). */}
            <ul className="space-y-2 px-2 md:hidden" aria-label="Run history">
              {runs.slice(0, 10).map((r) => { const h = runHistoryRow(r, counts.get(r.id)); return (
                <li key={h.id} className={`rounded-lg border p-3 text-sm ${r.id === selected?.id ? "bg-muted/60" : ""}`}>
                  <div className="flex items-center justify-between gap-2"><Link className="font-mono text-xs hover:underline" href={`/agents?run=${h.id}`}>{h.shortId}</Link><StatusBadge status={h.status} /></div>
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Started</dt><dd>{h.started}</dd>
                    <dt className="text-muted-foreground">Mode</dt><dd>{h.mode}</dd>
                    <dt className="text-muted-foreground">Duration</dt><dd className="tabular">{h.duration}</dd>
                    <dt className="text-muted-foreground">Findings</dt><dd className="tabular">{h.findings}</dd>
                    <dt className="text-muted-foreground">Overall</dt><dd>{h.overall}</dd>
                  </dl>
                </li>
              ); })}
            </ul>
            <div className="hidden md:block">
            <Table>
              <TableHeader><TableRow><TableHead>Run</TableHead><TableHead>Started</TableHead><TableHead>Mode</TableHead><TableHead>Status</TableHead><TableHead>Duration</TableHead><TableHead className="text-right">Findings</TableHead><TableHead>Overall</TableHead></TableRow></TableHeader>
              <TableBody>
                {runs.slice(0, 10).map((r) => { const h = runHistoryRow(r, counts.get(r.id)); return (
                  <TableRow key={h.id} data-state={r.id === selected?.id ? "selected" : undefined}>
                    <TableCell><Link className="font-mono text-xs hover:underline" href={`/agents?run=${h.id}`}>{h.shortId}</Link></TableCell>
                    <TableCell className="text-sm">{h.started}</TableCell>
                    <TableCell className="text-sm">{h.mode}</TableCell>
                    <TableCell><StatusBadge status={h.status} /></TableCell>
                    <TableCell className="tabular text-sm">{h.duration}</TableCell>
                    <TableCell className="tabular text-right text-sm">{h.findings}</TableCell>
                    <TableCell className="text-sm">{h.overall}</TableCell>
                  </TableRow>
                ); })}
              </TableBody>
            </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <h2 className="mt-8 mb-3 text-sm font-semibold">Agent registry</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {AGENT_ORDER.map((n) => { const a = AGENTS[n]; return (
          <Card key={n} className="gap-3">
            <CardHeader><div className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: AGENT_DOT[n] }} /><CardTitle className="text-sm">{a.title}</CardTitle><span className="text-muted-foreground ml-auto text-xs">Phase {a.phase}</span></div><CardDescription>{a.responsibility}</CardDescription></CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div><div className="text-muted-foreground mb-1 font-semibold uppercase tracking-wide">Input</div><ul className="list-disc space-y-0.5 pl-4">{a.inputs.map((x) => <li key={x}>{x}</li>)}</ul></div>
              <div><div className="text-muted-foreground mb-1 font-semibold uppercase tracking-wide">Output</div><ul className="list-disc space-y-0.5 pl-4">{a.outputs.map((x) => <li key={x}>{x}</li>)}</ul></div>
              <div><div className="text-muted-foreground mb-1 font-semibold uppercase tracking-wide">Boundaries</div><ul className="list-disc space-y-0.5 pl-4">{a.boundaries.map((x) => <li key={x}>{x}</li>)}</ul></div>
            </CardContent>
          </Card>
        ); })}
      </div>
    </>
  );
}
