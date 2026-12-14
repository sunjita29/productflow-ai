/**
 * Tests for the fixed sample assessment date (lib/reference-date.ts; portfolio step 1).
 * The synthetic sample is always assessed as of 2026-12-10; uploads use the real date.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { referenceDate, SAMPLE_REFERENCE_DATE } from "../lib/reference-date";
import { baselineHolds, EVAL_DATE } from "../lib/eval/score";
import { daysBetween } from "../lib/agents/prechecks";
import { daysUntil } from "../lib/utils";
import { evaluate } from "../scripts/eval-rules";

const ROOT = process.cwd();

test("1. a sample dataset is assessed as of 2026-12-10 whatever the clock says", (t) => {
  assert.equal(referenceDate({ source: "sample" }), "2026-12-10");
  for (const fake of ["2027-03-01T12:00:00Z", "2026-01-01T00:00:00Z"]) {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(fake) });
    assert.equal(referenceDate({ source: "sample" }), "2026-12-10", `clock at ${fake}`);
    t.mock.timers.reset();
  }
});

test("2. an uploaded dataset uses the real current date (UTC), as before", (t) => {
  for (const [fake, expected] of [["2027-03-01T10:00:00Z", "2027-03-01"], ["2027-03-01T23:30:00Z", "2027-03-01"], ["2026-12-31T00:05:00Z", "2026-12-31"]]) {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(fake) });
    assert.equal(referenceDate({ source: "upload" }), expected, `clock at ${fake}`);
    t.mock.timers.reset();
  }
  assert.equal(referenceDate({ source: "upload" }, new Date("2028-05-06T08:00:00Z")), "2028-05-06");
});

test("3. the sample date is the generator's TODAY and the evaluation date (one value)", () => {
  const src = readFileSync(path.join(ROOT, "scripts", "generate-sample-data.ts"), "utf8");
  const m = src.match(/const TODAY = "(\d{4}-\d{2}-\d{2})"/);
  assert.ok(m, "TODAY not found in scripts/generate-sample-data.ts");
  assert.equal(SAMPLE_REFERENCE_DATE, m[1]);
  assert.equal(EVAL_DATE, SAMPLE_REFERENCE_DATE);
});

test("4. with the clock moved to 2027-03-01, the sample still gives the 10 December results", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-03-01T12:00:00Z") });
  const { pipeline, result } = evaluate(referenceDate({ source: "sample" }));
  t.mock.timers.reset();
  assert.equal(pipeline.signals.length, 60);
  assert.equal(result.evalDate, "2026-12-10");
  assert.equal(result.detected, 59);
  assert.equal(result.independent, 59);
  assert.deepEqual(result.missed, []);
  assert.equal(result.unexplained.length, 0);
  assert.equal(baselineHolds(result), true);
  // Control: assessing the sample at the real 1 March date would change the results.
  assert.equal(evaluate("2027-03-01").pipeline.signals.length, 71);
});

test("5. dashboard day counts from the reference date match the agents' day counts", () => {
  assert.equal(daysUntil("2027-01-08", new Date(SAMPLE_REFERENCE_DATE)), 29);
  for (const d of ["2027-01-08", "2027-02-01", "2027-06-22", "2026-11-30"]) {
    assert.equal(daysUntil(d, new Date(SAMPLE_REFERENCE_DATE)), daysBetween(SAMPLE_REFERENCE_DATE, d), d);
  }
});

test("6. the run context takes its date from referenceDate(), not from the real clock", () => {
  const src = readFileSync(path.join(ROOT, "lib", "agents", "context.ts"), "utf8");
  assert.match(src, /today: referenceDate\(dataset\)/);
  assert.doesNotMatch(src, /new Date\(/);
  assert.doesNotMatch(src, /Date\.now\(/);
});
