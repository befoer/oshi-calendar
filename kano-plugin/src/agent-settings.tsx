import { useEffect, useState } from "react";
import { Activity } from "lucide-react";
import { access, saveAccess, type Access } from "./agent-access";

const options = [
  [
    "read",
    "允许 AI 查询",
    "查询日历、角色、提示词和创作记录，不提供私人备注、聊天或密钥。",
  ],
  [
    "write",
    "允许 AI 编辑",
    "可批量修改并撤销。删除、覆盖已有生日或撤销新增时会弹窗确认。",
  ],
  [
    "generate",
    "允许 AI 调用日历生图接口",
    "按任务提示词调用已配置的接口，可能产生费用。此开关仅控制日历工具。",
  ],
] as const;

export function AgentSettings() {
  const [value, setValue] = useState(access);
  const [state, setState] = useState(window.oshiHost.bridgeState);
  useEffect(() => {
    const timer = setInterval(
      () => setState(window.oshiHost.bridgeState()),
      2500,
    );
    return () => clearInterval(timer);
  }, []);
  function change(key: keyof Access, checked: boolean) {
    const next = { ...value, [key]: checked };
    if (!checked && key !== "generate") next.generate = false;
    saveAccess(next);
    setValue(next);
  }
  return (
    <section className="settings-section" id="set-agent">
      <h2>
        <Activity size={18} /> AI 控制
      </h2>
      <p className="muted">
        Kano Agent Bridge · {state}。权限仅适用于本机外部 AI
        工具。关闭日历页面后仍可使用。
      </p>
      {options.map(([key, title, description]) => (
        <div className="setting-row" key={key}>
          <div>
            <strong>{title}</strong>
            <span>{description}</span>
          </div>
          <input
            aria-label={title}
            type="checkbox"
            className="toggle"
            disabled={
              (key !== "read" && !value.read) ||
              (key === "generate" && !value.write)
            }
            checked={value[key] && (key === "read" || value.read)}
            onChange={(e) => change(key, e.target.checked)}
          />
        </div>
      ))}
      <p className="muted">
        可让已连接的助手查询近期生日、安排任务或关联图库作品。自动补资料会向资料站发送角色名和作品信息。词库和
        ComfyUI 的独立工具沿用各自的权限。
      </p>
    </section>
  );
}
