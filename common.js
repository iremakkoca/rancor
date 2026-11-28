import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getDatabase, ref, push, query, limitToLast, onChildAdded, onValue, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
import { firebaseConfig } from "./config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const messagesRef = ref(db, "messages");

// Sunucu saatiyle sayfanın açıldığı an (eski mesajları "yeni" saymamak için)
let serverOffset = 0;
onValue(ref(db, ".info/serverTimeOffset"), s => { serverOffset = s.val() || 0; });
const openedAt = Date.now();
export const isNew = m => m.t && m.t > openedAt + serverOffset - 3000;

export function listen(cb, last = 40) {
  onChildAdded(query(messagesRef, limitToLast(last)), snap => {
    const m = snap.val();
    if (m && m.name && m.text) cb({ id: snap.key, ...m });
  });
}

export function sendMessage(name, text, hl = false) {
  return push(messagesRef, { name, text, hl: !!hl, t: serverTimestamp() });
}

export function nameColor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h}, 85%, 68%)`;
}
