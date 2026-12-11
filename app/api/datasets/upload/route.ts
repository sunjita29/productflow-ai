import { NextResponse } from "next/server";
import { bad } from "@/lib/api";
import { createDataset, parseCsv } from "@/lib/import";
import { ACTIVE_DATASET_COOKIE } from "@/lib/queries";

const MAX_BYTES = 2 * 1024 * 1024;

export async function POST(req: Request) {
  const form = await req.formData();
  const name = String(form.get("name") ?? "").trim() || `Upload ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
  const read = async (key: string) => {
    const f = form.get(key);
    if (!(f instanceof File) || f.size === 0) return null;
    if (f.size > MAX_BYTES) throw new Error(`${key}: file larger than 2 MB`);
    return parseCsv(await f.text());
  };
  try {
    const products = await read("products");
    if (!products) return bad("A products CSV is required");
    const { dataset, errors } = await createDataset(name, "Uploaded via CSV", "upload", {
      products, erp_records: (await read("erp_records")) ?? [], suppliers: (await read("suppliers")) ?? [], evidence: (await read("compliance_evidence")) ?? [],
    });
    if (!dataset) return NextResponse.json({ error: "No dataset created", errors }, { status: 422 });
    const res = NextResponse.json({ dataset, errors });
    res.cookies.set(ACTIVE_DATASET_COOKIE, dataset.id, { path: "/", sameSite: "lax" });
    return res;
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Upload failed");
  }
}
