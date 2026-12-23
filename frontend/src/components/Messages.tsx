import { useCallback, useEffect, useState } from "react";
import { API, apiFetch, errorText } from "../lib/api";
import { inAndroidApp as inApp, isAndroid, isLite, onApp, tellApp } from "../lib/android";

const inAndroidApp = inApp && !isLite; // Lite app notification nahi padhti
import { takeShared, waLink } from "../lib/whatsapp";
import type { Draft } from "../lib/whatsapp";
import Icon from "./Icon";

export type InboxMsg = { id: number; app: string; sender: string; text: string; at: number };
type Inbox = { messages: InboxMsg[]; unseen: number[]; phone: { created_at: number; last_used_at: number | null } | null };

const when = (t: number) => new Date(t * 1000).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const post = (path: string, body?: unknown, method = "POST") =>
  apiFetch(`${API}/api/messages${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

/** 🔔 Phone juda ho tabhi, har minute (page saamne ho): koi naya message? */
export function useNewMessages(refresh: unknown): [InboxMsg[], () => void, () => void] {
  const [fresh, setFresh] = useState<InboxMsg[]>([]);
  useEffect(() => {
    let linked = true;
    let gone = false;
    const check = () => {
      if (!linked || document.hidden) return;
      apiFetch(`${API}/api/messages`).then((r) => r.json()).then((j: Inbox) => {
        if (gone) return;
        linked = !!j.phone;
        setFresh((j.messages ?? []).filter((m) => j.unseen.includes(m.id)));
      }).catch(() => {});
    };
    check();
    const t = window.setInterval(check, 45000);
    document.addEventListener("visibilitychange", check);
    return () => { gone = true; window.clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [refresh]);
  const seen = useCallback(() => {
    if (fresh.length) post("/seen", { ids: fresh.map((m) => m.id) }).catch(() => {});
    setFresh([]);
  }, [fresh]);
  // Aura khud bata rahi hai: "seen" backend karega jab woh padh le. Live na chale toh agli jaanch mein banner wapas.
  const hide = useCallback(() => setFresh([]), []);
  return [fresh, seen, hide];
}

export function MessageBanner({ items, onTell, onClose }: { items: InboxMsg[]; onTell: () => void; onClose: () => void }) {
  if (!items.length) return null;
  const m = items[0];
  return (
    <div className="card-row" role="status">
      <span className="link-ico"><Icon name="message" /></span>
      <span className="card-text"><b>{m.sender}{items.length > 1 && ` and ${items.length - 1} more`}</b><small>{m.text}</small></span>
      <button className="pill on" onClick={onTell}>Tell me</button>
      <button className="pl-btn" onClick={onClose} aria-label="Dismiss"><Icon name="close" /></button>
    </div>
  );
}

/** ✍️ Aura ne likha, bhejega user */
export function DraftCard({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [text, setText] = useState(draft.text);
  return (
    <div className="card-row draft" role="dialog" aria-label={`Message to ${draft.name}`}>
      <b>To {draft.name}</b>
      <textarea value={text} rows={3} onChange={(e) => setText(e.target.value)} aria-label="Message" />
      <span className="pills">
        <a className="pill on" href={waLink(draft.phone, text)} target="_blank" rel="noreferrer" onClick={onClose}>Open in WhatsApp</a>
        <button className="pill" onClick={onClose}>Cancel</button>
      </span>
      {!draft.phone && <small className="dim">No saved number for {draft.name}, so pick the chat in WhatsApp.</small>}
    </div>
  );
}

// 📩 More → Messages: paste karo ya Android phone jodo
export default function MessagesPage({ onAsk }: { onAsk: (text: string) => void }) {
  const [box, setBox] = useState<Inbox | null>(null);
  const [from, setFrom] = useState("");
  const [text, setText] = useState("");
  const [key, setKey] = useState("");
  const [err, setErr] = useState("");
  const [appOn, setAppOn] = useState(false); // 🤖 app ko notification access mila aur key hai
  const load = useCallback(() => {
    apiFetch(`${API}/api/messages`).then((r) => r.json()).then(setBox).catch(() => setErr("Couldn't load messages. Check the internet."));
  }, []);
  useEffect(() => {
    load();
    takeShared().then((t) => { if (t) setText(t); }); // WhatsApp → Share → Aura
    const off = onApp((e) => {
      if (e.type === "messages") setAppOn(e.value);
      if (e.type === "check") tellApp("ready"); // Messages pehle se khula tha, kuch share hua
      if (e.type === "shared") setText(e.value);
      if (e.type === "error") setErr(e.value);
    });
    tellApp("ready");
    const every = setInterval(() => { if (!document.hidden) load(); }, 20_000); // naya message khud dikhe
    return () => { clearInterval(every); off(); };
  }, [load]);

  async function ask() {
    setErr("");
    const r = await post("/paste", { sender: from, text }).catch(() => null);
    if (!r?.ok) return setErr(r ? await errorText(r) : "No internet right now.");
    const who = from.trim();
    onAsk(who ? `${who} sent me this message: "${text.trim()}". What do you think?` : `I got this message: "${text.trim()}". What do you think?`);
  }
  async function connect() {
    const r = await post("/key").catch(() => null);
    if (!r?.ok) return setErr("Couldn't make a key. Try again.");
    const k = (await r.json()).key;
    if (inAndroidApp) tellApp("connect", k); // app khud key rakh leti hai, permission maangti hai
    else setKey(k);
    load();
  }
  const disconnect = () => { tellApp("disconnect"); post("/key", undefined, "DELETE").then(load); };
  const hook = `${API || window.location.origin}/api/messages/hook`;
  return (
    <div className="page">
      <form className="msg-form" onSubmit={(e) => { e.preventDefault(); if (text.trim()) ask(); }}>
        <h2>Ask Aura about a message</h2>
        <p className="dim">In WhatsApp, hold the message, tap the copy icon, then paste it here.</p>
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Who sent it?" maxLength={60} aria-label="Who sent it" />
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the message" rows={3} maxLength={1500} aria-label="Message" />
        <button className="pill on" disabled={!text.trim()}>What does Aura think?</button>
        {err && <p className="pl-err" role="alert">{err}</p>}
      </form>

      <section>
        <div className="shelf-head"><h2>Let Aura hear new messages</h2>{(inAndroidApp ? appOn : box?.phone) && <span className="tag">{box?.phone?.last_used_at ? "Connected" : "Waiting for the first message"}</span>}</div>
        {inAndroidApp ? (
          <p className="dim">Aura tells you when someone writes, and what she makes of it. Single chats only, no groups.</p>
        ) : (
          <>
            <p className="dim">This needs the full Aura app for Android, installed by cable for now: phones block this permission in apps downloaded from a link. iPhones don't let apps read messages, so use paste there.</p>
            {isAndroid && !inApp && <div className="pills"><a className="pill on" href="/get.html">Get the Android app without WhatsApp</a></div>}
          </>
        )}
        {key ? (
          <ol className="steps">
            <li>Install <b>MacroDroid</b> from the Play Store and tap Add Macro.</li>
            <li>Trigger: <b>Notification, Notification Received</b>. Choose WhatsApp, any content.</li>
            <li>Action: <b>Web Interactions, HTTP Request</b>. Method <b>POST</b>, and this URL: <Copy value={hook} /></li>
            <li>In its header parameters, add <b>X-Aura-Key</b> with this value: <Copy value={key} /></li>
            <li>In the content body, choose text/plain. Put <b>Notification title</b> on line 1 and <b>Notification text</b> on line 2, both from the "..." menu.</li>
            <li>Save it, then ask a friend to text you.</li>
          </ol>
        ) : (
          <div className="pills">
            {inAndroidApp && !appOn && <button className="pill on" onClick={connect}>Connect WhatsApp</button>}
            {!inAndroidApp && <button className="pill" onClick={connect}>Use MacroDroid instead</button>}
            {box?.phone && <button className="pill" onClick={disconnect}>Disconnect</button>}
          </div>
        )}
        {key && <p className="dim">Keep the key private. It is shown only once.</p>}
        <p className="dim">Aura never sees your WhatsApp account. Messages with OTPs or passwords are thrown away, the rest are deleted after 7 days. When you ask about a message, or she tells you about a new one, it goes to Google Gemini.</p>
      </section>

      {!!box?.messages.length && (
        <section>
          <div className="shelf-head"><h2>Last 7 days</h2><button className="text-btn" onClick={() => post("", undefined, "DELETE").then(load)}>Delete all</button></div>
          <ul className="rows">
            {box.messages.map((m) => (
              <li key={m.id}>
                <button className="row" onClick={() => onAsk(`What do you think about ${m.sender}'s message: "${m.text}"?`)}>
                  <span className="row-text"><b>{m.sender}</b><small className="msg-body">{m.text}</small></span>
                  <span className="row-time">{when(m.at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Copy({ value }: { value: string }) {
  const [ok, setOk] = useState(false);
  return (
    <span className="copy">
      <code>{value}</code>
      <button type="button" className="pill" onClick={() => navigator.clipboard?.writeText(value).then(() => setOk(true)).catch(() => {})}>{ok ? "Copied" : "Copy"}</button>
    </span>
  );
}
