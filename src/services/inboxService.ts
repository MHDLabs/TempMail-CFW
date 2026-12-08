import { seedDomains } from "../config";
import { findDomainByName } from "../repositories/domainsRepo";
import { getUserLimitOverride } from "../repositories/usersRepo";
import {
  countActiveInboxes,
  ensureDomain,
  findInboxById,
  findInboxByLocalPart,
  findOwnedInbox,
  insertInbox,
  purgeInbox,
  setInboxStatus,
  updateInboxExpiry,
} from "../repositories/inboxRepo";
import { generateRandomName } from "../security/tokens";
import type { Env, InboxRow, Settings } from "../types/env";
import { Errors } from "../utils/errors";
import { isValidLocalPart } from "../utils/validation";

export function isExpired(expiresAtIso: string, nowMs = Date.now()): boolean {
  return Date.parse(expiresAtIso) <= nowMs;
}

export interface EffectiveLimits {
  maxActiveInboxes: number;
  maxLifetimeSeconds: number;
}

export async function getEffectiveLimits(
  env: Env,
  settings: Settings,
  userId: number,
): Promise<EffectiveLimits> {
  const override = await getUserLimitOverride(env, userId);
  return {
    maxActiveInboxes: override.maxActiveInboxes ?? settings.maxActiveInboxesPerUser,
    maxLifetimeSeconds: override.maxLifetimeSeconds ?? settings.maxLifetimeSeconds,
  };
}

/** Lifetime presets (seconds) filtered to the caller's allowed window. */
export function lifetimeOptions(settings: Settings, maxLifetimeSeconds: number): number[] {
  const presets = [3600, 6 * 3600, 24 * 3600, 72 * 3600, 168 * 3600];
  const max = Math.min(maxLifetimeSeconds, settings.maxLifetimeSeconds);
  const options = presets.filter((p) => p >= settings.minLifetimeSeconds && p <= max);
  if (
    !options.includes(settings.defaultLifetimeSeconds) &&
    settings.defaultLifetimeSeconds <= max
  ) {
    options.push(settings.defaultLifetimeSeconds);
  }
  return [...new Set(options)].sort((a, b) => a - b);
}

export function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /unique constraint|SQLITE_CONSTRAINT|constraint failed/i.test(msg);
}

async function suggestAlternatives(
  env: Env,
  domainId: string,
  base: string,
  maxLength: number,
): Promise<string[]> {
  const out: string[] = [];
  for (let i = 2; i <= 6 && out.length < 3; i += 1) {
    const candidate = `${base}-${i}`;
    if (candidate.length > maxLength) break;
    const existing = await findInboxByLocalPart(env, domainId, candidate);
    if (!existing || isExpired(existing.expires_at)) out.push(candidate);
  }
  while (out.length < 3) {
    const candidate = `${base}-${generateRandomName(3)}`;
    if (candidate.length > maxLength) break;
    const existing = await findInboxByLocalPart(env, domainId, candidate);
    if (!existing) out.push(candidate);
  }
  return out;
}

export interface CreateInboxInput {
  localPart?: string;
  displayName?: string | null;
  domainName: string;
  lifetimeSeconds: number;
}

export interface CreateInboxResult {
  inbox: InboxRow;
}

export async function createInboxForUser(
  env: Env,
  settings: Settings,
  userId: number,
  input: CreateInboxInput,
): Promise<CreateInboxResult> {
  const domainName = input.domainName.toLowerCase();
  // Only configured domains may receive inboxes: a DB row, or an env-seed
  // name materialized lazily on first use. Arbitrary names must never
  // create phantom domains that Email Routing does not serve.
  let domainRow = await findDomainByName(env, domainName);
  if (!domainRow) {
    if (!seedDomains(env).includes(domainName)) {
      throw Errors.invalidRequest("Unknown domain");
    }
    domainRow = await ensureDomain(env, domainName);
  }
  if (domainRow.is_active !== 1) {
    throw Errors.invalidRequest("Domain is disabled");
  }
  const limits = await getEffectiveLimits(env, settings, userId);
  if (input.lifetimeSeconds < settings.minLifetimeSeconds) {
    throw Errors.invalidRequest("Lifetime below minimum");
  }
  if (input.lifetimeSeconds > limits.maxLifetimeSeconds) {
    throw Errors.invalidRequest("Lifetime above maximum");
  }
  const active = await countActiveInboxes(env, userId, new Date().toISOString());
  if (active >= limits.maxActiveInboxes) {
    throw Errors.limitReached("Active inbox limit reached");
  }

  const requested = (input.localPart ?? "").toLowerCase().trim();
  if (requested && !isValidLocalPart(requested, settings.maxNameLength)) {
    throw Errors.invalidName();
  }

  const now = new Date();
  const expires = new Date(now.getTime() + input.lifetimeSeconds * 1000);

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const local = requested || generateRandomName(8);
    const existing = await findInboxByLocalPart(env, domainRow.id, local);
    if (existing && !isExpired(existing.expires_at)) {
      if (requested) {
        const alternatives = await suggestAlternatives(
          env,
          domainRow.id,
          requested,
          settings.maxNameLength,
        );
        throw Errors.nameTakenWithAlternatives(alternatives);
      }
      continue; // random collision: try another name
    }
    if (existing && isExpired(existing.expires_at)) {
      await purgeInbox(env, existing.id);
    }
    const row: InboxRow = {
      id: crypto.randomUUID(),
      domain_id: domainRow.id,
      local_part: local,
      address: `${local}@${domainName}`,
      token_hash: "none",
      created_at: now.toISOString(),
      expires_at: expires.toISOString(),
      message_count: 0,
      user_id: userId,
      status: "active",
      display_name: input.displayName?.trim() || null,
    };
    try {
      await insertInbox(env, row);
      return { inbox: row };
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      if (requested) {
        const alternatives = await suggestAlternatives(
          env,
          domainRow.id,
          requested,
          settings.maxNameLength,
        );
        throw Errors.nameTakenWithAlternatives(alternatives);
      }
      // Lost a race on a random name: retry with a fresh name.
    }
  }
  throw Errors.serviceUnavailable("Could not allocate a unique address");
}

