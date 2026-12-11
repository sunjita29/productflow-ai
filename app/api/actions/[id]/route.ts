import { NextResponse } from "next/server";
import { z } from "zod";
import { Actor, bad, parseBody } from "@/lib/api";
import { getStore, newId, nowIso } from "@/lib/db/store";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseBody(req, z.object({
    actor: Actor,
    status: z.enum(["todo", "in_progress", "blocked", "done"]).optional(),
    owner: z.string().trim().min(2).max(80).optional(),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    resolution_note: z.string().max(1000).nullable().optional(),
  }).refine((b) => b.status !== "done" || (b.resolution_note && b.resolution_note.trim().length >= 3), { message: "A resolution note is required to close an action", path: ["resolution_note"] }));
  if ("error" in body) return body.error;
  const store = getStore();
  const before = await store.get("actions", id);
  if (!before) return bad("Action not found", 404);
  const { actor, ...patch } = body.data;
  const action = await store.update("actions", id, { ...patch, updated_at: nowIso() });
  if (patch.status === "done") await store.update("findings", before.finding_id, { status: "resolved" });
  await store.insert("audit_log", [{ id: newId(), entity: "action", entity_id: id, event: "updated", actor, detail: { before: { status: before.status, owner: before.owner, due_date: before.due_date }, after: patch }, at: nowIso() }]);
  return NextResponse.json({ action });
}
