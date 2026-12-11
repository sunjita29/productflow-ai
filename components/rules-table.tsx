"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, useReviewer } from "@/lib/client";
import { EVIDENCE_LABELS } from "@/lib/rules";
import type { ComplianceRule } from "@/lib/types";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export function RulesTable({ rules }: { rules: ComplianceRule[] }) {
  const router = useRouter();
  const [actor] = useReviewer();
  return (
    <div className="bg-card rounded-xl border shadow-xs">
      <Table>
        <TableHeader><TableRow><TableHead>Rule</TableHead><TableHead>Market</TableHead><TableHead>Applies to</TableHead><TableHead>Required evidence</TableHead><TableHead>Rationale</TableHead><TableHead>Enabled</TableHead></TableRow></TableHeader>
        <TableBody>
          {rules.map((r) => (
            <TableRow key={r.id} id={r.rule_id}>
              <TableCell><div className="text-sm font-medium">{r.name}</div><div className="text-muted-foreground font-mono text-xs">{r.rule_id}</div></TableCell>
              <TableCell className="text-sm">{r.market === "ALL" ? "All" : r.market}</TableCell>
              <TableCell className="text-xs">{r.categories.length ? r.categories.join(", ") : "All categories"}{r.requires_battery ? " · with battery" : ""}</TableCell>
              <TableCell className="text-xs">{EVIDENCE_LABELS[r.required_evidence_type] ?? r.required_evidence_type}</TableCell>
              <TableCell className="text-muted-foreground max-w-[360px] text-xs">{r.rationale}</TableCell>
              <TableCell>
                <button role="switch" aria-checked={r.enabled} aria-label={`Toggle ${r.rule_id}`} onClick={async () => { try { await api(`/api/rules/${r.id}`, "PATCH", { enabled: !r.enabled, actor }); toast.success(`${r.rule_id} ${r.enabled ? "disabled" : "enabled"}`); router.refresh(); } catch (e) { toast.error((e as Error).message); } }} className={`relative h-5 w-9 rounded-full transition-colors ${r.enabled ? "bg-primary" : "bg-slate-300"}`}>
                  <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${r.enabled ? "left-[18px]" : "left-0.5"}`} />
                </button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
