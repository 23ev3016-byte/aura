import { useEffect, useState } from "react";
import { API, apiFetch } from "../lib/api";

// 🤝 Hard Rule 3: kisi ki AI aawaz sirf uski ijaazat se, sirf tumhare liye, aur kabhi bhi band
export type ConsentPerson = {
  person: string;
  clips: number;
  in_use: boolean;
  consent: { given_by: string; method: string; note: string; given_at: number; enabled: boolean } | null;
};

const btn: React.CSSProperties = { padding: "6px 12px", borderRadius: 999, fontWeight: 700, border: "none", cursor: "pointer" };
const input: React.CSSProperties = {
  padding: "8px 12px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--card-2)", color: "var(--text)",
};

function day(ts: number) {
  return new Date(ts * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

type Props = { onChange: (list: ConsentPerson[]) => void; reloadKey: number };

export default function VoiceConsent({ onChange, reloadKey }: Props) {
  const [list, setList] = useState<ConsentPerson[]>([]);
  const [methods, setMethods] = useState<Record<string, string>>({});
  const [form, setForm] = useState<{ person: string; given_by: string; method: string; note: string; confirm: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function load() {
    try {
      const r = await apiFetch(`${API}/api/voice-consent`);
      const j = await r.json();
      setList(j.people ?? []);
      setMethods(j.methods ?? {});
      onChange(j.people ?? []);
    } catch {
      /* backend band */
    }
  }

  useEffect(() => {
    const t = window.setTimeout(load, 0); // effect ke andar seedha setState nahi (React compiler rule)
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  function startForm(person = "") {
    setMsg(null);
    setForm({ person, given_by: person, method: "phone", note: "", confirm: false });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const r = await apiFetch(`${API}/api/voice-consent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      setMsg("❌ " + (j.detail ?? `Error ${r.status}`));
      return;
    }
    setMsg(`✅ Consent saved for ${form.person}.`);
    setForm(null);
    load();
  }

  async function toggle(p: ConsentPerson) {
    const enabled = !p.consent?.enabled;
    await apiFetch(`${API}/api/voice-consent/${encodeURIComponent(p.person)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    });
    setMsg(enabled ? `▶ ${p.person}'s AI voice is on` : `⏸ ${p.person}'s AI voice is off (clips kept)`);
    load();
  }

  async function revoke(p: ConsentPerson) {
    if (!window.confirm(`Withdraw consent for ${p.person}? All ${p.clips} AI clips will be deleted.`)) return;
    const r = await apiFetch(`${API}/api/voice-consent/${encodeURIComponent(p.person)}`, { method: "DELETE" });
    const j = await r.json().catch(() => ({}));
    setMsg(`🚫 Consent withdrawn. Deleted ${j.deleted ?? 0} clips.`);
    load();
  }

  return (
    <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: "var(--card-2)", border: "1px solid var(--line)" }}>
      <b>🤝 Consent</b>
      <div style={{ fontSize: 12, opacity: 0.7, margin: "2px 0 8px" }}>
        Only with that person's yes. Only for you. Switch off anytime.
      </div>

      {list.map((p) => (
        <div key={p.person} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "6px 0", borderTop: "1px solid var(--line)" }}>
          <span style={{ flex: 1, minWidth: 200 }}>
            <b>{p.person}</b> <span style={{ opacity: 0.6, fontSize: 12 }}>· {p.clips} AI clips</span>
            <br />
            {p.consent ? (
              <span style={{ fontSize: 12, opacity: 0.8 }}>
                ✅ Yes from {p.consent.given_by} ({methods[p.consent.method] ?? p.consent.method}) · {day(p.consent.given_at)}
                {p.consent.note && ` · "${p.consent.note}"`}
                {!p.consent.enabled && " · ⏸ off"}
              </span>
            ) : (
              <span style={{ fontSize: 12, color: "#fbbf24" }}>⚠️ No consent yet. Clips stay unused.</span>
            )}
          </span>
          {p.consent ? (
            <>
              <button onClick={() => toggle(p)} style={{ ...btn, background: p.consent.enabled ? "#22c55e" : "var(--chip)", color: p.consent.enabled ? "#111" : "var(--text)" }}>
                {p.consent.enabled ? "🟢 On" : "⚪ Off"}
              </button>
              <button onClick={() => revoke(p)} style={{ ...btn, background: "transparent", border: "1px solid #7f1d1d", color: "#f87171" }}>
                🚫 Withdraw
              </button>
            </>
          ) : (
            <button onClick={() => startForm(p.person)} style={{ ...btn, background: "#6366f1", color: "#fff" }}>
              🤝 Record consent
            </button>
          )}
        </div>
      ))}

      {!form && (
        <button onClick={() => startForm()} style={{ ...btn, background: "var(--chip)", color: "var(--text)", marginTop: 6 }}>
          ➕ Add consent
        </button>
      )}

      {form && (
        <form onSubmit={save} style={{ display: "grid", gap: 8, marginTop: 8 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input value={form.person} onChange={(e) => setForm({ ...form, person: e.target.value })} placeholder="Whose voice? (e.g. Mom)" list="aura-people" required style={{ ...input, flex: "1 1 140px" }} />
            <input value={form.given_by} onChange={(e) => setForm({ ...form, given_by: e.target.value })} placeholder="Who said yes?" required style={{ ...input, flex: "1 1 140px" }} />
            <select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })} style={input}>
              {Object.entries(methods).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Note (optional), e.g. 'said yes on a call, 18 Dec'" style={input} maxLength={300} />
          <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "flex-start" }}>
            <input type="checkbox" checked={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.checked })} />
            <span>
              I confirm <b>{form.person || "this person"}</b> said yes to an AI copy of their voice, only for me. If they
              change their mind, I'll withdraw it.
            </span>
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" disabled={!form.confirm} style={{ ...btn, background: form.confirm ? "var(--accent)" : "var(--chip)", color: "#111" }}>
              ✅ Save consent
            </button>
            <button type="button" onClick={() => setForm(null)} style={{ ...btn, background: "var(--chip)", color: "var(--text)" }}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {msg && <p style={{ margin: "8px 0 0", fontSize: 13 }}>{msg}</p>}
    </div>
  );
}
