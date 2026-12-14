import type { AgentName } from "@/lib/types";

/** Client-safe agent metadata (no prompts, no server code). Rendered on the Agents page. */
export interface AgentInfo {
  name: AgentName;
  title: string;
  short: string;
  phase: "A" | "B" | "C";
  responsibility: string;
  inputs: string[];
  outputs: string[];
  boundaries: string[];
}

export const AGENTS: Record<AgentName, AgentInfo> = {
  data_quality: {
    name: "data_quality",
    title: "Data Quality Agent",
    short: "Data Quality",
    phase: "A",
    responsibility: "Assesses completeness, validity and plausibility of PIM product records.",
    inputs: ["PIM product records", "Data-quality pre-check signals", "Category weight medians", "Supplier master IDs"],
    outputs: ["Findings (missing / verified / potential)", "Field-level evidence", "Sourced correction proposals"],
    boundaries: ["No compliance or cross-system judgements", "Never proposes a value absent from a source record", "Flags claims; does not rewrite marketing copy"],
  },
  compliance: {
    name: "compliance",
    title: "Compliance Agent",
    short: "Compliance",
    phase: "A",
    responsibility: "Evaluates evidence readiness against configurable demonstration rules per target market.",
    inputs: ["Product category, markets, battery flag, launch date", "Compliance evidence records", "Enabled demo rules", "Evidence-gap signals"],
    outputs: ["Evidence gaps, expiries and review issues", "Evidence requests"],
    boundaries: ["Only applies configured demo rules; not legal advice", "Never assumes evidence exists without a record", "Does not judge product data quality"],
  },
  integration: {
    name: "integration",
    title: "Integration Agent",
    short: "Integration",
    phase: "A",
    responsibility: "Checks consistency between PIM and ERP and detects orphan or missing records.",
    inputs: ["PIM↔ERP field comparisons", "Unmatched records", "System-of-record configuration"],
    outputs: ["Mismatch and sync findings", "Alignment proposals where a system of record is configured"],
    boundaries: ["Does not decide which value is correct unless a system of record is configured", "Read-only: never writes to ERP"],
  },
  risk: {
    name: "risk",
    title: "Risk & Prioritisation Agent",
    short: "Risk & Priority",
    phase: "B",
    responsibility: "Ranks specialist findings into a launch-blocker list using severity, launch dates and supplier risk.",
    inputs: ["Validated Phase A findings", "Launch dates and days-to-launch", "Supplier risk tiers"],
    outputs: ["Ranked findings with launch impact", "Launch-blocker flags", "Supplier/schedule risk findings"],
    boundaries: ["Cannot create evidence or change specialist findings", "Critical findings always block (policy)", "Additional findings are potential risks only"],
  },
  product_manager: {
    name: "product_manager",
    title: "Product Manager Agent",
    short: "Product Manager",
    phase: "C",
    responsibility: "Synthesises all outputs into a consolidated readiness assessment for decision makers.",
    inputs: ["Open and in-review findings (dismissed/resolved left out)", "Risk ranking of those findings", "Deterministic readiness and quality scores"],
    outputs: ["Overall status and executive summary", "Top blockers, decisions needed, open questions", "Per-product verdicts"],
    boundaries: ["Cannot change scores or resolve findings", "Cannot mark a blocked product ready", "Must reference finding IDs"],
  },
};

export const AGENT_ORDER: AgentName[] = ["data_quality", "compliance", "integration", "risk", "product_manager"];
