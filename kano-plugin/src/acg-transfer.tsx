import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { createPortal } from "react-dom";
import { Download, ExternalLink } from "lucide-react";
import { AcgDnaMark } from "./acg-dna-mark";
import { Avatar, Modal, needsBirthday } from "./ui";
import { download, today } from "./calendar";
import { localizeAvatar, isRemoteAvatar } from "./avatars";
import type { Character } from "./domain";
import template from "./acg-template.json";

const site = "https://befoer.github.io/acg-dna-web/";
const maxBytes = 128 * 1024 * 1024;
const id = () => crypto.randomUUID();

// 次元属性项目 v1。模板来自空白画布，不序列化日历记录。
async function assetFor(c:Character, index:number) {
  const url = isRemoteAvatar(c.avatarUrl) ? await localizeAvatar(c.avatarUrl) : c.avatarUrl;
  const match = /^data:(image\/(png|jpeg|webp|avif));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(url);
  if (!match || match[3].length > 20 * 1024 * 1024) return;
  const byteLength = atob(match[3]).length;
  if (!byteLength) return;
  return {id:id(),fileName:`avatar-${index+1}.${match[2]}`,mimeType:match[1],byteLength,dataBase64:match[3]};
}

const existingSchema = z.object({
  format:z.literal("acg-dna-web-project"),fileVersion:z.literal(1),
  document:z.object({
    schemaVersion:z.literal(1),name:z.string(),canvas:z.object({
      labelSettings:z.object({}).passthrough()
    }).passthrough(),
    categories:z.array(z.object({
      id:z.string().min(1),name:z.string(),attributes:z.array(z.object({name:z.string()}).passthrough())
    }).passthrough())
  }).passthrough(),
  assets:z.array(z.unknown()).max(256)
}).passthrough();
type Existing=z.infer<typeof existingSchema>;

async function project(existing:Existing|null, target:string, list:Character[], images:boolean, byWork:boolean, signal:AbortSignal, progress:(n:number)=>void) {
  type Asset = Awaited<ReturnType<typeof assetFor>>;
  const portraits: Asset[] = [];
  let next=0, done=0, size=0;
  async function worker(){
    while(next<list.length){
      signal.throwIfAborted();
      const i=next++;
      if(images && list[i].avatarUrl){
        const asset=await assetFor(list[i],i).catch(()=>undefined);
        if(asset){
          size+=asset.dataBase64.length;
          if(size>maxBytes) throw Error("项目超过 128 MB，请减少角色数量或取消携带头像");
          portraits[i]=asset;
        }
      }
      progress(++done);
    }
  }
  await Promise.all(Array.from({length:4},worker));
  signal.throwIfAborted();
  const groups = new Map<string,number[]>();
  list.forEach((c,i)=>{
    const key=byWork ? c.works[0] || "未填写作品" : "推日角色";
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(i);
  });
  const categories=Array.from(groups,([name,indices])=>({
    id:id(), name, value:60,color:"#15B8A6",hidden:false,
    attributes:indices.map(i=>({
      id:id(),name:list[i].name,value:60,hidden:false,children:[],
      ...(portraits[i] ? {imageAssetId:portraits[i]!.id,imageTransform:{zoom:1,offsetX:0,offsetY:1,rotation:0}} : {}),
    })),
  }));
  const now=new Date().toISOString();
  const assets=portraits.filter(Boolean);
  const document=existing ? {...existing.document,id:id(),updatedAt:now,
    canvas:{...existing.document.canvas,labelSettings:{...existing.document.canvas.labelSettings,showCategoryNodes:false}},
    categories:target ? existing.document.categories.map(c=>c.id!==target ? c :
      {...c,attributes:[...c.attributes,...categories.flatMap(group=>group.attributes)]})
      : [...existing.document.categories,...categories]
  } : {...template,id:id(),name:"推日角色",createdAt:now,updatedAt:now,categories,
      canvas:{...template.canvas,labelSettings:{...template.canvas.labelSettings,showLabelText:assets.length<list.length}}};
  const allAssets=[...(existing?.assets ?? []),...assets];
  if(allAssets.length>256) throw Error("合并后超过 256 张图片，请减少角色数量或取消携带头像");
  const data=JSON.stringify({format:"acg-dna-web-project",fileVersion:1,exportedAt:now,
    document,assets:allAssets});
  if(new Blob([data]).size>maxBytes) throw Error("项目超过 128 MB，请分批导入");
  return {data,count:assets.length};
}

