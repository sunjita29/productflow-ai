# ProductFlow AI

**Multi-agent launch readiness for enterprise product teams.**

ProductFlow AI gives a product team one view of whether its upcoming launches are ready: whether product data is complete, whether PIM and ERP agree, and whether the compliance evidence each market needs is in place. Agents find and explain the problems and rank the launch blockers. **People decide what changes**, and every finding links back to the records it is based on.

> **Portfolio case study, not a production system.** All data is **synthetic** and the compliance rules are **demonstration rules, not legal advice**. The working demo runs in **deterministic rules mode**: no AI model is called. The Claude integration is built but has only been tested offline with a mocked client.

![Portfolio dashboard: readiness KPIs, the Product Manager agent's assessment, top blockers and data-quality charts for 34 synthetic products](docs/screenshots/01-portfolio-dashboard.png)

**Contents:** [Problem](#the-problem) · [Users](#target-users) · [Vision](#product-vision-and-approach) · [How it works](#how-it-works) · [Workflows](#key-workflows) · [Decisions](#product-decisions-and-trade-offs) · [Evaluation](#evaluation-and-testing) · [Architecture](#architecture-and-technology) · [Status](#current-status-and-roadmap) · [Walkthrough](#demo-walkthrough) · [What this demonstrates](#what-this-project-demonstrates) · [Technical details](#technical-details)

---

## The problem

Launch readiness depends on three questions answered in three places: **is the data complete** (PIM), **do the systems agree** (PIM vs ERP), and **is the compliance evidence in place** (supplier and test-lab documents). The work is spread across spreadsheets and email, so a missing declaration or an expired test report often surfaces close to launch, with no single view of what is at risk or who has to decide.

## Target users

- **Product managers:** which launches are blocked, and what do I need to decide?
- **Product data (PIM) teams:** which records are wrong, and which fixes are backed by a source system?
- **Compliance teams:** which evidence is missing, expired or still in review, per market?
- **Supplier-facing operations and ERP stewards:** where do PIM and ERP disagree, and which supplier documents need chasing?

## Product vision and approach

**One trustworthy readiness view that shows what blocks each launch, proves every claim, and lets people fix issues safely.** Three product problems shaped the design:

| Problem | Design response |
|---|---|
| Teams drown in issue lists | **Prioritise:** a ranked blocker list, a readiness score per product, and decisions addressed to an owner role |
| Automated findings are hard to trust | **Traceability:** every finding cites its source records; anything that cannot be traced is removed or downgraded |
| Automated fixes to master data are risky | **Human approval:** agents only recommend; a named person approves, rejects or applies, and everything is audited |

## How it works

Five agents run in a fixed order set by code, not by an agent, so every run is predictable and testable. Deterministic pre-checks compute the facts first; agents interpret them.

| Phase | Agent | Role |
|---|---|---|
| A (parallel) | **Data Quality** | Completeness and validity of PIM records |
| A (parallel) | **Compliance** | Evidence against the demo rules for each target market |
| A (parallel) | **Integration** | PIM vs ERP consistency; missing or orphan records |
| B | **Risk & Prioritisation** | Ranks findings by severity and launch urgency; flags blockers |
| C | **Product Manager** | Executive summary: status, top blockers, decisions needed, open questions |

Each agent has clear limits: for example, none may write records or invent values, and the Product Manager agent cannot change scores or mark a blocked product ready. Readiness scores are calculated by code. Each agent has a **Claude** and a **deterministic rules** implementation; without an API key the rules version runs and the interface labels its output "deterministic rules, not AI-generated".

## Key workflows

1. **Import:** load the synthetic sample (34 products, 124 evidence documents) or upload CSVs with row-level validation.
2. **Assess:** run the pipeline and watch each agent's inputs, outputs and guardrail interventions.
3. **Review:** each issue is classified as missing information, verified error or potential risk, with severity and an evidence trail.
4. **Prioritise:** the dashboard ranks launch blockers and shows readiness by product and launch month.
5. **Decide:** approve (creating an owned, dated action) or reject (with a reason).
6. **Apply:** apply a sourced correction to the PIM record, either keeping the action open for checking or closing it with a note.
7. **Audit and reassess:** every decision and field change is logged with before and after values; a new assessment keeps earlier decisions.

## Product decisions and trade-offs

- **Human approval before any change.** Product records feed sales, logistics and compliance, so an unreviewed automated edit is a business risk. Only one code path writes a record, and only after approval and a check that the value has not changed since. *Trade-off:* more clicks; bulk approval is deliberately deferred.
- **Evidence traceability over fluent output.** A guardrail layer removes unknown references, corrects misquoted values and downgrades unsupported "verified" claims; a coverage guard adds anything an agent missed. *Trade-off:* some agent output is rewritten, and each intervention is shown.
- **Reassessment that keeps decisions.** Readiness is checked repeatedly before a launch. If each run discarded earlier approvals and dismissals, people would review the same issues again and closed issues would inflate the blocker count. Decisions now carry over to matching findings. *Trade-off:* a decision carries only if the recommendation is unchanged.
- **Facts computed, judgement delegated.** Code finds missing fields, invalid codes, mismatches and evidence gaps; agents explain and prioritise. This is the main defence against invented findings. *Trade-off:* new check types need code.
- **Zero-cost first.** The whole product runs without an API key, database or paid service: deterministic rules mode, a local file store and offline tests. This kept results reproducible and spending at zero while the workflow was proven; live AI is optional, not a dependency. *Trade-off:* the live Claude and Supabase paths are not yet validated.
- **Synthetic data, demonstration rules, fixed sample date.** No real company data is used; known defects can be planted and measured; results do not drift with the calendar. *Trade-off:* nothing here shows performance on real enterprise data.

## Evaluation and testing

The data generator plants **60 known defects**. A strict matcher (same product, same field, same signal type) shows **59 of 59 independently detectable defects detected**, by both the pre-checks and the rules-mode agents. The **documented exception**: one PF-1012 document was planted with two problems (expired *and* pending review), and the checks deliberately report only the higher-priority expiry. The matcher is itself checked against 9 examples before scoring.

This is a **regression test on synthetic data built for this project**. It shows the checks work as designed. It is **not real-world accuracy**, and it does not measure Claude mode.

Automated tests run offline at no cost: 129 unit tests (141 results), 12 guardrail tests and 11 Claude-client scenarios against a **mocked** client. The full workflow was also walked through in a browser at desktop and phone width, and the defects found were fixed and covered by tests.

## Architecture and technology

Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Recharts, zod and the Anthropic SDK, with storage in a local JSON file or Supabase. The API key stays on the server. Each agent's output must match a strict schema; invalid output gets one repair attempt, then a rules fallback. Details: [Technical details](#technical-details) and [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Current status and roadmap

| Status | Capabilities |
|---|---|
| **Implemented and tested** | Five-agent pipeline in rules mode, guardrails, dashboard, import, issues, approvals, actions, audit trail, reassessment carry-over, responsive layouts, offline evaluation |
| **Built, not yet validated live** | Claude mode: offline tests with a mocked client only; never run against the live API · Supabase storage: built but untested; never run against a live project |
| **Simulated** | Synthetic data; PIM and ERP as imported files, not live connectors; demonstration compliance rules; a demo "Acting as" identity with no login |
| **Planned** | Live Claude run and Claude vs rules evaluation; authentication and roles; more than 75 products per run; run-to-run comparison; rule editor; PIM/ERP connectors; hosted read-only demo |

Full roadmap and limitations: [ROADMAP.md](docs/ROADMAP.md).

## Demo walkthrough

Local production build, rules mode, synthetic sample.

**1. Assess.** Five agents in three phases; the page states that no AI model was called.

![Agent activity: three specialist agents in parallel, then risk prioritisation, then product manager synthesis, with inputs, outputs and duration per agent](docs/screenshots/02-agent-pipeline-rules-mode.png)

**2. Trace.** Each finding links to the rule, the records and the automated check behind it.

![Issue detail for a missing UK Declaration of Conformity, linking to demo rule R-UK-UKCA and the PIM record, with the deterministic check ID](docs/screenshots/03-issue-evidence-traceability.png)

**3. Investigate.** The product page compares PIM with ERP and lists the evidence each rule requires.

![Product detail for PF-1004: PIM vs ERP comparison, compliance evidence status and findings for the product](docs/screenshots/04-product-detail-pim-vs-erp.png)

**4. Decide.** Every recommendation waits for a person; corrections show the current value, the proposed value and its source.

![Approvals queue: pending recommendations with severity, finding type, agent and blocker flags, and a sourced data correction](docs/screenshots/05-approvals-human-review.png)

**5. Apply.** Before and after values, then a choice: keep the action open, or close it with a note.

![Apply change dialog showing the HS code before and after, the ERP source, and the Apply only and Apply and close options](docs/screenshots/06-apply-correction-dialog.png)

**6. Audit.** Approvals, a rejection with its reason, a dismissal and a field change are all recorded.

![Actions page with an applied correction and the audit trail of approvals, a rejection with its reason, a dismissal and a field update](docs/screenshots/07-actions-and-audit-trail.png)

**7. Reassess.** Decisions carry over; dismissed and resolved issues no longer count as open blockers.

![Dashboard after the second assessment: 9 open launch blockers, with the summary noting 1 dismissed and 1 resolved finding not counted](docs/screenshots/08-reassessment-decisions-carried-over.png)

**8. On a phone.** Dashboard and run history without sideways scrolling.

| Dashboard | Run history |
|---|---|
| <img src="docs/screenshots/09-mobile-dashboard.png" alt="Dashboard on a 390 px wide screen" width="300"> | <img src="docs/screenshots/10-mobile-run-history.png" alt="Run history as stacked cards on a 390 px wide screen" width="300"> |

## What this project demonstrates

- **Product ownership:** a PRD, architecture, agent specifications and roadmap, with every requirement tagged as confirmed, implemented, assumption or proposed.
- **Prioritisation:** an MVP first, then trust before features: honest labelling, reproducible results and decisions that survive reassessment.
- **Stakeholder thinking:** views for product, data, compliance and supplier-facing roles; decisions addressed to owner roles; reasons required for rejections and closures.
- **Data governance:** systems of record, sourced corrections only, before-and-after audit entries, no write-back to ERP.
- **Risk management:** guardrails against fabrication, clearly labelled demo rules and synthetic data, and a clear line between tested, simulated and planned.
- **Technology leadership:** deterministic orchestration with strict structured output and a rules fallback, an evaluation that states its limits, and a zero-cost test suite.

---

## Technical details

### Getting started

Requirements: Node.js 20.9 or later (tested on Node 22.24.0).

```bash
npm install
npm run dev          # http://localhost:3000
```

1. Click **Load sample dataset**. Clicking it again switches back to the same sample instead of creating a copy.
2. Go to **Agent activity** and run an assessment.
3. Review **Issues**, approve a data correction in **Approvals**, then apply it from **Actions**.

No API key or database is needed: without `ANTHROPIC_API_KEY` the app runs in rules mode and stores data in `.data/db.json`. To start the demo from scratch, stop the app, delete `.data/db.json`, start it again and load the sample.

**Optional (not validated live in this build):** setting `ANTHROPIC_API_KEY` in `.env.local` switches the agents to Claude (`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`); rules mode can still be chosen per run. For Supabase, run `supabase/migrations/0001_init.sql` in a Supabase project and set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` (server-side only; never prefix with `NEXT_PUBLIC_`).

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | TypeScript |
| `npm test` | Runs `test:unit`, `test:guardrails` and `test:claude-client`; offline |
| `npm run test:unit` | 129 unit tests with Node's built-in test runner (`tests/`), using temporary folders, never the project's `.data/` |
| `npm run test:guardrails` | 12 guardrail tests, strict detection of the planted defects (59/59 + 1 documented exception; fails on any miss) and 3 strict tool-schema checks |
| `npm run test:claude-client` | 11 offline scenarios for the Claude call loop with a fake `fetch`; any real request fails the test |
| `npm run eval:rules` | Offline rules-mode evaluation with the date fixed at 2026-12-10; checks its matcher first. Add `-- --write` to save the report to `docs/eval/` |
| `npm run generate:sample` | Regenerate the synthetic dataset, CSV templates and `data/sample-defects.json` |

### Guardrails, and where each is enforced

| Guardrail | Enforcement (`lib/agents/guardrails.ts` unless noted) |
|---|---|
| Never fabricate information | Evidence `record_ref`s must exist in the run's record index; unknown SKUs and check IDs are removed; quoted values are compared with the actual record and corrected |
| Never fabricate corrections | A proposed value must equal a value in the cited source record (e.g. ERP); otherwise the recommendation becomes *investigate* |
| Missing vs verified vs potential | `verified_error` requires a cited deterministic check of that kind; otherwise it is downgraded to `potential_risk` |
| Nothing silently lost | Coverage guard (`orchestrator.ts`): any signal an agent did not address becomes a labelled rules finding |
| Traceability | Every finding has at least one source record; the UI links each to the PIM, ERP or evidence record |
| Human approval before record changes | `POST /api/actions/:id/apply` is the only code path that writes a product. It requires an approved recommendation and an unchanged current value, and logs before and after values |
| Demo rules, not legal advice | Rules stored as data (`demo: true`), labelled in the UI and stated in agent prompts |
| No API keys in the frontend | The key is read only in `lib/ai/claude.ts` (`import "server-only"`) |
| Synthetic data only | The generator uses fictional brands, suppliers and labs |

### Readiness scoring

Readiness = 100 − the severity penalties of a product's open findings (critical 35, high 15, medium 6, low 2), with a floor of 0. A product with an open launch blocker is *blocked*; below 80, or with an open high-severity finding, it is *at risk*; otherwise it is *ready*. These values are documented assumptions ([ARCHITECTURE.md](docs/ARCHITECTURE.md)) and candidates for configuration.

### CSV format

Download templates from the upload dialog (or `public/templates/`). Lists use `;` (e.g. `EU;UK`), dates are `YYYY-MM-DD` and booleans `true/false`. Blank cells (empty or spaces only) are stored as missing; nothing is defaulted. Invalid rows are rejected with row numbers and reasons; valid rows are imported.

### Project structure

```
app/                      pages + /api route handlers
components/               UI (shadcn/ui primitives in components/ui)
lib/agents/               context, pre-checks, specialist and synthesis agents, schemas,
                          guardrails, orchestrator, review carry-over, agent registry
lib/ai/claude.ts          Claude client: strict tool use, validation, repair / re-prompt
lib/db/                   repository interface, Supabase and local JSON stores
lib/scoring.ts            deterministic readiness scoring
lib/rules.ts              demonstration compliance rules
supabase/migrations/      SQL schema
scripts/                  data generator, guardrail tests, Claude client tests, evaluation
tests/                    unit tests (node:test)
docs/                     PRD, ARCHITECTURE, AGENTS, ROADMAP, screenshots
```

---

*Synthetic data only. Compliance rules are demonstration rules, not legal advice. Last updated 2026-12-14.*
