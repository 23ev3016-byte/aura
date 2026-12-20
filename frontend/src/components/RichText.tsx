import { inline, parseBlocks } from "../lib/richText";

// 💬 Chat ke jawab ka halka formatting: paragraph, "- " / "1. " list, **bold**.
// HTML kabhi nahi banate (sirf React elements) → Gemini ke text se koi script nahi chal sakti.

export default function RichText({ text }: { text: string }) {
  const blocks = parseBlocks(text);
  return (
    <>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i} style={{ margin: i ? "8px 0 0" : 0 }}>{inline(b.text)}</p>
        ) : b.kind === "ul" ? (
          <ul key={i} style={{ margin: "6px 0 0", paddingLeft: 20 }}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>
        ) : (
          <ol key={i} style={{ margin: "6px 0 0", paddingLeft: 20 }}>{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>
        ),
      )}
    </>
  );
}
