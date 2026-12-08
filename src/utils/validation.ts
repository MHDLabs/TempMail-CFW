const NAME_RE = /^[a-zA-Z0-9_-]+$/;

export function isValidLocalPart(name: string, maxLength = 32): boolean {
  if (!name || typeof name !== "string") return false;
  if (name.length < 3 || name.length > maxLength) return false;
  return NAME_RE.test(name);
}

/** Escape dynamic text for inclusion in Telegram HTML / Rich HTML. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Escape a user search term for a SQL LIKE pattern (%, _ and \). */
export function escapeLike(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

const DOMAIN_RE =
  /^(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))*\.[A-Za-z]{2,}$/;

export function isValidDomain(name: string): boolean {
  return DOMAIN_RE.test(name.trim().toLowerCase());
}

/** Parse a Telegram numeric user ID from free-form input. */
export function parseTelegramId(input: string): number | null {
  const m = input.trim().match(/^[0-9]{1,20}$/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}
