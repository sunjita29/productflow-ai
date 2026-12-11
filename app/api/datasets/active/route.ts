import { NextResponse } from "next/server";
import { z } from "zod";
import { parseBody } from "@/lib/api";
import { ACTIVE_DATASET_COOKIE } from "@/lib/queries";

export async function POST(req: Request) {
  const body = await parseBody(req, z.object({ id: z.string().uuid() }));
  if ("error" in body) return body.error;
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ACTIVE_DATASET_COOKIE, body.data.id, { path: "/", sameSite: "lax" });
  return res;
}
