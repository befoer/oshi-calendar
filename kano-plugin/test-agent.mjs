import assert from "node:assert/strict";
export async function testAgent(page, frame, nav) {
  let portraitFallbacks = 0;
  await page.route("https://lain.bgm.tv/r/400/pic/crt/l/fixture.jpg?v=2", route=>route.fulfill({status:404}));
  page.on("request",r=>{if(r.url().includes("/r/100/pic/crt/l/fixture.jpg?v=2"))portraitFallbacks++});
  await page.route("https://lain.bgm.tv/r/100/pic/crt/l/fixture.jpg?v=2", (route) =>
    route.fulfill({
      contentType: "image/png",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    }),
  );
  const called = new Set();
  const invoke = async (name, args = {}) => {
    called.add(name);
    const result = await page.evaluate(
      ([name, args]) => registered.get("calendar_" + name).handler(args),
      [name, args],
    );
    assert(
      !/test-only-123|test-image-456|private-note|fixture\.png/.test(
        JSON.stringify(result),
      ),
    );
    return result;
  };
  await page.evaluate(() => {
    window.closePlugin();
    localStorage.setItem("oshi-bangumi-connection", "direct");
    window.reconnect();
  });
  assert.equal(await page.evaluate(() => registered.size), 22);
  assert.equal((await invoke("overview")).characters, 1);
  await page.evaluate(() => (window.paused = true));
  await assert.rejects(invoke("overview"), /已暂停/);
  await page.evaluate(() => (window.paused = false));
  const add = {
    action: "put",
    data: {
      name: "Fixture",
      starred: true,
      presets: [{ positive: "fixture", negative: "noise" }],
    },
  };
  const edit = (name, changes, apply = true) =>
    invoke(name + "_edit", { changes, apply });
  assert(!(await edit("character", [add], false)).applied);
  assert.equal((await invoke("overview")).characters, 1);
  const id = (await edit("character", [add])).changes[0].id;
  await assert.rejects(
    edit("character", [{ ...add, data: { name: "A", notes: "private-note" } }]),
    /参数无效/,
  );
  await assert.rejects(
    edit("character", [
      { action: "put", id, data: { chatPersonality: "bad" } },
    ]),
    /参数无效/,
  );
  const updated = await invoke("character_enrich", {
    id,
    apply: true,
    tags: true,
  });
  assert(updated.applied, JSON.stringify(updated));
  const c = await invoke("character_get", { id });
  assert(c.tagOptions.length === 2, JSON.stringify(c.tagOptions));
  assert(c.hasAvatar && c.birthday.month === 1);
  assert(!("notes" in c || "chatGreeting" in c || "avatarUrl" in c));
  assert.equal(
    (await invoke("character_search", { query: "Fixture" })).total,
    1,
  );
  assert.equal(
    (await invoke("random", { starred: true, inactiveDays: 90 })).items[0].id,
    id,
  );
  assert((await invoke("audit")).items.some((x) => x.missing.includes("Tag")));
  const p = { characterId: id };
  assert.equal((await invoke("prompt", p)).negative, "noise");
  const words = ["(snow:1.2), scarf"];
  const cp = await invoke("compose", {
    characters: [p],
    words,
    theme: "winter",
  });
  assert.equal(cp.positive, "fixture, winter, (snow:1.2), scarf");
  const eventId = (
    await edit("event", [
      {
        action: "put",
        data: { title: "年节", recurrence: "lunar", month: 1, day: 1 },
      },
    ])
  ).changes[0].id;
  const range = { start: "2030-01-01", end: "2030-02-28" };
  assert(
    (await invoke("query", { ...range, type: "custom" })).items.some(
      (e) => e.recordId === eventId && !e.note,
    ),
  );
  const opts = {
    ...range,
    characterId: id,
    sources: ["birthday"],
    leadDays: 3,
  };
  assert.equal(
    (
      await invoke("recommend", {
        ...range,
        characterId: id,
        sources: ["birthday"],
      })
    ).total,
    1,
  );
  const preview = await invoke("plan", opts);
  assert.equal(preview.tasks[0].date, "2029-12-30");
  assert(!preview.applied);
  const applied = await invoke("plan", { ...opts, apply: true });
  const taskId = applied.changes[0].id;
  assert.equal(
    (await invoke("plan", { ...opts, apply: true })).tasks.length,
    0,
  );
  assert.equal((await invoke("task_list", p)).total, 1);
  await edit("task", [
    {
      action: "put",
      id: taskId,
      data: { date: "2030-01-02", status: "doing" },
    },
    { action: "put", data: { date: "2030-01-02", title: "撞期" } },
  ]);
  const conflict = await invoke("conflicts", { ...range, weeklyLimit: 1 });
  assert.equal(conflict.sameDate.length, 1);
  assert.equal(conflict.overloaded.length, 1);
  assert((await invoke("task_prompt", { taskId, ...cp, apply: true })).applied);
  const ref = "output/fixture01.png";
  const bind = await invoke("bind_output", {
    taskId,
    ref,
    complete: true,
    apply: true,
  });
  assert.equal((await invoke("history", p)).items[0].positive, cp.positive);
  assert.equal((await invoke("statistics")).outputs, 1);
  await assert.rejects(
    invoke("bind_output", { taskId, ref, apply: true }),
    /已关联/,
  );
  assert((await invoke("undo", { logId: bind.logId })).undone);
  assert.equal((await invoke("history", p)).total, 0);
  const del = () => edit("event", [{ action: "delete", id: eventId }]);
  assert((await del()).cancelled);
  await page.evaluate(() => (window.allowConfirm = true));
  const removed = await del();
  assert(removed.applied);
  await invoke("undo", { logId: removed.logId });
  await assert.rejects(invoke("generate", { taskId, apply: true }), /权限/);
  assert.equal(
    await page.evaluate(
      () => requests.filter((r) => r.endsWith("/images/generations")).length,
    ),
    0,
  );
  await page.evaluate(() => window.mount());
  await nav("设置");
  const toggle = (name) => frame.getByLabel(name, { exact: true });
  await toggle("允许 AI 编辑").uncheck();
  await assert.rejects(
    edit("task", [{ action: "put", id: taskId, data: { title: "forbidden" } }]),
    /权限/,
  );
  await toggle("允许 AI 查询").uncheck();
  await assert.rejects(invoke("overview"), /权限/);
  await toggle("允许 AI 查询").check();
  await toggle("允许 AI 编辑").check();
  await toggle("允许 AI 调用日历生图接口").check();
  const generated = await invoke("generate", {
    taskId,
    apply: true,
    complete: true,
  });
  assert(generated.applied);
  assert.equal((await invoke("history", { taskId })).total, 1);
  await toggle("允许 AI 调用日历生图接口").uncheck();
  await nav("创作任务");
  await frame.getByText("Fixture · 生日", { exact: true }).first().waitFor();
  await edit("task", [
    { action: "put", id: taskId, data: { title: "作品归档" } },
  ]);
  await frame.getByText("作品归档", { exact: true }).first().click();
  await frame.getByText("关联作品 · 1").waitFor();
  await frame.getByRole("button", { name: "保存任务" }).click();
  await nav("设置");
  await frame
    .locator("#set-backup")
    .getByText("导出 JSON", { exact: true })
    .click();
  await page.waitForFunction(() => downloads.length > 0);
  const backup = JSON.parse(await page.evaluate(() => downloads.at(-1).data));
  const archived = backup.tasks.find((t) => t.id === taskId);
  assert.equal(archived.outputs.length, 1);
  assert.equal(archived.outputs[0].image, "https://example.org/fixture.png");
  assert(portraitFallbacks>0, "fallback thumbnail should load");
  assert.equal(called.size, 22);
  console.log(
    "PASS 22 calendar tools, detached page, privacy, plan, approval, undo, simulated generation, linked artwork",
  );
}
