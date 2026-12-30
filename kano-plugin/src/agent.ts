import { agentTools, type Args, type ToolName } from "./agent-schema";
import { access, requireAccess } from "./agent-access";
import {
  audit,
  bounds,
  brief,
  conflicts,
  getById,
  history,
  ideas,
  inRange,
  overview,
  page,
  plan,
  prompt,
  query,
  search,
  statistics,
  summary,
} from "./agent-queries";
import { enrich } from "./agent-enrich";
import { prepareChanges } from "./ai";
import { today } from "./calendar";
import {
  compose,
  newPreset,
  taskSchema,
  type Character,
  type Data,
  type Operation,
  type Task,
} from "./domain";
import {
  generateImage,
  imageConfigured,
  loadImageConfig,
  withAffixes,
} from "./image-gen";
import { loadProfiles } from "./profiles";
import { db, repository } from "./store";

const prefix = "Agent Bridge · ";
const operationId = () => "agent-" + crypto.randomUUID();
type EditCollection = "tasks" | "events" | "characters";
function details(c: Character) {
  return {
    ...summary(c),
    aliases: c.aliases,
    bangumiId: c.bangumiId,
    anilistId: c.anilistId,
    reminderDays: c.reminderDays,
    defaultPresetId: c.defaultPresetId,
    tagOptions: c.tagOptions,
    traits: c.traits,
    traitsByTag: c.traitsByTag,
    presets: c.presets.map(({ id, name, model, positive, negative }) => ({
      id,
      name,
      model,
      positive,
      negative,
    })),
  };
}
function saveRecord(
  d: Data,
  collection: EditCollection,
  record: Task | Character,
  label: string,
  apply?: boolean,
) {
  return commit(d, [{ action: "put", collection, record }], label, apply);
}
async function commit(
  d: Data,
  ops: Operation[],
  label: string,
  apply?: boolean,
) {
  const seen = new Set<string>(),
    expected = [],
    changes = [],
    confirmations = [];
  for (const op of ops) {
    const collection = op.collection as EditCollection;
    const id = op.id ?? op.record!.id;
    if (seen.has(id)) throw Error("请合并同一条记录的变更");
    seen.add(id);
    const old = d[collection].find((t) => t.id === id);
    if (old) expected.push({ collection, id, value: JSON.stringify(old) });
    const row = op.record ?? old!;
    const title = "name" in row ? row.name : "title" in row ? row.title : id;
    if (op.action === "delete") confirmations.push("删除「" + title + "」");
    if (
      old &&
      "birthday" in old &&
      old.birthday &&
      "birthday" in row &&
      (row.birthday?.month !== old.birthday.month ||
        row.birthday?.day !== old.birthday.day)
    )
      confirmations.push("更改「" + title + "」已有生日");
    changes.push({
      action: op.action === "delete" ? "delete" : old ? "update" : "create",
      id: old || apply ? id : undefined,
      title,
    });
  }
  if (!apply || !ops.length) return { applied: false, changes, confirmations };
  requireAccess(true);
  if (
    confirmations.length &&
    !(await window.oshiHost.confirm(
      "创作日历 · AI 请求修改 " +
        ops.length +
        " 条记录\n" +
        confirmations.join("\n") +
        "\n确认后可在操作记录中撤销。",
    ))
  )
    return { applied: false, cancelled: true, changes: [] };
  requireAccess(true);
  const log = await repository.apply(
    ops,
    prefix +
      label +
      " · " +
      changes[0].title +
      (changes.length > 1 ? " 等 " + changes.length + " 条" : ""),
    operationId(),
    expected,
  );
  return { applied: true, logId: log.id, changes };
}
type Edit = Args<"character_edit" | "event_edit" | "task_edit">;
function edit(d: Data, collection: EditCollection, a: Edit) {
  const created = new Set<string>();
  const changes = a.changes.map(({ id, action, data }) => {
    if (action === "delete") {
      if (!id || data) throw Error("删除需指定 ID 且不能附带修改");
      return { collection, action, id };
    }
    if (!data || !Object.keys(data).length) throw Error("请提供要修改的字段");
    if (collection === "characters") {
      const fields = data as NonNullable<
        Args<"character_edit">["changes"][number]["data"]
      >;
      const current = id ? getById(d.characters, id) : undefined;
      if (!id) {
        if (
          !fields.name ||
          created.has(fields.name.trim()) ||
          d.characters.some(
            (c) =>
              c.name === fields.name?.trim() ||
              c.aliases.includes(fields.name?.trim() ?? ""),
          )
        )
          throw Error("请提供非重复角色名");
        created.add(fields.name.trim());
      }
      if (fields.presets) {
        const merged = current?.presets.slice() ?? [];
        for (const patch of fields.presets) {
          if (patch.id) {
            const old = getById(current?.presets ?? [], patch.id);
            merged[merged.indexOf(old)] = { ...old, ...patch };
          } else merged.push({ ...newPreset(), ...patch });
        }
        data = { ...fields, presets: merged };
      }
    }
    if (collection === "events") {
      const fields = data as NonNullable<
        Args<"event_edit">["changes"][number]["data"]
      >;
      const current = id ? getById(d.events, id) : undefined;
      const kind = fields.recurrence ?? current?.recurrence ?? "once";
      if (kind === "once" && (fields.month || fields.day))
        throw Error("一次性事件请使用 date");
      if (kind !== "once" && fields.date)
        throw Error("循环事件请使用 month 和 day");
      if (
        current &&
        kind !== current.recurrence &&
        (kind === "once" ? !fields.date : !fields.month || !fields.day)
      )
        throw Error("切换日期类型需要重新指定日期");
    }
    if (collection === "tasks" && "characterIds" in data)
      for (const cid of data.characterIds ?? []) getById(d.characters, cid);
    return { collection, action, id, data };
  });
  const label = {
    characters: "角色管理",
    events: "自定义事项",
    tasks: "任务管理",
  }[collection];
  const pending = prepareChanges({ summary: label, changes }, d, operationId());
  return commit(d, pending.operations, label, a.apply);
}
async function undo(logId: string) {
  requireAccess(true);
  const log = await db.logs.get(logId);
  if (
    !logId.startsWith("agent-") ||
    !log?.summary.startsWith(prefix) ||
    log.undone
  )
    throw Error("只能撤销尚未撤销的日历桥接操作");
  if (
    log.changes.some((c) => !c.before) &&
    !(await window.oshiHost.confirm(
      "撤销将移除新增的记录，是否继续？\n" + log.summary,
    ))
  )
    return { undone: false };
  requireAccess(true);
  await repository.undo(logId);
  return { undone: true, logId };
}
async function attach(d: Data, a: Args<"bind_output">, image?: string) {
  const t = getById(d.tasks, a.taskId),
    ref = a.ref.trim();
  if (
    !ref ||
    /^(?:data|javascript|file|blob):/i.test(ref) ||
    /[\r\n]/.test(ref)
  )
    throw Error("请输入图库 ID、图片链接或输出相对路径");
  if (/^https?:\/\//i.test(ref)) {
    const url = new URL(ref);
    if (url.username || url.password || url.search || url.hash)
      throw Error("请使用不含凭据和查询参数的作品链接，或改用图库 ID");
  }
  if (t.outputs?.some((o) => o.ref === ref)) throw Error("该作品已关联此任务");
  const output = {
    id: crypto.randomUUID(),
    date: a.date ?? today(),
    ref,
    image,
    characterIds: t.characterIds,
    positive: a.positive ?? t.positive,
    negative: a.negative ?? t.negative,
  };
  const record = taskSchema.parse({
    ...t,
    outputs: [...(t.outputs ?? []), output],
    status: a.complete ? "done" : t.status,
  });
  const res = await saveRecord(d, "tasks", record, "关联成图", a.apply);
  return { ...res, ref, outputId: res.applied ? output.id : undefined };
}
async function generate(d: Data, a: Args<"generate">) {
  const t = getById(d.tasks, a.taskId);
  if (!t.positive.trim()) throw Error("请先保存任务的正向提示词");
  if (!a.apply)
    return {
      applied: false,
      taskId: t.id,
      positive: t.positive,
      enabled: access().generate,
    };
  requireAccess(true, true);
  await loadProfiles("huiqi-image-config");
  const config = loadImageConfig();
  if (!imageConfigured(config)) throw Error("请先在创作日历设置中配置生图接口");
  requireAccess(true, true);
  const image = await generateImage(config, t.positive).catch(() => {
    throw Error("生图接口未返回可用图片，请检查接口设置及额度后再试");
  });
  const ref = "calendar-image/" + crypto.randomUUID();
  return attach(
    d,
    { ...a, ref, positive: withAffixes(config, t.positive), negative: "" },
    image,
  );
}

