import type { Character } from "./domain";
import { avatarSources } from "./bangumi-gateway";
import { fallbackPortrait, portraitIdentity } from "./portrait-fallback";
import { patchCharacter } from "./store";

/**
 * 角色头像保存到本机：把远程图片下载、缩小后以 data URL 写进 IndexedDB，
 * 之后离线、换网络、站点下线都不影响显示，并随 JSON 备份一起导出。
 */
const MAX_WIDTH = 480;
export const isRemoteAvatar = (url: string) => /^https?:\/\//i.test(url);

export async function localizeAvatar(
  url: string,
  character?: Character,
): Promise<string> {
  const attempts = avatarSources(url);
  let failure = "图片下载失败";
  for (const source of attempts) {
    try {
      return await loadPortrait(source);
    } catch (error) {
      failure = error instanceof Error ? error.message : failure;
    }
  }
  const identity = character && portraitIdentity(character);
  if (identity) {
    const fallback = await fallbackPortrait(identity);
    if (fallback) return loadPortrait(fallback);
  }
  throw new Error(failure);
}
export type LocalizeResult = {
  saved: number;
  failed: number;
  errors: string[];
};
/** 依次把远程头像保存到本机；单张失败不影响其他，返回统计。 */
export async function localizeAvatars(
  characters: Character[],
  onProgress?: (done: number, total: number) => void,
  skip: Set<string> = new Set(),
): Promise<LocalizeResult> {
  const pending = characters.filter(
    (c) => isRemoteAvatar(c.avatarUrl) && !skip.has(c.id + c.avatarUrl),
  );
  const result: LocalizeResult = { saved: 0, failed: 0, errors: [] };
  let done = 0;
  for (const character of pending) {
    try {
      const local = await localizeAvatar(character.avatarUrl, character);
      await patchCharacter(
        character.id,
        { avatarUrl: local },
        character.avatarUrl,
      );
      result.saved++;
    } catch (error) {
      skip.add(character.id + character.avatarUrl);
      result.failed++;
      result.errors.push(
        `${character.name}：${error instanceof Error ? error.message : "失败"}`,
      );
    }
    onProgress?.(++done, pending.length);
  }
  return result;
}
// Kano HTTP responses are text. Decode CORS-enabled portraits in the renderer.
async function loadPortrait(url: string): Promise<string> {
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.crossOrigin = "anonymous";
  image.src = url;
  const timer = setTimeout(
    () => image.removeAttribute("src"),
    url.startsWith("https://lain.bgm.tv/") ? 4500 : 15000,
  );
  try {
    await image.decode();
    const canvas = document.createElement("canvas");
    const ratio = Math.min(
      1,
      MAX_WIDTH / image.naturalWidth,
      2048 / image.naturalHeight,
    );
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    canvas
      .getContext("2d")!
      .drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/webp", 0.9);
    if (!result.startsWith("data:image/")) throw new Error("无法保存头像");
    return result;
  } finally {
    clearTimeout(timer);
  }
}
