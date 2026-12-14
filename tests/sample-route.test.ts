/**
 * Loading the synthetic sample twice must not create a duplicate dataset (found in the step 4 walkthrough).
 * Uses the real route handler against the local JSON store in a temp folder; the project's .data/ is never touched.
 * Run: npm test
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"] as const;

describe("POST /api/datasets/sample (temporary local store)", () => {
  const projectRoot = process.cwd();
  const projectDb = path.join(projectRoot, ".data", "db.json");
  const snapshot = () => (existsSync(projectDb) ? readFileSync(projectDb, "utf8") : null);
  let before0: string | null;
  let tmp: string;
  const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  before(() => {
    before0 = snapshot();
    for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    tmp = mkdtempSync(path.join(tmpdir(), "productflow-sample-"));
    process.chdir(tmp);
  });
  after(() => {
    process.chdir(projectRoot);
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    rmSync(tmp, { recursive: true, force: true });
    for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  });

  test("1. the second load switches to the existing sample instead of creating a duplicate", async () => {
    const { POST } = await import("../app/api/datasets/sample/route");
    const first = await POST();
    const a = await first.json();
    assert.equal(first.status, 200);
    assert.equal(a.reused, false);
    const second = await POST();
    const b = await second.json();
    assert.equal(second.status, 200);
    assert.equal(b.reused, true);
    assert.equal(b.dataset.id, a.dataset.id);
    assert.match(second.headers.get("set-cookie") ?? "", new RegExp(`=${b.dataset.id}`), "the existing sample becomes the active dataset");
    const db = JSON.parse(readFileSync(path.join(tmp, ".data", "db.json"), "utf8"));
    assert.equal(db.datasets.length, 1);
    assert.equal(db.products.length, 34, "products are not imported twice");
  });

  test("2. the project's own .data/ folder was not touched", () => {
    assert.equal(snapshot(), before0);
  });
});
