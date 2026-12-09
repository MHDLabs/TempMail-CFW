import { describe, expect, it } from "vitest";
import { getDb } from "../src/storage/d1";
import { handleTelegramUpdate } from "../src/telegram/handler";
import { registerCallback } from "../src/telegram/callbacks";
import { TelegramPermanentError } from "../src/telegram/api";
import type { Env } from "../src/types/env";
import { fakeEnv } from "./helpers/fakeDb";
import {
  FakeTelegramApi,
  callbackUpdate,
  messageUpdate,
  richCallbackDataFor,
} from "./helpers/fakeTelegram";
import { seedInbox, seedUser } from "./helpers/seed";
import { searchOwnedInboxes } from "../src/repositories/inboxRepo";

function env(): Env {
  return fakeEnv({ EMAIL_DOMAINS: "example.com", TELEGRAM_ADMIN_ID: "999" }) as unknown as Env;
}

async function update(e: Env, api: FakeTelegramApi, upd: Record<string, unknown>): Promise<void> {
  await handleTelegramUpdate({ env: e, api: api.asApi() }, upd);
}

describe("handleTelegramUpdate — onboarding and gates", () => {
  it("searches all owned inboxes instead of truncating at 500", async () => {
    const e = env();
    await seedUser(e, 100, "approved");
    for (let i = 0; i < 505; i += 1) {
      await seedInbox(e, 100, `box${i}@example.com`);
    }
    const result = await searchOwnedInboxes(e, 100, "box504@", { limit: 21, offset: 0 });
    expect(result.total).toBe(1);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.address).toBe("box504@example.com");
  });

  it("creates a pending user on /start and shows the pending screen with language buttons", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await update(e, api, messageUpdate(1, 100, "/start"));
    const user = await getDb(e)
      .prepare("SELECT status, language FROM users WHERE telegram_id = ?")
      .bind(100)
      .first<{ status: string; language: string }>();
    expect(user?.status).toBe("pending");
    expect(user?.language).toBe("fa");
    const sent = api.last("sendRichMessage") ?? api.last("sendMessage");
    expect(sent).toBeDefined();
    const html =
      (sent!.params["richMessage"] as { html?: string } | undefined)?.html ??
      (sent!.params["text"] as string);
    expect(html).toContain("فارسی");
  });

  it("ignores duplicate update_ids (webhook redelivery)", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    const upd = messageUpdate(5, 100, "/start");
    await update(e, api, upd);
    await update(e, api, upd);
    expect(api.count("sendRichMessage") + api.count("sendMessage")).toBe(1);
  });

  it("shows the home dashboard to approved users", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, messageUpdate(1, 100, "/start"));
    expect(api.count("sendRichMessage")).toBe(1);
    const html = (api.last("sendRichMessage")!.params["richMessage"] as { html: string }).html;
    expect(html).toContain("ایمیل جدید");
  });

  it("pending users get nothing but the pending screen for any command", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "pending");
    await update(e, api, messageUpdate(1, 100, "/new"));
    await update(e, api, messageUpdate(2, 100, "hello"));
    const htmls = api.calls
      .filter((c) => c.method === "sendRichMessage" || c.method === "editMessageText")
      .map((c) => {
        const rich = c.params["richMessage"] as { html?: string } | undefined;
        return rich?.html ?? (c.params["text"] as string);
      });
    expect(htmls.length).toBe(2);
    expect(htmls.every((h) => h.includes("فارسی"))).toBe(true);
  });

  it("disabled users see the disabled screen immediately", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "disabled");
    await update(e, api, messageUpdate(1, 100, "/start"));
    const html = (api.last("sendRichMessage")!.params["richMessage"] as { html: string }).html;
    expect(html.length).toBeGreaterThan(0);
    const count = await getDb(e)
      .prepare("SELECT COUNT(*) AS c FROM inboxes WHERE user_id = ?")
      .bind(100)
      .first<{ c: number }>();
    expect(count?.c).toBe(0);
  });

  it("ignores group chats and non-message updates", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, {
      update_id: 1,
      message: {
        message_id: 1,
        from: { id: 100, is_bot: false, first_name: "T" },
        chat: { id: -5, type: "group" },
        date: 1,
        text: "/start",
      },
    });
    await update(e, api, { update_id: 2, my_chat_member: {} });
    expect(api.calls).toHaveLength(0);
  });

  it("unknown commands show help", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, messageUpdate(1, 100, "/nonsense"));
    expect(api.count("sendRichMessage")).toBe(1);
  });
});

