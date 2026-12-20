// "Friend guardian": the app sets a friend's email, and tells us when the protection is being removed.
// The app sends its anonymous Supabase login token; we check it with Supabase to get the phone's id.
// POST { action: "set", email, friend, user, lang }   (email "" = remove)
// POST { action: "alert", event: "requested" | "released" | "admin" }
import { SB, PUBLISHABLE, mailReady, db, sendMail, log } from "./_guardian.js";

const EMAIL = /^[^\s@<>()",;:]{1,64}@[^\s@<>()",;:]{1,190}\.[a-z]{2,}$/i;
const EVENTS = new Set(["requested", "released", "admin"]);
const LIMITS = { set: 4, alert: 6 }; // per phone per day

async function phoneId(req) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch(`${SB}/auth/v1/user`, { headers: { apikey: PUBLISHABLE, authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  return (await r.json()).id || null;
}

const dayAgo = () => new Date(Date.now() - 24 * 3600_000).toISOString();

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "method" });
  if (!mailReady()) return res.status(503).json({ error: "mail_not_configured" });
  const uid = await phoneId(req);
  if (!uid) return res.status(401).json({ error: "auth" });
  const body = req.body || {};
  const clip = (s, n) => String(s ?? "").trim().slice(0, n);

  try {
    const recent = await db("GET", `guardian_log?uid=eq.${uid}&at=gte.${dayAgo()}&select=kind,at`);
    const [current] = await db("GET", `guardians?uid=eq.${uid}&select=*`);

    if (body.action === "set") {
      if (recent.filter(x => x.kind === "welcome" || x.kind === "removed").length >= LIMITS.set)
        return res.status(429).json({ error: "too_many" });
      const email = clip(body.email, 254).toLowerCase();
      const g = { uid, email, friend_name: clip(body.friend, 40), user_name: clip(body.user, 40), lang: clip(body.lang, 5) || "he" };
      if (email && !EMAIL.test(email)) return res.status(400).json({ error: "email" });
      if (email) {
        // the same address can't be flooded with "you were chosen" emails from many phones
        const toThis = await db("GET", `guardian_log?email=eq.${encodeURIComponent(email)}&kind=eq.welcome&at=gte.${dayAgo()}&select=id`);
        if (toThis.length >= 3 && current?.email !== email) return res.status(429).json({ error: "too_many" });
      }
      if (current && current.email !== email) {
        await sendMail(current.email, "removed", { ...current, user_name: g.user_name || current.user_name }).catch(e => console.error("removed mail", e.message));
        await log(uid, "removed", current.email);
      }
      if (!email) {
        await db("DELETE", `guardians?uid=eq.${uid}`, undefined, { prefer: "return=minimal" });
        return res.status(200).json({ ok: true });
      }
      await db("POST", "guardians?on_conflict=uid", g, { prefer: "resolution=merge-duplicates,return=minimal" });
      if (current?.email !== email) {
        await sendMail(email, "welcome", g);
        await log(uid, "welcome", email);
      }
      return res.status(200).json({ ok: true });
    }

    if (body.action === "alert") {
      const event = String(body.event);
      if (!EVENTS.has(event)) return res.status(400).json({ error: "event" });
      if (!current) return res.status(200).json({ ok: true, none: true });
      if (recent.filter(x => x.kind !== "welcome" && x.kind !== "removed").length >= LIMITS.alert)
        return res.status(429).json({ error: "too_many" });
      // releasing also turns off uninstall protection: one email is enough
      if (event === "admin" && recent.some(x => x.kind === "released" && Date.now() - Date.parse(x.at) < 30 * 60_000))
        return res.status(200).json({ ok: true, skipped: true });
      await sendMail(current.email, event, current);
      await log(uid, event, current.email);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "action" });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: "server" });
  }
}
