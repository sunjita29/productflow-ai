# ProductFlow AI

**Multi-agent launch readiness for enterprise product teams.**
ProductFlow AI assesses product data quality, finds inconsistencies between enterprise systems, checks compliance-evidence readiness and prioritises launch blockers, using five specialised AI agents with a human approval gate before any product record changes.

> Portfolio project. All products, suppliers and documents are **synthetic**. Compliance rules are **configurable demonstration rules, not legal advice**.

![Portfolio dashboard](docs/screenshots/dashboard.png)

---

## The problem

Before a product launches, a team has to answer three questions that usually live in three different systems:

1. **Is the product data complete and valid?** (PIM)
2. **Do our systems agree with each other?** (PIM vs ERP)
3. **Do we have the compliance evidence each target market needs?** (evidence repository)

In practice this is spreadsheets, chasing and late surprises. ProductFlow AI turns it into one assessment with a ranked blocker list, traceable evidence for every finding, and a workflow to fix things safely.

## What it does

| Area | Capability |
|---|---|
| **Portfolio dashboard** | Readiness score per product, launches by month and status, risk distribution by agent and severity, data-quality dimensions, ranked blockers, and the PM agent's executive assessment |
| **Data workspace** | Bundled synthetic portfolio (34 products, PIM + ERP + 124 evidence documents + suppliers) or CSV upload with row-level validation; templates downloadable |
| **Five agents** | Data Quality, Compliance, Integration, Risk & Prioritisation, Product Manager (synthesis) |
| **Agent activity** | Live pipeline view: status, duration, tokens, retries, fallbacks and guardrail interventions per agent; run history; agent registry with each agent's responsibility, inputs, outputs and boundaries |
| **Issues** | Filterable findings with classification (missing / verified / potential), severity, confidence, affected SKUs and an evidence table linking to the source records |
| **Approvals** | Human-in-the-loop gate. Every recommendation is pending until a named reviewer approves (with owner and due date) or rejects (with a reason) |
| **Actions** | Owned, dated actions. Approved data corrections are applied to PIM from here, with optimistic concurrency and a before/after audit entry |
| **Compliance rules** | The demo rule set, toggleable, with each rule's rationale |

| Agent pipeline | Traceability |
|---|---|
| ![Agents](docs/screenshots/agents.png) | ![Issue detail](docs/screenshots/issue-traceability.png) |

---

## Architecture

```
Browser (Next.js App Router pages)
   │  fetch / polling
   ▼
Route handlers (/api/*), server only, the only place the Claude API key exists
   ├─ Import: CSV → zod row validation → dataset
   ├─ Orchestrator (deterministic DAG)
   │     build context → deterministic pre-checks ("signals")
   │     Phase A (parallel): Data Quality · Compliance · Integration
   │     Phase B: Risk & Prioritisation
   │     Phase C: Product Manager synthesis
   │     guardrail validation · deterministic scoring · persist · audit
   ├─ Agent runtime: strict tool use → zod → repair retry → rules fallback
   └─ Repository → Supabase (Postgres) | local JSON file
```

Full specifications: **[PRD](docs/PRD.md)** · **[Architecture](docs/ARCHITECTURE.md)** · **[Agents](docs/AGENTS.md)** · **[Roadmap](docs/ROADMAP.md)**. The decisions that matter most:

1. **Facts are computed; judgement is delegated.** Deterministic pre-checks compute missing fields, GS1 check digits, HS-code formats, PIM↔ERP mismatches and evidence gaps. Agents receive these *signals* together with the records. They interpret, group, prioritise and explain them, and may add judgement-based risks. This is the main defence against hallucinated findings.
2. **A fixed DAG, not an agent swarm.** The three specialists are independent, so they run in parallel. Risk needs their findings, and the PM needs everything. Control flow lives in code, so it is predictable, testable and cheap. The PM agent owns the narrative, not the control flow.
3. **Scores are deterministic.** Readiness = 100 − severity penalties of open findings; a product with any launch blocker is *blocked*. The same findings always give the same number, and the LLM explains scores but cannot change them.
4. **Structured output by contract.** Each agent's output schema is defined once in zod, sent to Claude as the `input_schema` of a single strict tool (`strict: true`, `tool_choice: auto`, converted with the SDK's strict-schema transform), and used again to validate the response. On validation failure, the errors go back to the model as a `tool_result` for one repair attempt; if the model answers without calling the tool, it is re-prompted once. Refusals and truncated outputs are not retried. If that fails, the agent falls back to its rules implementation, and the fallback is logged.
5. **Background runs.** `POST /api/runs` returns immediately and the run continues via Next.js `after()`; the UI polls. A Claude run takes tens of seconds; holding a request open that long is fragile on serverless hosts.
6. **Zero-setup persistence.** A five-method repository interface has two implementations: Supabase for deployment, a local JSON file for `npm run dev`.

