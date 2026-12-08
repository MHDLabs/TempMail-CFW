import type { TelegramApi, TelegramPermanentError } from "./api";
import { TelegramRetryableError } from "./api";
import { toFallback, type Screen } from "./rich";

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
  // Telegram Bot API has no sendRichMessage method. Use the supported
  // sendMessage endpoint and its standard HTML + inline-keyboard representation.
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
  } catch (err) {
    if (err instanceof TelegramRetryableError) throw err;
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
  const fallback = toFallback(screen);
  try {
    await api.editMessageText({
      chatId,
      messageId,
      text: fallback.text,
      replyMarkup: fallback.replyMarkup,
    });
    return { messageId, kind: "std" };
  } catch (err) {
    if (err instanceof TelegramRetryableError) throw err;
    // Legacy rich dashboards cannot be edited through the standard Bot API;
    // the caller will send a fresh standard message instead.
    if (isUneditable(err) || kind === "rich") return null;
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
