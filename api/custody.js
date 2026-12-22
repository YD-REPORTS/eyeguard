// "Eye Guard תשמור את הסיסמה": the password box inside the website chat.
// The person types the ID code (shown in the app) and their email. The 24-hour wait is enforced in the
// database (web_custody), never by the AI. The password never passes through the chat bot.
// Needs SUPABASE_SECRET_KEY in Vercel (already set for /admin).
const SB = "https://mzxbpuyiglllgzecdwrz.supabase.co";
const PER_10_MIN = 20;
const hits = new Map();

function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 600_000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > PER_10_MIN;
}

function sameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || host.startsWith("localhost:") || host === "localhost";
  } catch { return false; }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!sameSite(req)) return res.status(403).json({ error: "origin" });
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return res.status(503).json({ error: "not_configured" });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (limited(ip)) return res.status(429).json({ error: "rate" });

  const b = req.body || {};
  const code = String(b.code || "").trim().toUpperCase();
  const email = String(b.email || "").trim().slice(0, 254);
  const action = ["status", "request", "cancel", "reveal"].includes(b.action) ? b.action : "status";
  if (!/^[A-Z0-9]{6}$/.test(code) || !email.includes("@")) return res.status(400).json({ error: "bad_input" });

  try {
    const r = await fetch(`${SB}/rest/v1/rpc/web_custody`, {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ p_code: code, p_email: email, p_action: action }),
    });
    const text = await r.text();
    if (!r.ok) {
      console.error("web_custody", r.status, text.slice(0, 200));
      return res.status(502).json({ error: "server" });
    }
    return res.status(200).json(JSON.parse(text));
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: "server" });
  }
}
