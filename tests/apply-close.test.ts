/**
 * "Apply to PIM" with and without closing the action (portfolio finishing task 1).
 * Real route handlers against the local JSON store in a temp folder; the project's .data/ is never touched.
 * Run: npm test
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Action, AuditEntry, Finding, Product, Recommendation } from "../lib/types";

const ENV_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ANTHROPIC_API_KEY"] as const;
const REVIEWER = "Test Reviewer";
type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;
const call = (handler: Handler, id: string, body: unknown) =>
  handler(new Request("http://localhost/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });

describe("apply a data correction, optionally closing the action (temporary local store)", () => {
  const projectRoot = process.cwd();
  const projectDb = path.join(projectRoot, ".data", "db.json");
  const snapshot = () => (existsSync(projectDb) ? readFileSync(projectDb, "utf8") : null);
  let projectDbBefore: string | null;
  let tmp: string;
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};
  type Db = { products: Product[]; findings: Finding[]; recommendations: Recommendation[]; actions: Action[]; audit_log: AuditEntry[] };
  const db = (): Db => JSON.parse(readFileSync(path.join(tmp, ".data", "db.json"), "utf8"));
  let apply: Handler, setAction: Handler;
  let actions: Action[] = [];
  const recOf = (a: Action) => db().recommendations.find((r) => r.id === a.recommendation_id)!;
  const productOf = (a: Action) => { const pc = recOf(a).proposed_change!; return db().products.find((p) => p.sku === pc.sku && p.dataset_id === a.dataset_id)!; };
  const fieldOf = (a: Action) => (productOf(a) as unknown as Record<string, unknown>)[recOf(a).proposed_change!.field];
  const findingOf = (a: Action) => db().findings.find((f) => f.id === a.finding_id)!;
  const actionNow = (a: Action) => db().actions.find((x) => x.id === a.id)!;

  before(async () => {
    projectDbBefore = snapshot();
    for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    tmp = mkdtempSync(path.join(tmpdir(), "productflow-apply-"));
    process.chdir(tmp);

    const sample = JSON.parse(readFileSync(path.join(projectRoot, "data", "sample-dataset.json"), "utf8"));
    const { createDataset } = await import("../lib/import");
    const { createRun, executeRun } = await import("../lib/agents/orchestrator");
    const { POST: review } = await import("../app/api/recommendations/[id]/route");
    apply = (await import("../app/api/actions/[id]/apply/route")).POST;
    setAction = (await import("../app/api/actions/[id]/route")).PATCH;
    const { dataset } = await createDataset(sample.name, sample.description, "sample", { products: sample.products, erp_records: sample.erp_records, suppliers: sample.suppliers, evidence: sample.evidence });
    const run = await createRun(dataset!.id, "rules");
    await executeRun(run.id);
    // Three corrections on three different products, so applying one cannot affect another
    const seen = new Set<string>();
    const corrections = db().recommendations.filter((r) => r.proposed_change && !seen.has(r.proposed_change.sku) && seen.add(r.proposed_change.sku)).slice(0, 3);
    assert.equal(corrections.length, 3);
    for (const r of corrections) assert.equal((await call(review, r.id, { decision: "approve", reviewer: REVIEWER, owner: "Data steward" })).status, 200);
    actions = corrections.map((r) => db().actions.find((a) => a.recommendation_id === r.id)!);
    assert.ok(actions.every((a) => a && a.status === "todo" && !a.change_applied));
  });

  after(() => {
    process.chdir(projectRoot);
    (globalThis as { __pfStore?: unknown }).__pfStore = undefined;
    rmSync(tmp, { recursive: true, force: true });
    for (const k of ENV_KEYS) { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; }
  });

  test("1. 'Apply and close' without a resolution note is refused and changes nothing", async () => {
    const a = actions[0];
    const before0 = JSON.stringify(db());
    for (const note of [undefined, "", "  ", "ok"]) {
      const res = await call(apply, a.id, { actor: REVIEWER, close: true, resolution_note: note });
      assert.equal(res.status, 400, `note ${JSON.stringify(note)}`);
      assert.match((await res.json()).error, /resolution note is required/);
    }
    assert.equal(JSON.stringify(db()), before0, "no product, action, finding or audit change");
  });

  test("2. 'Apply only' updates the record, keeps the action open and logs before/after", async () => {
    const a = actions[0];
    const pc = recOf(a).proposed_change!;
    const auditBefore = db().audit_log.length;
    const findingStatusBefore = findingOf(a).status;
    assert.equal(findingStatusBefore, "in_review", "approval put the finding in review");
    const res = await call(apply, a.id, { actor: REVIEWER });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).closed, false);
    assert.equal(String(fieldOf(a)), pc.proposed_value);
    const now = actionNow(a);
    assert.equal(now.change_applied, true);
    assert.equal(now.status, "in_progress", "applying alone does not close the action");
    assert.equal(now.resolution_note, null);
    assert.equal(findingOf(a).status, findingStatusBefore, "the finding is not resolved until the action is closed");
    const added = db().audit_log.slice(auditBefore);
    assert.equal(added.length, 1);
    assert.equal(added[0].event, "field_updated");
    assert.deepEqual([added[0].detail.before, added[0].detail.after, added[0].detail.field, added[0].detail.sku], [pc.current_value, pc.proposed_value, pc.field, pc.sku]);
  });

  test("3. closing afterwards from the status menu records the trimmed note in the action and the audit log", async () => {
    const a = actions[0];
    for (const note of ["", "   ", " ok "]) {
      assert.equal((await call(setAction, a.id, { actor: REVIEWER, status: "done", resolution_note: note })).status, 400, `note ${JSON.stringify(note)}`);
    }
    assert.equal(actionNow(a).status, "in_progress", "a refused close changes nothing");
    const res = await call(setAction, a.id, { actor: REVIEWER, status: "done", resolution_note: "  Checked against ERP after applying \n" });
    assert.equal(res.status, 200);
    assert.equal(actionNow(a).status, "done");
    assert.equal(actionNow(a).resolution_note, "Checked against ERP after applying", "stored trimmed, like Apply and close");
    assert.equal(((last) => (last.detail.after as { resolution_note: string }).resolution_note)(db().audit_log.at(-1)!), "Checked against ERP after applying");
    assert.equal(findingOf(a).status, "resolved");
    const last = db().audit_log.at(-1)!;
    assert.equal(last.entity, "action");
    assert.equal(last.detail.note, "Checked against ERP after applying");
    assert.equal((last.detail.before as { status: string }).status, "in_progress");
    assert.equal((last.detail.after as { status: string }).status, "done");
  });

  test("4. 'Apply and close' applies the change, closes the action, resolves the finding and logs both", async () => {
    const a = actions[1];
    const pc = recOf(a).proposed_change!;
    const auditBefore = db().audit_log.length;
    const res = await call(apply, a.id, { actor: REVIEWER, close: true, resolution_note: "  Copied from ERP; verified  " });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).closed, true);
    assert.equal(String(fieldOf(a)), pc.proposed_value);
    const now = actionNow(a);
    assert.deepEqual([now.status, now.change_applied, now.resolution_note], ["done", true, "Copied from ERP; verified"]);
    assert.equal(findingOf(a).status, "resolved");
    const added = db().audit_log.slice(auditBefore);
    assert.deepEqual(added.map((e) => `${e.entity}:${e.event}`), ["product:field_updated", "action:updated"]);
    assert.deepEqual([added[0].detail.before, added[0].detail.after, added[0].detail.approved_by], [pc.current_value, pc.proposed_value, REVIEWER]);
    assert.equal(added[1].entity_id, a.id);
    assert.ok(added[1].at > added[0].at, "the closure is logged after the field change");
    assert.equal(added[1].detail.note, "Copied from ERP; verified");
    assert.equal((added[1].detail.before as { status: string }).status, "todo");
    assert.deepEqual(added[1].detail.after, { status: "done", resolution_note: "Copied from ERP; verified", change_applied: true });
    assert.ok(added.every((e) => e.actor === REVIEWER));
  });

  test("5. a change cannot be applied twice, with or without closing", async () => {
    for (const a of actions.slice(0, 2)) {
      assert.equal((await call(apply, a.id, { actor: REVIEWER })).status, 409);
      assert.equal((await call(apply, a.id, { actor: REVIEWER, close: true, resolution_note: "again" })).status, 409);
    }
  });

  test("6. the other approved action is untouched", () => {
    const a = actions[2];
    assert.deepEqual([actionNow(a).status, actionNow(a).change_applied], ["todo", false]);
    assert.equal(String(fieldOf(a) ?? null), String(recOf(a).proposed_change!.current_value ?? null));
  });

  test("7. the project's own .data/ folder was not touched", () => {
    assert.equal(snapshot(), projectDbBefore);
  });
});