type Call = { [K in ToolName]: { name: K; args: Args<K> } }[ToolName];
async function dispatch(d: Data, call: Call) {
  const { name, args: a } = call;
  switch (name) {
    case "overview":
      return { ...overview(d, a.days), permissions: access() };
    case "query":
      return page(query(d, a), a);
    case "character_search":
      return page(search(d, a), a);
    case "character_get":
      return details(getById(d.characters, a.id));
    case "character_edit":
      return edit(d, "characters", a);
    case "event_edit":
      return edit(d, "events", a);
    case "task_edit":
      return edit(d, "tasks", a);
    case "undo":
      return undo(a.logId);
    case "character_enrich": {
      const old = getById(d.characters, a.id);
      const { record, ...report } = await enrich(old, a);
      const result =
        JSON.stringify(old) === JSON.stringify(record)
          ? { applied: false, unchanged: true }
          : await saveRecord(d, "characters", record, "补全角色", a.apply);
      return { ...result, ...report, character: details(record) };
    }
    case "task_list":
      return page(
        d.tasks
          .filter(
            (t) =>
              inRange(t.date, a) &&
              (!a.status || a.status === t.status) &&
              (!a.characterId || t.characterIds.includes(a.characterId)) &&
              (!a.query || t.title.includes(a.query)),
          )
          .sort((x, y) => x.date.localeCompare(y.date))
          .map(brief),
        a,
      );
    case "task_prompt": {
      const t = getById(d.tasks, a.taskId),
        record = {
          ...t,
          positive: a.positive ?? t.positive,
          negative: a.negative ?? t.negative,
        };
      const changed =
        t.positive !== record.positive || t.negative !== record.negative;
      return {
        taskId: t.id,
        positive: record.positive,
        negative: record.negative,
        ...(changed
          ? await saveRecord(d, "tasks", record, "修改提示词", a.apply)
          : { applied: false }),
      };
    }
    case "prompt":
      return prompt(d, a);
    case "compose": {
      const parts = a.characters.map((c) => prompt(d, c));
      return {
        positive: compose(
          ...parts.map((p) => p.positive),
          a.theme ?? "",
          ...(a.words ?? []),
          a.positive ?? "",
        ),
        negative: compose(...parts.map((p) => p.negative), a.negative ?? ""),
      };
    }
    case "recommend": {
      const { start, end } = bounds(a);
      return {
        ...page(ideas(d, a), a),
        saved: d.recommendations
          .filter(
            (r) =>
              r.dateStart <= end &&
              r.dateEnd >= start &&
              (!a.characterId || r.characterIds.includes(a.characterId)) &&
              (!a.starredOnly ||
                r.characterIds.some((id) =>
                  d.characters.some((c) => c.id === id && c.starred),
                )),
          )
          .map(({ id, title, dateStart, dateEnd, characterIds }) => ({
            id,
            title,
            dateStart,
            dateEnd,
            characterIds,
          })),
      };
    }
    case "plan": {
      const batch = plan(d, a);
      return {
        ...batch,
        ...(batch.tasks.length
          ? await edit(d, "tasks", {
              changes: batch.tasks.map((data) => ({ action: "put", data })),
              apply: a.apply,
            })
          : { applied: false }),
      };
    }
    case "conflicts":
      return conflicts(d, a);
    case "random": {
      const pool = search(d, a),
        items = [];
      while (pool.length && items.length < (a.count ?? 1))
        items.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      return { items };
    }
    case "statistics": {
      const { characters, ...stats } = statistics(d, a);
      return { ...stats, characters: page(characters, a) };
    }
    case "audit":
      return page(audit(d), a);
    case "bind_output":
      return attach(d, a);
    case "history":
      return page(history(d, a), a);
    case "generate":
      return generate(d, a);
  }
}
export async function invokeAgent(tool: string, json: string) {
  requireAccess();
  if (!Object.hasOwn(agentTools, tool)) throw Error("未知日历工具");
  const name = tool as ToolName;
  const parsed = agentTools[name].input.safeParse(JSON.parse(json));
  if (!parsed.success)
    throw Error(
      "参数无效 · " +
        parsed.error.issues
          .map((i) => i.path.join(".") + " " + i.message)
          .join(" / "),
    );
  if ("apply" in parsed.data && parsed.data.apply)
    requireAccess(true, name === "generate");
  if (
    "start" in parsed.data &&
    "end" in parsed.data &&
    parsed.data.start &&
    parsed.data.end &&
    parsed.data.start > parsed.data.end
  )
    throw Error("日期范围倒置");
  const d = await repository.snapshot();
  const result = await dispatch(d, { name, args: parsed.data } as Call);
  requireAccess();
  return JSON.stringify(result);
}
