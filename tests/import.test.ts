/**
 * Unit tests for lib/import.ts (PRD FR-2.4 to FR-2.7, guardrail GR-1).
 *
 * Tests 1-16 exercise the pure row schemas and the CSV parser.
 * Tests 17-22 exercise createDataset against a throwaway local store in the
 * operating system's temp directory. The project's own .data/ folder is never
 * touched; the suite checks that before and after.
 *
 * Run: npm test
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EvidenceRow, MAX_PRODUCTS_PER_DATASET, ProductRow, SupplierRow, parseCsv } from "../lib/import";

const base = { sku: "PF-1", name: "Thing", target_markets: "EU" };
const product = (row: Record<string, unknown>) => ProductRow.safeParse({ ...base, ...row });
const ok = (row: Record<string, unknown>) => {
  const r = product(row);
  assert.ok(r.success, r.success ? "" : JSON.stringify(r.error.issues));
  return r.data;
};
const errorText = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  r.success ? "" : r.error!.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");

describe("row schemas and CSV parsing", () => {
  test("1. parseCsv strips the BOM, trims and lower-cases headers, skips empty lines, leaves cell values untouched", () => {
    assert.deepEqual(parseCsv("\uFEFF SKU ,Name\nPF-1, Thing \n\nPF-2,Other\n"), [
      { sku: "PF-1", name: " Thing " },
      { sku: "PF-2", name: "Other" },
    ]);
  });

  test("2. empty cells become null (number, text and date fields)", () => {
    const d = ok({ weight_kg: "", gtin: "", target_launch_date: "" });
    assert.equal(d.weight_kg, null);
    assert.equal(d.gtin, null);
    assert.equal(d.target_launch_date, null);
  });

  test("3. a decimal comma is accepted", () => {
    assert.equal(ok({ weight_kg: "1,5" }).weight_kg, 1.5);
  });

  test("4. text in a number field is a row error", () => {
    assert.match(errorText(product({ weight_kg: "abc" })), /weight_kg: must be a number/);
  });

  test("5. true / yes / Y / 1 are read as true", () => {
    for (const v of ["true", "yes", "Y", "1"]) assert.equal(ok({ contains_battery: v }).contains_battery, true, v);
  });

  test("6. false / no / N / 0 are read as false", () => {
    for (const v of ["false", "no", "N", "0"]) assert.equal(ok({ contains_battery: v }).contains_battery, false, v);
  });

  test("7. any other yes/no value is a row error", () => {
    assert.match(errorText(product({ contains_battery: "maybe" })), /contains_battery: must be true\/false/);
  });

  test("8. lists split on ; or |, trimmed; an empty cell is an empty list", () => {
    assert.deepEqual(ok({ target_markets: "EU; UK|US" }).target_markets, ["EU", "UK", "US"]);
    assert.deepEqual(ok({ target_markets: "" }).target_markets, []);
  });

  test("9. a date not in YYYY-MM-DD format is a row error", () => {
    assert.match(errorText(product({ target_launch_date: "05/02/2027" })), /target_launch_date: must be YYYY-MM-DD/);
  });

  test("10. sku and name are required", () => {
    assert.match(errorText(product({ sku: "" })), /sku: sku is required/);
    assert.match(errorText(product({ name: "  " })), /name: name is required/);
  });

  test("11. supplier risk_tier must be low/medium/high; blank is null", () => {
    const s = { supplier_id: "SUP-1", name: "Supplier" };
    assert.equal(SupplierRow.safeParse({ ...s, risk_tier: "extreme" }).success, false);
    const r = SupplierRow.safeParse({ ...s, risk_tier: "" });
    assert.ok(r.success);
    assert.equal(r.data.risk_tier, null);
  });

  test("12. evidence review_status must be approved/pending_review; blank is null", () => {
    const e = { doc_id: "DOC-1", sku: "PF-1", evidence_type: "CE_DOC" };
    assert.equal(EvidenceRow.safeParse({ ...e, review_status: "draft" }).success, false);
    const r = EvidenceRow.safeParse({ ...e, review_status: "" });
    assert.ok(r.success);
    assert.equal(r.data.review_status, null);
  });

  // C1-C3: a cell containing only spaces is blank (FR-2.5, GR-1). Before the
  // fix it became 0 in number fields, "" in text fields and an error elsewhere.
  test("13. C1: a space-only number cell becomes null, never 0", () => {
    const d = ok({ weight_kg: "   ", height_cm: " ", list_price_eur: "\t" });
    assert.equal(d.weight_kg, null);
    assert.equal(d.height_cm, null);
    assert.equal(d.list_price_eur, null);
  });

  test("14. C2: a space-only text cell becomes null; other text is trimmed", () => {
    const d = ok({ gtin: "  ", description: " ", brand: " Torqline " });
    assert.equal(d.gtin, null);
    assert.equal(d.description, null);
    assert.equal(d.brand, "Torqline");
  });

  test("15. C3: a space-only yes/no cell becomes null, not a row error", () => {
    assert.equal(ok({ contains_battery: " " }).contains_battery, null);
  });

  test("16. space-only date and choice cells become null", () => {
    assert.equal(ok({ target_launch_date: " " }).target_launch_date, null);
    const s = SupplierRow.safeParse({ supplier_id: "SUP-1", name: "Supplier", risk_tier: " " });
    assert.ok(s.success);
    assert.equal(s.data.risk_tier, null);
    const e = EvidenceRow.safeParse({ doc_id: "DOC-1", sku: "PF-1", evidence_type: "CE_DOC", review_status: " " });
    assert.ok(e.success);
    assert.equal(e.data.review_status, null);
  });
});

describe("createDataset (temporary local store)", () => {
  const projectRoot = process.cwd();
  const projectDb = path.join(projectRoot, ".data", "db.json");
  const snapshot = () => (existsSync(projectDb) ? readFileSync(projectDb, "utf8") : null);
  let projectDbBefore: string | null;
  let tmp: string;
  const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
  let createDataset: typeof import("../lib/import").createDataset;

  type Db = Record<string, Array<Record<string, unknown>>>;
  const db = (): Db => JSON.parse(readFileSync(path.join(tmp, ".data", "db.json"), "utf8"));
  const rows = (n: number, prefix = "PF-") => Array.from({ length: n }, (_, i) => ({ sku: `${prefix}${i + 1}`, name: `Item ${i + 1}`, target_markets: "EU" }));

  before(async () => {
    projectDbBefore = snapshot();
    // Force the local JSON store and point it at a fresh temp folder.
    // The original values are saved here and restored in after().
    for (const k of ENV_KEYS) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    tmp = mkdtempSync(path.join(tmpdir(), "productflow-test-"));
    process.chdir(tmp);
    assert.equal(process.cwd(), tmp);
    ({ createDataset } = await import("../lib/import"));
  });

  after(() => {
    process.chdir(projectRoot);
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    rmSync(tmp, { recursive: true, force: true });
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  test("17. an invalid row is rejected with its row number; valid rows are kept", async () => {
    const r = await createDataset("t17", null, "upload", {
      products: [{ sku: "A-1", name: "One" }, { sku: "A-2", name: "Two", weight_kg: "abc" }, { sku: "A-3", name: "Three" }],
    });
    assert.ok(r.dataset);
    assert.equal(r.dataset.product_count, 2);
    assert.deepEqual(r.errors.map((e) => [e.kind, e.row]), [["products", 3]]);
    assert.match(r.errors[0].message, /weight_kg: must be a number/);
  });

  test("18. all four record types are stored and linked to the dataset", async () => {
    const r = await createDataset("t18", "desc", "upload", {
      products: [{ sku: "B-1", name: "One" }, { sku: "B-2", name: "Two" }],
      erp_records: [{ erp_material_id: "MAT-B1", sku: "B-1", weight_kg: "1.2" }],
      suppliers: [{ supplier_id: "SUP-B", name: "Supplier B", risk_tier: "low" }],
      evidence: [{ doc_id: "DOC-B1", sku: "B-1", evidence_type: "CE_DOC", review_status: "approved" }],
    });
    assert.ok(r.dataset);
    assert.deepEqual(r.errors, []);
    assert.equal(r.dataset.product_count, 2);
    const d = db();
    const mine = (t: string) => d[t].filter((x) => x.dataset_id === r.dataset!.id);
    assert.deepEqual(mine("products").map((p) => p.sku).sort(), ["B-1", "B-2"]);
    assert.equal(mine("erp_records").length, 1);
    assert.equal(mine("erp_records")[0].weight_kg, 1.2);
    assert.equal(mine("suppliers").length, 1);
    assert.equal(mine("compliance_evidence").length, 1);
  });

  test("19. a duplicate SKU keeps the first row and rejects the later one with its row number", async () => {
    const r = await createDataset("t19", null, "upload", {
      products: [{ sku: "C-1", name: "First" }, { sku: "C-2", name: "Other" }, { sku: "C-1", name: "Second" }],
    });
    assert.ok(r.dataset);
    assert.equal(r.dataset.product_count, 2);
    assert.deepEqual(r.errors, [{ kind: "products", row: 4, message: "duplicate sku C-1 (row skipped)" }]);
    const kept = db().products.filter((p) => p.dataset_id === r.dataset!.id && p.sku === "C-1");
    assert.equal(kept.length, 1);
    assert.equal(kept[0].name, "First");
  });

  test("20. no valid product rows: no dataset is created", async () => {
    const datasetsBefore = db().datasets.length;
    const r = await createDataset("t20", null, "upload", { products: [{ sku: "", name: "No SKU" }, { sku: "D-1", name: "" }] });
    assert.equal(r.dataset, null);
    assert.deepEqual(r.errors.map((e) => e.row), [2, 3]);
    assert.equal(db().datasets.length, datasetsBefore);
  });

  test("21. more than 500 products is rejected; exactly 500 is accepted", async () => {
    assert.equal(MAX_PRODUCTS_PER_DATASET, 500);
    const tooMany = await createDataset("t21a", null, "upload", { products: rows(501, "E-") });
    assert.equal(tooMany.dataset, null);
    assert.match(tooMany.errors[0].message, /Too many products \(501\); limit is 500/);
    const atLimit = await createDataset("t21b", null, "upload", { products: rows(500, "F-") });
    assert.ok(atLimit.dataset);
    assert.equal(atLimit.dataset.product_count, 500);
  });

  test("22. blank and space-only cells are stored as null; data stays in the temp folder", async () => {
    const r = await createDataset("t22", null, "upload", { products: [{ sku: "G-1", name: "Blank cells", weight_kg: "", height_cm: "  ", gtin: " " }] });
    assert.ok(r.dataset);
    assert.deepEqual(r.errors, []);
    const p = db().products.find((x) => x.dataset_id === r.dataset!.id)!;
    assert.equal(p.weight_kg, null);
    assert.equal(p.height_cm, null);
    assert.equal(p.gtin, null);
    assert.ok(existsSync(path.join(tmp, ".data", "db.json")));
    assert.equal(snapshot(), projectDbBefore, "the project's .data/db.json must not change");
  });
});
