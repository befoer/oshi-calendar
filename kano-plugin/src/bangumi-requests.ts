export type BangumiRequestKind = "search" | "detail";
export type BangumiRequestOptions = {
  signal?: AbortSignal;
  quiet?: boolean;
  gatewayFailure?: string;
  request?: <T>(kind: BangumiRequestKind, task: () => Promise<T>) => Promise<T>;
};
type OnWait = (milliseconds: number, limited: boolean) => void;

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

function wait(milliseconds: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

export function createBangumiQuota(limit: number, windowMs: number) {
  let starts: number[] = [];
  let blockedUntil = 0;
  let tail = Promise.resolve();
  return {
    cooldown(milliseconds: number) {
      blockedUntil = Math.max(blockedUntil, Date.now() + milliseconds);
    },
    acquire(signal?: AbortSignal, onWait?: OnWait) {
      const ticket = tail.then(async () => {
        while (true) {
          signal?.throwIfAborted();
          const now = Date.now();
          starts = starts.filter((start) => start > now - windowMs);
          const next = Math.max(
            blockedUntil,
            starts.length >= limit ? starts[0] + windowMs : now,
          );
          if (next <= now) {
            starts.push(now);
            return;
          }
          onWait?.(next - now, blockedUntil > now);
          await wait(next - now, signal);
        }
      });
      tail = ticket.catch(() => {});
      return abortable(ticket, signal);
    },
  };
}

// Leave headroom for manual searches and other clients sharing the gateway IP.
const quotas = {
  search: createBangumiQuota(5, 10_000),
  detail: createBangumiQuota(50, 60_000),
};

export function retryAfterMilliseconds(value: string | null, fallback: number) {
  if (!value) return fallback;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(delay) && delay > 0 ? delay : fallback;
}

export function createBangumiRequests(
  signal: AbortSignal,
  onWait?: OnWait,
  buckets = quotas,
): BangumiRequestOptions {
  return {
    signal,
    async request<T>(
      kind: BangumiRequestKind,
      task: () => Promise<T>,
    ): Promise<T> {
      for (let attempt = 0; ; attempt++) {
        await buckets[kind].acquire(signal, onWait);
        signal.throwIfAborted();
        try {
          return await task();
        } catch (error) {
          signal.throwIfAborted();
          const failure = error as {
            status?: number;
            retryAfterMs?: number;
            issue?: { status?: number; retryAfterMs?: number };
          } | null;
          if (failure?.status !== 429 && failure?.issue?.status !== 429)
            throw error;
          const delay =
            failure?.retryAfterMs ??
            failure?.issue?.retryAfterMs ??
            (kind === "search" ? 10_000 : 60_000);
          buckets[kind].cooldown(delay);
          if (attempt >= 2) throw error;
        }
      }
    },
  };
}
