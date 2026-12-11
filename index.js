// Discord Voice AFK (24/7) - configured through Replit Secrets
const WebSocket = require("ws");
const http = require("http");

// ---------- CONFIG (set these in Replit Secrets) ----------
const bool = (v, d) => (v === undefined ? d : String(v).toLowerCase() === "true");

const cfg = {
  guildId: process.env.GUILD_ID,        // Server ID
  channelId: process.env.CHANNEL_ID,    // Voice channel ID
  mute: bool(process.env.SELF_MUTE, true),
  deaf: bool(process.env.SELF_DEAF, false),
  video: bool(process.env.SELF_VIDEO, false), // camera
  status: process.env.STATUS || "online",     // online | idle | dnd | invisible
};

// TOKENS = token1,token2,... (up to 10 accounts)
const tokens = (process.env.TOKENS || process.env.TOKEN || "")
  .split(",")
  .map((t) => t.trim())
  .filter(Boolean)
  .slice(0, 10);

if (!tokens.length || !cfg.guildId || !cfg.channelId) {
  console.error("Missing secrets: TOKENS, GUILD_ID and CHANNEL_ID are required.");
  process.exit(1);
}

// ---------- Keep-alive web server ----------
http
  .createServer((_, res) => res.end("Voice AFK running"))
  .listen(process.env.PORT || 3000);

// ---------- One connection per account ----------
function startAccount(token, idx) {
  const tag = `[acc${idx + 1}]`;
  let ws, hb, seq = null, sessionId = null, resumeUrl = null, userId = null;

  const send = (op, d) => ws && ws.readyState === 1 && ws.send(JSON.stringify({ op, d }));

  const joinVoice = () =>
    send(4, {
      guild_id: cfg.guildId,
      channel_id: cfg.channelId,
      self_mute: cfg.mute,
      self_deaf: cfg.deaf,
      self_video: cfg.video,
    });

  function connect() {
    const url = (resumeUrl || "wss://gateway.discord.gg") + "/?v=9&encoding=json";
    ws = new WebSocket(url);

    ws.on("message", (raw) => {
      const p = JSON.parse(raw);
      if (p.s) seq = p.s;

      switch (p.op) {
        case 10: // Hello
          clearInterval(hb);
          hb = setInterval(() => send(1, seq), p.d.heartbeat_interval);
          if (sessionId) {
            send(6, { token, session_id: sessionId, seq });
          } else {
            send(2, {
              token,
              properties: { os: "Windows", browser: "Chrome", device: "" },
              presence: { status: cfg.status, afk: false, activities: [], since: 0 },
            });
          }
          break;
        case 7: // Reconnect requested
          ws.close();
          break;
        case 9: // Invalid session
          sessionId = null;
          resumeUrl = null;
          ws.close();
          break;
      }

      if (p.t === "READY") {
        sessionId = p.d.session_id;
        resumeUrl = p.d.resume_gateway_url;
        userId = p.d.user.id;
        console.log(`${tag} logged in as ${p.d.user.username}`);
        joinVoice();
      }

      if (p.t === "RESUMED") joinVoice();

      // Rejoin if kicked / disconnected / moved
      if (p.t === "VOICE_STATE_UPDATE" && p.d.user_id === userId) {
        if (p.d.channel_id !== cfg.channelId) {
          console.log(`${tag} not in target channel, rejoining...`);
          setTimeout(joinVoice, 3000);
        }
      }
    });

    ws.on("close", (code) => {
      clearInterval(hb);
      if (code === 4004) return console.error(`${tag} Invalid token. Stopping this account.`);
      console.log(`${tag} disconnected (${code}), reconnecting in 5s...`);
      setTimeout(connect, 5000);
    });

    ws.on("error", (e) => console.error(`${tag} error:`, e.message));
  }

  connect();
  setInterval(joinVoice, 5 * 60 * 1000); // safety re-join every 5 min
}

tokens.forEach((t, i) => setTimeout(() => startAccount(t, i), i * 3000)); // stagger logins
console.log(`Starting ${tokens.length} account(s)...`);
