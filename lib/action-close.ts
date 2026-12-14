import { z } from "zod";

/** Shared rule for closing an action: a short description of how it was resolved is required. */
export const ResolutionNote = z.string().trim().min(3, "A resolution note is required to close an action").max(1000);

/**
 * Audit detail for an action status change. `note` is the closure note, kept at the top level
 * so the audit trail can show it next to the event.
 */
export function actionAuditDetail(
  before: { status: string; owner: string; due_date: string | null },
  after: Record<string, unknown>,
  note?: string | null,
): Record<string, unknown> {
  return { before: { status: before.status, owner: before.owner, due_date: before.due_date }, after, ...(note ? { note } : {}) };
}
