import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Toaster } from "sonner";
import { Cpu, Database, FlaskConical } from "lucide-react";
import "./globals.css";
import { AppSidebar } from "@/components/app-sidebar";
import { DatasetSwitcher } from "@/components/dataset-switcher";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getLatestCompletedRun } from "@/lib/queries";
import { claudeEnabled, MODEL } from "@/lib/ai/claude";

export const metadata: Metadata = {
  title: "ProductFlow AI",
  description: "Multi-agent product launch readiness for enterprise product teams (demo with synthetic data).",
};
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { datasets, active } = await getActiveDataset();
  const store = getStore();
  let pending = 0, openIssues = 0;
  if (active) {
    const run = await getLatestCompletedRun(active.id);
    if (run) {
      const [recs, findings] = await Promise.all([store.list("recommendations", { run_id: run.id, status: "pending" }), store.list("findings", { run_id: run.id })]);
      pending = recs.length;
      openIssues = findings.filter((f) => f.status === "open" || f.status === "in_review").length;
    }
  }
  const ai = claudeEnabled();
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="font-sans">
        <AppSidebar counts={{ pending, openIssues }} />
        <div className="lg:pl-60">
          <header className="bg-background/85 sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b px-4 py-2.5 backdrop-blur sm:px-8 lg:top-0">
            <DatasetSwitcher datasets={datasets} activeId={active?.id ?? null} />
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span title={ai ? `Agents call ${MODEL} via the server` : "No ANTHROPIC_API_KEY: agents run deterministic rules"} className="bg-card inline-flex items-center gap-1.5 rounded-md border px-2 py-1">
                {ai ? <Cpu className="size-3.5 text-[#2a4fd6]" /> : <FlaskConical className="size-3.5 text-amber-600" />}
                {ai ? `Claude · ${MODEL}` : "Rules mode (no API key)"}
              </span>
              <span title="Persistence backend" className="bg-card text-muted-foreground hidden items-center gap-1.5 rounded-md border px-2 py-1 sm:inline-flex">
                <Database className="size-3.5" /> {store.kind === "supabase" ? "Supabase" : "Local store"}
              </span>
            </div>
          </header>
          <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8">{children}</main>
        </div>
        <Toaster position="bottom-right" richColors closeButton />
      </body>
    </html>
  );
}
