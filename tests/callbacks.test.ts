import { describe, expect, it } from "vitest";
import {
  CALLBACK_TTL_CONFIRM_SECONDS,
  CALLBACK_TTL_SECONDS,
  newCallbackId,
  parseCallbackData,
  registerCallback,
} from "../src/telegram/callbacks";
import { claimUpdate, findCallback } from "../src/repositories/stateRepo";
import { getDb } from "../src/storage/d1";
import type { Env } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";

function env(): Env {
  return fakeEnv() as unknown as Env;
}

describe("callback registry", () => {
  it("distinguishes duplicate updates from D1 failures", async () => {
    const e = env();
    expect(await claimUpdate(e, 777)).toBe(true);
    expect(await claimUpdate(e, 777)).toBe(false);
    (e.DB as unknown as { failWith: Error | null }).failWith = new Error("D1 unavailable");
    await expect(claimUpdate(e, 778)).rejects.toThrow("D1 unavailable");
  });

  it("generates 16-char lowercase alphanumeric ids", () => {
    expect(newCallbackId()).toMatch(/^[a-z0-9]{16}$/);
    const ids = new Set(Array.from({ length: 50 }, () => newCallbackId()));
    expect(ids.size).toBe(50);
  });

  it("registerCallback returns a 19-byte cb_ id stored in D1", async () => {
    const e = env();
    const data = await registerCallback(e, 100, "home", {});
    expect(data).toMatch(/^cb_[a-z0-9]{16}$/);
    expect(new TextEncoder().encode(data).length).toBeLessThanOrEqual(64);
    const row = await findCallback(e, parseCallbackData(data)!);
    expect(row?.owner_id).toBe(100);
    expect(row?.kind).toBe("home");
  });

  it("parseCallbackData rejects malformed data", () => {
    expect(parseCallbackData(undefined)).toBeNull();
    expect(parseCallbackData("")).toBeNull();
    expect(parseCallbackData("cb_short")).toBeNull();
    expect(parseCallbackData("cb_AAAAAAAAAAAAAAAA")).toBeNull();
    expect(parseCallbackData("home")).toBeNull();
    expect(parseCallbackData("cb_aaaaaaaaaaaaaaaa;DROP")).toBeNull();
  });

  it("confirmation callbacks expire after 15 minutes", async () => {
    const e = env();
    const data = await registerCallback(
      e,
      100,
      "confirm",
      { action: "delete" },
      CALLBACK_TTL_CONFIRM_SECONDS,
    );
    const row = await findCallback(e, parseCallbackData(data)!);
    const ttlMs = Date.parse(row!.expires_at) - Date.parse(row!.created_at);
    expect(ttlMs).toBe(CALLBACK_TTL_CONFIRM_SECONDS * 1000);
    expect(CALLBACK_TTL_SECONDS).toBe(24 * 3600);
  });

  it("findCallback returns the stored row; expiry is enforced by the handler, not the repo", async () => {
    const e = env();
    const data = await registerCallback(e, 100, "home", {}, 1);
    const id = parseCallbackData(data)!;
    await getDb(e)
      .prepare("UPDATE callbacks SET expires_at = ? WHERE id = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), id)
      .run();
    const row = await findCallback(e, id);
    expect(row?.id).toBe(id);
    expect(Date.parse(row!.expires_at)).toBeLessThan(Date.now());
  });
});
