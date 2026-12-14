import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AgentBadge, ReadinessBadge, SeverityBadge, StatusBadge, TypeBadge } from "@/components/badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getStore } from "@/lib/db/store";
import { getActiveDataset, getLatestCompletedRun } from "@/lib/queries";
import { EVIDENCE_LABELS, ruleApplies } from "@/lib/rules";
import { scoreProducts } from "@/lib/scoring";
import { referenceDate } from "@/lib/reference-date";
import { formatDate, formatDateTime } from "@/lib/utils";

const FIELDS: [string, string][] = [["name", "Name"], ["category", "Category"], ["brand", "Brand"], ["supplier_id", "Supplier"], ["lifecycle_stage", "Lifecycle"], ["target_launch_date", "Launch date"], ["target_markets", "Markets"], ["gtin", "GTIN"], ["description", "Description"], ["weight_kg", "Weight (kg)"], ["length_cm", "Length (cm)"], ["width_cm", "Width (cm)"], ["height_cm", "Height (cm)"], ["country_of_origin", "Country of origin"], ["hs_code", "HS code"], ["contains_battery", "Contains battery"], ["battery_type", "Battery type"], ["ip_rating", "IP rating"], ["materials", "Materials"], ["list_price_eur", "List price (EUR)"]];
const COMPARED = new Set(["weight_kg", "hs_code", "country_of_origin", "list_price_eur"]);
const show = (v: unknown) => (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) ? null : Array.isArray(v) ? v.join(", ") : String(v));

