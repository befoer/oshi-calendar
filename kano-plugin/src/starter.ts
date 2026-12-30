import { characterSchema, newCharacter } from "./domain";
import miku from "./starter/10452.jpg";
import paimon from "./starter/86066.jpg";
import march from "./starter/109857.webp";
import mika from "./starter/114601.jpg";
import reimu from "./starter/485.webp";
import amiya from "./starter/65905.jpg";
import misaka from "./starter/3575.jpg";
import madoka from "./starter/10439.webp";

export function starterCharacters() {
  function make(
    name: string, work: string, aliases: string[], bangumiId: number, anilistId: number,
    date: [number, number] | null, tag: string, avatarUrl: string,
    avatarX: number, avatarY: number, avatarZoom: number,
  ) {
    const c = newCharacter(name, tag);
    return characterSchema.parse({
      ...c, id: "starter-bgm-" + bangumiId, works: [work], aliases, bangumiId, anilistId,
      birthday: date && {month: date[0], day: date[1]},
      birthdayConfidence: date ? "confirmed" : "unknown",
      birthdaySource: date ? "https://bgm.tv/character/" + bangumiId : "",
      birthdayFetchedAt: c.createdAt, avatarUrl, avatarX, avatarY, avatarZoom,
    });
  }
  return [
    make("初音未来", "VOCALOID", ["初音ミク", "Hatsune Miku", "Miku Hatsune"], 10452, 7156,
      [8, 31], "hatsune miku, aqua hair, twintails, aqua eyes, headset, necktie", miku, 50, 1, 2.6),
    make("派蒙", "原神", ["パイモン", "Paimon"], 86066, 203317,
      [6, 1], "paimon (genshin impact), white hair, short hair, blue eyes, halo, cape", paimon, 47, 13, 1.45),
    make("三月七", "崩坏：星穹铁道", ["三月なのか", "March 7th", "Sanyueqi"], 109857, 315251,
      [3, 7], "march 7th (honkai: star rail), pink hair, blue eyes, camera", march, 47, 34, 1.6),
    make("圣园未花", "蔚蓝档案", ["聖園ミカ", "Mika Misono", "Misono Mika"], 114601, 293142,
      [5, 8], "mika (blue archive), pink hair, long hair, yellow eyes, halo, white wings", mika, 61, 17, 2.6),
    make("博丽灵梦", "东方Project", ["博麗霊夢", "博麗靈夢", "Reimu Hakurei", "Hakurei Reimu"], 485, 5443,
      null, "hakurei reimu, black hair, red bow, detached sleeves, miko", reimu, 48, 22, 1.82),
    make("阿米娅", "明日方舟", ["アーミヤ", "Amiya"], 65905, 174801,
      [12, 23], "amiya (arknights), brown hair, blue eyes, rabbit ears, black jacket", amiya, 45, 21, 2.2),
    make("御坂美琴", "某科学的超电磁炮", ["御坂 美琴", "みさか みこと", "Misaka Mikoto", "Mikoto Misaka"], 3575, 13701,
      [5, 2], "misaka mikoto, brown hair, brown eyes, hairclip, sweater vest, school uniform", misaka, 37, 4, 1.55),
    make("鹿目圆", "魔法少女小圆", ["鹿目圆香", "鹿目まどか", "Madoka Kaname"], 10439, 37832,
      [10, 3], "kaname madoka, pink hair, pink eyes, twintails, red ribbon, school uniform", madoka, 50, 18, 1),
  ];
}
