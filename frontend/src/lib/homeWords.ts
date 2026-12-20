// ✍️ Hawa mein ye shabd likho → Home Mode khule (Gemini jo padhe, usme se)
const HOME_WORDS = /^(home|ghar|ghr|maa|ma|mom|mummy|mumma|mama|papa|family|घर|माँ|मां|मम्मी)$/i;

export function isHomeWord(text: string | undefined): boolean {
  return !!text && HOME_WORDS.test(text.trim().replace(/[^\p{L}\p{M}]/gu, ""));
}
