import "server-only";
import Papa from "papaparse";
import { z } from "zod";
import { getStore, newId, nowIso } from "@/lib/db/store";
import { DEFAULT_RULES } from "@/lib/rules";
import type { Dataset, ErpRecord, Evidence, Product, Supplier } from "@/lib/types";

// ---------------------------------------------------------------------------
// Raw row schemas. Shared by CSV upload and the bundled sample dataset.
// Guardrail: blank cells become null. We never default a missing value to
// something plausible, because that would be fabricating product data.
// ---------------------------------------------------------------------------
const blankToNull = (v: unknown) => (v === undefined || v === null || (typeof v === "string" && v.trim() === "") ? null : v);
const str = z.preprocess((v) => { const b = blankToNull(v); return b === null ? null : String(b).trim(); }, z.string().nullable());
const num = z.preprocess((v) => {
  const b = blankToNull(v);
  if (b === null) return null;
  const n = Number(String(b).replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}, z.number({ message: "must be a number" }).nullable());
const bool = z.preprocess((v) => {
  const b = blankToNull(v);
  if (b === null) return null;
  const s = String(b).trim().toLowerCase();
  if (["true", "yes", "y", "1"].includes(s)) return true;
  if (["false", "no", "n", "0"].includes(s)) return false;
  return s;
}, z.boolean({ message: "must be true/false" }).nullable());
const list = z.preprocess((v) => {
  const b = blankToNull(v);
  if (b === null) return [];
  if (Array.isArray(b)) return b;
  return String(b).split(/[;|]/).map((x) => x.trim()).filter(Boolean);
}, z.array(z.string()));
const date = z.preprocess((v) => blankToNull(v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD").nullable());

export const ProductRow = z.object({
  sku: z.string().trim().min(1, "sku is required"),
  name: z.string().trim().min(1, "name is required"),
  category: str, brand: str, supplier_id: str, lifecycle_stage: str,
  target_launch_date: date, target_markets: list, gtin: str, description: str,
  weight_kg: num, length_cm: num, width_cm: num, height_cm: num,
  country_of_origin: str, hs_code: str, contains_battery: bool, battery_type: str,
  ip_rating: str, materials: str, list_price_eur: num,
});
export const ErpRow = z.object({
  erp_material_id: z.string().trim().min(1, "erp_material_id is required"),
  sku: str, weight_kg: num, hs_code: str, country_of_origin: str, list_price_eur: num, erp_status: str,
});
export const SupplierRow = z.object({
  supplier_id: z.string().trim().min(1), name: z.string().trim().min(1), country: str,
  risk_tier: z.preprocess(blankToNull, z.enum(["low", "medium", "high"]).nullable()), certifications: list,
});
export const EvidenceRow = z.object({
  doc_id: z.string().trim().min(1), sku: z.string().trim().min(1), evidence_type: z.string().trim().min(1),
  issuer: str, issued_date: date, expiry_date: date,
  review_status: z.preprocess(blankToNull, z.enum(["approved", "pending_review"]).nullable()),
});

export const FILE_KINDS = {
  products: ProductRow,
  erp_records: ErpRow,
  suppliers: SupplierRow,
  compliance_evidence: EvidenceRow,
} as const;
export type FileKind = keyof typeof FILE_KINDS;

export interface RowError { kind: FileKind; row: number; message: string }

export interface RawDataset {
  products: unknown[];
  erp_records?: unknown[];
  suppliers?: unknown[];
  evidence?: unknown[];
}

function parseRows<S extends z.ZodTypeAny>(kind: FileKind, schema: S, rows: unknown[], errors: RowError[]): (z.infer<S> & { __row: number })[] {
  const out: (z.infer<S> & { __row: number })[] = [];
  rows.forEach((r, i) => {
    const res = schema.safeParse(r);
    if (res.success) out.push({ ...(res.data as object), __row: i + 2 } as z.infer<S> & { __row: number });
    else errors.push({ kind, row: i + 2, message: res.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
  });
  return out;
}

export function parseCsv(text: string): unknown[] {
  const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: true, transformHeader: (h) => h.trim().toLowerCase() });
  return res.data;
}

export const MAX_PRODUCTS_PER_DATASET = 500;

export async function createDataset(name: string, description: string | null, source: Dataset["source"], raw: RawDataset) {
  const errors: RowError[] = [];
  const products = parseRows("products", ProductRow, raw.products, errors);
  const erp = parseRows("erp_records", ErpRow, raw.erp_records ?? [], errors);
  const suppliers = parseRows("suppliers", SupplierRow, raw.suppliers ?? [], errors);
  const evidence = parseRows("compliance_evidence", EvidenceRow, raw.evidence ?? [], errors);

  // duplicate SKUs are a hard error: everything downstream is keyed on SKU
  const seen = new Set<string>();
  const unique = products.filter((p) => {
    if (seen.has(p.sku)) { errors.push({ kind: "products", row: p.__row, message: `duplicate sku ${p.sku} (row skipped)` }); return false; }
    seen.add(p.sku);
    return true;
  });

  if (!unique.length) return { dataset: null, errors: errors.length ? errors : [{ kind: "products" as const, row: 0, message: "No valid product rows found" }] };
  if (unique.length > MAX_PRODUCTS_PER_DATASET) return { dataset: null, errors: [{ kind: "products" as const, row: 0, message: `Too many products (${unique.length}); limit is ${MAX_PRODUCTS_PER_DATASET}` }] };

  const store = getStore();
  await ensureRules();
  const dataset: Dataset = { id: newId(), name, description, source, product_count: unique.length, created_at: nowIso() };
  await store.insert("datasets", [dataset]);
  const ts = nowIso();
  await store.insert("products", unique.map(({ __row, ...p }): Product => ({ ...p, id: newId(), dataset_id: dataset.id, updated_at: ts })));
  await store.insert("erp_records", erp.map(({ __row, ...e }): ErpRecord => ({ ...e, id: newId(), dataset_id: dataset.id })));
  await store.insert("suppliers", suppliers.map(({ __row, ...s }): Supplier => ({ ...s, id: newId(), dataset_id: dataset.id })));
  await store.insert("compliance_evidence", evidence.map(({ __row, ...e }): Evidence => ({ ...e, id: newId(), dataset_id: dataset.id })));
  await store.insert("audit_log", [{ id: newId(), entity: "dataset", entity_id: dataset.id, event: "dataset_created", actor: "system", detail: { source, products: unique.length, erp: erp.length, suppliers: suppliers.length, evidence: evidence.length, rejected_rows: errors.length }, at: ts }]);
  return { dataset, errors };
}

export async function ensureRules() {
  const store = getStore();
  const existing = await store.list("compliance_rules");
  if (existing.length) return existing;
  const rows = DEFAULT_RULES.map((r) => ({ ...r, id: newId() }));
  await store.insert("compliance_rules", rows);
  return rows;
}
