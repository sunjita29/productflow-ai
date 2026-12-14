# ProductFlow AI — Product Requirements Document

| | |
|---|---|
| **Product** | ProductFlow AI |
| **Type** | AI-native B2B SaaS (portfolio / demonstration product) |
| **Owner** | Sunjita Sunjita |
| **Status** | MVP reference implementation built; moving to Claude Code for continued implementation |
| **Last updated** | 2026-12-14 |
| **Companion docs** | [ARCHITECTURE.md](ARCHITECTURE.md) · [AGENTS.md](AGENTS.md) · [ROADMAP.md](ROADMAP.md) |

---

## 0. How to read these documents

Every requirement and decision carries one of four tags:

| Tag | Meaning | How Claude Code should treat it |
|---|---|---|
| **[CONFIRMED]** | Stated explicitly by the product owner in the original brief | Must be implemented as written. Do not change without asking. |
| **[IMPLEMENTED]** | A design decision Claude proposed and built in the MVP reference implementation; explained to the owner but not formally reviewed | Default behaviour. Keep it unless the owner changes it. |
| **[ASSUMPTION]** | A value or behaviour chosen without owner input (thresholds, sample content, defaults) | Keep as-is, but treat as configurable and surface it if it matters |
| **[PROPOSED]** | An enhancement discussed but not built | Only implement when a roadmap milestone calls for it |

A working MVP exists (`productflow-ai/` project: Next.js 16, TypeScript, Tailwind 4, shadcn/ui, Recharts, Supabase-or-local store, Claude API). These documents describe that MVP **and** what comes next. Where the code and these documents disagree, the documents state the intent; raise the discrepancy rather than silently picking one.

---

## 1. Product vision

**[CONFIRMED]** ProductFlow AI helps enterprise product teams:

1. assess **product data quality**,
2. identify **inconsistencies across enterprise systems**,
3. evaluate **compliance evidence readiness**, and
4. **prioritise product launch blockers**,

using **multiple specialised AI agents**.

**[CONFIRMED]** It is a portfolio-quality product. Its purpose is to demonstrate the owner's **product management** and **agentic AI** capabilities to hiring managers and reviewers. It must be functional and polished, with a professional enterprise SaaS design, responsive layouts, realistic synthetic data and meaningful interactions.

**[IMPLEMENTED]** Positioning line: *"Multi-agent launch readiness for enterprise product teams."*

### 1.1 Problem statement

Before a product launches, a team has to answer three questions whose answers live in different systems:

| Question | System of record (in the demo) |
|---|---|
| Is the product data complete and valid? | PIM (product information management) |
| Do our systems agree with each other? | PIM vs ERP (material master) |
| Do we have the compliance evidence each target market needs? | Compliance evidence repository |

Today this work is spread across spreadsheets and email chasing, and problems surface late. ProductFlow AI turns it into a single assessment: a ranked blocker list, traceable evidence for every finding, and a controlled workflow for fixing issues.

### 1.2 Goals

| # | Goal | Tag |
|---|---|---|
| G1 | Show a credible, end-to-end multi-agent workflow (specialists, prioritisation, synthesis) with clear agent boundaries | [CONFIRMED] |
| G2 | Show responsible AI by design: no fabrication, traceability, human approval, configurable non-legal rules | [CONFIRMED] |
| G3 | Look and behave like an enterprise SaaS product, not a demo script | [CONFIRMED] |
| G4 | Run with zero setup for an evaluator (no API key, no database) and degrade gracefully | [IMPLEMENTED] |
| G5 | Make the owner's decisions legible: README and design docs explain *why* | [CONFIRMED] ("explain important architectural choices") |

### 1.3 Non-goals

| Non-goal | Tag |
|---|---|
| Giving legal or regulatory advice. Rules are demonstration rules only. | [CONFIRMED] |
| Processing real product, supplier or customer data. Synthetic data only. | [CONFIRMED] |
| Writing back to ERP or any external system | [IMPLEMENTED] |
| Autonomous changes to product records | [CONFIRMED] (human approval required) |
| Multi-tenant production SaaS with billing | [ASSUMPTION] (out of scope for a portfolio piece) |

