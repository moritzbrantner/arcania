// Bundle the same browser entry and wasm-bindgen adapter for file:// play.
import { basename } from "node:path";
const base = "frontend/public/engine/rune_lanes_browser";
const adapter = await Bun.file(base + ".js").text();
const bytes = Buffer.from(
  await Bun.file(base + "_bg.wasm").arrayBuffer(),
).toString("base64");
const dataModule = (source: string) =>
  "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const engine = dataModule(`import init,{Arcania} from "${dataModule(adapter)}";
export {Arcania};
export default ()=>init({module_or_path:Uint8Array.from(atob("${bytes}"),c=>c.charCodeAt(0))});`);
const result = await Bun.build({
  entrypoints: ["frontend/src/arcania/main.tsx"],
  target: "browser",
  minify: true,
  define: {
    "import.meta.env.BASE_URL": JSON.stringify("./"),
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
});
if (!result.success) {
  throw new AggregateError(result.logs);
}
const js = result.outputs.find((asset) => asset.path.endsWith(".js"));
const styles = result.outputs.find((asset) => asset.path.endsWith(".css"));
if (!js || !styles) {
  throw new Error("Missing browser bundle");
}
let css = await styles.text();
for (const image of result.outputs.filter((asset) =>
  asset.path.endsWith(".png"),
)) {
  const data = Buffer.from(await image.arrayBuffer()).toString("base64");
  css = css.replaceAll(
    "./" + basename(image.path),
    "data:image/png;base64," + data,
  );
}
if (/url\(["']?(?!data:)[./]/.test(css)) {
  throw new Error("External image reference in offline game");
}
const map = JSON.stringify({
  imports: { "./engine/rune_lanes_browser.js": engine },
});
const page = await Bun.file("frontend/arcania.html").text();
const tag = '<script type="module" src="/src/arcania/main.tsx"></script>';
if (!page.includes(tag)) {
  throw new Error("Missing Arcania entry point");
}
const script = (await js.text()).replaceAll("<\/script", "<\\/script");
await Bun.write(
  "target/Arcania.html",
  page.replace(
    tag,
    () =>
      `<style>${css}</style><script type="importmap">${map}</script><script type="module">${script}</script>`,
  ),
);
