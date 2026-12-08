import { describe, expect, it } from "vitest";
import { loadSettings } from "../src/config";
import { getDb } from "../src/storage/d1";
import {
  createInboxForUser,
  deleteOwnedInbox,
  extendInbox,
  getOwnedInboxOrThrow,
  lifetimeOptions,
  setInboxExpiry,
  setOwnedInboxEnabled,
} from "../src/services/inboxService";
import { AppError } from "../src/utils/errors";
import type { Env } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import { seedDomain, seedInbox, seedUser } from "./helpers/seed";

function env(): Env {
  return fakeEnv({ EMAIL_DOMAINS: "example.com,alt.example.com" }) as unknown as Env;
}

async function setup() {
  const e = env();
  await seedUser(e, 100);
  const settings = await loadSettings(e);
  return { e, settings };
}

describe("createInboxForUser", () => {
  it("creates a random inbox on a configured domain", async () => {
    const { e, settings } = await setup();
    const { inbox } = await createInboxForUser(e, settings, 100, {
      domainName: "example.com",
      lifetimeSeconds: 3600,
    });
    expect(inbox.address).toMatch(/^[a-f0-9]{16}@example\.com$/);
    expect(inbox.user_id).toBe(100);
    expect(inbox.status).toBe("active");
    expect(Date.parse(inbox.expires_at)).toBeGreaterThan(Date.now());
  });

  it("creates a custom inbox and rejects a taken name with alternatives", async () => {
    const { e, settings } = await setup();
    await createInboxForUser(e, settings, 100, {
      localPart: "taken",
      domainName: "example.com",
      lifetimeSeconds: 3600,
    });
    const err = await createInboxForUser(e, settings, 100, {
      localPart: "taken",
      domainName: "example.com",
      lifetimeSeconds: 3600,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe("NAME_TAKEN");
    const alternatives = ((err as AppError).details as { alternatives?: string[] } | undefined)
      ?.alternatives;
    expect(alternatives).toBeDefined();
    expect(alternatives!.length).toBeGreaterThan(0);
  });

  it("rejects invalid custom names", async () => {
    const { e, settings } = await setup();
    await expect(
      createInboxForUser(e, settings, 100, {
        localPart: "ab",
        domainName: "example.com",
        lifetimeSeconds: 3600,
      }),
    ).rejects.toMatchObject({ code: "INVALID_NAME" });
  });

  it("rejects unknown domains instead of materializing them", async () => {
    const { e, settings } = await setup();
    await expect(
      createInboxForUser(e, settings, 100, { domainName: "evil.example", lifetimeSeconds: 3600 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("rejects disabled domains", async () => {
    const { e, settings } = await setup();
    await seedDomain(e, "off.example", false);
    await expect(
      createInboxForUser(e, settings, 100, { domainName: "off.example", lifetimeSeconds: 3600 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("enforces lifetime bounds", async () => {
    const { e, settings } = await setup();
    await expect(
      createInboxForUser(e, settings, 100, { domainName: "example.com", lifetimeSeconds: 60 }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    await expect(
      createInboxForUser(e, settings, 100, {
        domainName: "example.com",
        lifetimeSeconds: 999_999_999,
      }),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("enforces the active-inbox quota and per-user overrides", async () => {
    const { e, settings } = await setup();
    for (let i = 0; i < 5; i += 1) {
      await createInboxForUser(e, settings, 100, {
        domainName: "example.com",
        lifetimeSeconds: 3600,
      });
    }
    await expect(
      createInboxForUser(e, settings, 100, { domainName: "example.com", lifetimeSeconds: 3600 }),
    ).rejects.toMatchObject({ code: "LIMIT_REACHED" });
    // Per-user override raises the quota.
    await getDb(e)
      .prepare(
        "INSERT INTO user_limits (telegram_id, max_active_inboxes, updated_at) VALUES (?, ?, ?)",
      )
      .bind(100, 6, new Date().toISOString())
      .run();
    const created = await createInboxForUser(e, settings, 100, {
      domainName: "example.com",
      lifetimeSeconds: 3600,
    });
    expect(created.inbox.address).toContain("@example.com");
  });

  it("reuses an expired inbox's name after purging it", async () => {
    const { e, settings } = await setup();
    await seedInbox(e, 100, "stale@example.com", { expiresInMs: -1000 });
    const { inbox } = await createInboxForUser(e, settings, 100, {
      localPart: "stale",
      domainName: "example.com",
      lifetimeSeconds: 3600,
    });
    expect(inbox.address).toBe("stale@example.com");
  });

  it("creates on the second configured domain", async () => {
    const { e, settings } = await setup();
    const { inbox } = await createInboxForUser(e, settings, 100, {
      domainName: "alt.example.com",
      lifetimeSeconds: 3600,
    });
    expect(inbox.address).toContain("@alt.example.com");
  });
});

describe("ownership and lifecycle", () => {
  it("getOwnedInboxOrThrow enforces ownership and expiry", async () => {
    const { e } = await setup();
    await seedUser(e, 200);
    const id = await seedInbox(e, 100, "mine@example.com");
    await expect(getOwnedInboxOrThrow(e, 200, id)).rejects.toMatchObject({
      code: "INBOX_NOT_FOUND",
    });
    await expect(getOwnedInboxOrThrow(e, 100, id)).resolves.toMatchObject({
      address: "mine@example.com",
    });
    const expiredId = await seedInbox(e, 100, "old@example.com", { expiresInMs: -1000 });
    await expect(getOwnedInboxOrThrow(e, 100, expiredId)).rejects.toMatchObject({
      code: "INBOX_NOT_FOUND",
    });
  });

  it("extendInbox and setInboxExpiry respect the max lifetime", async () => {
    const { e, settings } = await setup();
    const id = await seedInbox(e, 100, "ext@example.com", { expiresInMs: 3600_000 });
    const extended = await extendInbox(e, settings, 100, id, 3600);
    expect(Date.parse(extended.expires_at)).toBeGreaterThan(
      Date.parse(new Date(Date.now() + 3600_000).toISOString()) - 5000,
    );
    await expect(extendInbox(e, settings, 100, id, 604_800 * 2)).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
    const reset = await setInboxExpiry(e, settings, 100, id, 3600);
    expect(Date.parse(reset.expires_at)).toBeGreaterThan(Date.now());
    await expect(setInboxExpiry(e, settings, 100, id, 60)).rejects.toMatchObject({
      code: "INVALID_REQUEST",
    });
  });

  it("deleteOwnedInbox purges only the owner's inbox", async () => {
    const { e } = await setup();
    await seedUser(e, 200);
    const id = await seedInbox(e, 100, "del@example.com");
    await expect(deleteOwnedInbox(e, 200, id)).rejects.toMatchObject({ code: "INBOX_NOT_FOUND" });
    await deleteOwnedInbox(e, 100, id);
    await expect(getOwnedInboxOrThrow(e, 100, id)).rejects.toMatchObject({
      code: "INBOX_NOT_FOUND",
    });
  });

  it("setOwnedInboxEnabled toggles status", async () => {
    const { e } = await setup();
    const id = await seedInbox(e, 100, "tog@example.com");
    const disabled = await setOwnedInboxEnabled(e, 100, id, false);
    expect(disabled.status).toBe("disabled");
    const enabled = await setOwnedInboxEnabled(e, 100, id, true);
    expect(enabled.status).toBe("active");
  });
});

describe("lifetimeOptions", () => {
  it("filters presets to the allowed window and includes the default", async () => {
    const { settings } = await setup();
    const options = lifetimeOptions(settings, 604_800);
    expect(options).toContain(3600);
    expect(options).toContain(86_400);
    expect(options.every((o) => o >= 300 && o <= 604_800)).toBe(true);
    expect(lifetimeOptions(settings, 3600)).not.toContain(86_400);
  });
});
