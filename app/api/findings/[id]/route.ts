import { NextResponse } from "next/server";
import { z } from "zod";
import { Actor, bad, parseBody } from "@/lib/api";
import { getStore, newId, nowIso } from "@/lib/db/store";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseBody(req, z.object({ status: z.enum(["open", "in_review", "resolved", "dismissed"]), actor: Actor, note: z.string().max(500).optional() }));
  if ("error" in body) return body.error;
  const store = getStore();
  const before = await store.get("findings", id);
  if (!before) return bad("Finding not found", 404);
  const finding = await store.update("findings", id, { status: body.data.status });
  await store.insert("audit_log", [{ id: newId(), entity: "finding", entity_id: id, event: `status_${body.data.status}`, actor: body.data.actor, detail: { from: before.status, to: body.data.status, note: body.data.note ?? null }, at: nowIso() }]);
  return NextResponse.json({ finding });
}
