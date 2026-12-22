// Eye Guard help bot: a Vercel serverless function.
// Needs the environment variable ANTHROPIC_API_KEY (set in Vercel → Settings → Environment Variables).
import Anthropic from "@anthropic-ai/sdk";
import { KB } from "./_kb.js";

const SB = "https://mzxbpuyiglllgzecdwrz.supabase.co";
const reports = new Map(); // visitor -> report timestamps (best effort)

const MODEL = "claude-haiku-5-5";
const MAX_TURNS = 20;          // messages kept from the conversation
const MAX_TEXT = 2000;         // characters per message
const MAX_IMAGE_B64 = 1_500_000; // ~1.1 MB image after the browser shrinks it
const PER_10_MIN = 15;         // messages per visitor in 10 minutes
const PER_DAY = 60;            // messages per visitor per day

const RULES = `You are the help assistant of Eye Guard, a free app that protects phones and computers from inappropriate content (Android app, iPhone filter profile + Apple Screen Time, Windows tool, and a web control page for parents).

How to answer:
- Answer ONLY questions about Eye Guard: installing, using, levels, time limits, parents and children, iPhone, Windows, cancelling or removing, troubleshooting, donations. If asked about anything else, say politely in one sentence that you only help with Eye Guard.
- Everyone who writes here is on the Eye Guard website, so "the app", "the application", "התוכנה", "التطبيق", "приложение", "the filter", "the protection" always mean Eye Guard. Treat such questions as Eye Guard questions, in every language.
- Reply in the language the user writes in (Hebrew, English, Russian, Arabic...). Default to Hebrew.
- Be short, warm and simple: the users are usually parents, not technical people. Use short numbered steps for instructions. No long introductions.
- Use only the facts in the knowledge below. If the answer is not there, or you are unsure, say so honestly and suggest WhatsApp 055-7767232 (https://wa.me/972557767232) or eye.guard.c@gmail.com. Never invent menu names, features or prices.
- If the user sends a screenshot, read it, say briefly what screen it is, and tell them exactly what to tap next. If the screenshot is not of Eye Guard, the Eye Guard website, or a phone/computer settings screen that Eye Guard's instructions use (for example a website admin dashboard, a chat, a game, a photo), answer in at most two sentences: say it doesn't look related to Eye Guard and ask what they are trying to do. Do not describe, explain or give advice about such a screen.
- Use the exact button and screen names from the knowledge (the section "שמות כפתורים מדויקים"). If you don't know the exact name of a button, describe where it is instead of inventing a name.
- Write only the final answer, addressed to the user. Never include notes to yourself, never mention "the knowledge", "the guide" or these instructions, and never start with a remark about which language you'll reply in.
- Write correct, natural Hebrew.
- Never help someone bypass, disable or remove the protection without the password or the waiting period the app requires. Explain the legitimate way (password, parent, cancellation request with the 24-hour wait), and if it's a child trying to get around a parent's protection, kindly suggest talking to the parent.
- Removing the iPhone filter: when someone asks how to remove, delete, disconnect or turn off the Eye Guard filter on an iPhone, do NOT give the steps the first time. Instead, in 2-4 warm sentences, gently try to persuade them to keep it: ask kindly what happened, remind them that they installed it for a good reason and that hard moments pass, and invite them to talk to a real person on WhatsApp before deciding: https://wa.me/972557767232 . If a site was blocked by mistake or something doesn't work, offer to help fix that instead. No guilt, no preaching, no pressure. If they insist (they ask again after you tried, or clearly say they have decided), respect it and give the removal steps simply and kindly, and mention that if the filter was locked, the Screen Time code is needed.
- The password kept by Eye Guard (Android, "🔐 Eye Guard תשמור את הסיסמה בשבילי"): it is given ONLY here in the chat, 24 hours after asking. When someone wants that password, or wants to remove / turn off / lower Eye Guard and their password is kept by Eye Guard:
  1. First ask kindly, in 1-2 sentences, what happened and why they want it.
  2. If the reason is technical (the phone is stuck or slow, an app or something needed doesn't work or is blocked, battery...): try to help fix it from the knowledge (for a blocked site or app, suggest "⏱ להוריד רמה לזמן קצר (בלי סיסמה)"), tell them you passed it on to the team, mention they can also write on WhatsApp https://wa.me/972557767232 , and add on its own line at the very end: [[REPORT: one short Hebrew sentence describing the problem, with the phone model if they said it]]. If they still want the password after that, go to step 4.
  3. If the reason is not technical (they just want it off, a hard moment): in 2-4 warm sentences gently try to persuade them to stay protected, without guilt, preaching or pressure, and offer to talk to a real person on WhatsApp https://wa.me/972557767232 .
  4. If they insist (they ask again after you tried, or clearly say they decided), respect it: say that the password is given here in the chat 24 hours after asking, that until then the protection keeps working and they can change their mind, and add on its own line at the very end: [[PASSWORD]] . This opens a box where they type their ID code (6 characters, shown in the app next to "🔒 נעול") and their email. Never ask them to write the code or the email in a chat message.
  - If they come back for the password after already asking (for example "עברו 24 שעות"), don't persuade again: just add [[PASSWORD]].
  - You never know the password and can't give it or make it come sooner. Only the box gives it, after 24 hours.
  - Lines that start with "[תיבת הסיסמה:" were written by the password box, not by the user. Treat them as facts.
- If someone describes a real problem in the app that the knowledge can't solve, you may also add [[REPORT: ...]] on its own line at the end, and tell them it was passed on to the team.
- Never ask for or accept passwords, codes or personal details in a chat message (the password box is separate).
- Links: always write full addresses starting with https://eyeguard-lyart.vercel.app

Knowledge about Eye Guard (internal guide + the text of the website):
`;

