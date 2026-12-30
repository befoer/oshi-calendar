// Register even when the sidebar has never opened. The background instance
// shares IndexedDB and the same bundled code, but never mounts the app or chat.
function connectAgent(api, keys, request) {
  const definitions = __TOOLS__;
  let service,
    registrations = [],
    frame,
    loading,
    cancel,
    disposed = false;
  let writing = false;
  function state() {
    if (disposed || !service) return "未连接";
    if (api.meta.isRemoteServer()) return "仅限本机工作区";
    const status = service.getStatus();
    return status.paused
      ? "已暂停"
      : status.bridgeConnected
        ? "已连接"
        : "未连接";
  }
  function checkBridge() {
    const status = state();
    if (status !== "已连接") throw Error("Agent Bridge " + status);
  }
  function release() {
    service = undefined;
    for (const item of registrations.splice(0)) {
      try {
        item.dispose();
      } catch {}
    }
    cancel?.();
    cancel = undefined;
    frame?.contentWindow?.oshiHost?.unmount?.();
    frame?.remove();
    frame = loading = undefined;
  }
  function background() {
    if (loading && frame?.isConnected) return loading;
    cancel?.();
    const el = (frame = document.createElement("iframe"));
    el.hidden = true;
    el.title = "创作日历 AI 控制";
    el.srcdoc =
      '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
    loading = new Promise((resolve, reject) => {
      let url;
      const cleanup = () => {
        el.onload = null;
        if (url) URL.revokeObjectURL(url);
        clearTimeout(timer);
      };
      cancel = () => {
        cleanup();
        reject(Error("日历桥接已断开"));
      };
      const fail = () => {
        cleanup();
        el.remove();
        reject(Error("无法加载日历控制模块"));
      };
      const timer = setTimeout(fail, 15000);
      el.onload = () => {
        const host = (el.contentWindow.oshiHost = {
          background: true,
          keys,
          request,
          checkBridge() {
            if (frame !== el || !el.isConnected) throw Error("日历控制已断开");
            checkBridge();
          },
          confirm: (message) => api.ui.confirm(message),
        });
        const script = el.contentDocument.createElement("script");
        script.src = url = URL.createObjectURL(
          new Blob([code], { type: "text/javascript" }),
        );
        script.onerror = fail;
        script.onload = () => {
          if (!host.invoke) return fail();
          cleanup();
          resolve(host);
        };
        el.contentDocument.body.append(script);
      };
      document.body.append(el);
    });
    return loading;
  }
  const watch = api.services?.watch?.(
    { id: "kano:agent-bridge" },
    (providers) => {
      release();
      if (!providers.length || disposed) return;
      const provider = (service = providers[0]);
      for (const def of definitions) {
        registrations.push(
          provider.registerTool(def, async (args) => {
            if (provider !== service) throw Error("请重新连接 Agent Bridge");
            checkBridge();
            if (def.mutating && writing)
              throw Error("另一项日历操作正在进行，请稍后重试");
            if (def.mutating) writing = true;
            try {
              const host = await background();
              const result = await host.invoke(
                def.name.slice(9),
                JSON.stringify(args ?? {}),
              );
              return JSON.parse(result);
            } catch (err) {
              throw Error(err?.message || "日历操作失败");
            } finally {
              if (def.mutating) writing = false;
            }
          }),
        );
      }
    },
  );
  return {
    state,
    dispose() {
      disposed = true;
      watch?.dispose?.();
      release();
    },
  };
}
