import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const meta = JSON.parse(readFileSync("plugin.json", "utf8"));
if (pkg.version !== meta.version) throw Error("插件版本不一致");
const { outputFiles } = await build({
  entryPoints: ["src/main.tsx"],
  loader: { ".jpg": "dataurl", ".png": "dataurl", ".webp": "dataurl" },
  bundle: true,
  write: false,
  outfile: "calendar.js",
  target: "chrome120",
  format: "iife",
  minify: true,
  charset: "utf8",
  legalComments: "inline",
  define: {
    "process.env.NODE_ENV": '"production"',
    __APP_BUILD__: JSON.stringify("Kano · " + meta.version),
  },
});
const content = (ext) =>
  JSON.stringify(outputFiles.find((f) => f.path.endsWith(ext)).text);
// Generate the bridge contract from the same strict validators used at runtime.
const schema = await build({
  entryPoints: ["src/agent-schema.ts"],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  target: "node22",
});
const { definitions } = await import(
  "data:text/javascript;base64," +
    Buffer.from(schema.outputFiles[0].contents).toString("base64")
);
const bridge = readFileSync("bridge.js", "utf8").replace("__TOOLS__", () =>
  JSON.stringify(definitions()),
);
const entry = readFileSync("entry.js", "utf8")
  .replace("/* bridge */", () => bridge)
  .replace("__BUNDLE__", () => content(".js"))
  .replace("__STYLES__", () => content(".css"));
mkdirSync("dist", { recursive: true });
writeFileSync("dist/entry.js", entry);
const licenses = [];
for (const name of [...Object.keys(pkg.devDependencies), "scheduler"]) {
  if (/^(@types|typescript|esbuild|playwright)/.test(name)) continue;
  const dir = "node_modules/" + name + "/";
  const { license, version } = JSON.parse(
    readFileSync(dir + "package.json", "utf8"),
  );
  const text = ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENSE.MIT"]
    .map((f) => {
      try {
        return readFileSync(dir + f, "utf8");
      } catch {}
    })
    .find(Boolean);
  licenses.push(name + " " + version + " · " + license + "\n" + (text || ""));
}
writeFileSync("dist/NOTICE.txt", licenses.join("\n\n"));
