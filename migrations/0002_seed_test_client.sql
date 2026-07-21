-- Migration number: 0002
-- Seed the single hard-coded CP0 tenant.

INSERT INTO clients (id, name, created_at)
VALUES ('test-law-office', 'Hartwell & Finch Family Law', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
