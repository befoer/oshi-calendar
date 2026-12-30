import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
fs.mkdirSync("test-results", { recursive: true });
const entry = fs
  .readFileSync("dist/entry.js", "utf8")
  .replace(/^import .* from ["']vue["'];?/, "")
  .replace("export default {", "const plugin = {");
const mock = `
let mount, unmount, activate, deactivate, panel, dispose
const ref=value=>({value}),onActivated=cb=>activate=cb,onDeactivated=cb=>deactivate=cb,onMounted=cb=>mount=cb,onBeforeUnmount=cb=>unmount=cb
const h=(tag,props)=>{const el=document.createElement(tag);props.ref.value=el;Object.assign(el.style,props.style);return el}
window.downloads=[]
window.requests=[]
window.registered = new Map()
window.mockBridge = {
 getStatus:()=>({bridgeConnected:true,paused:window.paused||false}),
 registerTool(def,handler){
   if(registered.has(def.name)) throw Error('duplicate')
   registered.set(def.name,{def,handler})
   return {dispose(){registered.delete(def.name)}}
 }
}
window.allowConfirm=false
plugin.activate({
  services:{watch(_,cb){window.reconnect=()=>cb([mockBridge]);window.reconnect();return {dispose(){}}}},
  meta:{isRemoteServer:()=>false},shell:{openExternal:async url=>window.lastLink=url},
  contribute:{page(info){panel=info}},onDispose(cb){dispose=cb},
  ui:{confirm:async()=>window.allowConfirm,downloadTextFile:(name,data,type)=>window.downloads.push({name,data,type})},
  http:{postJson:async (url,body)=>{window.requests.push(url);
    if(url==='https://calendar.example/v1/chat/completions' && body.messages?.at(-1)?.content==='写一批提示词'){
      window.batchRequest=body.messages;
      return {status_code:200,headers:{"content-type":"application/json"},body:JSON.stringify({choices:[{message:{role:"assistant",content:window.batchFixture}}]})};
    }
    if(body?.variables?.search==='Portrait' || body?.variables?.search==='Twins'){
      const name=body.variables.search;
      const results=(name==='Portrait'?[201]:[202,203]).map(id=>({id,name:{native:name,full:name},image:{large:'https://s4.anilist.co/'+id+'.jpg',medium:null}}));
      return {status_code:200,headers:{},body:JSON.stringify({data:{Page:{characters:results}}})};
    }
    if(body?.variables?.search==='Fixture')return {status_code:200,headers:{},body:JSON.stringify({data:{Page:{characters:[12,34].map(id=>({id,name:{native:'同名角色',full:'Fixture'}}))}}})}
    if(url==='https://calendar.example/v1/images/generations')return {status_code:200,headers:{},body:JSON.stringify({data:[{url:'https://example.org/fixture.png'}]})}
    if(url.includes('/search/characters'))return {status_code:200,headers:{},body:JSON.stringify({data:[{id:221,name:'Fixture'}]})}
    return {status_code:200,headers:{},body:JSON.stringify({data:{Page:{pageInfo:{hasNextPage:false},characters:[]}}})}},get:async (url,opts)=>{
      if(url.startsWith("https://civitai.com/api/v1/models?")){
        const params=new URL(url).searchParams;
        window.loraParams=Object.fromEntries(params);
        if(window.limitLora)return {status_code:429,headers:{},body:"{}"};
        if(window.liveLora)return {status_code:200,headers:{},body:JSON.stringify(window.liveLora)};
        const id=params.has("cursor")?2:1;
        const versions=["Anima","Illustrious","NoobAI","MOSS Image","Krea 2"].map((baseModel,i)=>({id:id*10+i,name:"v"+(i+1),baseModel,trainedWords:["miku "+baseModel,"twintails"],images:[{nsfwLevel:4,url:"https://image.civitai.com/blocked"}]}));
        return {status_code:200,headers:{},body:JSON.stringify({items:[{name:"Hatsune Miku "+id,id,modelVersions:versions,creator:{username:"fixture"},stats:{downloadCount:123,thumbsUpCount:12}}],metadata:id===1?{nextCursor:"abc"}:{}})}
      }
      if(url.includes('/v1/search?query=Portrait'))return {status_code:200,headers:{},body:JSON.stringify({data:['Portrait','Twins'].map((name,i)=>({id:70+i,name,images:{medium:'https://lain.bgm.tv/r/400/pic/crt/l/'+name+'.jpg'},infobox:[]}))})}
      if(url.startsWith('https://bangumi-api.acg-dna.top/v1/search?'))return {status_code:200,headers:{},body:JSON.stringify({data:[12,34].map(id=>({id,name:'同名角色',infobox:[]}))})}
      if(url==='https://bangumi-api.acg-dna.top/v1/characters/1'){
        window.gatewayOpts=opts;
        if(window.denyGateway)return {status_code:403,headers:{},body:'{}'}
        return {status_code:200,headers:{},body:'{"id":1}'}
      }
      if(url==='https://api.bgm.tv/v0/characters/1'){
        window.officialOpts=opts;
        return {status_code:200,headers:{},body:'{"id":1}'}
      }
      if(url.includes('danbooru.donmai.us/tags.json'))return {status_code:200,headers:{},body:JSON.stringify([{name:'fixture',post_count:99},{name:'fixture_(winter)',post_count:1}])}
      if(url.includes('api.bgm.tv/v0/characters/221'))return {status_code:200,headers:{},body:JSON.stringify(url.endsWith('subjects')?[]:{name:'Fixture',id:221,images:{medium:'https://lain.bgm.tv/r/400/pic/crt/l/fixture.jpg?v=2'},birth_mon:1,birth_day:2})}
      if(url==='https://calendar.example/v1/models' && opts.headers.authorization==='Bearer test-only-123')return {status_code:200,headers:{},body:JSON.stringify({data:[{id:'fixture-model'}]})};throw Error('offline')}}
})
window.mount=()=>{const el=panel.component.setup()();document.body.replaceChildren(el);mount();activate()}
window.hideCalendar=()=>deactivate();window.showCalendar=()=>activate();
window.closePlugin=()=>{unmount();document.body.replaceChildren()}
window.dispose=()=>dispose()
window.mount()
`;
fs.writeFileSync("test-results/fixture.js", entry + mock);
fs.writeFileSync(
  "test-results/fixture.html",
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' kano-plugin: blob:; style-src 'self' kano-plugin: 'unsafe-inline'; img-src 'self' kano-plugin: data: blob: https: http://127.0.0.1:* http://localhost:*; connect-src 'self' kano-plugin: http://127.0.0.1:* http://localhost:*; font-src 'self' kano-plugin: data:;"><style>html,body{height:100%;margin:0}</style><body><script type="module" src="./fixture.js"></script></body>`,
);
const browser = await chromium.launch({
  channel: process.env.TEST_BROWSER || "chrome",
  args: ["--allow-file-access-from-files"],
});
const page = await browser.newPage({ viewport: { width: 1240, height: 780 } });
page.setDefaultTimeout(4500);
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e);
});
page.on("console", (m) => {
  if (m.type() === "error") console.error(m.text().slice(0, 250));
});
const frame = page.frameLocator('iframe[title="推日 · 创作日历"]');
const button = (name) => frame.getByRole("button", { name, exact: true });
const nav = (name) =>
  frame.locator(".rail").getByRole("button", { name, exact: true }).click();
