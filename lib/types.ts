// Domain model for ProductFlow AI.
// Rows mirror the Supabase tables in supabase/migrations/0001_init.sql.

export type Market = "EU" | "UK" | "US";
export const MARKETS: Market[] = ["EU", "UK", "US"];

export type Severity = "critical" | "high" | "medium" | "low";
export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

export type FindingType = "missing_information" | "verified_error" | "potential_risk";
export const FINDING_TYPES: FindingType[] = ["missing_information", "verified_error", "potential_risk"];

export type AgentName = "data_quality" | "compliance" | "integration" | "risk" | "product_manager";
export const AGENT_NAMES: AgentName[] = ["data_quality", "compliance", "integration", "risk", "product_manager"];

export type RunMode = "claude" | "rules";

export interface Dataset {
  id: string;
  name: string;
  description: string | null;
  source: "sample" | "upload";
  product_count: number;
  created_at: string;
}

export interface Product {
  id: string;
  dataset_id: string;
  sku: string;
  name: string;
  category: string | null;
  brand: string | null;
  supplier_id: string | null;
  lifecycle_stage: string | null;
  target_launch_date: string | null;
  target_markets: string[];
  gtin: string | null;
  description: string | null;
  weight_kg: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  country_of_origin: string | null;
  hs_code: string | null;
  contains_battery: boolean | null;
  battery_type: string | null;
  ip_rating: string | null;
  materials: string | null;
  list_price_eur: number | null;
  updated_at: string;
}

/** Product fields a human may change through an approved recommendation. */
export const EDITABLE_PRODUCT_FIELDS = [
  "name",
  "category",
  "brand",
  "supplier_id",
  "gtin",
  "description",
  "weight_kg",
  "length_cm",
  "width_cm",
  "height_cm",
  "country_of_origin",
  "hs_code",
  "battery_type",
  "ip_rating",
  "materials",
  "list_price_eur",
] as const;
export type EditableProductField = (typeof EDITABLE_PRODUCT_FIELDS)[number];

export interface ErpRecord {
  id: string;
  dataset_id: string;
  erp_material_id: string;
  sku: string | null;
  weight_kg: number | null;
  hs_code: string | null;
  country_of_origin: string | null;
  list_price_eur: number | null;
  erp_status: string | null;
}

export interface Supplier {
  id: string;
  dataset_id: string;
  supplier_id: string;
  name: string;
  country: string | null;
  risk_tier: "low" | "medium" | "high" | null;
  certifications: string[];
}

export interface Evidence {
  id: string;
  dataset_id: string;
  doc_id: string;
  sku: string;
  evidence_type: string;
  issuer: string | null;
  issued_date: string | null;
  expiry_date: string | null;
  review_status: "approved" | "pending_review" | null;
}

/** Configurable demonstration rule. NOT legal advice. */
export interface ComplianceRule {
  id: string;
  rule_id: string;
  name: string;
  market: Market | "ALL";
  categories: string[]; // empty = all categories
  requires_battery: boolean; // applies only to products containing a battery
  required_evidence_type: string;
  rationale: string;
  enabled: boolean;
  demo: boolean;
}

export interface EvidenceRef {
  record_ref: string; // e.g. PIM:PF-1004, ERP:MAT-500104, EVID:DOC-7781, RULE:R-EU-CE, SUP:SUP-03
  field?: string | null;
  observed_value?: string | null;
  note?: string | null;
}

export type ActionType =
  | "update_field"
  | "request_information"
  | "request_evidence"
  | "investigate"
  | "block_launch";

export interface ProposedChange {
  system: "PIM";
  sku: string;
  field: EditableProductField;
  current_value: string | null;
  proposed_value: string;
  source_ref: string; // record the value was taken from
}

export interface Finding {
  id: string;
  run_id: string;
  dataset_id: string;
  agent: AgentName;
  title: string;
  description: string;
  finding_type: FindingType;
  severity: Severity;
  confidence: number;
  evidence: EvidenceRef[];
  check_ids: string[];
  affected_skus: string[];
  recommendation: string;
  status: "open" | "in_review" | "resolved" | "dismissed";
  launch_blocker: boolean;
  priority_rank: number | null;
  guardrail_notes: string[];
  created_at: string;
}

export interface Recommendation {
  id: string;
  finding_id: string;
  run_id: string;
  dataset_id: string;
  action_type: ActionType;
  summary: string;
  proposed_change: ProposedChange | null;
  status: "pending" | "approved" | "rejected";
  reviewer: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface Action {
  id: string;
  recommendation_id: string;
  finding_id: string;
  dataset_id: string;
  title: string;
  owner: string;
  due_date: string | null;
  status: "todo" | "in_progress" | "blocked" | "done";
  resolution_note: string | null;
  change_applied: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuditEntry {
  id: string;
  entity: string;
  entity_id: string;
  event: string;
  actor: string;
  detail: Record<string, unknown>;
  at: string;
}

export interface ProductScore {
  sku: string;
  readiness: number; // 0-100
  status: "ready" | "at_risk" | "blocked";
  counts: Record<Severity, number>;
  blockers: number;
}

export interface QualityScores {
  completeness: number; // % of required fields populated
  validity: number; // % of format checks passing
  consistency: number; // % of PIM/ERP compared values matching
  evidence_coverage: number; // % of required evidence present & valid
}

export interface RunScores {
  products: ProductScore[];
  quality: QualityScores;
  average_readiness: number;
}

export interface RiskRankingItem {
  rank: number;
  finding_id: string;
  launch_blocker: boolean;
  launch_impact: string;
  rationale: string;
}

export interface RiskOutput {
  ranking: RiskRankingItem[];
  summary: string;
}

export interface PMAssessment {
  overall_status: "ready" | "at_risk" | "blocked";
  headline: string;
  executive_summary: string;
  top_blockers: { finding_id: string; why_it_matters: string }[];
  decisions_needed: { decision: string; owner_role: string; finding_ids: string[] }[];
  open_questions: { question: string; finding_ids: string[] }[];
  product_verdicts: { sku: string; verdict: "ready" | "at_risk" | "blocked"; reason: string }[];
}

export interface AgentRun {
  id: string;
  dataset_id: string;
  mode: RunMode;
  model: string | null;
  status: "running" | "completed" | "completed_with_errors" | "failed";
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
  products_analyzed: number;
  products_skipped: number;
  assessment: PMAssessment | null;
  risk: RiskOutput | null;
  scores: RunScores | null;
  error: string | null;
}

export interface AgentTask {
  id: string;
  run_id: string;
  agent: AgentName;
  phase: "A" | "B" | "C";
  status: "queued" | "running" | "succeeded" | "fallback" | "failed";
  mode_used: RunMode | null;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  attempts: number;
  input_tokens: number | null;
  output_tokens: number | null;
  input_summary: string | null;
  output_summary: string | null;
  validation_notes: string[];
  error: string | null;
}

export interface Tables {
  datasets: Dataset;
  products: Product;
  erp_records: ErpRecord;
  suppliers: Supplier;
  compliance_evidence: Evidence;
  compliance_rules: ComplianceRule;
  agent_runs: AgentRun;
  agent_tasks: AgentTask;
  findings: Finding;
  recommendations: Recommendation;
  actions: Action;
  audit_log: AuditEntry;
}
export type TableName = keyof Tables;
