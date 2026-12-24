// 🎙️ Gemini ki 30 aawazein. top = pehle dikhti hain (backend ki list: clock.py VOICES)
export type VoiceInfo = { id: string; label: string; who: "woman" | "man"; top?: "aura" | "story" | "both" };
export const VOICES: VoiceInfo[] = [
  { id: "Sulafat", label: "Warm", who: "woman", top: "both" },
  { id: "Achernar", label: "Soft", who: "woman", top: "aura" },
  { id: "Vindemiatrix", label: "Gentle", who: "woman", top: "both" },
  { id: "Aoede", label: "Light", who: "woman", top: "aura" },
  { id: "Leda", label: "Youthful", who: "woman", top: "both" },
  { id: "Kore", label: "Firm", who: "woman", top: "aura" },
  { id: "Gacrux", label: "Mature", who: "woman", top: "story" },
  { id: "Puck", label: "Lively", who: "man", top: "aura" },
  { id: "Achird", label: "Friendly", who: "man", top: "aura" },
  { id: "Algieba", label: "Smooth", who: "man", top: "both" },
  { id: "Charon", label: "Deep", who: "man", top: "both" },
  { id: "Algenib", label: "Gravelly", who: "man", top: "story" },
  { id: "Enceladus", label: "Breathy", who: "man", top: "story" },
  { id: "Fenrir", label: "Excited", who: "man", top: "story" },
  { id: "Zephyr", label: "Bright", who: "woman" },
  { id: "Callirrhoe", label: "Easy-going", who: "woman" },
  { id: "Autonoe", label: "Sunny", who: "woman" },
  { id: "Despina", label: "Silky", who: "woman" },
  { id: "Erinome", label: "Clear", who: "woman" },
  { id: "Laomedeia", label: "Upbeat", who: "woman" },
  { id: "Pulcherrima", label: "Direct", who: "woman" },
  { id: "Orus", label: "Steady", who: "man" },
  { id: "Iapetus", label: "Crisp", who: "man" },
  { id: "Umbriel", label: "Relaxed", who: "man" },
  { id: "Rasalgethi", label: "Informative", who: "man" },
  { id: "Alnilam", label: "Strong", who: "man" },
  { id: "Schedar", label: "Even", who: "man" },
  { id: "Zubenelgenubi", label: "Casual", who: "man" },
  { id: "Sadachbia", label: "Playful", who: "man" },
  { id: "Sadaltager", label: "Wise", who: "man" },
];

/** Pehle chuni hui list; chuni aawaz us mein na ho to bhi dikhe. */
export function shown(kind: "aura" | "story", all: boolean, picked: string): VoiceInfo[] {
  return VOICES.filter((v) => all || v.top === "both" || v.top === kind || v.id === picked);
}

// 🌍 backend/lang.py LANGS. try = us bhasha mein namoona
export const LANGS: { id: string; name: string; sample: string }[] = [
  { id: "auto", name: "Same as I speak", sample: "Arre, main yahin hoon. Batao, aaj ka din kaisa tha?" },
  { id: "en", name: "English", sample: "Hey, I'm right here. Tell me, how was your day?" },
  { id: "hi", name: "हिन्दी", sample: "अरे, मैं यहीं हूँ। बताओ, आज का दिन कैसा था?" },
  { id: "hinglish", name: "Hinglish", sample: "Arre, main yahin hoon. Batao, aaj ka din kaisa tha?" },
  { id: "te", name: "తెలుగు", sample: "హే, నేను ఇక్కడే ఉన్నాను. చెప్పు, ఈ రోజు ఎలా గడిచింది?" },
  { id: "ml", name: "മലയാളം", sample: "ഹേയ്, ഞാൻ ഇവിടെത്തന്നെയുണ്ട്. പറയൂ, ഇന്നത്തെ ദിവസം എങ്ങനെയുണ്ടായിരുന്നു?" },
  { id: "ta", name: "தமிழ்", sample: "ஹேய், நான் இங்கேயே இருக்கேன். சொல்லு, இன்னைக்கு நாள் எப்படி இருந்தது?" },
  { id: "kn", name: "ಕನ್ನಡ", sample: "ಹೇ, ನಾನು ಇಲ್ಲೇ ಇದ್ದೀನಿ. ಹೇಳು, ಇವತ್ತಿನ ದಿನ ಹೇಗಿತ್ತು?" },
  { id: "bn", name: "বাংলা", sample: "আরে, আমি এখানেই আছি। বলো, আজকের দিনটা কেমন গেল?" },
  { id: "mr", name: "मराठी", sample: "अरे, मी इथेच आहे. सांग, आजचा दिवस कसा होता?" },
  { id: "gu", name: "ગુજરાતી", sample: "અરે, હું અહીં જ છું. કહે, આજનો દિવસ કેવો રહ્યો?" },
  { id: "pa", name: "ਪੰਜਾਬੀ", sample: "ਓਏ, ਮੈਂ ਇੱਥੇ ਹੀ ਹਾਂ। ਦੱਸੋ, ਅੱਜ ਦਾ ਦਿਨ ਕਿਵੇਂ ਰਿਹਾ?" },
  { id: "or", name: "ଓଡ଼ିଆ", sample: "ଆରେ, ମୁଁ ଏଠି ଅଛି। କୁହ, ଆଜି ଦିନଟା କେମିତି ଥିଲା?" },
  { id: "as", name: "অসমীয়া", sample: "হেৰা, মই ইয়াতেই আছোঁ। কোৱাচোন, আজিৰ দিনটো কেনে গ'ল?" },
  { id: "bho", name: "भोजपुरी", sample: "अरे, हम एहिजे बानी। बतावऽ, आज के दिन कइसन रहल?" },
  { id: "ur", name: "اردو", sample: "ارے، میں یہیں ہوں۔ بتاؤ، آج کا دن کیسا رہا؟" },
];

export const STORY_SAMPLE = "The last train had left. The platform was empty... except for one small light, still burning at the tea stall. \"You came back,\" the old man whispered.";

/** Phone ki bhasha (te-IN) → humari list ka code; Hindi / English ke liye kuch nahi poochhte. */
export function phoneLang(tags: readonly string[]): string | null {
  const c = (tags[0] ?? "").toLowerCase().split("-")[0];
  return c !== "en" && c !== "hi" && LANGS.some((l) => l.id === c) ? c : null;
}
