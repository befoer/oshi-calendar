import { useEffect, useState } from "react";
import { Copy, Download, ExternalLink, ImageIcon, Search, ThumbsUp } from "lucide-react";
import { z } from "zod";
import { kanoFetch } from "./network";
import { Modal } from "./ui";

const version = z.object({
  id: z.number().int().positive(), name: z.string(), baseModel: z.string(),
  trainedWords: z.array(z.string()).catch([]),
  images: z.array(z.object({
    url: z.string(), nsfwLevel: z.number().optional(), type: z.string().optional(),
  })).catch([]),
});
const model = z.object({
  id: z.number().int().positive(), name: z.string(), nsfw: z.boolean().optional(),
  creator: z.object({username:z.string()}).nullish(),
  stats: z.object({downloadCount:z.number(), thumbsUpCount:z.number()}).nullish(),
  modelVersions: z.array(version),
});
const response = z.object({
  items: z.array(model),
  metadata: z.object({nextCursor:z.union([z.string(),z.number()]).nullish()}).optional(),
});
type Model = z.infer<typeof model>;
const bases = ["Anima", "Illustrious", "NoobAI", "MOSS Image", "Krea 2"];
const count = new Intl.NumberFormat("zh-CN", { notation:"compact" });

function ModelCard({item}: {item:Model}) {
  const [index, choose] = useState(0);
  const [copied, setCopied] = useState("");
  const v = item.modelVersions[index];
  const words = v.trainedWords.map(w=>w.trim()).filter(Boolean).join(", ");
  const image = v.images.find(i => i.nsfwLevel === 1 && i.type !== "video" &&
    /^https:\/\/image\.civitai\.com\//i.test(i.url));
  const [failed, setFailed] = useState("");
  const preview = image?.url.replace(/\/width=\d+\//, "/width=320/");
  return <article className="lora-card">
    <div className="lora-cover">
      {preview && failed !== preview ?
        <img src={preview} alt={item.name} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(preview)} /> :
        <ImageIcon size={26}/>}
    </div>
    <div className="lora-info">
      <a href={`https://civitai.com/models/${item.id}?modelVersionId=${v.id}`} target="_blank" rel="noreferrer">{item.name} <ExternalLink size={13}/></a>
      <small>{item.creator?.username || "未知作者"} {item.stats && <>
        <Download size={13}/> {count.format(item.stats.downloadCount)}
        <ThumbsUp size={13}/> {count.format(item.stats.thumbsUpCount)}
      </>}</small>
      <select aria-label="LoRA 版本" value={index} onChange={e=>{choose(Number(e.target.value));setCopied("")}}>
        {item.modelVersions.map((ver,i)=><option key={ver.id} value={i}>{ver.baseModel} · {ver.name}</option>)}
      </select>
      <div className="lora-words">{words || "作者未提供触发词"}</div>
      {words && <button className="small" onClick={async()=>{
        try {await navigator.clipboard.writeText(words);setCopied("已复制")}
        catch {setCopied("请手动选择上方文字")}
      }}><Copy size={14}/>{copied || "复制触发词"}</button>}
    </div>
  </article>;
}

export function LoraSearch({name,terms,onClose}:{name:string;terms:string[];onClose:()=>void}) {
  const [query,setQuery] = useState(terms[0]);
  const [request,run] = useState({term:terms[0],base:"",cursor:""});
  const [items,setItems] = useState<Model[]>([]);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const [next,setNext] = useState("");
  useEffect(()=>{
    const abort = new AbortController();
    const {term,base,cursor} = request;
    setBusy(true);setError("");setNext("");
    if (!cursor) setItems([]);
    const url = new URL("https://civitai.com/api/v1/models");
    url.search = new URLSearchParams({types:"LORA",query:term,nsfw:"false",limit:"12"}).toString();
    if (base) url.searchParams.set("baseModels",base);
    if (cursor) url.searchParams.set("cursor",cursor);
    void (async()=>{
      try {
        const r = await kanoFetch(url,{signal:abort.signal,headers:{Accept:"application/json"}});
        if (r.status===429) throw Error("查询过于频繁，请稍后重试");
        if (r.status===403 || r.headers.get("content-type")?.includes("text/html"))
          throw Error("CivitAI 拒绝了请求或要求浏览器验证，请检查 Kano 代理或稍后重试");
        if (!r.ok) throw Error("CivitAI 请求失败（HTTP "+r.status+"）");
        const data = response.safeParse(await r.json().catch(()=>null));
        if (!data.success) throw Error("CivitAI 返回的数据无法识别");
        if (abort.signal.aborted) return;
        const models = data.data.items.filter(m=>!m.nsfw).map(m=>({...m,
          modelVersions:m.modelVersions.filter(v=>!base || v.baseModel===base)
        })).filter(m=>m.modelVersions.length);
        setItems(old=>[...old,...models.filter(m=>!old.some(o=>o.id===m.id))]);
        const token = String(data.data.metadata?.nextCursor ?? "");
        setNext(token===cursor ? "" : token);
      } catch(e) {
        if (!abort.signal.aborted) setError(e instanceof TypeError ? "无法连接 CivitAI，请检查 Kano 网络和代理设置" : (e as Error).message);
      } finally {if (!abort.signal.aborted) setBusy(false)}
    })();
    return ()=>abort.abort();
  },[request]);
  const search = (term=query,base=request.base)=>{
    if (term.trim()) run({term:term.trim(),base,cursor:""});
  };
  return <Modal wide title={"查找 LoRA · "+name} onClose={onClose} className="lora-modal">
    <div className="lora-head">
      <form onSubmit={e=>{e.preventDefault();search()}}>
        <input aria-label="LoRA 关键词" value={query} onChange={e=>setQuery(e.target.value)} placeholder="输入角色名或模型关键词"/>
        <select aria-label="筛选底模" value={request.base} onChange={e=>search(query.trim()||request.term,e.target.value)}>
          <option value="">全部底模</option>
          {bases.map(b=><option key={b} value={b}>{b === "Krea 2" ? "Krea2" : b}</option>)}
        </select>
        <button className="primary" disabled={!query.trim() || (busy && query.trim()===request.term)}><Search size={15}/>搜索</button>
      </form>
      <div><small className="muted">CivitAI · LoRA</small>
        {[...new Set(terms)].slice(0,6).map(t=><button className="small" key={t} aria-pressed={request.term===t}
          onClick={()=>{setQuery(t);search(t)}}>{t}</button>)}
      </div>
    </div>
    <div className="modal-body" key={request.term+"|"+request.base}>
      <div className="lora-results">{items.map(item=><ModelCard key={item.id} item={item}/>)}</div>
      <div className="lora-status" role="status">
        {busy ? "正在查询 CivitAI…" : error ? <>{error}<button onClick={()=>run({...request})}>重试</button></> :
          <>{!items.length && "没有匹配的模型，试试英文别名或切换底模"}
          {next && <button onClick={()=>run({...request,cursor:next})}>加载更多</button>}</>}
      </div>
    </div>
    <footer><small className="muted">点击模型名打开 CivitAI 详情页</small><button onClick={onClose}>返回角色资料</button></footer>
  </Modal>
}
