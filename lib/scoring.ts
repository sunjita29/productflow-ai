import type { Finding, ProductScore, Severity } from "@/lib/types";

/**
 * Deterministic readiness scoring. Kept out of the LLM on purpose: the same findings
 * must always produce the same score, and reviewers must be able to explain a number.
 */
export const SEVERITY_PENALTY: Record<Severity, number> = { critical: 35, high: 15, medium: 6, low: 2 };
export const READY_THRESHOLD = 80;

type ScorableFinding = Pick<Finding, "severity" | "affected_skus" | "status" | "launch_blocker">;

export function scoreProducts(skus: string[], findings: ScorableFinding[]): ProductScore[] {
  const open = findings.filter((f) => f.status === "open" || f.status === "in_review");
  return skus.map((sku) => {
    const mine = open.filter((f) => f.affected_skus.includes(sku));
    const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0 };
    mine.forEach((f) => counts[f.severity]++);
    const penalty = mine.reduce((s, f) => s + SEVERITY_PENALTY[f.severity], 0);
    const readiness = Math.max(0, 100 - penalty);
    const blockers = mine.filter((f) => f.launch_blocker).length;
    const status: ProductScore["status"] = blockers > 0 ? "blocked" : readiness < READY_THRESHOLD || counts.high > 0 ? "at_risk" : "ready";
    return { sku, readiness, status, counts, blockers };
  });
}

export function averageReadiness(scores: ProductScore[]) {
  return scores.length ? Math.round(scores.reduce((s, p) => s + p.readiness, 0) / scores.length) : 0;
}