## Agents

| Agent | Responsibility | Boundaries |
|---|---|---|
| **Data Quality** | Completeness, validity, plausibility of PIM records | No compliance or cross-system judgements; never proposes an unsourced value |
| **Compliance** | Evidence readiness vs configured demo rules, per target market | Only configured rules; not legal advice; never assumes evidence exists without a record |
| **Integration** | PIM↔ERP consistency, missing/orphan records | Won't pick a "correct" value unless a system of record is configured; read-only to ERP |
| **Risk & Prioritisation** | Ranks findings into a launch-blocker list; adds supplier/schedule risks | Cannot alter specialist findings; added findings are potential risks only; critical = blocker (policy) |
| **Product Manager** | Executive assessment: overall status, top blockers, decisions needed, open questions, per-product verdicts | Cannot change scores, resolve findings or mark a blocked product ready; must cite finding IDs |

Every finding follows one contract: `title, description, finding_type, severity, confidence, evidence[{record_ref, field, observed_value}], check_ids, affected_skus, recommendation{action_type, summary, proposed_change?}`. Schemas: `lib/agents/schemas.ts`. Prompts: `lib/agents/specialists.ts` and `lib/agents/synthesis.ts`.

## Guardrails, and where each is enforced

| Guardrail | Enforcement (`lib/agents/guardrails.ts` unless noted) |
|---|---|
| Never fabricate information | Evidence `record_ref`s must exist in the run's record index; unknown SKUs and check IDs are removed; quoted `observed_value`s are compared with the actual record and corrected |
| Never fabricate corrections | A `proposed_change.proposed_value` must equal a value in the cited source record (e.g. ERP); otherwise the recommendation becomes *investigate* |
| Missing vs verified vs potential | `verified_error` requires a cited deterministic check of kind `verified_error`; otherwise it is downgraded to `potential_risk` |
| Nothing silently lost | **Coverage guard** (`orchestrator.ts`): any signal the model didn't address becomes a labelled rules finding |
| Traceability | Every finding has ≥1 source record; the UI links each to the PIM/ERP/evidence record |
| Human approval before record changes | `POST /api/actions/:id/apply` is the only code path that writes a product. It requires an approved recommendation and an unchanged current value, and writes before/after to `audit_log` |
| Demo rules, not legal advice | Rules stored as data (`demo: true`), labelled in the UI and stated in agent prompts |
| No API keys in frontend | Key read only in `lib/ai/claude.ts` (`import "server-only"`). A client import fails the build. Verified: no key names in `.next/static` |
| Synthetic data only | Generator uses fictional brands, suppliers and labs |

Every intervention is recorded on the finding (`guardrail_notes`) and on the agent task, and shown in the UI.

---

## Getting started

Requirements: Node 20+.

```bash
npm install
cp .env.example .env.local      # optional: add ANTHROPIC_API_KEY
npm run dev                     # http://localhost:3000
```

1. Click **Load sample dataset**.
2. Go to **Agent activity** and run an assessment.
3. Review **Issues**, approve a data correction in **Approvals**, then apply it from **Actions**.

**Without an API key** the app runs fully in *rules mode*: each agent uses its deterministic implementation, and the header says so. With `ANTHROPIC_API_KEY` set, agents call Claude (`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`), and you can still choose a rules-mode run from the Agents page to compare.

### Using Supabase

1. Create a Supabase project.
2. Run `supabase/migrations/0001_init.sql` in the SQL editor.
3. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (server-side only; never prefix with `NEXT_PUBLIC_`).