---

## 2. Users and personas

**[ASSUMPTION]** The brief names "enterprise product teams". The MVP serves these roles. There is no role-based access yet; all users see everything.

| Persona | Needs | Primary screens |
|---|---|---|
| **Product lead / Product manager** | Is the portfolio ready? What blocks which launch? What do I need to decide? | Portfolio dashboard, PM assessment, Issues |
| **Master data / PIM steward** | Which records are incomplete or wrong? Approve sourced corrections | Issues, Approvals, Actions, Product detail |
| **Compliance lead** | Which evidence is missing, expired or unreviewed, per market? | Issues (Compliance), Product detail evidence panel, Rules |
| **Supply chain / ERP data steward** | Where do PIM and ERP disagree? Missing ERP materials? | Issues (Integration), Product detail PIM vs ERP |
| **Sourcing** | Supplier risk affecting near-term launches | Issues (Risk), Data workspace supplier master |
| **Evaluator / hiring manager** (meta-persona) | Understand the product and decisions in 5 minutes without setup | README, Agent activity, Agent registry |

---

## 3. Core concepts and glossary

| Term | Definition |
|---|---|
| **Dataset** | One loaded batch of synthetic data (sample or CSV upload) containing products, ERP records, suppliers and evidence. One dataset is *active* at a time (cookie). |
| **PIM record** | A product as held in the PIM. Keyed by **SKU**. |
| **ERP record** | Material master view of a product, keyed by `erp_material_id`, linked to PIM by `sku`. |
| **Evidence** | A compliance document (declaration, test report…) linked to a SKU, with type, issuer, issue and expiry dates and review status. |
| **Compliance rule** | A configurable **demonstration** rule: for market X (and optionally category Y / battery products), evidence type Z is required. |
| **Record reference (`record_ref`)** | Stable pointer to a source record: `PIM:<sku>`, `ERP:<erp_material_id>`, `EVID:<doc_id>`, `RULE:<rule_id>`, `SUP:<supplier_id>`. Every finding cites at least one. |
| **Pre-check / signal** | A deterministic check result computed by code before any agent runs. Has a stable `check_id`. |
| **Finding (= Issue)** | A validated agent output: title, type, severity, confidence, evidence, affected SKUs, recommendation. |
| **Finding type** | `missing_information` · `verified_error` · `potential_risk` (see §5.4). |
| **Launch blocker** | A finding that should stop a product from launching on its planned date. Set by the Risk & Prioritisation agent, plus a policy that all `critical` findings are blockers. |
| **Recommendation** | The proposed response to one finding, which waits for human approval. It may carry a **proposed change** to one PIM field. |
| **Action** | An approved recommendation, with an owner, due date and status. Data changes are applied from an action. |
| **Assessment run** | One execution of the full agent pipeline on a dataset. |
| **Rules mode** | Agents execute deterministic implementations instead of calling Claude (no key configured, user choice, or fallback after an error). |

---

## 4. Functional requirements

Requirement IDs (FR-x.y) are referenced by ROADMAP.md.

### FR-1 Portfolio dashboard — [CONFIRMED] "showing product readiness, risk distribution, data quality and launch blockers"

