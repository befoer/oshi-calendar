export const BANGUMI_GATEWAY_URL = (
  "https://bangumi-api.acg-dna.top"
).replace(/\/$/, "");

// 推日桌面客户端在私有 Worker 登记的固定应用来源。仅用在本网关的
// 原生 HTTP 请求中，不能给所有使用 file:// 的应用开放来源权限。
export const DESKTOP_CALENDAR_ORIGIN = "http://127.0.0.1:36524";

// Kano 的 HTTP 接口只返回文本。图片由渲染器使用客户端代理加载，
// 不能像资料请求那样给 <img> 指定网关所需的 Origin。
export function avatarSources(source: string): string[] {
  if (!/^https?:\/\//i.test(source)) return [source];
  try {
    let image = new URL(source);
    const wrapped = image.origin === BANGUMI_GATEWAY_URL && image.pathname === "/v1/image";
    if (wrapped) image = new URL(image.searchParams.get("url") || "");
    if (
      !["http:", "https:"].includes(image.protocol) ||
      image.hostname !== "lain.bgm.tv" ||
      image.port || image.username || image.password ||
      !/^\/(?:r\/[1-9]\d{0,3}\/)?pic\//.test(image.pathname)
    ) return wrapped ? [] : [source];
    image.protocol = "https:";
    const original = image.href;
    const path = image.pathname.replace(/^\/r\/\d+\//, "/");
    image.pathname = "/r/400" + path;
    const medium = image.href;
    image.pathname = "/r/100" + path;
    return [...new Set([original, medium, image.href])];
  } catch {
    return [];
  }
}
