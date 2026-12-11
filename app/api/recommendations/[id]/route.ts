import { NextResponse } from "next/server";
import { z } from "zod";
import { Actor, bad, parseBody } from "@/lib/api";
import { getStore, newId, nowIso } from "@/lib/db/store";

const Review = z.object({
  decision: z.enum(["approve", "reject"]),
  reviewer: Actor,
  note: z.string().max(1000).optional(),
  owner: z.string().trim().max(80).optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).refine((r) => r.decision === "reject" || (r.owner && r.owner.length >= 2), { message: "An owner is required to approve", path: ["owner"] })
  .refine((r) => r.decision === "approve" || (r.note && r.note.trim().length >= 3), { message: "A reason is required to reject", path: ["note"] });

/** Human-in-the-loop gate. Approval creates a tracked action. It does NOT change product data. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseBody(req, Review);
  if ("error" in body) return body.error;
  const store = getStore();
  const rec = await store.get("recommendations", id);
  if (!rec) return bad("Recommendation not found", 404);
  if (rec.status !== "pending") return bad(`Recommendation already ${rec.status}`, 409);
  const ts = nowIso();
  const { decision, reviewer, note, owner, due_date } = body.data;
  const updated = await store.update("recommendations", id, { status: decision === "approve" ? "approved" : "rejected", reviewer, review_note: note ?? null, reviewed_at: ts });

  let action = null;
  const finding = await store.get("findings", rec.finding_id);
  if (decision === "approve") {
    action = { id: newId(), recommendation_id: id, finding_id: rec.finding_id, dataset_id: rec.dataset_id, title: finding?.title ?? rec.summary, owner: owner!, due_date: due_date ?? null, status: "todo" as const, resolution_note: null, change_applied: false, created_at: ts, updated_at: ts };
    await store.insert("actions", [action]);
    if (finding && finding.status === "open") await store.update("findings", finding.id, { status: "in_review" });
  } else if (finding && finding.status === "open") {
    // a rejected recommendation leaves the finding open: the problem still exists
  }
  await store.insert("audit_log", [{ id: newId(), entity: "recommendation", entity_id: id, event: decision === "approve" ? "approved" : "rejected", actor: reviewer, detail: { note: note ?? null, owner: owner ?? null, action_id: action?.id ?? null, proposed_change: rec.proposed_change }, at: ts }]);
  return NextResponse.json({ recommendation: updated, action });
}
