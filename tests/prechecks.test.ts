/**
 * Unit tests for lib/agents/prechecks.ts (deterministic pre-checks, docs/AGENTS.md §2).
 *
 * Every test starts from one clean base product that produces no signals, then
 * changes exactly one thing. "today" is fixed so results never depend on the
 * real date.
 *
 * Run: npm test
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { runPrechecks, type Signal } from "../lib/agents/prechecks";
import type { RunContext } from "../lib/agents/context";
import { DEFAULT_RULES } from "../lib/rules";
import type { ComplianceRule, ErpRecord, Evidence, Product, Supplier } from "../lib/types";

const TODAY = "2026-12-10";
const LAUNCH = "2027-02-08"; // 60 days after TODAY

const product = (o: Partial<Product> = {}): Product => ({
  id: "PF-T1", dataset_id: "d", sku: "PF-T1", name: "Test drill", category: "Power Tools", brand: "Torqline",
  supplier_id: "SUP-1", lifecycle_stage: "development", target_launch_date: LAUNCH, target_markets: ["UK"],
  gtin: "4006381333931", description: "Cordless drill", weight_kg: 1.2, length_cm: 30, width_cm: 8, height_cm: 25,
  country_of_origin: "SE", hs_code: "84672100", contains_battery: false, battery_type: null, ip_rating: null,
  materials: "steel", list_price_eur: 49.99, updated_at: "", ...o,
});
const erpFor = (sku: string | null, o: Partial<ErpRecord> = {}): ErpRecord => ({
  id: "MAT-T1", dataset_id: "d", erp_material_id: "MAT-T1", sku, weight_kg: 1.2, hs_code: "84672100",
  country_of_origin: "SE", list_price_eur: 49.99, erp_status: "released", ...o,
});
const doc = (o: Partial<Evidence> = {}): Evidence => ({
  id: "DOC-T1", dataset_id: "d", doc_id: "DOC-T1", sku: "PF-T1", evidence_type: "UKCA_DOC", issuer: "Test lab",
  issued_date: "2025-01-01", expiry_date: null, review_status: "approved", ...o,
});
const SUPPLIER: Supplier = { id: "SUP-1", dataset_id: "d", supplier_id: "SUP-1", name: "Supplier", country: "SE", risk_tier: "low", certifications: [] };
const RULES: ComplianceRule[] = DEFAULT_RULES.map((r) => ({ ...r, id: r.rule_id }));

interface Setup { products?: Product[]; erp?: ErpRecord[]; suppliers?: Supplier[]; evidence?: Evidence[]; rules?: ComplianceRule[] }
function run(s: Setup = {}) {
  const products = s.products ?? [product()];
  const ctx: RunContext = {
    dataset: { id: "d", name: "test", description: null, source: "sample", product_count: products.length, created_at: "" },
    today: TODAY,
    products,
    skipped: 0,
    erp: s.erp ?? products.map((p) => erpFor(p.sku)),
    suppliers: s.suppliers ?? [SUPPLIER],
    evidence: s.evidence ?? [doc()],
    rules: s.rules ?? RULES,
    index: new Map(),
    skus: new Set(products.map((p) => p.sku)),
  };
  return runPrechecks(ctx);
}
/** "check_id kind/severity/action" for compact, exact comparisons. */
const sig = (s: Signal) => `${s.check_id} ${s.kind}/${s.severity}/${s.recommendation.action_type}`;
const sigs = (s: Setup = {}) => run(s).signals.map(sig);
const only = (s: Setup, expected: string[]) => assert.deepEqual(sigs(s), expected);
const one = (s: Setup) => {
  const r = run(s).signals;
  assert.equal(r.length, 1, JSON.stringify(r.map(sig)));
  return r[0];
};

describe("baseline", () => {
  test("1. the clean base product produces no signals and full quality scores", () => {
    const r = run();
    assert.deepEqual(r.signals, []);
    assert.deepEqual(r.quality, { completeness: 100, validity: 100, consistency: 100, evidence_coverage: 100 });
  });
});

