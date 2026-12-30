import { z } from "zod/v4";

const str = z.string().min(1).max(512),
  id = str,
  text = z.string().max(32000),
  date = z.iso.date(),
  flag = z.boolean(),
  num = (min: number, max: number) => z.int().min(min).max(max),
  list = z.array(str).max(100),
  obj = z.strictObject,
  page = { offset: num(0, 100000).optional(), limit: num(1, 100).optional() },
  range = { start: date.optional(), end: date.optional() },
  kind = z.enum(["birthday", "holiday", "custom", "task"]),
  sources = z
    .array(z.enum(["birthday", "holiday", "custom", "season"]))
    .min(1)
    .max(4)
    .optional(),
  status = z.enum(["todo", "doing", "done", "skipped"]),
  prompts = { positive: text.optional(), negative: text.optional() },
  filter = {
    query: str.optional(),
    work: str.optional(),
    starred: flag.optional(),
    inactiveDays: num(0, 36500).optional(),
  },
  reminderDays = num(0, 365).nullable().optional(),
  month = num(1, 12),
  day = num(1, 31),
  preset = {
    characterId: id,
    presetId: id.optional(),
    tag: str.optional(),
    includeTraits: flag.optional(),
  },
  apply = flag.optional().describe("默认仅预览。明确要求保存时设为 true"),
  schedule = {
    ...range,
    sources,
    starredOnly: flag.optional(),
    characterId: id.optional(),
  },
  edit = <T extends z.ZodRawShape>(fields: T) =>
    obj({
      changes: z
        .array(
          obj({
            id: id.optional(),
            action: z.enum(["put", "delete"]),
            data: obj(fields).optional(),
          }),
        )
        .min(1)
        .max(50),
      apply,
    }),
  taskFields = {
    title: str.optional(),
    date: date.optional(),
    characterIds: list.optional(),
    status: status.optional(),
    ...prompts,
  };
