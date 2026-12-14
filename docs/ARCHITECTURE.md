# ProductFlow AI — Technical Architecture

| | |
|---|---|
| **Status** | Describes the MVP reference implementation plus the planned evolution |
| **Last updated** | 2026-12-14 |
| **Companion docs** | [PRD.md](PRD.md) · [AGENTS.md](AGENTS.md) · [ROADMAP.md](ROADMAP.md) |

Tags: **[CONFIRMED]** stated by the product owner · **[IMPLEMENTED]** Claude-proposed and built in the MVP · **[ASSUMPTION]** chosen without owner input · **[PROPOSED]** not built. See PRD §0.

---

## 1. Technology stack

| Layer | Choice | Version (MVP) | Tag |
|---|---|---|---|
| Framework | Next.js App Router (RSC + client islands, Route Handlers) | 16.5 | [CONFIRMED] Next.js |
| Language | TypeScript, `strict: true` | 5.9 (**pin to 5.x**: TypeScript 7 is the native port and Next's type-check integration was not verified with it) | [CONFIRMED] |
| UI | React 19, Tailwind CSS 4 (`@tailwindcss/postcss`), shadcn/ui ("new-york" style, components written into `components/ui`, built on the unified `radix-ui` package), lucide-react icons, sonner toasts, Geist font (`geist` npm package, no network font fetch) | — | [CONFIRMED] Tailwind, shadcn/ui + [IMPLEMENTED] rest |
| Charts | Recharts | 3.11 | [CONFIRMED] |
| AI | Anthropic TypeScript SDK (`@anthropic-ai/sdk`), Messages API with tool use | 1.19 | [CONFIRMED] Claude API |
| Validation | zod v4 (also used to generate JSON Schema for tools via `z.toJSONSchema`) | 4.6 | [IMPLEMENTED] |
| Persistence | Supabase Postgres via `@supabase/supabase-js` **or** local JSON file | 2.120 | [CONFIRMED] Supabase + [IMPLEMENTED] local fallback |
| CSV | papaparse | 5.7 | [IMPLEMENTED] |
| Scripts | tsx (run with `--conditions=react-server` so `server-only` imports resolve) | 4.23 | [IMPLEMENTED] |
| Runtime | Node.js 20.9 or later (tested on Node 22.24.0) | — | [ASSUMPTION] |

**SDK note [IMPLEMENTED]:** the installed SDK's `messages.create` type **does not accept `temperature`** for current models. Do not add it back. Determinism comes from deterministic scoring and validation instead (§6–7).

---

## 2. System overview

```
┌──────────────────────────────── Browser ─────────────────────────────────┐
│  Server-rendered pages (RSC) + client components for interaction          │
│  Portfolio · Data · Product detail · Agents · Issues · Approvals ·        │
│  Actions · Rules                                                          │
└───────────────▲───────────────────────────────────────┬──────────────────┘
                │ JSON fetch (mutations)                │ polling GET /api/runs/:id
┌───────────────┴───────────────────────────────────────▼──────────────────┐
│ Route Handlers /api/*  (server only; zod-validated bodies)               │
│                                                                           │
│  Import ──► lib/import.ts (papaparse + zod rows) ──┐                      │
│                                                     │                      │
│  POST /api/runs ─► createRun() ─► after(executeRun) │                      │
│                       │                             │                      │
│        ┌──────────────▼───────────────────────────┐ │                      │
│        │ Orchestrator (lib/agents/orchestrator.ts)│ │                      │
│        │ 1 buildContext   (records + ref index)   │ │                      │
│        │ 2 runPrechecks   (deterministic signals) │ │                      │
│        │ 3 Phase A ∥ DQ · Compliance · Integration│ │                      │
│        │ 4 Phase B   Risk & Prioritisation        │ │                      │
│        │ 5 scoreProducts (deterministic)          │ │                      │
│        │ 6 Phase C   Product Manager synthesis    │ │                      │
│        │ 7 persist findings + recommendations     │ │                      │
│        └──────────────┬───────────────────────────┘ │                      │
│                       │ step(): timing, tokens, fallback, task log         │
│        ┌──────────────▼──────────┐      ┌──────────────────────┐          │
│        │ lib/ai/claude.ts        │─────►│ Claude Messages API   │          │
│        │ strict tool + zod +     │      │ (tool use)            │          │
│        │ 1 repair retry          │      └──────────────────────┘          │
│        └─────────────────────────┘                                        │
│        ┌────────────────────────────────────────────────────────────────┐ │
│        │ lib/agents/guardrails.ts  (validate every agent output)        │ │
│        └────────────────────────────────────────────────────────────────┘ │
│  ┌──────────────────────────────────────────────────────────────────────┐ │
│  │ Store interface (lib/db/store.ts) → SupabaseStore | LocalStore        │ │
│  └──────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Architectural decisions (ADR summary)

| ID | Decision | Rationale | Tag |
|---|---|---|---|
| ADR-01 | All Claude calls run server-side in Route Handlers; the key is read only in `lib/ai/claude.ts`, which imports `"server-only"` | A client import fails the build, so the key cannot reach the browser. Prompts and guardrails can't be tampered with client-side. | [CONFIRMED] requirement, [IMPLEMENTED] mechanism |
| ADR-02 | **Deterministic pre-checks before any LLM call** | Facts that can be computed must not be guessed. The LLM interprets, groups, prioritises and explains. This is the main anti-hallucination lever and gives a ground-truth baseline. | [IMPLEMENTED] |
| ADR-03 | **Fixed DAG orchestration in code**, not LLM-driven control flow or a free-form swarm | Specialists are independent (parallel). Risk needs their findings; PM needs everything. Predictable, testable, auditable, cheaper. | [IMPLEMENTED] |
| ADR-04 | PM agent = "orchestrator" in product terms (owns the synthesis and narrative); control flow is deterministic code | Satisfies the brief's "Product Manager Agent (orchestrator and synthesis)" without giving an LLM control of execution | [CONFIRMED] agent role, [IMPLEMENTED] interpretation |
| ADR-05 | **Structured output via one strict tool with `tool_choice: auto`** (`{type:"auto", disable_parallel_tool_use: true}`, tool `strict: true`); zod schema → JSON Schema → SDK `jsonSchemaOutputFormat` transform (adds `additionalProperties: false`, moves unsupported limits into descriptions) → `input_schema`; the prompts instruct the model to call the tool; the same zod schema validates the response and still enforces the moved limits. *Revised 2026-12-10 (owner-approved, M0.2 preparation):* previously forced tool use (`tool_choice: {type:"tool", name}`), which the Claude API reference states Claude Sonnet 5.5 / Opus 5.5 reject with a 400. | One source of truth for the contract; strict mode guarantees the output shape when the tool is called; works on current models. Not yet validated against the live API (M0.2). | [IMPLEMENTED] |
| ADR-06 | On validation failure: send the errors back as a `tool_result` with `is_error: true` and allow one repair attempt. If the model replies without calling the tool and the response ended normally (`end_turn`), re-prompt once. Refusals and `max_tokens` truncation are not retried. At most two model calls; then the per-agent rules fallback | Recovers most schema slips and missed tool calls cheaply; does not pay twice for outputs that cannot be repaired; never fails a run | [IMPLEMENTED] |
| ADR-07 | **Rules mode** for every agent | Zero-setup demo, graceful degradation, comparison baseline | [IMPLEMENTED] |
| ADR-08 | **Deterministic readiness scoring** | Same findings → same score; explainable numbers. The LLM explains scores but cannot set them. | [IMPLEMENTED] |
| ADR-09 | Long runs: `POST /api/runs` returns 202 with the run; execution continues in Next.js `after()`; the UI polls every 1.5 s | Avoids long-held requests and serverless timeouts; gives live progress for free. `maxDuration = 300` on the route. | [IMPLEMENTED] |
| ADR-10 | **Repository interface with two stores** (Supabase, local JSON) | Supabase for deployment; `npm run dev` works with no setup | [IMPLEMENTED] |
| ADR-11 | Equality-only filters in the repository; richer filtering in application code | Keeps both stores trivially equivalent | [IMPLEMENTED] |
| ADR-12 | **Validator as a separate layer** (`guardrails.ts`) applied to all agent output, with interventions recorded on findings and tasks | Guardrails are code, testable, and visible to users | [IMPLEMENTED] |
| ADR-13 | **Coverage guard**: signals not cited by any Claude finding become labelled rules findings | A model omission can never hide a real issue | [IMPLEMENTED] |
| ADR-14 | **Two-step change control**: approve recommendation → action; apply change from action (single write path, optimistic concurrency, audit before/after) | Human approval before record changes, plus a clear separation between "decide" and "do" | [CONFIRMED] requirement, [IMPLEMENTED] design |
| ADR-15 | **System-of-record configuration** per field (ERP masters `hs_code`, `country_of_origin`, `list_price_eur`; no master for `weight_kg`) | Mismatch recommendations can propose "align PIM to ERP" only where a master is defined; otherwise "investigate" | [IMPLEMENTED] / values [ASSUMPTION] |
| ADR-16 | PIM is the only writable system; ERP is read-only | Limits blast radius; ERP fixes become actions | [IMPLEMENTED] |
| ADR-17 | Each run creates a fresh set of findings and recommendations; earlier actions remain | Simple, auditable snapshots; stable `check_id`s enable future diffs | [IMPLEMENTED] |
| ADR-18 | Active dataset stored in cookie `pf_dataset`; defaults to the most recently created dataset | Simple, server-readable | [IMPLEMENTED] |
| ADR-19 | MVP cap: **75 products per run**, prioritising the earliest launch dates; the rest are counted as skipped | Bounded tokens and cost | [IMPLEMENTED] / value [ASSUMPTION] |

---

## 4. Data model

The canonical TypeScript types are in `lib/types.ts`; the SQL is in `supabase/migrations/0001_init.sql` (validated on Postgres 16). **[IMPLEMENTED]** unless noted. All IDs are UUIDs generated by the app (`crypto.randomUUID()`). Timestamps are ISO strings / `timestamptz`; dates are `YYYY-MM-DD` / `date`.

### 4.1 Source data tables

**`datasets`**
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| name | text | |
| description | text null | |
| source | `'sample' \| 'upload'` | |
| product_count | int | |
| created_at | timestamptz | |

**`products`** (PIM). Unique `(dataset_id, sku)`.
| Column | Type | Required for completeness? | Notes |
|---|---|---|---|
| id, dataset_id | uuid | | FK datasets ON DELETE CASCADE |
| sku | text | key | e.g. `PF-1004` |
| name | text | key (import requires) | |
| category | text null | yes | Smart Home, Kitchen Appliances, Personal Care, Lighting, Power Tools |
| brand | text null | yes | |
| supplier_id | text null | yes | references `suppliers.supplier_id` (soft) |
| lifecycle_stage | text null | | development, pre_launch, launched, discontinued |
| target_launch_date | date null | yes | |
| target_markets | text[] | yes (non-empty) | values `EU`, `UK`, `US` |
| gtin | text null | yes | GS1 8/12/13/14 digits with check digit |
| description | text null | yes | |
| weight_kg | numeric null | yes | |
| length_cm, width_cm, height_cm | numeric null | yes | must be > 0 |
| country_of_origin | text null | yes | ISO-2 |
| hs_code | text null | yes | 6–10 digits |
| contains_battery | boolean null | | |
| battery_type | text null | if battery | |
| ip_rating | text null | | substantiates water claims |
| materials | text null | | |
| list_price_eur | numeric null | | |
| updated_at | timestamptz | | |

**`erp_records`**: id, dataset_id, `erp_material_id` text, `sku` text null (link to PIM), weight_kg, hs_code, country_of_origin, list_price_eur, `erp_status` (`planned`, `released`, `blocked`).

**`suppliers`**: id, dataset_id, `supplier_id` text, name, country, `risk_tier` (`low|medium|high`) null, `certifications` text[].

**`compliance_evidence`**: id, dataset_id, `doc_id` text, `sku` text, `evidence_type` text, issuer null, issued_date null, expiry_date null (null = no expiry), `review_status` (`approved|pending_review`) null.

**`compliance_rules`** (global, not per dataset; seeded on first use): id, `rule_id` unique, name, `market` (`EU|UK|US|ALL`), `categories` text[] (empty = all), `requires_battery` bool, `required_evidence_type`, `rationale`, `enabled` bool, `demo` bool (always true). The default set is in AGENTS.md §4.3.

### 4.2 Assessment tables

**`agent_runs`**
| Column | Type | Notes |
|---|---|---|
| id, dataset_id | uuid | |
| mode | `'claude' \| 'rules'` | requested mode (claude only if a key is configured) |
| model | text null | model ID when mode = claude |
| status | `running \| completed \| completed_with_errors \| failed` | `completed_with_errors` = at least one task fell back or failed |
| started_at, completed_at, duration_ms | | |
| products_analyzed, products_skipped | int | skipped = over the 75 cap |
| assessment | jsonb `PMAssessment` null | AGENTS.md §8 |
| risk | jsonb `{ ranking: RiskRankingItem[], summary }` null | |
| scores | jsonb `RunScores` null | `{ products: ProductScore[], quality: QualityScores, average_readiness }` |
| error | text null | |

**`agent_tasks`**: id, run_id, `agent` (`data_quality|compliance|integration|risk|product_manager`), `phase` (`A|B|C`), `status` (`queued|running|succeeded|fallback|failed`), `mode_used` (`claude|rules`) null, started_at, completed_at, duration_ms, attempts, input_tokens, output_tokens, input_summary, output_summary, `validation_notes` text[] (guardrail interventions), error.

**`findings`** (= Issues)
| Column | Type | Notes |
|---|---|---|
| id, run_id, dataset_id | uuid | |
| agent | AgentName | `risk` for findings added by the Risk agent |
| title, description | text | |
| finding_type | `missing_information \| verified_error \| potential_risk` | CHECK constraint |
| severity | `critical \| high \| medium \| low` | CHECK |
| confidence | numeric 0–1 | CHECK |
| evidence | jsonb `EvidenceRef[]` | `{ record_ref, field?, observed_value?, note? }`, ≥1 |
| check_ids | text[] | pre-check IDs backing the finding |
| affected_skus | text[] | may be empty for record-level issues (e.g. orphan ERP) |
| recommendation | text | summary |
| status | `open \| in_review \| resolved \| dismissed` | |
| launch_blocker | bool | from the Risk agent + policy |
| priority_rank | int null | 1 = most important |
| guardrail_notes | text[] | validator interventions on this finding |
| created_at | timestamptz | |

**`recommendations`**: id, finding_id, run_id, dataset_id, `action_type` (`update_field|request_information|request_evidence|investigate|block_launch`), summary, `proposed_change` jsonb null = `{ system: "PIM", sku, field, current_value, proposed_value, source_ref }`, status (`pending|approved|rejected`), reviewer, review_note, reviewed_at, created_at.

**`actions`**: id, recommendation_id, finding_id, dataset_id, title, owner, due_date, status (`todo|in_progress|blocked|done`), resolution_note, change_applied bool, created_at, updated_at.

**`audit_log`**: id, entity (`dataset|agent_run|finding|recommendation|action|product|compliance_rule`), entity_id, event, actor, detail jsonb, at.

Audit events currently written: `dataset_created`, `run_completed`, `status_<status>` (finding), `approved`/`rejected`, `updated` (action, with before/after), `field_updated` (product: sku, field, before, after, source_ref, recommendation_id, approved_by), `enabled`/`disabled` (rule).

### 4.3 Editable product fields — [IMPLEMENTED]
Only these PIM fields may be changed via an approved recommendation: `name, category, brand, supplier_id, gtin, description, weight_kg, length_cm, width_cm, height_cm, country_of_origin, hs_code, battery_type, ip_rating, materials, list_price_eur`. Numeric fields (`weight_kg, length_cm, width_cm, height_cm, list_price_eur`) are converted with `Number()` when applied.

### 4.4 Record references and the record index
`buildContext()` loads the dataset and builds `index: Map<record_ref, record>` containing every PIM product (within the cap), every relevant ERP record (for analysed SKUs, plus orphans), all suppliers, evidence for analysed SKUs, and all rules. **The index is the universe of citable facts** for a run; the validator checks every agent reference against it.

### 4.5 Indexes and RLS
Indexes on `dataset_id` for products, erp_records and evidence; `run_id` for findings and tasks; `dataset_id` for findings, recommendations and actions. RLS is **enabled** on all tables with no policies. The app uses the service-role key server-side (which bypasses RLS). User-scoped policies arrive with auth [PROPOSED].

---

## 5. Orchestration

### 5.1 Run lifecycle — [IMPLEMENTED]
1. `POST /api/runs {datasetId, mode?}` → validate → reject with 409 if a run started less than 10 minutes ago is still `running` → `createRun()` inserts the run (mode = `rules` if requested or no key, otherwise `claude`) and 5 tasks in `queued` → respond 202 → `after(() => executeRun(id))`.
2. `executeRun()`:
   1. `buildContext(datasetId)`: cap 75 products sorted by launch date ascending (nulls last), then re-sorted by SKU; build the record index. Update the run with analysed/skipped counts.
   2. `runPrechecks(ctx)` → `signals[]` + `quality` + `categoryWeightMedian` (AGENTS.md §2).
   3. **Phase A**: `Promise.all` over Data Quality, Compliance, Integration. Each receives only its domain's signals.
   4. Assign UUIDs to all Phase A findings (so Risk can reference them).
   5. **Phase B**: Risk & Prioritisation → validated ranking + additional findings (forced to `potential_risk`).
   6. Build finding rows: `launch_blocker` and `priority_rank` from the ranking (unranked → false/null); status `open`.
   7. Build one `pending` recommendation per finding (with `current_value` read from the PIM by code, never by the LLM). **Review carry-over** [IMPLEMENTED 2026-12-13] (`lib/agents/carry-forward.ts`, §5.5): apply decisions and statuses from the previous completed run of the dataset.
   8. `scoreProducts()` over the carried finding rows → status-aware product scores (dismissed/resolved findings do not count, as on the dashboard), plus quality and average readiness.
   9. **Phase C**: Product Manager → validated assessment, over open and in-review findings only (`activeForSynthesis`); then insert findings and recommendations, and re-link carried actions.
   10. Run status = `completed_with_errors` if any task is `fallback`/`failed`, else `completed`; store assessment, risk and scores; audit `run_completed`.
   11. On an exception: mark queued/running tasks `failed` ("Run aborted: …"), mark the run `failed` with the error.

### 5.2 `step()` wrapper — [IMPLEMENTED]
For each agent: set the task to `running` with `input_summary` → if mode is claude, try the Claude implementation; on any error, run the rules implementation and mark the task `fallback`, with `error` = "Claude call failed, rules fallback used: <message>", plus the attempts and tokens consumed. In rules mode the task is `succeeded`, `mode_used = rules`. Duration, tokens, attempts, `output_summary` and `validation_notes` are recorded.

### 5.3 Claude client (`lib/ai/claude.ts`) — [IMPLEMENTED]
- `MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5"` [ASSUMPTION default].
- Client: `maxRetries: 3` (SDK backoff on 429/5xx/network), `timeout: 180_000`.
- `callStructured({system, user, toolName, toolDescription, schema, maxTokens = 16000})`:
  - `tools: [{ name, description, strict: true, input_schema: toolSchema(schema) }]`, `tool_choice: {type:"auto", disable_parallel_tool_use: true}`.
  - `toolSchema()` = `z.toJSONSchema(schema, {io:"input"})` minus `$schema`, passed through the installed SDK's `jsonSchemaOutputFormat(...).schema` transform: every object gets `additionalProperties: false`; `minLength`/`maxLength`, `minimum`/`maximum`, `maxItems` and `minItems` > 1 are removed from the schema and written into the field description. The API then guarantees the shape only; zod enforces the limits.
  - `stop_reason` `refusal` or `max_tokens` → stop, no retry.
  - No `tool_use` block for the tool and `stop_reason` `end_turn` → append the assistant turn plus a user message asking it to call the tool, and retry once.
  - Parse the `tool_use` block with zod. On failure, append the assistant turn plus a user `tool_result {is_error: true}` containing up to 15 issues, and retry once.
  - At most two model calls per agent. Throws `StructuredOutputError(attempts, inputTokens, outputTokens)` when no valid output was obtained; `attempts` is the number of calls actually made.
- `max_tokens`: specialists 16000, Risk 12000, PM 12000.
- Thinking/effort: not set, so the model defaults apply [ASSUMPTION for the first live evaluation].
- The schemas sent with `strict: true` are checked offline by `npm run test:guardrails` (every object has `additionalProperties: false`; no unsupported keywords; zod still enforces the removed limits).

### 5.4 Background execution caveats
`after()` keeps the function alive on Vercel up to `maxDuration`. On a self-hosted `next start` it simply runs in-process. If the process dies mid-run, the run stays `running` and is treated as stale after 10 minutes (it no longer blocks new runs). [PROPOSED] a reaper that marks stale runs `failed`.


### 5.5 Review carry-over between runs — [IMPLEMENTED 2026-12-13] (ROADMAP M3.2)
`carryForward()` is a pure function; `executeRun()` calls it with the previous completed run (`completed` or `completed_with_errors`) of the same dataset.
- **Matching:** same agent and the same set of `check_ids`. A finding without `check_ids` (the risk agent's supplier risks) matches on agent + exact title + the same affected SKUs. A key that occurs more than once in either run is skipped, never guessed. Matching is one-to-one.
- **Decisions:** an approval or rejection (reviewer, note, time) is copied to the new recommendation only if it is the same recommendation: same action type and the same proposed change, including the PIM value it would replace. Otherwise it stays `pending`.
- **Statuses:** `dismissed`, `resolved` and `in_review` are copied; `in_review` that came from an approval which did not carry becomes `open`.
- **Actions:** actions of a carried approval are re-linked (`finding_id`, `recommendation_id`) to the new finding and recommendation, so closing or applying them acts on the current run. Audited as `relinked`. No action is ever created by a run.
- **History:** nothing is deleted or rewritten. Previous runs keep their findings, recommendations and decisions; unmatched previous findings (e.g. fixed by an applied correction) keep their actions. One `review_carried_forward` audit entry per run records the counts and the links.
- **Status-aware summary** [IMPLEMENTED 2026-12-14]: carry-over is applied before scoring, so the stored run scores and the Product Manager synthesis use the same counts as the dashboard. The synthesis (rules and Claude) receives only open and in-review findings and the risk ranking restricted to them; dismissed and resolved findings are not counted as blockers, and the rules summary states how many were left out. The stored findings and the full risk ranking are unchanged detection results. The dashboard's "Top blockers" shows only open and in-review findings, and a note appears when review changes made after the run moved the live figures away from the summary text.

---

## 6. Deterministic scoring (`lib/scoring.ts`) — [IMPLEMENTED], weights [ASSUMPTION]

```
penalty(severity) = critical 35 · high 15 · medium 6 · low 2
For each analysed SKU, over findings with status open|in_review that list the SKU:
  readiness = max(0, 100 − Σ penalty)
  blockers  = count(launch_blocker)
  status    = blocked  if blockers > 0
            = at_risk  if readiness < 80 or any high finding
            = ready    otherwise
average_readiness = round(mean(readiness))
```
Quality scores come from the pre-checks (AGENTS.md §2.5): completeness, validity, consistency and evidence coverage, each a percentage with 1 decimal place (100 if the denominator is 0).

The dashboard and data workspace **recompute** product scores live from current finding statuses. The snapshot in `agent_runs.scores` is what the PM agent saw.

---

## 7. Guardrail enforcement map

| Guardrail (PRD §5) | Code location | Mechanism |
|---|---|---|
| GR-1 no fabrication | `lib/import.ts` | blank (empty or spaces only) → null; zod coercion with explicit errors; no defaults |
| | `guardrails.ts validateFindings` | drop evidence refs not in the index (a finding with none is dropped); correct misquoted `observed_value` to the actual record value; remove unknown SKUs/check IDs; a proposed value must equal the cited source record's field value, the source ≠ the record being changed, the field must be editable, and the value ≠ the current value → else `investigate` with the proposal removed; `update_field` without a proposal → `request_information` |
| | `orchestrator.ts` | `current_value` read from the PIM by code |
| GR-2 type distinction | `validateFindings` | `verified_error` without a cited `verified_error` signal → `potential_risk` |
| | `orchestrator.ts` | Risk agent additional findings forced to `potential_risk` |
| GR-3 traceability | `validateFindings` | ≥1 valid evidence ref; PIM refs auto-added to `affected_skus` |
| | `lib/ref-links.ts` | ref → URL (`PIM`→`/products/sku#pim`, `ERP`→owning product `#erp`, `EVID`→product `#evidence`, `RULE`→`/rules#id`, `SUP`→`/data#suppliers`) |
| Nothing lost | `uncoveredSignals` + orchestrator | coverage guard adds rules findings, noted "added by coverage guard" |
| Risk integrity | `validateRisk` | unknown/duplicate finding IDs removed; every `critical` finding is forced to blocker (appended if unranked); ranks renumbered 1..n |
| PM integrity | `validatePM` | unknown finding IDs removed from blockers/decisions/questions; verdicts for unknown SKUs dropped; a verdict ≠ blocked for a computed-blocked SKU → overridden to blocked with a note; overall `ready` with any blocked product → `at_risk` |
| GR-4 human approval | `/api/recommendations/:id`, `/api/actions/:id/apply` | approval creates an action only; apply requires an approved recommendation + proposed change + editable field + unchanged current value (409 otherwise); audit before/after |
| GR-5 demo rules | `lib/rules.ts`, Rules page, prompts | `demo: true`, disclaimer, prompts forbid legal advice and citing real regulations |
| GR-6 keys | `lib/ai/claude.ts`, `lib/db/*` | `import "server-only"`; no `NEXT_PUBLIC_` secrets; check: `grep -r ANTHROPIC .next/static` must be empty |
| GR-7 synthetic data | `scripts/generate-sample-data.ts` | fictional entities; upload dialog notice |

Every intervention is a human-readable string stored on the finding (`guardrail_notes`) and summarised on the task (`validation_notes`).

---

## 8. API specification — [IMPLEMENTED]

All bodies are JSON and validated with zod; errors return `{ error: string }` with 400/403/404/409/422/500. `actor`/`reviewer` = a 2–80 character name from the "Acting as" field.

| Method & path | Body | Success | Errors / rules |
|---|---|---|---|
| `POST /api/datasets/sample` | — | `{dataset, errors, reused}`; reuses the existing sample dataset if one is loaded (no duplicate); sets cookie `pf_dataset` | 500 if import fails |
| `POST /api/datasets/upload` | multipart: `name?`, `products` (required), `erp_records?`, `suppliers?`, `compliance_evidence?` (CSV files ≤2 MB) | `{dataset, errors: RowError[]}`; sets cookie | 400 no products file / too large; 422 no valid rows or >500 products |
| `POST /api/datasets/active` | `{id: uuid}` | `{ok}`; sets cookie | 400 |
| `POST /api/runs` | `{datasetId: uuid, mode?: "claude"\|"rules"}` | 202 `{run}` | 404 dataset; 409 already running |
| `GET /api/runs/:id` | — | `{run, tasks}` | 404 |
| `PATCH /api/findings/:id` | `{status, actor, note?}` | `{finding}`; audit | 404 |
| `POST /api/recommendations/:id` | `{decision: approve\|reject, reviewer, note?, owner?, due_date?}` | `{recommendation, action\|null}`; approve → action + finding `in_review`; audit | 400 approve w/o owner, reject w/o reason; 404; 409 already decided |
| `PATCH /api/actions/:id` | `{actor, status?, owner?, due_date?, resolution_note?}` | `{action}`; `done` → finding `resolved`; the note is stored trimmed; audit before/after, with the closure note as `detail.note` | 400 `done` w/o resolution note; 404 |
| `POST /api/actions/:id/apply` | `{actor, close?, resolution_note?}` | `{action, closed}` with `change_applied: true`; PIM updated; audit `field_updated` (before/after). Without `close` the action moves to `in_progress` and stays open. With `close: true` ("Apply and close", added 2026-12-14) the action is also set to `done` with the note, its finding `resolved`, and an action `updated` audit entry with the note is logged 1 ms after the field change | 400 `close` w/o resolution note (checked before anything is written); 403 not approved; 400 no change / field not editable; 404; 409 already applied or PIM value changed |
| `PATCH /api/rules/:id` | `{enabled, actor}` | `{rule}`; audit | 404 |

`RowError = { kind: "products"|"erp_records"|"suppliers"|"compliance_evidence", row: number (CSV line, header = 1), message }`.

---

## 9. Import pipeline (`lib/import.ts`) — [IMPLEMENTED]

- CSV: papaparse with `header: true`, `skipEmptyLines`, headers trimmed and lower-cased, BOM stripped.
- Row coercion (zod preprocess): blank/undefined → null; numbers accept `,` as a decimal point, otherwise "must be a number"; booleans accept true/yes/y/1 and false/no/n/0, otherwise "must be true/false"; lists split on `;` or `|`; dates must be `YYYY-MM-DD`; enums validated (`risk_tier`, `review_status`).
- Required: products `sku`, `name`; ERP `erp_material_id`; suppliers `supplier_id`, `name`; evidence `doc_id`, `sku`, `evidence_type`.
- Rows keep their original CSV line number for error reporting. Duplicate SKUs: the first wins.
- `ensureRules()` seeds the default rules if the table is empty.
- Insert order: dataset → products → ERP → suppliers → evidence → audit `dataset_created` (counts + rejected rows).

---

## 10. Persistence

### 10.1 Store interface — [IMPLEMENTED]
```ts
interface Store {
  kind: "supabase" | "local";
  list(table, filter?: Partial<Row>, opts?: { orderBy?, ascending?, limit? }): Promise<Row[]>;
  get(table, id): Promise<Row | null>;
  insert(table, rows: Row[]): Promise<void>;
  update(table, id, patch): Promise<Row | null>;
  deleteWhere(table, filter): Promise<void>;
}
```
`getStore()` picks Supabase when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set; otherwise the local store. A singleton is kept on `globalThis`.

### 10.2 LocalStore
A single file `.data/db.json`. Every operation reads the file; mutations use a **process-wide promise mutex on `globalThis`** (Next may instantiate modules more than once) and atomic write (temp file + rename). Durable on a laptop, **not durable on serverless hosts**.

### 10.3 SupabaseStore
`createClient(url, serviceKey, {auth:{persistSession:false}})`; `list` pages through results 1000 rows at a time; insert is chunked in 500s; `update` returns the row. Supabase is **not yet tested against a live project** (the SQL was validated on Postgres 16).

---

## 11. Frontend architecture

### 11.1 Routes — [IMPLEMENTED]
| Route | Rendering | Main components |
|---|---|---|
| `/` | RSC, `force-dynamic` (root layout) | KPI tiles, PM assessment card, `dashboard-charts.tsx` (client), tables, `RunAssessmentButton` |
| `/data` | RSC + `DataWorkspace`, `UploadDialog`, `LoadSampleButton` (client) | |
| `/products/[sku]` | RSC | PIM vs ERP table, evidence per rule, change history, findings |
| `/agents?run=` | RSC + `RunMonitor` (client, polling) | pipeline, history, registry |
| `/issues?finding=&blockers=` | RSC + `IssuesView` (client) | filters, table, side panel |
| `/approvals?rec=` | RSC + `ApprovalsView` (client) | tabs, cards, approve/reject dialog |
| `/actions` | RSC + `ActionsView` (client) | KPIs, table, apply/close dialogs, audit trail |
| `/rules` | RSC + `RulesTable` (client) | toggles |

Pattern: server components read the store directly (`lib/queries.ts`); client components mutate via `fetch` (`lib/client.ts api()`) and then call `router.refresh()`. The layout computes sidebar badge counts (pending recommendations and open findings of the latest completed run).

### 11.2 Design system — [IMPLEMENTED]
- Tokens in `app/globals.css` (Tailwind v4 `@theme inline`): background `#f7f8fa`, card `#ffffff`, primary `#2a4fd6`, border `#e3e6ec`, muted foreground `#5f6675`, sidebar `#0f1626`/accent `#1c2540`, radius 0.6rem.
- **Status palette** (from the dataviz reference; never reused as series colours; always icon + label): critical/blocked `#dc3c3d`, high `#f18a59`, medium/at-risk `#fbb315`, low `#b8c2d1` (charts) / slate (badges), good/ready `#0aac23`.
- Agent identity dots: DQ `#257de0`, Compliance `#f47230`, Integration `#00b894`, Risk `#6a4ce2`, PM `#191919`.
- Finding-type badges: Missing info (dashed outline, help icon), Verified error (solid dark, X icon), Potential risk (violet, shield icon).
- Charts: thin bars, 2 px white stroke between stacked segments, rounded data ends, recessive grid `#e7e7e7`, axis ink `#666`, legend above the chart, custom tooltip with total, one axis only.
- Light theme only [IMPLEMENTED]; dark mode [PROPOSED].

### 11.3 Components
`components/ui/*` (shadcn): button, card, badge, table, tabs, dialog (also a right-side sheet variant via `side="right"`), input, textarea, label, select, progress, separator, skeleton. App components: `app-sidebar`, `dataset-switcher`, `badges`, `page-header` (+ `KpiCard`), `empty-state`, `load-sample-button`, `run-assessment-button`, `run-monitor`, `issues-view`, `evidence-table`, `approvals-view`, `actions-view`, `data-workspace`, `upload-dialog`, `rules-table`, `dashboard-charts`.

**Note for Claude Code:** the shadcn CLI was not used (the registry was unreachable in the build environment); components were written by hand to match shadcn new-york. It is fine to regenerate them with `npx shadcn add` if available.

---

## 12. Repository layout

```
app/                      pages + api/ route handlers; layout.tsx; globals.css
components/               app components; components/ui = shadcn primitives
lib/
  types.ts                domain types (single source)
  rules.ts                demo rules + ruleApplies()
  gtin.ts                 GS1 check digit
  import.ts               CSV/sample import + ensureRules
  queries.ts              server read helpers (active dataset, runs)
  scoring.ts              deterministic readiness
  ref-links.ts            record_ref → URL
  api.ts / client.ts      server/client API helpers; useReviewer()
  ai/claude.ts            Claude client (server-only)
  db/store.ts, local-store.ts, supabase-store.ts
  agents/context.ts, prechecks.ts, specialists.ts, synthesis.ts,
         schemas.ts, guardrails.ts, orchestrator.ts, registry.ts
data/                     sample-dataset.json, sample-defects.json (ground truth)
public/templates/         CSV templates
scripts/                  generate-sample-data.ts, test-guardrails.ts
supabase/migrations/      0001_init.sql
docs/                     PRD, ARCHITECTURE, AGENTS, ROADMAP, screenshots/
```

---

## 13. Configuration

| Env var | Required | Default | Notes |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | no | — | unset → rules mode; server only |
| `ANTHROPIC_MODEL` | no | `claude-sonnet-5-5` | [ASSUMPTION] |
| `SUPABASE_URL` | no | — | both set → Supabase store |
| `SUPABASE_SERVICE_ROLE_KEY` | no | — | server only; never `NEXT_PUBLIC_` |

Assessment reference date [IMPLEMENTED 2026-12-13] (`lib/reference-date.ts`): `buildContext` sets `ctx.today` with `referenceDate(dataset)`. Datasets with `source = "sample"` are assessed as of `SAMPLE_REFERENCE_DATE` = **2026-12-10**, the generator's `TODAY`, which is also the evaluation date (`EVAL_DATE`); uploaded datasets use the real current date (UTC), unchanged. The dashboard's "in N days" and the product page's expired-evidence highlight use the same reference date, and the dashboard header states "results as of 10 Dec 2026 (fixed date for the synthetic sample)". Run timestamps, approval due dates and overdue actions stay on the real clock: they record what people do now. Tests: `tests/reference-date.test.ts`.

Rules-mode wording [IMPLEMENTED 2026-12-13] (`lib/mode-wording.ts`): wherever output came from an agent's rules implementation (by the agent task's `mode_used`, else the run's mode), the dashboard and agent activity screen label it "deterministic rules, not AI-generated"; a rules-mode run shows a note that no AI model was called. Claude-mode wording is unchanged. Tests: `tests/mode-wording.test.ts`.

Constants [ASSUMPTION, candidates for config]: run cap 75; dataset cap 500; upload 2 MB; stale run 10 min; poll 1.5 s; severity penalties; ready threshold 80; blocker policy days (45/60); weight-mismatch tolerance 5% (high if > 30%); weight-outlier factor 10× category median; system-of-record map.

---

## 14. Testing and verification

| What | How | Status |
|---|---|---|
| Typecheck | `npm run typecheck` | passing |
| Production build | `npm run build` | passing |
| Guardrail unit tests | `npm run test:guardrails`: 12 tests (fabricated refs dropped, unknown SKU/check removed, unbacked verified → potential, backed verified kept, misquote corrected, fabricated proposed value rejected, sourced value accepted, unsourced update_field → request_information, coverage guard, rules findings pass unchanged, risk policy, PM cannot mark blocked ready) | 12/12 |
| Pre-check recall | Same script: injected defects matched strictly (same product + same field + matching signal type; one signal per defect; unrelated signals on the same product do not count). Fails the script on any miss. | Original target 60/60. Verified 2026-12-10 (M0.1): 59/59 independently detectable + 1 documented exception (PF-1012, below) |
| Strict tool schema compatibility | Same script (offline): the three tool schemas as sent with `strict: true` have `additionalProperties: false` on every object and no unsupported keywords; zod still enforces the removed limits | 3/3 (added 2026-12-10) |
| Claude client call loop (offline, mocked) | `npm run test:claude-client`: `callStructured()` against a fake `fetch` (fake key, unreachable local base URL, fails closed on any unexpected request; no network, no API calls). Scenarios: success; text-only `end_turn` → re-prompt → success; text-only twice → fail; refusal → no retry; `max_tokens` → no retry, partial input not accepted; invalid input → repair → success; invalid twice → fail; re-prompt + repair share the 2-call budget; text-only `stop_sequence` → no re-prompt; wrong tool name → not accepted; request shape (auto, parallel off, `strict: true`, `additionalProperties: false`). Attempts and token sums are checked for successes and failures. | 11/11 + fail-closed self-check (added 2026-12-11). Verifies our handling of simulated replies, not real model behaviour |
| Unit tests (offline) | `npm run test:unit`: Node's built-in test runner (`node:test`) through the installed `tsx`; files in `tests/`. GTIN check digit (12); readiness scoring incl. the 80 threshold and the floor at 0 (13); CSV import row rules, incl. space-only cells, plus `createDataset` row numbers, duplicate SKUs and the 500-product limit against a throwaway store in the OS temp folder (22); every pre-check family from one clean base product with a fixed date (28); offline evaluation scoring, the sample baseline and the matcher self-checks (15, added with M3.3 part 1); the fixed sample assessment date (6, added 2026-12-13); rules-mode wording (4, added 2026-12-13); review carry-over (10), status-aware summaries (5, added 2026-12-14) and an end-to-end reassessment through the real orchestrator and API routes in a temporary local store (2, added 2026-12-13); loading the sample twice reuses the existing dataset (2, added 2026-12-14); applying a correction with and without closing the action, through the real routes in a temporary store (7, added 2026-12-14); run-history display values shared by the desktop table and the narrow-screen list (3, added 2026-12-14). No API key, network or project data used | 129 tests (141 results incl. 12 per-field sub-tests), all passing (added 2026-12-11; date, wording and carry-over tests 2026-12-13; summary, sample-reuse, apply-and-close and run-history tests 2026-12-14) |
| Offline rules-mode evaluation | `npm run eval:rules`: first runs 9 built-in self-checks of the strict matcher, then scores rules-mode findings against `sample-defects.json` with the date fixed at 2026-12-10 (details below). Exits 1 if a self-check fails (no report is produced) or if the baseline no longer holds | 59/59 + 1 exception; 59/60 matched, 1 reviewed extra, 0 unexplained (added 2026-12-11) |
| All tests | `npm test` runs `test:unit`, `test:guardrails` and `test:claude-client` in that order; stops at the first failing suite | passing |
| SQL | Applied to Postgres 16 | passing |
| E2E (manual via API) | load sample → run (rules) → approve → apply → close; negative cases: approve without owner, reject without reason, double approve, double apply, close without note | passing |
| Claude fallback | Invalid key → all 5 tasks `fallback`, run `completed_with_errors` | passing before the 2026-12-10 client change (auto + strict tool use); not re-run since |
| UI | Headless Chromium screenshots of all pages at 1440 px and 390 px, no console errors | passing |
| **Claude happy path with a live key** | — | **NOT VERIFIED** |
| Supabase live | — | **NOT VERIFIED** |

**Documented exception: PF-1012 food-contact document [IMPLEMENTED].** The generator planted two problems on the same document (DOC-7748, FOOD_CONTACT for PF-1012): it expired on 2026-10-31 *and* its review status is `pending_review`. Both appear in `data/sample-defects.json`. The pre-checks raise one signal per evidence requirement and report the highest-priority problem in this order: expired (critical) → expires before launch → pending review. PF-1012 therefore gets only the expired warning. This is intentional: expired is the higher-priority issue. The guardrail script lists this case in an explicit `EXCEPTIONS` table, checks that the expired warning referencing DOC-7748 is present, and fails if the pending-review warning starts being reported (so the exception and these docs get updated). Earlier documentation reported 60/60 using a looser measure (any signal on the same record), which counted this case as detected.

**Space-only CSV cells [IMPLEMENTED 2026-12-11].** A cell containing only spaces is now treated as blank and stored as null. Before, it became `0` in number fields (weight, dimensions, price), an empty string in text fields, and a row error in yes/no, date and choice fields. The `0` case contradicted FR-2.5 and GR-1. The fix is one line in `lib/import.ts` (`blankToNull`); the bundled sample data and CSV templates contain no space-only cells, so their results are unchanged.

Unit tests use Node's built-in runner (M2.8 part 1, 2026-12-11). [PROPOSED] Playwright E2E specs and CI (M2.8 part 2, deferred).

**Offline rules-mode evaluation [IMPLEMENTED 2026-12-11] (ROADMAP M3.3 part 1).** `npm run eval:rules` (`scripts/eval-rules.ts`, scoring in `lib/eval/score.ts`) loads the sample through the import schemas, builds the context in memory with the date fixed at **2026-12-10** (the generator's date; results change with the date, e.g. 60 warnings on 2026-12-10 but 71 on 2027-03-01), runs the exported rules-mode functions and scores the three specialists' findings against `sample-defects.json` with the same strict matcher as the guardrail script. Result: 59/59 detected + the PF-1012 exception; 59/60 findings matched; 1 reviewed extra (`INT.mismatch:PF-1022:hs_code`, a real PIM/ERP difference caused by the planted invalid HS code); 0 unexplained; the risk step's 2 supplier findings are listed as out of scope. Unmatched findings are not called false positives, because the ground truth lists planted defects, not every real issue. In rules mode, type and severity agreement is 100% by construction and is not reported as a result. The markdown report is written only with `--write`. **The command validates its matcher before scoring:** 9 built-in examples (`MATCHER_SELF_CHECKS` in `lib/eval/score.ts`) are fed to the same `matches()` function used for scoring: an exact match must match; a different field, a different signal type or another product must not; the orphan-ERP and missing-in-ERP special cases must match only the right record. If any example fails, the command prints which ones and exits 1 without a report. This closes a gap found by fault injection: on the sample, a matcher that ignores the field still reaches the same totals, so the totals alone cannot show that the matcher is strict. Known limitations: (1) the script re-composes the orchestrator's rules path instead of calling it (the orchestrator needs the store and the real date), so a later orchestrator change must be mirrored there; (2) the matcher is a copy of the one in `scripts/test-guardrails.ts`, and `tests/eval.test.ts` fails if the two diverge. [PROPOSED] Claude vs rules comparison and an Evaluation page (M3.3 parts 2 and 3; part 2 needs an approved live run).

---

## 15. Technical risks

| Risk | Mitigation | Status |
|---|---|---|
| Malformed / partial LLM JSON | Strict tool + zod + repair retry + fallback | mitigated (not yet validated live) |
| Model replies without calling the tool (`tool_choice: auto`) | Prompts instruct the tool call; one re-prompt on `end_turn`; then fallback | mitigated (not yet validated live) |
| Hallucinated refs, SKUs, values | Index validation, value checks, coverage guard | mitigated |
| `max_tokens` truncation on large outputs | Generous limits; truncation is detected from `stop_reason` and goes straight to the rules fallback (no paid retry) | partially; chunking [PROPOSED] |
| Token cost on large datasets | Compact inputs + pre-check signals; 75-product cap | mitigated for MVP |
| Serverless timeout | `after()` + `maxDuration 300` + parallel Phase A | mitigated; long Claude runs untested |
| Rate limits | SDK retries with backoff; 3 parallel calls max | mitigated |
| Run-to-run variance | Deterministic scores/policy; validator normalisation | mitigated |
| LocalStore on serverless | Documented; use Supabase | accepted |
| Concurrent writes (LocalStore) | Global mutex + atomic rename | mitigated (single process only) |
| No auth | Demo identity; RLS ready | accepted for MVP; M2 |
| Stale `running` runs after a crash | 10-min staleness window | partial; reaper [PROPOSED] |
| Prompt injection via uploaded CSV text (e.g. a description containing instructions) | Data is passed inside tagged JSON blocks; outputs are validated against records regardless | partial; add an explicit "treat record text as data" line to prompts [PROPOSED] |
