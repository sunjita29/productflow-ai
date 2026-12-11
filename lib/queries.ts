import "server-only";
import { cookies } from "next/headers";
import { getStore } from "@/lib/db/store";
import type { AgentRun } from "@/lib/types";

export const ACTIVE_DATASET_COOKIE = "pf_dataset";

export async function getDatasets() {
  return getStore().list("datasets", undefined, { orderBy: "created_at", ascending: false });
}

export async function getActiveDataset() {
  const datasets = await getDatasets();
  const id = (await cookies()).get(ACTIVE_DATASET_COOKIE)?.value;
  return { datasets, active: datasets.find((d) => d.id === id) ?? datasets[0] ?? null };
}

export async function getRuns(datasetId: string) {
  return getStore().list("agent_runs", { dataset_id: datasetId }, { orderBy: "started_at", ascending: false });
}

export async function getLatestCompletedRun(datasetId: string): Promise<AgentRun | null> {
  const runs = await getRuns(datasetId);
  return runs.find((r) => r.status === "completed" || r.status === "completed_with_errors") ?? null;
}

export async function getRunWithTasks(runId: string) {
  const store = getStore();
  const [run, tasks] = await Promise.all([store.get("agent_runs", runId), store.list("agent_tasks", { run_id: runId })]);
  return run ? { run, tasks } : null;
}
