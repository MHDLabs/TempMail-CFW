import type { TelegramApi, TelegramPermanentError } from "./api";
import { TelegramRetryableError } from "./api";
import { toFallback, toRichMessage, type Screen } from "./rich";

export type DashboardKind = "rich" | "std";

export interface SentDashboard {
  messageId: number;
  kind: DashboardKind;
}

/**
 * Send a screen: try the verified Rich Messages API first, fall back to a
 * standard message + inline keyboard when Telegram rejects the rich call.
 * Retryable errors (429/5xx/network) propagate so the outbox can retry.
 */
export async function sendScreen(
  api: TelegramApi,
  chatId: number,
  screen: Screen,
): Promise<SentDashboard> {
  try {
    const msg = await api.sendRichMessage({
      chatId,
      richMessage: toRichMessage(screen),
      disableNotification: screen.disableNotification,
    });
    return { messageId: msg.message_id, kind: "rich" };
  } catch (err) {
    if (err instanceof TelegramRetryableError) throw err;
    const fallback = toFallback(screen);
    try {
      const msg = await api.sendMessage({
        chatId,
        text: fallback.text,
        parseMode: "HTML",
        replyMarkup: fallback.replyMarkup,
        disableNotification: screen.disableNotification,
      });
      return { messageId: msg.message_id, kind: "std" };
    } catch (err2) {
      if (err2 instanceof TelegramRetryableError) throw err2;
      // Last resort: plain text without parse_mode (entity errors in fallback).
      const msg = await api.sendMessage({
        chatId,
        text: fallback.text.replace(/<[^>]+>/g, ""),
        replyMarkup: fallback.replyMarkup,
        disableNotification: screen.disableNotification,
      });
      return { messageId: msg.message_id, kind: "std" };
    }
  }
}

/**
 * Edit a dashboard message in place. Returns null when the message can no
 * longer be edited (deleted, too old, wrong type) so the caller sends a
 * replacement. Returns the (possibly unchanged) dashboard reference otherwise.
 */
export async function editScreen(
  api: TelegramApi,
  chatId: number,
  messageId: number,
  kind: DashboardKind,
  screen: Screen,
): Promise<SentDashboard | null> {
  try {
    if (kind === "rich") {
      await api.editMessageText({ chatId, messageId, richMessage: toRichMessage(screen) });
    } else {
      const fallback = toFallback(screen);
      await api.editMessageText({
        chatId,
        messageId,
        text: fallback.text,
        replyMarkup: fallback.replyMarkup,
      });
    }
    return { messageId, kind };
  } catch (err) {
    if (err instanceof TelegramRetryableError) throw err;
    if (kind === "rich") {
      // The original may have been a rich message the client can no longer
      // edit as rich, or rich editing may be rejected: try a standard edit.
      try {
        const fallback = toFallback(screen);
        await api.editMessageText({
          chatId,
          messageId,
          text: fallback.text,
          replyMarkup: fallback.replyMarkup,
        });
        return { messageId, kind: "std" };
      } catch (err2) {
        if (err2 instanceof TelegramRetryableError) throw err2;
        if (isUneditable(err2)) return null;
        return null;
      }
    }
    if (isUneditable(err)) return null;
    return null;
  }
}

function isUneditable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /message to edit not found|message can't be edited|message_id_invalid|message not found|bad request/i.test(
    message,
  );
}

export type { TelegramPermanentError };
