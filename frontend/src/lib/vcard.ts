// 📇 Phone ki contacts file (.vcf) padhna — sab kuch browser mein hi hota hai, kahin bheja nahi jaata
export type VCardContact = { name: string; phones: string[] };

// Android export mein naam aksar "=E0=A4=AE..." (Quoted-Printable) mein hota hai → UTF-8 text
function decodeQP(s: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "=" && /^[0-9A-F]{2}$/i.test(s.slice(i + 1, i + 3))) {
      bytes.push(parseInt(s.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(s.charCodeAt(i));
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

function unescape(v: string) {
  return v.replace(/\\,/g, ",").replace(/\;/g, ";").replace(/\\n/gi, " ").replace(/\\\\/g, "\\").trim();
}

export function parseVcf(text: string): VCardContact[] {
  // Lambi lines agli line mein "fold" hoti hain → wapas jodo
  const unfolded = text
    .replace(/\r\n/g, "\n")
    .replace(/=\n/g, "") // Quoted-Printable soft line break
    .replace(/\n[ \t]/g, "");
  const out: VCardContact[] = [];
  let cur: { fn?: string; n?: string; phones: string[] } | null = null;

  for (const line of unfolded.split("\n")) {
    const upper = line.toUpperCase();
    if (upper.startsWith("BEGIN:VCARD")) {
      cur = { phones: [] };
      continue;
    }
    if (upper.startsWith("END:VCARD")) {
      if (cur) {
        const name = (cur.fn || cur.n || "").trim();
        const phones = [...new Set(cur.phones)].filter((p) => p.replace(/\D/g, "").length >= 10);
        if (name && phones.length) out.push({ name, phones });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const head = line.slice(0, idx).toUpperCase();
    let value = line.slice(idx + 1);
    if (head.includes("QUOTED-PRINTABLE")) value = decodeQP(value);
    const key = head.split(";")[0].split(".").pop(); // "item1.TEL" → "TEL"
    if (key === "FN") cur.fn = unescape(value);
    else if (key === "N" && !cur.fn) {
      // N:Surname;Given;... → "Given Surname"
      const [last, first] = value.split(";");
      cur.n = unescape([first, last].filter(Boolean).join(" "));
    } else if (key === "TEL") cur.phones.push(value.replace(/[^\d+]/g, ""));
  }
  // Same naam do baar ho toh ek hi rakho
  const seen = new Set<string>();
  return out
    .filter((c) => {
      const k = c.name.toLowerCase() + c.phones[0].slice(-10);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
