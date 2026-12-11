import { NextResponse } from "next/server";
import sample from "@/data/sample-dataset.json";
import { createDataset } from "@/lib/import";
import { ACTIVE_DATASET_COOKIE } from "@/lib/queries";

export async function POST() {
  const { dataset, errors } = await createDataset(sample.name, sample.description, "sample", {
    products: sample.products, erp_records: sample.erp_records, suppliers: sample.suppliers, evidence: sample.evidence,
  });
  if (!dataset) return NextResponse.json({ error: "Sample import failed", errors }, { status: 500 });
  const res = NextResponse.json({ dataset, errors });
  res.cookies.set(ACTIVE_DATASET_COOKIE, dataset.id, { path: "/", sameSite: "lax" });
  return res;
}