describe("handleTelegramUpdate — callbacks", () => {
  it("rejects callbacks owned by another user", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await seedUser(e, 200, "approved");
    const data = await registerCallback(e, 100, "home", {});
    await update(e, api, callbackUpdate(1, 200, data));
    const answer = api.last("answerCallbackQuery")!;
    expect(String(answer.params["text"] ?? "")).toContain("اجازه");
    expect(api.count("editMessageText")).toBe(0);
  });

  it("rejects admin callbacks from non-admin users", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    const data = await registerCallback(e, 100, "admin_users", { page: 0 });
    await update(e, api, callbackUpdate(1, 100, data));
    const answer = api.last("answerCallbackQuery")!;
    expect(String(answer.params["text"] ?? "")).toContain("اجازه");
    expect(api.count("editMessageText")).toBe(0);
  });

  it("rejects the exact admin dashboard callback from non-admin users", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    const data = await registerCallback(e, 100, "admin", {});
    await update(e, api, callbackUpdate(1, 100, data));
    const answer = api.last("answerCallbackQuery")!;
    expect(String(answer.params["text"] ?? "")).toContain("اجازه");
    expect(api.count("editMessageText")).toBe(0);
  });

  it("consumes a callback after its first authorized execution", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    const data = await registerCallback(e, 100, "home", {});
    await update(e, api, callbackUpdate(1, 100, data));
    const afterFirst = api.count("editMessageText") + api.count("sendRichMessage");
    await update(e, api, callbackUpdate(2, 100, data));
    expect(api.count("editMessageText") + api.count("sendRichMessage")).toBe(afterFirst);
    expect(api.last("answerCallbackQuery")?.params["showAlert"]).toBe(true);
  });

  it("answers stale/unknown callback data as expired", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, callbackUpdate(1, 100, "cb_aaaaaaaaaaaaaaaa"));
    const answer = api.last("answerCallbackQuery")!;
    expect(answer.params["showAlert"]).toBe(true);
    await update(e, api, callbackUpdate(2, 100, "not-a-callback"));
    expect(api.last("answerCallbackQuery")!.params["showAlert"]).toBe(true);
  });

  it("answers expired callbacks as expired and deletes the row", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    const data = await registerCallback(e, 100, "home", {}, 1);
    await getDb(e)
      .prepare("UPDATE callbacks SET expires_at = ? WHERE id = ?")
      .bind(new Date(Date.now() - 1000).toISOString(), data.slice(3))
      .run();
    await update(e, api, callbackUpdate(1, 100, data));
    const answer = api.last("answerCallbackQuery")!;
    expect(String(answer.params["text"] ?? "")).toContain("منقضی");
    const row = await getDb(e)
      .prepare("SELECT id FROM callbacks WHERE id = ?")
      .bind(data.slice(3))
      .first();
    expect(row).toBeNull();
  });

  it("pending users cannot use callbacks except language selection", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "pending");
    const data = await registerCallback(e, 100, "home", {});
    await update(e, api, callbackUpdate(1, 100, data));
    const answer = api.last("answerCallbackQuery")!;
    expect(String(answer.params["text"] ?? "")).toBeTruthy();
    expect(api.count("editMessageText")).toBe(0);
  });

  it("language selection from the pending screen switches language and stays pending", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "pending");
    const data = await registerCallback(e, 100, "set_lang", { lang: "en", back: "pending" });
    await update(e, api, callbackUpdate(1, 100, data));
    const user = await getDb(e)
      .prepare("SELECT language, status FROM users WHERE telegram_id = ?")
      .bind(100)
      .first<{ language: string; status: string }>();
    expect(user?.language).toBe("en");
    expect(user?.status).toBe("pending");
  });
});

