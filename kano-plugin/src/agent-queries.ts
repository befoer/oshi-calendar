import { addDays, startOfWeek } from "date-fns";
import {
  dateKey,
  daysUntil,
  localDate,
  occurrences,
  themes,
  today,
} from "./calendar";
import { compose, type Character, type Data, type Task } from "./domain";
import type { Args } from "./agent-schema";

type Range = { start?: string; end?: string };
export function page<T>(items: T[], a: { offset?: number; limit?: number }) {
  const offset = a.offset ?? 0;
  return {
    total: items.length,
    offset,
    items: items.slice(offset, offset + (a.limit ?? 30)),
  };
}
export function getById<T extends { id: string }>(records: T[], id: string): T {
  const item = records.find((c) => c.id === id);
  if (!item) throw Error("记录不存在，请查询最新 ID");
  return item;
}
export const shift = (d: string, n: number) =>
  dateKey(addDays(localDate(d), n));
const week = (d: string) =>
  dateKey(startOfWeek(localDate(d), { weekStartsOn: 1 }));
export function inRange(d: string, r: Range) {
  return (!r.start || d >= r.start) && (!r.end || d <= r.end);
}
export function bounds(a: Range) {
  const start = a.start ?? today(),
    end = a.end ?? shift(start, 29);
  if (
    start > end ||
    daysUntil(end, start) > 365 ||
    start < "1901-01-01" ||
    end > "2099-12-31"
  )
    throw Error("请选择 1901–2099 年间连续 1 至 366 天");
  return { start, end };
}
export function query(data: Data, a: Args<"query">) {
  const { start, end } = bounds(a);
  return occurrences(data, start, end)
    .filter(
      (e) =>
        (!a.type || e.type === a.type) &&
        (!a.characterId || e.characterIds.includes(a.characterId)),
    )
    .map(({ note: _note, tags: _tags, ...e }) => ({
      ...e,
      recordId:
        e.type === "task"
          ? e.id.slice(5)
          : e.type === "custom"
            ? e.id.slice(7, -5)
            : e.characterIds[0],
      recurrence:
        e.type === "custom"
          ? data.events.find((c) => c.id === e.id.slice(7, -5))?.recurrence
          : undefined,
    }));
}
export function brief(t: Task) {
  return {
    id: t.id,
    title: t.title,
    date: t.date,
    status: t.status,
    characterIds: t.characterIds,
    outputs: t.outputs?.length ?? 0,
  };
}
export function overview(data: Data, days = 14) {
  const now = today(),
    pending = data.tasks
      .filter((t) => t.status === "todo" || t.status === "doing")
      .sort((a, b) => a.date.localeCompare(b.date));
  const items = query(data, { start: now, end: shift(now, days - 1) });
  return {
    today: now,
    timezone: "Asia/Shanghai",
    characters: data.characters.length,
    tasks: data.tasks.length,
    overdue: pending.filter((t) => t.date < now).length,
    pending: page(pending.map(brief), { limit: 20 }),
    todayItems: items.filter((e) => e.date === now),
    upcoming: page(
      items.filter((e) => e.date > now),
      { limit: 40 },
    ),
  };
}
export const summary = (c: Character) => ({
  id: c.id,
  name: c.name,
  works: c.works,
  starred: c.starred,
  birthday: c.birthday,
  confidence: c.birthdayConfidence,
  hasAvatar: !!c.avatarUrl,
});
const norm = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_\s]+/g, " ")
    .trim();
