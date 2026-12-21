// Eye Guard help chat bubble. Include with: <script src="chat.js" defer></script>
(function () {
  if (window.EGChat) return;
  const KEY = "eg_chat_v1";
  const WA = "https://wa.me/972557767232";
  const css = `
  #egc-btn{position:fixed;left:18px;bottom:calc(18px + env(safe-area-inset-bottom));z-index:9998;border:0;border-radius:30px;background:#1f5fa8;color:#fff;font:700 16px system-ui,-apple-system,"Segoe UI",Arial,sans-serif;padding:13px 18px;box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer;width:auto;margin:0}
  #egc-box{position:fixed;left:18px;bottom:calc(18px + env(safe-area-inset-bottom));z-index:9999;width:min(380px,calc(100vw - 24px));height:min(580px,calc(100vh - 90px));background:#fff;border:1px solid #dce4ef;border-radius:20px;box-shadow:0 12px 40px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:#17202c;direction:rtl;text-align:right}
  #egc-box.open{display:flex}
  @media (max-width:520px){#egc-box{left:6px;right:6px;width:auto;bottom:6px;height:calc(100vh - 12px);height:calc(100dvh - 12px)}}
  #egc-head{background:#123f73;color:#fff;padding:12px 14px;display:flex;align-items:center;gap:8px}
  #egc-head b{flex:1;font-size:17px}
  #egc-head button{background:rgba(255,255,255,.15);border:0;color:#fff;border-radius:10px;padding:4px 10px;font-size:15px;cursor:pointer;width:auto;margin:0}
  #egc-log{flex:1;overflow-y:auto;padding:12px;background:#f2f5fa}
  .egc-m{max-width:86%;margin:6px 0;padding:9px 12px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word;font-size:15px}
  .egc-m a{color:inherit;text-decoration:underline;word-break:break-all;direction:ltr;unicode-bidi:isolate}
  .egc-u{background:#1f5fa8;color:#fff;margin-right:auto;border-bottom-left-radius:4px}
  .egc-a{background:#fff;border:1px solid #dce4ef;margin-left:auto;border-bottom-right-radius:4px}
  .egc-m img{display:block;max-width:100%;max-height:180px;border-radius:8px;margin-bottom:6px}
  .egc-note{font-size:12px;color:#5d6b7a;text-align:center;margin:4px 0 8px}
  #egc-prev{display:none;padding:6px 12px;background:#fff;border-top:1px solid #dce4ef;font-size:13px;color:#5d6b7a;align-items:center;gap:8px}
  #egc-prev img{height:40px;border-radius:6px}
  #egc-prev button{background:none;border:0;color:#b3261e;cursor:pointer;width:auto;margin:0;padding:0 4px;font-size:15px}
  #egc-form{display:flex;gap:6px;padding:8px;border-top:1px solid #dce4ef;background:#fff;align-items:flex-end}
  #egc-in{flex:1;resize:none;border:1px solid #c5d0dc;border-radius:12px;padding:9px 10px;font:inherit;font-size:16px;max-height:110px;min-height:42px;width:auto}
  #egc-form button{border:0;border-radius:12px;background:#1f5fa8;color:#fff;font-size:18px;width:44px;height:42px;cursor:pointer;flex:none;margin:0;padding:0}
  #egc-form button.egc-pic{background:#e8f0fa;color:#1f5fa8}
  #egc-form button:disabled{opacity:.5}`;

  let msgs = [];
  try { msgs = JSON.parse(sessionStorage.getItem(KEY) || "[]"); } catch (e) { msgs = []; }
  let pending = null, busy = false, box, log, input, prev, sendBtn;

  const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const linkify = s => esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(https?:\/\/[^\s<)]+[^\s<).,!?:;"'])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');

  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-30).map(m => ({ role: m.role, text: m.text })))); } catch (e) {}
  }

  function bubble(role, text, imgUrl) {
    const d = document.createElement("div");
    d.className = "egc-m " + (role === "user" ? "egc-u" : "egc-a");
    d.innerHTML = (imgUrl ? '<img alt="">' : "") + linkify(text || "");
    if (imgUrl) d.querySelector("img").src = imgUrl;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }

  function build() {
    if (box) return;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    const btn = document.createElement("button");
    btn.id = "egc-btn"; btn.type = "button"; btn.textContent = "💬 שאלות?";
    btn.onclick = open;
    box = document.createElement("div"); box.id = "egc-box";
    box.innerHTML = `
      <div id="egc-head"><b>💬 עזרה ב-Eye Guard</b><button type="button" id="egc-new" title="שיחה חדשה">חדש</button><button type="button" id="egc-x" aria-label="סגור">✕</button></div>
      <div id="egc-log"></div>
      <div id="egc-prev"><img alt=""><span>צילום מסך מצורף</span><button type="button" aria-label="הסר">✕</button></div>
      <form id="egc-form"><button type="button" class="egc-pic" title="צירוף צילום מסך" aria-label="צירוף צילום מסך">📷</button><input type="file" accept="image/*" hidden><textarea id="egc-in" rows="1" placeholder="כתבו שאלה..."></textarea><button type="submit" aria-label="שלח">➤</button></form>`;
    document.body.appendChild(btn); document.body.appendChild(box);
    log = box.querySelector("#egc-log"); input = box.querySelector("#egc-in"); prev = box.querySelector("#egc-prev");
    const form = box.querySelector("#egc-form"), file = form.querySelector("input[type=file]");
    sendBtn = form.querySelector("button[type=submit]");
    box.querySelector("#egc-x").onclick = () => { box.classList.remove("open"); btn.style.display = ""; };
    box.querySelector("#egc-new").onclick = () => { msgs = []; save(); render(); };
    form.querySelector(".egc-pic").onclick = () => file.click();
    file.onchange = () => { if (file.files[0]) attach(file.files[0]); file.value = ""; };
    prev.querySelector("button").onclick = () => { pending = null; prev.style.display = "none"; };
    input.addEventListener("input", () => { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 110) + "px"; });
    input.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer:coarse)").matches) { e.preventDefault(); form.requestSubmit(); } });
    input.addEventListener("paste", e => {
      const it = [...(e.clipboardData || {}).items || []].find(i => i.type.startsWith("image/"));
      if (it) { e.preventDefault(); attach(it.getAsFile()); }
    });
    form.onsubmit = e => { e.preventDefault(); send(); };
    window.EGChat.btn = btn;
    render();
  }

  function render() {
    log.innerHTML = "";
    const n = document.createElement("div"); n.className = "egc-note";
    n.textContent = "בוט אוטומטי שעונה רק על Eye Guard. לא לשלוח סיסמאות או קודים.";
    log.appendChild(n);
    bubble("assistant", "שלום! 👋 אני הבוט של Eye Guard. אפשר לשאול אותי על התקנה, אייפון, הגבלות זמן, חיבור ילדים ועוד. אפשר גם לצרף צילום מסך 📷");
    msgs.forEach(m => bubble(m.role, m.text));
  }

  function attach(f) {
    if (!f || !f.type.startsWith("image/")) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const max = 1200, s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL("image/jpeg", 0.85);
      URL.revokeObjectURL(url);
      pending = { media_type: "image/jpeg", data: dataUrl.split(",")[1], url: dataUrl };
      prev.querySelector("img").src = dataUrl; prev.style.display = "flex";
      input.focus();
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }

  async function send() {
    const text = input.value.trim();
    if (busy || (!text && !pending)) return;
    const img = pending; pending = null; prev.style.display = "none";
    input.value = ""; input.style.height = "auto";
    const mine = { role: "user", text: text || (img ? "📷 צילום מסך" : "") };
    msgs.push(mine); bubble("user", mine.text, img && img.url); save();
    busy = true; sendBtn.disabled = true;
    const wait = bubble("assistant", "…");
    const body = { messages: msgs.map((m, i) => (i === msgs.length - 1 && img)
      ? { role: m.role, text, image: { media_type: img.media_type, data: img.data } }
      : { role: m.role, text: m.text }) };
    let reply;
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.reply) reply = j.reply;
      else if (j.error === "not_configured") reply = "הצ'אט עוד לא הופעל. בינתיים אפשר לכתוב לנו בוואטסאפ: " + WA;
      else if (r.status === 429) reply = "יש הרבה שאלות כרגע. נסו שוב בעוד כמה דקות, או כתבו לנו בוואטסאפ: " + WA;
      else reply = "משהו השתבש. נסו שוב, או כתבו לנו בוואטסאפ: " + WA;
    } catch (e) {
      reply = "אין חיבור לאינטרנט כרגע. נסו שוב בעוד רגע.";
    }
    wait.remove();
    msgs.push({ role: "assistant", text: reply }); bubble("assistant", reply); save();
    busy = false; sendBtn.disabled = false;
  }

  function open() {
    box.classList.add("open");
    window.EGChat.btn.style.display = "none";
    log.scrollTop = log.scrollHeight;
    if (!matchMedia("(pointer:coarse)").matches) input.focus();
  }

  window.EGChat = { open: () => { if (!box) build(); open(); } };

  // "נתקעתי" ליד סרטוני ההתקנה: עוצר את הסרטון, ומתחיל שאלה עם השלב שבו עצרו.
  // הזמנים (בשניות) שבהם מתחיל כל שלב. אם מפיקים סרטון חדש עם זמנים אחרים, מעדכנים כאן.
  const STEPS = { android: ["באנדרואיד", [4, 15, 29.5, 37, 63.5, 83, 91.5, 98], 111.5], iphone: ["באייפון", [4, 15.5, 45], 69] };
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-ask]"); if (!b) return;
    const v = b.closest(".vid").querySelector("video"), [name, at, end] = STEPS[b.dataset.ask];
    v.pause();
    if (document.fullscreenElement) document.exitFullscreen();
    const t = v.currentTime, n = t < end ? at.filter(x => t >= x).length : 0;
    window.EGChat.open();
    if (!input.value.trim()) {
      input.value = `נתקעתי בהתקנה ${name}` + (n ? `, בשלב ${n} בסרטון` : "") + ". מה שקורה אצלי: ";
      input.dispatchEvent(new Event("input"));
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
