"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, DatabaseZap, History } from "lucide-react";
import { api, useReviewer } from "@/lib/client";
import type { Action, AuditEntry, Finding, Recommendation } from "@/lib/types";
import { daysUntil, formatDate, formatDateTime } from "@/lib/utils";
import { SeverityBadge, StatusBadge } from "./badges";
import { KpiCard } from "./page-header";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Textarea } from "./ui/textarea";

const STATUSES: Action["status"][] = ["todo", "in_progress", "blocked", "done"];

/** The note to show for an audit entry. Action closures logged before the top-level `note` field existed kept it in `after.resolution_note`. */
function auditNote(e: AuditEntry): string | null {
  if (typeof e.detail.note === "string" && e.detail.note) return e.detail.note;
  const after = e.detail.after as { resolution_note?: unknown } | undefined;
  return e.entity === "action" && typeof after?.resolution_note === "string" && after.resolution_note ? after.resolution_note : null;
}

export function ActionsView({ actions, recommendations, findings, audit }: { actions: Action[]; recommendations: Recommendation[]; findings: Finding[]; audit: AuditEntry[] }) {
  const router = useRouter();
  const [reviewer] = useReviewer();
  const [closing, setClosing] = useState<Action | null>(null);
  const [applying, setApplying] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [applyNote, setApplyNote] = useState("");
  const [filter, setFilter] = useState<string>("open");
  const recBy = useMemo(() => new Map(recommendations.map((r) => [r.id, r])), [recommendations]);
  const fBy = useMemo(() => new Map(findings.map((f) => [f.id, f])), [findings]);

  const patch = async (a: Action, body: Record<string, unknown>, msg: string) => {
    try { await api(`/api/actions/${a.id}`, "PATCH", { actor: reviewer, ...body }); toast.success(msg); router.refresh(); return true; }
    catch (e) { toast.error((e as Error).message); return false; }
  };
  const apply = async (a: Action, close: boolean) => {
    try {
      await api(`/api/actions/${a.id}/apply`, "POST", close ? { actor: reviewer, close: true, resolution_note: applyNote } : { actor: reviewer });
      toast.success(close ? "Change applied to PIM, action closed and logged" : "Change applied to PIM and logged. The action stays open until you close it.");
      setApplying(null); router.refresh();
    } catch (e) { toast.error((e as Error).message); }
  };
  const openApply = (a: Action) => {
    const pc = recBy.get(a.recommendation_id)?.proposed_change;
    setApplyNote(pc ? `Applied ${pc.field} = ${pc.proposed_value} to ${pc.sku} from ${pc.source_ref}; verified against the source record.` : "");
    setApplying(a);
  };
  const overdue = actions.filter((a) => a.status !== "done" && a.due_date && (daysUntil(a.due_date) ?? 0) < 0).length;
  const rows = actions.filter((a) => filter === "all" || (filter === "open" ? a.status !== "done" : a.status === filter));

  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiCard label="To do" value={actions.filter((a) => a.status === "todo").length} />
        <KpiCard label="In progress" value={actions.filter((a) => a.status === "in_progress").length} />
        <KpiCard label="Blocked" value={actions.filter((a) => a.status === "blocked").length} tone={actions.some((a) => a.status === "blocked") ? "critical" : "default"} />
        <KpiCard label="Done" value={actions.filter((a) => a.status === "done").length} tone="good" />
        <KpiCard label="Overdue" value={overdue} tone={overdue ? "critical" : "default"} />
      </div>

      <div className="mb-3 flex gap-1">
        {[["open", "Open"], ["all", "All"], ...STATUSES.map((s) => [s, s.replace("_", " ")])].map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} className={`rounded-full border px-2.5 py-1 text-xs capitalize ${filter === v ? "border-primary bg-accent text-accent-foreground" : "bg-card text-muted-foreground"}`}>{l}</button>
        ))}
      </div>

      <div className="bg-card rounded-xl border shadow-xs">
        <Table>
          <TableHeader><TableRow><TableHead>Action</TableHead><TableHead>Owner</TableHead><TableHead>Due</TableHead><TableHead>Status</TableHead><TableHead>Data change</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {rows.map((a) => {
              const rec = recBy.get(a.recommendation_id);
              const f = fBy.get(a.finding_id);
              const d = daysUntil(a.due_date);
              return (
                <TableRow key={a.id}>
                  <TableCell className="max-w-[380px]">
                    <div className="flex items-center gap-1.5">{f && <SeverityBadge severity={f.severity} />}<Link href={`/issues?finding=${a.finding_id}`} className="truncate text-sm font-medium hover:underline">{a.title}</Link></div>
                    <div className="text-muted-foreground truncate text-xs">{rec?.summary}</div>
                    {a.resolution_note && <div className="mt-0.5 text-xs text-green-800">✓ {a.resolution_note}</div>}
                  </TableCell>
                  <TableCell className="text-sm">{a.owner}</TableCell>
                  <TableCell className={`tabular text-sm ${a.status !== "done" && d !== null && d < 0 ? "font-medium text-[#b42324]" : ""}`}>{formatDate(a.due_date)}{a.status !== "done" && d !== null && d < 0 && <div className="text-xs">overdue</div>}</TableCell>
                  <TableCell>
                    <Select value={a.status} onValueChange={(v) => v === "done" ? (setNote(""), setClosing(a)) : patch(a, { status: v }, `Status → ${v.replace("_", " ")}`)}>
                      <SelectTrigger className="h-7 w-[124px] text-xs" aria-label="Action status"><SelectValue><StatusBadge status={a.status} /></SelectValue></SelectTrigger>
                      <SelectContent>{STATUSES.map((s) => <SelectItem key={s} value={s}>{s.replace("_", " ")}</SelectItem>)}</SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    {rec?.proposed_change ? (a.change_applied
                      ? <div><span className="inline-flex items-center gap-1 text-xs text-green-800"><CheckCircle2 className="size-3.5" />Applied</span>{a.status !== "done" && <div className="text-muted-foreground text-xs">action still open: close it when verified</div>}</div>
                      : <Button size="sm" variant="outline" onClick={() => openApply(a)}><DatabaseZap />Apply to PIM</Button>)
                      : <span className="text-muted-foreground text-xs">—</span>}
                  </TableCell>
                  <TableCell />
                </TableRow>
              );
            })}
            {!rows.length && <TableRow><TableCell colSpan={6} className="text-muted-foreground py-8 text-center text-sm">No actions in this view.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><History className="size-4" />Audit trail</CardTitle></CardHeader>
        <CardContent>
          <ol className="space-y-2.5">
            {audit.map((e) => (
              <li key={e.id} className="flex gap-3 text-sm">
                <span className="text-muted-foreground tabular w-28 shrink-0 text-xs">{formatDateTime(e.at)}</span>
                <span><span className="font-medium">{e.actor}</span> · <span className="text-muted-foreground">{e.entity.replace("_", " ")}</span> {e.event.replace(/_/g, " ")}
                  {e.entity === "action" && e.event === "updated" && (() => { const b = e.detail.before as { status?: string } | undefined; const af = e.detail.after as { status?: string } | undefined; return af?.status && b?.status !== af.status ? <span className="text-muted-foreground"> · status {String(b?.status ?? "").replace("_", " ")} → {af.status.replace("_", " ")}</span> : null; })()}
                  {e.event === "field_updated" && <span className="text-muted-foreground font-mono text-xs"> · {String(e.detail.sku)}.{String(e.detail.field)}: {String(e.detail.before ?? "(empty)")} → {String(e.detail.after)} (approved by {String(e.detail.approved_by)})</span>}
                  {(() => { const n = auditNote(e); return n ? <span className="text-muted-foreground"> · “{n}”</span> : null; })()}
                </span>
              </li>
            ))}
            {!audit.length && <li className="text-muted-foreground text-sm">No events yet.</li>}
          </ol>
        </CardContent>
      </Card>

      <Dialog open={!!closing} onOpenChange={(o) => !o && setClosing(null)}>
        {closing && (
          <DialogContent>
            <DialogHeader><DialogTitle>Close action</DialogTitle><DialogDescription>Closing marks the linked finding as resolved. Describe how it was resolved.</DialogDescription></DialogHeader>
            <div className="grid gap-1.5"><Label htmlFor="res">Resolution note</Label><Textarea id="res" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Supplier provided renewed certificate DOC-8120" /></div>
            <DialogFooter><Button variant="outline" onClick={() => setClosing(null)}>Cancel</Button><Button onClick={async () => { if (await patch(closing, { status: "done", resolution_note: note }, "Action closed")) setClosing(null); }}>Close action</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={!!applying} onOpenChange={(o) => !o && setApplying(null)}>
        {applying && (() => { const pc = recBy.get(applying.recommendation_id)?.proposed_change; return pc ? (
          <DialogContent>
            <DialogHeader><DialogTitle>Apply change to product record?</DialogTitle><DialogDescription>This updates the PIM record for {pc.sku}. The change was approved by {recBy.get(applying.recommendation_id)?.reviewer}. Before and after values are recorded in the audit log.</DialogDescription></DialogHeader>
            <div className="rounded-lg border bg-slate-50 p-3 font-mono text-sm"><div className="text-muted-foreground text-xs">{pc.sku} · {pc.field}</div><div className="mt-1"><span className="text-red-800 line-through">{pc.current_value ?? "(empty)"}</span> → <span className="text-green-800">{pc.proposed_value}</span></div><div className="text-muted-foreground mt-1 text-xs">source: {pc.source_ref}</div></div>
            <p className="text-muted-foreground text-sm"><span className="text-foreground font-medium">Apply only</span> updates the record and leaves the action open (in progress) so someone can check it first. <span className="text-foreground font-medium">Apply and close</span> also closes the action and marks the issue resolved, with the note below.</p>
            <div className="grid gap-1.5"><Label htmlFor="apply-note">Resolution note (needed for Apply and close)</Label><Textarea id="apply-note" value={applyNote} onChange={(e) => setApplyNote(e.target.value)} /></div>
            <DialogFooter className="flex-wrap gap-2"><Button variant="outline" onClick={() => setApplying(null)}>Cancel</Button><Button variant="outline" onClick={() => apply(applying, false)}>Apply only</Button><Button disabled={applyNote.trim().length < 3} onClick={() => apply(applying, true)}>Apply and close</Button></DialogFooter>
          </DialogContent>
        ) : null; })()}
      </Dialog>
    </>
  );
}
