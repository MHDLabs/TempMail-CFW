import { describe, expect, it } from "vitest";
import {
  isAdmin,
  loadSettings,
  parseAdminId,
  requireTelegramConfig,
  saveSetting,
  seedDomains,
} from "../src/config";
import type { Env } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import { seedSetting } from "./helpers/seed";

function env(overrides: Record<string, unknown> = {}): Env {
  return fakeEnv(overrides) as unknown as Env;
}

describe("loadSettings", () => {
  it("returns hardcoded defaults when no env seeds or DB rows exist", async () => {
    const settings = await loadSettings(env({}));
    expect(settings.defaultLifetimeSeconds).toBe(86_400);
    expect(settings.minLifetimeSeconds).toBe(300);
    expect(settings.maxLifetimeSeconds).toBe(604_800);
    expect(settings.maxActiveInboxesPerUser).toBe(5);
    expect(settings.maxMessagesPerInbox).toBe(50);
    expect(settings.maxAttachmentSizeBytes).toBe(524_288);
    expect(settings.maxAttachmentsTotalBytes).toBe(786_432);
    expect(settings.maxPendingAttachmentBytes).toBe(20_971_520);
    expect(settings.maxDeliveryAttempts).toBe(5);
  });

  it("env seeds override defaults", async () => {
    const settings = await loadSettings(
      env({ INBOX_TTL_SECONDS: "3600", MAX_ACTIVE_INBOXES: "2" }),
    );
    expect(settings.defaultLifetimeSeconds).toBe(3600);
    expect(settings.maxActiveInboxesPerUser).toBe(2);
  });

  it("D1 rows win over env seeds", async () => {
    const e = env({ INBOX_TTL_SECONDS: "3600" });
    await seedSetting(e, "default_lifetime_seconds", 7200);
    const settings = await loadSettings(e);
    expect(settings.defaultLifetimeSeconds).toBe(7200);
  });

  it("clamps min <= default <= max", async () => {
    const e = env({ INBOX_TTL_SECONDS: "10", MIN_LIFETIME_SECONDS: "999999" });
    const settings = await loadSettings(e);
    expect(settings.minLifetimeSeconds).toBeLessThanOrEqual(settings.defaultLifetimeSeconds);
    expect(settings.defaultLifetimeSeconds).toBeLessThanOrEqual(settings.maxLifetimeSeconds);
  });

  it("ignores invalid env values", async () => {
    const settings = await loadSettings(env({ INBOX_TTL_SECONDS: "not-a-number" }));
    expect(settings.defaultLifetimeSeconds).toBe(86_400);
  });

  it("saveSetting persists and loadSettings reads it back", async () => {
    const e = env();
    await saveSetting(e, "maxActiveInboxesPerUser", 7);
    const settings = await loadSettings(e);
    expect(settings.maxActiveInboxesPerUser).toBe(7);
    await saveSetting(e, "maxActiveInboxesPerUser", 3);
    expect((await loadSettings(e)).maxActiveInboxesPerUser).toBe(3);
  });

  it("throws when the settings table is unreachable", async () => {
    const e = env();
    const db = e.DB as unknown as { failWith: Error | null };
    db.failWith = new Error("D1 down");
    await expect(loadSettings(e)).rejects.toThrow("settings unavailable");
  });
});

describe("seedDomains / admin parsing", () => {
  it("splits and normalizes EMAIL_DOMAINS", () => {
    expect(seedDomains(env({ EMAIL_DOMAINS: " Example.COM ,a.org,, " }))).toEqual([
      "example.com",
      "a.org",
    ]);
    expect(seedDomains(env({ EMAIL_DOMAINS: "" }))).toEqual([]);
  });

  it("parseAdminId accepts only positive integers", () => {
    expect(parseAdminId(env({ TELEGRAM_ADMIN_ID: "123" }))).toBe(123);
    expect(parseAdminId(env({ TELEGRAM_ADMIN_ID: "abc" }))).toBeNull();
    expect(parseAdminId(env({ TELEGRAM_ADMIN_ID: "0" }))).toBeNull();
    expect(parseAdminId(env({ TELEGRAM_ADMIN_ID: "" }))).toBeNull();
  });

  it("isAdmin compares against the configured id", () => {
    const e = env({ TELEGRAM_ADMIN_ID: "999" });
    expect(isAdmin(e, 999)).toBe(true);
    expect(isAdmin(e, 1000)).toBe(false);
  });

  it("requireTelegramConfig rejects incomplete config", () => {
    expect(() => requireTelegramConfig(env({ TELEGRAM_BOT_TOKEN: "" }))).toThrow();
    expect(() => requireTelegramConfig(env({ TELEGRAM_ADMIN_ID: "x" }))).toThrow();
    expect(() => requireTelegramConfig(env({ TELEGRAM_WEBHOOK_SECRET: "" }))).toThrow();
    const cfg = requireTelegramConfig(env());
    expect(cfg.adminId).toBe(999);
    expect(cfg.token).toBe("test-token");
  });
});