The header badge switches from *Local store* to *Supabase*.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | TypeScript |
| `npm run test:guardrails` | 12 tests feeding the validator fabricated "LLM" output, plus strict recall of pre-checks against the generator's 60 injected defects: 59/59 independently detectable + 1 documented exception (PF-1012, see ARCHITECTURE §14). Fails on any miss. Also checks offline that the three tool schemas are compatible with strict tool use |
| `npm run test:claude-client` | 11 offline scenarios for the Claude client's call loop (`callStructured()`) using a fake `fetch`: success, re-prompt after a text-only reply, no retry on refusal or truncation, repair after invalid input, shared 2-call budget, wrong tool name, exact attempt and token counts. No API key or network needed; any unexpected request fails the test. Simulated replies only: this does not validate the live API |
| `npm run test:unit` | 90 unit tests with Node's built-in test runner (`tests/`): GTIN check digits, readiness scoring, CSV import rules and dataset creation (in a temporary folder, never the project's `.data/`), every pre-check family, and the offline evaluation. Offline |
| `npm test` | Runs `test:unit`, `test:guardrails` and `test:claude-client`. No API key or network needed |
| `npm run eval:rules` | Offline rules-mode evaluation baseline: first checks its strict matcher against 9 built-in examples (stops with an error if any fails), then scores rules-mode findings against the 60 planted defects with the date fixed at 2026-12-10 and prints a report (add `-- --write` to save it to `docs/eval/M3.3-rules-baseline.md`). Synthetic data and deterministic rules only; it does not measure Claude mode |
| `npm run generate:sample` | Regenerate the seeded synthetic dataset, CSV templates and `data/sample-defects.json` |

### CSV format

Download templates from the upload dialog (or `public/templates/`). Lists use `;` (e.g. `EU;UK`), dates are `YYYY-MM-DD` and booleans `true/false`. **Blank cells (empty or spaces only) are stored as missing. Nothing is defaulted.** Invalid rows are rejected with row numbers and reasons; valid rows are imported.

---

## Project structure

```
app/                      pages + /api route handlers
components/               UI (shadcn/ui primitives in components/ui)
lib/agents/
  context.ts              run context + record index (traceability)
  prechecks.ts            deterministic signals + quality scores
  specialists.ts          specialist prompts and input builders; rules-mode mapping
  synthesis.ts            risk + PM prompts and rules-mode implementations
  schemas.ts              zod output contracts (= Claude tool schemas)
  guardrails.ts           validation of all agent output
  orchestrator.ts         DAG execution, fallbacks, task logging, persistence
  registry.ts             client-safe agent metadata
lib/ai/claude.ts          Claude client: strict tool use (auto), validation, repair/re-prompt
lib/db/                   repository interface, Supabase + local stores
lib/scoring.ts            deterministic readiness scoring
lib/rules.ts              demonstration compliance rules
supabase/migrations/      SQL schema
scripts/                  data generator, guardrail tests, Claude client tests
tests/                    unit tests (node:test)
docs/                     PRD, ARCHITECTURE, AGENTS (product agents), ROADMAP
CLAUDE.md                 instructions for Claude Code
```

## Limitations

- **Identity is a demo field** ("Acting as" in the sidebar). There is no authentication; Supabase Auth with row-level security is the next step.
- **75 products per run.** Products launching soonest are analysed first; the rest are reported as skipped. Chunked specialist calls are on the roadmap.
- **Each run produces a fresh set of findings.** Finding status doesn't carry over between runs yet; stable `check_id`s make run-to-run diffs straightforward to add.
- **The local JSON store is for local development.** It is not durable on serverless hosts; use Supabase when deploying.
- **ERP is never written to.** Corrections apply to PIM only; ERP fixes become actions.
- **LLM output varies between runs.** Scores, statuses and blocker policy are deterministic, but finding wording and grouping are not.
- **The Claude path has not been exercised end to end with a live key in this build.** On 2026-12-10 the request was changed from forced tool use (which the API reference says Claude Sonnet 5.5 rejects) to `tool_choice: auto` with a strict tool. The tool schemas are checked offline for strict-mode compatibility; the new request has not been sent to the live API yet (ROADMAP M0.2).
- **Light theme only.**

## Roadmap

1. **Hardening:** Supabase Auth + RLS, chunking beyond 75 products, prompt caching for shared context.
2. **Depth:** rule editor, run-to-run diff, an evaluation harness scoring Claude vs rules mode against `sample-defects.json`.
3. **Integration:** import jobs from real PIM/ERP systems; notifications to action owners.

---

*Built with Next.js 16, TypeScript, Tailwind CSS 4, shadcn/ui, Recharts, Supabase and the Claude API.*
