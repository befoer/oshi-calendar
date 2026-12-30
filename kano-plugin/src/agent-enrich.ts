import {
  detailBangumi,
  matchCharacterCandidate,
  mergeBangumi,
  searchBangumi,
  birthdayCandidate,
  characterSourceURL,
} from "./bangumi";
import { findAniListFallback } from "./anilist";
import {
  candidateTag,
  candidateTags,
  candidateTraits,
  lookupCharacterTags,
} from "./character-tags";
import type { Character } from "./domain";
import type { Args } from "./agent-schema";

export async function enrich(current: Character, a: Args<"character_enrich">) {
  let c = structuredClone(current);
  const warnings: string[] = [],
    sources: string[] = [];
  if (a.profile !== false) {
    let hit = null;
    try {
      if (c.bangumiId) hit = await detailBangumi(c.bangumiId);
      else if (!c.anilistId) {
        const matches = await searchBangumi(c.name);
        const candidates = await Promise.all(
          matches.slice(0, 4).map((x) => detailBangumi(x.id).catch(() => null)),
        );
        hit = matchCharacterCandidate(
          c,
          candidates.filter((x) => x !== null),
        );
      }
    } catch {
      warnings.push("Bangumi 未能读取资料");
    }
    if (!hit) hit = await findAniListFallback(c).catch(() => null);
    if (!hit) warnings.push("没有唯一匹配的资料，保留原始角色信息");
    else {
      sources.push(characterSourceURL(hit));
      const b = birthdayCandidate(hit);
      const conflict =
        b.conflict ||
        !!(
          b.valid &&
          c.birthday &&
          (c.birthday.month !== b.month || c.birthday.day !== b.day)
        );
      if (conflict) warnings.push("生日来源冲突，未修改生日");
      const fill =
        !conflict && !c.birthday && b.valid && c.birthdayConfidence !== "none";
      const merged = mergeBangumi(c, hit, fill);
      c = {
        ...merged,
        avatarUrl: c.avatarUrl || merged.avatarUrl,
        birthdaySource: fill ? merged.birthdaySource : c.birthdaySource,
      };
    }
  }
  if (a.tags !== false) {
    const p = c.presets.find((x) => x.id === c.defaultPresetId)!;
    try {
      const result = await lookupCharacterTags(
        [c.name, ...c.aliases],
        undefined,
        { works: c.works, preferredTag: p.positive },
      );
      const tags = candidateTags(result.candidates);
      sources.push(result.source);
      if (tags.length) {
        c.tagOptions = Array.from(new Set([...c.tagOptions, ...tags]));
        if (!p.positive.trim()) p.positive = tags[0];
        for (const t of result.candidates) {
          const key = candidateTag(t),
            traits = candidateTraits(t);
          if (traits && !c.traitsByTag[key]) c.traitsByTag[key] = traits;
          if (p.positive === key && !c.traits) c.traits = traits;
        }
      } else warnings.push("没有匹配的 Tag");
    } catch {
      warnings.push("未能获取 Tag");
    }
  }
  return { record: c, sources, warnings };
}
