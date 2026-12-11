import { EmptyState } from "@/components/empty-state";
import { IssuesView } from "@/components/issues-view";
import { PageHeader } from "@/components/page-header";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getLatestCompletedRun } from "@/lib/queries";
import { buildRefLinks } from "@/lib/ref-links";

export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ finding?: string; blockers?: string }> }) {
  const { active } = await getActiveDataset();
  const header = <PageHeader title="Issues" description="Every finding from the latest assessment, with its classification, evidence trail back to source records, and the guardrail checks applied to it." />;
  if (!active) return (<>{header}<EmptyState title="No dataset" body="Load the sample dataset to get started." /></>);
  const run = await getLatestCompletedRun(active.id);
  if (!run) return (<>{header}<EmptyState title="No assessment yet" body="Run an assessment to generate findings." cta="run" /></>);
  const store = getStore();
  const [findings, recs] = await Promise.all([store.list("findings", { run_id: run.id }), store.list("recommendations", { run_id: run.id })]);
  const links = await buildRefLinks(active.id, findings.flatMap((f) => f.evidence.map((e) => e.record_ref)));
  const sp = await searchParams;
  return (<>{header}<IssuesView findings={findings} recommendations={recs} links={links} initialFinding={sp.finding ?? null} initialBlockers={sp.blockers === "1"} /></>);
}
