import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Loader2,
  RefreshCw,
  Star,
  Wand2,
} from "lucide-react";
import {
  candidateTag,
  candidateFromTag,
  candidateTags,
  candidateTraits,
  lookupCharacterTags,
  loadAppearance,
  type TagLookup,
} from "./character-tags";

export type TagValue = {
  tag: string;
  traits: string;
  options?: string[];
  traitsByTag?: Record<string, string>;
};

// 旧资料的单份特征仅属于原首选 Tag，不能套用给其他服装。
const savedTraits = (value: TagValue): Record<string, string> => ({
  ...(value.tag && value.traits ? { [value.tag]: value.traits } : {}),
  ...value.traitsByTag,
});

/**
 * 角色的 Tag 与人物特征：
 * - Tag 只放角色标签本身（如 nahida \(genshin impact\)），所有复制按钮复制的就是它；
 * - 人物特征（发色、瞳色、服装…）单独保存，不随复制按钮复制。
 * 可手动填写，也可以从 Danbooru（回退 AnimaDex）自动获取。
 * `terms` 是用来搜索的名字，英文名优先；autoStart 时挂载后自动获取一次。
 */
export function TagField({
  terms,
  works = [],
  value,
  onChange,
  autoStart = false,
}: {
  terms: string[];
  works?: string[];
  value: TagValue;
  onChange: (next: TagValue) => void;
  autoStart?: boolean;
}) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">(
    autoStart ? "loading" : "idle",
  );
  const [lookup, setLookup] = useState<TagLookup | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [saveTraits, setSaveTraits] = useState(true);
  const [copyStatus, setCopyStatus] = useState("");
  const [error, setError] = useState("");
  const [traitsState, setTraitsState] = useState<
    "idle" | "loading" | "empty" | "error"
  >("idle");
  const controller = useRef<AbortController | null>(null);
  const appearanceController = useRef<AbortController | null>(null);
  const traitsEnabled = useRef(saveTraits);
  traitsEnabled.current = saveTraits;
  // 回调始终读取最新值，避免异步结果覆盖掉用户刚改的内容
  const latest = useRef(value);
  latest.current = value;
  const options = [
    ...new Set([value.tag, ...(value.options ?? [])].filter(Boolean)),
  ];
  const shownTag = selection ?? value.tag;
  const current = lookup?.candidates.find((c) => candidateTag(c) === shownTag);
  const shownTraits = savedTraits(value)[shownTag] ?? "";
  const commit = (next: TagValue) => {
    latest.current = next;
    onChange(next);
  };
  const saveTagTraits = (tag: string, traits: string) => {
    const next = latest.current;
    const traitsByTag = { ...savedTraits(next), [tag]: traits };
    commit({ ...next, traitsByTag, traits: traitsByTag[next.tag] ?? "" });
  };
  const run = async () => {
    controller.current?.abort();
    appearanceController.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setState("loading");
    setTraitsState("idle");
    setError("");
    try {
      const result = await lookupCharacterTags(terms, abort.signal, {
        works,
        preferredTag: latest.current.tag,
      });
      if (abort.signal.aborted) return;
      setLookup(result);
      setSelection(null);
      setCopyStatus("");
      setState("done");
      const tags = candidateTags(result.candidates);
      const tag = tags.includes(latest.current.tag)
        ? latest.current.tag
        : tags[0];
      const traitsByTag = savedTraits(latest.current);
      if (traitsEnabled.current) {
        for (const candidate of result.candidates) {
          if (candidate.loaded)
            traitsByTag[candidateTag(candidate)] = candidateTraits(candidate);
        }
      }
      commit({
        tag,
        options: tags,
        traits: traitsByTag[tag] ?? "",
        traitsByTag,
      });
      setTraitsState(
        Object.hasOwn(traitsByTag, tag) && !traitsByTag[tag] ? "empty" : "idle",
      );
      if (traitsEnabled.current && !Object.hasOwn(traitsByTag, tag))
        void choose(tag);
    } catch (e) {
      if (abort.signal.aborted) return;
      setState("error");
      setError(e instanceof Error ? e.message : "获取失败");
    }
  };
  useEffect(() => {
    // 开发模式下 StrictMode 会先卸载再挂载一次：清理时中止上一次请求，重新挂载时再发起
    if (autoStart && terms.some((t) => t.trim())) void run();
    else if (autoStart) setState("idle");
    return () => {
      controller.current?.abort();
      appearanceController.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const choose = async (tag: string, refresh = false) => {
    setSelection(tag === latest.current.tag ? null : tag);
    setCopyStatus("");
    appearanceController.current?.abort();
    const stored = savedTraits(latest.current);
    setTraitsState(
      Object.hasOwn(stored, tag) && !stored[tag] ? "empty" : "idle",
    );
    if (!refresh && Object.hasOwn(stored, tag)) return;
    if (!traitsEnabled.current) return;
    const candidate =
      lookup?.candidates.find((c) => candidateTag(c) === tag) ??
      candidateFromTag(tag);
    if (!candidate) return;
    const abort = new AbortController();
    appearanceController.current = abort;
    setTraitsState("loading");
    try {
      const loaded = await loadAppearance(
        refresh && !candidate.appearance.length
          ? { ...candidate, loaded: false }
          : candidate,
        abort.signal,
      );
      if (abort.signal.aborted || !traitsEnabled.current) return;
      setLookup(
        (previous) =>
          previous && {
            ...previous,
            candidates: previous.candidates.map((c) =>
              c.slug === loaded.slug ? loaded : c,
            ),
          },
      );
      const traits = candidateTraits(loaded);
      saveTagTraits(tag, traits);
      setTraitsState(traits ? "idle" : "empty");
    } catch {
      if (!abort.signal.aborted) setTraitsState("error");
    }
  };
  const editTag = (tag: string) => {
    appearanceController.current?.abort();
    setCopyStatus("");
    setTraitsState("idle");
    const nextOptions = options
      .map((option) => (option === shownTag ? tag : option))
      .filter(Boolean);
    const traitsByTag = savedTraits(value);
    if (Object.hasOwn(traitsByTag, shownTag) && tag !== shownTag) {
      traitsByTag[tag] = traitsByTag[shownTag];
      delete traitsByTag[shownTag];
    }
    if (selection === null)
      commit({ ...value, tag, options: nextOptions, traitsByTag });
    else {
      setSelection(tag);
      commit({ ...value, options: nextOptions, traitsByTag });
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shownTag);
      setCopyStatus("已复制");
    } catch {
      setCopyStatus("请手动选择 Tag 文本复制");
    }
  };
  return (
    <div className="tag-field">
      <label>
        <span className="tag-label">
          Tag
          {state === "done" && lookup && (
            <em className="tag-source">
              <CheckCircle2 size={13} />
              来自 {lookup.source}
              {options.length > 1
                ? ` · ${options.length} 个独立 Tag`
                : current
                  ? ` · ${current.count.toLocaleString()} 张`
                  : ""}
            </em>
          )}
        </span>
        <textarea
          className="prompt-text"
          aria-label="Tag"
          rows={2}
          value={shownTag}
          spellCheck={false}
          placeholder="例如：nahida \(genshin impact\)"
          onChange={(e) => editTag(e.target.value)}
        />
      </label>
      <div className="tag-tools">
        <button
          type="button"
          className="small"
          disabled={state === "loading" || !terms.some((t) => t.trim())}
          onClick={() => void run()}
        >
          {state === "loading" ? (
            <Loader2 className="spin" size={14} />
          ) : state === "idle" ? (
            <Wand2 size={14} />
          ) : (
            <RefreshCw size={14} />
          )}
          {state === "loading"
            ? "正在获取…"
            : state === "idle"
              ? "自动获取 Tag"
              : "重新获取"}
        </button>
        {options.length > 1 && (
          <select
            aria-label="切换角色 Tag"
            value={shownTag}
            disabled={state === "loading"}
            onChange={(e) => void choose(e.target.value)}
          >
            {options.map((tag) => (
              <option key={tag} value={tag}>
                {tag.replace(/\\/g, "")}
                {tag === value.tag ? " · 首选" : ""}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="small"
          disabled={!shownTag.trim()}
          onClick={() => void copy()}
        >
          <Copy size={14} />
          {copyStatus === "已复制" ? "已复制" : "复制当前 Tag"}
        </button>
        {shownTag && shownTag !== value.tag && (
          <button
            type="button"
            className="small"
            onClick={() => {
              const traitsByTag = savedTraits(value);
              commit({
                ...value,
                tag: shownTag,
                options,
                traitsByTag,
                traits: traitsByTag[shownTag] ?? "",
              });
              setSelection(null);
            }}
          >
            <Star size={14} />
            设为首选
          </button>
        )}
        {(lookup || options.length > 1) && (
          <label className="check-label tag-appearance">
            <input
              type="checkbox"
              checked={saveTraits}
              onChange={(e) => {
                setSaveTraits(e.target.checked);
                traitsEnabled.current = e.target.checked;
                if (e.target.checked) void choose(shownTag, true);
                else {
                  appearanceController.current?.abort();
                  setTraitsState("idle");
                  saveTagTraits(shownTag, "");
                }
              }}
            />
            同时保存人物特征
          </label>
        )}
      </div>
      {options.length > 1 && (
        <small className="muted">
          Tag 分别保存，每次只复制当前一项；其他页面使用已保存的首选 Tag。
        </small>
      )}
      {copyStatus && copyStatus !== "已复制" && (
        <small role="status">{copyStatus}</small>
      )}
      <label>
        <span className="tag-label">
          人物特征
          <small>随当前 Tag 切换并分别保存，不随「复制 Tag」复制</small>
        </span>
        <textarea
          className="prompt-text"
          aria-label="人物特征"
          rows={2}
          value={shownTraits}
          spellCheck={false}
          placeholder="例如：green eyes, white hair, pointy ears"
          onChange={(e) => {
            appearanceController.current?.abort();
            setTraitsState("idle");
            saveTagTraits(shownTag, e.target.value);
          }}
        />
      </label>
      {traitsState === "loading" && (
        <small className="muted" role="status">
          正在获取当前 Tag 的人物特征…
        </small>
      )}
      {(traitsState === "empty" || traitsState === "error") && (
        <div className="tag-tools">
          <small className="muted" role="status">
            {traitsState === "empty"
              ? "当前 Tag 暂无人物特征，可手动填写。"
              : "当前 Tag 的人物特征获取失败，可重试或手动填写。"}
          </small>
          <button
            type="button"
            className="small"
            onClick={() => void choose(shownTag, true)}
          >
            重试获取特征
          </button>
        </div>
      )}
      {state === "error" && (
        <p className="tag-error">
          <AlertCircle size={14} />
          未能自动获取：{error}。可以手动填写 Tag。
        </p>
      )}
    </div>
  );
}
