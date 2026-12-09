-- 0005: ownership token for outbox leases.
ALTER TABLE notification_outbox ADD COLUMN lease_token TEXT;
