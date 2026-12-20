import { useEffect, useMemo, useRef, useState } from "react";
import { parseVcf } from "../lib/vcard";
import type { VCardContact } from "../lib/vcard";
import VoiceNotes from "./VoiceNotes";
import { API, apiFetch } from "../lib/api";


export type Contact = { id: number; name: string; relation: string | null; phone: string };
type FullContact = Contact & { remind_days: number; last_talked: string };

// Button dabaya → backend ko batao ki baat hui (reminder reset)
function markCalled(id: number) {
  apiFetch(`${API}/api/contacts/${id}/called`, { method: "POST", keepalive: true }).catch(() => {});
}

const btn: React.CSSProperties = {
  display: "inline-block", padding: "8px 14px", borderRadius: 999, fontWeight: 700,
  textDecoration: "none", border: "none", cursor: "pointer",
};

// 📞 + 💬 buttons (call ka aakhri button hamesha user khud dabata hai)
// Phone par wa.me (WhatsApp app khulta hai). Laptop par whatsapp:// → seedha WhatsApp Desktop app
// (wa.me laptop par pehle ek "Share on WhatsApp" web page kholta hai)
const IS_MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);

export function CallButtons({ c }: { c: Contact }) {
  const wa = c.phone.replace(/\D/g, "");
  const waLink = IS_MOBILE ? `https://wa.me/${wa}` : `whatsapp://send?phone=${wa}`;
  return (
    <span style={{ display: "inline-flex", gap: 8 }}>
      <a href={`tel:${c.phone}`} onClick={() => markCalled(c.id)} style={{ ...btn, background: "#22c55e", color: "#111" }}>
        📞 Call
      </a>
      <a
        href={waLink}
        target={IS_MOBILE ? "_blank" : undefined}
        rel="noreferrer"
        onClick={() => markCalled(c.id)}
        style={{ ...btn, background: "#25D366", color: "#111" }}
      >
        💬 WhatsApp
      </a>
    </span>
  );
}

const DIAL_SECONDS = 3;

// Aura ne "Mummy ko call karo" suna → phone par 3 sec ki ulti ginti, phir call (✕ = ruk jao). Laptop par sirf card.
export function CallCard({ contact, onClose }: { contact: Contact; onClose: () => void }) {
  const [left, setLeft] = useState(IS_MOBILE ? DIAL_SECONDS : -1); // -1 = ulti ginti nahi
  const dialedRef = useRef(false);
  useEffect(() => {
    if (left < 0) return;
    if (left === 0) {
      if (!dialedRef.current) {
        dialedRef.current = true;
        markCalled(contact.id);
        // Browser bina tap ke call kholne de toh seedha dialer; na de toh neeche bada 📞 button hai
        window.location.href = `tel:${contact.phone}`;
      }
      return;
    }
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left, contact]);

  if (left > 0) {
    return (
      <div className="call-countdown-wrap">
      <div className="call-countdown" role="alertdialog" aria-label={`${contact.name} ko call`}>
        <div style={{ fontSize: 18 }}>
          📞 <b>{contact.name}</b>
          {contact.relation ? <span style={{ opacity: 0.75 }}> ({contact.relation})</span> : null} ko call laga rahi hoon…
        </div>
        <div className="call-count">{left}</div>
        <button onClick={onClose} className="chip" style={{ padding: "10px 22px" }}>✕ Ruko, mat lagao</button>
      </div>
      </div>
    );
  }
  return (
    <div
      style={{
        maxWidth: 760, margin: "16px auto 0", textAlign: "left", background: "#14301f",
        border: "1px solid #22c55e", borderRadius: 14, padding: 14, display: "flex", alignItems: "center", gap: 12,
        flexWrap: "wrap",
      }}
    >
      <span style={{ fontSize: 18 }}>
        🏠 <b>{contact.name}</b>
        {contact.relation ? <span style={{ opacity: 0.7 }}> ({contact.relation})</span> : null}
        {left === 0 ? " · call nahi khula? Yahan dabao 👉" : " ko call karein?"}
      </span>
      <CallButtons c={contact} />
      <button onClick={onClose} style={{ ...btn, background: "var(--chip)", color: "var(--text)", marginLeft: "auto" }}>
        ✕
      </button>
    </div>
  );
}

