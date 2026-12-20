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
        <b>📲 Aura ko app ki tarah rakho</b>
        <div className="install-sub">
          {iosHelp
            ? <>Safari mein neeche <b>Share ⎋</b> dabao, phir <b>"Add to Home Screen"</b>.</>
            : "Home screen par icon, poori screen, ek tap mein khule."}
        </div>
      </div>
      {state === "prompt" && <button className="chip active" onClick={() => void promptInstall()}>Install</button>}
      {state === "ios" && !iosHelp && <button className="chip active" onClick={() => setIosHelp(true)}>Kaise?</button>}
      <button className="chip" onClick={later} aria-label="Baad mein">✕</button>
    </div>
  );
}
