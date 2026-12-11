import { DataWorkspace } from "@/components/data-workspace";
import { EmptyState } from "@/components/empty-state";
import { LoadSampleButton } from "@/components/load-sample-button";
import { PageHeader } from "@/components/page-header";
import { UploadDialog } from "@/components/upload-dialog";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getLatestCompletedRun } from "@/lib/queries";
import { scoreProducts } from "@/lib/scoring";

export default async function DataPage() {
  const { datasets, active } = await getActiveDataset();
  const header = <PageHeader title="Product data workspace" description="Synthetic product records from three enterprise systems: PIM (product information), ERP (material master) and the compliance evidence store, plus the supplier master." actions={<><LoadSampleButton variant="outline" /><UploadDialog /></>} />;
  if (!active) return (<>{header}<EmptyState title="No product data yet" body="Load the sample portfolio or upload CSVs. Download the templates from the upload dialog to see the expected columns." /></>);
  const store = getStore();
  const [products, erp, evidence, suppliers, run] = await Promise.all([
    store.list("products", { dataset_id: active.id }, { orderBy: "sku" }),
    store.list("erp_records", { dataset_id: active.id }),
    store.list("compliance_evidence", { dataset_id: active.id }),
    store.list("suppliers", { dataset_id: active.id }),
    getLatestCompletedRun(active.id),
  ]);
  const findings = run ? await store.list("findings", { run_id: run.id }) : [];
  const scores = run?.scores ? scoreProducts(run.scores.products.map((p) => p.sku), findings) : [];
  return (<>{header}<DataWorkspace datasets={datasets} activeId={active.id} products={products} counts={{ erp: erp.length, evidence: evidence.length, suppliers: suppliers.length }} suppliers={suppliers} scores={scores} /></>);
}
