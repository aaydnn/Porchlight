# Porchlight — CP0 (Skeleton)

After-hours conversational intake widget for small professional offices. Porchlight sits on a
client's website as a chat bubble, answers a handful of approved FAQs, and captures leads while
the office is closed.

**CP0 exit gate:** a stranger can open a test page, chat with a fake law office
(Hartwell & Finch Family Law), get streamed replies, and every conversation turn lands in D1.

## Layout

```
worker/       Cloudflare Worker — the single POST /chat endpoint (TypeScript)
widget/       Embeddable widget (plain JS, one <script> tag, no build step)
migrations/   D1 SQL migrations (schema + seed)
test-page/    Static HTML page simulating a client's website
docs/         Empty for now (packet gets committed here later)
wrangler.toml Worker config + D1 binding
```

## Setup

Prereqs: Node 20+, a Cloudflare account, an Anthropic API key.

```sh
npm install

# 1. Create the D1 database, then paste the returned database_id into wrangler.toml
npx wrangler d1 create porchlight

# 2. Apply migrations (creates the 4 tables and seeds the test-law-office client)
npx wrangler d1 migrations apply porchlight --local     # local dev DB
npx wrangler d1 migrations apply porchlight --remote    # the real D1 (before deploy)

# 3. Anthropic API key — NEVER commit it.
#    For the deployed Worker:
npx wrangler secret put ANTHROPIC_API_KEY
#    For local dev, create a .dev.vars file (gitignored):
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .dev.vars

# 4. Run the Worker locally
npx wrangler dev            # serves http://localhost:8787
```

## Open the test page

The test page is plain static HTML. With `wrangler dev` running, serve the repo root and open it:

```sh
npx serve .                 # or: python3 -m http.server 8099
# then visit http://localhost:3000/test-page/  (or :8099/test-page/)
```

Opening `test-page/index.html` directly from disk (file://) also works — CORS is permissive
in CP0. The widget posts to `http://localhost:8787/chat` by default; to point it elsewhere
(e.g. a deployed Worker), change the `data-endpoint` attribute on the script tag at the bottom
of the page.

## Manual test script

1. Open the test page and click the chat bubble (bottom-right).
2. Ask: **"Are you open on Saturdays?"** → expect a short streamed reply saying the office is
   closed weekends, open Mon–Fri 9–5.
3. Ask: **"Where can I park?"** → expect the free lot behind the building on Elm St.
4. Ask an off-fact-sheet question: **"How much is a divorce?"** → expect the assistant to defer
   to the team calling back and ask for your name and phone number (no invented pricing, no
   legal advice).
5. Confirm all six message rows exist in D1 under one conversation:

```sh
npx wrangler d1 execute porchlight --local \
  --command "SELECT conversation_id, role, substr(content, 1, 60) AS content, created_at FROM messages ORDER BY created_at"
```

You should see 3 `user` rows and 3 `assistant` rows sharing one `conversation_id`, plus one row in
`conversations`:

```sh
npx wrangler d1 execute porchlight --local --command "SELECT * FROM conversations"
```

(Use `--remote` instead of `--local` to inspect the deployed database.)

## Deploy

```sh
npx wrangler d1 migrations apply porchlight --remote
npx wrangler deploy         # prints your workers.dev URL
```

No code changes needed — update the test page's `data-endpoint` to
`https://<your-worker>.workers.dev/chat` and host the page anywhere (or open it from disk).

## API

`POST /chat` — the only endpoint.

Request: `{ "conversation_id": "optional-uuid", "message": "text (≤2000 chars)" }`.
Omitting `conversation_id` creates a new conversation for the hard-coded `test-law-office`
client; the new id is returned in the first SSE event.

Response: `text/event-stream`

```
event: meta   data: {"conversation_id": "..."}   (always first)
event: delta  data: {"text": "..."}              (repeated, token-by-token)
event: done   data: {}                           (stream finished, turns persisted)
event: error  data: {"message": "..."}           (something failed mid-stream)
```

Hygiene in CP0: rejects empty messages, caps message length at 2,000 chars, caps history at the
last 20 messages, permissive CORS. No auth, no rate limiting, no client keys yet.

## Deferred (deliberately not built in CP0)

- Lead extraction / structured `lead_captured` output → CP1
- Guardrailed system prompt + adversarial evals → CP1
- Email/SMS alerts, queues → CP1
- Multi-tenant config, per-client keys, origin allow-lists, KV cache → CP2
- Monday digest, cron triggers, kill switch → CP2
- Serving the test page + widget from the Worker itself (static assets) — convenient, but CP0
  keeps the client-site simulation as a plain static file
- Dashboards, admin UI, analytics
