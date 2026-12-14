import type { RunMode } from "@/lib/types";

/**
 * Wording for output produced in rules mode (portfolio step 2).
 *
 * Rules-mode output is deterministic rules-based processing: no language model
 * is called. The interface must never present it as AI-generated. Claude-mode
 * wording is unchanged and stays in the components.
 *
 * Pure and client-safe.
 */
export const RULES_OUTPUT_LABEL = "deterministic rules, not AI-generated";

export const RULES_RUN_NOTE =
  "Rules mode: every agent ran its deterministic rules implementation. No AI model was called, so the findings, ranking and summary from this run are rules-based output, not AI-generated.";

export const RULES_MODE_EXPLAINER =
  "Without an API key, each agent applies deterministic rules; no AI model is called.";

/** True when an agent's output came from its rules implementation (its own mode if known, else the run's mode). */
export function isRulesOutput(taskMode: RunMode | null | undefined, runMode: RunMode): boolean {
  return (taskMode ?? runMode) === "rules";
}
