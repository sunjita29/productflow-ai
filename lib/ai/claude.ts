import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import { z } from "zod";

// The API key is read here and only here. This module is server-only, so a client
// component importing it fails the build: the key cannot leak into frontend code.
const apiKey = process.env.ANTHROPIC_API_KEY;
export const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
export const claudeEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

let client: Anthropic | null = null;
function getClient() {
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  client ??= new Anthropic({ apiKey, maxRetries: 3, timeout: 180_000 });
  return client;
}

export interface StructuredCallResult<T> {
  data: T;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  model: string;
}

export class StructuredOutputError extends Error {
  constructor(message: string, public attempts: number, public inputTokens: number, public outputTokens: number) {
    super(message);
  }
}

/**
 * zod schema -> JSON Schema -> strict-tool-compatible JSON Schema.
 * The SDK's jsonSchemaOutputFormat transform adds `additionalProperties: false` to every
 * object and moves keywords strict mode does not support (minLength/maxLength,
 * minimum/maximum, maxItems, minItems > 1) into the field description. The API therefore
 * guarantees only the shape; the original limits are still enforced by the zod parse below.
 */
export function toolSchema(schema: z.ZodTypeAny): Anthropic.Tool.InputSchema {
  const json = z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>;
  delete json.$schema;
  const strict = jsonSchemaOutputFormat(json as Parameters<typeof jsonSchemaOutputFormat>[0]).schema;
  return strict as unknown as Anthropic.Tool.InputSchema;
}

/**
 * Ask Claude for a structured result through a single strict tool whose input schema is
 * the output contract. Current models (e.g. Claude Sonnet 5.5) reject forced tool choice,
 * so tool_choice is "auto" with parallel calls disabled, and the prompts instruct the
 * model to call the tool. At most two model calls are made:
 * - no tool call and the response ended normally (end_turn): one re-prompt to call the tool;
 * - tool input fails zod validation: errors are sent back as a tool_result with
 *   is_error=true for one repair;
 * - refusal or max_tokens truncation: no retry; the caller falls back to rules.
 */
export async function callStructured<S extends z.ZodTypeAny>(opts: {
  system: string;
  user: string;
  toolName: string;
  toolDescription: string;
  schema: S;
  maxTokens?: number;
}): Promise<StructuredCallResult<z.infer<S>>> {
  const anthropic = getClient();
  const tool: Anthropic.Tool = { name: opts.toolName, description: opts.toolDescription, input_schema: toolSchema(opts.schema), strict: true };
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.user }];
  let inputTokens = 0, outputTokens = 0, lastError = "", attempts = 0;

  for (let attempt = 1; attempt <= 2; attempt++) {
    attempts = attempt;
    const res = await anthropic.messages.create({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 16000,
      system: opts.system,
      tools: [tool],
      tool_choice: { type: "auto", disable_parallel_tool_use: true },
      messages,
    });
    inputTokens += res.usage.input_tokens;
    outputTokens += res.usage.output_tokens;

    // Not retried: a refusal, or output cut off at max_tokens (tool input would be incomplete).
    if (res.stop_reason === "refusal") { lastError = "Model declined the request (stop_reason=refusal)"; break; }
    if (res.stop_reason === "max_tokens") { lastError = "Output truncated at max_tokens"; break; }

    const block = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === opts.toolName);
    if (!block) {
      lastError = `No tool call returned (stop_reason=${res.stop_reason})`;
      if (res.stop_reason !== "end_turn") break;
      // tool_choice is "auto", so the model may answer in text. Re-prompt once.
      messages.push({ role: "assistant", content: res.content });
      messages.push({ role: "user", content: `You did not call the ${opts.toolName} tool. Call ${opts.toolName} now with the complete output. Do not reply in text.` });
      continue;
    }
    const parsed = opts.schema.safeParse(block.input);
    if (parsed.success) return { data: parsed.data, attempts: attempt, inputTokens, outputTokens, model: res.model };

    lastError = parsed.error.issues.slice(0, 15).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    messages.push({ role: "assistant", content: res.content });
    messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: block.id, is_error: true, content: `Your output failed schema validation. Fix these issues and call ${opts.toolName} again with the complete corrected output:\n${lastError}` }] });
  }
  throw new StructuredOutputError(`Structured output not obtained: ${lastError}`, attempts, inputTokens, outputTokens);
}