// 📥 .vcf se apne khaas log chuno (sirf tick kiye hue hi backend par jaate hain)
function ImportVcf({ existing, onDone }: { existing: string[]; onDone: () => void }) {
  const [list, setList] = useState<VCardContact[] | null>(null);
  const [picked, setPicked] = useState<Record<number, { relation: string }>>({});
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const parsed = parseVcf(await f.text());
    setPicked({});
    setMsg(parsed.length ? null : "Is file mein koi contact nahi mila. Sahi .vcf file chuni?");
    setList(parsed.length ? parsed : null);
  }

  const shown = useMemo(() => {
    if (!list) return [];
    const t = q.toLowerCase().trim();
    return list.map((c, i) => ({ c, i })).filter(({ c }) => !t || c.name.toLowerCase().includes(t) || c.phones[0].includes(t));
  }, [list, q]);

  async function save() {
    if (!list) return;
    setBusy(true);
    let ok = 0;
    let skipped = 0;
    for (const [i, { relation }] of Object.entries(picked)) {
      const c = list[Number(i)];
      if (existing.includes(c.phones[0].replace(/\D/g, "").slice(-10))) {
        skipped++; // pehle se list mein hai
        continue;
      }
      const r = await apiFetch(`${API}/api/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: c.name, relation: relation || null, phone: c.phones[0], remind_days: 4 }),
      });
      if (r.ok) ok++;
    }
    setBusy(false);
    setList(null);
    setPicked({});
    setMsg(`✅ ${ok} log jud gaye` + (skipped ? ` · ${skipped} pehle se the` : ""));
    onDone();
  }

  const count = Object.keys(picked).length;
  return (
    <div style={{ marginTop: 12 }}>
      <label style={{ ...btn, background: "var(--chip)", color: "var(--text)", display: "inline-block" }}>
        📥 Phone ke contacts se chuno (.vcf)
        <input type="file" accept=".vcf,text/vcard,text/x-vcard" onChange={onFile} style={{ display: "none" }} />
      </label>
      <span style={{ opacity: 0.6, fontSize: 12, marginLeft: 8 }}>
        Phone: Contacts app → Export → .vcf file laptop par bhejo
      </span>
      {msg && <p style={{ margin: "8px 0 0", opacity: 0.8 }}>{msg}</p>}

      {list && (
        <div style={{ marginTop: 10, border: "1px solid var(--line)", borderRadius: 12, padding: 12 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <b>{list.length} contacts mile</b>
            <span style={{ opacity: 0.6, fontSize: 12 }}>· sirf tick kiye hue save honge 🔒</span>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Naam dhoondho..." style={{ ...input, marginLeft: "auto" }} />
          </div>
          <div style={{ maxHeight: 320, overflowY: "auto", marginTop: 8 }}>
            {shown.map(({ c, i }) => {
              const on = i in picked;
              return (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid var(--line)" }}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setPicked((p) => {
                        const n = { ...p };
                        if (on) delete n[i];
                        else n[i] = { relation: "" };
                        return n;
                      })
                    }
                  />
                  <span style={{ flex: 1 }}>
                    {c.name} <span style={{ opacity: 0.5, fontSize: 12 }}>{c.phones[0]}</span>
                  </span>
                  {on && (
                    <input
                      value={picked[i].relation}
                      onChange={(e) => setPicked((p) => ({ ...p, [i]: { relation: e.target.value } }))}
                      placeholder="Rishta (mother, friend...)"
                      style={{ ...input, width: 170 }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={save} disabled={!count || busy} style={{ ...btn, background: count ? "var(--accent)" : "var(--chip)", color: "#111" }}>
              {busy ? "⏳ Jod rahe hain..." : `➕ ${count} log jodo`}
            </button>
            <button onClick={() => setList(null)} style={{ ...btn, background: "var(--chip)", color: "var(--text)" }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const input: React.CSSProperties = {
  padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--card-2)", color: "var(--text)",
};

// 🏠 Apne log: jodo, call karo, hatao
export default function HomePanel() {
  const [contacts, setContacts] = useState<FullContact[]>([]);
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const [phone, setPhone] = useState("");
  const [days, setDays] = useState(4);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const r = await apiFetch(`${API}/api/contacts`);
      setContacts((await r.json()).contacts ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const r = await apiFetch(`${API}/api/contacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, relation: relation || null, phone, remind_days: days }),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      setError(j.detail ?? `Error ${r.status}`);
      return;
    }
    setName("");
    setRelation("");
    setPhone("");
    setDays(4);
    load();
  }

  async function remove(c: FullContact) {
    if (!window.confirm(`${c.name} ko list se hata dein?`)) return;
    await apiFetch(`${API}/api/contacts/${c.id}`, { method: "DELETE" });
    load();
  }

  return (
    <section style={{ maxWidth: 760, margin: "24px auto 0", textAlign: "left" }}>
      <h3 style={{ margin: 0 }}>🏠 Apne log</h3>
      <p style={{ opacity: 0.6, fontSize: 12, margin: "4px 0 0" }}>
        🔒 Number sirf tumhare laptop par rehte hain. Aura ko sirf naam aur rishta pata hota hai.
      </p>

      <div style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: 14, padding: 16, marginTop: 12 }}>
        {!contacts.length && <p style={{ opacity: 0.6, margin: 0 }}>Abhi koi nahi. Neeche apne logon ko jodo 👇</p>}
        {contacts.map((c) => (
          <div
            key={c.id}
            style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: "1px solid var(--line)", flexWrap: "wrap" }}
          >
            <span>
              <b>{c.name}</b>
              {c.relation && <span style={{ opacity: 0.7 }}> ({c.relation})</span>}
              <br />
              <span style={{ opacity: 0.6, fontSize: 12 }}>
                Aakhri baat: {c.last_talked} · har {c.remind_days} din mein yaad dilana
              </span>
            </span>
            <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8 }}>
              <CallButtons c={c} />
              <button onClick={() => remove(c)} style={{ ...btn, background: "transparent", border: "1px solid var(--line)", color: "#f87171" }}>
                🗑️
              </button>
            </span>
          </div>
        ))}

        <form onSubmit={add} style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Naam (jaise Mummy)" required style={{ ...input, flex: "1 1 140px" }} />
          <input value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Rishta (jaise mother)" style={{ ...input, flex: "1 1 140px" }} />
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (+91...)" required inputMode="tel" style={{ ...input, flex: "1 1 160px" }} />
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, opacity: 0.8 }}>
            Har
            <input type="number" min={1} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...input, width: 56 }} />
            din
          </label>
          <button type="submit" style={{ ...btn, background: "var(--accent)", color: "#111" }}>
            ➕ Jodo
          </button>
        </form>
        {error && <p style={{ color: "tomato", marginBottom: 0 }}>❌ {error}</p>}
        <ImportVcf existing={contacts.map((c) => c.phone.replace(/\D/g, "").slice(-10))} onDone={load} />
      </div>

      <VoiceNotes people={contacts.map((c) => c.name)} />
    </section>
  );
}