| ID | Requirement | Tag |
|---|---|---|
| FR-1.1 | Show KPI tiles: average readiness (0–100), count of Ready / At risk / Blocked products, open launch blockers (with total open issues), pending approvals (with actions in flight) | [IMPLEMENTED] |
| FR-1.2 | Show the Product Manager agent's assessment: overall status badge, headline, executive summary, decisions needed (with owner role), top blockers (linking to the issue), and up to 4 open questions | [IMPLEMENTED] |
| FR-1.3 | Chart: **products by launch month, stacked by readiness status** (blocked / at risk / ready) | [IMPLEMENTED] |
| FR-1.4 | Chart: **open issues by agent, stacked by severity** (critical / high / medium / low), horizontal bars. This is the risk distribution. | [IMPLEMENTED] |
| FR-1.5 | Chart: **data quality by dimension**: completeness, validity, consistency and evidence coverage in %, horizontal bars with value labels and a hover hint for each definition | [IMPLEMENTED] |
| FR-1.6 | Table: next 8 upcoming launches with launch date, days until launch, readiness bar and status | [IMPLEMENTED] |
| FR-1.7 | Table: open launch blockers by priority rank (top 8, then "view all" linking to Issues filtered to blockers) | [IMPLEMENTED] |
| FR-1.8 | Readiness on the dashboard is **live**: recomputed from current finding statuses, so resolving or dismissing a finding raises readiness without a re-run | [IMPLEMENTED] |
| FR-1.9 | Header shows dataset name, last assessed time and mode (Claude model, rules, or "Claude with rules fallback on some agents") | [IMPLEMENTED] |
| FR-1.10 | Empty states: no dataset → "Load sample dataset" CTA; dataset with no run → "Run assessment" CTA | [IMPLEMENTED] |

### FR-2 Product data workspace — [CONFIRMED] "supporting CSV upload and sample datasets"

| ID | Requirement | Tag |
|---|---|---|
| FR-2.1 | **Load sample dataset** in one click. The first load creates the sample dataset and makes it active. Loading it again reuses the existing sample dataset (no duplicate), makes it active and preserves its assessments, decisions and actions; the confirmation message says so. A fresh sample needs a reset of the local data. | [CONFIRMED] one-click load; reuse instead of a new copy [CONFIRMED by the owner 2026-12-14, IMPLEMENTED] |
| FR-2.2 | **CSV upload** creates a new dataset. Accepts four files: products (required), ERP records, suppliers, compliance evidence (optional). Optional dataset name. | [CONFIRMED] + [IMPLEMENTED] |
| FR-2.3 | Downloadable CSV templates for all four files (generated from the sample data) | [IMPLEMENTED] |
| FR-2.4 | Row-level validation: invalid rows are rejected with **row number and reason**; valid rows are imported; the dataset is created if at least one product row is valid | [IMPLEMENTED] |
| FR-2.5 | **Blank cells are stored as missing (null). Nothing is defaulted or inferred.** A cell containing only spaces counts as blank (fixed 2026-12-11; it previously became 0 in number fields). (Guardrail: no fabrication) | [IMPLEMENTED] |
| FR-2.6 | Duplicate SKU rows: the first is kept and later duplicates are rejected with their original row number | [IMPLEMENTED] |
| FR-2.7 | Limits: 2 MB per file, 500 products per dataset | [ASSUMPTION] |
| FR-2.8 | Counts for PIM products, ERP records, evidence documents and suppliers | [IMPLEMENTED] |
| FR-2.9 | Product table: search (SKU / name / brand), category filter chips, columns SKU, name, category, supplier, markets, launch, GTIN, weight, HS code, readiness. Missing values are highlighted as "missing". Click opens product detail. | [IMPLEMENTED] |
| FR-2.10 | Supplier master table (ID, name, country, risk tier, certifications; "none recorded" if empty) | [IMPLEMENTED] |
| FR-2.11 | Dataset list with switcher; the active dataset is also switchable from the global header | [IMPLEMENTED] |
| FR-2.12 | **Product detail page** (`/products/[sku]`): readiness and status; PIM vs ERP field comparison with differing values highlighted; compliance evidence per applicable demo rule (doc ID, issuer, dates, expiry highlighted if past, review status, "No document on file"); change history of applied changes; findings for the product | [IMPLEMENTED] |
| FR-2.13 | Anchors on the product page (`#pim`, `#erp`, `#evidence`) are the targets of evidence links from findings (traceability) | [IMPLEMENTED] |

### FR-3 Five specialised agents — [CONFIRMED]

