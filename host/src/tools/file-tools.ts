// The agents' file tools, over MCP (table.ts): ls, read, write, edit, search, copy, move, trash. Every path is an
// address (address.ts): "<place>:~/path" (under this host's home folder, the canonical form there) or "<place>:/path"
// (anywhere on this host). A whole path ("/home/me/x.py", as the note of what's open beside the chat gives it) is this
// host's too; a relative one, another place, or Cloud (not on hosts yet) is refused, saying what to write instead.
// A notebook is read and changed as Markdown text, never its JSON (agents/openmodel/notebook-text.ts), as in the page.
// Every answer gives canonical addresses. files/place.ts has the rule: the host's own folder is never reached.
// write and edit are guarded by revisions (files/edit.ts): a change is made only over the version the agent read.
import { AddressError, CLOUD_PLACE, format as formatAddress, link as linkAddress, parse, resolveHome, type Address } from "../address.ts";
import { applyEdit, checkRevision, EditError, REVISION_HELP, revisionOf } from "../files/edit.ts";
import { fsError, FsError, type Place } from "../files/place.ts";
import { notebookEdited, notebookForm, notebookJson, notebookText, notebookWritten } from "../agents/openmodel/notebook-text.ts";
import { createHash } from "node:crypto";
import type { ToolResult, ToolTable } from "./table.ts";
import { notByWrite } from "./whiteboard-tools.ts";

