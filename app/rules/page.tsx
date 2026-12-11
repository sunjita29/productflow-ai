import { PageHeader } from "@/components/page-header";
import { RulesTable } from "@/components/rules-table";
import { ensureRules } from "@/lib/import";

export default async function RulesPage() {
  const rules = await ensureRules();
  return (
    <>
      <PageHeader title="Compliance rules" description="Configurable demonstration rules that the Compliance Agent evaluates evidence against. Disabling a rule takes effect on the next assessment." />
      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><strong>Demonstration only.</strong> These rules are simplified illustrations of how evidence-readiness checks work. They are not legal advice and not a complete or accurate statement of any regulation.</div>
      <RulesTable rules={[...rules].sort((a, b) => a.rule_id.localeCompare(b.rule_id))} />
    </>
  );
}
