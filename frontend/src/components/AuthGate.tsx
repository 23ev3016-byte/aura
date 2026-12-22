import { useEffect, useRef, useState } from "react";
import App from "../App";
import AuroraBg from "./AuroraBg";
import { API, apiFetch, getToken, setToken } from "../lib/api";

export type Account = { id: number; email?: string | null; name?: string | null; picture?: string | null };
type Config = { mode: "local" | "google" | "code"; client_id: string | null; signup?: boolean; code_login?: boolean };

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any;
  }
}

function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Couldn't load Google login (offline?)"));
    document.head.appendChild(s);
  });
}

// 🔐 Login screen (sirf google mode mein)
function LoginScreen({ clientId, onLogin }: { clientId: string; onLogin: (token: string, user: Account) => void }) {
  const btnRef = useRef<HTMLDivElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const onLoginRef = useRef(onLogin);
  useEffect(() => {
    onLoginRef.current = onLogin; // Google ka callback hamesha naya onLogin bulaye
  });

  useEffect(() => {
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !btnRef.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: async (resp: { credential: string }) => {
            setMsg("⏳ Signing in…");
            try {
              const r = await fetch(`${API}/api/auth/google`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ credential: resp.credential }),
              });
              const j = await r.json();
              if (!r.ok) throw new Error(j.detail ?? `Login error ${r.status}`);
              onLoginRef.current(j.token, j.user);
            } catch (e) {
              setMsg("❌ " + (e instanceof Error ? e.message : String(e)));
            }
          },
        });
        window.google.accounts.id.renderButton(btnRef.current, { theme: "filled_black", size: "large", shape: "pill" });
      })
      .catch((e) => setMsg("❌ " + (e instanceof Error ? e.message : String(e))));
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <AuroraBg />
      <div className="glass" style={{ maxWidth: 420, padding: 28, textAlign: "center" }}>
        <div className="aura-logo" style={{ fontSize: 44 }}>Aura</div>
        <p style={{ opacity: 0.85, margin: "8px 0 20px" }}>Feels you. Plays you.</p>
        <div ref={btnRef} style={{ display: "flex", justifyContent: "center", minHeight: 44 }} />
        {msg && <p style={{ marginTop: 14 }}>{msg}</p>}
        <p style={{ opacity: 0.6, fontSize: 12, marginTop: 20 }}>
          🔒 Your memories, contacts and voice notes stay in your account only.
        </p>
      </div>
    </main>
  );
}

