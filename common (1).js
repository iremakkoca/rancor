import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getDatabase, ref, push, set, remove, query, limitToLast, onChildAdded, onChildRemoved, onValue, serverTimestamp, runTransaction
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
import { firebaseConfig } from "./config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const messagesRef = ref(db, "messages");

// ---------- Ayarlar ----------
// Sürüm: eski sayfa açık kalanlar mesaj gönderemesin diye Firebase kuralları bu sayıyı kontrol eder
export const APP_V = 4;
// Moderatör şifresi kodda DEĞİL, Firebase kurallarında saklı.
export const COOLDOWN = { msg: 60, sticker: 60, fx: 60, donate: 600, ban: 0 }; // saniye (moderatörler hariç)
export const MUTE_MINUTES = 5;
// Para sistemi (Twitch kanal puanı gibi): herkes 0 ₺ ile başlar, sayfa açık kaldıkça kazanır. Moderatörde sınırsız.
export const EARN = { amount: 50, everyMinutes: 5 };

export const ROLES = {
  mod:    { label: "Moderatör", icon: "🔨", color: "#4aa3ff" },
  fan:    { label: "Fan",       icon: "💖", color: "#ff6fb1" },
  koruma: { label: "Koruma",    icon: "🛡️", color: "#b9c4d4" },
  asker:  { label: "Asker",     icon: "🪖", color: "#7bd06a" },
  disci:  { label: "Dişçi",     icon: "🦷", color: "#7fe3e0" },
  ask:    { label: "Hayatımın Anlamı", icon: "💘", color: "#ff4fa3" },   // Sude: moderatör yetkileri + Son Skandal
};
// Şifreyle girilen (moderatör yetkili) roller
export const PRIV_ROLES = ["mod", "ask"];
// Resimli çıkartmalar: büyük harfli kimlikler
export const IMG_STICKERS = { RANCOR: "rancor-logo.png", ORBIT: "orbitrary-icon.png" };
export const STICKERS = ["RANCOR", "ORBIT", "😂", "🔥", "💀", "😭", "👍", "❤️", "🤡", "🎉", "👑", "🦖", "😎", "🤝", "🫡", "GG", "EZ", "F"];
// price: ₺ cinsinden fiyat. Fotoğraflı efektlerin adlarını buradan değiştirebilirsin (label).
export const EFFECTS = {
  konfeti:   { label: "Konfeti",      icon: "🎉", price: 30 },
  kalp:      { label: "Kalpler",      icon: "💖", price: 30 },
  ates:      { label: "Ateş",         icon: "🔥", price: 30 },
  para:      { label: "Para yağmuru", icon: "💸", price: 30 },
  havai:     { label: "Havai fişek",  icon: "🎆", price: 40 },
  rancor:    { label: "Rancor",       img: "rancor-logo.png", price: 45 },
  orbitrary: { label: "Orbitrary",    img: "orbitrary-icon.png", price: 45 },
  bereli:    { label: "Bereli",       img: "bereli.jpg", photo: true, price: 60 },
  veba:      { label: "Veba Doktoru", img: "veba.jpg", photo: true, price: 60 },
  vesikalik: { label: "Vesikalık",    img: "vesikalik.jpg", photo: true, price: 60 },
  makas:     { label: "Makas Eller",  img: "makas.jpg", photo: true, price: 60 },
};
export const CURRENCIES = { TL: "₺", USD: "$", EUR: "€" };
export const CUR_WORDS = { TL: "lira", USD: "dolar", EUR: "euro" };

// ---------- Firebase ----------
let serverOffset = 0;
onValue(ref(db, ".info/serverTimeOffset"), s => { serverOffset = s.val() || 0; });
export const serverNow = () => Date.now() + serverOffset;
const openedAt = Date.now();
export const isNew = m => m.t && m.t > openedAt + serverOffset - 3000;