| ID | Requirement | Tag |
|---|---|---|
| FR-3.1 | Agents: **Data Quality**, **Compliance**, **Integration**, **Risk and Prioritisation**, **Product Manager (orchestrator and synthesis)** | [CONFIRMED] |
| FR-3.2 | Each agent has a clearly defined **responsibility, input schema, output schema and boundaries** (full spec in AGENTS.md) | [CONFIRMED] |
| FR-3.3 | Agents use the **Claude API** | [CONFIRMED] |
| FR-3.4 | Each agent also has a deterministic **rules-mode** implementation, used when no API key is set, when the user picks rules mode, or as a fallback after a Claude failure | [IMPLEMENTED] |
| FR-3.5 | "Run assessment" is available from the dashboard and the Agents page. When a key is configured, the Agents page offers both "Run with Claude" and "Run in rules mode" (for comparison). | [IMPLEMENTED] |
| FR-3.6 | Only one running assessment per dataset (HTTP 409 otherwise). Runs older than 10 minutes are treated as stale. | [IMPLEMENTED] |

### FR-4 Structured agent outputs — [CONFIRMED] "findings, severity, evidence, confidence, recommendations and affected product IDs"

| ID | Requirement | Tag |
|---|---|---|
| FR-4.1 | Every finding has: `title`, `description`, `finding_type`, `severity`, `confidence` (0–1), `evidence[]` (≥1 source record ref, with optional field / observed value / note), `check_ids[]`, `affected_skus[]`, `recommendation { action_type, summary, proposed_change? }` | [CONFIRMED] fields + [IMPLEMENTED] shape |
| FR-4.2 | Outputs are schema-validated before persistence; invalid output is repaired once, then falls back to rules mode | [IMPLEMENTED] |

### FR-5 Agent activity dashboard — [CONFIRMED] "showing task execution and status"

| ID | Requirement | Tag |
|---|---|---|
| FR-5.1 | Pipeline view of the selected run: Phase A (three specialist cards in parallel) → Phase B (Risk) → Phase C (PM) | [IMPLEMENTED] |
| FR-5.2 | Per-agent card: status (queued / running / succeeded / fallback / failed), duration, mode used, attempts, input/output tokens, input summary, output summary, error message, and an expandable list of guardrail interventions | [IMPLEMENTED] |
| FR-5.3 | Run header: status, start time, duration, mode/model (with a fallback count), products analysed (+ skipped over cap), total tokens | [IMPLEMENTED] |
| FR-5.4 | **Live updates**: the page polls run status every 1.5 s while running and refreshes when the run completes | [IMPLEMENTED] |
| FR-5.5 | Run history (last 10): ID, start time, mode, status, duration, findings count, PM headline. Selecting a row shows that run's pipeline. | [IMPLEMENTED] |
| FR-5.6 | Agent registry: one card per agent with phase, responsibility, inputs, outputs and boundaries | [IMPLEMENTED] |
| FR-5.7 | Banner when no API key is configured, explaining rules mode | [IMPLEMENTED] |

### FR-6 Issues management — [CONFIRMED]

| ID | Requirement | Tag |
|---|---|---|
| FR-6.1 | Table of all findings from the latest completed run of the active dataset | [IMPLEMENTED] |
| FR-6.2 | Filters: free text (title, description, SKU), agent, severity, finding type, status (default "Open & in review"), "launch blockers only" | [IMPLEMENTED] |
| FR-6.3 | Sort: blockers first, then priority rank, then severity | [IMPLEMENTED] |
| FR-6.4 | Columns: rank, title + recommendation summary, severity, type, agent, products (first 2, then +n), confidence %, status | [IMPLEMENTED] |
| FR-6.5 | Detail side panel: badges (severity, type, agent, status, blocker + rank), description, type explanation and confidence, **evidence and traceability table** (system, linked record ID, field, observed value or "(empty / absent)", note), deterministic check IDs, affected product links, recommendation with its approval status and a link to review it, and guardrail interventions | [IMPLEMENTED] |
| FR-6.6 | Status changes: open → in_review → resolved / dismissed; reopen. Each change is audited with the actor. | [IMPLEMENTED] |
| FR-6.7 | Deep links: `/issues?finding=<id>` opens the panel; `/issues?blockers=1` pre-filters to blockers | [IMPLEMENTED] |

