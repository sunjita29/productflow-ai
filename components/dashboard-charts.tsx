"use client";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Status palette (dataviz reference instance). Status colors always ship with a text label.
export const STATUS_COLORS = { blocked: "#dc3c3d", at_risk: "#fbb315", ready: "#0aac23" } as const;
export const SEV_COLORS = { critical: "#dc3c3d", high: "#f18a59", medium: "#fbb315", low: "#b8c2d1" } as const;
const INK2 = "#666666", GRID = "#e7e7e7";

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#666]">
      {items.map((i) => <span key={i.label} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: i.color }} />{i.label}</span>)}
    </div>
  );
}

function TooltipBox({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string; dataKey: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((p) => p.value);
  return (
    <div className="rounded-md border bg-white px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-medium text-[#191919]">{label}</div>
      {rows.map((p) => <div key={p.dataKey} className="flex items-center gap-2 text-[#191919]"><span className="size-2 rounded-sm" style={{ background: p.color }} /><span className="flex-1 text-[#666]">{p.name}</span><span className="tabular font-medium">{p.value}</span></div>)}
      {rows.length > 1 && <div className="mt-1 border-t pt-1 text-right text-[#666]">Total <span className="tabular font-medium text-[#191919]">{rows.reduce((s, p) => s + p.value, 0)}</span></div>}
    </div>
  );
}

const axis = { tick: { fill: INK2, fontSize: 11 }, tickLine: false, axisLine: false } as const;

export function LaunchesByMonthChart({ data }: { data: { month: string; blocked: number; at_risk: number; ready: number }[] }) {
  return (
    <div>
      <Legend items={[{ label: "Blocked", color: STATUS_COLORS.blocked }, { label: "At risk", color: STATUS_COLORS.at_risk }, { label: "Ready", color: STATUS_COLORS.ready }]} />
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="month" {...axis} />
          <YAxis allowDecimals={false} {...axis} />
          <Tooltip content={<TooltipBox />} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
          <Bar dataKey="blocked" name="Blocked" stackId="s" fill={STATUS_COLORS.blocked} stroke="#fff" strokeWidth={2} />
          <Bar dataKey="at_risk" name="At risk" stackId="s" fill={STATUS_COLORS.at_risk} stroke="#fff" strokeWidth={2} />
          <Bar dataKey="ready" name="Ready" stackId="s" fill={STATUS_COLORS.ready} stroke="#fff" strokeWidth={2} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FindingsByAgentChart({ data }: { data: { agent: string; critical: number; high: number; medium: number; low: number }[] }) {
  return (
    <div>
      <Legend items={(["critical", "high", "medium", "low"] as const).map((s) => ({ label: s[0].toUpperCase() + s.slice(1), color: SEV_COLORS[s] }))} />
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }} barCategoryGap="26%">
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" allowDecimals={false} {...axis} />
          <YAxis type="category" dataKey="agent" width={104} {...axis} />
          <Tooltip content={<TooltipBox />} cursor={{ fill: "rgba(0,0,0,0.04)" }} />
          {(["critical", "high", "medium", "low"] as const).map((s, i, arr) => (
            <Bar key={s} dataKey={s} name={s[0].toUpperCase() + s.slice(1)} stackId="s" fill={SEV_COLORS[s]} stroke="#fff" strokeWidth={2} radius={i === arr.length - 1 ? [0, 4, 4, 0] : 0} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function QualityChart({ data }: { data: { dimension: string; value: number; hint: string }[] }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 44, left: 8, bottom: 0 }} barCategoryGap="34%">
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} unit="%" {...axis} />
        <YAxis type="category" dataKey="dimension" width={120} {...axis} />
        <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={({ active, payload }) => active && payload?.length ? (
          <div className="max-w-56 rounded-md border bg-white px-3 py-2 text-xs shadow-md"><div className="font-medium">{(payload[0].payload as { dimension: string }).dimension}: <span className="tabular">{payload[0].value}%</span></div><div className="mt-0.5 text-[#666]">{(payload[0].payload as { hint: string }).hint}</div></div>
        ) : null} />
        <Bar dataKey="value" fill="#257de0" radius={[0, 4, 4, 0]}>
          <LabelList dataKey="value" position="right" formatter={(v) => `${v}%`} style={{ fill: "#191919", fontSize: 11, fontVariantNumeric: "tabular-nums" }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