export function history(d: Data, a: Args<"history">) {
  const items = [];
  for (const t of d.tasks) {
    if (a.taskId && t.id !== a.taskId) continue;
    const entries = t.outputs?.length
      ? t.outputs
      : t.status === "done"
        ? [
            {
              id: null,
              ref: null,
              date: t.date,
              positive: t.positive,
              negative: t.negative,
              characterIds: t.characterIds,
            },
          ]
        : [];
    for (const { id, ref, date, positive, negative, characterIds } of entries) {
      if (
        inRange(date, a) &&
        (!a.characterId || characterIds.includes(a.characterId))
      )
        items.push({
          taskId: t.id,
          title: t.title,
          status: t.status,
          outputId: id,
          ref,
          date,
          positive,
          negative,
          characterIds,
        });
    }
  }
  return items.sort((a, b) => b.date.localeCompare(a.date));
}
export function statistics(d: Data, r: Range) {
  const tasks = d.tasks.filter((t) => inRange(t.date, r)),
    done = tasks.filter((t) => t.status === "done").length;
  const entries = history(d, r);
  const characters = d.characters
    .map((c) => {
      const records = entries.filter((e) => e.characterIds.includes(c.id));
      return {
        id: c.id,
        name: c.name,
        last: records[0]?.date ?? null,
        creations: new Set(records.map((e) => e.taskId)).size,
        outputs: records.filter((e) => e.outputId).length,
      };
    })
    .sort((a, b) => (a.last ?? "").localeCompare(b.last ?? ""));
  return {
    tasks: tasks.length,
    done,
    completionRate: tasks.length ? done / tasks.length : 0,
    outputs: entries.filter((e) => e.outputId).length,
    characters,
  };
}
export function search(d: Data, a: Args<"character_search">) {
  const last = new Map(
    a.inactiveDays
      ? statistics(d, {}).characters.map((c) => [c.id, c.last])
      : [],
  );
  const now = today();
  return d.characters
    .filter((c) => {
      const when = last.get(c.id);
      return (
        (a.starred === undefined || c.starred === a.starred) &&
        (!a.inactiveDays || !when || daysUntil(now, when) >= a.inactiveDays) &&
        (!a.work || c.works.some((w) => norm(w).includes(norm(a.work!)))) &&
        (!a.query ||
          [
            c.name,
            ...c.aliases,
            ...c.works,
            ...c.tagOptions,
            ...c.presets.flatMap((p) => [p.name, p.positive, p.negative]),
          ].some((s) => norm(s).includes(norm(a.query!))))
      );
    })
    .map(summary);
}
export function prompt(d: Data, a: Args<"prompt">) {
  const c = getById(d.characters, a.characterId),
    p = getById(c.presets, a.presetId ?? c.defaultPresetId);
  if (a.tag && !c.tagOptions.includes(a.tag))
    throw Error("请选择角色已有的单个服装 Tag");
  const traits = a.tag ? c.traitsByTag?.[a.tag] : c.traits;
  return {
    characterId: c.id,
    presetId: p.id,
    model: p.model,
    positive: compose(
      a.tag ?? p.positive,
      a.includeTraits ? (traits ?? "") : "",
    ),
    negative: p.negative,
  };
}
export function ideas(d: Data, a: Args<"recommend">) {
  const { start, end } = bounds(a);
  const pool = d.characters.filter(
    (c) =>
      (!a.starredOnly || c.starred) &&
      (!a.characterId || a.characterId === c.id),
  );
  if (a.characterId) getById(d.characters, a.characterId);
  const sources = a.sources ?? ["birthday", "holiday", "custom", "season"];
  const items: {
    title: string;
    date: string;
    source: string;
    characterIds: string[];
  }[] = [];
  for (const e of occurrences(d, start, end)) {
    if (e.type === "task" || !sources.includes(e.type)) continue;
    if (e.type === "birthday" && !pool.some((c) => c.id === e.characterIds[0]))
      continue;
    if (!pool.length && (a.starredOnly || a.characterId)) continue;
    items.push({
      title: e.title,
      date: e.date,
      source: e.type,
      characterIds: e.characterIds.length
        ? e.characterIds
        : a.characterId
          ? [a.characterId]
          : a.starredOnly
            ? [pool[items.length % pool.length].id]
            : [],
    });
  }
  if (sources.includes("season") && (!a.starredOnly || pool.length)) {
    for (let date = start; date <= end; ) {
      const month = localDate(date).getMonth();
      items.push({
        title: themes[month],
        date,
        source: "season",
        characterIds: pool.length ? [pool[month % pool.length].id] : [],
      });
      const next = localDate(date);
      next.setMonth(month + 1, 1);
      date = dateKey(next);
    }
  }
  return items.sort((a, b) => a.date.localeCompare(b.date));
}
export function plan(d: Data, a: Args<"plan">) {
  const cap = a.weeklyLimit ?? 4,
    used = new Map<string, number>(),
    occupied = new Set<string>();
  const start = bounds(a).start;
  const existing = d.tasks.filter((t) => t.status !== "skipped");
  function occupy(date: string) {
    const w = week(date);
    used.set(w, (used.get(w) ?? 0) + 1);
    occupied.add(date);
  }
  existing.forEach((t) => occupy(t.date));
  const tasks = [],
    skipped = [];
  const candidates = ideas(d, a);
  const seen = new Set<string>();
  for (const item of candidates) {
    const date = shift(item.date, -(a.leadDays ?? 0)),
      key = date + "|" + norm(item.title) + "|" + item.characterIds.join();
    const reason =
      seen.has(key) ||
      existing.some(
        (t) =>
          norm(t.title) === norm(item.title) &&
          t.date === date &&
          item.characterIds.every((id) => t.characterIds.includes(id)),
      )
        ? "重复"
        : occupied.has(date)
          ? "同日已有任务"
          : (used.get(week(date)) ?? 0) >= cap
            ? "周额度已满"
            : null;
    if (reason) {
      skipped.push({ title: item.title, date, reason });
      continue;
    }
    seen.add(key);
    occupy(date);
    const parts = item.characterIds.map((characterId) =>
      prompt(d, { characterId }),
    );
    tasks.push({
      date,
      title: item.title,
      characterIds: item.characterIds,
      positive: compose(...parts.map((p) => p.positive)),
      negative: compose(...parts.map((p) => p.negative)),
    });
  }
  const batch = tasks.slice(0, a.limit ?? 50);
  return {
    tasks: batch,
    remaining: tasks.length - batch.length,
    beforeStart: batch.filter((t) => t.date < start).length,
    skipped,
  };
}
export function conflicts(d: Data, a: Args<"conflicts">) {
  const { start, end } = bounds(a),
    cap = a.weeklyLimit ?? 4;
  const all = d.tasks.filter((t) => t.status !== "skipped");
  const tasks = all.filter((t) => inRange(t.date, { start, end }));
  function groups(items: Task[], key: (t: Task) => string, limit = 1) {
    const map = new Map<string, string[]>();
    for (const t of items) {
      const k = key(t);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t.id);
    }
    return Array.from(map, ([key, taskIds]) => ({ key, taskIds })).filter(
      (v) => v.taskIds.length > limit,
    );
  }
  return {
    sameDate: groups(tasks, (t) => t.date),
    duplicates: groups(tasks, (t) => norm(t.title)),
    overloaded: groups(
      all.filter(
        (t) => week(t.date) >= week(start) && week(t.date) <= week(end),
      ),
      (t) => week(t.date),
      cap,
    ),
  };
}
export function audit(d: Data) {
  const issues = [];
  for (const c of d.characters) {
    const missing = [];
    if (!c.birthday && c.birthdayConfidence !== "none") missing.push("生日");
    if (c.birthday && c.birthdayConfidence !== "confirmed")
      missing.push("生日待确认");
    if (!c.avatarUrl) missing.push("头像");
    if (!c.presets.find((p) => p.id === c.defaultPresetId)?.positive.trim())
      missing.push("Tag");
    const names = new Set([c.name, ...c.aliases].map(norm).filter(Boolean));
    const possibleDuplicates = d.characters
      .filter(
        (x) =>
          x.id !== c.id &&
          ((x.bangumiId && x.bangumiId === c.bangumiId) ||
            (x.anilistId && x.anilistId === c.anilistId) ||
            [x.name, ...x.aliases].some((n) => names.has(norm(n)))),
      )
      .map((x) => x.id);
    if (missing.length || possibleDuplicates.length)
      issues.push({ id: c.id, name: c.name, missing, possibleDuplicates });
  }
  for (const t of d.tasks)
    if (t.characterIds.some((id) => !d.characters.some((c) => c.id === id)))
      issues.push({ taskId: t.id, missing: ["关联角色"] });
  return issues;
}