### FR-7 Human approval workflow — [CONFIRMED] "for recommendations"

| ID | Requirement | Tag |
|---|---|---|
| FR-7.1 | Every finding produces exactly one recommendation, created as `pending` | [IMPLEMENTED] |
| FR-7.2 | Tabs: Pending / Approved / Rejected, with counts. Filter chips by action type: data correction, request information, request evidence, investigate, block launch. | [IMPLEMENTED] |
| FR-7.3 | Card shows action type, severity, type, agent, blocker flag, finding title (link), summary and, for data corrections, a **diff**: `PIM · SKU · field: current → proposed, from <source_ref>` (linked) | [IMPLEMENTED] |
| FR-7.4 | **Approve** requires an owner (pre-filled by agent: Master data team / Compliance team / Data steward / Sourcing / Product lead) and accepts a due date (pre-filled: critical +3 days, high +7, else +14) and an optional note. It creates an **Action** and moves the finding to `in_review`. | [IMPLEMENTED] |
| FR-7.5 | **Reject** requires a reason (≥3 characters). The finding stays open. | [IMPLEMENTED] |
| FR-7.6 | A decision is final (409 on a second decision). The reviewer name, timestamp and note are stored and audited. | [IMPLEMENTED] |
| FR-7.7 | **Approval never changes product data by itself.** Changes are applied from the resulting action (FR-8.4). | [CONFIRMED] intent ("require human approval before changes to product records") + [IMPLEMENTED] two-step design |
| FR-7.8 | Reviewer identity comes from a demo "Acting as" field in the sidebar (default "Product Lead (demo)"), stored in localStorage | [IMPLEMENTED] / [ASSUMPTION] until auth exists |

### FR-8 Action tracking — [CONFIRMED] "with ownership and resolution status"

| ID | Requirement | Tag |
|---|---|---|
| FR-8.1 | KPI tiles: To do, In progress, Blocked, Done, Overdue | [IMPLEMENTED] |
| FR-8.2 | Table: action title (severity, link to issue), summary, resolution note, owner, due date (overdue highlighted), status selector, data change column | [IMPLEMENTED] |
| FR-8.3 | Status: todo → in_progress → blocked → done. **Closing requires a resolution note** (at least 3 characters after trimming; stored trimmed) and marks the linked finding `resolved`. | [IMPLEMENTED] |
| FR-8.4 | **Apply to PIM** button for actions with a proposed change. A confirmation dialog shows the diff, source and approver, explains that applying does not close the action, and offers two choices: **Apply only** updates the PIM record, sets `change_applied`, moves a `todo` action to `in_progress` and leaves it open for checking; **Apply and close** does the same and also closes the action (`done`) with a **required resolution note** (pre-filled with an editable suggestion; same rule as FR-8.3) and marks the linked finding `resolved`. The note is checked before anything is written. Both write a `field_updated` audit entry with before/after values, source and approver; Apply and close also writes an action audit entry with the status change and the note. An applied but unclosed action shows "action still open: close it when verified". | [IMPLEMENTED] (Apply and close added 2026-12-14) |
| FR-8.5 | Apply is refused if the recommendation is not approved (403), already applied (409), or the PIM value changed since the proposal (409, "re-run the assessment") | [IMPLEMENTED] |
| FR-8.6 | Audit trail panel: the last 25 events for the dataset (time, actor, entity, event, field diffs with before/after values and approver, action status changes such as `todo → done`, and notes: closure notes and rejection reasons). Covers approvals, rejections, finding status changes, field updates, action updates and carry-over relinks. | [IMPLEMENTED] (status changes, closure notes and rejections shown since 2026-12-14) |
| FR-8.7 | Filter chips: Open (default), All, todo, in progress, blocked, done | [IMPLEMENTED] |

### FR-9 Compliance rules (configurable) — [CONFIRMED] "treat compliance rules as configurable demonstration rules, not legal advice"

