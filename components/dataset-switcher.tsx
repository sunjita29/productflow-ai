"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api } from "@/lib/client";
import type { Dataset } from "@/lib/types";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function DatasetSwitcher({ datasets, activeId }: { datasets: Dataset[]; activeId: string | null }) {
  const router = useRouter();
  if (!datasets.length) return <span className="text-muted-foreground text-sm">No dataset loaded</span>;
  return (
    <Select value={activeId ?? undefined} onValueChange={async (id) => { try { await api("/api/datasets/active", "POST", { id }); router.refresh(); } catch (e) { toast.error((e as Error).message); } }}>
      <SelectTrigger className="h-8 max-w-[320px] min-w-[220px] text-sm" aria-label="Active dataset"><SelectValue /></SelectTrigger>
      <SelectContent>
        {datasets.map((d) => (
          <SelectItem key={d.id} value={d.id}>{d.name} · {d.product_count} products</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