export function listen(onAdd, onRemove, last = 40) {
  const q = query(messagesRef, limitToLast(last));
  onChildAdded(q, snap => {
    const m = snap.val();
    if (m && m.name && m.text) onAdd({ id: snap.key, kind: "msg", role: "fan", ...m });
  });
  if (onRemove) onChildRemoved(q, snap => onRemove(snap.key));
}

export function sendMessage(data) {
  return push(messagesRef, { ...data, v: APP_V, t: serverTimestamp() });
}
// Moderatör girişi: şifre Firebase'e yazılır, kurallar doğruysa kabul eder (yanlışsa hata verir)
export const modKey = name => name.replace(/[.$#\[\]\/]/g, "_");
export const claimMod = (name, pw) => set(ref(db, "modkeys/" + modKey(name)), pw);
export const deleteMessage = id => remove(ref(db, "messages/" + id));
export const clearChat = () => remove(messagesRef);

// Susturma: takma ada göre (Firebase anahtarında . $ # [ ] / olamaz)
export const muteKey = name => name.toLowerCase().replace(/[.$#\[\]\/]/g, "_");
export const muteUser = name => set(ref(db, "mutes/" + muteKey(name)), serverNow() + MUTE_MINUTES * 60000);
export const unmuteUser = name => remove(ref(db, "mutes/" + muteKey(name)));
export const watchMutes = cb => onValue(ref(db, "mutes"), s => cb(s.val() || {}));
export const BAN_FOREVER = 32503680000000; // yıl 3000
export const banUser = name => set(ref(db, "mutes/" + muteKey(name)), BAN_FOREVER);

// ---------- Son Skandal (sadece "Hayatımın Anlamı" rolü yazabilir; şifre Firebase kuralında) ----------
export const watchSkandal = cb => onValue(ref(db, "skandal/text"), s => cb(s.val() || ""));
export const setSkandal = (text, pw) => set(ref(db, "skandal"), { k: pw, text });

// ---------- Anket ----------
const pollRef = ref(db, "poll");
export const watchPoll = cb => onValue(pollRef, s => cb(s.val()));
export const watchVotes = (pollId, cb) => onValue(ref(db, "votes/" + pollId), s => cb(s.val() || {}));
export async function startPoll({ q, opts, minutes, by }) {
  await remove(ref(db, "votes"));                       // eski oyları temizle
  const id = "p" + Date.now();
  await set(pollRef, { id, q, opts, by, t: serverNow(), ends: minutes ? serverNow() + minutes * 60000 : 0, closed: false });
  return id;
}
export const closePoll = () => set(ref(db, "poll/closed"), true);
export const removePoll = () => remove(pollRef);
export const castVote = (pollId, voter, idx) => set(ref(db, `votes/${pollId}/${voter}`), idx);
export function tally(poll, votes) {
  const counts = poll.opts.map(() => 0);
  for (const v of Object.values(votes || {})) if (counts[v] !== undefined) counts[v]++;
  const total = counts.reduce((a, b) => a + b, 0);
  return { counts, total, pct: counts.map(c => (total ? Math.round(c * 100 / total) : 0)) };
}
export const pollOver = p => p && (p.closed || (p.ends && serverNow() >= p.ends));

// Cüzdan (takma ada göre)
const walletRef = name => ref(db, "wallets/" + muteKey(name));
export const watchWallet = (name, cb) => onValue(walletRef(name), s => cb(s.val() || 0));
export const earn = (name, amount) => runTransaction(walletRef(name), cur => (cur || 0) + amount);
// Yeterli para varsa düşer, yoksa false döner
export async function spend(name, cost) {
  const r = await runTransaction(walletRef(name), cur => ((cur || 0) >= cost ? (cur || 0) - cost : undefined));
  return r.committed;
}

export function nameColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h}, 85%, 68%)`;
}

// ---------- Mesajı çizme (site ve overlay ortak) ----------
export function badge(roleKey, iconOnly = false) {
  const r = ROLES[roleKey] || ROLES.fan;
  const s = document.createElement("span");
  s.className = "badge" + (iconOnly ? " mini" : "");
  s.title = r.label;
  // 8 haneli hex (renk + saydamlık): eski Chromium sürümleriyle de uyumlu
  s.style.color = r.color;
  s.style.background = r.color + (iconOnly ? "40" : "2e");
  s.style.border = "1px solid " + r.color + "8c";
  s.textContent = iconOnly ? r.icon : `${r.icon} ${r.label}`;
  return s;
}

export function stickerEl(id) {
  if (IMG_STICKERS[id]) {
    const img = document.createElement("img");
    img.src = IMG_STICKERS[id]; img.alt = id; img.className = "sticker img";
    return img;
  }
  const s = document.createElement("span");
  s.className = "sticker" + (/^[A-Za-z]+$/.test(id) ? " word" : "");
  s.textContent = id;
  return s;
}

export function renderMessage(m, { iconOnly = false } = {}) {
  const div = document.createElement("div");
  div.className = "msg kind-" + m.kind + (m.hl ? " hl" : "");
  div.dataset.id = m.id;
  const b = document.createElement("b");
  b.className = "nick";
  b.textContent = m.name;
  b.style.color = nameColor(m.name);
  div.append(badge(m.role, iconOnly), b);

  if (m.kind === "ban") {
    div.innerHTML = "";
    div.className = "msg kind-ban";
    div.dataset.id = m.id;
    const what = m.dur ? `${m.dur} dk susturuldu` : "banlandı";
    div.textContent = `⛔ ${m.target} ${what} (${m.name}) — Sebep: ${m.text}`;
    return div;
  }
  if (m.kind === "sticker") {
    div.append(stickerEl(m.text));
  } else if (m.kind === "donate") {
    const s = document.createElement("span");
    s.className = "donline";
    s.textContent = ` ${m.amount}${CURRENCIES[m.cur] || "₺"} bağışladı 💸 `;
    div.append(s, document.createTextNode(m.text));
  } else {
    div.append(document.createTextNode(": " + m.text));
  }
  return div;
}

export const SHARED_CSS = `
  .badge { display:inline-block; font-size:.72em; font-weight:700; padding:1px 7px; margin-right:6px; border-radius:999px; vertical-align:middle; white-space:nowrap; }
  .badge.mini { padding:0 4px; border-radius:5px; font-size:.85em; line-height:1.35; }
  .nick { font-weight:800; }
  .sticker { display:inline-block; font-size:2.1em; line-height:1; margin-left:6px; vertical-align:middle; animation: stk .5s cubic-bezier(.2,1.8,.4,1); }
  .sticker.img { width:1.9em; height:1.9em; object-fit:contain; font-size:inherit; }
  .sticker.word { font-weight:900; font-size:1.6em; background:linear-gradient(90deg,#ff5a73,#ffd34d); -webkit-background-clip:text; background-clip:text; color:transparent; letter-spacing:2px; text-shadow:none; filter:drop-shadow(0 2px 2px rgba(0,0,0,.7)); }
  .donline { color:#ffd34d; font-weight:800; }
  .msg.kind-ban { color:#ff8a98; font-weight:700; }
  @keyframes stk { from { transform: scale(0) rotate(-20deg); } to { transform: none; } }
`;

// ---------- Ekran efektleri ----------
export function playEffect(type) {
  const layer = document.createElement("div");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:9999";
  document.body.append(layer);
  const W = innerWidth, H = innerHeight, R = Math.random;
  const add = (content, css, frames, opts) => {
    const el = typeof content === "string" ? document.createElement("div") : content;
    if (typeof content === "string") el.textContent = content;
    el.style.cssText = "position:absolute;left:0;top:0;will-change:transform,opacity;" + css;
    layer.append(el);
    el.animate(frames, { fill: "both", easing: "linear", ...opts });
  };
  const img = src => { const i = document.createElement("img"); i.src = src; return i; };
  const rain = (chars, n, up, size = [30, 60], color = "") => {
    for (let i = 0; i < n; i++) {
      const x = R() * W, sway = (R() - .5) * 240, fs = size[0] + R() * (size[1] - size[0]);
      const y0 = up ? H + 60 : -80, y1 = up ? -100 : H + 80;
      const c = chars[i % chars.length];
      const isImg = c.endsWith(".png");
      add(isImg ? img(c) : c, isImg ? `width:${fs}px;height:${fs}px` : `font-size:${fs}px;${color ? `color:${color};text-shadow:0 0 12px ${color}` : ""}`,
        [{ transform: `translate(${x}px,${y0}px) rotate(0deg)`, opacity: 1 },
         { transform: `translate(${x + sway}px,${y1}px) rotate(${(R() - .5) * 160}deg)`, opacity: up ? 0 : 1 }],
        { duration: 2500 + R() * 2000, delay: R() * 1200, easing: up ? "ease-out" : "ease-in" });
    }
  };
  const confetti = (n, cols) => {
    for (let i = 0; i < n; i++) {
      const x = R() * W;
      add("", `width:${8 + R() * 7}px;height:${12 + R() * 10}px;background:${cols[i % cols.length]};border-radius:2px`,
        [{ transform: `translate(${x}px,-30px) rotate(0deg)` },
         { transform: `translate(${x + (R() - .5) * 400}px,${H + 40}px) rotate(${R() * 900}deg)` }],
        { duration: 2500 + R() * 2200, delay: R() * 900, easing: "cubic-bezier(.3,.6,.6,1)" });
    }
  };
  // Logo ekrana dönerek girer, ortada durur, çıkar
  const logoFly = (src, w, h, glow, spin = true) => {
    const r = spin ? 360 : 0;
    add(img(src), `width:${w}px;height:${h}px;object-fit:contain;filter:drop-shadow(0 0 40px ${glow})`,
      [{ transform: `translate(${-w}px,${H * .5 - h / 2}px) rotate(${-r}deg) scale(.4)` },
       { transform: `translate(${W / 2 - w / 2}px,${H * .32 - h / 2}px) rotate(0deg) scale(1.15)`, offset: .45 },
       { transform: `translate(${W / 2 - w / 2}px,${H * .32 - h / 2}px) rotate(0deg) scale(1)`, offset: .7 },
       { transform: `translate(${W + w}px,${H * .5 - h / 2}px) rotate(${r}deg) scale(.4)` }],
      { duration: 4200, easing: "ease-in-out" });
  };

  if (type === "konfeti") {
    confetti(160, ["#ff3b5c", "#ffd34d", "#4aa3ff", "#3ddc84", "#b07cff", "#ff8a3d", "#ffffff"]);
  } else if (type === "alkis") {
    rain(["👏"], 40, true, [36, 70]);
  } else if (type === "kalp") {
    rain(["💖", "❤️", "💕", "💗"], 50, true);
  } else if (type === "ates") {
    rain(["🔥"], 60, true, [40, 90]);
  } else if (type === "para") {
    rain(["💸", "💵", "💰", "🪙"], 60, false);
  } else if (type === "havai") {
    const cols = ["#ff3b5c", "#ffd34d", "#4aa3ff", "#3ddc84", "#b07cff"];
    for (let k = 0; k < 6; k++) {
      const cx = W * (.15 + R() * .7), cy = H * (.12 + R() * .4), col = cols[k % cols.length], delay = k * 450;
      for (let i = 0; i < 34; i++) {
        const a = (i / 34) * Math.PI * 2, r = 120 + R() * 110;
        add("", `width:7px;height:7px;border-radius:50%;background:${col};box-shadow:0 0 12px ${col}`,
          [{ transform: `translate(${cx}px,${cy}px) scale(1)`, opacity: 1 },
           { transform: `translate(${cx + Math.cos(a) * r}px,${cy + Math.sin(a) * r + 60}px) scale(.4)`, opacity: 0 }],
          { duration: 1400, delay, easing: "cubic-bezier(.1,.8,.3,1)" });
      }
    }
  } else if (type === "rancor") {
    const s = Math.min(W, H) * .45;
    logoFly("rancor-logo.png", s, s, "rgba(74,144,210,.9)");
    rain(["rancor-logo.png", "⭐"], 30, false, [34, 54]);
  } else if (type === "orbitrary") {
    const w = Math.min(W * .7, 1000), h = w * 187 / 1200;
    logoFly("orbitrary-logo.png", w, h, "rgba(90,200,255,.8)", false);
    rain(["orbitrary-icon.png", "✦"], 34, false, [28, 50], "#5ac8ff");
    confetti(60, ["#5ac8ff", "#e8edf5", "#2f8fd8"]);
  }
  else if (EFFECTS[type] && EFFECTS[type].photo) photoEffect(type, { add, img, rain, confetti, layer, W, H, R });
  setTimeout(() => layer.remove(), 7500);
}

// ---------- Fotoğraflı efektler (her fotoğrafa kendi teması) ----------
function photoEffect(type, { add, img, rain, confetti, layer, W, H, R }) {
  const src = EFFECTS[type].img;
  const ph = Math.min(H * .62, 560);                       // foto yüksekliği
  const frame = (extra = "") => {                          // çerçeveli foto
    const i = img(src);
    i.style.cssText = "";
    return [i, `height:${ph}px;width:auto;border-radius:18px;border:5px solid #fff;box-shadow:0 20px 60px rgba(0,0,0,.6);${extra}`];
  };
  const center = (w) => `translate(${W / 2 - w / 2}px,${H / 2 - ph / 2}px)`;
  const flash = (color, delay = 0) => add("", `width:${W}px;height:${H}px;background:${color}`,
    [{ opacity: 0 }, { opacity: .85, offset: .15 }, { opacity: 0 }], { duration: 700, delay });
  const dim = (op = .55, dur = 6000) => add("", `width:${W}px;height:${H}px;background:#000`,
    [{ opacity: 0 }, { opacity: op, offset: .1 }, { opacity: op, offset: .85 }, { opacity: 0 }], { duration: dur });
  const approxW = ph * .8;

  if (type === "bereli") {
    // Havalı giriş: yandan kayarak gelir, "😎" yağar, flaş
    const [i, css] = frame();
    const w = ph * 1.72;
    add(i, css, [
      { transform: `translate(${-w}px,${H / 2 - ph / 2}px) rotate(-8deg)` },
      { transform: `${center(w)} rotate(3deg)`, offset: .18 },
      { transform: `${center(w)} rotate(0deg) scale(1.03)`, offset: .8 },
      { transform: `translate(${W + 50}px,${H / 2 - ph / 2}px) rotate(8deg)` }], { duration: 5200, easing: "ease-in-out" });
    flash("#fff", 900);
    rain(["😎", "🕶️", "👉"], 40, false, [36, 64]);
  } else if (type === "veba") {
    // Karanlık + sis: ekran kararır, foto aşağıdan yavaşça yükselir, mikrop yağar
    dim(.7, 6500);
    const [i, css] = frame("border-color:#3a3a3a;filter:contrast(1.1) saturate(.6) drop-shadow(0 0 40px rgba(90,255,120,.35))");
    add(i, css, [
      { transform: `translate(${W / 2 - approxW / 2}px,${H + 20}px) scale(.9)`, opacity: 0 },
      { transform: `${center(approxW)} scale(1)`, opacity: 1, offset: .3 },
      { transform: `${center(approxW)} scale(1.08)`, opacity: 1, offset: .85 },
      { transform: `${center(approxW)} scale(1.15)`, opacity: 0 }], { duration: 6500, easing: "ease-out" });
    for (let k = 0; k < 14; k++) {  // yeşilimsi sis bulutları
      const y = H * (.4 + R() * .6), s = 300 + R() * 300;
      add("", `width:${s}px;height:${s * .5}px;border-radius:50%;background:radial-gradient(rgba(120,255,140,.18),transparent 70%)`,
        [{ transform: `translate(${-s + R() * W}px,${y}px)`, opacity: 0 }, { opacity: 1, offset: .3 },
         { transform: `translate(${R() * W}px,${y - 60}px)`, opacity: 0 }], { duration: 5500 + R() * 1500, delay: R() * 800 });
    }
    rain(["🦠", "💀", "🕯️"], 36, true, [28, 50]);
  } else if (type === "vesikalik") {
    // Fotoğraf çekimi: flaş patlar, foto polaroid gibi döner gelir, parıltılar
    flash("#fff", 0); flash("#fff", 350);
    const [i, css] = frame("border-width:14px;border-bottom-width:46px;border-radius:6px");
    add(i, css, [
      { transform: `${center(approxW)} rotate(-25deg) scale(.2)`, opacity: 0 },
      { transform: `${center(approxW)} rotate(4deg) scale(1.05)`, opacity: 1, offset: .2 },
      { transform: `${center(approxW)} rotate(-2deg) scale(1)`, opacity: 1, offset: .85 },
      { transform: `${center(approxW)} rotate(-2deg) scale(.9)`, opacity: 0 }], { duration: 5500, easing: "cubic-bezier(.2,1.2,.4,1)" });
    rain(["✨", "📸", "💫"], 34, false, [26, 46]);
  } else if (type === "makas") {
    // Makas Eller: ekranda çapraz kesik izleri, foto ortada, makaslar uçar
    const [i, css] = frame("border-color:#cfd6df");
    add(i, css, [
      { transform: `${center(approxW * .6)} scale(.3)`, opacity: 0 },
      { transform: `${center(approxW * .6)} scale(1)`, opacity: 1, offset: .15 },
      { transform: `${center(approxW * .6)} scale(1)`, opacity: 1, offset: .85 },
      { transform: `${center(approxW * .6)} scale(1.1)`, opacity: 0 }], { duration: 5600, easing: "ease-out" });
    for (let k = 0; k < 6; k++) {   // kesik çizgileri
      const len = Math.hypot(W, H), ang = (k % 2 ? 1 : -1) * (25 + R() * 20), y = H * (.15 + R() * .7);
      add("", `width:${len}px;height:4px;background:linear-gradient(90deg,transparent,#fff,#cfe8ff,transparent);box-shadow:0 0 14px #9fd3ff;transform-origin:0 50%`,
        [{ transform: `translate(${-len * .2}px,${y}px) rotate(${ang}deg) scaleX(0)`, opacity: 1 },
         { transform: `translate(${-len * .2}px,${y}px) rotate(${ang}deg) scaleX(1)`, opacity: 1, offset: .3 },
         { transform: `translate(${-len * .2}px,${y}px) rotate(${ang}deg) scaleX(1)`, opacity: 0 }],
        { duration: 900, delay: 300 + k * 420, easing: "ease-out" });
    }
    for (let k = 0; k < 16; k++) {  // dönen makaslar
      const y = R() * H, fs = 40 + R() * 40;
      add("✂️", `font-size:${fs}px`,
        [{ transform: `translate(${-100}px,${y}px) rotate(0deg)` },
         { transform: `translate(${W + 100}px,${y + (R() - .5) * 300}px) rotate(${720 + R() * 720}deg)` }],
        { duration: 1600 + R() * 1400, delay: R() * 3500, easing: "ease-in-out" });
    }
  }
}

// Bağış uyarısı (overlay'de büyük kutu)
export function donationCard(m) {
  const box = document.createElement("div");
  box.className = "donation";
  const top = document.createElement("div"); top.className = "d-top"; top.textContent = "💸 YENİ BAĞIŞ 💸";
  const nm = document.createElement("div"); nm.className = "d-name"; nm.textContent = m.name;
  const am = document.createElement("div"); am.className = "d-amount"; am.textContent = `${m.amount} ${CURRENCIES[m.cur] || "₺"}`;
  const tx = document.createElement("div"); tx.className = "d-text"; tx.textContent = m.text;
  box.append(top, nm, am, tx);
  return box;
}