describe("handleTelegramUpdate — inbox creation flow via real buttons", () => {
  it("creates a random inbox and can skip its optional display name in the same dashboard post", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, messageUpdate(1, 100, "/start"));
    const panelId = Number(api.last("sendRichMessage")!.params["messageId"]);

    const newData = richCallbackDataFor(api, "ایمیل جدید");
    expect(newData).not.toBeNull();
    await update(e, api, callbackUpdate(2, 100, newData!, panelId));
    const randomData = richCallbackDataFor(api, "تصادفی");
    expect(randomData).not.toBeNull();
    await update(e, api, callbackUpdate(3, 100, randomData!, panelId));
    const domainData = richCallbackDataFor(api, "example.com");
    expect(domainData).not.toBeNull();
    await update(e, api, callbackUpdate(4, 100, domainData!, panelId));
    const lifetimeData = richCallbackDataFor(api, "ساعت");
    expect(lifetimeData).not.toBeNull();
    await update(e, api, callbackUpdate(5, 100, lifetimeData!, panelId));
    const skipName = richCallbackDataFor(api, "بدون نام");
    expect(skipName).not.toBeNull();
    await update(e, api, callbackUpdate(6, 100, skipName!, panelId));

    const inboxes = await getDb(e)
      .prepare("SELECT address, user_id, status, display_name FROM inboxes WHERE user_id = ?")
      .bind(100)
      .all<{ address: string; user_id: number; status: string; display_name: string | null }>();
    expect(inboxes.results).toHaveLength(1);
    expect(inboxes.results![0]!.address).toMatch(/^[a-f0-9]{16}@example\.com$/);
    expect(inboxes.results![0]!.status).toBe("active");
    expect(inboxes.results![0]!.display_name).toBeNull();
    expect(api.count("sendRichMessage")).toBe(1);
    const lastHtml =
      (api.last("editMessageText")!.params["richMessage"] as { html: string } | undefined)?.html ??
      "";
    expect(lastHtml).toContain(inboxes.results![0]!.address);
  });

  it("saves a display name separately and edits the existing dashboard post after text input", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, messageUpdate(1, 100, "/start"));
    const panelId = Number(api.last("sendRichMessage")!.params["messageId"]);

    const newData = richCallbackDataFor(api, "ایمیل جدید")!;
    await update(e, api, callbackUpdate(2, 100, newData, panelId));
    const randomData = richCallbackDataFor(api, "تصادفی")!;
    await update(e, api, callbackUpdate(3, 100, randomData, panelId));
    const domainData = richCallbackDataFor(api, "example.com")!;
    await update(e, api, callbackUpdate(4, 100, domainData, panelId));
    const lifetimeData = richCallbackDataFor(api, "ساعت")!;
    await update(e, api, callbackUpdate(5, 100, lifetimeData, panelId));

    expect(richCallbackDataFor(api, "بدون نام")).not.toBeNull();
    await update(e, api, messageUpdate(6, 100, "پروژه شخصی"));

    const saved = await getDb(e)
      .prepare("SELECT address, display_name FROM inboxes WHERE user_id = ?")
      .bind(100)
      .first<{ address: string; display_name: string | null }>();
    expect(saved?.display_name).toBe("پروژه شخصی");
    expect(api.count("sendRichMessage")).toBe(1);
    const lastHtml =
      (api.last("editMessageText")!.params["richMessage"] as { html: string } | undefined)?.html ??
      "";
    expect(lastHtml).toContain("پروژه شخصی");
    expect(lastHtml).toContain(saved!.address);
  });

  it("searches Inbox labels from the inbox-list post without sending another bot message", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await seedInbox(e, 100, "project@example.com", { displayName: "Project Alpha" });
    await update(e, api, messageUpdate(1, 100, "/start"));
    const panelId = Number(api.last("sendRichMessage")!.params["messageId"]);
    await update(e, api, messageUpdate(2, 100, "/inbox"));
    const searchData = richCallbackDataFor(api, "اینباکس‌ها");
    expect(searchData).not.toBeNull();
    await update(e, api, callbackUpdate(3, 100, searchData!, panelId));
    await update(e, api, messageUpdate(4, 100, "Project Alpha"));
    const html = (api.last("editMessageText")!.params["richMessage"] as { html: string }).html;
    expect(html).toContain("Project Alpha");
    expect(html).toContain("project@example.com");
    expect(api.count("sendRichMessage")).toBe(1);
  });

  it("closes and deletes the dashboard post and clears its saved UI state", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await update(e, api, messageUpdate(1, 100, "/start"));
    const panelId = Number(api.last("sendRichMessage")!.params["messageId"]);
    const closeData = richCallbackDataFor(api, "بستن داشبورد");
    expect(closeData).not.toBeNull();
    await update(e, api, callbackUpdate(2, 100, closeData!, panelId));

    const state = await getDb(e)
      .prepare("SELECT telegram_id FROM ui_state WHERE telegram_id = ?")
      .bind(100)
      .first();
    expect(state).toBeNull();
    expect(api.last("deleteMessage")?.params["messageId"]).toBe(panelId);
    expect(String(api.last("answerCallbackQuery")?.params["text"] ?? "")).toContain("بسته");
  });

  it("falls back to a standard message when Rich Messages fail permanently", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    api.failNext.set("sendRichMessage", new TelegramPermanentError("rich not supported", 400));
    await update(e, api, messageUpdate(1, 100, "/start"));
    expect(api.count("sendMessage")).toBe(1);
    const sent = api.last("sendMessage")!;
    const keyboard = sent.params["replyMarkup"] as {
      inline_keyboard: Array<Array<{ text: string }>>;
    };
    expect(
      keyboard.inline_keyboard
        .flat()
        .map((b) => b.text)
        .join(" "),
    ).toContain("ایمیل جدید");
    expect(sent.params["replyMarkup"]).toBeDefined();
  });
});

