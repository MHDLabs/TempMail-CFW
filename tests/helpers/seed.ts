import { getDb } from "../../src/storage/d1";
import type { Env, Language } from "../../src/types/env";
import { createUser } from "../../src/repositories/usersRepo";

function iso(offsetMs = 0): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

/** Insert a domain row directly (bypasses the env-seed fallback). */
export async function seedDomain(env: Env, name: string, active = true): Promise<string> {
  const id = `dom-${name}`;
  await getDb(env)
    .prepare(
      "INSERT INTO domains (id, name, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(id, name, active ? 1 : 0, iso(), iso())
    .run();
  return id;
}

/** Create a user row with the given status (default approved). */
export async function seedUser(
  env: Env,
  telegramId: number,
  status: "pending" | "approved" | "disabled" = "approved",
  language: Language = "fa",
): Promise<void> {
  await createUser(env, {
    telegramId,
    status,
    isAdmin: status === "approved" && telegramId === 999,
    language,
  });
  // Set language explicitly for determinism.
  await getDb(env)
    .prepare("UPDATE users SET language = ? WHERE telegram_id = ?")
    .bind(language, telegramId)
    .run();
}

/** Create an inbox row owned by `userId` via direct insert. Returns the inbox id. */
export async function seedInbox(
  env: Env,
  userId: number,
  address: string,
  opts: { expiresInMs?: number; status?: "active" | "disabled"; displayName?: string | null } = {},
): Promise<string> {
  const [localPart, domainName] = address.split("@");
  const domain = await getDb(env)
    .prepare("SELECT id FROM domains WHERE name = ?")
    .bind(domainName)
    .first<{ id: string }>();
  const domainId = domain?.id ?? (await seedDomain(env, domainName!));
  const id = `inb-${address}`;
  await getDb(env)
    .prepare(
      "INSERT INTO inboxes (id, user_id, domain_id, local_part, address, status, created_at, expires_at, message_count, display_name) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)",
    )
    .bind(
      id,
      userId,
      domainId,
      localPart,
      address,
      opts.status ?? "active",
      iso(),
      iso(opts.expiresInMs ?? 86_400_000),
      opts.displayName ?? null,
    )
    .run();
  return id;
}

/** Upsert one settings row (admin-managed override). */
export async function seedSetting(env: Env, key: string, value: number): Promise<void> {
  await getDb(env)
    .prepare(
      "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(key, String(value), iso())
    .run();
}
