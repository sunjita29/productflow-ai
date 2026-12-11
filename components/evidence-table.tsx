import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { EvidenceRef } from "@/lib/types";

const SYSTEM: Record<string, string> = { PIM: "PIM", ERP: "ERP", EVID: "Evidence store", RULE: "Demo rule", SUP: "Supplier master" };

export function EvidenceTable({ evidence, links }: { evidence: EvidenceRef[]; links: Record<string, string> }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <table className="w-full text-xs">
        <thead className="bg-muted/60 text-muted-foreground"><tr><th className="px-2.5 py-1.5 text-left font-medium">Source record</th><th className="px-2.5 py-1.5 text-left font-medium">Field</th><th className="px-2.5 py-1.5 text-left font-medium">Observed value</th></tr></thead>
        <tbody>
          {evidence.map((e, i) => {
            const sys = e.record_ref.split(":")[0];
            const href = links[e.record_ref];
            return (
              <tr key={i} className="border-t align-top">
                <td className="px-2.5 py-1.5">
                  <div className="text-muted-foreground text-[10px] uppercase">{SYSTEM[sys] ?? sys}</div>
                  {href ? <Link href={href} className="text-primary inline-flex items-center gap-1 font-mono hover:underline">{e.record_ref.split(":").slice(1).join(":")}<ExternalLink className="size-3" /></Link> : <span className="font-mono">{e.record_ref}</span>}
                </td>
                <td className="px-2.5 py-1.5 font-mono">{e.field ?? "—"}</td>
                <td className="px-2.5 py-1.5">{e.observed_value === null || e.observed_value === undefined ? <span className="text-muted-foreground italic">{e.field ? "(empty / absent)" : "—"}</span> : <span className="font-mono break-all">{e.observed_value}</span>}{e.note && <div className="text-muted-foreground mt-0.5">{e.note}</div>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
