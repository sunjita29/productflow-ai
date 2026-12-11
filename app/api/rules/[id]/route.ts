import { NextResponse } from "next/server";
import { z } from "zod";
import { Actor, bad, parseBody } from "@/lib/api";
import { getStore, newId, nowIso } from "@/lib/db/store";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await parseBody(req, z.object({ enabled: z.boolean(), actor: Actor }));
  if ("error" in body) return body.error;
  const store = getStore();
  const rule = await store.update("compliance_rules", id, { enabled: body.data.enabled });
  if (!rule) return bad("Rule not found", 404);
  await store.insert("audit_log", [{ id: newId(), entity: "compliance_rule", entity_id: id, event: body.data.enabled ? "enabled" : "disabled", actor: body.data.actor, detail: { rule_id: rule.rule_id }, at: nowIso() }]);
  return NextResponse.json({ rule });
}
