import { NextResponse } from "next/server";
import sample from "@/data/sample-dataset.json";
import { getStore } from "@/lib/db/store";
import { createDataset } from "@/lib/import";
import { ACTIVE_DATASET_COOKIE } from "@/lib/queries";

/**
 * Load the synthetic sample. If it is already loaded, switch to it instead of
 * creating a duplicate; its runs, decisions and actions are kept.
 */
export async function POST() {
  const existing = (await getStore().list("datasets", { source: "sample" }, { orderBy: "created_at" })).find((d) => d.name === sample.name);
  let dataset = existing ?? null;
  let errors: unknown[] = [];
  if (!dataset) {
    const created = await createDataset(sample.name, sample.description, "sample", {
      products: sample.products, erp_records: sample.erp_records, suppliers: sample.suppliers, evidence: sample.evidence,
    });
    if (!created.dataset) return NextResponse.json({ error: "Sample import failed", errors: created.errors }, { status: 500 });
    dataset = created.dataset;
    errors = created.errors;
  }
  const res = NextResponse.json({ dataset, errors, reused: !!existing });
  res.cookies.set(ACTIVE_DATASET_COOKIE, dataset.id, { path: "/", sameSite: "lax" });
  return res;
}
