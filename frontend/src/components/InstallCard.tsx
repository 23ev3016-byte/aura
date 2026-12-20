import { useEffect, useState } from "react";
import { installState, onInstallChange, promptInstall } from "../lib/install";

// 📲 Home par chhota card: "Aura ko phone par app ki tarah rakho"
export default function InstallCard() {
  const [state, setState] = useState(installState);
  const [hidden, setHidden] = useState(() => localStorage.getItem("aura_install_hide") === "1");
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => onInstallChange(() => setState(installState())), []);

  if (hidden || state === "none") return null;

  function later() {
    localStorage.setItem("aura_install_hide", "1");
    setHidden(true);
  }

  return (
    <div className="glass install-card">
      <img src="/icon-192.png" alt="" width={40} height={40} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>📲 Install Aura</b>
        <div className="install-sub">
          {iosHelp
            ? <>Tap <b>Share ⎋</b>, then <b>"Add to Home Screen"</b>.</>
            : "One tap from your home screen."}
        </div>
      </div>
      {state === "prompt" && <button className="chip active" onClick={() => void promptInstall()}>Install</button>}
      {state === "ios" && !iosHelp && <button className="chip active" onClick={() => setIosHelp(true)}>How?</button>}
      <button className="chip" onClick={later} aria-label="Later">✕</button>
    </div>
  );
}
