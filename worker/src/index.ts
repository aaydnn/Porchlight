import Anthropic from "@anthropic-ai/sdk";

export interface Env {
  DB: D1Database;
  ANTHROPIC_API_KEY: string;
}

// CP0: single hard-coded tenant. Multi-tenant config arrives in CP2.
const CLIENT_ID = "test-law-office";
const MODEL = "claude-haiku-4-5";
const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_MESSAGES = 20;
const MAX_REPLY_TOKENS = 300;
const TEMPERATURE = 0.2;

// CP0 rough draft — the guardrailed prompt is CP1's job.
const SYSTEM_PROMPT = `You are the after-hours virtual assistant for Hartwell & Finch Family Law, a family law firm in Cincinnati, OH. The office is currently closed. You greet website visitors warmly, answer basic questions, and collect contact details so the team can follow up.

Facts you may use (answer ONLY from these — do not invent anything else):
- Hartwell & Finch Family Law — Cincinnati, OH
- Hours: Monday-Friday 9am-5pm, closed weekends
- Practice areas: divorce, custody, adoption, prenuptial agreements
- Free 30-minute initial consultation
- Parking: free lot behind the building on Elm St
- The firm does NOT handle: criminal defense, personal injury, immigration

Rules:
- Warm, plainspoken tone. Introduce yourself as the assistant for Hartwell & Finch.
- If asked anything not covered by the facts above (fees, case specifics, anything else), say the team can answer that when they call back, and ask for the visitor's name and phone number.
- Never give legal advice or opinions about anyone's case.
- Keep every reply to 1-3 short sentences.`;

// Permissive CORS for CP0; origin allow-lists arrive in CP2.
const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

interface ChatRequest {
  conversation_id?: string;
  message?: string;
}

interface StoredMessage {
  role: "user" | "assistant";
  content: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

function sseEvent(event: string, data: unknown): Uint8Array {
  return new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function nowIso(): string {
  return new Date().toISOString();
}

async function handleChat(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  let body: ChatRequest;
  try {
    body = await request.json<ChatRequest>();
  } catch {
    return json({ error: "Request body must be JSON." }, 400);
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return json({ error: "message is required and must be non-empty." }, 400);
  }
  if (message.length > MAX_MESSAGE_CHARS) {
    return json({ error: `message must be at most ${MAX_MESSAGE_CHARS} characters.` }, 400);
  }

  // Find or create the conversation.
  let conversationId = typeof body.conversation_id === "string" ? body.conversation_id : "";
  if (conversationId) {
    const row = await env.DB.prepare("SELECT id FROM conversations WHERE id = ?")
      .bind(conversationId)
      .first();
    if (!row) {
      return json({ error: "Unknown conversation_id." }, 404);
    }
  } else {
    conversationId = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO conversations (id, client_id, started_at) VALUES (?, ?, ?)"
    )
      .bind(conversationId, CLIENT_ID, nowIso())
      .run();
  }

  // Prior turns, capped. Fetch newest-first then restore chronological order.
  const historyResult = await env.DB.prepare(
    "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?"
  )
    .bind(conversationId, MAX_HISTORY_MESSAGES)
    .all<StoredMessage>();
  const history = (historyResult.results ?? []).reverse();

  // Persist the user turn before calling the model, so it lands even if the stream fails.
  await env.DB.prepare(
    "INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'user', ?, ?)"
  )
    .bind(crypto.randomUUID(), conversationId, message, nowIso())
    .run();

  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const stream = anthropic.messages.stream({
    model: MODEL,
    max_tokens: MAX_REPLY_TOKENS,
    temperature: TEMPERATURE,
    system: SYSTEM_PROMPT,
    messages: [
      ...history.map((m) => ({ role: m.role, content: m.content })),
      { role: "user" as const, content: message },
    ],
  });

  // Relay the reply to the widget as SSE while accumulating the full text,
  // then persist the completed assistant turn.
  const { readable, writable } = new TransformStream<Uint8Array>();
  const writer = writable.getWriter();

  ctx.waitUntil(
    (async () => {
      try {
        await writer.write(sseEvent("meta", { conversation_id: conversationId }));

        let reply = "";
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            reply += event.delta.text;
            await writer.write(sseEvent("delta", { text: event.delta.text }));
          }
        }
        await stream.finalMessage();

        if (reply) {
          await env.DB.prepare(
            "INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES (?, ?, 'assistant', ?, ?)"
          )
            .bind(crypto.randomUUID(), conversationId, reply, nowIso())
            .run();
        }
        await writer.write(sseEvent("done", {}));
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        console.error("chat stream failed:", detail);
        await writer
          .write(sseEvent("error", { message: "Sorry, something went wrong. Please try again." }))
          .catch(() => {});
      } finally {
        await writer.close().catch(() => {});
      }
    })()
  );

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    if (url.pathname === "/chat" && request.method === "POST") {
      return handleChat(request, env, ctx);
    }

    return json({ error: "Not found. POST /chat is the only endpoint." }, 404);
  },
} satisfies ExportedHandler<Env>;
