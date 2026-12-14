import type { Dataset } from "@/lib/types";

/**
 * The date an assessment is evaluated "as of" (ROADMAP portfolio step 1).
 *
 * The built-in synthetic sample is always assessed as of the date it was
 * generated for (scripts/generate-sample-data.ts TODAY), so its results,
 * screenshots and evaluation baseline do not drift as the calendar moves on.
 * Uploaded datasets use the real current date (UTC), as before.
 *
 * Pure and client-safe: no store, no server-only imports.
 */
export const SAMPLE_REFERENCE_DATE = "2026-12-10";

export function referenceDate(dataset: Pick<Dataset, "source">, now: Date = new Date()): string {
  return dataset.source === "sample" ? SAMPLE_REFERENCE_DATE : now.toISOString().slice(0, 10);
}