describe("data quality", () => {
  test("2. each blank required field gives one missing_field signal with the documented severity", async (t) => {
    const expected: Record<string, string> = {
      category: "high", brand: "low", supplier_id: "high", gtin: "high", description: "medium", weight_kg: "medium",
      length_cm: "low", width_cm: "low", height_cm: "low", country_of_origin: "high", hs_code: "high", target_launch_date: "high",
    };
    for (const [field, severity] of Object.entries(expected)) {
      await t.test(field, () => {
        const s = one({ products: [product({ [field]: null })] });
        assert.equal(s.check_id, `DQ.missing_field:PF-T1:${field}`);
        assert.equal(s.kind, "missing_information");
        assert.equal(s.severity, severity);
      });
    }
    assert.equal(run({ products: [product({ brand: null })] }).quality.completeness, 91.7);
  });

  test("3. blank HS code with an ERP value: update_field from ERP, no mismatch", () => {
    const s = one({ products: [product({ hs_code: null })] });
    assert.equal(sig(s), "DQ.missing_field:PF-T1:hs_code missing_information/high/update_field");
    assert.deepEqual(s.recommendation.proposed_change, { sku: "PF-T1", field: "hs_code", proposed_value: "84672100", source_ref: "ERP:MAT-T1" });
  });

  test("4. blank description (no source system holds it): request_information from the Content team", () => {
    const s = one({ products: [product({ description: null })] });
    assert.equal(sig(s), "DQ.missing_field:PF-T1:description missing_information/medium/request_information");
    assert.match(s.recommendation.summary, /Content team/);
    assert.match(s.recommendation.summary, /No source system holds this value\./);
  });

  test("5. no target markets: one high missing_field signal and no compliance signals", () => {
    only({ products: [product({ target_markets: [] })] }, ["DQ.missing_field:PF-T1:target_markets missing_information/high/request_information"]);
  });

  test("6. wrong GTIN check digit: invalid_gtin_checksum", () => {
    const s = one({ products: [product({ gtin: "4006381333932" })] });
    assert.equal(sig(s), "DQ.invalid_gtin:PF-T1:gtin verified_error/high/request_information");
    assert.equal(s.code, "invalid_gtin_checksum");
  });

  test("7. wrong GTIN length: invalid_gtin_format", () => {
    const s = one({ products: [product({ gtin: "12345" })] });
    assert.equal(sig(s), "DQ.invalid_gtin:PF-T1:gtin verified_error/high/request_information");
    assert.equal(s.code, "invalid_gtin_format");
  });

  test("8. invalid HS code with a valid ERP value: update_field, plus the ERP mismatch", () => {
    only({ products: [product({ hs_code: "9405-42" })] }, [
      "DQ.invalid_hs_code:PF-T1:hs_code verified_error/high/update_field",
      "INT.mismatch:PF-T1:hs_code verified_error/high/update_field",
    ]);
  });

  test("9. invalid HS code with no valid ERP value: request_information", () => {
    const r = run({ products: [product({ hs_code: "9405-42" })], erp: [erpFor("PF-T1", { hs_code: "12-34" })] }).signals;
    assert.equal(sig(r[0]), "DQ.invalid_hs_code:PF-T1:hs_code verified_error/high/request_information");
  });

  test("10. a dimension of 0 or below is a verified error", () => {
    for (const h of [0, -1]) {
      assert.equal(sig(one({ products: [product({ height_cm: h })] })), "DQ.non_positive_dimension:PF-T1:height_cm verified_error/medium/request_information");
    }
  });

  const group = (outlierErpWeight: number): Setup => {
    const ps = [product({ sku: "PF-A", weight_kg: 1.2 }), product({ sku: "PF-B", weight_kg: 1.3 }), product({ sku: "PF-C", weight_kg: 1250 })];
    return {
      products: ps,
      erp: ps.map((p) => erpFor(p.sku, { erp_material_id: `MAT-${p.sku}`, weight_kg: p.sku === "PF-C" ? outlierErpWeight : p.weight_kg })),
      evidence: ps.map((p) => doc({ doc_id: `DOC-${p.sku}`, sku: p.sku })),
    };
  };

  test("11. weight over 10x the category median that matches ERP in grams: update_field, no double-counted mismatch", () => {
    const s = one(group(1.25));
    assert.equal(sig(s), "DQ.weight_outlier:PF-C:weight_kg potential_risk/medium/update_field");
    assert.match(s.message, /grams-to-kg/);
  });

  test("12. weight outlier that does not look like grams: investigate", () => {
    assert.equal(sig(one(group(5))), "DQ.weight_outlier:PF-C:weight_kg potential_risk/medium/investigate");
  });

  test("13. battery flagged but battery type blank", () => {
    only(
      { products: [product({ contains_battery: true })], evidence: [doc(), doc({ doc_id: "DOC-UN", evidence_type: "UN38_3" })] },
      ["DQ.battery_type_missing:PF-T1:battery_type missing_information/medium/request_information"],
    );
  });

  test("14. water-resistance claim needs an IP rating", () => {
    assert.equal(sig(one({ products: [product({ description: "Splash-proof drill" })] })), "DQ.unsupported_claim:PF-T1:description potential_risk/medium/investigate");
    only({ products: [product({ description: "Splash-proof drill", ip_rating: "IPX4" })] }, []);
  });

  test("15. unknown supplier is flagged only when a supplier list is loaded", () => {
    assert.equal(sig(one({ products: [product({ supplier_id: "SUP-404" })] })), "DQ.unknown_supplier:PF-T1:supplier_id verified_error/high/request_information");
    only({ products: [product({ supplier_id: "SUP-404" })], suppliers: [] }, []);
  });

  test("16. a past launch date is flagged unless the product is launched", () => {
    const past = { target_launch_date: "2026-11-01" };
    const s = run({ products: [product(past)] }).signals.find((x) => x.code === "launch_date_past");
    assert.ok(s);
    assert.equal(sig(s), "DQ.launch_date_past:PF-T1:target_launch_date potential_risk/medium/request_information");
    assert.equal(run({ products: [product({ ...past, lifecycle_stage: "launched" })] }).signals.some((x) => x.code === "launch_date_past"), false);
  });
});

