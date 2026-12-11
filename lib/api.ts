import { NextResponse } from "next/server";
import { z } from "zod";

export function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function parseBody<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<{ data: z.infer<S> } | { error: NextResponse }> {
  let json: unknown;
  try { json = await req.json(); } catch { return { error: bad("Invalid JSON body") }; }
  const r = schema.safeParse(json);
  if (!r.success) return { error: bad(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")) };
  return { data: r.data };
}

export const Actor = z.string().trim().min(2, "reviewer name required").max(80);
