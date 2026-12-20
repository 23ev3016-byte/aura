import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { API, apiFetch } from "../lib/api";

// 📈 Mood ka safar: har din kitne pal khush / shaant / bhaari (gaane + baatcheet ke mood se)
type Day = { day: string; khush: number; shaant: number; bhaari: number; total: number };
type History = {
  days: Day[];
  total: number;
  active_days: number;
  heavy_days: number;
  top_mood: string | null;
  share: Record<Group, number>;
};
type Group = "khush" | "shaant" | "bhaari";

// Categorical slots 1-3 (dark steps), validated on the app's dark surface (#1a1830): all checks pass
const SERIES: { key: Group; label: string; color: string }[] = [
  { key: "khush", label: "😊 Khush", color: "#338ced" },
  { key: "shaant", label: "😌 Shaant", color: "#e76624" },
  { key: "bhaari", label: "😔 Bhaari", color: "#00a888" },
];
const MOOD_NAME: Record<string, string> = {
  happy: "😊 khush", surprise: "😲 hairaan", neutral: "😌 shaant", sad: "😢 udaas", angry: "😠 gussa",
  fear: "😨 ghabrahat", disgust: "🤢 chidh", contempt: "😒 naraaz",
};
const RANGES = [7, 14, 30];
const H = 180; // plot height
const PAD = { top: 10, right: 8, bottom: 24, left: 28 };
const GAP = 2; // surface gap between stacked segments

function niceMax(v: number) {
  if (v <= 4) return 4;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= v) return m * step;
  return 10 * step;
}

function dayLabel(iso: string, last: boolean) {
  if (last) return "Aaj";
  const d = new Date(iso + "T12:00:00");
  return String(d.getDate());
}

