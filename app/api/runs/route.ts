import { after, NextResponse } from "next/server";
import { z } from "zod";
import { bad, parseBody } from "@/lib/api";
import { getStore } from "@/lib/db/store";
import { createRun, executeRun } from "@/lib/agents/orchestrator";

// Long-running: the response returns immediately, the run continues in after().
export const maxDuration = 300;

export async function POST(req: Request) {
  const body = await parseBody(req, z.object({ datasetId: z.string().uuid(), mode: z.enum(["claude", "rules"]).optional() }));
  if ("error" in body) return body.error;
  const store = getStore();
  if (!(await store.get("datasets", body.data.datasetId))) return bad("Dataset not found", 404);
  const running = (await store.list("agent_runs", { dataset_id: body.data.datasetId, status: "running" })).filter((r) => Date.now() - new Date(r.started_at).getTime() < 10 * 60_000);
  if (running.length) return bad("An assessment is already running for this dataset", 409);
  const run = await createRun(body.data.datasetId, body.data.mode);
  after(() => executeRun(run.id));
  return NextResponse.json({ run }, { status: 202 });
}
