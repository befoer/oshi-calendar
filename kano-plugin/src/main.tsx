import { createRoot } from "react-dom/client";
import App from "./App";
import { loadProfiles, profiles } from "./profiles";
import { db } from "./store";
import "./style.css";
import { invokeAgent } from "./agent";

function openOutside(event: MouseEvent) {
  const a = event.target instanceof Element ? event.target.closest("a") : null;
  if (!a || a.getAttribute("href")?.startsWith("#")) return;
  event.preventDefault();
  if (a.protocol === "https:" || a.protocol === "http:")
    window.oshiHost.open(a.href);
  else if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(a.href)) {
    const image = new Image();
    image.src = a.href;
    image.style.cssText = "max-width:85vw;max-height:82vh;display:block";
    const dialog = document.createElement("dialog");
    dialog.append(image);
    dialog.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
}
if (window.oshiHost.background) {
  window.oshiHost.invoke = invokeAgent;
  window.oshiHost.unmount = () => {
    profiles.close();
    db.close();
  };
} else {
  document.addEventListener("click", openOutside);
  document.addEventListener("auxclick", openOutside);
  const root = createRoot(document.getElementById("root")!);
  let disposed = false;
  window.oshiHost.unmount = () => {
    disposed = true;
    profiles.close();
    root.unmount();
    db.close();
  };
  void loadProfiles()
    .then(() => {
      if (!disposed) root.render(<App />);
    })
    .catch(() => {
      if (!disposed)
        root.render(
          <main className="fatal">
            <h1>无法读取本机接口配置</h1>
            <button onClick={() => window.oshiHost.retry()}>重试</button>
            <button onClick={() => root.render(<App />)}>继续使用日历</button>
          </main>,
        );
    });
}
