import { Database } from "lucide-react";
import { LoadSampleButton } from "./load-sample-button";
import { Button } from "./ui/button";
import Link from "next/link";

export function EmptyState({ title, body, cta = "sample" }: { title: string; body: string; cta?: "sample" | "run" | "none" }) {
  return (
    <div className="bg-card flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
      <div className="bg-accent text-accent-foreground mb-4 flex size-11 items-center justify-center rounded-full"><Database className="size-5" /></div>
      <h3 className="font-semibold">{title}</h3>
      <p className="text-muted-foreground mt-1 max-w-md text-sm">{body}</p>
      <div className="mt-5">
        {cta === "sample" && <LoadSampleButton />}
        {cta === "run" && <Button asChild><Link href="/agents">Go to agent activity</Link></Button>}
      </div>
    </div>
  );
}
