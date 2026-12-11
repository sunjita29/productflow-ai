"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { api } from "@/lib/client";
import type { Dataset, Product, ProductScore, Supplier } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { ReadinessBadge } from "./badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const missing = <span className="rounded bg-amber-50 px-1 text-xs text-amber-800 italic">missing</span>;

export function DataWorkspace({ datasets, activeId, products, counts, suppliers, scores }: { datasets: Dataset[]; activeId: string; products: Product[]; counts: { erp: number; evidence: number; suppliers: number }; suppliers: Supplier[]; scores: ProductScore[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const sBy = useMemo(() => new Map(scores.map((s) => [s.sku, s])), [scores]);
  const cats = [...new Set(products.map((p) => p.category).filter(Boolean))] as string[];
  const rows = products.filter((p) => (cat === "all" || p.category === cat) && (!q || `${p.sku} ${p.name} ${p.brand}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <>
      <div className="grid gap-3 md:grid-cols-4">
        {[["PIM products", products.length], ["ERP records", counts.erp], ["Evidence documents", counts.evidence], ["Suppliers", counts.suppliers]].map(([l, v]) => (
          <div key={l} className="bg-card rounded-xl border p-4 shadow-xs"><div className="text-muted-foreground text-xs font-medium uppercase tracking-wide">{l}</div><div className="tabular mt-1 text-2xl font-semibold">{v}</div></div>
        ))}
      </div>

      <Card className="mt-5">
        <CardHeader><CardTitle className="text-sm">Products</CardTitle><CardDescription>Select a product to see its PIM, ERP and evidence records side by side with its findings.</CardDescription></CardHeader>
        <CardContent>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative"><Search className="text-muted-foreground absolute top-2 left-2.5 size-4" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU, name, brand…" className="h-8 w-60 pl-8 text-xs" /></div>
            {["all", ...cats].map((c) => <button key={c} onClick={() => setCat(c)} className={`rounded-full border px-2.5 py-1 text-xs ${cat === c ? "border-primary bg-accent text-accent-foreground" : "bg-card text-muted-foreground"}`}>{c === "all" ? "All categories" : c}</button>)}
          </div>
          <div className="-mx-5">
            <Table>
              <TableHeader><TableRow><TableHead>SKU</TableHead><TableHead>Product</TableHead><TableHead>Category</TableHead><TableHead>Supplier</TableHead><TableHead>Markets</TableHead><TableHead>Launch</TableHead><TableHead>GTIN</TableHead><TableHead className="text-right">Weight</TableHead><TableHead>HS code</TableHead><TableHead>Readiness</TableHead></TableRow></TableHeader>
              <TableBody>
                {rows.map((p) => { const s = sBy.get(p.sku); return (
                  <TableRow key={p.id} className="cursor-pointer" onClick={() => router.push(`/products/${p.sku}`)}>
                    <TableCell className="font-mono text-xs"><Link href={`/products/${p.sku}`} className="hover:underline">{p.sku}</Link></TableCell>
                    <TableCell className="max-w-[240px] truncate text-sm font-medium">{p.name}</TableCell>
                    <TableCell className="text-sm">{p.category ?? missing}</TableCell>
                    <TableCell className="font-mono text-xs">{p.supplier_id ?? missing}</TableCell>
                    <TableCell className="text-xs">{p.target_markets.join(", ") || missing}</TableCell>
                    <TableCell className="tabular text-xs">{p.target_launch_date ? formatDate(p.target_launch_date) : missing}</TableCell>
                    <TableCell className="font-mono text-xs">{p.gtin ?? missing}</TableCell>
                    <TableCell className="tabular text-right text-xs">{p.weight_kg ?? missing}</TableCell>
                    <TableCell className="font-mono text-xs">{p.hs_code ?? missing}</TableCell>
                    <TableCell>{s ? <span className="flex items-center gap-2"><ReadinessBadge status={s.status} /><span className="tabular text-muted-foreground text-xs">{s.readiness}</span></span> : <span className="text-muted-foreground text-xs">Not assessed</span>}</TableCell>
                  </TableRow>
                ); })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card id="suppliers">
          <CardHeader><CardTitle className="text-sm">Supplier master</CardTitle><CardDescription>Fictional suppliers</CardDescription></CardHeader>
          <CardContent className="-mx-0 px-2">
            <Table>
              <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Name</TableHead><TableHead>Country</TableHead><TableHead>Risk tier</TableHead><TableHead>Certifications</TableHead></TableRow></TableHeader>
              <TableBody>{suppliers.map((s) => <TableRow key={s.id}><TableCell className="font-mono text-xs">{s.supplier_id}</TableCell><TableCell className="text-sm">{s.name}</TableCell><TableCell className="text-sm">{s.country ?? "—"}</TableCell><TableCell className={`text-sm ${s.risk_tier === "high" ? "font-medium text-[#b42324]" : ""}`}>{s.risk_tier ?? "—"}</TableCell><TableCell className="text-xs">{s.certifications.join(", ") || <span className="text-muted-foreground italic">none recorded</span>}</TableCell></TableRow>)}</TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-sm">Datasets</CardTitle><CardDescription>Switch the active dataset</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {datasets.map((d) => (
              <button key={d.id} onClick={async () => { try { await api("/api/datasets/active", "POST", { id: d.id }); router.refresh(); } catch (e) { toast.error((e as Error).message); } }} className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left ${d.id === activeId ? "border-primary bg-accent" : "bg-card hover:bg-muted/60"}`}>
                <span><span className="block text-sm font-medium">{d.name}</span><span className="text-muted-foreground text-xs">{d.source === "sample" ? "Sample" : "Upload"} · {d.product_count} products · {formatDate(d.created_at)}</span></span>
                {d.id === activeId && <span className="text-primary text-xs font-medium">Active</span>}
              </button>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
