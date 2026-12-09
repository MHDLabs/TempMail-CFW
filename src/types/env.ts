export interface Env {
  DB: D1Database;
  /** Comma-separated seed domains; the D1 `domains` table is authoritative once populated. */
  EMAIL_DOMAINS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_ADMIN_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  INBOX_TTL_SECONDS?: string;
  MIN_LIFETIME_SECONDS?: string;
  MAX_LIFETIME_SECONDS?: string;
  MAX_ACTIVE_INBOXES?: string;
  MAX_MESSAGES_PER_INBOX?: string;
  MAX_MESSAGE_SIZE_BYTES?: string;
  MAX_BODY_CHARS?: string;
  MAX_NAME_LENGTH?: string;
  MAX_ATTACHMENT_SIZE_BYTES?: string;
  MAX_ATTACHMENTS_TOTAL_BYTES?: string;
  MAX_PENDING_ATTACHMENT_BYTES?: string;
  MAX_DELIVERY_ATTEMPTS?: string;
  WORKER_VERSION?: string;
}

export type Language = "fa" | "en";

export interface Settings {
  maxActiveInboxesPerUser: number;
  defaultLifetimeSeconds: number;
  minLifetimeSeconds: number;
  maxLifetimeSeconds: number;
  maxMessagesPerInbox: number;
  maxMessageSizeBytes: number;
  maxBodyChars: number;
  maxNameLength: number;
  maxAttachmentSizeBytes: number;
  maxAttachmentsTotalBytes: number;
  maxPendingAttachmentBytes: number;
  maxDeliveryAttempts: number;
  attachmentRetentionSeconds: number;
}

export const SETTING_DEFAULTS: Settings = {
  maxActiveInboxesPerUser: 5,
  defaultLifetimeSeconds: 86_400,
  minLifetimeSeconds: 300,
  maxLifetimeSeconds: 604_800,
  maxMessagesPerInbox: 50,
  maxMessageSizeBytes: 1_048_576,
  maxBodyChars: 200_000,
  maxNameLength: 32,
  maxAttachmentSizeBytes: 524_288,
  maxAttachmentsTotalBytes: 786_432,
  maxPendingAttachmentBytes: 20_971_520,
  maxDeliveryAttempts: 5,
  attachmentRetentionSeconds: 86_400,
};

/** Setting key (D1 `settings` table) -> Settings field. */
export const SETTING_KEYS: Record<keyof Settings, string> = {
  maxActiveInboxesPerUser: "max_active_inboxes_per_user",
  defaultLifetimeSeconds: "default_lifetime_seconds",
  minLifetimeSeconds: "min_lifetime_seconds",
  maxLifetimeSeconds: "max_lifetime_seconds",
  maxMessagesPerInbox: "max_messages_per_inbox",
  maxMessageSizeBytes: "max_message_size_bytes",
  maxBodyChars: "max_body_chars",
  maxNameLength: "max_name_length",
  maxAttachmentSizeBytes: "max_attachment_size_bytes",
  maxAttachmentsTotalBytes: "max_attachments_total_bytes",
  maxPendingAttachmentBytes: "max_pending_attachment_bytes",
  maxDeliveryAttempts: "max_delivery_attempts",
  attachmentRetentionSeconds: "attachment_retention_seconds",
};

export interface UserRow {
  telegram_id: number;
  username: string | null;
  first_name: string | null;
  language: Language;
  status: "pending" | "approved" | "disabled";
  is_admin: number;
  created_at: string;
  updated_at: string;
  last_seen_at: string | null;
  note: string | null;
}

export interface DomainRow {
  id: string;
  name: string;
  created_at: string;
  is_active: number;
  updated_at: string | null;
}

export interface InboxRow {
  id: string;
  domain_id: string;
  local_part: string;
  address: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
  message_count: number;
  user_id: number | null;
  status: "active" | "disabled";
  display_name: string | null;
}

export interface MessageRow {
  id: string;
  inbox_id: string;
  message_id_header: string | null;
  from_addr: string | null;
  to_addr: string | null;
  subject: string | null;
  date: string | null;
  text_body: string | null;
  html_body: string | null;
  otp_code: string | null;
  otp_kind: string | null;
  otp_source: string | null;
  size_bytes: number | null;
  created_at: string;
  dedup_hash: string | null;
  skipped_attachments: number;
}

export interface AttachmentRow {
  id: string;
  message_id: string;
  filename: string | null;
  content_type: string | null;
  size_bytes: number;
  content_disposition: string | null;
  content_id: string | null;
  is_inline: number;
  created_at: string;
  data: ArrayBuffer | null;
  telegram_file_id: string | null;
  status: "pending" | "delivered" | "failed" | "skipped" | "expired";
  suspicious: number;
  warning: string | null;
  attempts: number;
  error: string | null;
}

export interface OutboxRow {
  id: string;
  kind: "notify" | "attachment";
  inbox_id: string | null;
  message_id: string | null;
  attachment_id: string | null;
  chat_id: number;
  payload: string;
  status: "pending" | "processing" | "done" | "failed";
  attempts: number;
  next_attempt_at: string;
  leased_until: string | null;
  lease_token: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}
