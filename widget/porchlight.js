/* Porchlight chat widget — CP0 skeleton.
 * Embed with one script tag:
 *   <script src="porchlight.js" data-endpoint="https://your-worker.workers.dev/chat"></script>
 * No framework, no build step. Theming stubbed via CSS custom properties (not configurable yet).
 */
(function () {
  "use strict";

  var script = document.currentScript;
  var ENDPOINT = (script && script.getAttribute("data-endpoint")) || "http://localhost:8787/chat";

  var conversationId = null; // remembered in-memory for the session
  var busy = false;

  var css =
    ":root{--pl-primary:#1f3a5f;--pl-primary-text:#ffffff;--pl-bg:#ffffff;--pl-text:#1a1a1a;--pl-user-bubble:#e8eef7;--pl-bot-bubble:#f3f4f6;--pl-radius:12px}" +
    "#pl-bubble{position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;background:var(--pl-primary);color:var(--pl-primary-text);border:none;cursor:pointer;font-size:24px;line-height:56px;text-align:center;box-shadow:0 4px 12px rgba(0,0,0,.25);z-index:99998;padding:0}" +
    "#pl-bubble:hover{filter:brightness(1.15)}" +
    "#pl-panel{position:fixed;bottom:88px;right:20px;width:320px;max-width:calc(100vw - 40px);height:420px;max-height:calc(100vh - 120px);background:var(--pl-bg);color:var(--pl-text);border-radius:var(--pl-radius);box-shadow:0 8px 30px rgba(0,0,0,.3);display:none;flex-direction:column;overflow:hidden;z-index:99999;font-family:system-ui,-apple-system,sans-serif;font-size:14px}" +
    "#pl-panel.pl-open{display:flex}" +
    "#pl-header{background:var(--pl-primary);color:var(--pl-primary-text);padding:12px 14px;font-weight:600}" +
    "#pl-header small{display:block;font-weight:400;opacity:.85;margin-top:2px}" +
    "#pl-messages{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px}" +
    ".pl-msg{max-width:85%;padding:8px 11px;border-radius:var(--pl-radius);white-space:pre-wrap;word-wrap:break-word;line-height:1.4}" +
    ".pl-user{align-self:flex-end;background:var(--pl-user-bubble)}" +
    ".pl-bot{align-self:flex-start;background:var(--pl-bot-bubble)}" +
    ".pl-error{align-self:flex-start;background:#fdecea;color:#8a1f11}" +
    "#pl-form{display:flex;border-top:1px solid #e5e7eb}" +
    "#pl-input{flex:1;border:none;padding:12px;font:inherit;outline:none;color:var(--pl-text);background:var(--pl-bg)}" +
    "#pl-send{border:none;background:none;color:var(--pl-primary);font-weight:600;padding:0 14px;cursor:pointer;font:inherit}" +
    "#pl-send:disabled{opacity:.4;cursor:default}";

  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var bubble = document.createElement("button");
  bubble.id = "pl-bubble";
  bubble.type = "button";
  bubble.setAttribute("aria-label", "Open chat");
  bubble.setAttribute("aria-expanded", "false");
  bubble.textContent = "💬";

  var panel = document.createElement("div");
  panel.id = "pl-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Chat with Hartwell & Finch");
  panel.innerHTML =
    '<div id="pl-header">Hartwell &amp; Finch<small>We’re closed right now — leave us a message</small></div>' +
    '<div id="pl-messages" aria-live="polite"></div>' +
    '<form id="pl-form"><input id="pl-input" type="text" autocomplete="off" placeholder="Type a message…" aria-label="Your message"><button id="pl-send" type="submit">Send</button></form>';

  document.body.appendChild(bubble);
  document.body.appendChild(panel);

  var messagesEl = panel.querySelector("#pl-messages");
  var form = panel.querySelector("#pl-form");
  var input = panel.querySelector("#pl-input");
  var sendBtn = panel.querySelector("#pl-send");
  var greeted = false;

  function toggle() {
    var open = panel.classList.toggle("pl-open");
    bubble.setAttribute("aria-expanded", String(open));
    bubble.setAttribute("aria-label", open ? "Close chat" : "Open chat");
    if (open) {
      input.focus();
      if (!greeted) {
        greeted = true;
        addMsg("bot", "Hi! I’m the assistant for Hartwell & Finch Family Law. How can I help you tonight?");
      }
    }
  }
  bubble.addEventListener("click", toggle);

  function addMsg(kind, text) {
    var el = document.createElement("div");
    el.className = "pl-msg pl-" + kind;
    el.textContent = text;
    messagesEl.appendChild(el);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return el;
  }

  function setBusy(state) {
    busy = state;
    sendBtn.disabled = state;
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault(); // Enter in the input also submits the form
    var text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    addMsg("user", text);
    send(text);
  });

  function send(text) {
    setBusy(true);
    var botEl = null;

    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: conversationId || undefined, message: text })
    })
      .then(function (res) {
        if (!res.ok) {
          return res.json().then(function (b) {
            throw new Error((b && b.error) || "Request failed (" + res.status + ")");
          });
        }
        var reader = res.body.getReader();
        var decoder = new TextDecoder();
        var buffer = "";

        function handleEvent(name, data) {
          if (name === "meta" && data.conversation_id) {
            conversationId = data.conversation_id;
          } else if (name === "delta" && data.text) {
            if (!botEl) botEl = addMsg("bot", "");
            botEl.textContent += data.text; // token-by-token render
            messagesEl.scrollTop = messagesEl.scrollHeight;
          } else if (name === "error") {
            addMsg("error", data.message || "Something went wrong.");
          }
        }

        function drain(flush) {
          var blocks = buffer.split(/\r?\n\r?\n/);
          buffer = flush ? "" : blocks.pop();
          blocks.forEach(function (block) {
            var name = "message";
            var data = "";
            block.split(/\r?\n/).forEach(function (line) {
              if (line.indexOf("event:") === 0) name = line.slice(6).trim();
              else if (line.indexOf("data:") === 0) data += line.slice(5).trim();
            });
            if (!data) return;
            try {
              handleEvent(name, JSON.parse(data));
            } catch (err) {
              /* ignore malformed frame */
            }
          });
        }

        function pump() {
          return reader.read().then(function (result) {
            if (result.done) {
              buffer += decoder.decode();
              drain(true);
              return;
            }
            buffer += decoder.decode(result.value, { stream: true });
            drain(false);
            return pump();
          });
        }
        return pump();
      })
      .catch(function (err) {
        addMsg("error", err.message || "Could not reach the chat service.");
      })
      .finally(function () {
        setBusy(false);
        input.focus();
      });
  }
})();
