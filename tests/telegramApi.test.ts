import { describe, expect, it, vi } from "vitest";
import { TelegramApi, TelegramPermanentError, TelegramRetryableError } from "../src/telegram/api";

function stubFetch(body: unknown, status = 200): typeof fetch {
  return vi.fn(async () => ({ status, json: async () => body }) as unknown as Response);
}

function okResult(result: unknown): unknown {
  return { ok: true, result };
}

describe("TelegramApi classification", () => {
  it("returns the result on success", async () => {
    const fetchImpl = stubFetch(
      okResult({ message_id: 7, chat: { id: 1, type: "private" }, date: 1 }),
    );
    const api = new TelegramApi("tok", { fetchImpl });
    const msg = await api.sendMessage({ chatId: 1, text: "hi" });
    expect(msg.message_id).toBe(7);
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(String(call[0])).toContain("api.telegram.org/bot");
    expect(JSON.parse(String(call[1]!.body))).toMatchObject({ chat_id: 1, text: "hi" });
  });

  it("calls the fetch implementation with the global execution context", async () => {
    const fetchImpl = vi.fn(function (this: unknown) {
      expect(this).toBe(globalThis);
      return Promise.resolve({
        status: 200,
        json: async () => okResult({ message_id: 8, chat: { id: 1, type: "private" }, date: 1 }),
      } as Response);
    }) as unknown as typeof fetch;
    const api = new TelegramApi("tok", { fetchImpl });
    await expect(api.sendMessage({ chatId: 1, text: "context check" })).resolves.toMatchObject({
      message_id: 8,
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("does not leak the token into the URL path check (token is in the path by API design)", async () => {
    // The Bot API requires the token in the request path; the guarantee is
    // that the token is never logged. This test pins the URL shape.
    const fetchImpl = stubFetch(okResult(true));
    const api = new TelegramApi("secret-token", { fetchImpl });
    await api.answerCallbackQuery({ callbackQueryId: "q1" });
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(String(call[0])).toBe("https://api.telegram.org/botsecret-token/answerCallbackQuery");
  });

  it("classifies 429 as retryable with retry_after", async () => {
    const fetchImpl = stubFetch(
      {
        ok: false,
        error_code: 429,
        description: "Too Many Requests",
        parameters: { retry_after: 12 },
      },
      429,
    );
    const api = new TelegramApi("tok", { fetchImpl });
    const err = await api.sendMessage({ chatId: 1, text: "hi" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TelegramRetryableError);
    expect((err as TelegramRetryableError).retryAfterSeconds).toBe(12);
  });

  it("classifies 5xx as retryable", async () => {
    const fetchImpl = stubFetch({ ok: false, error_code: 502, description: "Bad Gateway" }, 502);
    const api = new TelegramApi("tok", { fetchImpl });
    await expect(api.sendMessage({ chatId: 1, text: "hi" })).rejects.toBeInstanceOf(
      TelegramRetryableError,
    );
  });

  it("classifies 4xx as permanent", async () => {
    const fetchImpl = stubFetch(
      { ok: false, error_code: 400, description: "Bad Request: chat not found" },
      400,
    );
    const api = new TelegramApi("tok", { fetchImpl });
    const err = await api.sendMessage({ chatId: 1, text: "hi" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TelegramPermanentError);
    expect((err as TelegramPermanentError).code).toBe(400);
  });

  it("keeps the timeout active while reading the response body", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => ({
      status: 200,
      json: async () =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    })) as unknown as typeof fetch;
    const api = new TelegramApi("tok", { fetchImpl, timeoutMs: 5 });
    await expect(api.sendMessage({ chatId: 1, text: "hi" })).rejects.toBeInstanceOf(
      TelegramRetryableError,
    );
  });

  it("classifies network failures as retryable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const api = new TelegramApi("tok", { fetchImpl });
    await expect(api.sendMessage({ chatId: 1, text: "hi" })).rejects.toBeInstanceOf(
      TelegramRetryableError,
    );
  });

  it("normalizes 'message is not modified' to a null edit result", async () => {
    const fetchImpl = stubFetch({
      ok: false,
      error_code: 400,
      description: "Bad Request: message is not modified",
    });
    const api = new TelegramApi("tok", { fetchImpl });
    await expect(
      api.editMessageText({ chatId: 1, messageId: 5, text: "same" }),
    ).resolves.toBeNull();
    await expect(
      api.editMessageReplyMarkup({ chatId: 1, messageId: 5, replyMarkup: { inline_keyboard: [] } }),
    ).resolves.toBe(true);
  });

  it("answerCallbackQuery never throws", async () => {
    const fetchImpl = stubFetch({ ok: false, error_code: 400, description: "Bad Request" });
    const api = new TelegramApi("tok", { fetchImpl });
    await expect(api.answerCallbackQuery({ callbackQueryId: "q1", text: "x" })).resolves.toBe(
      false,
    );
  });

  it("sendDocument uploads via multipart with a 1024-char caption cap", async () => {
    const fetchImpl = stubFetch(
      okResult({
        message_id: 9,
        chat: { id: 1, type: "private" },
        date: 1,
        document: { file_id: "fid" },
      }),
    );
    const api = new TelegramApi("tok", { fetchImpl });
    const content = new TextEncoder().encode("hello").buffer;
    const msg = await api.sendDocument({
      chatId: 1,
      file: { kind: "upload", filename: "a.txt", content, contentType: "text/plain" },
      caption: "x".repeat(2000),
    });
    expect(msg.document?.file_id).toBe("fid");
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const form = call[1]!.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect((form.get("caption") as string).length).toBe(1024);
    expect(form.get("document")).toBeInstanceOf(Blob);
  });

  it("sendDocument resends by file_id without upload bytes", async () => {
    const fetchImpl = stubFetch(
      okResult({ message_id: 10, chat: { id: 1, type: "private" }, date: 1 }),
    );
    const api = new TelegramApi("tok", { fetchImpl });
    await api.sendDocument({ chatId: 1, file: { kind: "file_id", fileId: "fid-123" } });
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const form = call[1]!.body as FormData;
    expect(form.get("document")).toBe("fid-123");
  });
});
