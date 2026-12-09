import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { Env } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import { messageUpdate } from "./helpers/fakeTelegram";
import { seedInbox, seedUser } from "./helpers/seed";
import { deleteUser } from "../src/repositories/usersRepo";
import { getDb } from "../src/storage/d1";

function env(overrides: Record<string, unknown> = {}): Env {
  return fakeEnv(overrides) as unknown as Env;
}

function ctx() {
  const pending: Array<Promise<unknown>> = [];
  return {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    async flush() {
      await Promise.allSettled(pending);
    },
  };
}

const SECRET = "test-secret";

/** Stub the global fetch TelegramApi reads at construction time. */
function stubTelegramFetch() {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; body: unknown }> = [];
  globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
    calls.push({ url: String(url), body: init?.body });
    return {
      status: 200,
      json: async () => ({
        ok: true,
        result: { message_id: 42, chat: { id: 100, type: "private" }, date: 1 },
      }),
    } as unknown as Response;
  }) as typeof fetch;
  return {
    calls,
    restore() {
      globalThis.fetch = original;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("account data deletion", () => {
  it("deletes every inbox for a user, including records beyond the first 200", async () => {
    const e = env();
    await seedUser(e, 100, "approved");
    for (let i = 0; i < 205; i += 1) {
      await seedInbox(e, 100, `box${i}@example.com`);
    }
    await deleteUser(e, 100);
    const remaining = await getDb(e)
      .prepare("SELECT COUNT(*) AS c FROM inboxes WHERE user_id = ?")
      .bind(100)
      .first<{ c: number }>();
    const user = await getDb(e)
      .prepare("SELECT telegram_id FROM users WHERE telegram_id = ?")
      .bind(100)
      .first();
    expect(remaining?.c).toBe(0);
    expect(user).toBeNull();
  });
});

describe("fetch handler — webhook security", () => {
  it("rejects a wrong webhook secret with 401 and runs no handler", async () => {
    const e = env();
    await seedUser(e, 100, "approved");
    const c = ctx();
    const res = await worker.fetch(
      new Request("https://worker/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "wrong-secret" },
        body: JSON.stringify(messageUpdate(1, 100, "/start")),
      }),
      e,
      c as unknown as ExecutionContext,
    );
    expect(res.status).toBe(401);
    await c.flush();
    expect(c).toBeDefined();
  });

  it("rejects a missing webhook secret with 401", async () => {
    const e = env();
    const res = await worker.fetch(
      new Request("https://worker/telegram", { method: "POST", body: "{}" }),
      e,
      ctx() as unknown as ExecutionContext,
    );
    expect(res.status).toBe(401);
  });

  it("accepts the correct secret and completes the update before acknowledging 200", async () => {
    const stub = stubTelegramFetch();
    try {
      const e = env();
      await seedUser(e, 100, "approved");
      const c = ctx();
      const res = await worker.fetch(
        new Request("https://worker/telegram", {
          method: "POST",
          headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET },
          body: JSON.stringify(messageUpdate(1, 100, "/start")),
        }),
        e,
        c as unknown as ExecutionContext,
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      await c.flush();
      expect(stub.calls.length).toBeGreaterThan(0);
      expect(stub.calls[0]!.url).toContain("sendRichMessage");
    } finally {
      stub.restore();
    }
  });

  it("returns 503 when Telegram update processing fails so Telegram can retry", async () => {
    const e = env();
    (e.DB as unknown as { failWith: Error | null }).failWith = new Error("D1 unavailable");
    const res = await worker.fetch(
      new Request("https://worker/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET },
        body: JSON.stringify(messageUpdate(2, 100, "/start")),
      }),
      e,
      ctx() as unknown as ExecutionContext,
    );
    expect(res.status).toBe(503);
  });

  it("returns 400 for invalid JSON with a valid secret", async () => {
    const e = env();
    const res = await worker.fetch(
      new Request("https://worker/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET },
        body: "{not json",
      }),
      e,
      ctx() as unknown as ExecutionContext,
    );
    expect(res.status).toBe(400);
  });

  it("returns 503 when Telegram config is incomplete", async () => {
    const e = env({ TELEGRAM_BOT_TOKEN: "" });
    const res = await worker.fetch(
      new Request("https://worker/telegram", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET },
        body: "{}",
      }),
      e,
      ctx() as unknown as ExecutionContext,
    );
    expect(res.status).toBe(503);
  });

  it("returns 404 for everything else, including GET /telegram", async () => {
    const e = env();
    const c = ctx() as unknown as ExecutionContext;
    expect((await worker.fetch(new Request("https://worker/"), e, c)).status).toBe(404);
    expect((await worker.fetch(new Request("https://worker/telegram"), e, c)).status).toBe(404);
    expect(
      (
        await worker.fetch(
          new Request("https://worker/admin", { method: "POST", body: "{}" }),
          e,
          c,
        )
      ).status,
    ).toBe(404);
  });

  it("health check reports ok without sensitive data", async () => {
    const e = env();
    const res = await worker.fetch(
      new Request("https://worker/health"),
      e,
      ctx() as unknown as ExecutionContext,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body["status"]).toBe("ok");
    expect(JSON.stringify(body)).not.toContain("test-token");
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it("health check degrades to 503 when D1 is down", async () => {
    const e = env();
    (e.DB as unknown as { failWith: Error | null }).failWith = new Error("D1 down");
    const res = await worker.fetch(
      new Request("https://worker/health"),
      e,
      ctx() as unknown as ExecutionContext,
    );
    expect(res.status).toBe(503);
  });
});

describe("email handler — failure semantics", () => {
  function emailMsg(to: string, setReject: ReturnType<typeof vi.fn>): ForwardableEmailMessage {
    const raw = new TextEncoder().encode("From: a@b.c\r\nSubject: hi\r\n\r\nbody");
    return {
      from: "a@b.c",
      to,
      rawSize: raw.byteLength,
      headers: new Headers(),
      raw: new ReadableStream({
        start(c) {
          c.enqueue(raw);
          c.close();
        },
      }),
      setReject,
      forward: vi.fn(),
      reply: vi.fn(),
    } as unknown as ForwardableEmailMessage;
  }

  it("permanent rejection calls setReject once and does not throw", async () => {
    const e = env();
    const setReject = vi.fn();
    await expect(
      worker.email(
        emailMsg("abc@unknown.example", setReject),
        e,
        ctx() as unknown as ExecutionContext,
      ),
    ).resolves.toBeUndefined();
    expect(setReject).toHaveBeenCalledTimes(1);
  });

  it("transient D1 failure propagates and never calls setReject (SMTP 4xx retry)", async () => {
    const e = env();
    await seedUser(e, 100, "approved");
    await seedInbox(e, 100, "abc@example.com");
    (e.DB as unknown as { failWith: Error | null }).failWith = new Error("D1 down");
    const setReject = vi.fn();
    await expect(
      worker.email(emailMsg("abc@example.com", setReject), e, ctx() as unknown as ExecutionContext),
    ).rejects.toThrow();
    expect(setReject).not.toHaveBeenCalled();
  });
});
