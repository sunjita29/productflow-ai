/**
 * Run history on narrow screens (portfolio finishing task 2): the stacked list and the desktop table
 * must show the same fields, from one shared helper.
 * Run: npm test
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { runHistoryRow } from "../lib/run-history";

const base = { id: "4971c442-aaaa-bbbb-cccc-000000000000", started_at: "2026-12-14T10:58:00.000Z", status: "completed" as const, duration_ms: 269 };

describe("run history display values", () => {
  test("1. every field the table showed is present", () => {
    const h = runHistoryRow({ ...base, mode: "rules", assessment: { headline: "5 of 34 products blocked, 22 at risk, 7 ready" } as never }, 61);
    assert.equal(h.shortId, "4971c442");
    assert.equal(h.mode, "Rules (deterministic)");
    assert.equal(h.status, "completed");
    assert.equal(h.findings, "61");
    assert.equal(h.overall, "5 of 34 products blocked, 22 at risk, 7 ready");
    assert.ok(h.started.length > 0 && h.started !== "—");
    assert.ok(h.duration.includes("269"));
  });

  test("2. Claude mode, missing counts and missing assessments", () => {
    const h = runHistoryRow({ ...base, mode: "claude", assessment: null }, undefined);
    assert.equal(h.mode, "Claude");
    assert.equal(h.findings, "—");
    assert.equal(h.overall, "—");
    assert.equal(runHistoryRow({ ...base, mode: "rules", assessment: null }, 0).findings, "0", "zero findings is shown as 0, not a dash");
  });

  test("3. the page renders a stacked list on narrow screens and the table from md up, both from the helper", () => {
    const src = readFileSync(path.join(process.cwd(), "app", "agents", "page.tsx"), "utf8");
    assert.match(src, /className="[^"]*\bmd:hidden\b[^"]*" aria-label="Run history"/);
    assert.match(src, /<div className="hidden md:block">\s*<Table>/);
    assert.equal((src.match(/runHistoryRow\(r, counts\.get\(r\.id\)\)/g) ?? []).length, 2, "both layouts use the shared helper");
    for (const field of ["h.started", "h.mode", "h.duration", "h.findings", "h.overall", "h.shortId", "h.status"]) {
      assert.equal(src.split(field).length - 1 >= 2, true, `${field} appears in both layouts`);
    }
  });
});
