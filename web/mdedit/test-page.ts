// The page test-mdedit.mjs drives: one editor with everything on, and its row of buttons.
// @ts-ignore (no types here, and none needed)
import katex from "katex";
import { buttons } from "./buttons.ts";
import { Editor } from "./editor.ts";
import { fromHtml } from "./from-html.ts";

const files = new Map<string, any>(), box = document.getElementById("in")!;
let n = 0;
let editor: Editor | null = null;
const row = buttons(() => editor);
editor = new Editor(box, {
  names: ["sagebrush", "sagebrush-tests", "codex", "reviewer"], label: "Message", placeholder: "Message", fromHtml,
  onSelect: () => row.refresh(), onMode: () => row.refresh(),
  math(tex, display, into) { try { into.innerHTML = katex.renderToString(tex, { displayMode: display, output: "html" }); } catch { return false; } },
  file: (name) => files.get(name),
  async addFile(blob, { language, width }) {
    const pic = /^image\//.test(blob.type), name = `${pic ? "picture" : "pasted"}-${++n}.${pic ? "png" : language === "python" ? "py" : "txt"}`;
    files.set(name, { url: pic ? URL.createObjectURL(blob) : null, info: `${blob.size} B` });
    return width ? `<img src="attachment:${name}" alt="${name}" width="${width}">` : `${pic ? "!" : ""}[${name}](attachment:${name})`;
  },
});
box.append(row.el);
(globalThis as any).__me = { editor, files };
