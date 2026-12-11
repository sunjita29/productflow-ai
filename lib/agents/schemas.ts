import { z } from "zod";
import { EDITABLE_PRODUCT_FIELDS, FINDING_TYPES, SEVERITIES } from "@/lib/types";

/**
 * Output contracts. These are sent to Claude as tool input schemas (via z.toJSONSchema)
 * AND used to validate the response. The model's output is untrusted until it parses here.
 */
export const EvidenceRefOut = z.object({
  record_ref: z.string().describe("Exact record reference from the input, e.g. PIM:PF-1004, ERP:MAT-500104, EVID:DOC-7781, RULE:R-EU-CE, SUP:SUP-03"),
  field: z.string().nullable().optional(),
  observed_value: z.string().nullable().optional().describe("Value exactly as it appears in the record. Null if the value is absent."),
  note: z.string().nullable().optional(),
});

export const ACTION_TYPES = ["update_field", "request_information", "request_evidence", "investigate", "block_launch"] as const;

export const FindingOut = z.object({
  title: z.string().min(3).max(160),
  description: z.string().min(10).max(1500),
  finding_type: z.enum(FINDING_TYPES).describe("missing_information = value/evidence absent; verified_error = proven by a cited deterministic check; potential_risk = needs human judgement"),
  severity: z.enum(SEVERITIES),
  confidence: z.number().min(0).max(1),
  evidence: z.array(EvidenceRefOut).min(1).max(40),
  check_ids: z.array(z.string()).max(60).describe("check_id values of the pre-check signals this finding is based on"),
  affected_skus: z.array(z.string()).max(75),
  recommendation: z.object({
    action_type: z.enum(ACTION_TYPES),
    summary: z.string().min(5).max(600),
    proposed_change: z
      .object({
        sku: z.string(),
        field: z.enum(EDITABLE_PRODUCT_FIELDS),
        proposed_value: z.string().describe("Must be copied exactly from a value observed in a cited source record. Never invent a value."),
        source_ref: z.string().describe("record_ref the proposed value was taken from"),
      })
      .nullable()
      .optional(),
  }),
});
export type FindingOut = z.infer<typeof FindingOut>;

export const SpecialistOutput = z.object({
  findings: z.array(FindingOut).max(80),
  notes: z.string().max(1500).optional().describe("Anything you could not assess and why"),
});
export type SpecialistOutput = z.infer<typeof SpecialistOutput>;

export const RiskOut = z.object({
  summary: z.string().min(10).max(1500),
  ranking: z
    .array(
      z.object({
        finding_id: z.string().describe("id of a finding from the input"),
        launch_blocker: z.boolean(),
        launch_impact: z.string().max(300),
        rationale: z.string().max(500),
      })
    )
    .max(60)
    .describe("Most important first"),
  additional_findings: z.array(FindingOut).max(10).describe("Only potential_risk findings about supplier or schedule risk, citing SUP: or PIM: records"),
});
export type RiskOut = z.infer<typeof RiskOut>;

export const PMOut = z.object({
  overall_status: z.enum(["ready", "at_risk", "blocked"]),
  headline: z.string().min(5).max(200),
  executive_summary: z.string().min(20).max(2500),
  top_blockers: z.array(z.object({ finding_id: z.string(), why_it_matters: z.string().max(400) })).max(10),
  decisions_needed: z.array(z.object({ decision: z.string().max(400), owner_role: z.string().max(80), finding_ids: z.array(z.string()).max(20) })).max(8),
  open_questions: z.array(z.object({ question: z.string().max(400), finding_ids: z.array(z.string()).max(20) })).max(10),
  product_verdicts: z.array(z.object({ sku: z.string(), verdict: z.enum(["ready", "at_risk", "blocked"]), reason: z.string().max(300) })).max(80),
});
export type PMOut = z.infer<typeof PMOut>;
