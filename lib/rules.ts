import type { ComplianceRule, Product } from "@/lib/types";

/**
 * DEMONSTRATION compliance rules. These are simplified, illustrative rules used to
 * show how an evidence-readiness check works. They are NOT legal advice and are not
 * a complete or accurate statement of any regulation.
 */
export const DEFAULT_RULES: Omit<ComplianceRule, "id">[] = [
  { rule_id: "R-EU-CE", name: "EU Declaration of Conformity", market: "EU", categories: [], requires_battery: false, required_evidence_type: "CE_DOC", rationale: "Demo rule: products placed on the EU market need a signed Declaration of Conformity.", enabled: true, demo: true },
  { rule_id: "R-EU-ROHS", name: "RoHS test report", market: "EU", categories: [], requires_battery: false, required_evidence_type: "ROHS_TEST", rationale: "Demo rule: electrical products need a restricted-substances test report.", enabled: true, demo: true },
  { rule_id: "R-EU-REACH", name: "REACH SVHC statement", market: "EU", categories: [], requires_battery: false, required_evidence_type: "REACH_SVHC", rationale: "Demo rule: supplier statement on substances of very high concern.", enabled: true, demo: true },
  { rule_id: "R-UK-UKCA", name: "UK Declaration of Conformity", market: "UK", categories: [], requires_battery: false, required_evidence_type: "UKCA_DOC", rationale: "Demo rule: products sold in Great Britain need a UK declaration.", enabled: true, demo: true },
  { rule_id: "R-US-FCC", name: "FCC Supplier Declaration", market: "US", categories: ["Smart Home"], requires_battery: false, required_evidence_type: "FCC_SDOC", rationale: "Demo rule: radio-connected devices sold in the US need an FCC declaration.", enabled: true, demo: true },
  { rule_id: "R-ALL-UN383", name: "UN 38.3 battery transport test", market: "ALL", categories: [], requires_battery: true, required_evidence_type: "UN38_3", rationale: "Demo rule: lithium batteries need a transport test summary before shipping.", enabled: true, demo: true },
  { rule_id: "R-EU-BATT", name: "Battery regulation documentation", market: "EU", categories: [], requires_battery: true, required_evidence_type: "BATTERY_REG", rationale: "Demo rule: battery-containing products need battery labelling and documentation.", enabled: true, demo: true },
  { rule_id: "R-EU-FCM", name: "Food-contact material declaration", market: "EU", categories: ["Kitchen Appliances"], requires_battery: false, required_evidence_type: "FOOD_CONTACT", rationale: "Demo rule: parts in contact with food need a food-contact declaration.", enabled: true, demo: true },
  { rule_id: "R-EU-EPREL", name: "Energy label registration", market: "EU", categories: ["Lighting"], requires_battery: false, required_evidence_type: "EPREL", rationale: "Demo rule: light sources need an energy-label database registration.", enabled: true, demo: true },
];

export const EVIDENCE_LABELS: Record<string, string> = {
  CE_DOC: "EU Declaration of Conformity",
  ROHS_TEST: "RoHS test report",
  REACH_SVHC: "REACH SVHC statement",
  UKCA_DOC: "UK Declaration of Conformity",
  FCC_SDOC: "FCC Supplier Declaration",
  UN38_3: "UN 38.3 test summary",
  BATTERY_REG: "Battery documentation",
  FOOD_CONTACT: "Food-contact declaration",
  EPREL: "Energy label registration",
};

export function ruleApplies(rule: Pick<ComplianceRule, "market" | "categories" | "requires_battery" | "enabled">, product: Pick<Product, "target_markets" | "category" | "contains_battery">) {
  if (!rule.enabled) return false;
  if (rule.market !== "ALL" && !product.target_markets.includes(rule.market)) return false;
  if (rule.categories.length && !rule.categories.includes(product.category ?? "")) return false;
  if (rule.requires_battery && product.contains_battery !== true) return false;
  return true;
}
