import Link from "next/link";
export default function NotFound() {
  return <div className="py-20 text-center"><h1 className="text-lg font-semibold">Not found</h1><p className="text-muted-foreground mt-1 text-sm">The record isn&apos;t in the active dataset.</p><Link href="/" className="text-primary mt-4 inline-block text-sm hover:underline">Back to portfolio</Link></div>;
}
