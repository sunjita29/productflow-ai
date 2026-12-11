/**
 * Generates the synthetic sample dataset (fictional brands, suppliers and documents).
 * Deterministic (seeded) so findings are reproducible between machines.
 * Writes:
 *   data/sample-dataset.json      — loaded by "Load sample dataset"
 *   data/sample-defects.json      — ground truth of injected defects (for evaluation)
 *   public/templates/*.csv        — the same data as CSV, to demo the upload flow
 */
import { writeFileSync } from "node:fs";
import Papa from "papaparse";
import { withCheckDigit } from "../lib/gtin";
import { DEFAULT_RULES, ruleApplies } from "../lib/rules";

let seed = 20261210;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (base: string, days: number) => { const d = new Date(base); d.setUTCDate(d.getUTCDate() + days); return iso(d); };

const TODAY = "2026-12-10";

const suppliers = [
  { supplier_id: "SUP-01", name: "Kestrel Manufacturing Ltd", country: "CN", risk_tier: "low", certifications: ["ISO 9001", "ISO 14001"] },
  { supplier_id: "SUP-02", name: "Vantor Electric Co.", country: "VN", risk_tier: "medium", certifications: ["ISO 9001"] },
  { supplier_id: "SUP-03", name: "Halden Plastics AB", country: "SE", risk_tier: "low", certifications: ["ISO 9001", "ISO 14001", "ISO 45001"] },
  { supplier_id: "SUP-04", name: "Orisun Power Systems", country: "CN", risk_tier: "high", certifications: [] },
  { supplier_id: "SUP-05", name: "Pinecrest Industrial", country: "MX", risk_tier: "medium", certifications: ["ISO 9001"] },
  { supplier_id: "SUP-06", name: "Aurelia Components", country: "PL", risk_tier: "low", certifications: ["ISO 9001", "ISO 14001"] },
  { supplier_id: "SUP-07", name: "Marlow Lighting Works", country: "TW", risk_tier: "low", certifications: ["ISO 9001"] },
  { supplier_id: "SUP-08", name: "Brightfield Assembly", country: "IN", risk_tier: "high", certifications: ["ISO 9001"] },
];

type Tpl = { category: string; names: string[]; brand: string; weight: [number, number]; dims: [number, number, number]; hs: string; battery: string | null; materials: string; price: [number, number]; suppliers: string[]; ip?: string };
const templates: Tpl[] = [
  { category: "Smart Home", names: ["Smart Plug Mini", "Door & Window Sensor", "Zigbee Hub Pro", "Smart Thermostat", "Motion Sensor Duo", "Video Doorbell", "Smart Switch 2-gang", "Leak Detector"], brand: "Nordvolt", weight: [0.08, 0.6], dims: [6, 6, 4], hs: "85176200", battery: "Li-ion", materials: "PC/ABS housing, PCB", price: [19, 149], suppliers: ["SUP-01", "SUP-02", "SUP-04"] },
  { category: "Kitchen Appliances", names: ["Glass Kettle 1.7L", "Compact Blender", "Burr Coffee Grinder", "Hand Mixer 5-speed", "Toaster 2-slice", "Milk Frother", "Rice Cooker 1L", "Electric Kettle Travel"], brand: "Kettlewise", weight: [0.6, 3.2], dims: [22, 18, 25], hs: "85167100", battery: null, materials: "Stainless steel, borosilicate glass, PP", price: [29, 139], suppliers: ["SUP-03", "SUP-05", "SUP-06"] },
  { category: "Personal Care", names: ["Ionic Hair Dryer", "Beard Trimmer Pro", "Electric Toothbrush", "Hair Straightener", "Body Groomer", "Facial Cleansing Brush"], brand: "Hearthly", weight: [0.15, 0.9], dims: [20, 8, 6], hs: "85102000", battery: "Li-ion", materials: "ABS, stainless steel blades", price: [24, 119], suppliers: ["SUP-02", "SUP-08", "SUP-06"] },
  { category: "Lighting", names: ["LED Bulb E27 9W", "LED Strip 5m RGB", "Desk Lamp Arc", "Floor Lamp Halo", "LED Panel 60x60", "Outdoor Wall Light"], brand: "Lumora", weight: [0.05, 4.5], dims: [12, 12, 30], hs: "94054200", battery: null, materials: "Aluminium, PC diffuser", price: [6, 189], suppliers: ["SUP-07", "SUP-01", "SUP-06"] },
  { category: "Power Tools", names: ["Cordless Drill 18V", "Impact Driver 18V", "Orbital Sander", "Cordless Jigsaw", "Rotary Tool Kit", "Cordless Glue Gun"], brand: "Torqline", weight: [0.4, 2.4], dims: [25, 8, 22], hs: "84672100", battery: "Li-ion 18V", materials: "Glass-filled nylon, steel", price: [39, 229], suppliers: ["SUP-04", "SUP-05", "SUP-08"] },
];

