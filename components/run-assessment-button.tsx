"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Play } from "lucide-react";
import { api } from "@/lib/client";
import { Button } from "./ui/button";

export function RunAssessmentButton({ datasetId, claude, mode, label = "Run assessment", onStarted }: { datasetId: string; claude: boolean; mode?: "claude" | "rules"; label?: string; onStarted?: (runId: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button disabled={busy} variant={mode === "rules" && claude ? "outline" : "default"} onClick={async () => {
      setBusy(true);
      try {
        const r = await api<{ run: { id: string; mode: string } }>("/api/runs", "POST", { datasetId, mode });
        toast.success(`Assessment started (${r.run.mode === "claude" ? "Claude agents" : "rules mode"})`);
        if (onStarted) onStarted(r.run.id); else router.push(`/agents?run=${r.run.id}`);
      } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
    }}>
      {busy ? <Loader2 className="animate-spin" /> : <Play />} {label}
    </Button>
  );
}
