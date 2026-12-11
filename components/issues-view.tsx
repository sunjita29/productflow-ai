"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Ban, Search, ShieldCheck } from "lucide-react";
import { AGENTS } from "@/lib/agents/registry";
import { api, useReviewer } from "@/lib/client";
import { AGENT_NAMES, FINDING_TYPES, SEVERITIES, type Finding, type Recommendation } from "@/lib/types";
import { AgentBadge, SeverityBadge, StatusBadge, TypeBadge, TYPE_HINTS } from "./badges";
import { EvidenceTable } from "./evidence-table";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

function Filter({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-8 min-w-[130px] text-xs" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent><SelectItem value="all">All {label.toLowerCase()}</SelectItem>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

export function IssuesView({ findings, recommendations, links, initialFinding, initialBlockers }: { findings: Finding[]; recommendations: Recommendation[]; links: Record<string, string>; initialFinding: string | null; initialBlockers: boolean }) {
  const router = useRouter();
  const [reviewer] = useReviewer();
  const [q, setQ] = useState("");
  const [agent, setAgent] = useState("all");
  const [sev, setSev] = useState("all");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("active");
  const [blockersOnly, setBlockersOnly] = useState(initialBlockers);
  const [openId, setOpenId] = useState<string | null>(initialFinding);
  const recBy = useMemo(() => new Map(recommendations.map((r) => [r.finding_id, r])), [recommendations]);

  const rows = useMemo(() => findings
    .filter((f) => agent === "all" || f.agent === agent)
    .filter((f) => sev === "all" || f.severity === sev)
    .filter((f) => type === "all" || f.finding_type === type)
    .filter((f) => status === "all" || (status === "active" ? f.status === "open" || f.status === "in_review" : f.status === status))
    .filter((f) => !blockersOnly || f.launch_blocker)
    .filter((f) => !q || `${f.title} ${f.description} ${f.affected_skus.join(" ")}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.launch_blocker) - Number(a.launch_blocker) || (a.priority_rank ?? 999) - (b.priority_rank ?? 999) || SEV_ORDER[a.severity] - SEV_ORDER[b.severity]), [findings, agent, sev, type, status, blockersOnly, q]);

  const open = findings.find((f) => f.id === openId) ?? null;
  const setFindingStatus = async (f: Finding, s: Finding["status"]) => {
    try { await api(`/api/findings/${f.id}`, "PATCH", { status: s, actor: reviewer }); toast.success(`Marked ${s.replace("_", " ")}`); router.refresh(); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative"><Search className="text-muted-foreground absolute top-2 left-2.5 size-4" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, SKU…" className="h-8 w-56 pl-8 text-xs" /></div>
        <Filter label="Agents" value={agent} onChange={setAgent} options={AGENT_NAMES.filter((a) => a !== "product_manager").map((a) => ({ value: a, label: AGENTS[a].short }))} />
        <Filter label="Severities" value={sev} onChange={setSev} options={SEVERITIES.map((s) => ({ value: s, label: s }))} />
        <Filter label="Types" value={type} onChange={setType} options={FINDING_TYPES.map((t) => ({ value: t, label: TYPE_HINTS[t].label }))} />
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-8 min-w-[130px] text-xs" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>{[["active", "Open & in review"], ["all", "All statuses"], ["open", "Open"], ["in_review", "In review"], ["resolved", "Resolved"], ["dismissed", "Dismissed"]].map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
        </Select>
        <label className="ml-1 flex items-center gap-1.5 text-xs"><input type="checkbox" checked={blockersOnly} onChange={(e) => setBlockersOnly(e.target.checked)} className="accent-[#2a4fd6]" />Launch blockers only</label>
        <span className="text-muted-foreground ml-auto text-xs tabular">{rows.length} of {findings.length}</span>
      </div>

      <div className="bg-card rounded-xl border shadow-xs">
        <Table>
          <TableHeader><TableRow><TableHead className="w-10">#</TableHead><TableHead>Issue</TableHead><TableHead>Severity</TableHead><TableHead>Type</TableHead><TableHead>Agent</TableHead><TableHead>Products</TableHead><TableHead className="text-right">Conf.</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((f) => (
              <TableRow key={f.id} className="cursor-pointer" onClick={() => setOpenId(f.id)}>
                <TableCell className="tabular text-muted-foreground text-xs">{f.priority_rank ?? ""}</TableCell>
                <TableCell className="max-w-[420px]">
                  <div className="flex items-center gap-1.5">{f.launch_blocker && <Ban className="size-3.5 shrink-0 text-[#dc3c3d]" aria-label="Launch blocker" />}<span className="truncate text-sm font-medium">{f.title}</span></div>
                  <div className="text-muted-foreground truncate text-xs">{f.recommendation}</div>
                </TableCell>
                <TableCell><SeverityBadge severity={f.severity} /></TableCell>
                <TableCell><TypeBadge type={f.finding_type} /></TableCell>
                <TableCell><AgentBadge agent={f.agent} /></TableCell>
                <TableCell className="font-mono text-xs">{f.affected_skus.slice(0, 2).join(", ")}{f.affected_skus.length > 2 ? ` +${f.affected_skus.length - 2}` : f.affected_skus.length ? "" : "—"}</TableCell>
                <TableCell className="tabular text-right text-xs">{Math.round(f.confidence * 100)}%</TableCell>
                <TableCell><StatusBadge status={f.status} /></TableCell>
              </TableRow>
            ))}
            {!rows.length && <TableRow><TableCell colSpan={8} className="text-muted-foreground py-10 text-center text-sm">No issues match these filters.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        {open && (
          <DialogContent side="right">
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-1.5"><SeverityBadge severity={open.severity} /><TypeBadge type={open.finding_type} /><AgentBadge agent={open.agent} /><StatusBadge status={open.status} />{open.launch_blocker && <span className="inline-flex items-center gap-1 rounded-md bg-[#dc3c3d] px-1.5 py-0.5 text-xs font-medium text-white"><Ban className="size-3" />Launch blocker{open.priority_rank ? ` · #${open.priority_rank}` : ""}</span>}</div>
              <DialogTitle className="mt-2 leading-snug">{open.title}</DialogTitle>
              <DialogDescription>{TYPE_HINTS[open.finding_type].hint} · confidence {Math.round(open.confidence * 100)}%</DialogDescription>
            </DialogHeader>
            <p className="text-sm leading-relaxed">{open.description}</p>

            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Evidence &amp; traceability</h4>
              <EvidenceTable evidence={open.evidence} links={links} />
              {open.check_ids.length > 0 && <p className="text-muted-foreground mt-2 text-xs">Deterministic checks: {open.check_ids.map((c) => <code key={c} className="bg-muted mr-1 rounded px-1 py-0.5">{c}</code>)}</p>}
            </section>

            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Affected products</h4>
              <div className="flex flex-wrap gap-1.5">{open.affected_skus.map((s) => <Link key={s} href={`/products/${s}`} className="bg-muted rounded px-2 py-0.5 font-mono text-xs hover:underline">{s}</Link>)}{!open.affected_skus.length && <span className="text-muted-foreground text-xs">No PIM product (record-level issue)</span>}</div>
            </section>

            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Recommendation</h4>
              <p className="text-sm">{open.recommendation}</p>
              {recBy.get(open.id) && (() => { const r = recBy.get(open.id)!; return (
                <div className="bg-muted/50 mt-2 flex flex-wrap items-center gap-2 rounded-md p-2 text-xs">
                  <span className="font-medium">{r.action_type.replace(/_/g, " ")}</span>
                  {r.proposed_change && <span className="font-mono">{r.proposed_change.field}: {r.proposed_change.current_value ?? "(empty)"} → {r.proposed_change.proposed_value}</span>}
                  <StatusBadge status={r.status} />
                  {r.status === "pending" && <Link href={`/approvals?rec=${r.id}`} className="text-primary ml-auto hover:underline">Review in approvals →</Link>}
                </div>
              ); })()}
            </section>

            {open.guardrail_notes.length > 0 && (
              <section className="rounded-md border border-blue-100 bg-blue-50/60 p-3">
                <h4 className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-blue-900"><ShieldCheck className="size-3.5" />Guardrail interventions</h4>
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-blue-900">{open.guardrail_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </section>
            )}

            <div className="mt-auto flex flex-wrap gap-2 border-t pt-4">
              {open.status !== "in_review" && open.status !== "resolved" && <Button size="sm" variant="outline" onClick={() => setFindingStatus(open, "in_review")}>Mark in review</Button>}
              {open.status !== "resolved" && <Button size="sm" variant="outline" onClick={() => setFindingStatus(open, "resolved")}>Mark resolved</Button>}
              {open.status !== "dismissed" && <Button size="sm" variant="ghost" onClick={() => setFindingStatus(open, "dismissed")}>Dismiss</Button>}
              {(open.status === "resolved" || open.status === "dismissed") && <Button size="sm" variant="ghost" onClick={() => setFindingStatus(open, "open")}>Reopen</Button>}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
