"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDown, ArrowRight, ShieldCheck } from "lucide-react";
import { AGENTS } from "@/lib/agents/registry";
import type { AgentRun, AgentTask } from "@/lib/types";
import { formatDateTime, formatDuration } from "@/lib/utils";
import { RULES_RUN_NOTE } from "@/lib/mode-wording";
import { AGENT_DOT, StatusBadge } from "./badges";

function TaskCard({ task }: { task: AgentTask }) {
  const info = AGENTS[task.agent];
  return (
    <div className={`bg-card flex flex-col rounded-xl border p-4 shadow-xs ${task.status === "running" ? "ring-2 ring-blue-200" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full" style={{ background: AGENT_DOT[task.agent] }} />
          <span className="text-sm font-semibold">{info.title}</span>
        </div>
        <StatusBadge status={task.status} />
      </div>
      <dl className="text-muted-foreground mt-3 grid grid-cols-3 gap-2 text-xs">
        <div><dt>Duration</dt><dd className="tabular text-foreground">{formatDuration(task.duration_ms)}</dd></div>
        <div><dt>Mode</dt><dd className="text-foreground">{task.mode_used === "rules" ? "rules (deterministic)" : task.mode_used ?? "—"}{task.attempts > 1 ? ` · ${task.attempts} tries` : ""}</dd></div>
        <div><dt>Tokens in/out</dt><dd className="tabular text-foreground">{task.input_tokens != null ? `${(task.input_tokens / 1000).toFixed(1)}k / ${((task.output_tokens ?? 0) / 1000).toFixed(1)}k` : "—"}</dd></div>
      </dl>
      {task.input_summary && <p className="text-muted-foreground mt-3 text-xs"><span className="text-foreground font-medium">Input:</span> {task.input_summary}</p>}
      {task.output_summary && <p className="text-muted-foreground mt-1 text-xs"><span className="text-foreground font-medium">Output:</span> {task.output_summary}</p>}
      {task.error && <p className="mt-2 flex gap-1.5 rounded-md bg-amber-50 p-2 text-xs text-amber-900"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{task.error}</p>}
      {task.validation_notes.length > 0 && (
        <details className="mt-2 text-xs">
          <summary className="text-muted-foreground flex cursor-pointer items-center gap-1.5 select-none"><ShieldCheck className="size-3.5" />{task.validation_notes.length} guardrail intervention{task.validation_notes.length > 1 ? "s" : ""}</summary>
          <ul className="text-muted-foreground mt-1.5 max-h-40 list-disc space-y-1 overflow-y-auto pl-5">{task.validation_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function RunMonitor({ initial }: { initial: { run: AgentRun; tasks: AgentTask[] } }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  useEffect(() => setData(initial), [initial]);
  useEffect(() => {
    if (data.run.status !== "running") return;
    const t = setInterval(async () => {
      try {
        const res = await fetch(`/api/runs/${data.run.id}`);
        if (!res.ok) return;
        const next = (await res.json()) as typeof initial;
        setData(next);
        if (next.run.status !== "running") router.refresh();
      } catch { /* transient */ }
    }, 1500);
    return () => clearInterval(t);
  }, [data.run.id, data.run.status, router]);

  const { run, tasks } = data;
  const t = (a: AgentTask["agent"]) => tasks.find((x) => x.agent === a)!;
  const tokens = tasks.reduce((s, x) => s + (x.input_tokens ?? 0) + (x.output_tokens ?? 0), 0);
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <StatusBadge status={run.status} />
        <span className="text-muted-foreground">Started {formatDateTime(run.started_at)}</span>
        <span className="text-muted-foreground">Duration <span className="tabular text-foreground">{formatDuration(run.duration_ms ?? (run.status === "running" ? Date.now() - new Date(run.started_at).getTime() : null))}</span></span>
        <span className="text-muted-foreground">Mode <span className="text-foreground">{run.mode === "claude" ? `Claude · ${run.model}${tasks.some((x) => x.status === "fallback") ? ` (${tasks.filter((x) => x.status === "fallback").length} agents fell back to rules)` : ""}` : "Rules"}</span></span>
        <span className="text-muted-foreground">Products <span className="tabular text-foreground">{run.products_analyzed}</span>{run.products_skipped ? ` (+${run.products_skipped} over run cap)` : ""}</span>
        {tokens > 0 && <span className="text-muted-foreground">Tokens <span className="tabular text-foreground">{(tokens / 1000).toFixed(1)}k</span></span>}
      </div>
      {run.mode === "rules" && <p className="mb-4 rounded-md border bg-slate-50 px-3 py-2 text-sm text-slate-700">{RULES_RUN_NOTE}</p>}
      {run.error && <p className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-900">Run failed: {run.error}</p>}
      <div className="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wide">Phase A · specialists in parallel</div>
      <div className="grid gap-3 md:grid-cols-3">{(["data_quality", "compliance", "integration"] as const).map((a) => <TaskCard key={a} task={t(a)} />)}</div>
      <div className="text-muted-foreground my-2 flex justify-center"><ArrowDown className="size-4" /></div>
      <div className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr]">
        <div><div className="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wide">Phase B · prioritisation</div><TaskCard task={t("risk")} /></div>
        <div className="text-muted-foreground hidden items-center pt-6 md:flex"><ArrowRight className="size-4" /></div>
        <div><div className="text-muted-foreground mb-2 text-xs font-semibold uppercase tracking-wide">Phase C · synthesis</div><TaskCard task={t("product_manager")} /></div>
      </div>
    </div>
  );
}
