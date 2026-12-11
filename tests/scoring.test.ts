/**
 * Unit tests for lib/scoring.ts (deterministic readiness scoring, ARCHITECTURE §6).
 * penalty: critical 35 · high 15 · medium 6 · low 2; ready threshold 80.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { averageReadiness, scoreProducts } from "../lib/scoring";
import type { Finding, ProductScore, Severity } from "../lib/types";

type F = Pick<Finding, "severity" | "affected_skus" | "status" | "launch_blocker">;
const f = (severity: Severity, opts: Partial<F> = {}): F => ({ severity, affected_skus: ["PF-A"], status: "open", launch_blocker: false, ...opts });
const many = (n: number, severity: Severity) => Array.from({ length: n }, () => f(severity));
const one = (findings: F[]) => scoreProducts(["PF-A"], findings)[0];

test("1. no findings: readiness 100, ready, zero counts and blockers", () => {
  assert.deepEqual(one([]), { sku: "PF-A", readiness: 100, status: "ready", counts: { critical: 0, high: 0, medium: 0, low: 0 }, blockers: 0 });
});

test("2. one high finding: 85 and at_risk (any high finding)", () => {
  const s = one([f("high")]);
  assert.equal(s.readiness, 85);
  assert.equal(s.status, "at_risk");
});

test("3. one medium finding: 94 and ready", () => {
  const s = one([f("medium")]);
  assert.equal(s.readiness, 94);
  assert.equal(s.status, "ready");
});

test("4. exactly at the threshold (3 medium + 1 low = 80): ready", () => {
  const s = one([...many(3, "medium"), f("low")]);
  assert.equal(s.readiness, 80);
  assert.equal(s.status, "ready");
});

test("5. just below the threshold (2 medium + 5 low = 78): at_risk", () => {
  const s = one([...many(2, "medium"), ...many(5, "low")]);
  assert.equal(s.readiness, 78);
  assert.equal(s.status, "at_risk");
});

test("6. 4 medium findings: 76 and at_risk", () => {
  const s = one(many(4, "medium"));
  assert.equal(s.readiness, 76);
  assert.equal(s.status, "at_risk");
});

test("7. critical finding that is not a launch blocker: 65 and at_risk", () => {
  const s = one([f("critical")]);
  assert.equal(s.readiness, 65);
  assert.equal(s.status, "at_risk");
  assert.equal(s.blockers, 0);
});

test("8. critical launch blocker: 65 and blocked, 1 blocker", () => {
  const s = one([f("critical", { launch_blocker: true })]);
  assert.equal(s.readiness, 65);
  assert.equal(s.status, "blocked");
  assert.equal(s.blockers, 1);
});

test("9. readiness never goes below 0 (3 critical = 105 penalty)", () => {
  const s = one(many(3, "critical"));
  assert.equal(s.readiness, 0);
  assert.equal(s.status, "at_risk");
});

test("10. resolved and dismissed findings are ignored; in_review counts", () => {
  const s = one([f("high", { status: "resolved" }), f("high", { status: "dismissed" }), f("medium", { status: "in_review" })]);
  assert.equal(s.readiness, 94);
  assert.equal(s.status, "ready");
  assert.deepEqual(s.counts, { critical: 0, high: 0, medium: 1, low: 0 });
});

test("11. a launch blocker on a resolved finding does not block", () => {
  const s = one([f("critical", { launch_blocker: true, status: "resolved" })]);
  assert.equal(s.readiness, 100);
  assert.equal(s.status, "ready");
  assert.equal(s.blockers, 0);
});

test("12. a finding counts for every SKU it lists and only those; counts per severity are exact", () => {
  const scores = scoreProducts(["PF-A", "PF-B", "PF-C"], [
    f("high", { affected_skus: ["PF-A", "PF-B"] }),
    f("low", { affected_skus: ["PF-C"] }),
    f("medium", { affected_skus: ["PF-A"] }),
  ]);
  const by = Object.fromEntries(scores.map((s) => [s.sku, s])) as Record<string, ProductScore>;
  assert.equal(by["PF-A"].readiness, 79);
  assert.deepEqual(by["PF-A"].counts, { critical: 0, high: 1, medium: 1, low: 0 });
  assert.equal(by["PF-B"].readiness, 85);
  assert.deepEqual(by["PF-B"].counts, { critical: 0, high: 1, medium: 0, low: 0 });
  assert.equal(by["PF-C"].readiness, 98);
  assert.equal(by["PF-C"].status, "ready");
});

test("13. averageReadiness rounds the mean and returns 0 for no products", () => {
  const s = (readiness: number): ProductScore => ({ sku: "x", readiness, status: "ready", counts: { critical: 0, high: 0, medium: 0, low: 0 }, blockers: 0 });
  assert.equal(averageReadiness([s(100), s(85), s(76)]), 87);
  assert.equal(averageReadiness([s(100), s(85)]), 93);
  assert.equal(averageReadiness([]), 0);
});
