// Owner's admin page backend: install counts + reports from the app, with automatic triage.
// Needs (Vercel → Settings → Environment Variables):
//   ADMIN_PASSWORD        - a password the owner chooses for /admin
//   SUPABASE_SECRET_KEY   - Supabase "secret" (service_role) key
//   ANTHROPIC_API_KEY     - already set for the chat bot
import Anthropic from "@anthropic-ai/sdk";
import { timingSafeEqual, createHash } from "node:crypto";
import { KB } from "./_kb.js";

const SB = "https://mzxbpuyiglllgzecdwrz.supabase.co";
const MODEL = "claude-haiku-5-5";
const TRIAGE_PER_CALL = 8;
const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const fails = new Map();
export const config = { maxDuration: 60 };

const hash = s => createHash("sha256").update(String(s)).digest();
function goodPassword(p) {
  const real = process.env.ADMIN_PASSWORD;
  if (!real || typeof p !== "string") return false;
  return timingSafeEqual(hash(p), hash(real));
}

async function sb(fn, args = {}) {
  const key = process.env.SUPABASE_SECRET_KEY;
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`supabase ${fn} ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const TRIAGE_RULES = `You review reports sent from inside the Eye Guard app (a free filtering / parental-control app; knowledge below).
For the report, decide:
- type: "bug" = something really doesn't work as it should (a real problem to fix in the app or website);
        "confusion" = the user misunderstood how something works, or missed a step that the instructions already explain;
        "idea" = a suggestion or feature request;
        "other" = spam, unclear, unrelated.
- summary: one short sentence in Hebrew, what the user reports.
- fix: in Hebrew, 1-3 short sentences. For a bug: what probably causes it and what to check or fix. For confusion: which instruction to improve, and what to answer the user. For an idea: is it worth doing and how hard (קל/בינוני/קשה).
Use the technical details (phone model, Android version, app version, "problems": admin = device admin off, dns = network filter off, nopin = no password; guard = accessibility guard on/off; usage = usage access on/off).

Knowledge about Eye Guard:
`;

async function triage(item) {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: 1500,
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["bug", "confusion", "idea", "other"] },
            summary: { type: "string" },
            fix: { type: "string" },
          },
          required: ["type", "summary", "fix"],
          additionalProperties: false,
        },
      },
    },
    system: [{ type: "text", text: TRIAGE_RULES + KB, cache_control: { type: "ephemeral" } }],
    messages: [{
      role: "user",
      content: `Report kind chosen by the user: ${item.kind === "idea" ? "suggestion" : "problem"}\n` +
        `Text: ${item.body}\nTechnical details: ${JSON.stringify(item.info || {})}`,
    }],
  });
  if (res.stop_reason === "refusal") return { type: "other", summary: "לא נבדק", fix: "" };
  const text = res.content.filter(b => b.type === "text").map(b => b.text).join("");
  return JSON.parse(text);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
  const f = fails.get(ip) || { n: 0, t: 0 };
  if (f.n >= 8 && Date.now() - f.t < 15 * 60_000) return res.status(429).json({ error: "locked" });

  const body = req.body || {};
  if (!goodPassword(body.password)) {
    fails.set(ip, { n: f.n + 1, t: Date.now() });
    return res.status(401).json({ error: "password" });
  }
  fails.delete(ip);
  if (!process.env.SUPABASE_SECRET_KEY) return res.status(503).json({ error: "no_supabase_key" });

  try {
    if (body.action === "custody") {
      const q = String(body.q || "").trim().slice(0, 254);
      if (q.length < 4) return res.status(400).json({ error: "query" });
      return res.status(200).json({ rows: await sb("admin_custody", { p_q: q }) });
    }
    if (body.action === "status") {
      await sb("admin_set_feedback", { p_id: Number(body.id), p_status: String(body.status).slice(0, 20) });
      return res.status(200).json({ ok: true });
    }
    const [stats, feedback, custody] = await Promise.all([sb("admin_stats"), sb("admin_feedback", { p_limit: 300 }),
      sb("admin_custody_count").catch(() => null)]);
    let triaged = 0;
    if (client) {
      await Promise.all(feedback.filter(x => !x.triage).slice(0, TRIAGE_PER_CALL).map(async item => {
        try {
          item.triage = await triage(item);
          await sb("admin_set_feedback", { p_id: item.id, p_triage: item.triage });
          triaged++;
        } catch (e) { console.error("triage failed", item.id, e.message); }
      }));
    }
    const waiting = feedback.filter(x => !x.triage).length;
    return res.status(200).json({ stats, feedback, triaged, waiting, custody });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: "server", detail: String(e.message).slice(0, 200) });
  }
}
