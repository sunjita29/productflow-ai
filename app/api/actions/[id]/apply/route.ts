import { NextResponse } from "next/server";
import { z } from "zod";
import { Actor, bad, parseBody } from "@/lib/api";
import { getStore, newId, nowIso } from "@/lib/db/store";
import { EDITABLE_PRODUCT_FIELDS, type Action, type AuditEntry, type Product } from "@/lib/types";
import { actionAuditDetail, ResolutionNote } from "@/lib/action-close";

const NUMERIC = new Set(["weight_kg", "length_cm", "width_cm", "height_cm", "list_price_eur"]);

/**
 * The ONLY code path that changes a product record. Preconditions:
 *  - the action's recommendation is approved by a human
 *  - it carries a proposed change sourced from another system record
 *  - the PIM value has not changed since the proposal (optimistic concurrency)
 * Before/after values are written to the audit log.
 *
 * Applying does NOT close the action by default: it moves to "in progress" so someone can verify
 * the change first. With `close: true` and a resolution note ("Apply and close"), the action is
 * also closed and its finding resolved, exactly as closing it from the status menu would. The note
 * is validated before anything is written, so a missing note never leaves a half-applied change.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseBody(req, z.object({ actor: Actor, close: z.boolean().optional(), resolution_note: z.string().max(1000).nullable().optional() })
    .refine((b) => !b.close || ResolutionNote.safeParse(b.resolution_note).success, { message: "A resolution note is required to close an action", path: ["resolution_note"] }));
  if ("error" in body) return body.error;
  const store = getStore();
  const action = await store.get("actions", id);
  if (!action) return bad("Action not found", 404);
  if (action.change_applied) return bad("Change already applied", 409);
  const rec = await store.get("recommendations", action.recommendation_id);
  if (!rec || rec.status !== "approved") return bad("Recommendation is not approved", 403);
  const pc = rec.proposed_change;
  if (!pc) return bad("This action has no proposed data change", 400);
  if (!(EDITABLE_PRODUCT_FIELDS as readonly string[]).includes(pc.field)) return bad("Field is not editable", 400);

  const product = (await store.list("products", { dataset_id: action.dataset_id, sku: pc.sku }))[0];
  if (!product) return bad("Product not found", 404);
  const current = (product as unknown as Record<string, unknown>)[pc.field];
  const currentStr = current === null || current === undefined || current === "" ? null : String(current);
  if (currentStr !== pc.current_value) return bad(`PIM value changed since the recommendation was made (now "${currentStr ?? "empty"}"). Re-run the assessment.`, 409);

  const value = NUMERIC.has(pc.field) ? Number(pc.proposed_value) : pc.proposed_value;
  const ts = nowIso();
  await store.update("products", product.id, { [pc.field]: value, updated_at: ts } as Partial<Product>);
  const close = body.data.close === true;
  const note = close ? body.data.resolution_note!.trim() : null;
  const actionPatch: Partial<Action> = close
    ? { change_applied: true, status: "done", resolution_note: note, updated_at: ts }
    : { change_applied: true, status: action.status === "todo" ? "in_progress" : action.status, updated_at: ts };
  const updated = await store.update("actions", id, actionPatch);
  if (close) await store.update("findings", action.finding_id, { status: "resolved" });
  const audit: AuditEntry[] = [{ id: newId(), entity: "product", entity_id: product.id, event: "field_updated", actor: body.data.actor, detail: { sku: pc.sku, field: pc.field, before: currentStr, after: pc.proposed_value, source_ref: pc.source_ref, recommendation_id: rec.id, approved_by: rec.reviewer }, at: ts }];
  if (close) audit.push({ id: newId(), entity: "action", entity_id: id, event: "updated", actor: body.data.actor, detail: actionAuditDetail(action, { status: "done", resolution_note: note, change_applied: true }, note), at: new Date(Date.parse(ts) + 1).toISOString() }); // 1 ms later, so newest-first lists show the close after the change
  await store.insert("audit_log", audit);
  return NextResponse.json({ action: updated, closed: close });
}
