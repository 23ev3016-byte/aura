import { useEffect, useMemo, useState } from "react";

// 🌌 Zinda background: tairte aurora ke gole (rang theme + mood se) + raat mein timtimate taare
function isNight() {
  const h = new Date().getHours();
  return h >= 19 || h < 6;
}

export default function AuroraBg() {
  const [night, setNight] = useState(isNight);

  useEffect(() => {
    const t = window.setInterval(() => setNight(isNight()), 5 * 60000);
    return () => window.clearInterval(t);
  }, []);

  // Taare ek hi baar random jagah (har render par na hilein)
  const stars = useMemo(
    () =>
      Array.from({ length: 70 }, () => ({
        left: Math.random() * 100,
        top: Math.random() * 70,
        size: 1 + Math.random() * 2.2,
        delay: Math.random() * 4,
        dur: 2.5 + Math.random() * 3,
      })),
    [],
  );

  return (
    <div className="aurora" aria-hidden>
      <span className="blob b1" />
      <span className="blob b2" />
      <span className="blob b3" />
      <span className="blob b4" />
      {night && (
        <div className="stars">
          {stars.map((s, i) => (
            <i
              key={i}
              style={{
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: s.size,
                height: s.size,
                animationDelay: `${s.delay}s`,
                animationDuration: `${s.dur}s`,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
