import { EmptyState } from "@/components/empty-state";
import { ApprovalsView } from "@/components/approvals-view";
import { PageHeader } from "@/components/page-header";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getLatestCompletedRun } from "@/lib/queries";
import { buildRefLinks } from "@/lib/ref-links";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ rec?: string }> }) {
  const { active } = await getActiveDataset();
  const header = <PageHeader title="Approvals" description="Agents never change product records. Every recommendation waits here for a human decision. Approving creates a tracked action; a proposed data change is applied only from that action, with an audit trail." />;
  if (!active) return (<>{header}<EmptyState title="No dataset" body="Load the sample dataset to get started." /></>);
  const run = await getLatestCompletedRun(active.id);
  if (!run) return (<>{header}<EmptyState title="No assessment yet" body="Run an assessment to generate recommendations." cta="run" /></>);
  const store = getStore();
  const [recs, findings] = await Promise.all([store.list("recommendations", { run_id: run.id }), store.list("findings", { run_id: run.id })]);
  const links = await buildRefLinks(active.id, recs.flatMap((r) => (r.proposed_change ? [r.proposed_change.source_ref] : [])));
  return (<>{header}<ApprovalsView recommendations={recs} findings={findings} links={links} focus={(await searchParams).rec ?? null} /></>);
}
