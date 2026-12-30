import { h, ref, onMounted, onActivated, onDeactivated, onBeforeUnmount } from "vue";

// Own browsing context for React's document, focus, shortcuts, modals and theme.
// No server, remote navigation or global stylesheet in the Kano renderer.
const code = __BUNDLE__;
const css = __STYLES__;

// The calendar lives in an iframe. Only forward the Kano palette it consumes.
// Scope the live values to the host mode so a manual light/dark choice still works.
const palette = new Set(css.match(/--kano-[a-z-]+/g));
function connectTheme(frame, doc) {
  const root = doc.documentElement;
  const colors = doc.createElement("style");
  doc.head.append(colors);
  function sync() {
    const computed = getComputedStyle(frame);
    if (!computed.getPropertyValue("--kano-surface-workspace").trim()) return;
    const mode = frame.closest(".dark") ? "dark" : "light";
    const sheet = colors.sheet;
    if (sheet.cssRules.length) sheet.deleteRule(0);
    const rule =
      sheet.cssRules[sheet.insertRule(':root[data-theme="' + mode + '"] {}')];
    for (const name of palette) {
      const value = computed.getPropertyValue(name).trim();
      if (value) rule.style.setProperty(name, value);
    }
    if (root.dataset.kanoMode !== mode) {
      root.dataset.kanoMode = mode;
      if (!root.dataset.theme) root.dataset.theme = mode;
      doc.defaultView.dispatchEvent(new Event("kano-theme-changed"));
    }
  }
  sync();
  const observer = new MutationObserver(sync);
  for (let el = frame.parentElement; el; el = el.parentElement) {
    observer.observe(el, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
  }
  return () => observer.disconnect();
}

/* bridge */
export default {
  activate(api) {
    const sessions = new Set();
    const keys = new Map();
    let view,
      disposed = false;
    async function request(url, method, headers, body) {
      if (disposed) throw Error("插件已卸载");
      if (api.meta.isRemoteServer())
        throw Error("请切换到本机工作区后使用联网功能");
      const target = new URL(url);
      if (
        !["http:", "https:"].includes(target.protocol) ||
        target.username ||
        target.password
      )
        throw Error("无效的接口地址");
      const opts = {
        headers,
        no_redirect: true,
        timeout: method === "POST" ? 300 : 30,
      };
      if (method === "GET") return api.http.get(target.href, opts);
      if (method === "POST")
        return api.http.postJson(target.href, JSON.parse(body), opts);
      throw Error("不支持此请求方式");
    }
    const agent = connectAgent(api, keys, request);
    const component = {
      name: "KanoOshiCalendar",
      setup() {
        const container = ref(null);
        let frame, host, scriptUrl, disconnectTheme;
        let active = true;
        let visible = false;
        let visibilityObserver;
        function syncMotion() {
          frame?.contentDocument?.documentElement?.toggleAttribute(
            "data-paused", !active || !visible || document.hidden,
          );
        }
        function releaseURL() {
          if (scriptUrl) URL.revokeObjectURL(scriptUrl);
          scriptUrl = null;
        }
        function stop() {
          sessions.delete(stop);
          visibilityObserver?.disconnect();
          document.removeEventListener("visibilitychange", syncMotion);
          visible = false;
          disconnectTheme?.();
          disconnectTheme = null;
          releaseURL();
          try {
            host?.unmount?.();
          } finally {
            host = null;
            if (frame) {
              frame.onload = null;
              frame.remove();
              frame = null;
            }
          }
        }
        function fail(message) {
          stop();
          if (!container.value || disposed) return;
          const notice = document.createElement("p");
          notice.style.cssText = "padding:30px;white-space:pre-wrap";
          notice.textContent = "推日加载失败 · " + message + "  ";
          const retry = document.createElement("button");
          retry.textContent = "重新加载";
          retry.onclick = start;
          notice.append(retry);
          container.value.replaceChildren(notice);
        }
        function start() {
          if (disposed || !container.value?.isConnected) return;
          if (
            frame?.contentWindow &&
            (!host || frame.contentWindow.oshiHost === host)
          )
            return;
          stop();
          sessions.add(stop);
          frame = document.createElement("iframe");
          frame.title = "推日 · 创作日历";
          frame.style.cssText =
            "display:block;width:100%;height:100%;border:none;position:absolute;inset:0";
          frame.srcdoc =
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body><div id="root">正在打开推日…</div></body></html>';
          frame.onload = () => {
            const doc = frame?.contentDocument;
            if (!doc?.getElementById("root") || disposed) return;
            const style = doc.createElement("style");
            style.textContent = css;
            doc.head.append(style);
            syncMotion();
            disconnectTheme?.();
            disconnectTheme = connectTheme(frame, doc);
            host = {
              keys,
              bridgeState: agent.state,
              request,
              get view() {
                return view;
              },
              set view(next) {
                view = next;
              },
              open(url) {
                if (/^https?:\/\//i.test(url))
                  api.shell
                    .openExternal(url)
                    .catch(() => api.ui.toast.error("无法打开链接"));
              },
              download: (name, data, type) =>
                api.ui.downloadTextFile(name, data, type),
              retry: () => {
                stop();
                start();
              },
            };
            frame.contentWindow.oshiHost = host;
            const script = doc.createElement("script");
            script.src = scriptUrl = URL.createObjectURL(
              new Blob([code], { type: "text/javascript" }),
            );
            script.onload = () => {
              releaseURL();
              if (!host?.unmount) fail("日历初始化失败");
            };
            script.onerror = () => fail("无法载入本地脚本");
            doc.body.append(script);
          };
          container.value.replaceChildren(frame);
          document.addEventListener("visibilitychange", syncMotion);
          visibilityObserver = new IntersectionObserver(([entry]) => {
            if (entry.target !== frame) return;
            visible = entry.isIntersecting;
            syncMotion();
          });
          visibilityObserver.observe(frame);
        }
        onMounted(start);
        onActivated(() => {
          active = true;
          start();
          syncMotion();
        });
        onDeactivated(() => {
          active = false;
          syncMotion();
        });
        onBeforeUnmount(stop);
        return () =>
          h("div", {
            ref: container,
            style: {
              width: "100%",
              height: "100%",
              minHeight: "360px",
              position: "relative",
            },
          });
      },
    };
    api.contribute.page({
      id: "calendar",
      label: "创作日历",
      icon: "i-lucide-calendar-days",
      entry: "sidebar",
      component,
    });
    api.onDispose(() => {
      disposed = true;
      agent.dispose();
      for (const stop of sessions) stop();
      keys.clear();
    });
  },
};
