import "server-only";
import { getStore } from "@/lib/db/store";
import { ensureRules } from "@/lib/import";
import { referenceDate } from "@/lib/reference-date";
import type { ComplianceRule, Dataset, ErpRecord, Evidence, Product, Supplier } from "@/lib/types";

export const MAX_PRODUCTS_PER_RUN = 75;

export type RecordRef = string;

/** Everything one assessment run can see. Agents only ever receive slices of this. */
export interface RunContext {
  dataset: Dataset;
  today: string;
  products: Product[];
  skipped: number;
  erp: ErpRecord[];
  suppliers: Supplier[];
  evidence: Evidence[];
  rules: ComplianceRule[];
  /** record_ref -> flat record. The traceability index findings are validated against. */
  index: Map<RecordRef, Record<string, unknown>>;
  skus: Set<string>;
}

export const ref = {
  pim: (sku: string) => `PIM:${sku}`,
  erp: (id: string) => `ERP:${id}`,
  evid: (doc: string) => `EVID:${doc}`,
  sup: (id: string) => `SUP:${id}`,
  rule: (id: string) => `RULE:${id}`,
};

export async function buildContext(datasetId: string): Promise<RunContext> {
  const store = getStore();
  const dataset = await store.get("datasets", datasetId);
  if (!dataset) throw new Error("Dataset not found");
  const [allProducts, erpAll, suppliers, evidenceAll, rules] = await Promise.all([
    store.list("products", { dataset_id: datasetId }, { orderBy: "sku" }),
    store.list("erp_records", { dataset_id: datasetId }),
    store.list("suppliers", { dataset_id: datasetId }),
    store.list("compliance_evidence", { dataset_id: datasetId }),
    ensureRules(),
  ]);

  // MVP cap: analyse the earliest launches first so the most urgent products are covered.
  const sorted = [...allProducts].sort((a, b) => (a.target_launch_date ?? "9999").localeCompare(b.target_launch_date ?? "9999"));
  const products = sorted.slice(0, MAX_PRODUCTS_PER_RUN).sort((a, b) => a.sku.localeCompare(b.sku));
  const skus = new Set(products.map((p) => p.sku));
  // ERP records for analysed products, plus orphans (no matching PIM SKU at all)
  const allSkus = new Set(allProducts.map((p) => p.sku));
  const erp = erpAll.filter((e) => (e.sku && skus.has(e.sku)) || !e.sku || !allSkus.has(e.sku));
  const evidence = evidenceAll.filter((e) => skus.has(e.sku));

  const index = new Map<RecordRef, Record<string, unknown>>();
  products.forEach((p) => index.set(ref.pim(p.sku), p as unknown as Record<string, unknown>));
  erp.forEach((e) => index.set(ref.erp(e.erp_material_id), e as unknown as Record<string, unknown>));
  suppliers.forEach((s) => index.set(ref.sup(s.supplier_id), s as unknown as Record<string, unknown>));
  evidence.forEach((e) => index.set(ref.evid(e.doc_id), e as unknown as Record<string, unknown>));
  rules.forEach((r) => index.set(ref.rule(r.rule_id), r as unknown as Record<string, unknown>));

  return {
    dataset,
    today: referenceDate(dataset), // fixed for the synthetic sample, real date for uploads
    products,
    skipped: allProducts.length - products.length,
    erp,
    suppliers,
    evidence,
    rules: rules.filter((r) => r.enabled),
    index,
    skus,
  };
}
