// A file shown beside a conversation: the event that says which one, for a file its agent wrote (claude.ts) or opened for
// the person (tools/check-tools.ts). One in the host's working folder is named within it, any other by its whole path
// (`file`); a notebook is shown as one, read from the host by the page, never as its JSON.
import { statSync } from "node:fs";
import { basename, relative, sep } from "node:path";
import { regularBytes } from "../files/regular.ts";

/** Its text goes with the event up to this size. */
export const SHOWN_MAX = 256 << 10;
const LANGS: Record<string, string> = { py: "python", sage: "python", m: "matlab", mag: "magma", js: "javascript", ts: "typescript", tex: "latex", json: "json", sh: "bash", r: "r", rs: "rust", c: "c", cpp: "cpp", go: "go", html: "html", css: "css", toml: "toml", yaml: "yaml", yml: "yaml" };

/** `abs`: a file's path, `root`: the host's working folder, both real. `text` false: its text isn't sent (the page reads
 *  the file from the host). Null: nothing to show (no file, or its text is too long to send). */
export function shownFile(abs: string, root: string, text = true): Record<string, unknown> | null {
  const rel = "/" + relative(root, abs).split(sep).join("/"), title = basename(abs), ext = (/\.([A-Za-z0-9]+)$/.exec(abs)?.[1] ?? "").toLowerCase();
  const at = abs.startsWith(root === sep ? sep : root + sep) ? { id: `host:${rel}`, title, path: rel } : { id: `host:${abs}`, title, file: abs };
  try {
    if (ext === "ipynb") return { type: "artifact", ...at, kind: "notebook", body: "" };
    const st = statSync(abs);
    if (!st.isFile()) return null;
    const body = text ? regularBytes(abs, SHOWN_MAX)?.toString("utf8") : "";
    if (body === undefined) return null;
    if (ext === "md" || ext === "markdown") return { type: "artifact", ...at, kind: "markdown", body };
    return { type: "artifact", ...at, kind: "code", body, ...(LANGS[ext] ? { lang: LANGS[ext] } : {}) };
  } catch { return null; }
}