| ID | Requirement | Tag |
|---|---|---|
| FR-9.1 | Rules page listing every rule: name, ID, market, applies-to (categories / battery), required evidence, rationale, enabled toggle | [IMPLEMENTED] |
| FR-9.2 | A prominent disclaimer: demonstration only, not legal advice, not a complete or accurate statement of any regulation | [IMPLEMENTED] |
| FR-9.3 | Toggling a rule is audited and takes effect on the next run | [IMPLEMENTED] |
| FR-9.4 | Rule editing (create, edit conditions) | [PROPOSED] |

The default rule set is listed in AGENTS.md §4.3.

### FR-10 Global shell

| ID | Requirement | Tag |
|---|---|---|
| FR-10.1 | Dark left sidebar (desktop) or collapsible top bar (mobile). Nav: Portfolio, Data workspace, Agent activity, Issues (open count), Approvals (pending count), Actions, Compliance rules | [IMPLEMENTED] |
| FR-10.2 | Sticky header: dataset switcher; mode badge ("Claude · <model>" or "Rules mode (no API key)"); persistence badge ("Supabase" or "Local store") | [IMPLEMENTED] |
| FR-10.3 | Toast notifications for every mutation (success or error message from the API) | [IMPLEMENTED] |
| FR-10.4 | A not-found page for unknown SKUs or routes | [IMPLEMENTED] |

---

## 5. Guardrails (product-level requirements)

All are **[CONFIRMED]** requirements from the brief. The enforcement mechanism is **[IMPLEMENTED]** and detailed in ARCHITECTURE.md §7 and AGENTS.md §3.

| # | Guardrail | Product behaviour |
|---|---|---|
| GR-1 | **Never fabricate missing product information or compliance evidence** | Blank imports stay null. Agents may only cite existing records; quoted values are checked against the record. Proposed corrections must copy a value that already exists in another source record; otherwise the recommendation becomes "investigate" or "request information". Missing evidence is reported as missing, never assumed. |
| GR-2 | **Distinguish missing information, verified errors and potential risks** | A mandatory `finding_type` enum, shown as a distinct badge everywhere. `verified_error` requires a backing deterministic check. |
| GR-3 | **Traceability to source records for every finding** | Every finding has ≥1 evidence record ref; the UI links each ref to the source record view. Check IDs are shown. |
| GR-4 | **Human approval before changes to product records** | Two-step approve → apply flow; a single write path; audit with before/after. |
| GR-5 | **Compliance rules are configurable demonstration rules, not legal advice** | Rules stored as data with `demo: true`, a toggle UI, disclaimers in the UI, README and agent prompts. Agents are told not to cite real regulations as authority. |
| GR-6 | **Never expose API keys in frontend code** | Keys read only in server-only modules; never `NEXT_PUBLIC_`; verified absent from the client bundle. |
| GR-7 | **Synthetic product and supplier data only** | Bundled data is generated with fictional brands, suppliers and labs (labelled "(fictional)"); the upload dialog reminds users to use synthetic data. |

### 5.4 Finding type definitions (shown in UI tooltips)

| Type | Badge label | Definition |
|---|---|---|
| `missing_information` | Missing info | A required value or evidence record is absent |
| `verified_error` | Verified error | Proven wrong by a deterministic check |
| `potential_risk` | Potential risk | A plausible problem that needs human judgement |

### 5.5 Severity definitions — [IMPLEMENTED] rubric

| Severity | Meaning |
|---|---|
| critical | Will stop the launch or a market gate within the demo rules (expired mandatory evidence; missing mandatory evidence within 45 days of launch) |
| high | Blocks ordering, customs, retail listing or a market gate unless fixed (missing/invalid GTIN or HS code, missing evidence, PIM/ERP customs mismatch, no ERP record) |
| medium | Degrades operations or customer experience (missing description, weight issues, pending review, unsupported claims) |
| low | Housekeeping |

---

## 6. Key workflows

