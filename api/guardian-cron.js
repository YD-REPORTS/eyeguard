// Runs once a day (vercel.json "crons"): emails the guardian of every phone that hasn't connected for 4 days.
// Safe to call more than once: each silence is reported only once.
import { mailReady, db, sendMail, log } from "./_guardian.js";

const DAYS = 4;
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "auth" });
  if (!mailReady()) return res.status(503).json({ error: "mail_not_configured" });
  try {
    const rows = await db("POST", "rpc/guardian_stale", { p_days: DAYS });
    let sent = 0;
    for (const g of rows) {
      const days = Math.floor((Date.now() - Date.parse(g.last_seen)) / 86400_000);
      try {
        await sendMail(g.email, "stale", g, { days });
        await log(g.uid, "stale", g.email);
        sent++;
      } catch (e) { console.error("stale mail", e.message); }
      await db("PATCH", `guardians?uid=eq.${g.uid}`, { stale_sent_at: new Date().toISOString() }, { prefer: "return=minimal" });
    }
    return res.status(200).json({ ok: true, due: rows.length, sent });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: "server" });
  }
}
