import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { TableName, Tables } from "@/lib/types";
import type { Filter, ListOptions, Store } from "./store";

/**
 * Supabase (Postgres) store. Uses the service-role key, which is only ever read
 * on the server. Row-level security is enabled in the migration; the service role
 * bypasses it, and user-scoped policies are a roadmap item (needs Supabase Auth).
 */
export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private client: SupabaseClient;

  constructor(url: string, serviceKey: string) {
    this.client = createClient(url, serviceKey, { auth: { persistSession: false } });
  }

  async list<T extends TableName>(table: T, filter?: Filter<Tables[T]>, opts?: ListOptions<Tables[T]>) {
    const pageSize = 1000;
    const out: Tables[T][] = [];
    for (let from = 0; ; from += pageSize) {
      let q = this.client.from(table).select("*");
      if (filter && Object.keys(filter).length) q = q.match(filter as Record<string, unknown>);
      if (opts?.orderBy) q = q.order(opts.orderBy, { ascending: opts.ascending !== false });
      const to = opts?.limit ? Math.min(from + pageSize, opts.limit) - 1 : from + pageSize - 1;
      const { data, error } = await q.range(from, to);
      if (error) throw new Error(`Supabase list ${table}: ${error.message}`);
      out.push(...((data ?? []) as Tables[T][]));
      if (!data || data.length < pageSize || (opts?.limit && out.length >= opts.limit)) break;
    }
    return out;
  }

  async get<T extends TableName>(table: T, id: string) {
    const { data, error } = await this.client.from(table).select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase get ${table}: ${error.message}`);
    return (data as Tables[T]) ?? null;
  }

  async insert<T extends TableName>(table: T, rows: Tables[T][]) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await this.client.from(table).insert(rows.slice(i, i + 500));
      if (error) throw new Error(`Supabase insert ${table}: ${error.message}`);
    }
  }

  async update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>) {
    const { data, error } = await this.client.from(table).update(patch as Record<string, unknown>).eq("id", id).select("*").maybeSingle();
    if (error) throw new Error(`Supabase update ${table}: ${error.message}`);
    return (data as Tables[T]) ?? null;
  }

  async deleteWhere<T extends TableName>(table: T, filter: Filter<Tables[T]>) {
    const { error } = await this.client.from(table).delete().match(filter as Record<string, unknown>);
    if (error) throw new Error(`Supabase delete ${table}: ${error.message}`);
  }
}
