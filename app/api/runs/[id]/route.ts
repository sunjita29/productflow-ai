import { NextResponse } from "next/server";
import { bad } from "@/lib/api";
import { getRunWithTasks } from "@/lib/queries";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const data = await getRunWithTasks((await params).id);
  if (!data) return bad("Run not found", 404);
  return NextResponse.json(data);
}
