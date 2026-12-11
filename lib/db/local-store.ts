import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { TableName, Tables } from "@/lib/types";
import type { Filter, ListOptions, Store } from "./store";

type Db = { [K in TableName]: Tables[K][] };

const EMPTY: Db = {
  datasets: [],
  products: [],
  erp_records: [],
  suppliers: [],
  compliance_evidence: [],
  compliance_rules: [],
  agent_runs: [],
  agent_tasks: [],
  findings: [],
  recommendations: [],
  actions: [],
  audit_log: [],
};

// A process-wide mutex shared across route bundles (Next can instantiate modules
// more than once in dev), so parallel agents can't interleave read-modify-write.
const g = globalThis as unknown as { __pfLock?: Promise<unknown> };

function withLock<R>(fn: () => Promise<R>): Promise<R> {
  const prev = g.__pfLock ?? Promise.resolve();
  const next = prev.then(fn, fn);
  g.__pfLock = next.catch(() => undefined);
  return next;
}

function matches<T>(row: T, filter?: Filter<T>) {
  if (!filter) return true;
  return Object.entries(filter).every(([k, v]) => (row as Record<string, unknown>)[k] === v);
}

/**
 * Local development store: a single JSON file in .data/. Durable on a laptop,
 * NOT durable on serverless hosts. Configure Supabase for deployments.
 */
export class LocalStore implements Store {
  readonly kind = "local" as const;
  private file = path.join(process.cwd(), ".data", "db.json");

  private async read(): Promise<Db> {
    try {
      const raw = await fs.readFile(this.file, "utf8");
      return { ...EMPTY, ...JSON.parse(raw) } as Db;
    } catch {
      return structuredClone(EMPTY);
    }
  }

  private async write(db: Db) {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db));
    await fs.rename(tmp, this.file);
  }

  async list<T extends TableName>(table: T, filter?: Filter<Tables[T]>, opts?: ListOptions<Tables[T]>) {
    const db = await withLock(() => this.read());
    let rows = (db[table] as Tables[T][]).filter((r) => matches(r, filter));
    if (opts?.orderBy) {
      const k = opts.orderBy;
      const dir = opts.ascending === false ? -1 : 1;
      rows = [...rows].sort((a, b) => {
        const av = a[k] as unknown as string | number;
        const bv = b[k] as unknown as string | number;
        return av === bv ? 0 : av > bv ? dir : -dir;
      });
    }
    return opts?.limit ? rows.slice(0, opts.limit) : rows;
  }

  async get<T extends TableName>(table: T, id: string) {
    const rows = await this.list(table, { id } as Filter<Tables[T]>);
    return rows[0] ?? null;
  }

  async insert<T extends TableName>(table: T, rows: Tables[T][]) {
    if (!rows.length) return;
    await withLock(async () => {
      const db = await this.read();
      (db[table] as Tables[T][]).push(...rows);
      await this.write(db);
    });
  }

  async update<T extends TableName>(table: T, id: string, patch: Partial<Tables[T]>) {
    return withLock(async () => {
      const db = await this.read();
      const rows = db[table] as Tables[T][];
      const i = rows.findIndex((r) => (r as { id: string }).id === id);
      if (i < 0) return null;
      rows[i] = { ...rows[i], ...patch };
      await this.write(db);
      return rows[i];
    });
  }

  async deleteWhere<T extends TableName>(table: T, filter: Filter<Tables[T]>) {
    await withLock(async () => {
      const db = await this.read();
      (db as Record<string, unknown[]>)[table] = (db[table] as Tables[T][]).filter((r) => !matches(r, filter));
      await this.write(db);
    });
  }
}
