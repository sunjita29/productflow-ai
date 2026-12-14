/**
 * Tests for honest rules-mode wording (lib/mode-wording.ts; portfolio step 2).
 * Rules-mode output must never be presented as AI-generated; Claude-mode wording stays unchanged.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { isRulesOutput, RULES_MODE_EXPLAINER, RULES_OUTPUT_LABEL, RULES_RUN_NOTE } from "../lib/mode-wording";

const read = (...p: string[]) => readFileSync(path.join(process.cwd(), ...p), "utf8");

test("1. isRulesOutput uses the agent's own mode when known, else the run's mode", () => {
  assert.equal(isRulesOutput("rules", "rules"), true);
  assert.equal(isRulesOutput("rules", "claude"), true, "a Claude run where this agent fell back to rules");
  assert.equal(isRulesOutput("claude", "claude"), false);
  assert.equal(isRulesOutput(null, "rules"), true);
  assert.equal(isRulesOutput(undefined, "claude"), false);
});

test("2. rules-mode wording says deterministic rules and does not claim AI or Claude", () => {
  for (const s of [RULES_OUTPUT_LABEL, RULES_RUN_NOTE, RULES_MODE_EXPLAINER]) {
    assert.match(s, /deterministic rules/);
    assert.doesNotMatch(s, /\bClaude\b|\bLLM\b/);
  }
  assert.match(RULES_OUTPUT_LABEL, /not AI-generated/);
  assert.match(RULES_RUN_NOTE, /No AI model was called/);
  assert.match(RULES_MODE_EXPLAINER, /no AI model is called/);
});

test("3. the dashboard and run monitor use the rules-mode wording where rules produced the output", () => {
  const page = read("app", "page.tsx");
  assert.match(page, /rulesBy\("product_manager"\) \? `Product Manager Agent · \$\{RULES_OUTPUT_LABEL\}`/);
  assert.match(page, /rulesBy\("risk"\) \? `Ranked by the Risk & Prioritisation Agent · \$\{RULES_OUTPUT_LABEL\}`/);
  const monitor = read("components", "run-monitor.tsx");
  assert.match(monitor, /run\.mode === "rules" && <p[^>]*>\{RULES_RUN_NOTE\}/);
  assert.match(monitor, /task\.mode_used === "rules" \? "rules \(deterministic\)"/);
  // Run history labels come from one helper shared by the desktop table and the narrow-screen list
  assert.match(read("lib", "run-history.ts"), /run\.mode === "claude" \? "Claude" : "Rules \(deterministic\)"/);
  assert.match(read("app", "agents", "page.tsx"), /runHistoryRow\(r, counts\.get\(r\.id\)\)/);
});

test("4. Claude-mode wording is unchanged, and 'AI agents' appears only on the Claude branch", () => {
  const page = read("app", "page.tsx");
  assert.ok(page.includes(': "Product Manager Agent synthesis"'));
  assert.ok(page.includes(': "Ranked by the Risk & Prioritisation Agent"'));
  const ai = [...page.matchAll(/specialised AI agents/g)];
  assert.equal(ai.length, 1);
  assert.ok(page.includes('claudeEnabled() ? "Assess product data quality, cross-system consistency and compliance evidence readiness with specialised AI agents."'));
  const monitor = read("components", "run-monitor.tsx");
  assert.ok(monitor.includes('`Claude · ${run.model}'));
  assert.ok(monitor.includes("agents fell back to rules"));
});