const READ_LINES = 2000, LINE_MAX = 2000, EDIT_MAX = 16 << 20;
/** A read's text, at most this many characters (under the tool table's result cap, with room for its notes). */
const READ_BUDGET = 56_000;
/** A file is read in slices of this size; a revision is given for files up to REV_MAX bytes (hashed whole). */
const SLICE = 1 << 20, REV_MAX = 256 << 20;
const MB = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)} kB` : `${n} bytes`);
/** `s`'s first `n` UTF-16 units, never ending in half a character (a high surrogate dropped). */
const cutAt = (s: string, n: number) => { const c = s.charCodeAt(n - 1); return c >= 0xd800 && c <= 0xdbff ? s.slice(0, n - 1) : s.slice(0, n); };
const isNotebook = (p: string) => /\.ipynb$/i.test(p), nameOf = (p: string) => p.split("/").pop()!;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

type Res = Address & { abs: string; addr: string };

export function registerFileTools(t: ToolTable, o: { place: Place; placeName: () => string }) {
  const P = o.place;
  const me = () => o.placeName();
  /** An address as written: place:~/… or place:/…; a name that would read back as something else (one ending in
   *  ":12", or with spaces at an end) as its sb:// link, which reads back exactly. */
  const fmt = (a: Address) => {
    const name = a.path.split("/").pop() ?? "";
    if (!a.lines && (/:\d+(-\d+)?$/.test(a.path) || /^\s|\s$/.test(name) || /^\s|\s$/.test(a.path))) return linkAddress(a, P.home);
    return formatAddress(a, P.home);
  };
  /** An address argument, resolved to a path on this computer, or AddressError saying why not. */
  function resolve(arg: unknown, what = "path"): Res {
    if (typeof arg !== "string" || !arg.trim()) throw new AddressError(`give the ${what} as an address: ${me()}:~/… (under the home folder) or ${me()}:/… (anywhere on this host)`);
    // (a whole path: the file of just that name)
    if (arg.startsWith("/")) { const r = resolveHome({ place: me(), path: arg }, P.home); return { ...r, abs: r.path, addr: fmt({ place: r.place, path: r.path }) }; }
    const s = arg.trim();
    let a: Address;
    try { a = parse(s); }
    catch (e) {
      if (/bare path/.test((e as Error)?.message ?? "")) {
        const p = s === "~" || s.startsWith("~/") ? s : `~/${s}`;
        throw new AddressError(`"${s.slice(0, 200)}" is a bare path: give its place, ${me()}:${p}`);
      }
      throw e;
    }
    if (a.place === CLOUD_PLACE) throw new AddressError(`${s.slice(0, 200)}: the Cloud drive isn't reachable from this host's tools yet; work on ${me()}:~/…`);
    if (a.place !== me()) throw new AddressError(`${a.place}: isn't this host (this host is ${me()}); another computer's files are off. Work on ${me()}:~/… or ${me()}:/…`);
    const r = resolveHome(a, P.home);
    return { ...r, abs: r.path, addr: fmt({ place: r.place, path: r.path }) };
  }
  const text = (s: string, isError = false) => (isError ? { text: s, isError: true } : { text: s });
  /** Run a tool body: an address, revision or file refusal as the agent's plain error, never a throw. */
  const run = (f: (a: Record<string, any>, chat: string) => string | ToolResult | Promise<string | ToolResult>) => async (chat: string, a: Record<string, any>) => {
    try { const r = await f(a, chat); return typeof r === "string" ? text(r) : r; }
    catch (e) { if (e instanceof AddressError || e instanceof EditError) return text(e.message, true); if (e instanceof FsError || (e as any)?.code) return text(fsError(e).message, true); throw e; }
  };
  const ADDR = { type: "string", description: `an address: ${"<host>"}:~/path (under the home folder) or ${"<host>"}:/path` };

  t.register({
    name: "ls",
    description: "List a folder of this host's (folders end with /).",
    inputSchema: { type: "object", properties: { path: ADDR }, required: ["path"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      const l = P.list(r.abs);
      const rows = l.entries.map((e) => (e.kind === "dir" ? `${e.name}/` : e.kind === "link" ? `${e.name}${e.target === "dir" ? "/" : ""} (link)` : `${e.name}  ${MB(e.size)}`));
      return `${r.addr}  (${l.entries.length} ${l.entries.length === 1 ? "entry" : "entries"}${l.truncated ? ", the first 5000" : ""})\n${rows.join("\n")}`;
    }),
  });

  t.register({
    name: "read",
    description: `Read a text file of this host's, with line numbers. offset (the first line, from 1) and limit (lines) read part of a long one; a long answer is cut at a line and says where to go on. A notebook (.ipynb) is given as Markdown text, its code cells \`\`\`{code-cell} fences, never its JSON. ${REVISION_HELP}`,
    inputSchema: { type: "object", properties: { path: ADDR, offset: { type: "integer" }, limit: { type: "integer" } }, required: ["path"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      const st = P.stat(r.abs);
      if (st.kind === "dir" || st.target === "dir") throw new FsError(`${r.addr} is a folder: use ls`, "is_a_folder");
      const first = r.lines ? r.lines[0] : Number.isSafeInteger(a.offset) && a.offset >= 1 ? a.offset : 1;
      const want = r.lines ? r.lines[1] - r.lines[0] + 1 : Number.isSafeInteger(a.limit) && a.limit >= 1 ? Math.min(a.limit, READ_LINES) : READ_LINES;
      // (the file read in slices, from the start: every line counted, the lines asked for kept until the answer's
      //  budget is used, and the whole file hashed for its revision)
      const hash = createHash("sha256");
      // (the answer's notes (the address twice at most, the lines, where to go on, the revision) come out of the
      //  budget first, so a long address never pushes the revision past the cap)
      const budget = Math.max(4000, READ_BUDGET - 2 * r.addr.length - 400);
      let off = 0, line = 1, size = st.size, binary = false, pending = Buffer.alloc(0), used = 0, cut = false;
      const out: string[] = [];
      let lastShown = first - 1, etag0: string | null = null;
      const take = (buf: Buffer, final: boolean) => {
        let start = 0;
        for (;;) {
          const nl = buf.indexOf(10, start);
          if (nl < 0) { if (final && start < buf.length) emit(buf.subarray(start)); break; }
          emit(buf.subarray(start, nl)); start = nl + 1;
        }
        return buf.subarray(start);
      };
      const emit = (b: Buffer) => {
        if (line >= first && line < first + want && !cut) {
          let l = b.toString("utf8"); if (l.endsWith("\r")) l = l.slice(0, -1);
          const text = `${String(line).padStart(6)}\t${l.length > LINE_MAX ? `${cutAt(l, LINE_MAX)}… (the line goes on: ${l.length} characters)` : l}`;
          if (used + text.length + 1 > budget && out.length) cut = true;
          else { out.push(text); used += text.length + 1; lastShown = line; }
        }
        line++;
      };
      // (a notebook: the lines of its Markdown text, with the revision of the file)
      const nb = isNotebook(r.abs) && size <= EDIT_MAX ? P.read(r.abs, 0, EDIT_MAX) : null, form = nb && !nb.more ? notebookForm(nameOf(r.abs), Buffer.from(nb.data).toString("utf8")) : null;
      if (form !== null) { hash.update(nb!.data); off = size = nb!.size; pending = take(Buffer.from(form, "utf8"), true); }
      else for (;;) {
        const rd = P.read(r.abs, off, SLICE);
        if (etag0 === null) { etag0 = rd.etag; size = rd.size; }
        else if (rd.etag !== etag0) throw new EditError(`${r.addr} changed while it was being read: read it again`);
        if (off === 0 && rd.data.subarray(0, 8192).includes(0)) { binary = true; break; }
        if (off < REV_MAX) hash.update(rd.data);
        const buf = pending.length ? Buffer.concat([pending, Buffer.from(rd.data)]) : Buffer.from(rd.data);
        off += rd.data.length;
        const last = !rd.more || !rd.data.length;
        pending = take(buf, last);
        if (last) break;
        if (off >= REV_MAX && line >= first + want) break;
      }
      if (binary) return `${r.addr}: a binary file, ${MB(size)}.`;
      const total = off >= size ? line - 1 : null;
      const lines = line - 1;
      const head = `${r.addr}  (lines ${out.length ? `${first}-${lastShown}` : "none"} of ${total !== null ? lines : `at least ${lines}`})`;
      const more = lastShown < (total ?? Infinity) && (cut || lastShown >= first + want - 1 || total === null) ? `\n(more: read with offset ${lastShown + 1})` : "";
      const rev = size <= REV_MAX ? `\n(revision sha256:${hash.digest("hex").slice(0, 16)}: give it as expected_revision to edit or write)` : `\n(no revision: the file is over ${MB(REV_MAX)}; it can't be edited this way)`;
      return `${head}\n${out.join("\n")}${more}${rev}`;
    }),
  });

  t.register({
    name: "write",
    description: `Write a whole file of this host's: a new file, or (with expected_revision) a replacement of the one you read. Missing folders are made. A notebook (.ipynb) is written as its Markdown text, as read gives it. ${REVISION_HELP}`,
    inputSchema: { type: "object", properties: { path: ADDR, content: { type: "string" }, expected_revision: { type: "string" } }, required: ["path", "content"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      let cur: { data: Uint8Array; etag: string } | null = null;
      try { const st = P.stat(r.abs); if (st.kind === "file" || st.target === "file") { const rd = P.read(r.abs, 0, EDIT_MAX); if (!rd.more) cur = rd; else throw new FsError(`${r.addr} is too big to replace this way`, "too_large"); } }
      catch (e) { if (!(e instanceof FsError && e.reason === "not_found")) throw e; }
      checkRevision(r.addr, cur ? revisionOf(cur.data) : null, a.expected_revision, { mayOverwrite: false });
      let whole = String(a.content);
      const why = notByWrite(r.abs, r.addr, cur?.data ?? null, whole);
      if (why) throw new EditError(why);
      if (isNotebook(r.abs)) {
        const w = notebookWritten(nameOf(r.abs), whole, cur ? Buffer.from(cur.data).toString("utf8") : null);
        if ("why" in w) throw new EditError(`${r.addr}: ${w.why}`);
        whole = w.text;
      }
      const body = Buffer.from(whole, "utf8");
      // (over the version checked, atomically: its etag; a new file: only if there's still none)
      const w = cur ? P.write(r.abs, body, { etag: cur.etag }) : P.write(r.abs, body, { create: true, parents: true });
      if ("conflict" in w) throw new EditError(`${r.addr} changed meanwhile: read it again`);
      return `Wrote ${r.addr} (${MB(body.length)}${w.created ? ", a new file" : ", replacing what was there"}). Its revision now: ${revisionOf(body)}.`;
    }),
  });

  t.register({
    name: "edit",
    description: `Change part of a text file of this host's you have read: old_string (exact, unique, or replace_all) replaced by new_string, only over the revision read (expected_revision, required). A notebook is edited in its Markdown text, as read gives it. ${REVISION_HELP}`,
    inputSchema: { type: "object", properties: { path: ADDR, old_string: { type: "string" }, new_string: { type: "string" }, replace_all: { type: "boolean" }, expected_revision: { type: "string" } }, required: ["path", "old_string", "new_string", "expected_revision"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      const rd = P.read(r.abs, 0, EDIT_MAX);
      if (rd.more) throw new FsError(`${r.addr} is too big to edit this way`, "too_large");
      // (text only: a file that isn't UTF-8, or has a NUL, would be changed in bytes the edit never named)
      let text: string;
      // (a byte order mark kept as it is: it's part of the text, and written back)
      try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(rd.data); } catch { throw new EditError(`${r.addr} isn't UTF-8 text: edit changes text files only (write replaces a whole file)`); }
      if (text.includes("\u0000")) throw new EditError(`${r.addr} is a binary file: edit changes text files only`);
      checkRevision(r.addr, revisionOf(rd.data), a.expected_revision, { mayOverwrite: true, required: true });
      const not = notByWrite(r.abs, r.addr, text, null);
      if (not) throw new EditError(not);
      const form = isNotebook(r.abs) ? notebookForm(nameOf(r.abs), text) : null;
      const { next, n, line } = applyEdit(r.addr, form ?? text, a);
      let whole = next;
      if (form !== null) {
        const from = String(a.old_string), at: number[] = [];
        for (let i = form.indexOf(from); i >= 0; i = form.indexOf(from, i + from.length)) at.push(i);
        const w = notebookEdited(nameOf(r.abs), text, form, at, from, String(a.new_string));
        if ("why" in w) throw new EditError(`${r.addr}: ${w.why}`);
        whole = w.text;
      } else if (isNotebook(r.abs) && notebookText(nameOf(r.abs), text) !== null) { const why = notebookJson(nameOf(r.abs), next); if (why) throw new EditError(`${r.addr}: after that edit the notebook ${why}: nothing changed`); }
      const body = Buffer.from(whole, "utf8");
      const w = P.write(r.abs, body, { etag: rd.etag });
      if ("conflict" in w) throw new EditError(`${r.addr} changed while it was being edited: read it again`);
      return `Edited ${fmt({ place: r.place, path: r.path, lines: [line, line] })} (${plural(n, "replacement")}). Its revision now: ${revisionOf(body)}.`;
    }),
  });

  t.register({
    name: "search",
    description: "Find files and folders of this host's by name (all the words, any case), under path (default: the home folder); 8 folders deep, not in node_modules or .git.",
    inputSchema: { type: "object", properties: { query: { type: "string" }, path: ADDR }, required: ["query"], additionalProperties: false },
    handler: run(async (a) => {
      const r = a.path === undefined ? resolve(`${me()}:~`) : resolve(a.path);
      const s = await P.search(a.query, r.abs, { max: 100 });
      if (!s.results.length) return `No names under ${r.addr} match "${String(a.query).slice(0, 100)}".`;
      return `${s.results.length}${s.truncated ? "+" : ""} under ${r.addr}:\n${s.results.map((x) => fmt({ place: me(), path: x.path }) + (x.kind === "dir" ? "/" : "")).join("\n")}`;
    }),
  });

  t.register({
    name: "copy",
    description: "Copy a file or folder of this host's to a new name (never over anything).",
    inputSchema: { type: "object", properties: { from: ADDR, to: ADDR }, required: ["from", "to"], additionalProperties: false },
    handler: run(async (a) => {
      const f = resolve(a.from, "from"), d = resolve(a.to, "to");
      const r = await P.copy(f.abs, d.abs);
      return `Copied ${plural(r.files, "file")}, ${MB(r.bytes)}: ${f.addr} → ${d.addr}.`;
    }),
  });

  t.register({
    name: "move",
    description: "Move or rename a file or folder of this host's (never over anything; never the home folder or the root).",
    inputSchema: { type: "object", properties: { from: ADDR, to: ADDR }, required: ["from", "to"], additionalProperties: false },
    handler: run((a) => {
      const f = resolve(a.from, "from"), d = resolve(a.to, "to");
      P.rename(f.abs, d.abs);
      return `Moved ${f.addr} → ${d.addr}.`;
    }),
  });

  t.register({
    name: "trash",
    description: "Move a file or folder of this host's to its Trash (the person can restore it from Files).",
    inputSchema: { type: "object", properties: { path: ADDR }, required: ["path"], additionalProperties: false },
    handler: run(async (a) => {
      const r = resolve(a.path);
      const it = await P.trash(r.abs);
      return `Moved ${r.addr} to ${me()}'s Trash (as ${it.id}; the person can restore it from the Trash in Files).`;
    }),
  });
  return { resolve, fmt, answer: run };
}