const marketsOpts = [["EU"], ["EU", "UK"], ["EU", "UK", "US"], ["EU", "US"], ["UK"], ["EU", "UK"]];
const stages = ["development", "pre_launch", "pre_launch", "pre_launch", "development"];
const descriptions = (name: string, cat: string) => `${name} from our ${cat.toLowerCase()} range. Designed for everyday reliability with a compact footprint and simple setup.`;

type Defect = { sku: string; system: string; field: string; defect: string };
const defects: Defect[] = [];

const products: Record<string, unknown>[] = [];
let n = 1001;
for (const t of templates) {
  for (const name of t.names) {
    const sku = `PF-${n}`;
    const isBattery = t.battery !== null && (t.category !== "Kitchen Appliances") && (t.category === "Power Tools" || rnd() > 0.35);
    const w = round(t.weight[0] + rnd() * (t.weight[1] - t.weight[0]), 2);
    products.push({
      sku,
      name: `${t.brand} ${name}`,
      category: t.category,
      brand: t.brand,
      supplier_id: pick(t.suppliers),
      lifecycle_stage: pick(stages),
      target_launch_date: addDays("2027-01-12", Math.floor(rnd() * 170)),
      target_markets: pick(marketsOpts).join(";"),
      gtin: withCheckDigit(`73500${String(400000 + n * 7).padStart(7, "0")}`),
      description: descriptions(`${t.brand} ${name}`, t.category),
      weight_kg: w,
      length_cm: round(t.dims[0] * (0.7 + rnd() * 0.6), 1),
      width_cm: round(t.dims[1] * (0.7 + rnd() * 0.6), 1),
      height_cm: round(t.dims[2] * (0.7 + rnd() * 0.6), 1),
      country_of_origin: suppliers.find((s) => s.supplier_id === (products.length, t.suppliers[0]))!.country,
      hs_code: t.hs,
      contains_battery: isBattery,
      battery_type: isBattery ? t.battery : "",
      ip_rating: t.ip ?? "",
      materials: t.materials,
      list_price_eur: round(t.price[0] + rnd() * (t.price[1] - t.price[0]), 0) - 0.01,
    });
    n++;
  }
}
// country of origin follows the chosen supplier
for (const p of products) p.country_of_origin = suppliers.find((s) => s.supplier_id === p.supplier_id)!.country;

const bySku = (sku: string) => products.find((p) => p.sku === sku)!;
const set = (sku: string, field: string, value: unknown, defect: string) => { bySku(sku)[field] = value; defects.push({ sku, system: "PIM", field, defect }); };

