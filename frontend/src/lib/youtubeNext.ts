// ▶ Agla gaana YouTube khud chune: har gaane ka "YouTube Mix" (list=RD<id>) wahi order hai jo YouTube uske baad bajata hai.
// (API ka "related videos" 2023 mein band ho gaya.) Player usi list ko cue karta hai, hum uske ids padh lete hain: search quota nahi lagta.
import type { Song } from "../components/MusicPlayer";
import { API, apiFetch } from "./api";
import { restAfter } from "./queue";

type Player = {
  cuePlaylist(o: { list: string; listType: string }): void;
  getPlaylist(): string[] | null | undefined;
  getVideoData(): { list?: string } | undefined;
};

/** still() = false → user ne beech mein kuch aur chuna. Khaali list = YouTube ne mix nahi diya. */
export async function mixIds(p: Player, videoId: string, still: () => boolean, waitMs = 5000): Promise<string[]> {
  const list = `RD${videoId}`;
  p.cuePlaylist({ list, listType: "playlist" });
  for (let t = 0; t < waitMs && still(); t += 100) {
    await new Promise((r) => setTimeout(r, 100));
    const ids = p.getPlaylist();
    // Mix ka pehla gaana wahi hai jo abhi baja (kabhi uska doosra upload), isliye use chhodo
    if (ids?.length && p.getVideoData()?.list === list) return ids.slice(1).filter((x) => x !== videoId);
  }
  return [];
}

/** YouTube ke order mein, usi gaane ke doosre version aur aaj baj chuke gaane hata ke. */
export async function youtubeNext(p: Player, last: Song, played: Set<string>, still: () => boolean): Promise<Song[]> {
  const ids = (await mixIds(p, last.videoId, still)).filter((x) => !played.has(x));
  if (!ids.length || !still()) return [];
  const r = await apiFetch(`${API}/api/songs/info?ids=${ids.join(",")}`);
  return r.ok ? restAfter((await r.json()).songs, last) : [];
}
