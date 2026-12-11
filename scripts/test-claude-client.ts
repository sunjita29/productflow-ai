/**
 * Offline tests for callStructured() in lib/ai/claude.ts, using a fake fetch.
 *
 * No API key, no network, no cost:
 * - ANTHROPIC_API_KEY is a fake value and ANTHROPIC_BASE_URL points at a local port
 *   where nothing listens (http://127.0.0.1:9), set BEFORE lib/ai/claude.ts is loaded.
 * - globalThis.fetch is replaced before the SDK client is created (it is created lazily
 *   on the first call). The real SDK builds every request and parses every reply.
 * - The fake fetch fails closed: any request that is not POST http://127.0.0.1:9/v1/messages,
 *   or any request with no prepared reply left, is recorded as a violation and answered
 *   with a non-retryable 400, and every scenario asserts that there were no violations.
 *
 * Run: npm run test:claude-client
 */
import assert from "node:assert/strict";
import { z } from "zod";
import { SpecialistOutput } from "../lib/agents/schemas";

// ---- 1. Fake credentials and an unreachable base URL (before claude.ts is loaded)
const FAKE_BASE_URL = "http://127.0.0.1:9";
process.env.ANTHROPIC_API_KEY = "test-key-not-real";
process.env.ANTHROPIC_BASE_URL = FAKE_BASE_URL;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ANTHROPIC_PROFILE;
delete process.env.ANTHROPIC_MODEL;

// ---- 2. Fake fetch
type Block = Record<string, unknown>;
interface FakeReply { content: Block[]; stop_reason: string; input_tokens: number; output_tokens: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

const queue: FakeReply[] = [];
const sent: Body[] = [];
const violations: string[] = [];

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  const reject = (why: string) => {
    violations.push(why);
    return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: `fake fetch rejected: ${why}` } }), {
      status: 400, headers: { "content-type": "application/json", "x-should-retry": "false" },
    });
  };
  if (!url.startsWith(`${FAKE_BASE_URL}/`)) return reject(`request to an unexpected host: ${url}`);
  if (method !== "POST" || new URL(url).pathname !== "/v1/messages") return reject(`unexpected request: ${method} ${url}`);
  const body: Body = JSON.parse(String(init?.body));
  sent.push(structuredClone(body));
  const reply = queue.shift();
  if (!reply) return reject("no prepared reply left (unexpected extra API call)");
  return new Response(JSON.stringify({
    id: `msg_fake_${sent.length}`, type: "message", role: "assistant", model: body.model,
    content: reply.content, stop_reason: reply.stop_reason, stop_sequence: reply.stop_reason === "stop_sequence" ? "###" : null,
    usage: { input_tokens: reply.input_tokens, output_tokens: reply.output_tokens },
  }), { status: 200, headers: { "content-type": "application/json", "request-id": `req_fake_${sent.length}` } });
}) as typeof fetch;

// ---- 3. Helpers
const TOOL = "submit_answer";
const Answer = z.object({ answer: z.string().max(10) });
const USER = "Assess this.";
const SYSTEM = "Test system prompt.";
const MAX_TOKENS = 500;

const reply = (content: Block[], stop_reason: string, input_tokens: number, output_tokens: number): FakeReply => ({ content, stop_reason, input_tokens, output_tokens });
const toolUse = (input: unknown, id = "toolu_1", name = TOOL): Block => ({ type: "tool_use", id, name, input });
const text = (t: string): Block => ({ type: "text", text: t });

let passed = 0;

