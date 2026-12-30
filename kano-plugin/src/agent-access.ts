const key = "oshi-calendar:agent-permissions";
const defaults = { read: true, write: true, generate: false };
export type Access = typeof defaults;
export function access(): Access {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "{}");
    return {
      read: value.read ?? defaults.read,
      write: value.write ?? defaults.write,
      generate: value.generate === true,
    };
  } catch {
    return { read: false, write: false, generate: false };
  }
}
export function saveAccess(next: Access) {
  localStorage.setItem(key, JSON.stringify(next));
}
export function requireAccess(write = false, generate = false) {
  window.oshiHost.checkBridge();
  const p = access();
  if (
    p.read !== true ||
    (write && p.write !== true) ||
    (generate && !p.generate)
  )
    throw Error("权限未开启，请检查创作日历 → 设置 → AI 控制");
}
