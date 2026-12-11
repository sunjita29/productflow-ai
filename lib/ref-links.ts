import "server-only";
import { getStore } from "@/lib/db/store";

/** Maps record refs to the page that shows the source record (traceability links). */
export async function buildRefLinks(datasetId: string, refs: string[]) {
  const store = getStore();
  const [erp, evidence, rules] = await Promise.all([
    store.list("erp_records", { dataset_id: datasetId }),
    store.list("compliance_evidence", { dataset_id: datasetId }),
    store.list("compliance_rules"),
  ]);
  const erpSku = new Map(erp.map((e) => [`ERP:${e.erp_material_id}`, e.sku]));
  const evSku = new Map(evidence.map((e) => [`EVID:${e.doc_id}`, e.sku]));
  const links: Record<string, string> = {};
  for (const r of new Set(refs)) {
    const [sys, id] = [r.split(":")[0], r.split(":").slice(1).join(":")];
    if (sys === "PIM") links[r] = `/products/${id}#pim`;
    else if (sys === "ERP" && erpSku.get(r)) links[r] = `/products/${erpSku.get(r)}#erp`;
    else if (sys === "EVID" && evSku.get(r)) links[r] = `/products/${evSku.get(r)}#evidence`;
    else if (sys === "RULE" && rules.some((x) => x.rule_id === id)) links[r] = `/rules#${id}`;
    else if (sys === "SUP") links[r] = `/data#suppliers`;
  }
  return links;
}
