import { useEffect, useRef, useState } from "react";
import { API, apiFetch } from "../lib/api";
import { quietMusic } from "../lib/talk";
import { playStream } from "../lib/streamVoice";
import type { SpeechStyle } from "../lib/streamVoice";
import { LANGS, STORY_SAMPLE, phoneLang, shown } from "../lib/voices";

type Voices = { voice: string; story_voice: string; lang: string };

function useVoiceSettings() {
  const [s, setS] = useState<Voices | null>(null);
  const [note, setNote] = useState("");
  const playing = useRef<AbortController | null>(null);
  useEffect(() => {
    apiFetch(`${API}/api/daily/settings`).then((r) => (r.ok ? r.json() : Promise.reject())).then(setS).catch(() => {});
    return () => playing.current?.abort();
  }, []);
  /** Save karo, phir namoona sunao (tap se hi aata hai, isliye DND mein bhi theek). */
  async function save(change: Partial<Voices>, sample: string, style: SpeechStyle = "") {
    playing.current?.abort();
    const mine = (playing.current = new AbortController());
    setNote("");
    const r = await apiFetch(`${API}/api/daily/settings`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
    }).catch(() => null);
    if (!r?.ok) return setNote("Couldn't save. Check the internet and try again.");
    setS(await r.json());
    if (mine.signal.aborted) return;
    quietMusic(); // gaane ke upar namoona nahi
    const ok = await playStream(sample, mine.signal, () => {}, style);
    if (!ok && !mine.signal.aborted) setNote("Saved. The sample is busy right now.");
  }
  return { s, note, save };
}

const sampleFor = (lang: string) => (LANGS.find((l) => l.id === lang) ?? LANGS[0]).sample;

/** 🌍 More mein aur pehli baar ke tour mein */
export function LangPicker() {
  const { s, note, save } = useVoiceSettings();
  const mine = phoneLang(navigator.languages ?? []);
  // Phone Telugu mein hai to Telugu sabse aage
  const list = mine ? [...LANGS].sort((a, b) => Number(b.id === mine) - Number(a.id === mine)) : LANGS;
  return (
    <>
      <div className="pills">
        {list.map((l) => (
          <button key={l.id} className={`pill ${s?.lang === l.id ? "on" : ""}`} aria-pressed={s?.lang === l.id} lang={l.id === "auto" ? undefined : l.id}
            onClick={() => save({ lang: l.id }, l.sample)}>{l.name}</button>
        ))}
      </div>
      {note && <p className="dim" role="status">{note}</p>}
    </>
  );
}

export default function VoiceSettings() {
  const { s, note, save } = useVoiceSettings();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<"aura" | "story">("aura");
  const picked = open === "aura" ? s?.voice ?? "" : s?.story_voice ?? "";
  const list = shown(open, all, picked);
  const pick = (id: string) =>
    open === "aura"
      ? apiLang().then((lang) => save({ voice: id }, sampleFor(lang)))
      : save({ story_voice: id }, STORY_SAMPLE, "story");
  return (
    <>
      <section className="shelf">
        <div className="shelf-head"><h2>Language</h2></div>
        <LangPicker />
        <p className="dim">She talks, writes stories and picks songs in this language. "Same as I speak" follows you, with Hindi songs.</p>
      </section>
      <section className="shelf">
        <div className="shelf-head"><h2>Voices</h2></div>
        <div className="pills" role="group" aria-label="Which voice">
          <button className={`pill ${open === "aura" ? "on" : ""}`} aria-pressed={open === "aura"} onClick={() => setOpen("aura")}>Aura talking</button>
          <button className={`pill ${open === "story" ? "on" : ""}`} aria-pressed={open === "story"} onClick={() => setOpen("story")}>Stories and courage</button>
        </div>
        {open === "story" && (
          <div className="pills voice-row">
            <button className={`pill ${s && !picked ? "on" : ""}`} aria-pressed={!!s && !picked} onClick={() => save({ story_voice: "" }, STORY_SAMPLE, "story")}>Same as Aura</button>
          </div>
        )}
        {(["woman", "man"] as const).map((who) => (
          <div key={who} className="voice-row">
            <small>{who === "woman" ? "Women" : "Men"}</small>
            <div className="pills">
              {list.filter((v) => v.who === who).map((v) => (
                <button key={v.id} className={`pill ${picked === v.id ? "on" : ""}`} aria-pressed={picked === v.id} onClick={() => pick(v.id)}>{v.label}</button>
              ))}
            </div>
          </div>
        ))}
        <div className="pills voice-row"><button className="pill" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Fewer voices" : "All 30 voices"}</button></div>
        <p className="dim" role="status">{note || (open === "aura" ? "Tap one to hear it. She uses it from the next time she wakes up." : "Tap one to hear it read a line. These are AI voices, not recordings of people.")}</p>
      </section>
    </>
  );
}

// Bhasha upar wale picker mein abhi badli ho sakti hai → taaza poochho
const apiLang = () =>
  apiFetch(`${API}/api/daily/settings`).then((r) => r.json()).then((j) => String(j.lang ?? "auto")).catch(() => "auto");