### WF-1 First-time evaluator (zero setup)
1. `npm install && npm run dev` → empty dashboard → **Load sample dataset**.
2. **Run assessment** → redirected to Agent activity; watch the pipeline progress live.
3. Dashboard shows the readiness KPIs, PM assessment, charts and blockers.
4. Open a blocker → see the evidence trail → follow a link to the product's PIM/ERP/evidence records.

### WF-2 Approve and apply a data correction
1. Approvals → a pending **data correction** (e.g. `PF-1006 weight_kg: (empty) → 1.24 from ERP:MAT-…`).
2. Approve with owner and due date → an Action is created; the finding moves to `in_review`.
3. Actions → **Apply to PIM** → the dialog shows before/after values, source and approver → choose:
   - **Apply only**: the PIM value changes; audit entry `field_updated` (before, after, source, approver); the action moves to `in_progress` and stays open. Later, close it from the status menu with a resolution note → the finding becomes `resolved`.
   - **Apply and close**: enter (or accept) a resolution note → the PIM value changes, the action is `done` and the finding becomes `resolved`; audit entries `field_updated` and an action update with the status change and the note.
4. Once the finding is resolved, dashboard readiness rises.

### WF-3 Reject a recommendation
Reject with a reason → the recommendation is `rejected`, the finding stays `open`, and the reason is audited.

### WF-4 Evidence request (no data change)
Approve a "request evidence" recommendation → action owner Compliance team → move to in progress → close with a note such as "Supplier provided renewed certificate DOC-xxxx".

### WF-5 Upload own data
Upload dialog → download templates → upload CSVs → see rejected rows with reasons → the new dataset becomes active → run an assessment.

### WF-6 Compare Claude vs rules
With a key configured, run both modes from the Agents page; compare run history (findings, headline) and per-agent guardrail interventions.

### WF-7 Change rules
Disable a rule (e.g. R-UK-UKCA) → re-run → the related evidence findings disappear; the toggle is audited.

---

## 7. Data requirements

- **[CONFIRMED]** Realistic, synthetic product and supplier data.
- **[IMPLEMENTED]** Bundled sample dataset "Spring 2027 Launch Portfolio": 34 products across 5 categories (Smart Home, Kitchen Appliances, Personal Care, Lighting, Power Tools), 5 fictional brands (Nordvolt, Kettlewise, Hearthly, Lumora, Torqline), 8 fictional suppliers (2 high risk), 33 ERP records (2 products missing, 1 orphan), 124 evidence documents. Launches run January–June 2027.
- **[IMPLEMENTED]** **60 deliberately injected defects**, recorded as ground truth in `data/sample-defects.json` (used by the evaluation tests). Catalogue: missing description ×4, missing weight ×2, missing HS code ×2, missing GTIN ×1, invalid GTIN checksum ×2, invalid GTIN format ×1, missing country of origin ×1, weight unit error (grams) ×1, zero dimension ×1, invalid HS code format ×1, waterproof claim without IP rating ×2, unknown supplier ×1, battery type missing ×2, PIM/ERP weight mismatch ×4, HS code mismatch ×3, country mismatch ×2, price mismatch ×1, ERP status blocked ×1, missing in ERP ×2, orphan ERP record ×1, evidence missing ×15, evidence pending review ×5, evidence expired ×2, evidence expiring before launch ×3. Note: one document (PF-1012 FOOD_CONTACT, DOC-7748) carries two of these planted defects at once (expired and pending review). By design the app reports only the higher-priority expired warning; see ARCHITECTURE §14.
- **[IMPLEMENTED]** The generator is seeded (deterministic) and also writes the CSV templates.
- Full field definitions: ARCHITECTURE.md §4.

---

## 8. Non-functional requirements