function fullDate(iso: string) {
  return new Date(iso + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
}

// Upar ke 4px gol kone, neeche seedha (baseline par)
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

export default function MoodHistory() {
  const [days, setDays] = useState(14);
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(300);

  useEffect(() => {
    let cancelled = false;
    apiFetch(`${API}/api/mood/history?days=${days}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Error ${r.status}`))))
      .then((j: History) => {
        if (!cancelled) {
          setData(j);
          setError(null);
        }
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [days]);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = data?.days.length ?? days;
  const plotW = width - PAD.left - PAD.right;
  const slot = plotW / n;
  const barW = Math.max(4, Math.min(20, slot * 0.6));
  const max = niceMax(Math.max(1, ...(data?.days.map((d) => d.total) ?? [1])));
  const y = (v: number) => (v / max) * H;
  const labelEvery = slot < 22 ? Math.ceil(22 / slot) : 1;
  const hov = hover !== null && data ? data.days[hover] : null;

  return (
    <div className="mood-history" ref={wrapRef}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <b style={{ marginRight: "auto" }}>📈 Mood ka safar</b>
        {RANGES.map((r) => (
          <button key={r} className={`chip ${days === r ? "active" : ""}`} aria-pressed={days === r} onClick={() => setDays(r)}>
            {r} din
          </button>
        ))}
        <button className="chip" aria-pressed={table} onClick={() => setTable((t) => !t)}>
          {table ? "📈 Graph" : "🔢 Table"}
        </button>
      </div>

      {error && <p>❌ {error}</p>}
      {data && data.total === 0 && (
        <p style={{ color: "var(--text-dim)", fontSize: 14 }}>
          Abhi koi data nahi. Gaane suno ya Aura se baat karo, phir yahan dikhega ki din-ba-din mood kaisa raha.
        </p>
      )}

      {data && data.total > 0 && (
        <>
          {/* KPI row */}
          <div className="mood-kpis">
            <div>
              <span className="kpi-v">{data.active_days}</span>
              <span className="kpi-l">din Aura ke saath</span>
            </div>
            <div>
              <span className="kpi-v">{data.top_mood ? MOOD_NAME[data.top_mood] ?? data.top_mood : "-"}</span>
              <span className="kpi-l">sabse zyada</span>
            </div>
            <div>
              <span className="kpi-v">{Math.round(data.share.khush * 100)}%</span>
              <span className="kpi-l">pal khush</span>
            </div>
            <div>
              <span className="kpi-v">{data.heavy_days}</span>
              <span className="kpi-l">bhaari din</span>
            </div>
          </div>

          {/* Legend */}
          <div className="mood-legend" aria-hidden={table}>
            {SERIES.map((s) => (
              <span key={s.key}>
                <i style={{ background: s.color }} /> {s.label}
              </span>
            ))}
          </div>

          {table ? (
            <div style={{ overflowX: "auto" }}>
              <table className="mood-table">
                <thead>
                  <tr>
                    <th>Din</th>
                    {SERIES.map((s) => (
                      <th key={s.key}>{s.label}</th>
                    ))}
                    <th>Kul</th>
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.day}>
                      <td>{fullDate(d.day)}</td>
                      {SERIES.map((s) => (
                        <td key={s.key}>{d[s.key]}</td>
                      ))}
                      <td>{d.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ position: "relative" }}>
              <svg style={{ display: "block" }} width={width} height={H + PAD.top + PAD.bottom} role="img"
                aria-label={`Pichle ${n} din ka mood: khush, shaant aur bhaari pal har din`}>
                {/* grid + y ticks */}
                {[0, max / 2, max].map((v) => (
                  <g key={v}>
                    <line x1={PAD.left} x2={width - PAD.right} y1={PAD.top + H - y(v)} y2={PAD.top + H - y(v)}
                      stroke={v === 0 ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.08)"} strokeWidth={1} />
                    <text x={PAD.left - 6} y={PAD.top + H - y(v) + 4} textAnchor="end" className="mood-axis">
                      {v}
                    </text>
                  </g>
                ))}
                {data.days.map((d, i) => {
                  const cx = PAD.left + slot * i + slot / 2;
                  const x = cx - barW / 2;
                  let acc = 0;
                  const segs = SERIES.filter((s) => d[s.key] > 0);
                  return (
                    <g key={d.day} opacity={hover === null || hover === i ? 1 : 0.55}>
                      {segs.map((s, k) => {
                        const h0 = y(acc);
                        acc += d[s.key];
                        const h1 = y(acc);
                        const top = k === segs.length - 1;
                        const hgt = Math.max(1, h1 - h0 - (top ? 0 : GAP));
                        const yTop = PAD.top + H - h0 - hgt;
                        return top ? (
                          <path key={s.key} d={topRounded(x, yTop, barW, hgt, 4)} fill={s.color} />
                        ) : (
                          <rect key={s.key} x={x} y={yTop} width={barW} height={hgt} fill={s.color} />
                        );
                      })}
                      {(i % labelEvery === 0 || i === n - 1) && (
                        <text x={cx} y={PAD.top + H + 16} textAnchor="middle" className="mood-axis">
                          {dayLabel(d.day, i === n - 1)}
                        </text>
                      )}
                      {/* hit target: poora column (bar se bada) */}
                      <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={H} fill="transparent"
                        tabIndex={0} aria-label={`${fullDate(d.day)}: khush ${d.khush}, shaant ${d.shaant}, bhaari ${d.bhaari}`}
                        onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
                        onFocus={() => setHover(i)} onBlur={() => setHover(null)} style={{ outline: "none" }} />
                    </g>
                  );
                })}
              </svg>
              {hov && hover !== null && (
                <div className="mood-tip" role="status"
                  style={{
                    // bar ke bagal mein, taaki apna hi bar na dhake
                    left: hover < n / 2
                      ? Math.min(width - 140, PAD.left + slot * (hover + 1) + 4)
                      : Math.max(0, PAD.left + slot * hover - 144),
                  }}>
                  <div className="tip-day">{fullDate(hov.day)}</div>
                  {SERIES.map((s) => (
                    <div key={s.key} className="tip-row">
                      <i style={{ background: s.color }} />
                      <b>{hov[s.key]}</b>
                      <span>{s.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <p style={{ fontSize: 11.5, color: "var(--text-dim)", margin: "8px 0 0" }}>
            Ginti = us din ke gaane aur baatcheet jinka mood pata tha. Camera ki tasveerein save nahi hoti.
          </p>
        </>
      )}
    </div>
  );
}
