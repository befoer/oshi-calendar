import { z } from "zod";
const networkSchema = z
  .object({
    mode: z.enum(["environment", "system", "local", "direct"]),
    label: z.string(),
  })
  .optional();

export const webPageSchema = z.object({
  success: z.literal(true),
  url: z.string().url(),
  title: z.string(),
  text: z.string().min(1).max(30000),
  truncated: z.boolean(),
  network: networkSchema,
});
const searchSchema = z.object({
  success: z.literal(true),
  provider: z.string(),
  query: z.string(),
  network: networkSchema,
  results: z
    .array(
      z.object({
        title: z.string(),
        url: z.string().url(),
        snippet: z.string(),
      }),
    )
    .max(8),
});
export type WebPage = z.infer<typeof webPageSchema>;
import { kanoFetch } from "./network";

// Unlike the desktop relay the SDK has no DNS inspection. Limit AI-directed
// page reads to HTTPS reference sites, with redirects disabled at the host.
const sources = [
  "wikipedia.org",
  "moegirl.org.cn",
  "moegirl.tw",
  "bangumi.tv",
  "bgm.tv",
  "anilist.co",
  "fandom.com",
  "dic.pixiv.net",
  "baike.baidu.com",
  "myanimelist.net",
  "animecharactersdatabase.com",
  "wikia.com",
  "zh.moegirl.org.cn",
];
function reference(input: string) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !sources.some(
      (domain) =>
        url.hostname === domain || url.hostname.endsWith("." + domain),
    )
  )
    throw new Error(
      "Kano 版仅读取公开角色资料站，请搜索维基百科、萌娘百科、Bangumi 或 Fandom",
    );
  url.hash = "";
  return url.href;
}
async function getHTML(url: string, signal: AbortSignal) {
  const res = await kanoFetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  if (!res.ok) throw new Error("网页请求失败 HTTP " + res.status);
  const html = await res.text();
  if (html.length > 2000000) throw new Error("资料页面过大");
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}
export async function webRequest(
  kind: "read" | "search",
  input: unknown,
  signal: AbortSignal,
) {
  if (kind === "read") {
    const url = reference(z.object({ url: z.string() }).parse(input).url);
    const doc = await getHTML(url, signal);
    const title = doc.querySelector("title")?.textContent?.trim() || url;
    doc
      .querySelectorAll(
        "script,style,noscript,svg,iframe,form,nav,footer,header",
      )
      .forEach((el) => el.remove());
    doc
      .querySelectorAll("br,p,div,li,tr,h1,h2,h3,section,article")
      .forEach((el) => el.append("\n"));
    const text =
      (doc.querySelector("#mw-content-text,main,article") || doc).textContent
        ?.replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n/g, "\n")
        .trim() ?? "";
    if (
      text.length < 30 ||
      /checking your browser|captcha|just a moment/i.test(title)
    )
      throw new Error("该网页未提供可读取正文");
    const details =
      text
        .match(/.{0,260}(?:birthday|birth date|生日|誕生日|出生日期).{0,460}/gi)
        ?.slice(0, 12) ?? [];
    return webPageSchema.parse({
      success: true,
      url,
      title,
      truncated: text.length > 18000,
      text:
        text.length > 18000
          ? [text.slice(0, 9000), ...details].join("\n")
          : text,
    });
  }
  const { query } = z
    .object({ query: z.string().trim().min(1).max(300) })
    .parse(input);
  for (const [provider, address, selector] of [
    ["Bing", "https://www.bing.com/search?q=", ".b_algo"],
    ["DuckDuckGo", "https://html.duckduckgo.com/html/?q=", ".result"],
  ]) {
    try {
      const doc = await getHTML(address + encodeURIComponent(query), signal);
      const results = [];
      for (const row of doc.querySelectorAll(selector)) {
        const anchor = row.querySelector("h2 a,.result__a");
        const title = anchor?.textContent?.trim().slice(0, 300);
        const href = anchor?.getAttribute("href");
        if (!href || !title) continue;
        try {
          const link = new URL(href, address);
          const encoded = link.searchParams.get("u");
          const raw =
            encoded?.startsWith("a1") && link.hostname.endsWith(".bing.com")
              ? new TextDecoder().decode(
                  Uint8Array.from(
                    atob(
                      encoded
                        .slice(2)
                        .replaceAll("-", "+")
                        .replaceAll("_", "/"),
                    ),
                    (c) => c.charCodeAt(0),
                  ),
                )
              : link.searchParams.get("uddg") || link.href;
          const url = reference(raw);
          const snippet =
            row
              .querySelector(".b_caption p,.result__snippet")
              ?.textContent?.trim()
              .slice(0, 1200) || "";
          results.push({ title, url, snippet });
          if (results.length === 8) break;
        } catch {
          /* Ignore untrusted or malformed links. */
        }
      }
      if (results.length)
        return searchSchema.parse({ success: true, provider, query, results });
    } catch {
      signal.throwIfAborted();
    }
  }
  throw new Error("未搜到可读取的公开资料，请改用 Bangumi 或 AniList");
}
