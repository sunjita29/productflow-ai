import type { Action, Finding, ProposedChange, Recommendation, RiskOutput } from "@/lib/types";

/** Findings that still need attention. Dismissed and resolved findings stay in the data but are not open. */
export const isActiveStatus = (s: Finding["status"]) => s === "open" || s === "in_review";

/**
 * The view the scores and the Product Manager synthesis are built from (step 3 fix):
 * only open and in-review findings, and the risk ranking restricted to them.
 * The full detection results (all findings, the full ranking) are stored unchanged.
 */
export function activeForSynthesis<T extends { id: string }>(findings: T[], statuses: Pick<Finding, "id" | "status">[], risk: RiskOutput) {
  const status = new Map(statuses.map((r) => [r.id, r.status]));
  const of = (id: string) => status.get(id) ?? "open";
  const active = findings.filter((f) => isActiveStatus(of(f.id)));
  const ids = new Set(active.map((f) => f.id));
  return {
    active,
    activeIds: ids,
    risk: { ...risk, ranking: risk.ranking.filter((r) => ids.has(r.finding_id)) },
    excluded: { dismissed: findings.filter((f) => of(f.id) === "dismissed").length, resolved: findings.filter((f) => of(f.id) === "resolved").length },
  };
}

/**
 * Review carry-over between assessments (ROADMAP M3.2, portfolio step 3).
 *
 * When a dataset is assessed again, each new finding is matched to the finding
 * from the previous completed run with the same agent and the same set of
 * check_ids. For a match:
 *  - an approval or rejection is copied to the new recommendation, but only if
 *    the recommendation is the same (same action type and the same proposed
 *    change, including the current value it would replace);
 *  - the finding's status (dismissed, resolved, in review) is copied;
 *  - actions created from a carried approval are re-linked to the new finding
 *    and recommendation, so closing or applying them acts on the current run.
 *
 * Nothing is deleted or created: previous findings, recommendations and their
 * history stay as they were, and the new run keeps exactly its own findings and
 * recommendations. Findings without check_ids match only on the same agent,
 * exact title and affected SKUs; keys that occur more than once in either run
 * are never matched.
 *
 * Pure: no store, no network, no clock.
 */

export interface CarryLink {
  from_finding_id: string;
  to_finding_id: string;
  status: Finding["status"];
  decision: "approved" | "rejected" | null;
}

export interface ActionRelink {
  action_id: string;
  from_finding_id: string;
  to_finding_id: string;
  from_recommendation_id: string;
  to_recommendation_id: string;
}

export interface CarryResult {
  findings: Finding[];
  recommendations: Recommendation[];
  /** Matched findings for which a status or a decision was carried. */
  links: CarryLink[];
  matched: number;
  actionRelinks: ActionRelink[];
  /** Previous findings with no match in the new run (left untouched). */
  unmatchedPrevious: string[];
  /** Keys that occur more than once in either run; skipped rather than guessed. */
  ambiguousKeys: string[];
}

/**
 * The match key: agent plus the sorted, de-duplicated check_ids.
 * A finding without check_ids (e.g. the risk agent's supplier risks) falls back to
 * agent + exact title + the same set of affected SKUs (ROADMAP M3.1). Null if it has neither.
 */
export function findingKey(f: Pick<Finding, "agent" | "check_ids" | "title" | "affected_skus">): string | null {
  const ids = [...new Set(f.check_ids)].sort();
  if (ids.length) return `${f.agent}|${ids.join(",")}`;
  const skus = [...new Set(f.affected_skus)].sort();
  return f.title.trim() && skus.length ? `${f.agent}|title:${f.title.trim()}|${skus.join(",")}` : null;
}

const proposal = (pc: ProposedChange | null) =>
  pc ? JSON.stringify([pc.system, pc.sku, pc.field, pc.current_value, pc.proposed_value, pc.source_ref]) : null;

/** A decision only carries over if it was about the same recommendation. */
export function sameRecommendation(a: Recommendation, b: Recommendation): boolean {
  return a.action_type === b.action_type && proposal(a.proposed_change) === proposal(b.proposed_change);
}

function byKey(findings: Finding[]) {
  const m = new Map<string, Finding[]>();
  for (const f of findings) {
    const k = findingKey(f);
    if (k) m.set(k, [...(m.get(k) ?? []), f]);
  }
  return m;
}

export function carryForward(
  previous: { findings: Finding[]; recommendations: Recommendation[]; actions: Action[] },
  next: { findings: Finding[]; recommendations: Recommendation[] },
): CarryResult {
  const prevByKey = byKey(previous.findings);
  const nextByKey = byKey(next.findings);
  const prevRec = new Map(previous.recommendations.map((r) => [r.finding_id, r]));
  const nextRec = new Map(next.recommendations.map((r) => [r.finding_id, r]));

  const ambiguousKeys = [...new Set([...prevByKey.keys()].filter((k) => nextByKey.has(k) && (prevByKey.get(k)!.length > 1 || nextByKey.get(k)!.length > 1)))].sort();
  const ambiguous = new Set(ambiguousKeys);

  const findingPatch = new Map<string, Finding["status"]>();
  const recPatch = new Map<string, Pick<Recommendation, "status" | "reviewer" | "review_note" | "reviewed_at">>();
  const links: CarryLink[] = [];
  const actionRelinks: ActionRelink[] = [];
  const matchedPrev = new Set<string>();
  let matched = 0;

  for (const [key, [nf]] of nextByKey) {
    if (ambiguous.has(key) || !prevByKey.has(key)) continue;
    const [pf] = prevByKey.get(key)!;
    matched++;
    matchedPrev.add(pf.id);
    const pr = prevRec.get(pf.id);
    const nr = nextRec.get(nf.id);

    const decided = pr && pr.status !== "pending" ? pr : null;
    const carryDecision = !!(decided && nr && sameRecommendation(decided, nr));
    if (carryDecision) recPatch.set(nr!.id, { status: decided!.status, reviewer: decided!.reviewer, review_note: decided!.review_note, reviewed_at: decided!.reviewed_at });

    // "In review" from an approval only carries when the approval carries; otherwise the new proposal needs a fresh decision.
    let status = pf.status;
    if (status === "in_review" && decided?.status === "approved" && !carryDecision) status = "open";
    if (status !== nf.status) findingPatch.set(nf.id, status);

    if (carryDecision || status !== "open") links.push({ from_finding_id: pf.id, to_finding_id: nf.id, status, decision: carryDecision ? decided!.status as "approved" | "rejected" : null });

    if (carryDecision && decided!.status === "approved") {
      for (const a of previous.actions) {
        if (a.recommendation_id === decided!.id && a.finding_id === pf.id) {
          actionRelinks.push({ action_id: a.id, from_finding_id: pf.id, to_finding_id: nf.id, from_recommendation_id: decided!.id, to_recommendation_id: nr!.id });
        }
      }
    }
  }

  return {
    findings: next.findings.map((f) => (findingPatch.has(f.id) ? { ...f, status: findingPatch.get(f.id)! } : f)),
    recommendations: next.recommendations.map((r) => (recPatch.has(r.id) ? { ...r, ...recPatch.get(r.id)! } : r)),
    links,
    matched,
    actionRelinks,
    unmatchedPrevious: previous.findings.filter((f) => !matchedPrev.has(f.id)).map((f) => f.id),
    ambiguousKeys,
  };
}
