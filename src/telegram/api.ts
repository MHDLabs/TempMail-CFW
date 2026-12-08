import { log } from "../utils/log";
import type { InlineKeyboardMarkup, InputRichMessage, TgApiMessage, TgApiResult } from "./types";

/**
 * Centralized Telegram Bot API transport.
 *
 * - One place builds every request; the bot token never appears in logs.
 * - Timeouts bound every call; network/5xx/429 are classified retryable.
 * - 429 `retry_after` is surfaced so callers (outbox) can honor it.
 * - "message is not modified" is normalized to success: an edit that
 *   changes nothing is not an error.
 */
export class TelegramRetryableError extends Error {
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 0) {
    super(message);
    this.name = "TelegramRetryableError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class TelegramPermanentError extends Error {
  readonly code: number;
  constructor(message: string, code: number) {
    super(message);
    this.name = "TelegramPermanentError";
    this.code = code;
  }
}

const BASE = "https://api.telegram.org/bot";

export interface TelegramApiOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class TelegramApi {
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(token: string, options: TelegramApiOptions = {}) {
    this.token = token;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  private async call<T>(
    method: string,
    body: Record<string, unknown> | FormData,
    timeoutMs = this.timeoutMs,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      // Native fetch in Cloudflare Workers requires the global execution context.
      // Calling it as this.fetchImpl(...) binds this to TelegramApi and throws Illegal invocation.
      res = await this.fetchImpl.call(globalThis, `${BASE}${this.token}/${method}`, {
        method: "POST",
        body: body instanceof FormData ? body : JSON.stringify(body),
        headers: body instanceof FormData ? undefined : { "Content-Type": "application/json" },
        signal: controller.signal,
      });
    } catch (err) {
      throw new TelegramRetryableError(
        `telegram network error (${method}): ${err instanceof Error ? err.message : "unknown"}`,
      );
    } finally {
      clearTimeout(timer);
    }

    let parsed: TgApiResult<T>;
    try {
      parsed = (await res.json()) as TgApiResult<T>;
    } catch {
      throw new TelegramRetryableError(
        `telegram unreadable response (${method}, http ${res.status})`,
      );
    }

    if (parsed.ok) return parsed.result;

    const description = parsed.description || "unknown Telegram error";
    if (parsed.error_code === 429) {
      throw new TelegramRetryableError(
        `telegram rate limited (${method}): ${description}`,
        parsed.parameters?.retry_after ?? 0,
      );
    }
    if (parsed.error_code >= 500) {
      throw new TelegramRetryableError(`telegram server error (${method}): ${description}`);
    }
    if (/message is not modified/i.test(description)) {
      // Callers treat this as success; for edit methods the caller supplies
      // a fallback result. Here we throw a marker the edit helpers catch.
      throw new MessageNotModifiedError(description);
    }
    throw new TelegramPermanentError(description, parsed.error_code);
  }

  async sendMessage(params: {
    chatId: number;
    text: string;
    parseMode?: "HTML";
    replyMarkup?: InlineKeyboardMarkup;
    disableNotification?: boolean;
  }): Promise<TgApiMessage> {
    return this.call<TgApiMessage>("sendMessage", {
      chat_id: params.chatId,
      text: params.text,
      ...(params.parseMode ? { parse_mode: params.parseMode } : {}),
      ...(params.replyMarkup ? { reply_markup: params.replyMarkup } : {}),
      ...(params.disableNotification ? { disable_notification: true } : {}),
    });
  }

  async sendRichMessage(params: {
    chatId: number;
    richMessage: InputRichMessage;
    replyMarkup?: InlineKeyboardMarkup;
    disableNotification?: boolean;
  }): Promise<TgApiMessage> {
    return this.call<TgApiMessage>("sendRichMessage", {
      chat_id: params.chatId,
      rich_message: params.richMessage,
      ...(params.replyMarkup ? { reply_markup: params.replyMarkup } : {}),
      ...(params.disableNotification ? { disable_notification: true } : {}),
    });
  }

  async editMessageText(params: {
    chatId: number;
    messageId: number;
    text?: string;
    richMessage?: InputRichMessage;
    replyMarkup?: InlineKeyboardMarkup;
  }): Promise<TgApiMessage | null> {
    try {
      return await this.call<TgApiMessage>("editMessageText", {
        chat_id: params.chatId,
        message_id: params.messageId,
        ...(params.richMessage
          ? { rich_message: params.richMessage }
          : { text: params.text ?? "", parse_mode: "HTML" }),
        ...(params.replyMarkup ? { reply_markup: params.replyMarkup } : {}),
      });
    } catch (err) {
      if (err instanceof MessageNotModifiedError) return null;
      throw err;
    }
  }

  async editMessageReplyMarkup(params: {
    chatId: number;
    messageId: number;
    replyMarkup: InlineKeyboardMarkup;
  }): Promise<boolean> {
    try {
      await this.call<true>("editMessageReplyMarkup", {
        chat_id: params.chatId,
        message_id: params.messageId,
        reply_markup: params.replyMarkup,
      });
      return true;
    } catch (err) {
      if (err instanceof MessageNotModifiedError) return true;
      throw err;
    }
  }

  async answerCallbackQuery(params: {
    callbackQueryId: string;
    text?: string;
    showAlert?: boolean;
  }): Promise<boolean> {
    try {
      await this.call<true>("answerCallbackQuery", {
        callback_query_id: params.callbackQueryId,
        ...(params.text ? { text: params.text.slice(0, 200) } : {}),
        ...(params.showAlert ? { show_alert: true } : {}),
      });
      return true;
    } catch (err) {
      // Answering must never fail the update: log (no user content) and continue.
      log("warn", "answerCallbackQuery failed", {
        error: err instanceof Error ? err.message : "unknown",
      });
      return false;
    }
  }

  async deleteMessage(chatId: number, messageId: number): Promise<boolean> {
    try {
      await this.call<true>("deleteMessage", { chat_id: chatId, message_id: messageId });
      return true;
    } catch (err) {
      if (err instanceof TelegramPermanentError) return false;
      throw err;
    }
  }

  /**
   * Upload a document. `file` is either a fresh upload ({filename, content, contentType})
   * or a previously stored Telegram file_id for resend.
   */
  async sendDocument(params: {
    chatId: number;
    file:
      | { kind: "upload"; filename: string; content: ArrayBuffer; contentType: string }
      | { kind: "file_id"; fileId: string };
    caption?: string;
    replyMarkup?: InlineKeyboardMarkup;
    disableNotification?: boolean;
  }): Promise<TgApiMessage> {
    const form = new FormData();
    form.append("chat_id", String(params.chatId));
    if (params.file.kind === "upload") {
      form.append(
        "document",
        new Blob([params.file.content], { type: params.file.contentType }),
        params.file.filename,
      );
    } else {
      form.append("document", params.file.fileId);
    }
    if (params.caption) {
      form.append("caption", params.caption.slice(0, 1024));
      form.append("parse_mode", "HTML");
    }
    if (params.replyMarkup) form.append("reply_markup", JSON.stringify(params.replyMarkup));
    if (params.disableNotification) form.append("disable_notification", "true");
    return this.call<TgApiMessage>("sendDocument", form, 30_000);
  }
}

export class MessageNotModifiedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MessageNotModifiedError";
  }
}