// 🔑 Code login (live link par): sirf jisko secret code pata ho
function CodeLogin({ onLogin, onBack, recover }: { onLogin: (token: string, user: Account) => void; onBack?: () => void; recover?: boolean }) {
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`${API}/api/auth/${recover ? "recover" : "code"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
      onLogin(j.token, j.user);
    } catch (err) {
      setMsg("❌ " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <AuroraBg />
      <form className="glass" onSubmit={submit} style={{ maxWidth: 420, width: "100%", padding: 28, textAlign: "center" }}>
        <div className="aura-logo" style={{ fontSize: 44 }}>Aura</div>
        <p style={{ opacity: 0.85, margin: "8px 0 20px" }}>Feels you. Plays you.</p>
        <input
          type={recover ? "text" : "password"}
          autoComplete={recover ? "off" : "current-password"}
          placeholder={recover ? "Recovery code" : "🔑 Access code"}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-label={recover ? "Recovery code" : "Access code"}
          style={{ width: "100%", padding: "12px 16px", borderRadius: 999, fontSize: 16 }}
        />
        <button className="chip" type="submit" disabled={busy} style={{ marginTop: 14, padding: "10px 22px" }}>
          {busy ? "⏳ Checking…" : "Enter →"}
        </button>
        {msg && <p style={{ marginTop: 14 }}>{msg}</p>}
        {onBack && (
          <p style={{ marginTop: 12 }}>
            <button type="button" className="link-btn" onClick={onBack}>← Create a new Aura</button>
          </p>
        )}
        <p style={{ opacity: 0.6, fontSize: 12, marginTop: 20 }}>
          {recover ? "You find it in your old Aura: More, Account, Get a recovery code." : "🔒 Owner access. 5 wrong tries = 15 min lock."}
        </p>
      </form>
    </main>
  );
}

// 🌱 Naya Aura: koi bhi link khol ke naam daale, privacy padhe, aur apna alag Aura shuru kare
function Welcome({ cfg, onLogin }: { cfg: Config; onLogin: (token: string, user: Account) => void }) {
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [other, setOther] = useState<"code" | "google" | "recover" | null>(null);
  if (other === "recover") return <CodeLogin recover onLogin={onLogin} onBack={() => setOther(null)} />;
  if (other === "code") return <CodeLogin onLogin={onLogin} onBack={() => setOther(null)} />;
  if (other === "google" && cfg.client_id) return <LoginScreen clientId={cfg.client_id} onLogin={onLogin} />;

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) return setMsg("✏️ Enter your name");
    if (!agree) return setMsg("☑️ Please read and tick the box");
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(`${API}/api/auth/guest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, agree, adult: agree }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail ?? `Error ${r.status}`);
      onLogin(j.token, j.user);
    } catch (err) {
      setMsg("❌ " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };
  const li = { margin: "4px 0" };
  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
      <AuroraBg />
      <form className="glass" onSubmit={start} style={{ maxWidth: 460, width: "100%", padding: 26, textAlign: "center" }}>
        <div className="aura-logo" style={{ fontSize: 44 }}>Aura</div>
        <p style={{ opacity: 0.9, margin: "8px 0 18px" }}>
          Reads your mood. Plays your music. Remembers you. 💜
        </p>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          aria-label="Your name"
          maxLength={40}
          autoComplete="given-name"
          style={{ width: "100%", padding: "12px 16px", borderRadius: 999, fontSize: 16 }}
        />
        <div style={{ textAlign: "left", fontSize: 12.5, opacity: 0.85, margin: "16px 0 10px", lineHeight: 1.5 }}>
          <b>🔒 Straight talk:</b>
          <ul style={{ paddingLeft: 18, margin: "6px 0" }}>
            <li style={li}>Your data lives on the Aura server, in your account only.</li>
            <li style={li}>Your words and photos go to <b>Google Gemini</b>, mic audio and web searches to <b>Groq</b> (it also answers when Gemini is busy), and sometimes Aura's spoken replies to <b>Sarvam AI</b>. Music plays via <b>YouTube</b>.</li>
            <li style={li}>Aura uses Gemini's free plan for now, so Google may use what you say to improve its products. Don't share anything you must keep secret.</li>
            <li style={li}>The camera is optional and off until you turn it on. Its video never leaves your phone. Only the mood it reads (a word like "sad") goes to Gemini so Aura can respond.</li>
            <li style={li}>Aura is a friend, not a therapist. In a crisis: 14416 or 112.</li>
            <li style={li}>Your account lives in this browser. Get a recovery code in More to open it on another phone. Download or delete anytime in Memories.</li>
          </ul>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center", fontSize: 14, cursor: "pointer" }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>I am 18 or older and I agree to the <a href="/terms.html" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy.html" target="_blank" rel="noreferrer">Privacy Policy</a></span>
        </label>
        <button className="chip" type="submit" disabled={busy} style={{ marginTop: 14, padding: "12px 26px", fontSize: 16 }}>
          {busy ? "⏳ Creating…" : "✨ Start my Aura"}
        </button>
        {msg && <p style={{ marginTop: 12 }}>{msg}</p>}
        <div style={{ marginTop: 18, fontSize: 12.5, opacity: 0.7, display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
          <button type="button" className="link-btn" onClick={() => setOther("recover")}>Already have an Aura? Use your recovery code</button>
          {cfg.client_id && (
            <button type="button" className="link-btn" onClick={() => setOther("google")}>Sign in with Google</button>
          )}
          {cfg.code_login && (
            <button type="button" className="link-btn" onClick={() => setOther("code")}>Owner? Use a code</button>
          )}
        </div>
      </form>
    </main>
  );
}

// 🚪 App ka darwaza: local mode → seedha App | signup khula → Welcome | google → Google login | code → access code
export default function AuthGate() {
  const [config, setConfig] = useState<Config | null>(null);
  const [user, setUser] = useState<Account | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg: Config = await (await fetch(`${API}/api/auth/config`)).json();
        if (cancelled) return;
        setConfig(cfg);
        if (cfg.mode === "local" || getToken()) {
          const r = await apiFetch(`${API}/api/auth/me`);
          if (r.ok && !cancelled) setUser((await r.json()).user);
        }
      } catch {
        // Backend band → App khud "🔴 backend offline" dikhayega
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    const onLogout = () => setUser(null);
    window.addEventListener("aura-logout", onLogout);
    return () => {
      cancelled = true;
      window.removeEventListener("aura-logout", onLogout);
    };
  }, []);

  if (checking) {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <AuroraBg />
        <div className="aura-logo">Aura</div>
      </main>
    );
  }

  if (config && config.mode !== "local" && config.signup && !user) {
    return (
      <Welcome
        cfg={config}
        onLogin={(token, u) => {
          setToken(token);
          setUser(u);
        }}
      />
    );
  }

  if (config?.mode === "code" && !user) {
    return (
      <CodeLogin
        onLogin={(token, u) => {
          setToken(token);
          setUser(u);
        }}
      />
    );
  }

  if (config?.mode === "google" && config.client_id && !user) {
    return (
      <LoginScreen
        clientId={config.client_id}
        onLogin={(token, u) => {
          setToken(token);
          setUser(u);
        }}
      />
    );
  }

  const logout = () => {
    setToken(null);
    window.google?.accounts?.id?.disableAutoSelect?.();
    setUser(null);
  };
  // key: naya user → App poori tarah naye sire se (pichle user ka state na bache)
  return <App key={user?.id ?? 0} account={config?.mode === "local" ? null : user} onLogout={logout} />;
}
