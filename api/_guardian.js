// Shared code for the "friend guardian" emails (api/guardian.js and api/guardian-cron.js).
// Needs (Vercel → Settings → Environment Variables):
//   SUPABASE_SECRET_KEY  - already set for /admin
//   GMAIL_APP_PASSWORD   - an App Password of the project Gmail account (eye.guard.c@gmail.com)
import nodemailer from "nodemailer";

export const SB = "https://mzxbpuyiglllgzecdwrz.supabase.co";
export const PUBLISHABLE = "sb_publishable_Xr6-_nWGcR3zxkROMi163A_xItkSLnZ";
const FROM = "eye.guard.c@gmail.com";
const SITE = "https://eyeguard-lyart.vercel.app";

export const mailReady = () => !!(process.env.GMAIL_APP_PASSWORD && process.env.SUPABASE_SECRET_KEY);

let transport = null;
function mailer() {
  if (!transport) transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user: FROM, pass: String(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, "") },
  });
  return transport;
}

/** Supabase REST with the secret key (tables are closed to everyone else) */
export async function db(method, path, body, extraHeaders = {}) {
  const key = process.env.SUPABASE_SECRET_KEY;
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    method,
    headers: { apikey: key, "content-type": "application/json", prefer: "return=representation", ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`supabase ${method} ${path.split("?")[0]} ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Email texts. Hebrew, or English for other app languages. {u} = the user's name, {f} = the friend's name. */
const T = {
  he: {
    hello: f => f ? `שלום ${f},` : "שלום,",
    welcome: ["🤝 נבחרתם כחבר שומר של {u} ב-Eye Guard",
      "בטלפון של {u} מותקן Eye Guard, אפליקציה ששומרת על הטלפון נקי, ואתם נבחרתם כחבר השומר.\n\nמה זה אומר: אם ההגנה בטלפון תוסר, או אם הטלפון לא יתחבר כמה ימים (למשל אם האפליקציה נמחקה), יגיע אליכם מייל. אפשר אז פשוט להתקשר ולשאול מה נשמע.\n\nאתם לא מקבלים שום מידע על מה שעושים בטלפון. רק אם ההגנה פועלת.\n\nלא מכירים? אפשר להתעלם, או לענות למייל הזה ונסיר אתכם."],
    requested: ["⏳ בקשה לבטל את ההגנה אצל {u}",
      "נשלחה בקשה לבטל את ההגנה של Eye Guard בטלפון של {u}. הביטול ייפתח רק בעוד 24 שעות, ועד אז ההגנה ממשיכה לפעול.\n\nאולי זה זמן טוב להתקשר ולשאול מה נשמע."],
    released: ["⚠️ ההגנה בטלפון של {u} הוסרה",
      "ההגנה של Eye Guard בטלפון של {u} הוסרה עכשיו, ואפשר למחוק את האפליקציה.\n\nאולי זה זמן טוב להתקשר ולשאול מה נשמע."],
    admin: ["⚠️ ההגנה מפני מחיקה כובתה אצל {u}",
      "בטלפון של {u} כובתה ההגנה מפני מחיקה של Eye Guard. בלעדיה אפשר למחוק את האפליקציה.\n\nאולי זה זמן טוב להתקשר ולשאול מה נשמע."],
    stale: ["📵 הטלפון של {u} לא התחבר כבר {d} ימים",
      "Eye Guard בטלפון של {u} לא התחבר לאינטרנט כבר {d} ימים.\n\nייתכן שהטלפון כבוי או בלי אינטרנט, וייתכן שהאפליקציה נמחקה. כדאי לבדוק."],
    removed: ["החבר השומר של {u} הוחלף",
      "ב-Eye Guard של {u} הוחלף או הוסר החבר השומר. מעכשיו לא יגיעו אליכם התראות. תודה ששמרתם!"],
    foot: "Eye Guard · אפליקציה חינמית ששומרת על הטלפון נקי",
    someone: "החבר שלכם",
  },
  en: {
    hello: f => f ? `Hi ${f},` : "Hi,",
    welcome: ["🤝 {u} asked you to be their guardian friend on Eye Guard",
      "{u} installed Eye Guard, an app that keeps a phone clean, and chose you as their guardian friend.\n\nWhat this means: if the protection on their phone is removed, or the phone doesn't connect for a few days (for example if the app was deleted), you'll get an email. You can simply call and ask how they're doing.\n\nYou get no information about what they do on the phone. Only whether the protection is on.\n\nDon't know them? Ignore this, or reply and we'll remove you."],
    requested: ["⏳ {u} asked to turn off the protection",
      "A request was sent to turn off Eye Guard on {u}'s phone. It only opens in 24 hours, and the protection keeps working until then.\n\nMaybe a good time to call and ask how they're doing."],
    released: ["⚠️ The protection on {u}'s phone was removed",
      "Eye Guard's protection on {u}'s phone was just removed, and the app can now be deleted.\n\nMaybe a good time to call and ask how they're doing."],
    admin: ["⚠️ Uninstall protection was turned off for {u}",
      "Eye Guard's uninstall protection was turned off on {u}'s phone. Without it the app can be deleted.\n\nMaybe a good time to call and ask how they're doing."],
    stale: ["📵 {u}'s phone hasn't connected for {d} days",
      "Eye Guard on {u}'s phone hasn't connected to the internet for {d} days.\n\nThe phone may be off or offline, or the app may have been deleted. Worth checking."],
    removed: ["{u}'s guardian friend was changed",
      "{u} changed or removed their guardian friend on Eye Guard. You won't get alerts anymore. Thanks for watching out!"],
    foot: "Eye Guard · a free app that keeps your phone clean",
    someone: "Your friend",
  },
};

export async function sendMail(to, kind, g, extra = {}) {
  const t = T[g.lang === "he" || !g.lang ? "he" : "en"];
  const u = (g.user_name || "").trim() || t.someone;
  const fill = s => s.replaceAll("{u}", u).replaceAll("{d}", String(extra.days ?? ""));
  const [subject, body] = t[kind].map(fill);
  const rtl = t === T.he;
  const text = `${t.hello(g.friend_name)}\n\n${body}\n\n${t.foot}\n${SITE}`;
  const html = `<div dir="${rtl ? "rtl" : "ltr"}" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#17202c;max-width:560px">
<p>${esc(t.hello(g.friend_name))}</p>${body.split("\n\n").map(p => `<p>${esc(p)}</p>`).join("")}
<p style="color:#5b6778;font-size:13px;border-top:1px solid #dde4ee;padding-top:10px">${esc(t.foot)}<br><a href="${SITE}">${SITE.replace("https://", "")}</a></p></div>`;
  await mailer().sendMail({ from: `Eye Guard <${FROM}>`, to, replyTo: FROM, subject, text, html });
}

export const log = (uid, kind, email) => db("POST", "guardian_log", { uid, kind, email }, { prefer: "return=minimal" });