// --- Injected PIM defects -------------------------------------------------
set("PF-1003", "description", "", "missing_description");
set("PF-1011", "description", "", "missing_description");
set("PF-1019", "description", "", "missing_description");
set("PF-1030", "description", "", "missing_description");
set("PF-1006", "weight_kg", "", "missing_weight");
set("PF-1024", "weight_kg", "", "missing_weight");
set("PF-1009", "hs_code", "", "missing_hs_code");
set("PF-1027", "hs_code", "", "missing_hs_code");
set("PF-1014", "gtin", "", "missing_gtin");
set("PF-1002", "gtin", "7350040701410", "invalid_gtin_checksum");
set("PF-1016", "gtin", "7350040711242", "invalid_gtin_checksum");
set("PF-1029", "gtin", "735004080", "invalid_gtin_format");
set("PF-1021", "country_of_origin", "", "missing_country_of_origin");
set("PF-1010", "weight_kg", 1450, "weight_unit_error_grams");
set("PF-1026", "height_cm", 0, "implausible_dimension");
set("PF-1022", "hs_code", "9405-42", "invalid_hs_code_format");
set("PF-1023", "description", "Outdoor LED wall light with fully waterproof housing for garden and patio use.", "waterproof_claim_without_ip_rating");
set("PF-1001", "description", "Smart plug with waterproof design, schedule and energy monitoring via app.", "waterproof_claim_without_ip_rating");
set("PF-1028", "supplier_id", "SUP-11", "unknown_supplier");
// battery flag inconsistency
const batt = products.find((p) => p.contains_battery === true && p.sku !== "PF-1030")!;
set(String(batt.sku), "battery_type", "", "battery_type_missing");
set("PF-1033", "battery_type", "", "battery_type_missing");
// one product launching very soon
bySku("PF-1004").target_launch_date = "2027-01-08";
bySku("PF-1031").target_launch_date = "2027-01-20";

// --- ERP records ------------------------------------------------------------
const erp: Record<string, unknown>[] = products.map((p, i) => ({
  erp_material_id: `MAT-${500000 + i * 13 + 104}`,
  sku: p.sku,
  weight_kg: p.weight_kg === "" ? round(0.5 + rnd(), 2) : p.weight_kg === 1450 ? 1.45 : p.weight_kg,
  hs_code: p.hs_code === "" || p.hs_code === "9405-42" ? (templates.find((t) => t.category === p.category)!.hs) : p.hs_code,
  country_of_origin: p.country_of_origin || suppliers.find((s) => s.supplier_id === p.supplier_id)?.country || "CN",
  list_price_eur: p.list_price_eur,
  erp_status: p.lifecycle_stage === "development" ? "planned" : "released",
}));
const erpBy = (sku: string) => erp.find((e) => e.sku === sku)!;
const mis = (sku: string, field: string, value: unknown, defect: string) => { erpBy(sku)[field] = value; defects.push({ sku, system: "ERP", field, defect }); };
mis("PF-1005", "weight_kg", round(Number(bySku("PF-1005").weight_kg) * 1.38, 2), "weight_mismatch");
mis("PF-1013", "weight_kg", round(Number(bySku("PF-1013").weight_kg) * 0.7, 2), "weight_mismatch");
mis("PF-1025", "weight_kg", round(Number(bySku("PF-1025").weight_kg) + 0.9, 2), "weight_mismatch");
mis("PF-1032", "weight_kg", round(Number(bySku("PF-1032").weight_kg) * 1.12, 2), "weight_mismatch");
mis("PF-1008", "hs_code", "85165000", "hs_code_mismatch");
mis("PF-1017", "hs_code", "85163100", "hs_code_mismatch");
mis("PF-1034", "hs_code", "84672900", "hs_code_mismatch");
mis("PF-1012", "country_of_origin", "VN", "country_mismatch");
mis("PF-1020", "country_of_origin", "CN", "country_mismatch");
mis("PF-1015", "list_price_eur", Number(bySku("PF-1015").list_price_eur) + 20, "price_mismatch");
mis("PF-1018", "erp_status", "blocked", "erp_status_blocked");
// products missing in ERP
for (const sku of ["PF-1007", "PF-1031"]) { erp.splice(erp.findIndex((e) => e.sku === sku), 1); defects.push({ sku, system: "ERP", field: "record", defect: "missing_in_erp" }); }
// orphan ERP record
erp.push({ erp_material_id: "MAT-509990", sku: "PF-1099", weight_kg: 0.8, hs_code: "85167100", country_of_origin: "SE", list_price_eur: 49.99, erp_status: "released" });
defects.push({ sku: "PF-1099", system: "ERP", field: "record", defect: "orphan_erp_record" });

