import "server-only";
import type { TableName, Tables } from "@/lib/types";
import { LocalStore } from "./local-store";
import { SupabaseStore } from "./supabase-store";

export type Filter<T> = Partial<{ [K in keyof T]: T[K] }>;

export interface ListOptions<T> {
  orderBy?: keyof T & string;
  ascending?: boolean;
  limit?: number;
}

/**
 * Minimal repository interface. Both implementations satisfy it, so the rest of the
 * app never knows whether it is talking to Supabase or the local JSON file.
 * Filters are equality-only on purpose: anything richer is done in application code,
 * which keeps the two implementations trivially equivalent.
 */
export interface Store {
  readonly kind: "supabase" | "local";
  list<T extends TableName>(table: T, filter?: Filter<Tables[T]>, opts?: ListOptions<Tables[T]>): Promise<Tables[T][]>;
  get<T extends TableName>(table: T, id: string): Promise<Tables[T] | null>;
  insert<T extends TableName>(table: T, rows: Tables[T][]): Promise<void>;
  update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>): Promise<Tables[T] | null>;
  deleteWhere<T extends TableName>(table: T, filter: Filter<Tables[T]>): Promise<void>;
}

const g = globalThis as unknown as { __pfStore?: Store };

export function getStore(): Store {
  if (!g.__pfStore) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    g.__pfStore = url && key ? new SupabaseStore(url, key) : new LocalStore();
  }
  return g.__pfStore;
}

export function newId() {
  return crypto.randomUUID();
}

export function nowIso() {
  return new Date().toISOString();
}