/** Ownership + expiry + status enforced read. Throws when inaccessible. */
export async function getOwnedInboxOrThrow(
  env: Env,
  userId: number,
  inboxId: string,
): Promise<InboxRow> {
  const row = await findOwnedInbox(env, userId, inboxId);
  if (!row) throw Errors.inboxNotFound();
  if (row.status !== "active" && row.status !== "disabled") throw Errors.inboxNotFound();
  if (isExpired(row.expires_at)) throw Errors.inboxNotFound();
  return row;
}

export async function extendInbox(
  env: Env,
  settings: Settings,
  userId: number,
  inboxId: string,
  extraSeconds: number,
): Promise<InboxRow> {
  const inbox = await getOwnedInboxOrThrow(env, userId, inboxId);
  const limits = await getEffectiveLimits(env, settings, userId);
  const now = Date.now();
  const newExpiresMs = Date.parse(inbox.expires_at) + extraSeconds * 1000;
  const maxExpiresMs = now + limits.maxLifetimeSeconds * 1000;
  if (newExpiresMs > maxExpiresMs) {
    throw Errors.invalidRequest("Extension exceeds the maximum lifetime");
  }
  if (
    extraSeconds < settings.minLifetimeSeconds &&
    newExpiresMs - now < settings.minLifetimeSeconds
  ) {
    throw Errors.invalidRequest("Extension below minimum lifetime");
  }
  const expiresAt = new Date(newExpiresMs).toISOString();
  await updateInboxExpiry(env, inbox.id, expiresAt);
  return { ...inbox, expires_at: expiresAt };
}

/** Set a new absolute expiry (used by the lifetime-change flow). */
export async function setInboxExpiry(
  env: Env,
  settings: Settings,
  userId: number,
  inboxId: string,
  lifetimeSeconds: number,
): Promise<InboxRow> {
  const inbox = await getOwnedInboxOrThrow(env, userId, inboxId);
  const limits = await getEffectiveLimits(env, settings, userId);
  if (lifetimeSeconds < settings.minLifetimeSeconds)
    throw Errors.invalidRequest("Lifetime below minimum");
  if (lifetimeSeconds > limits.maxLifetimeSeconds)
    throw Errors.invalidRequest("Lifetime above maximum");
  const expiresAt = new Date(Date.now() + lifetimeSeconds * 1000).toISOString();
  await updateInboxExpiry(env, inbox.id, expiresAt);
  return { ...inbox, expires_at: expiresAt };
}

export async function deleteOwnedInbox(env: Env, userId: number, inboxId: string): Promise<void> {
  const row = await findOwnedInbox(env, userId, inboxId);
  if (!row) throw Errors.inboxNotFound();
  await purgeInbox(env, inboxId);
}

export async function setOwnedInboxEnabled(
  env: Env,
  userId: number,
  inboxId: string,
  enabled: boolean,
): Promise<InboxRow> {
  const row = await getOwnedInboxOrThrow(env, userId, inboxId);
  await setInboxStatus(env, inboxId, enabled ? "active" : "disabled");
  return { ...row, status: enabled ? "active" : "disabled" };
}

export async function findInboxByIdOwned(env: Env, inboxId: string): Promise<InboxRow | null> {
  return findInboxById(env, inboxId);
}