| Area | Requirement | Tag |
|---|---|---|
| Design | Professional enterprise SaaS look: neutral slate surfaces, single blue primary (#2a4fd6), dark sidebar (#0f1626), Geist font, tabular numerals for numbers | [CONFIRMED] style intent + [IMPLEMENTED] specifics |
| Accessibility | Status and severity colours always paired with an icon and text label; charts have legends and tooltips; focus rings; keyboard-operable Radix primitives | [IMPLEMENTED] |
| Responsive | Usable from 390 px (mobile) to 1440 px+; collapsible nav; tables scroll horizontally | [CONFIRMED] |
| Performance | A rules-mode run takes < 1 s on the sample. A Claude run is expected in tens of seconds (not yet measured). Pages are server-rendered on demand. | [IMPLEMENTED] / [ASSUMPTION] for Claude timing |
| Reliability | A Claude failure never fails the run: per-agent fallback; the run is marked `completed_with_errors` | [IMPLEMENTED] |
| Security | No secrets in client code; service-role DB key server-side only; inputs validated with zod on every API route; RLS enabled on Supabase tables | [IMPLEMENTED] |
| Auditability | Every mutation (dataset creation, run completion, finding status, approval/rejection, action update, field change, rule toggle) is written to `audit_log` with an actor | [IMPLEMENTED] |
| Explainability | README + ARCHITECTURE explain decisions; the agent registry is visible in the UI | [CONFIRMED] |
| Setup | Works with no env vars (rules mode + local store) | [IMPLEMENTED] |

---

## 9. Success criteria (portfolio)

| Criterion | Measure | Tag |
|---|---|---|
| An evaluator can complete WF-1 and WF-2 in under 5 minutes without reading code | Manual walkthrough | [ASSUMPTION] |
| Deterministic pre-checks detect all injected defects | Original target: 60/60 on the sample. Verified 2026-12-10 with strict matching: 59/59 independently detectable defects + 1 documented exception (PF-1012 pending review, superseded by its expired warning; ARCHITECTURE §14) | [IMPLEMENTED] |
| Guardrail tests pass | 12/12 (currently met) | [IMPLEMENTED] |
| A Claude run completes with all agents `succeeded` (no fallback) on the sample | **Not yet verified with a live key** | Open |
| Claude-mode findings cover 100% of signals (coverage guard adds 0 findings) | To measure | [PROPOSED] |
| Rules-mode findings match the planted defects (offline baseline, `npm run eval:rules`) | 2026-12-11, date fixed at 2026-12-10: 59/59 detected + 1 documented exception; 59/60 findings matched, 1 reviewed extra, 0 unexplained. Deterministic rules on synthetic data only; says nothing about Claude mode (ROADMAP M3.3 part 1) | [IMPLEMENTED] |

---

## 10. Open questions for the product owner

| # | Question | Current default |
|---|---|---|
| Q1 | Which Claude model should be the default (quality vs cost vs speed)? | `claude-sonnet-5-5`, configurable via `ANTHROPIC_MODEL` [ASSUMPTION] |
| Q2 | Should approvals support **bulk approve** for low-risk data corrections? (A trade-off between speed and the human-gate story.) | Not supported [IMPLEMENTED] |
| Q3 | Should finding status carry over between runs (matched by `check_id`)? | **Yes** [CONFIRMED by the owner 2026-12-13, IMPLEMENTED]: approvals, rejections, dismissed/resolved/in-review statuses and action links carry over to the matching finding in the next run; history is kept (ARCHITECTURE §5.5). Previously: each run created fresh findings |
| Q4 | Are the severity penalty weights and "ready" threshold (80) right? | See ARCHITECTURE.md §6 [ASSUMPTION] |
| Q5 | Should the system-of-record config (ERP masters HS code, country, price) be editable in the UI? | Code constant [ASSUMPTION] |
| Q6 | Is deployment a target (e.g. Vercel + Supabase with a public demo URL)? | Local-first [ASSUMPTION] |
| Q7 | Should there be a guided demo tour / "story mode" for evaluators? | Not built [PROPOSED] |
| Q8 | A compliance document that is still **pending review** *and* **expires before launch**: should it also raise a pending-review warning, and should it count as covered? (Found during M2.8 test preparation, item C5.) | **Unresolved.** Current behaviour: only "expires before launch" is reported and the document counts as covered (AGENTS.md §2.4). A pending document that has already expired reports only "expired" (the PF-1012 exception) [IMPLEMENTED, not yet confirmed as intended] |
