"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { api } from "@/lib/client";
import { Button } from "./ui/button";

export function LoadSampleButton({ variant = "default" }: { variant?: "default" | "outline" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant={variant} disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const r = await api<{ dataset: { name: string; product_count: number }; reused?: boolean }>("/api/datasets/sample", "POST");
        toast.success(r.reused ? `"${r.dataset.name}" is already loaded; switched to it (no duplicate created)` : `Loaded "${r.dataset.name}" (${r.dataset.product_count} products)`);
        router.refresh();
      } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
    }}>
      {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Load sample dataset
    </Button>
  );
}