describe("handleTelegramUpdate — admin flows", () => {
  it("admin sees the admin home; non-admin /admin shows the user home", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 999, "approved");
    await seedUser(e, 100, "approved");
    await update(e, api, messageUpdate(1, 999, "/admin"));
    const adminHtml = (api.last("sendRichMessage")!.params["richMessage"] as { html: string }).html;
    expect(adminHtml).toContain("مدیر");
    await update(e, api, messageUpdate(2, 100, "/admin"));
    const userHtml = (api.last("sendRichMessage")!.params["richMessage"] as { html: string }).html;
    expect(userHtml).toContain("ایمیل جدید");
  });

  it("admin can open the admin dashboard from the user-home button", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 999, "approved");

    await update(e, api, messageUpdate(1, 999, "/menu"));
    const adminButton = richCallbackDataFor(api, "مدیریت");
    expect(adminButton).not.toBeNull();

    await update(e, api, callbackUpdate(2, 999, adminButton!));
    const html =
      (api.last("editMessageText")?.params["richMessage"] as { html?: string } | undefined)?.html ??
      "";
    expect(html).toContain("مدیر");
    expect(api.last("answerCallbackQuery")).toBeDefined();
  });

  it("admin can authorize a pending user with /adduser", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 999, "approved");
    await seedUser(e, 100, "pending");
    await update(e, api, messageUpdate(1, 999, "/adduser 100"));
    const user = await getDb(e)
      .prepare("SELECT status FROM users WHERE telegram_id = ?")
      .bind(100)
      .first<{ status: string }>();
    expect(user?.status).toBe("approved");
  });

  it("non-admin /adduser does nothing visible", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await seedUser(e, 200, "pending");
    await update(e, api, messageUpdate(1, 100, "/adduser 200"));
    expect(api.calls).toHaveLength(0);
    const user = await getDb(e)
      .prepare("SELECT status FROM users WHERE telegram_id = ?")
      .bind(200)
      .first<{ status: string }>();
    expect(user?.status).toBe("pending");
  });

  it("admin approving via callback: ownership of another user's inbox is enforced", async () => {
    const e = env();
    const api = new FakeTelegramApi();
    await seedUser(e, 100, "approved");
    await seedUser(e, 200, "approved");
    const inboxId = await seedInbox(e, 200, "theirs@example.com");
    const data = await registerCallback(e, 100, "inbox_open", { id: inboxId });
    await update(e, api, callbackUpdate(1, 100, data));
    // Dispatch failed with NOT_FOUND; the handler falls back to home, never
    // leaking the other user's inbox address.
    const edited = api.calls.filter((c) => c.method === "editMessageText");
    const html = edited
      .map((c) => (c.params["richMessage"] as { html?: string } | undefined)?.html ?? "")
      .join(" ");
    expect(html).not.toContain("theirs@example.com");
  });
});
