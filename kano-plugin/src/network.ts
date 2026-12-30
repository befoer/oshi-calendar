// Convert Kano's text response back into a Response inside the calendar's realm.
// Drop late responses on cancellation, including when switching search providers.
export async function kanoFetch(input: string | URL, init: RequestInit = {}) {
  const url = new URL(input);
  const signal = init.signal;
  signal?.throwIfAborted();
  const headers = Object.fromEntries(new Headers(init.headers));
  if (url.origin === "https://api.bgm.tv" || url.origin === "https://bangumi-api.acg-dna.top")
    headers["user-agent"] =
      "befoer/oshi-calendar/1.1.17 (Kano; https://github.com/befoer/oshi-calendar)";
  const method = init.method ?? "GET";
  const body = typeof init.body === "string" ? init.body : undefined;
  let onAbort: (() => void) | undefined;
  try {
    const request = window.oshiHost.request(url.href, method, headers, body);
    const result = signal
      ? await Promise.race([
          request,
          new Promise<never>((_, reject) => {
            onAbort = () => reject(signal.reason);
            signal.addEventListener("abort", onAbort, { once: true });
          }),
        ])
      : await request;
    const status = result.status_code;
    if (!status) throw new TypeError("Kano 网络请求失败");
    return new Response([204, 205, 304].includes(status) ? null : result.body, {
      status,
      headers: result.headers,
    });
  } catch (e) {
    signal?.throwIfAborted();
    throw new TypeError(e instanceof Error ? e.message : String(e));
  } finally {
    if (onAbort) signal?.removeEventListener("abort", onAbort);
  }
}