export default async function ProductPage({ params }: { params: Promise<{ sku: string }> }) {
  const { sku } = await params;
  const { active } = await getActiveDataset();
  if (!active) notFound();
  const store = getStore();
  const product = (await store.list("products", { dataset_id: active.id, sku }))[0];
  if (!product) notFound();
  const [erp, evidence, rules, run, audit] = await Promise.all([
    store.list("erp_records", { dataset_id: active.id, sku }),
    store.list("compliance_evidence", { dataset_id: active.id, sku }),
    store.list("compliance_rules"),
    getLatestCompletedRun(active.id),
    store.list("audit_log", { entity: "product", entity_id: product.id }, { orderBy: "at", ascending: false }),
  ]);
  const e = erp[0];
  const findings = run ? (await store.list("findings", { run_id: run.id })).filter((f) => f.affected_skus.includes(sku)) : [];
  const score = run ? scoreProducts([sku], findings)[0] : null;
  const applicable = rules.filter((r) => ruleApplies(r, product));

  return (
    <>
      <Link href="/data" className="text-muted-foreground mb-3 inline-flex items-center gap-1 text-sm hover:underline"><ArrowLeft className="size-3.5" />Data workspace</Link>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><div className="text-muted-foreground font-mono text-xs">{sku}</div><h1 className="text-xl font-semibold">{product.name}</h1><p className="text-muted-foreground text-sm">{product.category} · {product.brand} · launch {formatDate(product.target_launch_date)}</p></div>
        {score && <div className="flex items-center gap-3"><ReadinessBadge status={score.status} /><div className="text-right"><div className="tabular text-2xl font-semibold">{score.readiness}<span className="text-muted-foreground text-sm font-normal">/100</span></div><div className="text-muted-foreground text-xs">readiness</div></div></div>}
      </div>

      <div className="grid gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-3" id="pim">
          <CardHeader><CardTitle className="text-sm">PIM vs ERP</CardTitle><CardDescription>{e ? <>ERP material <span className="font-mono" id="erp">{e.erp_material_id}</span> · status {e.erp_status ?? "—"}</> : <span id="erp">No ERP record for this SKU</span>}</CardDescription></CardHeader>
          <CardContent className="px-2">
            <Table>
              <TableHeader><TableRow><TableHead>Field</TableHead><TableHead>PIM</TableHead><TableHead>ERP</TableHead></TableRow></TableHeader>
              <TableBody>
                {FIELDS.map(([k, label]) => {
                  const pv = show((product as unknown as Record<string, unknown>)[k]);
                  const ev = COMPARED.has(k) && e ? show((e as unknown as Record<string, unknown>)[k]) : undefined;
                  const differs = ev !== undefined && pv !== null && ev !== null && (Number.isFinite(Number(pv)) ? Math.abs(Number(pv) - Number(ev)) > 1e-9 : pv.toUpperCase() !== ev.toUpperCase());
                  return (
                    <TableRow key={k} className={differs ? "bg-amber-50/70" : ""}>
                      <TableCell className="text-muted-foreground w-40 text-xs">{label}</TableCell>
                      <TableCell className="text-sm">{pv ?? <span className="rounded bg-amber-50 px-1 text-xs text-amber-800 italic">missing</span>}</TableCell>
                      <TableCell className="text-sm">{ev === undefined ? <span className="text-muted-foreground text-xs">—</span> : ev ?? <span className="text-muted-foreground text-xs italic">empty</span>}{differs && <span className="ml-1.5 text-xs font-medium text-amber-800">differs</span>}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-5 xl:col-span-2">
          <Card id="evidence">
            <CardHeader><CardTitle className="text-sm">Compliance evidence</CardTitle><CardDescription>Against {applicable.length} applicable demo rules (not legal advice)</CardDescription></CardHeader>
            <CardContent className="space-y-2">
              {applicable.map((r) => {
                const docs = evidence.filter((d) => d.evidence_type === r.required_evidence_type);
                return (
                  <div key={r.id} className="rounded-lg border p-2.5 text-sm">
                    <div className="flex items-center justify-between gap-2"><span className="font-medium">{EVIDENCE_LABELS[r.required_evidence_type] ?? r.required_evidence_type}</span><span className="text-muted-foreground font-mono text-xs">{r.rule_id}</span></div>
                    {docs.length ? docs.map((d) => (
                      <div key={d.id} className="text-muted-foreground mt-1 text-xs"><span className="text-foreground font-mono">{d.doc_id}</span> · {d.issuer ?? "unknown issuer"} · issued {formatDate(d.issued_date)} · {d.expiry_date ? <span className={d.expiry_date < referenceDate(active) ? "font-medium text-[#b42324]" : ""}>expires {formatDate(d.expiry_date)}</span> : "no expiry"} · {d.review_status === "approved" ? "approved" : <span className="text-amber-800">{d.review_status ?? "unreviewed"}</span>}</div>
                    )) : <div className="mt-1 text-xs font-medium text-[#b42324]">No document on file</div>}
                  </div>
                );
              })}
              {!applicable.length && <p className="text-muted-foreground text-sm">No demo rules apply (check target markets).</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Change history</CardTitle></CardHeader>
            <CardContent>{audit.length ? <ul className="space-y-1.5 text-xs">{audit.map((a) => <li key={a.id}><span className="text-muted-foreground">{formatDateTime(a.at)}</span> · {a.actor}: <span className="font-mono">{String(a.detail.field)}</span> {String(a.detail.before ?? "(empty)")} → {String(a.detail.after)}</li>)}</ul> : <p className="text-muted-foreground text-sm">No approved changes applied.</p>}</CardContent>
          </Card>
        </div>
      </div>

      <Card className="mt-5">
        <CardHeader><CardTitle className="text-sm">Findings for this product</CardTitle><CardDescription>{run ? "From the latest assessment" : "Run an assessment to see findings"}</CardDescription></CardHeader>
        <CardContent className="px-2">
          <Table>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Severity</TableHead><TableHead>Type</TableHead><TableHead>Agent</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {findings.map((f) => <TableRow key={f.id}><TableCell><Link href={`/issues?finding=${f.id}`} className="text-sm font-medium hover:underline">{f.title}</Link><div className="text-muted-foreground text-xs">{f.recommendation}</div></TableCell><TableCell><SeverityBadge severity={f.severity} /></TableCell><TableCell><TypeBadge type={f.finding_type} /></TableCell><TableCell><AgentBadge agent={f.agent} /></TableCell><TableCell><StatusBadge status={f.status} /></TableCell></TableRow>)}
              {!findings.length && <TableRow><TableCell colSpan={5} className="text-muted-foreground py-6 text-center text-sm">No findings.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}
