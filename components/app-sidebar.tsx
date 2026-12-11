"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Bot, CheckSquare, Database, LayoutDashboard, ListChecks, Menu, Scale, TriangleAlert, Workflow, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReviewer } from "@/lib/client";

const NAV = [
  { href: "/", label: "Portfolio", icon: LayoutDashboard },
  { href: "/data", label: "Data workspace", icon: Database },
  { href: "/agents", label: "Agent activity", icon: Bot },
  { href: "/issues", label: "Issues", icon: TriangleAlert },
  { href: "/approvals", label: "Approvals", icon: CheckSquare },
  { href: "/actions", label: "Actions", icon: ListChecks },
  { href: "/rules", label: "Compliance rules", icon: Scale },
];

export function AppSidebar({ counts }: { counts: { pending: number; openIssues: number } }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [reviewer, setReviewer] = useReviewer();
  const nav = (
    <nav className="flex flex-col gap-0.5">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        const badge = n.href === "/approvals" ? counts.pending : n.href === "/issues" ? counts.openIssues : 0;
        return (
          <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors", active ? "bg-sidebar-accent text-white" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white")}>
            <n.icon className="size-4" />
            <span className="flex-1">{n.label}</span>
            {badge > 0 && <span className="tabular rounded bg-white/10 px-1.5 text-[11px] text-white/80">{badge}</span>}
          </Link>
        );
      })}
    </nav>
  );
  const brand = (
    <div className="flex items-center gap-2 px-1">
      <div className="flex size-7 items-center justify-center rounded-md bg-[#2a4fd6]"><Workflow className="size-4 text-white" /></div>
      <div>
        <div className="text-sm font-semibold text-white">ProductFlow AI</div>
        <div className="text-sidebar-muted text-[11px]">Launch readiness</div>
      </div>
    </div>
  );
  const footer = (
    <div className="mt-auto border-t border-white/10 pt-3">
      <label className="text-sidebar-muted px-1 text-[11px] uppercase tracking-wide">Acting as</label>
      <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} className="mt-1 w-full rounded-md border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-white outline-none focus:border-white/30" aria-label="Reviewer name" />
      <p className="text-sidebar-muted mt-2 px-1 text-[10px] leading-snug">Demo identity recorded on approvals and in the audit log. Synthetic data only.</p>
    </div>
  );
  return (
    <>
      <aside className="bg-sidebar text-sidebar-foreground fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-6 p-4 lg:flex">{brand}{nav}{footer}</aside>
      <div className="bg-sidebar sticky top-0 z-30 flex items-center justify-between px-4 py-3 lg:hidden">
        {brand}
        <button onClick={() => setOpen(!open)} className="text-white" aria-label="Toggle navigation">{open ? <X /> : <Menu />}</button>
      </div>
      {open && <div className="bg-sidebar fixed inset-x-0 top-[52px] z-30 flex flex-col gap-4 p-4 lg:hidden">{nav}{footer}</div>}
    </>
  );
}
