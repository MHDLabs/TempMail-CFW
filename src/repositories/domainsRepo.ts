import { seedDomains } from "../config";
import { getDb } from "../storage/d1";
import type { DomainRow, Env } from "../types/env";

export async function listDomains(env: Env): Promise<DomainRow[]> {
  const db = getDb(env);
  const res = await db
    .prepare("SELECT id, name, created_at, is_active, updated_at FROM domains ORDER BY name ASC")
    .all<DomainRow>();
  return res.results ?? [];
}

export async function listActiveDomains(env: Env): Promise<DomainRow[]> {
  const rows = await listDomains(env);
  if (rows.length > 0) return rows.filter((r) => r.is_active === 1);
  // First run: the table is empty, so the environment seed is the domain list.
  // Rows are materialized lazily by ensureDomain when an inbox is created.
  const now = new Date().toISOString();
  return seedDomains(env).map((name) => ({
    id: `env:${name}`,
    name,
    created_at: now,
    is_active: 1,
    updated_at: null,
  }));
}

export async function findDomainByName(env: Env, name: string): Promise<DomainRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare("SELECT id, name, created_at, is_active, updated_at FROM domains WHERE name = ?")
      .bind(name)
      .first<DomainRow>()) ?? null
  );
}

export async function findDomainById(env: Env, id: string): Promise<DomainRow | null> {
  const db = getDb(env);
  return (
    (await db
      .prepare("SELECT id, name, created_at, is_active, updated_at FROM domains WHERE id = ?")
      .bind(id)
      .first<DomainRow>()) ?? null
  );
}

export async function addDomain(env: Env, name: string): Promise<DomainRow> {
  const db = getDb(env);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .prepare(
      "INSERT INTO domains (id, name, created_at, is_active, updated_at) VALUES (?, ?, ?, 1, ?)",
    )
    .bind(id, name, now, now)
    .run();
  return { id, name, created_at: now, is_active: 1, updated_at: now };
}

export async function setDomainActive(env: Env, id: string, active: boolean): Promise<void> {
  const db = getDb(env);
  await db
    .prepare("UPDATE domains SET is_active = ?, updated_at = ? WHERE id = ?")
    .bind(active ? 1 : 0, new Date().toISOString(), id)
    .run();
}

/** Resolve a domain name for inbound mail: DB row wins, env seed is fallback. */
export async function resolveDomainForMail(env: Env, name: string): Promise<DomainRow | null> {
  const row = await findDomainByName(env, name);
  if (row) return row;
  if (seedDomains(env).includes(name)) {
    return {
      id: `env:${name}`,
      name,
      created_at: new Date().toISOString(),
      is_active: 1,
      updated_at: null,
    };
  }
  return null;
}
