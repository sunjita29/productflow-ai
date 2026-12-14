import type { AgentRun } from "./types";
import { formatDateTime, formatDuration } from "./utils";

/** Display values for one run-history entry. The desktop table and the narrow-screen list both use
 *  this, so the two layouts always show the same information. */
export interface RunHistoryRow {
  id: string;
  shortId: string;
  started: string;
  mode: string;
  status: AgentRun["status"];
  duration: string;
  findings: string;
  overall: string;
}

export function runHistoryRow(run: Pick<AgentRun, "id" | "started_at" | "mode" | "status" | "duration_ms" | "assessment">, findingCount?: number): RunHistoryRow {
  return {
    id: run.id,
    shortId: run.id.slice(0, 8),
    started: formatDateTime(run.started_at),
    mode: run.mode === "claude" ? "Claude" : "Rules (deterministic)",
    status: run.status,
    duration: formatDuration(run.duration_ms),
    findings: findingCount === undefined ? "—" : String(findingCount),
    overall: run.assessment?.headline ?? "—",
  };
}