const screen = (name) =>
  page.screenshot({ path: "test-results/" + name + ".png" });
try {
  await page.goto(
    pathToFileURL(path.resolve("test-results/fixture.html")).href,
  );
  await frame.locator(".rail").waitFor();
  await page.waitForTimeout(600);
  await screen("home");
  const checkIdle = async () => assert.deepEqual(await frame.locator("html").evaluate(el=>
    el.ownerDocument.getAnimations().filter(a=>a.effect.getTiming().iterations===Infinity && a.animationName==="twinkle").map(a=>a.animationName)
  ),[]);
  await checkIdle();
  await page.evaluate(()=>hideCalendar());
  await frame.locator("html[data-paused]").waitFor();
  assert.equal(await frame.locator(".hero").evaluate(el=>getComputedStyle(el).animationPlayState),"paused");
  await page.evaluate(()=>showCalendar());
  await frame.locator("html:not([data-paused])").waitFor();
  await page.locator("iframe").evaluate(el=>el.style.display="none");
  await frame.locator("html[data-paused]").waitFor({state:"attached"});
  await page.locator("iframe").evaluate(el=>el.style.display="block");
  await frame.locator("html:not([data-paused])").waitFor();
  console.log("PASS hidden calendar motion paused and restored");
  const inspectLibrary = (clear) => page.evaluate(async (clear) => {
    const req = indexedDB.open("kano-oshi-calendar");
    const db = await new Promise((ok, fail) => {
      req.onsuccess = () => ok(req.result);
      req.onerror = () => fail(req.error);
    });
    const tx = db.transaction("characters", "readwrite");
    const store = tx.objectStore("characters");
    const all = store.getAll();
    if (clear) store.clear();
    await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onabort = fail; });
    db.close();
    return Promise.all(all.result.map(async c => {
      const image = new Image();
      image.src = c.avatarUrl;
      await image.decode();
      return {name:c.name, date:c.birthday, ready:c.avatarUrl.startsWith("data:image/") &&
        image.naturalWidth >= (c.bangumiId === 10439 ? 211 : 256) && !!c.presets[0].positive && !!c.aliases.length &&
        !!c.works.length && !!c.anilistId && !!c.bangumiId};
    }));
  }, clear);
  await nav("角色库");
  await frame.getByText("初音未来", {exact:true}).first().waitFor();
  await page.setViewportSize({width:1060,height:1240});
  await page.waitForTimeout(450);
  await screen("starters");
  await frame.getByText("初音未来",{exact:true}).first().click();
  await frame.getByLabel("角色名称",{exact:true}).fill("初音未来 · 草稿");
  if(process.env.CIVITAI_SAMPLE){
    await page.evaluate(data=>window.liveLora=data, JSON.parse(fs.readFileSync("test-results/civitai.json","utf8")));
    await button("查找 LoRA").click();
    await frame.locator(".lora-card").first().waitFor();
    assert.equal(await frame.locator(".lora-card").count(),12);
    await screen("lora");
    await button("返回角色资料").click();
    await page.evaluate(()=>window.liveLora=null);
  }
  await button("查找 LoRA").click();
  await frame.getByText("miku Anima, twintails").waitFor();
  assert.equal(await page.evaluate(()=>loraParams.query),"Hatsune Miku");
  assert.equal(await frame.locator(".lora-card img").count(),0);
  await frame.getByLabel("LoRA 版本").selectOption("1");
  await frame.getByText("miku Illustrious, twintails").waitFor();
  assert.match(await frame.locator(".lora-info a").getAttribute("href"), /modelVersionId=11/);
  const baseFilter = frame.getByLabel("筛选底模");
  assert.deepEqual(await baseFilter.locator("option").allTextContents(), ["全部底模","Anima","Illustrious","NoobAI","MOSS Image","Krea2"]);
  for (const label of ["NoobAI","MOSS Image","Krea2","Illustrious","Anima"]) {
    await baseFilter.selectOption({label});
    const apiBase = label === "Krea2" ? "Krea 2" : label;
    await frame.getByText("miku "+apiBase+", twintails").waitFor();
    assert.equal(await page.evaluate(()=>loraParams.baseModels),apiBase);
  }
  await frame.getByText("miku Anima, twintails").waitFor();
  assert.equal(await page.evaluate(()=>loraParams.baseModels),"Anima");
  await button("加载更多").click();
  await frame.getByText("Hatsune Miku 2",{exact:true}).waitFor();
  await page.evaluate(()=>window.limitLora=true);
  await frame.getByLabel("LoRA 关键词").fill("miku");
  await frame.locator(".lora-head button.primary").click();
  await frame.getByText(/查询过于频繁/).waitFor();
  await page.evaluate(()=>window.limitLora=false);
  await button("重试").click();
  await frame.getByText("miku Anima, twintails").waitFor();
  await button("返回角色资料").click();
  assert.equal(await frame.getByLabel("角色名称",{exact:true}).inputValue(),"初音未来 · 草稿");
  await button("取消").click();
  console.log("PASS LoRA search, version, filter, paging, retry, draft");

  await page.setViewportSize({width:1240,height:780});
  assert(
    await page.evaluate(() => requests.some((url) => url.includes("anilist"))),
  );
  await nav("设置");
  await button("导入次元属性").click();
  await frame.getByLabel("筛选导入角色").fill("Miku");
  await button("取消").click();
  assert.equal(await page.evaluate(()=>downloads.length),0);
  await frame.locator("body").evaluate(el=>{
    const win=el.ownerDocument.defaultView;
    Object.defineProperty(win.navigator,"clipboard",{configurable:true,value:{writeText:async t=>{win.testAcgText=t}}});
  });
  await button("导入次元属性").click();
  await button("复制并打开次元属性").click();
  await page.waitForFunction(()=>window.lastLink==="https://befoer.github.io/acg-dna-web/");
  const textList=await frame.locator("body").evaluate(el=>el.ownerDocument.defaultView.testAcgText);
  assert.equal(textList.split("\n").length,9);
  assert(textList.includes("属性：初音未来"));
  fs.writeFileSync("test-results/acg-list.txt",textList);
  assert.equal(await page.evaluate(()=>downloads.length),0);
  await button("完成").click();
  await page.evaluate(()=>window.lastLink=null);
  await button("导入次元属性").click();
  await frame.getByLabel("选择作品",{exact:true}).selectOption("VOCALOID");
  await page.waitForTimeout(350);
  await frame.locator(".acg-transfer").locator("..").screenshot({path:"test-results/acg-actions.png"});
  await button("保存项目文件").click();
  await button("返回名单").click();
  assert.equal(await frame.getByLabel("选择作品",{exact:true}).inputValue(),"VOCALOID");
  await button("保存项目文件").click();
  await button("清空当前").click();
  assert(await button("保存文件").isDisabled());
  await button("全选当前").click();
  await frame.getByText("按首个作品分组",{exact:true}).click();
  await page.waitForTimeout(350);
  await screen("acg");
  await button("保存文件").click();
  await button("打开次元属性").waitFor();
  assert.equal(await page.evaluate(()=>window.lastLink),null);
  const file = await page.evaluate(()=>downloads.pop());
  const acg = JSON.parse(file.data);
  assert.equal(acg.document.categories[0].name,"VOCALOID");
  assert.equal(acg.document.categories[0].attributes[0].name,"初音未来");
  assert.equal(acg.assets.length,1);
  assert(!/presets|chatGreeting|bangumiId|avatarUrl/.test(file.data));
  fs.writeFileSync("test-results/sample.acgdna.json",file.data);
  await button("打开次元属性").click();
  await page.waitForFunction(()=>window.lastLink==="https://befoer.github.io/acg-dna-web/");
  await button("完成").click();
  await button("导入次元属性").click();
  await button("保存项目文件").click();
  const acgPicker = page.waitForEvent("filechooser");
  await button("选择已有项目文件").click();
  await (await acgPicker).setFiles("test-results/sample.acgdna.json");
  await frame.getByLabel("导入位置",{exact:true}).selectOption({label:"VOCALOID"});
  await frame.getByText("携带头像",{exact:true}).click();
  await button("保存文件").click();
  await button("完成").waitFor();
  const merged = await page.evaluate(()=>downloads.pop());
  const parsed = JSON.parse(merged.data);
  assert.equal(parsed.document.categories[0].attributes.length,8);
  assert.equal(parsed.assets.length,1);
  fs.writeFileSync("test-results/merged.acgdna.json",merged.data);
  await button("完成").click();
  console.log("PASS ACG project, cancel, selection, image, merge, deduplication and external link");
  const starters = await inspectLibrary(true);
  assert.deepEqual(starters.map(c=>c.name).sort(), "初音未来 派蒙 三月七 圣园未花 博丽灵梦 阿米娅 御坂美琴 鹿目圆".split(" ").sort());
  assert(starters.every(c=>c.ready));
  assert.deepEqual(starters.filter(c=>!c.date).map(c=>c.name).sort(), ["博丽灵梦"]);
  await page.reload();
  await frame.locator(".rail").waitFor();
  assert.deepEqual(await inspectLibrary(false), []);
  await checkIdle();
  console.log("PASS eight offline starters, empty existing library stays empty");
  const bg = (selector) =>
    frame
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
  const checkMode = async (mode, expected) => {
    await frame.locator('html[data-theme="' + mode + '"]').waitFor();
    await page.waitForTimeout(300);
    assert.equal(await bg("body"), expected);
  };
  await page.addStyleTag({
    content:
      ":root { --kano-surface-workspace: #ffffff; } .dark { --kano-surface-workspace:#212124; --kano-surface-group:#29292d; --kano-action-bg:#ececee; }",
  });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await checkMode("dark", "rgb(33, 33, 36)");
  assert.equal(await bg(".hero .tear-calendar"), "rgb(34, 33, 46)");
  assert.equal(await bg(".hero-actions .primary"), "rgb(152, 146, 245)");
  await screen("kano-dark");
  await page.evaluate(() =>
    document.documentElement.style.setProperty(
      "--kano-surface-workspace",
      "#303539",
    ),
  );
  await checkMode("dark", "rgb(48, 53, 57)");
  await button("切换到日间模式").click();
  await checkMode("light", "rgb(255, 255, 255)");
  await nav("设置");
  await frame.getByLabel("外观主题").selectOption("system");
  await checkMode("dark", "rgb(48, 53, 57)");
  await page.evaluate(() => {
    document.documentElement.style.removeProperty("--kano-surface-workspace");
    document.documentElement.classList.remove("dark");
  });
  await checkMode("light", "rgb(255, 255, 255)");
  await nav("创作工作台");
  console.log(
    "PASS live host palette, light/dark, manual override and restore",
  );
  const pick = page.waitForEvent("filechooser");
  await button("导入推日备份").click();
  await (
    await pick
  ).setFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{}"),
  });
  await frame.getByText("无法识别备份，请选择推日导出的 JSON 文件").waitFor();
  assert.equal(await button("确认导入").count(), 0);
  await nav("角色库");
  await button("添加角色").click();
  await button("手动添加角色").click();
  await frame.getByLabel("角色名称", { exact: true }).fill("测试角色");
  await frame.getByLabel("生日月", { exact: true }).fill("12");
  await frame.getByLabel("生日日", { exact: true }).fill("31");
  await button("保存角色").click();
  await frame
    .locator(".footer-right")
    .getByText("关闭", { exact: true })
    .click();
  await frame.getByText("测试角色", { exact: true }).first().waitFor();
  await nav("创作工作台");
  const hero = frame.locator(".hero");
  await hero.locator(".spotlight").waitFor();
  for (const mode of ["light", "dark"]) {
    await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), mode === "dark");
    await frame.locator('html[data-theme="' + mode + '"]').waitFor();
    await page.waitForTimeout(350);
    const dark = mode === "dark";
    const gradient = await hero.evaluate(el=>getComputedStyle(el).backgroundImage);
    assert(gradient.includes(dark ? "rgba(37, 31, 60, 0.56)" : "rgba(243, 239, 252, 0.74)"));
    assert.equal(await bg(".hero"), dark ? "rgb(41, 41, 45)" : "rgb(255, 255, 255)");
    assert.equal(await hero.locator(".line-sub").evaluate(el=>getComputedStyle(el).fontWeight), "500");
    assert.equal(await hero.locator(".line-main").evaluate(el=>getComputedStyle(el).fontWeight), "700");
    assert.equal(await bg(".tc-top"), dark ? "rgb(152, 146, 245)" : "rgb(90, 85, 216)");
    const glass = dark ? "rgba(30, 30, 35, 0.7)" : "rgba(255, 255, 255, 0.72)";
    assert.equal(await bg(".spotlight"), glass);
    const tones = await hero.locator(".hero-stats button").evaluateAll(cards =>
      cards.map(card => getComputedStyle(card).backgroundColor));
    assert.deepEqual(tones, Array(4).fill(glass));
    const icons = await hero.locator(".hero-stats svg").evaluateAll(items =>
      items.map(icon => getComputedStyle(icon).color));
    assert.equal(new Set(icons).size, 4);
    await screen("workbench-" + mode);
    await hero.screenshot({path: "test-results/hero-" + mode + ".png",animations:"disabled"});
  }
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
  await nav("创作任务");
  await button("新建任务").first().click();
  await frame.getByLabel("创作主题").fill("冬日明信片");
  await button("保存任务").click();
  await frame.getByText("冬日明信片", { exact: true }).first().waitFor();
  await page.evaluate(() => {
    closePlugin();
    mount();
  });
  await frame.getByText("冬日明信片", { exact: true }).first().waitFor();
  console.log("PASS character, date, task, remount");
  await nav("日历");
  await frame.locator(".calendar-event").first().waitFor();
  await page.waitForTimeout(500);
  await screen("month");
  await nav("年度选题");
  await nav("设置");
  const routes=frame.getByLabel("Bangumi 连接方式");
  await button("测试当前线路").click();
  await frame.getByText(/推日中转站连接正常/).waitFor();
  const gateway=await page.evaluate(()=>window.gatewayOpts);
  assert.equal(gateway.headers.origin,"http://127.0.0.1:36524");
  assert.match(gateway.headers["user-agent"],/oshi-calendar.*Kano/);
  assert(gateway.no_redirect);
  await page.evaluate(()=>window.denyGateway=true);
  await button("测试当前线路").click();
  await frame.getByText(/中转站拒绝了请求/).waitFor();
  assert.equal(await page.evaluate(()=>window.officialOpts),undefined);
  await routes.selectOption("direct");
  await button("测试当前线路").click();
  await frame.getByText(/官方接口连接正常/).waitFor();
  assert.equal(await page.evaluate(()=>window.officialOpts.headers.origin),undefined);
  await routes.selectOption("gateway");
  await page.evaluate(()=>window.denyGateway=false);
  console.log("PASS gateway origin, HTTP 403, route selection, direct header isolation");
  const ai = frame.locator("#set-ai");
  await ai
    .getByLabel("接口地址", { exact: true })
    .fill("https://calendar.example/v1");
  await ai.getByLabel("API Key", { exact: true }).fill("test-only-123");
  await button("从上游获取模型").click();
  await ai.getByText("fixture-model", { exact: true }).first().click();
  await button("保存配置").click();
  assert.equal(
    await page.evaluate(() =>
      JSON.stringify(localStorage).includes("test-only-123"),
    ),
    false,
  );
  await frame.getByText("AI 接口设置已保存").waitFor();
  await page.reload();
  await nav("设置");
  const aiKey = ai.getByLabel("API Key", { exact: true });
  const imgKey = frame.getByLabel("生图 API Key", { exact: true });
  assert.equal(await aiKey.inputValue(), "");
  await aiKey.fill("test-only-123");
  await ai.getByLabel("在本机记住 AI 密钥").check();
  await button("保存配置").click();
  await frame.getByText("AI 接口设置已保存").waitFor();
  await frame
    .getByLabel("生图接口地址", { exact: true })
    .fill("https://calendar.example/v1");
  await frame.getByLabel("生图模型", { exact: true }).fill("fixture-model");
  await imgKey.fill("test-image-456");
  await frame.getByLabel("在本机记住生图密钥").check();
  await button("保存生图配置").click();
  await frame.getByText("生图接口设置已保存").waitFor();
  await page.reload();
  await nav("设置");
  assert.equal(await aiKey.inputValue(), "test-only-123");
  assert.equal(await imgKey.inputValue(), "test-image-456");
  assert.equal(
    await page.evaluate(() =>
      /test-only-123|test-image-456/.test(JSON.stringify(localStorage)),
    ),
    false,
  );
  console.log(
    "PASS simulated AI models, session and persistent key modes, image key reload",
  );
  await nav("角色库");
  await button("和 测试角色 聊天").click();
  const lines = Array.from({length:10}, (_, i) => "sitting, smiling, garden, scene " + (i+1));
  const topics = lines.map((_,i) => (i+1) + ". **花园**：微笑");
  const prefix = "1girl, solo, fixture (garden),";
  const fence = String.fromCharCode(96).repeat(3);
  await page.evaluate(content => window.batchFixture = content, [
    "**固定前缀**", fence+"scss",prefix,fence,"**提示词合集**",fence+"lua",...lines,fence,
    "**各行主题速览**",...topics,"[[拍照: ignored]]"
  ].join("\n"));
  await button("写一批提示词").click();
  await button("复制固定前缀").waitFor();
  const batch = frame.locator(".prompt-batch");
  assert.deepEqual(await batch.locator("pre").allTextContents(),[prefix,lines.join("\n")]);
  assert.equal(await batch.locator(":scope > div").count(),10);
  assert.match(await page.evaluate(()=>window.batchRequest[0].content), /恰好 10 行/);
  assert.equal(await page.evaluate(()=>requests.some(s=>s.includes("images/generations"))),false);
  await page.waitForTimeout(250);
  await screen("batch");
  await page.reload();
  await nav("设置");
  console.log("PASS chat batch with separate prefix, 10 prompts and topics, no photo");
  await frame
    .locator("#set-backup")
    .getByText("导出 JSON", { exact: true })
    .click();
  await page.waitForFunction(() => downloads.length === 1);
  await frame.locator("#set-backup").getByText("导出日历").click();
  const [json, ics] = await page.evaluate(() => downloads);
  assert(!/test-only-123|test-image-456/.test(json.data));
  const data = JSON.parse(json.data);
  assert.equal(data.characters[0].name, "测试角色");
  assert.equal(data.tasks[0].title, "冬日明信片");
  assert.match(ics.data, /BEGIN:VCALENDAR/);
  assert.match(ics.data, /冬日明信片/);
  assert.match(ics.data, /测试角色/);
  data.tasks[0].title = "恢复的任务";
  const restore = page.waitForEvent("filechooser");
  await button("导入 JSON").click();
  await (
    await restore
  ).setFiles({
    name: "推日备份.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await button("确认导入").click();
  await frame.getByText("备份已恢复").waitFor();
  await page.reload();
  await nav("创作任务");
  await frame.getByText("恢复的任务", { exact: true }).first().waitFor();
  console.log("PASS JSON, ICS, restore, reload");
  const fresh = await browser.newPage();
  fresh.setDefaultTimeout(4000);
  try {
    await fresh.goto(
      pathToFileURL(path.resolve("test-results/fixture.html")).href,
    );
    const first = fresh.frameLocator("iframe");
    const imported = JSON.parse(json.data);
    Object.assign(imported.characters[0], {bangumiId:12, anilistId:34});
    const picker = fresh.waitForEvent("filechooser");
    await first.getByRole("button", { name: "导入推日备份" }).click();
    await (
      await picker
    ).setFiles({
      name: "推日备份.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(imported)),
    });
    await first.getByText("确认导入", { exact: true }).click();
    await first.getByText("备份已恢复").waitFor();
    await first.getByRole("button", { name: "角色库", exact: true }).click();
    await first.getByText("测试角色", { exact: true }).first().waitFor();
    console.log("PASS new profile migration");
    const click = name=>first.getByRole("button",{name,exact:true}).first().click();
    await click("添加角色");
    await fresh.route("https://lain.bgm.tv/**", route=>route.abort());
    const requested=[];
    await fresh.route("https://s4.anilist.co/**", route=>{
      requested.push(route.request().url());
      return route.fulfill({contentType:"image/png",headers:{"Access-Control-Allow-Origin":"*"},body:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64")});
    });
    await first.getByPlaceholder(/Bangumi ID/).fill("Portrait");
    await first.locator(".search-field.large button").click();
    const fallback=first.locator('.result-row img[title="备用头像来自 AniList"]');
    await fallback.first().waitFor();
    await fallback.first().evaluate(img=>img.decode());
    await fresh.waitForTimeout(1200);
    assert.equal(await fallback.count(),1);
    assert.deepEqual(requested,["https://s4.anilist.co/201.jpg"]);
    assert.equal(await first.locator(".result-row").nth(1).locator("img").count(),0);
    console.log("PASS AniList portrait after blocked Bangumi CDN, ambiguous names skipped");
    for (const [provider, index] of [["Bangumi",0],["AniList",1]]) {
      if (index) await click(provider);
      await first.getByPlaceholder(new RegExp(provider+" ID")).fill("Fixture");
      await first.locator(".search-field.large button").click();
      const rows=first.locator(".result-row");
      await rows.nth(1).getByText("同名角色",{exact:true}).waitFor();
      assert.equal(await rows.nth(index).locator(".result-added").innerText(),"已添加");
      assert.equal(await rows.nth(1-index).locator(".result-added").count(),0);
      if(index) {
        await rows.nth(index).click();
        await first.locator(".import-selection").waitFor();
        assert(await first.locator(".footer-right .primary").isDisabled());
        assert(await first.locator(".import-selection > .primary").isDisabled());
      } else {
        await first.locator(".bangumi-results").screenshot({path:"test-results/added-badge.png"});
      }
    }
    console.log("PASS added badge for both providers, same names, separate IDs, preview and duplicate prevention");
  } finally {
    await fresh.close();
  }
  const { testAgent } = await import("./test-agent.mjs");
  await testAgent(page, frame, nav);
  await page.setViewportSize({ width: 710, height: 600 });
  for (const item of [
    "创作工作台",
    "日历",
    "年度选题",
    "角色库",
    "设置",
    "创作任务",
  ]) {
    await nav(item);
    await page.waitForTimeout(120);
    assert(
      await frame
        .locator("html")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      item,
    );
  }

  await page.evaluate(() => window.dispose());
  assert.equal(await page.locator("iframe").count(), 0);
  assert.equal(await page.evaluate(() => registered.size), 0);
  assert.deepEqual(errors, []);
  console.log("PASS small window, SDK requests, disposal");
} catch (error) {
  await screen("failure");
  console.error(
    (
      await frame
        .locator("body")
        .innerText({ timeout: 800 })
        .catch(() => page.locator("body").innerText())
    ).slice(-720),
  );
  throw error;
} finally {
  await browser.close();
}
