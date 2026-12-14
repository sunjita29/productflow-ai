"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Ban, Check, X } from "lucide-react";
import { api, useReviewer } from "@/lib/client";
import type { Finding, Recommendation } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";
import { AgentBadge, SeverityBadge, StatusBadge, TypeBadge } from "./badges";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { Textarea } from "./ui/textarea";

const ACTION_LABEL: Record<string, string> = { update_field: "Data correction", request_information: "Request information", request_evidence: "Request evidence", investigate: "Investigate", block_launch: "Block launch" };
const OWNER_DEFAULT: Record<string, string> = { data_quality: "Master data team", compliance: "Compliance team", integration: "Data steward", risk: "Sourcing", product_manager: "Product lead" };
const SEV_ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

export function ApprovalsView({ recommendations, findings, links, focus }: { recommendations: Recommendation[]; findings: Finding[]; links: Record<string, string>; focus: string | null }) {
  const router = useRouter();
  const [reviewer] = useReviewer();
  const [tab, setTab] = useState("pending");
  const [kind, setKind] = useState("all");
  const [dialog, setDialog] = useState<{ rec: Recommendation; decision: "approve" | "reject" } | null>(null);
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const fBy = useMemo(() => new Map(findings.map((f) => [f.id, f])), [findings]);

  const list = recommendations
    .filter((r) => r.status === tab)
    .filter((r) => kind === "all" || r.action_type === kind)
    .sort((a, b) => (a.id === focus ? -1 : b.id === focus ? 1 : 0) || Number(fBy.get(b.finding_id)?.launch_blocker) - Number(fBy.get(a.finding_id)?.launch_blocker) || SEV_ORDER[fBy.get(a.finding_id)!.severity] - SEV_ORDER[fBy.get(b.finding_id)!.severity]);
  const counts = { pending: 0, approved: 0, rejected: 0 } as Record<string, number>;
  recommendations.forEach((r) => counts[r.status]++);

  const openDialog = (rec: Recommendation, decision: "approve" | "reject") => {
    const f = fBy.get(rec.finding_id);
    setOwner(f ? OWNER_DEFAULT[f.agent] : "");
    const d = new Date(); d.setDate(d.getDate() + (f?.severity === "critical" ? 3 : f?.severity === "high" ? 7 : 14));
    setDue(d.toISOString().slice(0, 10));
    setNote("");
    setDialog({ rec, decision });
  };
  const submit = async () => {
    if (!dialog) return;
    setBusy(true);
    try {
      await api(`/api/recommendations/${dialog.rec.id}`, "POST", { decision: dialog.decision, reviewer, note: note || undefined, owner: dialog.decision === "approve" ? owner : undefined, due_date: dialog.decision === "approve" && due ? due : undefined });
      toast.success(dialog.decision === "approve" ? "Approved. Action created" : "Rejected");
      setDialog(null);
      router.refresh();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="pending">Pending <span className="tabular text-muted-foreground ml-1">{counts.pending}</span></TabsTrigger>
            <TabsTrigger value="approved">Approved <span className="tabular text-muted-foreground ml-1">{counts.approved}</span></TabsTrigger>
            <TabsTrigger value="rejected">Rejected <span className="tabular text-muted-foreground ml-1">{counts.rejected}</span></TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap gap-1">
          {["all", ...Object.keys(ACTION_LABEL)].map((k) => (
            <button key={k} onClick={() => setKind(k)} className={`rounded-full border px-2.5 py-1 text-xs ${kind === k ? "border-primary bg-accent text-accent-foreground" : "bg-card text-muted-foreground"}`}>{k === "all" ? "All types" : ACTION_LABEL[k]}</button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {list.map((r) => { const f = fBy.get(r.finding_id)!; return (
          <div key={r.id} className={`bg-card rounded-xl border p-4 shadow-xs ${r.id === focus ? "ring-primary/40 ring-2" : ""}`}>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1 basis-full sm:basis-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="bg-accent text-accent-foreground rounded-md px-1.5 py-0.5 text-xs font-medium">{ACTION_LABEL[r.action_type]}</span>
                  <SeverityBadge severity={f.severity} /><TypeBadge type={f.finding_type} /><AgentBadge agent={f.agent} />
                  {f.launch_blocker && <span className="inline-flex items-center gap-1 text-xs font-medium text-[#a3201f]"><Ban className="size-3" />Blocker</span>}
                </div>
                <Link href={`/issues?finding=${f.id}`} className="mt-1.5 block font-medium hover:underline">{f.title}</Link>
                <p className="text-muted-foreground mt-0.5 text-sm">{r.summary}</p>
                {r.proposed_change && (
                  <div className="mt-3 inline-flex flex-wrap items-center gap-2 rounded-lg border bg-slate-50 px-3 py-2 text-sm">
                    <span className="text-muted-foreground font-mono text-xs">PIM · {r.proposed_change.sku} · {r.proposed_change.field}</span>
                    <span className="rounded bg-red-50 px-1.5 font-mono text-red-800 line-through decoration-red-300">{r.proposed_change.current_value ?? "(empty)"}</span>
                    <ArrowRight className="text-muted-foreground size-3.5" />
                    <span className="rounded bg-green-50 px-1.5 font-mono text-green-800">{r.proposed_change.proposed_value}</span>
                    <span className="text-muted-foreground text-xs">from {links[r.proposed_change.source_ref] ? <Link href={links[r.proposed_change.source_ref]} className="text-primary font-mono hover:underline">{r.proposed_change.source_ref}</Link> : <span className="font-mono">{r.proposed_change.source_ref}</span>}</span>
                  </div>
                )}
                {r.status !== "pending" && <p className="text-muted-foreground mt-2 text-xs"><StatusBadge status={r.status} /> by {r.reviewer} · {formatDateTime(r.reviewed_at)}{r.review_note ? ` · "${r.review_note}"` : ""}</p>}
              </div>
              {r.status === "pending" && (
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => openDialog(r, "reject")}><X />Reject</Button>
                  <Button size="sm" onClick={() => openDialog(r, "approve")}><Check />Approve</Button>
                </div>
              )}
            </div>
          </div>
        ); })}
        {!list.length && <div className="bg-card text-muted-foreground rounded-xl border border-dashed py-12 text-center text-sm">Nothing here.</div>}
      </div>

      <Dialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{dialog.decision === "approve" ? "Approve recommendation" : "Reject recommendation"}</DialogTitle>
              <DialogDescription>{dialog.decision === "approve" ? (dialog.rec.proposed_change ? "Approving creates an action. The data change is applied separately from the action, after this approval." : "Approving creates a tracked action for the owner.") : "The finding stays open. Your reason is recorded in the audit log."}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {dialog.decision === "approve" && (
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5"><Label htmlFor="owner">Owner</Label><Input id="owner" value={owner} onChange={(e) => setOwner(e.target.value)} /></div>
                  <div className="grid gap-1.5"><Label htmlFor="due">Due date</Label><Input id="due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></div>
                </div>
              )}
              <div className="grid gap-1.5"><Label htmlFor="note">{dialog.decision === "approve" ? "Note (optional)" : "Reason"}</Label><Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={dialog.decision === "reject" ? "e.g. ERP value is wrong; PIM was measured by the lab" : ""} /></div>
              <p className="text-muted-foreground text-xs">Recorded as <span className="text-foreground font-medium">{reviewer}</span></p>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
              <Button variant={dialog.decision === "reject" ? "destructive" : "default"} disabled={busy} onClick={submit}>{dialog.decision === "approve" ? "Approve & create action" : "Reject"}</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
