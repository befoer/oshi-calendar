import { fetchAniListCharacter, searchAniListPortraits } from "./anilist";
import { type BangumiCharacter } from "./bangumi";
import type { Character } from "./domain";

export type PortraitOwner = Pick<Character, "name" | "avatarUrl"> &
  Partial<
    Pick<
      Character,
      "bangumiId" | "anilistId" | "aliases" | "works" | "birthday"
    >
  >;

// Only Bangumi records may trigger automatic lookup. Never send a local
// image, notes or an arbitrary user-supplied avatar URL to AniList.
export function portraitIdentity(c: PortraitOwner, result?: BangumiCharacter) {
  if (result?.provider === "anilist" || (!result && !c.bangumiId)) return null;
  if (
    c.avatarUrl &&
    !/^https?:\/\/(?:lain\.bgm\.tv\/(?:r\/\d+\/)?pic\/|bangumi-api\.acg-dna\.top\/v1\/image\?)/i.test(
      c.avatarUrl,
    )
  )
    return null;
  const character: BangumiCharacter = result ?? {
    id: c.bangumiId!,
    name: c.name,
    works: c.works,
    birth_mon: c.birthday?.month,
    birth_day: c.birthday?.day,
    infobox: [{ key: "别名", value: (c.aliases ?? []).map((v) => ({ v })) }],
  };
  return { character, anilistId: c.anilistId };
}

const cache = new Map<
  string,
  { until: number; task: Promise<string | null> }
>();
let next = 0;
export function fallbackPortrait(
  identity: NonNullable<ReturnType<typeof portraitIdentity>>,
) {
  const { character, anilistId } = identity;
  const key = anilistId
    ? "ani:" + anilistId
    : JSON.stringify([
        character.id,
        character.name,
        character.birth_mon,
        character.birth_day,
        character.works,
        character.infobox,
      ]);
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.task;
  // Stagger bursts when an entire search page has broken thumbnails.
  const wait = Math.max(0, next - Date.now());
  next = Date.now() + wait + 800;
  const task = (async () => {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    const hit = anilistId
      ? await fetchAniListCharacter(anilistId, true)
      : (
          await searchAniListPortraits(
            character,
            AbortSignal.timeout(12000),
            true,
          )
        )[0];
    const url = hit?.images?.medium;
    return url && /^https:\/\//i.test(url) ? url : null;
  })().catch(() => null);
  const entry = { until: Infinity, task };
  cache.set(key, entry);
  void task.then((url) => {
    entry.until = Date.now() + (url ? 1800000 : 60000);
  });
  if (cache.size > 256) cache.delete(cache.keys().next().value!);
  return task;
}
