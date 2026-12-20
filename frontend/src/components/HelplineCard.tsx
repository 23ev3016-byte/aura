// ❤️ Mushkil waqt ka card — Live, chat aur fun inputs sab yahi dikhate hain (asli numbers, ek tap mein call)
const link: React.CSSProperties = {
  padding: "8px 14px", borderRadius: 999, fontWeight: 800, textDecoration: "none", color: "#111",
};

export default function HelplineCard({ onClose }: { onClose?: () => void }) {
  return (
    <div
      role="alert"
      style={{
        maxWidth: 760, margin: "12px auto", background: "#3b1d2e", border: "1px solid var(--accent-2)",
        borderRadius: 14, padding: 14, textAlign: "left", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap",
      }}
    >
      <span style={{ flex: "1 1 260px" }}>
        ❤️ <b>Tum akele nahi ho.</b> Abhi kisi apne se baat karo, ya in numbers par call karo:
      </span>
      <a href="tel:14416" style={{ ...link, background: "#22c55e" }}>📞 Tele-MANAS 14416 (free, 24x7)</a>
      <a href="tel:112" style={{ ...link, background: "#f87171" }}>🚨 Emergency 112</a>
      {onClose && (
        <button
          onClick={onClose}
          aria-label="Band karo"
          style={{ border: "none", background: "var(--chip)", color: "var(--text)", borderRadius: 999, padding: "8px 12px", cursor: "pointer" }}
        >
          ✕
        </button>
      )}
    </div>
  );
}
