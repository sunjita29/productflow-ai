"use client";
import { useCallback, useEffect, useState } from "react";

export async function api<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: body instanceof FormData ? undefined : { "Content-Type": "application/json" }, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Request failed (${res.status})`);
  return json as T;
}

const KEY = "pf_reviewer";
const DEFAULT = "Product Lead (demo)";

/** Demo identity for approvals. Real deployments would use Supabase Auth. */
export function useReviewer(): [string, (v: string) => void] {
  const [name, setName] = useState(DEFAULT);
  useEffect(() => {
    try { const v = localStorage.getItem(KEY); if (v) setName(v); } catch { /* storage unavailable */ }
    const on = () => { try { setName(localStorage.getItem(KEY) || DEFAULT); } catch { /* ignore */ } };
    window.addEventListener("pf-reviewer", on);
    return () => window.removeEventListener("pf-reviewer", on);
  }, []);
  const update = useCallback((v: string) => {
    setName(v);
    try { localStorage.setItem(KEY, v); } catch { /* ignore */ }
    window.dispatchEvent(new Event("pf-reviewer"));
  }, []);
  return [name, update];
}