// --- Compliance evidence -----------------------------------------------------
const issuers = ["Nordtest Labs (fictional)", "Veritas Compliance Services (fictional)", "Supplier self-declaration", "Kalmar Testing Institute (fictional)"];
const evidence: Record<string, unknown>[] = [];
let doc = 7701;
for (const p of products) {
  const prod = { target_markets: String(p.target_markets).split(";"), category: String(p.category), contains_battery: p.contains_battery === true };
  for (const r of DEFAULT_RULES) {
    if (!ruleApplies(r, prod)) continue;
    const roll = rnd();
    if (roll < 0.1) { defects.push({ sku: String(p.sku), system: "EVID", field: r.required_evidence_type, defect: "evidence_missing" }); continue; }
    const issued = addDays("2024-03-01", Math.floor(rnd() * 900));
    let expiry: string | null = ["CE_DOC", "UKCA_DOC", "FCC_SDOC", "EPREL"].includes(r.required_evidence_type) ? null : addDays(issued, 1095 + Math.floor(rnd() * 365));
    const row = { doc_id: `DOC-${doc++}`, sku: p.sku, evidence_type: r.required_evidence_type, issuer: pick(issuers), issued_date: issued, expiry_date: expiry ?? "", review_status: rnd() < 0.04 ? "pending_review" : "approved" };
    if (row.review_status === "pending_review") defects.push({ sku: String(p.sku), system: "EVID", field: r.required_evidence_type, defect: "evidence_pending_review" });
    if (expiry && expiry < TODAY) defects.push({ sku: String(p.sku), system: "EVID", field: r.required_evidence_type, defect: "evidence_expired" });
    else if (expiry && expiry < String(p.target_launch_date)) defects.push({ sku: String(p.sku), system: "EVID", field: r.required_evidence_type, defect: "evidence_expires_before_launch" });
    evidence.push(row);
  }
}
// make a few deliberately expired
for (const id of ["DOC-7712", "DOC-7748", "DOC-7790"]) {
  const e = evidence.find((x) => x.doc_id === id);
  if (e && e.expiry_date) { e.expiry_date = "2026-10-31"; defects.push({ sku: String(e.sku), system: "EVID", field: String(e.evidence_type), defect: "evidence_expired" }); }
}

// a few certificates that expire between today and the planned launch
for (const id of ["DOC-7731", "DOC-7766", "DOC-7805", "DOC-7812"]) {
  const e = evidence.find((x) => x.doc_id === id);
  if (!e || !e.expiry_date) continue;
  const launch = String(bySku(String(e.sku)).target_launch_date);
  e.expiry_date = addDays(launch, -12);
  const exp = String(e.expiry_date);
  if (exp > TODAY) defects.push({ sku: String(e.sku), system: "EVID", field: String(e.evidence_type), defect: "evidence_expires_before_launch" });
}

const dataset = {
  name: "Spring 2027 Launch Portfolio",
  description: `Synthetic portfolio: ${products.length} products across 5 categories, PIM + ERP + compliance evidence. Generated ${TODAY}.`,
  products, erp_records: erp, suppliers: suppliers.map((s) => ({ ...s, certifications: s.certifications.join(";") })), evidence,
};
writeFileSync("data/sample-dataset.json", JSON.stringify(dataset, null, 2));
writeFileSync("data/sample-defects.json", JSON.stringify(defects, null, 2));
writeFileSync("public/templates/products.csv", Papa.unparse(products));
writeFileSync("public/templates/erp_records.csv", Papa.unparse(erp));
writeFileSync("public/templates/suppliers.csv", Papa.unparse(dataset.suppliers));
writeFileSync("public/templates/compliance_evidence.csv", Papa.unparse(evidence));
console.log(`products=${products.length} erp=${erp.length} evidence=${evidence.length} defects=${defects.length}`);
