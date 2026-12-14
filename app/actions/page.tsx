import { ActionsView } from "@/components/actions-view";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { getStore } from "@/lib/db/store";
import { getActiveDataset } from "@/lib/queries";

export default async function ActionsPage() {
  const { active } = await getActiveDataset();
  const header = <PageHeader title="Actions" description="Approved recommendations become owned, dated actions. Data corrections are applied to the PIM record from here and written to the audit log with before/after values." />;
  if (!active) return (<>{header}<EmptyState title="No dataset" body="Load the sample dataset to get started." /></>);
  const store = getStore();
  const [actions, allRecs, findings, audit] = await Promise.all([
    store.list("actions", { dataset_id: active.id }, { orderBy: "created_at", ascending: false }),
    store.list("recommendations", { dataset_id: active.id }),
    store.list("findings", { dataset_id: active.id }),
    store.list("audit_log", undefined, { orderBy: "at", ascending: false, limit: 300 }),
  ]);
  const recs = allRecs.filter((r) => r.status === "approved");
  // The audit trail covers every recommendation decision, rejections included.
  const ids = new Set<string>([...actions.map((a) => a.id), ...allRecs.map((r) => r.id), ...findings.map((f) => f.id), active.id]);
  const products = await store.list("products", { dataset_id: active.id });
  products.forEach((p) => ids.add(p.id));
  const relevant = audit.filter((a) => ids.has(a.entity_id)).slice(0, 25);
  return (<>{header}{actions.length ? <ActionsView actions={actions} recommendations={recs} findings={findings} audit={relevant} /> : <EmptyState title="No actions yet" body="Approve a recommendation in Approvals to create an action." cta="none" />}</>);
}
