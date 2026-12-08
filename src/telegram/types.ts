/**
 * Typed subset of the Telegram Bot API (Bot API 10.5, core.telegram.org/bots/api)
 * covering only the methods this service uses. Field names were verified
 * against the official reference on 2026-12-08; no speculative methods.
 */

export interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}

export interface TgChat {
  id: number;
  type: "private" | "group" | "supergroup" | "channel";
}

export interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  date: number;
  text?: string;
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
}

export interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  inline_message_id?: string;
  data?: string;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  copy_text?: { text: string };
  url?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export type InputRichMessage = {
  html?: string;
  markdown?: string;
  blocks?: unknown[];
  is_rtl?: boolean;
  skip_entity_detection?: boolean;
};

export interface TgApiMessage {
  message_id: number;
  chat: TgChat;
  date: number;
  text?: string;
  document?: { file_id: string };
}

export interface TgApiErrorBody {
  ok: false;
  error_code: number;
  description: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}

export type TgApiResult<T> = { ok: true; result: T } | TgApiErrorBody;