export function AcgTransfer({characters}:{characters:Character[]}) {
  const [open,setOpen]=useState(false);
  return <>
    <button disabled={!characters.length} onClick={()=>setOpen(true)}><AcgDnaMark/>导入次元属性</button>
    {open && createPortal(<TransferDialog characters={characters} close={()=>setOpen(false)}/>,document.body)}
  </>;
}

function TransferDialog({characters,close}:{characters:Character[];close:()=>void}){
  const [textOnly,setTextOnly]=useState(true);
  const [manual,setManual]=useState("");
  const [existing,setExisting]=useState<Existing|null>(null);
  const [target,setTarget]=useState("");
  const [reading,setReading]=useState(false);
  const source=useRef<HTMLInputElement>(null);
  async function load(file?:File){
    if(!file) return;
    setReading(true);setError("");
    try{
      if(file.size>maxBytes) throw Error();
      const data=existingSchema.parse(JSON.parse(await file.text()));
      setExisting(data);setTarget("");setByWork(false);
    }catch{setError("无法读取，请选择次元属性导出的项目文件（不超过 128 MB）")}
    finally{setReading(false)}
  }
  const [query,setQuery]=useState("");
  const [work,setWork]=useState("");
  const [star,setStar]=useState(false);
  const [unknown,setUnknown]=useState(false);
  const [images,setImages]=useState(true);
  const [byWork,setByWork]=useState(false);
  const [excluded,setExcluded]=useState(new Set<string>());
  const [progress,setProgress]=useState<number|null>(null);
  const [result,setResult]=useState("");
  const [error,setError]=useState("");
  const current=useRef<AbortController|null>(null);
  useEffect(()=>()=>current.current?.abort(),[]);
  const shown=characters.filter(c=>(!work||c.works.includes(work))&&(!star||c.starred)&&(!unknown||needsBirthday(c))&&
    [c.name,...c.works,...c.aliases].some(t=>t.toLowerCase().includes(query.trim().toLowerCase())));
  const selected=shown.filter(c=>!excluded.has(c.id));
  const seen=new Set(existing?.document.categories.find(c=>c.id===target)?.attributes.map(a=>a.name));
  const list=selected.filter(c=>{
    if(seen.has(c.name))return false;
    seen.add(c.name);
    return true;
  });
  const groups = new Map<string,string[]>();
  if(textOnly) for (const c of list) {
    const key = byWork ? c.works[0] || "未填写作品" : "推日角色";
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key)!.push(c.name);
  }
  const clean = (s:string)=>s.replace(/[\r\n]+/g," ").trim();
  const text = Array.from(groups,([title,names])=>[
    "分类："+clean(title), ...names.map(n=>"属性："+clean(n))
  ].join("\n")).join("\n");
  const busy=progress!==null || reading;
  const cancel=()=>{current.current?.abort();close()};
  async function save(){
    if(current.current) return;
    if(textOnly){
      const controller=current.current=new AbortController();
      setProgress(0);
      try {
        await navigator.clipboard.writeText(text);
        if(controller.signal.aborted) return;
        setResult(`已复制 ${list.length} 位角色的名单。`);
        window.oshiHost.open(site);
      } catch {
        if(controller.signal.aborted) return;
        setManual(text);
        setResult("自动复制不可用，请选中下方名单并复制。");
      } finally {current.current=null;setProgress(null)}
      return;
    }
    const controller=current.current=new AbortController();
    setProgress(0);setError("");
    try{
      const output=await project(existing,target,list,images,byWork && !target,controller.signal,n=>{
        if(!controller.signal.aborted)setProgress(n);
      });
      controller.signal.throwIfAborted();
      download(`推日角色-${today()}.acgdna.json`,output.data);
      setResult(`已生成 ${list.length} 位角色、${output.count} 张头像的项目文件。`+
        (images && output.count<list.length ? "缺少或无法读取头像的角色已保留名字。" : ""));
    }catch(e){
      if(!controller.signal.aborted)setError(e instanceof Error?e.message:"生成项目失败，请重试");
    }finally{
      controller.abort();current.current=null;setProgress(null);
    }
  }
  return <Modal title={textOnly?"导入次元属性":"保存项目文件"} onClose={cancel}>
    <div className="modal-body acg-transfer">
      {result ? <>
        <strong>{result}</strong>
        {manual && <textarea aria-label="角色名单" readOnly rows={5} value={manual} onFocus={e=>e.target.select()}/>}
        {textOnly ? <p>在次元属性网站点击「导入数据」，粘贴名单，选择「追加到当前数据」并确认。</p> : <p>保存文件后，在次元属性中点击「项目 → ⇧ 导入」，选择刚保存的 .acgdna.json 文件。</p>}
        <button className="primary" onClick={()=>window.oshiHost.open(site)}><ExternalLink size={16}/>打开次元属性</button>
      </> : <>
        <p className="muted">{textOnly ? "复制所选角色名单并打开网站，在「导入数据」中粘贴。需要携带头像时，请使用「保存项目文件」。" : "保存为次元属性项目文件，可携带头像或合并已有项目。不会上传日历备份、聊天或密钥。"}</p>
        <fieldset disabled={busy}>
          {!textOnly && <div className="acg-checks">
            <input hidden type="file" accept=".json" ref={source} onChange={e=>{void load(e.target.files?.[0]);e.target.value=""}}/>
            {existing ? <>
              <strong>{existing.document.name}（另存副本）</strong>
              <button className="small" onClick={()=>{setExisting(null);setTarget("");setError("")}}>改为新项目</button>
              <select aria-label="导入位置" value={target} onChange={e=>{setTarget(e.target.value);setByWork(false)}}>
                <option value="">新建分类</option>
                {existing.document.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </> : <>
              <strong>新建项目</strong>
              <button className="small" onClick={()=>source.current?.click()}>选择已有项目文件</button>
            </>}
          </div>}
          <input aria-label="筛选导入角色" placeholder="搜索角色、别名或作品" value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label="选择作品" value={work} onChange={e=>setWork(e.target.value)}>
            <option value="">全部作品</option>
            {[...new Set(characters.flatMap(c=>c.works))].map(w=><option key={w}>{w}</option>)}
          </select>
          <div className="acg-checks">
            <label><input type="checkbox" checked={star} onChange={()=>setStar(!star)}/>仅标星</label>
            <label><input type="checkbox" checked={unknown} onChange={()=>setUnknown(!unknown)}/>生日待确认</label>
            {!textOnly && <label><input type="checkbox" checked={images} onChange={()=>setImages(!images)}/>携带头像</label>}
            <label><input type="checkbox" disabled={!!target} checked={byWork} onChange={()=>setByWork(!byWork)}/>按首个作品分组</label>
          </div>
          <div className="acg-checks">
            <strong>已选 {list.length} / {shown.length}</strong>
            <button className="small" onClick={()=>setExcluded(new Set([...excluded].filter(id=>!shown.some(c=>c.id===id))))}>全选当前</button>
            <button className="small" onClick={()=>setExcluded(new Set([...excluded,...shown.map(c=>c.id)]))}>清空当前</button>
          </div>
          <div className="acg-list">
            {!shown.length && <p>没有匹配的角色</p>}
            {shown.map(c=><label key={c.id}>
              <input type="checkbox" checked={!excluded.has(c.id)} onChange={()=>{
                const ids=new Set(excluded);
                if(!ids.delete(c.id))ids.add(c.id);
                setExcluded(ids);
              }}/>
              <Avatar character={c}/><span>{c.name}<small>{c.works.join(" · ")}</small></span>
            </label>)}
          </div>
        </fieldset>
        {selected.length>list.length && <small>已跳过 {selected.length-list.length} 个同名或目标分类已有的角色。</small>}
        {groups.size>100 && <small>网站一次最多接收 100 个分类，请减少作品数量或取消分组。</small>}
        {list.length>200 && <small>一次最多 200 位，请筛选后分批导入。</small>}
        {error && <p role="alert">{error}</p>}
      </>}
    </div>
    <footer>
      <button onClick={cancel}>{result?"完成":"取消"}</button>
      {!result && (textOnly ?
        <button disabled={busy||!list.length||list.length>200} onClick={()=>{setError("");setTextOnly(false)}}>
          <Download size={16}/>保存项目文件
        </button> :
        <button disabled={busy} onClick={()=>{setError("");setExisting(null);setTarget("");setTextOnly(true)}}>返回名单</button>
      )}
      {result ? <button onClick={()=>{setResult("");setManual("")}}>重新选择</button> :
        <button className="primary" disabled={busy||groups.size>100||!list.length||list.length>200} onClick={()=>void save()}>
          {textOnly ? <><ExternalLink size={16}/>复制并打开次元属性</> : <><Download size={16}/>{reading?"正在读取项目":busy?`正在准备 ${progress} / ${list.length}`:"保存文件"}</>}
        </button>}
    </footer>
  </Modal>;
}
