import { escapeHtml } from "../utils/validation";
import type { InlineKeyboardButton, InlineKeyboardMarkup, InputRichMessage } from "./types";

/**
 * Presentation adapter (business logic stays independent of the format).
 *
 * Screens are built from escaped fragments via the helpers below, then
 * rendered two ways:
 *  - Rich: `sendRichMessage` / `editMessageText` with InputRichMessage `html`
 *    (verified tags: h2/h3, p, pre, table, details, tg-button/tg-button-row,
 *    tg-time; `is_rtl` for Persian), buttons inline in the content.
 *  - Standard: `sendMessage` with parse_mode HTML + InlineKeyboardMarkup,
 *    used when the rich call fails or the dashboard message is standard.
 *
 * All dynamic values must pass through `esc`/`b`/`code`/`pre` so untrusted
 * email content can never inject markup or controls.
 */

export function esc(s: string | null | undefined): string {
  return escapeHtml(s ?? "");
}

export function b(s: string | null | undefined): string {
  return `<b>${esc(s)}</b>`;
}

export function code(s: string | null | undefined): string {
  return `<code>${esc(s)}</code>`;
}

export function pre(s: string | null | undefined): string {
  return `<pre>${esc(s)}</pre>`;
}

export type ScreenButton =
  | { kind: "callback"; label: string; data: string; style?: "primary" | "danger" | "success" }
  | { kind: "copy"; label: string; text: string }
  | { kind: "url"; label: string; url: string };

export interface ScreenSection {
  heading?: string;
  /** Safe HTML fragment (built with esc/b/code/pre). */
  bodyHtml: string;
  details?: { summary: string; bodyHtml: string };
}

export interface Screen {
  title: string;
  introHtml?: string;
  sections: ScreenSection[];
  /** Plain-text cells; the renderer escapes them. */
  table?: { headers: string[]; rows: string[][]; compact?: boolean };
  footerHtml?: string;
  buttons: ScreenButton[][];
  isRtl: boolean;
  disableNotification?: boolean;
}

const RICH_LIMIT = 32_000;
const STD_LIMIT = 3_900;

function renderRichHtml(screen: Screen): string {
  const parts: string[] = [];
  parts.push(`<h2>${esc(screen.title)}</h2>`);
  if (screen.introHtml) parts.push(`<p>${screen.introHtml}</p>`);
  for (const section of screen.sections) {
    if (section.heading) parts.push(`<h3>${esc(section.heading)}</h3>`);
    parts.push(`<p>${section.bodyHtml}</p>`);
    if (section.details) {
      parts.push(
        `<details><summary>${esc(section.details.summary)}</summary>${section.details.bodyHtml}</details>`,
      );
    }
  }
  if (screen.table) {
    const { headers, rows, compact } = screen.table;
    const attrs = compact ? " compact" : "";
    const head = headers.map((h) => `<th>${esc(h)}</th>`).join("");
    const body = rows
      .map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`)
      .join("");
    parts.push(`<table${attrs}><tr>${head}</tr>${body}</table>`);
  }
  if (screen.footerHtml) parts.push(`<footer>${screen.footerHtml}</footer>`);
  for (const row of screen.buttons) {
    const buttons = row
      .map((btn) => {
        if (btn.kind === "callback") {
          const style = btn.style ? ` style="${btn.style}"` : "";
          return `<tg-button type="callback_data"${style} data="${esc(btn.data)}">${esc(btn.label)}</tg-button>`;
        }
        if (btn.kind === "copy") {
          return `<tg-button type="copy_text" text="${esc(btn.text)}">${esc(btn.label)}</tg-button>`;
        }
        return `<tg-button type="url" url="${esc(btn.url)}">${esc(btn.label)}</tg-button>`;
      })
      .join("");
    parts.push(`<tg-button-row>${buttons}</tg-button-row>`);
  }
  const html = parts.join("\n");
  return html.length > RICH_LIMIT ? html.slice(0, RICH_LIMIT) : html;
}

function renderFallbackText(screen: Screen): string {
  const lines: string[] = [];
  lines.push(`<b>${esc(screen.title)}</b>`);
  if (screen.introHtml) lines.push(stripRichTags(screen.introHtml));
  for (const section of screen.sections) {
    if (section.heading) lines.push(`\n<b>${esc(section.heading)}</b>`);
    lines.push(stripRichTags(section.bodyHtml));
    if (section.details) {
      lines.push(`\n<b>${esc(section.details.summary)}</b>`);
      lines.push(stripRichTags(section.details.bodyHtml));
    }
  }
  if (screen.table) {
    lines.push("");
    for (const row of screen.table.rows) {
      lines.push(
        row.map((cell, i) => `${esc(screen.table!.headers[i] ?? "")}: ${esc(cell)}`).join("  ·  "),
      );
    }
  }
  if (screen.footerHtml) lines.push(`\n${stripRichTags(screen.footerHtml)}`);
  let text = lines.join("\n");
  if (text.length > STD_LIMIT) {
    const cut = text.lastIndexOf("\n", STD_LIMIT);
    text = `${text.slice(0, cut > 0 ? cut : STD_LIMIT)}\n…`;
  }
  return text;
}

/** Keep only the small safe subset (b/code/pre) used in screen fragments. */
function stripRichTags(html: string): string {
  return html.replace(
    /<\/?(h[1-6]|p|details|summary|table|tr|th|td|footer|tg-[a-z-]+|blockquote|aside|div|span|ul|ol|li|hr|br)[^>]*>/gi,
    (m) => {
      if (/^<br/i.test(m)) return "\n";
      if (/^<\/(p|h[1-6]|li|tr|div)>/i.test(m)) return "\n";
      return "";
    },
  );
}

function screenToKeyboard(screen: Screen): InlineKeyboardMarkup | undefined {
  if (screen.buttons.length === 0) return undefined;
  const keyboard: InlineKeyboardButton[][] = screen.buttons.map((row) =>
    row.map((btn): InlineKeyboardButton => {
      if (btn.kind === "callback") return { text: btn.label, callback_data: btn.data };
      if (btn.kind === "copy") return { text: btn.label, copy_text: { text: btn.text } };
      return { text: btn.label, url: btn.url };
    }),
  );
  return { inline_keyboard: keyboard };
}

export function toRichMessage(screen: Screen): InputRichMessage {
  return {
    html: renderRichHtml(screen),
    is_rtl: screen.isRtl,
    skip_entity_detection: true,
  };
}

export function toFallback(screen: Screen): { text: string; replyMarkup?: InlineKeyboardMarkup } {
  return { text: renderFallbackText(screen), replyMarkup: screenToKeyboard(screen) };
}
