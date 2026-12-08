import type { TelegramApi } from "../../src/telegram/api";
import type {
  InlineKeyboardMarkup,
  InputRichMessage,
  TgApiMessage,
} from "../../src/telegram/types";

/** Recorded Telegram call, in order. */
export interface FakeCall {
  method: string;
  params: Record<string, unknown>;
}

function makeMessage(chatId: number, messageId: number): TgApiMessage {
  return { message_id: messageId, chat: { id: chatId, type: "private" }, date: 1_700_000_000 };
}

/**
 * In-memory Telegram API double. Records every call; can be scripted to
 * throw per method so retry/backoff/fallback paths are exercised without
 * touching the real Bot API.
 */
export class FakeTelegramApi {
  calls: FakeCall[] = [];
  /** message_id counter for new messages. */
  nextMessageId = 100;
  /** file_id returned for document uploads/resends. */
  documentFileId = "fake-file-id-1";
  /** When set, the next call to `method` throws this error (once). */
  failNext: Map<string, Error> = new Map();
  /** When set, every call to `method` throws this error. */
  failAlways: Map<string, Error> = new Map();

  private check(method: string): void {
    const once = this.failNext.get(method);
    if (once) {
      this.failNext.delete(method);
      throw once;
    }
    const always = this.failAlways.get(method);
    if (always) throw always;
  }

  async sendMessage(params: {
    chatId: number;
    text: string;
    parseMode?: "HTML";
    replyMarkup?: InlineKeyboardMarkup;
    disableNotification?: boolean;
  }): Promise<TgApiMessage> {
    this.check("sendMessage");
    const messageId = this.nextMessageId++;
    this.calls.push({ method: "sendMessage", params: { ...params, messageId } });
    return makeMessage(params.chatId, messageId);
  }

  async sendRichMessage(params: {
    chatId: number;
    richMessage: InputRichMessage;
    replyMarkup?: InlineKeyboardMarkup;
    disableNotification?: boolean;
  }): Promise<TgApiMessage> {
    this.check("sendRichMessage");
    const messageId = this.nextMessageId++;
    this.calls.push({ method: "sendRichMessage", params: { ...params, messageId } });
    return makeMessage(params.chatId, messageId);
  }

  async editMessageText(params: {
    chatId: number;
    messageId: number;
    text?: string;
    richMessage?: InputRichMessage;
    replyMarkup?: InlineKeyboardMarkup;
  }): Promise<TgApiMessage | null> {
    this.check("editMessageText");
    this.calls.push({ method: "editMessageText", params: { ...params } });
    return makeMessage(params.chatId, params.messageId);
  }

  async editMessageReplyMarkup(params: {
    chatId: number;
    messageId: number;
    replyMarkup: InlineKeyboardMarkup;
  }): Promise<boolean> {
    this.check("editMessageReplyMarkup");
    this.calls.push({ method: "editMessageReplyMarkup", params: { ...params } });
    return true;
  }

  async answerCallbackQuery(params: {
    callbackQueryId: string;
    text?: string;
    showAlert?: boolean;
  }): Promise<boolean> {
    this.calls.push({ method: "answerCallbackQuery", params: { ...params } });
    return true;
  }

  async deleteMessage(chatId: number, messageId: number): Promise<boolean> {
    this.calls.push({ method: "deleteMessage", params: { chatId, messageId } });
    return true;
  }

  async sendDocument(params: {
    chatId: number;
    file:
      | { kind: "upload"; filename: string; content: ArrayBuffer; contentType: string }
      | { kind: "file_id"; fileId: string };
    caption?: string;
    replyMarkup?: InlineKeyboardMarkup;
    disableNotification?: boolean;
  }): Promise<TgApiMessage> {
    this.check("sendDocument");
    const messageId = this.nextMessageId++;
    this.calls.push({ method: "sendDocument", params: { ...params, messageId } });
    return {
      ...makeMessage(params.chatId, messageId),
      document: { file_id: this.documentFileId },
    } as TgApiMessage;
  }

  /** Last call of a method, if any. */
  last(method: string): FakeCall | undefined {
    for (let i = this.calls.length - 1; i >= 0; i -= 1) {
      if (this.calls[i]!.method === method) return this.calls[i];
    }
    return undefined;
  }

  count(method: string): number {
    return this.calls.filter((c) => c.method === method).length;
  }

  asApi(): TelegramApi {
    return this as unknown as TelegramApi;
  }
}

/** Build a minimal private-chat message update. */
export function messageUpdate(
  updateId: number,
  userId: number,
  text: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    update_id: updateId,
    message: {
      message_id: updateId + 1000,
      from: { id: userId, is_bot: false, first_name: "Test" },
      chat: { id: userId, type: "private" },
      date: 1_700_000_000,
      text,
      ...extra,
    },
  };
}

/** Build a callback-query update carrying raw callback data. */
export function callbackUpdate(
  updateId: number,
  userId: number,
  data: string,
  messageId = 50,
): Record<string, unknown> {
  return {
    update_id: updateId,
    callback_query: {
      id: `cbq-${updateId}`,
      from: { id: userId, is_bot: false, first_name: "Test" },
      message: {
        message_id: messageId,
        chat: { id: userId, type: "private" },
        date: 1_700_000_000,
        text: "dashboard",
      },
      data,
    },
  };
}

/** Extract the registered callback data for a button with the given label prefix. */
export function callbackDataFor(
  api: FakeTelegramApi,
  method: string,
  labelIncludes: string,
): string | null {
  for (let i = api.calls.length - 1; i >= 0; i -= 1) {
    const call = api.calls[i]!;
    if (call.method !== method) continue;
    const markup = (call.params["replyMarkup"] ?? call.params["reply_markup"]) as
      InlineKeyboardMarkup | undefined;
    if (!markup) continue;
    for (const row of markup.inline_keyboard) {
      for (const btn of row) {
        if (btn.text.includes(labelIncludes) && btn.callback_data) return btn.callback_data;
      }
    }
  }
  return null;
}

/** Extract callback data from a Rich-HTML tg-button whose label matches. */
export function richCallbackDataFor(api: FakeTelegramApi, labelIncludes: string): string | null {
  const buttonRe =
    /<tg-button[^>]*type="callback_data"[^>]*data="([^"]+)"[^>]*>([^<]*)<\/tg-button>/g;
  for (let i = api.calls.length - 1; i >= 0; i -= 1) {
    const call = api.calls[i]!;
    const rich = call.params["richMessage"] as { html?: string } | undefined;
    const html = rich?.html ?? (call.params["text"] as string | undefined) ?? "";
    buttonRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = buttonRe.exec(html)) !== null) {
      if (m[2]!.includes(labelIncludes)) return m[1]!;
    }
  }
  return null;
}
