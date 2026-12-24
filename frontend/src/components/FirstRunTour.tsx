import { useState } from "react";
import { LangPicker } from "./VoiceSettings";

type Step = { icon: string; title: string; body: React.ReactNode; goto?: string; cta?: string };

const STEPS: Step[] = [
  {
    icon: "🌍",
    title: "Which language feels like home?",
    body: <><LangPicker /><p>Change it any time in <b>More</b>.</p></>,
  },
  {
    icon: "🎙️",
    title: "Just talk",
    body: (
      <>
        Tap the big button on <b>Home</b> and Aura starts talking. Later, just say <b>"Hey Aura"</b>:
        <ul>
          <li>"Play something calm"</li>
          <li>"Call Mom"</li>
          <li>"I'm feeling low today"</li>
        </ul>
        Any language. Or just type.
      </>
    ),
    goto: "live",
    cta: "Open Aura",
  },
  {
    icon: "🎵",
    title: "Any song you like",
    body: <><b>Search</b> for a song, or ask Aura. She won't start music without asking you. Everything else (news, party, mood camera) is under <b>More</b>.</>,
    goto: "search",
    cta: "Find a song",
  },
  {
    icon: "👨‍👩‍👦",
    title: "Add your people",
    body: <>Add family in <b>More → Family</b>. Then "Call Mom" just works, and their voice notes play when you need them.</>,
    goto: "log",
    cta: "Add now",
  },
  {
    icon: "💜",
    title: "You're not alone",
    body: (
      <>
        Aura remembers you (see <b>Memories</b>). In a hard moment: Tele-MANAS <b>14416</b> (free, 24x7) or <b>112</b>.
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
    <div className="tour-backdrop" role="dialog" aria-modal="true" aria-label="Quick tour">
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
            {last ? "✨ Let's go" : "Next →"}
          </button>
        </div>
        {!last && (
          <button className="link-btn" style={{ marginTop: 10, fontSize: 12.5, opacity: 0.7 }} onClick={onDone}>
            Skip tour
          </button>
        )}
      </div>
    </div>
  );
}
