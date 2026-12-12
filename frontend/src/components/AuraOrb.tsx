// 🔮 Aura ka orb: band = dhundhla · so rahi = dheemi saans · sun rahi = lehrein · bol rahi = thirakta
export type OrbState = "off" | "sleeping" | "idle" | "listening" | "speaking";

const LABEL: Record<OrbState, string> = {
  off: "Aura band hai",
  sleeping: "😴 So rahi hoon — \"Hey Aura\" bolo",
  idle: "🎧 Sun rahi hoon...",
  listening: "🗣️ Tum bol rahe ho...",
  speaking: "💬 Bol rahi hoon...",
};

type Props = { state: OrbState; size?: number; onClick?: () => void; showLabel?: boolean };

export default function AuraOrb({ state, size, onClick, showLabel }: Props) {
  return (
    <>
      <div
        className={`orb ${state}`}
        style={size ? ({ "--s": `${size}px` } as React.CSSProperties) : undefined}
        onClick={onClick}
        title={LABEL[state]}
        role={onClick ? "button" : undefined}
        aria-label={LABEL[state]}
      />
      {showLabel && <span className="live-hero-label">{LABEL[state]}</span>}
    </>
  );
}
