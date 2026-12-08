-- 0004: optional user-defined Inbox label; independent from the email local part.
ALTER TABLE inboxes ADD COLUMN display_name TEXT;
