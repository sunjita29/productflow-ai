import { AlertOctagon, AlertTriangle, CheckCircle2, CircleDashed, HelpCircle, Info, ShieldAlert, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FindingType, Severity } from "@/lib/types";
import { AGENTS } from "@/lib/agents/registry";
import type { AgentName } from "@/lib/types";

const base = "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap";

const SEV: Record<Severity, { cls: string; icon: typeof AlertOctagon }> = {
  critical: { cls: "border-[#dc3c3d]/30 bg-[#dc3c3d]/10 text-[#a3201f]", icon: AlertOctagon },
  high: { cls: "border-[#f18a59]/40 bg-[#f18a59]/12 text-[#9a3d0e]", icon: AlertTriangle },
  medium: { cls: "border-[#fbb315]/50 bg-[#fbb315]/15 text-[#7a5300]", icon: Info },
  low: { cls: "border-slate-300 bg-slate-100 text-slate-600", icon: Info },
};
export function SeverityBadge({ severity, className }: { severity: Severity; className?: string }) {
  const s = SEV[severity];
  return <span className={cn(base, s.cls, className)}><s.icon className="size-3" />{severity[0].toUpperCase() + severity.slice(1)}</span>;
}

const TYPE: Record<FindingType, { label: string; cls: string; icon: typeof HelpCircle; hint: string }> = {
  missing_information: { label: "Missing info", cls: "border-slate-300 bg-white text-slate-700 border-dashed", icon: HelpCircle, hint: "A required value or evidence record is absent" },
  verified_error: { label: "Verified error", cls: "border-slate-800 bg-slate-800 text-white", icon: XCircle, hint: "Proven by a deterministic check" },
  potential_risk: { label: "Potential risk", cls: "border-violet-300 bg-violet-50 text-violet-800", icon: ShieldAlert, hint: "Needs human judgement" },
};
export function TypeBadge({ type, className }: { type: FindingType; className?: string }) {
  const t = TYPE[type];
  return <span title={t.hint} className={cn(base, t.cls, className)}><t.icon className="size-3" />{t.label}</span>;
}
export const TYPE_HINTS = TYPE;

const READY: Record<"ready" | "at_risk" | "blocked", { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  ready: { label: "Ready", cls: "border-[#0aac23]/30 bg-[#0aac23]/10 text-[#06701a]", icon: CheckCircle2 },
  at_risk: { label: "At risk", cls: "border-[#fbb315]/50 bg-[#fbb315]/15 text-[#7a5300]", icon: AlertTriangle },
  blocked: { label: "Blocked", cls: "border-[#dc3c3d]/30 bg-[#dc3c3d]/10 text-[#a3201f]", icon: AlertOctagon },
};
export function ReadinessBadge({ status, className }: { status: "ready" | "at_risk" | "blocked"; className?: string }) {
  const r = READY[status];
  return <span className={cn(base, r.cls, className)}><r.icon className="size-3" />{r.label}</span>;
}

const WORKFLOW: Record<string, string> = {
  open: "border-slate-300 bg-white text-slate-700", in_review: "border-blue-200 bg-blue-50 text-blue-800", resolved: "border-[#0aac23]/30 bg-[#0aac23]/10 text-[#06701a]", dismissed: "border-slate-200 bg-slate-100 text-slate-500",
  pending: "border-amber-200 bg-amber-50 text-amber-800", approved: "border-[#0aac23]/30 bg-[#0aac23]/10 text-[#06701a]", rejected: "border-slate-200 bg-slate-100 text-slate-500",
  todo: "border-slate-300 bg-white text-slate-700", in_progress: "border-blue-200 bg-blue-50 text-blue-800", blocked: "border-[#dc3c3d]/30 bg-[#dc3c3d]/10 text-[#a3201f]", done: "border-[#0aac23]/30 bg-[#0aac23]/10 text-[#06701a]",
  queued: "border-slate-200 bg-slate-50 text-slate-500", running: "border-blue-200 bg-blue-50 text-blue-800", succeeded: "border-[#0aac23]/30 bg-[#0aac23]/10 text-[#06701a]", fallback: "border-amber-200 bg-amber-50 text-amber-800", failed: "border-[#dc3c3d]/30 bg-[#dc3c3d]/10 text-[#a3201f]",
  completed: "border-[#0aac23]/30 bg-[#0aac23]/10 text-[#06701a]", completed_with_errors: "border-amber-200 bg-amber-50 text-amber-800",
};
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return <span className={cn(base, WORKFLOW[status] ?? WORKFLOW.open, className)}>{status === "running" && <CircleDashed className="size-3 animate-spin" />}{status.replace(/_/g, " ")}</span>;
}

export const AGENT_DOT: Record<AgentName, string> = { data_quality: "#257de0", compliance: "#f47230", integration: "#00b894", risk: "#6a4ce2", product_manager: "#191919" };
export function AgentBadge({ agent, className }: { agent: AgentName; className?: string }) {
  return <span className={cn(base, "border-border bg-card text-foreground", className)}><span className="size-2 rounded-full" style={{ background: AGENT_DOT[agent] }} />{AGENTS[agent].short}</span>;
}
