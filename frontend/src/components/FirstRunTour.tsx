import { useState } from "react";

type Step = { icon: string; title: string; body: React.ReactNode; goto?: string; cta?: string };

const STEPS: Step[] = [
  {
    icon: "🎙️",
    title: "Bas bolo, Aura sunegi",
    body: (
      <>
        <b>Live</b> tab mein "Aura Live chalu karo" dabao, phir kabhi bhi <b>"Hey Aura"</b> bolo. Jaise:
        <ul>
          <li>"Koi sukoon wala gaana bajao"</li>
          <li>"Mummy ko call karo"</li>
          <li>"Mummy ka message padho"</li>
          <li>"Aaj mann udaas hai"</li>
        </ul>
        Kisi bhi bhasha mein bolo. Bolna na ho toh wahin chat box mein likho.
      </>
    ),
    goto: "live",
    cta: "Live kholo",
  },
  {
    icon: "📷",
    title: "Chehra dekh ke mood",
    body: (
      <>
        Home par mood camera on karo. Aura tumhara mood padh ke gaane chunegi. Video tumhare phone se bahar nahi
        jaata. Na chahiye toh 📷 se band kar do.
      </>
    ),
  },
  {
    icon: "👨‍👩‍👦",
    title: "Apne logon ko jodo",
    body: (
      <>
        <b>Apne log</b> tab mein Mummy, Papa, doston ke number jodo. Phir bas bolna "Mummy ko call karo" aur Aura
        call laga degi. Ghar walon se voice note record karwa ke daal do: jab mann udaas ho, Aura khud poochh ke
        sunayegi, ya padh ke batayegi.
      </>
    ),
    goto: "log",
    cta: "Abhi jodo",
  },
  {
    icon: "💜",
    title: "Tum akele nahi ho",
    body: (
      <>
        Aura dheere-dheere tumhe yaad rakhti hai (<b>Yaadein</b> tab mein dekho, badlo ya mita do). Mushkil waqt mein
        Tele-MANAS <b>14416</b> (free, 24x7) ya <b>112</b>. Chalo, shuru karte hain!
      </>
    ),
  },
];

/** 👋 Naye user ka pehla tour (ek hi baar). onGoto = tab badlo. */
export default function FirstRunTour({ onDone, onGoto }: { onDone: () => void; onGoto: (tab: string) => void }) {
  const [i, setI] = useState(0);
  const s = STEPS[i];
  const last = i === STEPS.length - 1;
  return (
    <div className="tour-backdrop" role="dialog" aria-modal="true" aria-label="Aura ka chhota tour">
      <div className="glass tour-card">
        <div style={{ fontSize: 46 }}>{s.icon}</div>
        <h3 style={{ margin: "6px 0 8px" }}>{s.title}</h3>
        <div className="tour-body">{s.body}</div>
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, k) => (
            <span key={k} className={k === i ? "on" : ""} />
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          {s.goto && (
            <button
              className="chip"
              onClick={() => {
                onGoto(s.goto!);
                onDone();
              }}
            >
              {s.cta}
            </button>
          )}
          <button className="chip tour-next" onClick={() => (last ? onDone() : setI(i + 1))}>
            {last ? "✨ Shuru karo" : "Aage →"}
          </button>
        </div>
        {!last && (
          <button className="link-btn" style={{ marginTop: 10, fontSize: 12.5, opacity: 0.7 }} onClick={onDone}>
            Tour chhodo
          </button>
        )}
      </div>
    </div>
  );
}
