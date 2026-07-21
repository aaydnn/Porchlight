-- Migration number: 0001
-- Core schema. All tables are tenant-scoped by client_id from day one.
-- IDs are TEXT UUIDs; timestamps are ISO-8601 strings (UTC).

CREATE TABLE clients (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE conversations (
    id         TEXT PRIMARY KEY,
    client_id  TEXT NOT NULL REFERENCES clients(id),
    started_at TEXT NOT NULL,
    ended_at   TEXT
);

CREATE INDEX idx_conversations_client_id ON conversations(client_id);

CREATE TABLE messages (
    id              TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content         TEXT NOT NULL,
    created_at      TEXT NOT NULL
);

CREATE INDEX idx_messages_conversation_id ON messages(conversation_id);

-- Not populated until CP1 (lead extraction); created now so the schema is stable.
CREATE TABLE leads (
    id              TEXT PRIMARY KEY,
    client_id       TEXT NOT NULL REFERENCES clients(id),
    conversation_id TEXT NOT NULL REFERENCES conversations(id),
    name            TEXT,
    phone           TEXT,
    email           TEXT,
    reason          TEXT,
    created_at      TEXT NOT NULL
);

CREATE INDEX idx_leads_client_id ON leads(client_id);
CREATE INDEX idx_leads_conversation_id ON leads(conversation_id);
