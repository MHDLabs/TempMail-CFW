import { createCallback } from "../repositories/stateRepo";
import type { Env } from "../types/env";

/**
 * Opaque callback registry.
 *
 * Callback data carries only `cb_<random id>` (19 bytes, well under the
 * 64-byte Telegram limit). The action and its parameters live server-side
 * in D1, bound to an owner and an expiry. Callback data is never trusted
 * as authorization: handlers re-check actor, ownership, status and expiry.
 */
export const CALLBACK_TTL_SECONDS = 24 * 3600;
export const CALLBACK_TTL_CONFIRM_SECONDS = 15 * 60;

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export function newCallbackId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let id = "";
  for (const b of bytes) id += ID_ALPHABET[b % ID_ALPHABET.length];
  return id;
}

export async function registerCallback(
  env: Env,
  ownerId: number,
  kind: string,
  payload: Record<string, unknown>,
  ttlSeconds = CALLBACK_TTL_SECONDS,
): Promise<string> {
  const id = newCallbackId();
  await createCallback(env, { id, ownerId, kind, payload, ttlSeconds });
  return `cb_${id}`;
}

export function parseCallbackData(data: string | undefined): string | null {
  if (!data) return null;
  const m = data.match(/^cb_([a-z0-9]{16})$/);
  return m ? m[1]! : null;
}
