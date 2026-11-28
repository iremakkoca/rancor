import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getDatabase, ref, push, query, limitToLast, onChildAdded, onValue, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
import { firebaseConfig } from "./config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const messagesRef = ref(db, "messages");

// ---------- Roller, çıkartmalar, efektler ----------
export const ROLES = {
  mod:    { label: "Moderatör", icon: "🔨", color: "#4aa3ff" },
  fan:    { label: "Fan",       icon: "💖", color: "#ff6fb1" },
  koruma: { label: "Koruma",    icon: "🛡️", color: "#b9c4d4" },
  asker:  { label: "Asker",     icon: "🪖", color: "#7bd06a" },
  disci:  { label: "Dişçi",     icon: "🦷", color: "#7fe3e0" },
};
export const STICKERS = ["😂", "🔥", "💀", "😭", "👍", "❤️", "🤡", "🎉", "👑", "🦖", "😎", "🤝", "🫡", "🇹🇷", "GG", "EZ", "F"];
export const EFFECTS = {
  konfeti: { label: "Konfeti",      icon: "🎉", verb: "konfeti patlattı" },
  kalp:    { label: "Kalpler",      icon: "💖", verb: "kalp yağdırdı" },
  ates:    { label: "Ateş",         icon: "🔥", verb: "ortalığı yaktı" },
  para:    { label: "Para yağmuru", icon: "💸", verb: "para yağdırdı" },
  havai:   { label: "Havai fişek",  icon: "🎆", verb: "havai fişek attı" },
  rancor:  { label: "Rancor",       icon: "🇹🇷", verb: "Rancor'u çağırdı" },
};

// ---------- Firebase ----------
let serverOffset = 0;
onValue(ref(db, ".info/serverTimeOffset"), s => { serverOffset = s.val() || 0; });
const openedAt = Date.now();
export const isNew = m => m.t && m.t > openedAt + serverOffset - 3000;

export function listen(cb, last = 40) {
  onChildAdded(query(messagesRef, limitToLast(last)), snap => {
    const m = snap.val();
    if (m && m.name && m.text) cb({ id: snap.key, kind: "msg", role: "fan", ...m });
  });
}

export function sendMessage({ name, role, kind = "msg", text, hl = false }) {
  return push(messagesRef, { name, role, kind, text, hl: !!hl, t: serverTimestamp() });
}

export function nameColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h}, 85%, 68%)`;
}

// ---------- Mesajı ekrana çizme (site ve overlay ortak) ----------
export function badge(roleKey) {
  const r = ROLES[roleKey] || ROLES.fan;
  const s = document.createElement("span");
  s.className = "badge";
  // 8 haneli hex (renk + saydamlık): eski Chromium sürümleriyle de uyumlu
  s.style.color = r.color;
  s.style.background = r.color + "2e";
  s.style.border = "1px solid " + r.color + "8c";
  s.textContent = `${r.icon} ${r.label}`;
  return s;
}

export function renderMessage(m) {
  const div = document.createElement("div");
  div.className = "msg kind-" + m.kind + (m.hl ? " hl" : "");
  const b = document.createElement("b");
  b.className = "nick";
  b.textContent = m.name;
  b.style.color = nameColor(m.name);
  div.append(badge(m.role), b);

  if (m.kind === "sticker") {
    const s = document.createElement("span");
    s.className = "sticker" + (/^[A-Za-z]+$/.test(m.text) ? " word" : "");
    s.textContent = m.text;
    div.append(s);
  } else if (m.kind === "fx") {
    const e = EFFECTS[m.text];
    const s = document.createElement("span");
    s.className = "fxline";
    s.textContent = e ? `${e.verb}! ${e.icon}` : "efekt gönderdi ✨";
    div.append(s);
  } else {
    div.append(document.createTextNode(": " + m.text));
  }
  return div;
}

// Ortak CSS (rozet, çıkartma, efekt satırı)
export const SHARED_CSS = `
  .badge { display:inline-block; font-size:.72em; font-weight:700; padding:2px 8px; margin-right:6px; border-radius:999px;
           vertical-align:middle; white-space:nowrap; }
  .nick { font-weight:800; }
  .sticker { display:inline-block; font-size:2.4em; line-height:1; margin-left:8px; vertical-align:middle; animation: stk .5s cubic-bezier(.2,1.8,.4,1); }
  .sticker.word { font-weight:900; font-size:1.8em; background:linear-gradient(90deg,#ff5a73,#ffd34d); -webkit-background-clip:text; background-clip:text; color:transparent; letter-spacing:2px; text-shadow:none; filter:drop-shadow(0 2px 3px rgba(0,0,0,.6)); }
  .fxline { margin-left:6px; font-style:italic; color:#ffd34d; }
  @keyframes stk { from { transform: scale(0) rotate(-20deg); } to { transform: none; } }
`;

// ---------- Ekran efektleri ----------
export function playEffect(type, logoUrl = "rancor-logo.png") {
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
  const rain = (chars, n, up, size = [30, 60]) => {
    for (let i = 0; i < n; i++) {
      const x = R() * W, sway = (R() - .5) * 240, fs = size[0] + R() * (size[1] - size[0]);
      const y0 = up ? H + 60 : -80, y1 = up ? -100 : H + 80;
      add(chars[i % chars.length], `font-size:${fs}px`,
        [{ transform: `translate(${x}px,${y0}px) rotate(0deg)`, opacity: 1 },
         { transform: `translate(${x + sway}px,${y1}px) rotate(${(R() - .5) * 120}deg)`, opacity: up ? 0 : 1 }],
        { duration: 2500 + R() * 2000, delay: R() * 1200, easing: up ? "ease-out" : "ease-in" });
    }
  };

  if (type === "konfeti") {
    const cols = ["#ff3b5c", "#ffd34d", "#4aa3ff", "#3ddc84", "#b07cff", "#ff8a3d", "#ffffff"];
    for (let i = 0; i < 160; i++) {
      const x = R() * W;
      add("", `width:${8 + R() * 7}px;height:${12 + R() * 10}px;background:${cols[i % cols.length]};border-radius:2px`,
        [{ transform: `translate(${x}px,-30px) rotate(0deg)` },
         { transform: `translate(${x + (R() - .5) * 400}px,${H + 40}px) rotate(${R() * 900}deg)` }],
        { duration: 2500 + R() * 2200, delay: R() * 900, easing: "cubic-bezier(.3,.6,.6,1)" });
    }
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
    const img = document.createElement("img");
    img.src = logoUrl;
    const s = Math.min(W, H) * .45;
    add(img, `width:${s}px;height:${s}px;filter:drop-shadow(0 0 40px rgba(74,144,210,.9))`,
      [{ transform: `translate(${-s}px,${H * .5 - s / 2}px) rotate(-360deg) scale(.4)` },
       { transform: `translate(${W / 2 - s / 2}px,${H * .3 - s / 2}px) rotate(0deg) scale(1.15)`, offset: .45 },
       { transform: `translate(${W / 2 - s / 2}px,${H * .3 - s / 2}px) rotate(0deg) scale(1)`, offset: .7 },
       { transform: `translate(${W + s}px,${H * .5 - s / 2}px) rotate(360deg) scale(.4)` }],
      { duration: 4200, easing: "ease-in-out" });
    rain(["🇹🇷", "⭐"], 30, false, [30, 50]);
  }
  setTimeout(() => layer.remove(), 7000);
}
