import { useEffect, useRef, useState } from "react";
import App from "../App";
import AuroraBg from "./AuroraBg";
import { API, apiFetch, getToken, setToken } from "../lib/api";

export type Account = { id: number; email?: string | null; name?: string | null; picture?: string | null };
type Config = { mode: "local" | "google"; client_id: string | null };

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
    s.onerror = () => reject(new Error("Google login load nahi hua (internet?)"));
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
            setMsg("⏳ Login ho raha hai...");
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
        <p style={{ opacity: 0.85, margin: "8px 0 20px" }}>Tumhara mood. Tumhare gaane. Tumhara saathi.</p>
        <div ref={btnRef} style={{ display: "flex", justifyContent: "center", minHeight: 44 }} />
        {msg && <p style={{ marginTop: 14 }}>{msg}</p>}
        <p style={{ opacity: 0.6, fontSize: 12, marginTop: 20 }}>
          🔒 Login sirf tumhe pehchanne ke liye hai. Tumhari yaadein, contacts aur voice notes sirf tumhare account mein
          rehte hain — kisi aur user ko nahi dikhte.
        </p>
      </div>
    </main>
  );
}

// 🚪 App ka darwaza: local mode → seedha App | google mode → pehle login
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
  return <App key={user?.id ?? 0} account={config?.mode === "google" ? user : null} onLogout={logout} />;
}