async function main() {
  const { callStructured, StructuredOutputError, MODEL } = await import("../lib/ai/claude");
  type SOE = InstanceType<typeof StructuredOutputError>;

  const call = <S extends z.ZodTypeAny>(schema: S = Answer as unknown as S) =>
    callStructured({ system: SYSTEM, user: USER, toolName: TOOL, toolDescription: "Submit the answer.", schema, maxTokens: MAX_TOKENS });

  const expectError = async (p: Promise<unknown>): Promise<SOE> => {
    try { await p; } catch (e) {
      assert.ok(e instanceof StructuredOutputError, `expected StructuredOutputError, got: ${e instanceof Error ? e.message : String(e)}`);
      return e;
    }
    return assert.fail("expected callStructured to throw");
  };

  // Every request must have the approved shape (auto + no parallel calls + strict tool).
  const checkRequestShape = (body: Body) => {
    assert.equal(body.model, MODEL);
    assert.equal(body.max_tokens, MAX_TOKENS);
    assert.equal(body.system, SYSTEM);
    assert.deepEqual(body.tool_choice, { type: "auto", disable_parallel_tool_use: true });
    assert.equal(body.tools.length, 1);
    assert.equal(body.tools[0].name, TOOL);
    assert.equal(body.tools[0].strict, true);
    assert.equal(body.tools[0].input_schema.type, "object");
    assert.equal(body.tools[0].input_schema.additionalProperties, false);
  };

  async function scenario(name: string, replies: FakeReply[], expectedRequests: number, fn: () => Promise<void>) {
    queue.length = 0; sent.length = 0; violations.length = 0;
    queue.push(...replies);
    await fn();
    assert.deepEqual(violations, [], `fake fetch rejected a request: ${violations.join("; ")}`);
    assert.equal(sent.length, expectedRequests, `expected ${expectedRequests} API request(s), got ${sent.length}`);
    assert.equal(queue.length, 0, "not every prepared reply was used");
    sent.forEach(checkRequestShape);
    passed++;
    console.log(`  ✓ ${name}`);
  }

  console.log("callStructured() offline tests (fake fetch, no network)\n");

  // Fail-closed self-check: a request to the real API host is rejected and recorded.
  {
    violations.length = 0;
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", body: "{}" });
    assert.equal(r.status, 400);
    assert.equal(violations.length, 1);
    violations.length = 0;
    console.log("  ✓ fake fetch fails closed on a request to any other host");
  }

  // 1. Successful tool response
  await scenario("1. successful tool response: 1 request, attempts 1, tokens from that reply", [
    reply([toolUse({ answer: "yes" })], "tool_use", 100, 20),
  ], 1, async () => {
    const r = await call();
    assert.deepEqual(r.data, { answer: "yes" });
    assert.equal(r.attempts, 1);
    assert.equal(r.inputTokens, 100);
    assert.equal(r.outputTokens, 20);
    assert.equal(r.model, MODEL);
    assert.deepEqual(sent[0].messages, [{ role: "user", content: USER }]);
  });

  // 2a. Text-only (end_turn) then successful re-prompt
  const textReply: Block[] = [{ type: "thinking", thinking: "", signature: "sig-test-1" }, text("Here is my answer in plain text.")];
  await scenario("2. text-only reply (end_turn) then successful re-prompt: attempts 2, tokens summed, reply echoed unchanged", [
    reply(textReply, "end_turn", 100, 20),
    reply([toolUse({ answer: "ok" }, "toolu_2")], "tool_use", 150, 30),
  ], 2, async () => {
    const r = await call();
    assert.deepEqual(r.data, { answer: "ok" });
    assert.equal(r.attempts, 2);
    assert.equal(r.inputTokens, 250);
    assert.equal(r.outputTokens, 50);
    const m = sent[1].messages;
    assert.equal(m.length, 3);
    assert.deepEqual(m[0], { role: "user", content: USER });
    assert.deepEqual(m[1], { role: "assistant", content: textReply }, "first reply (incl. thinking block) must be sent back unchanged");
    assert.equal(m[2].role, "user");
    assert.equal(typeof m[2].content, "string");
    assert.ok(m[2].content.includes(TOOL) && m[2].content.includes("Do not reply in text"), "re-prompt must name the tool");
  });

  // 2b. Text-only twice: fails after the second call, no third call
  await scenario("2b. text-only twice: fails after 2 requests, attempts 2, tokens summed", [
    reply([text("First text answer.")], "end_turn", 100, 20),
    reply([text("Second text answer.")], "end_turn", 110, 25),
  ], 2, async () => {
    const e = await expectError(call());
    assert.ok(e.message.includes("No tool call returned (stop_reason=end_turn)"), e.message);
    assert.equal(e.attempts, 2);
    assert.equal(e.inputTokens, 210);
    assert.equal(e.outputTokens, 45);
  });

  // 3. Refusal: no retry
  await scenario("3. refusal: fails with no retry, 1 request, attempts 1", [
    reply([], "refusal", 80, 5),
  ], 1, async () => {
    const e = await expectError(call());
    assert.ok(e.message.includes("refusal"), e.message);
    assert.equal(e.attempts, 1);
    assert.equal(e.inputTokens, 80);
    assert.equal(e.outputTokens, 5);
  });

  // 4. max_tokens truncation: no retry, and the (even parseable) partial input is not accepted
  await scenario("4. max_tokens truncation: fails with no retry, 1 request, attempts 1, partial input not accepted", [
    reply([toolUse({ answer: "ok" })], "max_tokens", 120, 500),
  ], 1, async () => {
    const e = await expectError(call());
    assert.ok(e.message.includes("truncated at max_tokens"), e.message);
    assert.equal(e.attempts, 1);
    assert.equal(e.inputTokens, 120);
    assert.equal(e.outputTokens, 500);
  });

  // 5a. Invalid tool input then successful repair
  const badToolReply: Block[] = [toolUse({ answer: "far too long answer" }, "toolu_bad")];
  await scenario("5. invalid tool input then successful repair: tool_result is_error on the same id, attempts 2", [
    reply(badToolReply, "tool_use", 100, 40),
    reply([toolUse({ answer: "short" }, "toolu_good")], "tool_use", 160, 25),
  ], 2, async () => {
    const r = await call();
    assert.deepEqual(r.data, { answer: "short" });
    assert.equal(r.attempts, 2);
    assert.equal(r.inputTokens, 260);
    assert.equal(r.outputTokens, 65);
    const m = sent[1].messages;
    assert.equal(m.length, 3);
    assert.deepEqual(m[1], { role: "assistant", content: badToolReply });
    assert.equal(m[2].role, "user");
    assert.equal(m[2].content.length, 1);
    const tr = m[2].content[0];
    assert.equal(tr.type, "tool_result");
    assert.equal(tr.tool_use_id, "toolu_bad");
    assert.equal(tr.is_error, true);
    assert.ok(tr.content.includes("failed schema validation") && tr.content.includes("answer"), "repair message must name the failing field");
  });

  // 5b. Invalid twice: fails after the repair attempt
  await scenario("5b. invalid tool input twice: fails after 2 requests, attempts 2, tokens summed", [
    reply([toolUse({ answer: "far too long answer" }, "toolu_a")], "tool_use", 100, 40),
    reply([toolUse({ answer: "still far too long" }, "toolu_b")], "tool_use", 170, 45),
  ], 2, async () => {
    const e = await expectError(call());
    assert.ok(e.message.includes("answer"), e.message);
    assert.equal(e.attempts, 2);
    assert.equal(e.inputTokens, 270);
    assert.equal(e.outputTokens, 85);
  });

  // 6. Attempt budget is shared between re-prompt and repair; counts stay exact
  await scenario("6. re-prompt and repair share the 2-call budget: no third request, attempts 2, tokens summed", [
    reply([text("Text instead of a tool call.")], "end_turn", 90, 10),
    reply([toolUse({ answer: "far too long answer" })], "tool_use", 140, 35),
  ], 2, async () => {
    const e = await expectError(call());
    assert.equal(e.attempts, 2);
    assert.equal(e.inputTokens, 230);
    assert.equal(e.outputTokens, 45);
  });

  // Optional 7. Text-only that stopped for another reason: no re-prompt
  await scenario("7. text-only reply with stop_sequence: no re-prompt, 1 request, attempts 1", [
    reply([text("Stopped at a stop sequence.")], "stop_sequence", 90, 10),
  ], 1, async () => {
    const e = await expectError(call());
    assert.ok(e.message.includes("No tool call returned (stop_reason=stop_sequence)"), e.message);
    assert.equal(e.attempts, 1);
    assert.equal(e.inputTokens, 90);
    assert.equal(e.outputTokens, 10);
  });

  // Optional 8. Tool call with the wrong tool name: not accepted
  await scenario("8. tool call with the wrong tool name: not accepted, no retry, 1 request, attempts 1", [
    reply([toolUse({ answer: "yes" }, "toolu_x", "some_other_tool")], "tool_use", 100, 20),
  ], 1, async () => {
    const e = await expectError(call());
    assert.ok(e.message.includes("No tool call returned (stop_reason=tool_use)"), e.message);
    assert.equal(e.attempts, 1);
    assert.equal(e.inputTokens, 100);
    assert.equal(e.outputTokens, 20);
  });

  // Request shape with a real agent schema (nested objects are strict too)
  await scenario("request shape with the real SpecialistOutput schema: strict, additionalProperties false at every level checked", [
    reply([toolUse({ findings: [] })], "tool_use", 300, 15),
  ], 1, async () => {
    const r = await call(SpecialistOutput);
    assert.deepEqual(r.data, { findings: [] });
    const s = sent[0].tools[0].input_schema;
    const finding = s.properties.findings.items;
    assert.equal(finding.additionalProperties, false);
    assert.equal(finding.properties.evidence.items.additionalProperties, false);
    assert.equal(finding.properties.recommendation.additionalProperties, false);
    assert.equal(finding.properties.title.maxLength, undefined, "maxLength must not be sent with strict: true");
  });

  console.log(`\n${passed} callStructured() scenarios passed (no network, no API key)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