function tool<T extends z.ZodType>(
  description: string,
  input: T,
  mutating = false,
) {
  return { description, input, mutating };
}
export const agentTools = {
  overview: tool(
    "北京时间今天、近期事项、未完成及逾期任务、数量和权限。默认未来 14 天。",
    obj({ days: num(1, 90).optional() }),
  ),
  query: tool(
    "按日期闭区间查生日、节日节气、自定义纪念日和任务。日期 YYYY-MM-DD，默认 30 天，最多 366 天。用 recordId 编辑。",
    obj({
      ...range,
      ...page,
      type: kind.optional(),
      characterId: id.optional(),
    }),
  ),
  character_search: tool(
    "按名字、别名、作品、Tag、收藏或未创作天数查找角色。",
    obj({ ...filter, ...page }),
  ),
  character_get: tool(
    "读指定角色、独立服装 Tag、预设和特征，不含备注、聊天和头像原图。",
    obj({ id }),
  ),
  character_edit: tool(
    "批量 put 新增或按 id 局部更新角色。新增需 name。presets 按 id 合并，无 id 新增。删除需本机确认。",
    edit({
      name: str.optional(),
      aliases: list.optional(),
      works: list.optional(),
      starred: flag.optional(),
      reminderDays,
      birthday: obj({ month, day }).nullable().optional(),
      noBirthday: flag.optional(),
      traits: text.optional(),
      tagOptions: list.optional(),
      defaultPresetId: id.optional(),
      presets: z
        .array(
          obj({
            id: id.optional(),
            name: str.optional(),
            model: text.optional(),
            ...prompts,
          }),
        )
        .min(1)
        .max(50)
        .optional(),
    }),
    true,
  ),
  character_enrich: tool(
    "联网补齐指定角色的缺失头像、生日、作品和服装 Tag。保留已有资料，冲突仅报告。逐个调用。",
    obj({ id, apply, profile: flag.optional(), tags: flag.optional() }),
    true,
  ),
  event_edit: tool(
    "批量管理自定义事项。新增需 title，once 用 date，solar 或 lunar 用 month 和 day。删除需本机确认。",
    edit({
      title: str.optional(),
      recurrence: z.enum(["once", "solar", "lunar"]).optional(),
      date: date.optional(),
      month: month.optional(),
      day: day.optional(),
      reminderDays,
    }),
    true,
  ),
  task_list: tool(
    "筛选创作任务，日期可省略，返回 ID、状态、角色和作品数量。",
    obj({
      ...range,
      ...page,
      status: status.optional(),
      characterId: id.optional(),
      query: str.optional(),
    }),
  ),
  task_edit: tool(
    "批量 put 新建或按 id 局部修改任务，新增需 title 和 date。可延期、改状态。删除需本机确认。",
    edit(taskFields),
    true,
  ),
  undo: tool(
    "用写入结果的 logId 撤销本插件 Agent Bridge 操作。撤销新增需本机确认。",
    obj({ logId: id }),
    true,
  ),
  recommend: tool(
    "按生日、节日、纪念日和月份推荐选题。含已保存的年度选题。最多 366 天。",
    obj({ ...schedule, ...page }),
  ),
  plan: tool(
    "生成指定日期内的创作排期。按周一开始的每周限额、提前天数排期，自动跳过重复及冲突。apply=true 保存为任务，每次最多 50 条，有 remaining 时可继续调用。",
    obj({
      ...schedule,
      leadDays: num(0, 365).optional(),
      weeklyLimit: num(1, 100).optional(),
      limit: num(1, 50).optional(),
      apply,
    }),
    true,
  ),
  conflicts: tool(
    "检查同日任务、重复选题和周任务超额。默认每周 4 张。",
    obj({ ...range, weeklyLimit: num(1, 100).optional() }),
  ),
  random: tool(
    "随机抽取不重复角色，支持按作品、收藏和未创作天数筛选。",
    obj({ ...filter, count: num(1, 50).optional() }),
  ),
  statistics: tool(
    "统计区间内任务完成率、创作频率、成图数和最近创作日，默认全部，最久未画优先。",
    obj({ ...range, ...page }),
  ),
  audit: tool(
    "检查重名、疑似重复、生日、默认 Tag 和头像缺失及孤立任务。",
    obj(page),
  ),
  prompt: tool("提取角色指定预设或单个服装 Tag 的正反向提示词。", obj(preset)),
  compose: tool(
    "组合多角色预设、节日或场景与词库提示词。words 可传 wordlib_search 的 text 或 wordlib_random 的 prompt。结果可交给 wordlib_send。",
    obj({
      characters: z.array(obj(preset)).max(20),
      theme: str.optional(),
      words: z.array(text).max(100).optional(),
      ...prompts,
    }),
  ),
  task_prompt: tool(
    "读取任务正反向提示词。提供 positive/negative 并设 apply=true 可保存。",
    obj({ taskId: id, ...prompts, apply }),
    true,
  ),
  bind_output: tool(
    "把已有图库 ID、ComfyUI 输出相对路径或图片链接关联到任务及其角色，保存实际提示词快照。complete 可同时完成任务。",
    obj({
      taskId: id,
      ref: z.string().min(1).max(2048),
      date: date.optional().describe("原作品日期，默认今天"),
      ...prompts,
      complete: flag.optional(),
      apply,
    }),
    true,
  ),
  history: tool(
    "查询角色或任务的历史成图、关联时保存的提示词和已完成任务。日期按出图日或未归档任务的目标日期。",
    obj({
      ...range,
      ...page,
      characterId: id.optional(),
      taskId: id.optional(),
    }),
  ),
  generate: tool(
    "使用已配置的日历生图 API 按任务正向词生成并归档一张图片。需开启生图权限，可能计费，仅用户明确要求生图时使用。",
    obj({ taskId: id, apply, complete: flag.optional() }),
    true,
  ),
};
export type ToolName = keyof typeof agentTools;
export type Args<N extends ToolName> = z.infer<(typeof agentTools)[N]["input"]>;
export function definitions() {
  return Object.entries(agentTools).map(
    ([key, { description, input, mutating }]) => {
      const { $schema, ...schema } = z.toJSONSchema(input, {
        target: "draft-7",
      });
      return {
        name: "calendar_" + key,
        description,
        pluginId: "oshi-calendar",
        mutating,
        inputSchema: { ...schema, required: schema.required ?? [] },
      };
    },
  );
}