describe("integration", () => {
  test("17. no ERP record: missing_in_erp, no mismatches, consistency 100 (nothing to compare)", () => {
    const r = run({ erp: [] });
    assert.deepEqual(r.signals.map(sig), ["INT.missing_in_erp:PF-T1:record missing_information/high/request_information"]);
    assert.equal(r.quality.consistency, 100);
  });

  test("18. weight differences: 4% ignored, 10% medium, 40% high; always investigate", () => {
    only({ products: [product({ weight_kg: 1.248 })] }, []);
    only({ products: [product({ weight_kg: 1.32 })] }, ["INT.mismatch:PF-T1:weight_kg verified_error/medium/investigate"]);
    only({ products: [product({ weight_kg: 1.68 })] }, ["INT.mismatch:PF-T1:weight_kg verified_error/high/investigate"]);
  });

  test("19. country of origin: case differences ignored, real differences high + update_field", () => {
    only({ products: [product({ country_of_origin: "se" })] }, []);
    const s = one({ products: [product({ country_of_origin: "DE" })] });
    assert.equal(sig(s), "INT.mismatch:PF-T1:country_of_origin verified_error/high/update_field");
    assert.equal(s.code, "country_of_origin_mismatch");
  });

  test("20. price: under 0.01 ignored, larger differences medium + update_field", () => {
    only({ products: [product({ list_price_eur: 49.995 })] }, []);
    const s = one({ products: [product({ list_price_eur: 50.99 })] });
    assert.equal(sig(s), "INT.mismatch:PF-T1:list_price_eur verified_error/medium/update_field");
    assert.equal(s.code, "list_price_eur_mismatch");
  });

  test("21. material blocked in ERP is flagged unless the product is discontinued", () => {
    assert.equal(sig(one({ erp: [erpFor("PF-T1", { erp_status: "blocked" })] })).split(" ")[0], "INT.erp_blocked:PF-T1:erp_status");
    const s = one({ erp: [erpFor("PF-T1", { erp_status: "blocked" })] });
    assert.equal(`${s.kind}/${s.severity}`, "potential_risk/high");
    only({ products: [product({ lifecycle_stage: "discontinued" })], erp: [erpFor("PF-T1", { erp_status: "blocked" })] }, []);
  });

  test("22. ERP records with an unknown SKU or no SKU are orphans (low, not tied to a product)", () => {
    const r = run({ erp: [erpFor("PF-T1"), erpFor("PF-9999", { erp_material_id: "MAT-X" }), erpFor(null, { erp_material_id: "MAT-Y" })] }).signals;
    assert.deepEqual(r.map((s) => `${s.check_id} ${s.kind}/${s.severity}`), ["INT.orphan_erp:MAT-X:record verified_error/low", "INT.orphan_erp:MAT-Y:record verified_error/low"]);
    assert.ok(r.every((s) => s.sku === null));
  });
});

