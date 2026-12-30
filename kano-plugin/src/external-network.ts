import { retryAfterMilliseconds } from "./bangumi-requests";

export type NetworkIssue = {
  source: "Bangumi" | "AniList";
  kind: "timeout" | "unreachable" | "http";
  message: string;
  status?: number;
  retryAfterMs?: number;
};
export class ExternalRequestError extends Error {
  constructor(public issue: NetworkIssue) {
    super(issue.message);
  }
}
import { kanoFetch } from "./network";
/**
 * 后台自动补资料（启动、恢复联网、保存后）时网络出问题不弹窗打扰；
 * 只有用户主动搜索、点重试时才提示。
 */
let quietDepth = 0;
export async function quietNetwork<T>(task: () => Promise<T>): Promise<T> {
  quietDepth++;
  try {
    return await task();
  } finally {
    quietDepth--;
  }
}
export async function externalJSON(
  source: NetworkIssue["source"],
  url: string,
  init: RequestInit = {},
  /** quiet：补充性的查询，失败时不弹出网络问题提示 */
  options: { quiet?: boolean; gatewayFailure?: string } = {},
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  let issue: NetworkIssue | null = null;
  const explain = (message: string) => options.gatewayFailure
    ? options.gatewayFailure + "，回退到官方接口后" + message
    : message;
  try {
    const response = await kanoFetch(url, {
      ...init,
      signal: init.signal
        ? AbortSignal.any([init.signal, controller.signal])
        : controller.signal,
    });
    if (!response.ok) {
      issue = {
        source,
        kind: "http",
        message: explain(`${source} 请求失败 (${response.status})${response.status === 429 ? "，请稍后重试" : ""}`),
        ...(response.status === 429
          ? {
              status: 429,
              retryAfterMs: retryAfterMilliseconds(
                response.headers.get("Retry-After"),
                10_000,
              ),
            }
          : {}),
      };
      throw new ExternalRequestError(issue);
    }
    return await response.json();
  } catch (error) {
    if (init.signal?.aborted) throw error;
    if (error instanceof ExternalRequestError) throw error;
    if (
      controller.signal.aborted ||
      (error instanceof Error &&
        ["TimeoutError", "AbortError"].includes(error.name))
    )
      issue = { source, kind: "timeout", message: explain(`${source} 请求超时`) };
    else if (error instanceof TypeError)
      issue = {
        source,
        kind: "unreachable",
        message: explain(`Kano 无法连接 ${source}，可能是网络或代理问题`),
      };
    if (issue) throw new ExternalRequestError(issue);
    throw error;
  } finally {
    clearTimeout(timer);
    if (
      issue &&
      !options.quiet &&
      quietDepth === 0 &&
      typeof window !== "undefined"
    )
      window.dispatchEvent(
        new CustomEvent<NetworkIssue>("character-network-issue", {
          detail: issue,
        }),
      );
  }
}