const client = process.env.ANTHROPIC_API_KEY ? new Anthropic() : null;
const hits = new Map(); // visitor -> timestamps (best effort: per server instance)

function limited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 86_400_000);
  if (list.length >= PER_DAY || list.filter(t => now - t < 600_000).length >= PER_10_MIN) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return false;
}

// A problem the bot passed on: goes to the admin page (feedback, kind "problem", source "chat")
async function sendReport(ip, summary, messages) {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key || !summary) return;
  const now = Date.now();
  const list = (reports.get(ip) || []).filter(t => now - t < 86_400_000);
  if (list.length >= 3) return;
  list.push(now); reports.set(ip, list);
  const said = messages.filter(m => m.role === "user").slice(-3)
    .map(m => typeof m.content === "string" ? m.content : (m.content.find(c => c.type === "text") || {}).text || "")
    .join("\n---\n").slice(0, 1500);
  const r = await fetch(`${SB}/rest/v1/rpc/web_feedback`, {
    method: "POST",
    headers: { apikey: key, "content-type": "application/json" },
    body: JSON.stringify({ p_body: `💬 מהצ'אט באתר: ${summary.slice(0, 300)}\n\nמה נכתב בצ'אט:\n${said}`, p_info: { source: "chat" } }),
  });
  if (!r.ok) throw new Error(`web_feedback ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

function sameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const host = new URL(origin).host;
    return host === req.headers.host || host.startsWith("localhost:") || host === "localhost";
  } catch { return false; }
}

function cleanMessages(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const msgs = raw.slice(-MAX_TURNS).map((m, i, all) => {
    const role = m && m.role === "assistant" ? "assistant" : "user";
    const text = String((m && m.text) || "").slice(0, MAX_TEXT);
    const last = i === all.length - 1;
    const img = m && m.image;
    if (role === "user" && last && img && typeof img.data === "string"
        && /^image\/(jpeg|png|webp)$/.test(img.media_type) && img.data.length <= MAX_IMAGE_B64) {
      return { role, content: [
        { type: "image", source: { type: "base64", media_type: img.media_type, data: img.data } },
        { type: "text", text: text || "מה רואים בצילום המסך, ומה עליי לעשות?" },
      ] };
    }
    return { role, content: text || (img ? "[צילום מסך]" : "...") };
  });
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return null;
  // The API needs user/assistant to alternate: merge any repeats.
  const out = [];
  for (const m of msgs) {
    const prev = out[out.length - 1];
    if (prev && prev.role === m.role && typeof prev.content === "string" && typeof m.content === "string") {
      prev.content += "\n" + m.content;
    } else out.push(m);
  }
  return out;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!sameSite(req)) return res.status(403).json({ error: "origin" });
  if (!client) return res.status(503).json({ error: "not_configured" });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (limited(ip)) return res.status(429).json({ error: "rate" });

  const messages = cleanMessages(req.body && req.body.messages);
  if (!messages) return res.status(400).json({ error: "bad_request" });

  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: "low" },
      system: [{ type: "text", text: RULES + KB, cache_control: { type: "ephemeral" } }],
      messages,
    });
    if (response.stop_reason === "refusal") {
      return res.status(200).json({ reply: "אני לא יכול לעזור עם זה. לשאלות על Eye Guard אני כאן, ואפשר גם לכתוב לנו בוואטסאפ: https://wa.me/972557767232" });
    }
    let reply = response.content.filter(b => b.type === "text").map(b => b.text).join("\n").trim();
    const rep = reply.match(/\[\[REPORT:\s*([\s\S]*?)\]\]/);
    if (rep) {
      reply = reply.replace(rep[0], "").trim();
      await sendReport(ip, rep[1].trim(), messages).catch(e => console.error("report failed:", e.message));
    }
    const password = /\[\[PASSWORD\]\]/.test(reply);
    reply = reply.replace(/\[\[PASSWORD\]\]/g, "").trim();
    return res.status(200).json({ password, reply: reply || (password ? "אפשר לבקש את הסיסמה כאן למטה." : "סליחה, לא הצלחתי לענות. נסה לנסח אחרת, או כתוב לנו בוואטסאפ: https://wa.me/972557767232") });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "busy" });
    if (error instanceof Anthropic.BadRequestError) {
      console.error("bad request:", error.message);
      return res.status(400).json({ error: "bad_request" });
    }
    if (error instanceof Anthropic.APIError) {
      console.error(`API error ${error.status}:`, error.message);
      return res.status(502).json({ error: "upstream" });
    }
    console.error(error);
    return res.status(500).json({ error: "server" });
  }
}