describe("compliance evidence", () => {
  const missing = "CMP.missing_evidence:PF-T1:R-UK-UKCA missing_information";

  test("23. missing evidence is critical within 45 days of launch, otherwise high", () => {
    const at = (launch: string | null) => {
      const s = run({ products: [product({ target_launch_date: launch })], evidence: [] }).signals.filter((x) => x.code === "evidence_missing");
      assert.equal(s.length, 1);
      return sig(s[0]);
    };
    assert.equal(at("2027-01-09"), `${missing}/critical/request_evidence`); // 30 days
    assert.equal(at("2027-01-24"), `${missing}/critical/request_evidence`); // 45 days
    assert.equal(at("2027-01-25"), `${missing}/high/request_evidence`); // 46 days
    assert.equal(at(null), `${missing}/high/request_evidence`); // no launch date
  });

  test("24. evidence expired before today: critical verified error", () => {
    const s = one({ evidence: [doc({ expiry_date: "2026-11-30" })] });
    assert.equal(`${s.check_id} ${s.kind}/${s.severity}`, "CMP.expired_evidence:PF-T1:R-UK-UKCA verified_error/critical");
    assert.equal(s.code, "evidence_expired");
  });

  test("25. evidence that expires before launch: high, but still counted as covered", () => {
    const r = run({ evidence: [doc({ expiry_date: "2027-01-01" })] });
    assert.deepEqual(r.signals.map((s) => `${s.check_id} ${s.kind}/${s.severity}`), ["CMP.expires_before_launch:PF-T1:R-UK-UKCA potential_risk/high"]);
    assert.equal(r.quality.evidence_coverage, 100);
  });

  test("26. evidence pending review: medium, not counted as covered", () => {
    const r = run({ evidence: [doc({ review_status: "pending_review" })] });
    assert.deepEqual(r.signals.map((s) => `${s.check_id} ${s.kind}/${s.severity}`), ["CMP.pending_review:PF-T1:R-UK-UKCA potential_risk/medium"]);
    assert.equal(r.quality.evidence_coverage, 0);
  });

  // C5 is an UNRESOLVED product decision (docs/PRD.md Q8). This test records
  // the current priority order (expired > expires before launch > pending);
  // it is not a decision that the behaviour is correct.
  test("27. pending + expired reports only expiry; pending + expires-before-launch reports only that (C5, unresolved)", () => {
    assert.deepEqual(sigs({ evidence: [doc({ review_status: "pending_review", expiry_date: "2026-11-30" })] }).map((x) => x.split(" ")[0]), ["CMP.expired_evidence:PF-T1:R-UK-UKCA"]);
    const r = run({ evidence: [doc({ review_status: "pending_review", expiry_date: "2027-01-01" })] });
    assert.deepEqual(r.signals.map((s) => s.check_id), ["CMP.expires_before_launch:PF-T1:R-UK-UKCA"]);
    assert.equal(r.quality.evidence_coverage, 100);
  });

  test("28. rules apply by market, category, battery and enabled flag; the best document is used", () => {
    const ruleIds = (s: Setup) => run({ evidence: [], ...s }).signals.filter((x) => x.domain === "compliance").map((x) => x.check_id.split(":")[2]).sort();
    assert.deepEqual(ruleIds({}), ["R-UK-UKCA"]); // UK-only product: no EU rules
    assert.deepEqual(ruleIds({ products: [product({ target_markets: ["US"], category: "Smart Home" })] }), ["R-US-FCC"]);
    assert.deepEqual(ruleIds({ products: [product({ target_markets: ["US"] })] }), []); // FCC is Smart Home only
    assert.deepEqual(ruleIds({ products: [product({ contains_battery: true, battery_type: "Li-ion" })] }), ["R-ALL-UN383", "R-UK-UKCA"]);
    assert.deepEqual(ruleIds({ rules: RULES.map((r) => (r.rule_id === "R-UK-UKCA" ? { ...r, enabled: false } : r)) }), []);
    // one pending and one approved, valid document: the approved one is used, no signal
    only({ evidence: [doc({ doc_id: "DOC-P", review_status: "pending_review" }), doc({ doc_id: "DOC-A" })] }, []);
  });
});
