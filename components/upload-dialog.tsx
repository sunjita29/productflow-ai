"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Download, Loader2, Upload } from "lucide-react";
import { api } from "@/lib/client";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

const FILES = [
  { key: "products", label: "Products (PIM)", required: true },
  { key: "erp_records", label: "ERP records", required: false },
  { key: "suppliers", label: "Suppliers", required: false },
  { key: "compliance_evidence", label: "Compliance evidence", required: false },
];

type RowError = { kind: string; row: number; message: string };

export function UploadDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<RowError[]>([]);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setErrors([]); }}>
      <DialogTrigger asChild><Button><Upload />Upload CSV</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Upload product data</DialogTitle>
          <DialogDescription>Creates a new dataset. Blank cells are stored as missing; nothing is defaulted or inferred. Use synthetic data only. Max 2 MB per file, 500 products.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true); setErrors([]);
          try {
            const r = await api<{ dataset: { name: string; product_count: number }; errors: RowError[] }>("/api/datasets/upload", "POST", new FormData(e.currentTarget));
            toast.success(`Created "${r.dataset.name}" with ${r.dataset.product_count} products${r.errors.length ? `; ${r.errors.length} rows rejected` : ""}`);
            if (r.errors.length) setErrors(r.errors); else setOpen(false);
            router.refresh();
          } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
        }}>
          <div className="grid gap-1.5"><Label htmlFor="name">Dataset name</Label><Input id="name" name="name" placeholder="e.g. Autumn range – wave 2" /></div>
          {FILES.map((f) => (
            <div key={f.key} className="grid gap-1.5">
              <div className="flex items-center justify-between"><Label htmlFor={f.key}>{f.label}{f.required && <span className="text-[#b42324]">*</span>}</Label><a href={`/templates/${f.key}.csv`} download className="text-primary inline-flex items-center gap-1 text-xs hover:underline"><Download className="size-3" />Template</a></div>
              <Input id={f.key} name={f.key} type="file" accept=".csv,text/csv" required={f.required} className="text-xs" />
            </div>
          ))}
          {errors.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
              <div className="mb-1 font-medium">{errors.length} rows rejected (dataset created with the valid rows):</div>
              {errors.slice(0, 50).map((x, i) => <div key={i}>{x.kind} row {x.row}: {x.message}</div>)}
            </div>
          )}
          <DialogFooter><Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Import</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
