// The agents' file tools, over MCP (table.ts): ls, read, write, edit, search, copy, move, trash. Every path is an
// address (address.ts): "<place>:~/path" (under this host's home folder, the canonical form there) or "<place>:/path"
// (anywhere on this host). A bare path, another place, or Cloud (not on hosts yet) is refused, saying what to write
// instead. Every answer gives canonical addresses. files/place.ts has the rule: the host's own folder is never reached.
// write and edit are guarded by revisions (files/edit.ts): a change is made only over the version the agent read.
import { AddressError, CLOUD_PLACE, format as formatAddress, parse, resolveHome, type Address } from "../address.ts";
import { applyEdit, checkRevision, EditError, REVISION_HELP, revisionOf } from "../files/edit.ts";
import { fsError, FsError, type Place } from "../files/place.ts";
import type { ToolTable } from "./table.ts";

const READ_LINES = 2000, LINE_MAX = 2000, READ_BYTES = 8 << 20, EDIT_MAX = 16 << 20;
const MB = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)} kB` : `${n} bytes`);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

type Res = Address & { abs: string; addr: string };

export function registerFileTools(t: ToolTable, o: { place: Place; placeName: () => string }) {
  const P = o.place;
  const me = () => o.placeName();
  const fmt = (a: Address) => formatAddress(a, P.home);
  /** An address argument, resolved to a path on this computer, or AddressError saying why not. */
  function resolve(arg: unknown, what = "path"): Res {
    if (typeof arg !== "string" || !arg.trim()) throw new AddressError(`give the ${what} as an address: ${me()}:~/… (under the home folder) or ${me()}:/… (anywhere on this host)`);
    const s = arg.trim();
    let a: Address;
    try { a = parse(s); }
    catch (e) {
      if (/bare path/.test((e as Error)?.message ?? "")) {
        const p = s.startsWith("/") || s === "~" || s.startsWith("~/") ? s : `~/${s}`;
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
  const run = (f: (a: Record<string, any>) => string | Promise<string>) => async (_chat: string, a: Record<string, any>) => {
    try { return text(await f(a)); }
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
    description: `Read a text file of this host's, with line numbers. offset (the first line, from 1) and limit (lines) read part of a long one. ${REVISION_HELP}`,
    inputSchema: { type: "object", properties: { path: ADDR, offset: { type: "integer" }, limit: { type: "integer" } }, required: ["path"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      const st = P.stat(r.abs);
      if (st.kind === "dir" || st.target === "dir") throw new FsError(`${r.addr} is a folder: use ls`, "is_a_folder");
      const rd = P.read(r.abs, 0, READ_BYTES);
      const bytes = rd.data;
      if (bytes.subarray(0, 8192).includes(0)) return `${r.addr}: a binary file, ${MB(rd.size)}.`;
      const all = Buffer.from(bytes).toString("utf8").split(/\r?\n/);
      if (all.length > 1 && all[all.length - 1] === "") all.pop();
      const first = r.lines ? r.lines[0] : Number.isSafeInteger(a.offset) && a.offset >= 1 ? a.offset : 1;
      const want = r.lines ? r.lines[1] - r.lines[0] + 1 : Number.isSafeInteger(a.limit) && a.limit >= 1 ? Math.min(a.limit, READ_LINES) : READ_LINES;
      const shown = all.slice(first - 1, first - 1 + want).map((l, i) => `${String(first + i).padStart(6)}\t${l.length > LINE_MAX ? `${l.slice(0, LINE_MAX)}… (the line goes on: ${l.length} characters)` : l}`);
      const end = first - 1 + shown.length;
      const head = `${r.addr}  (lines ${shown.length ? `${first}-${end}` : "none"} of ${all.length}${rd.more ? `; only its first ${MB(READ_BYTES)} were read` : ""})`;
      const rest = end < all.length ? `\n(more: read with offset ${end + 1})` : "";
      return `${head}\n${shown.join("\n")}${rest}${rd.more ? "" : `\n(revision ${revisionOf(bytes)}: give it as expected_revision to edit or write)`}`;
    }),
  });

  t.register({
    name: "write",
    description: `Write a whole file of this host's: a new file, or (with expected_revision) a replacement of the one you read. Missing folders are made. ${REVISION_HELP}`,
    inputSchema: { type: "object", properties: { path: ADDR, content: { type: "string" }, expected_revision: { type: "string" } }, required: ["path", "content"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      const body = Buffer.from(String(a.content), "utf8");
      let cur: { data: Uint8Array; etag: string } | null = null;
      try { const st = P.stat(r.abs); if (st.kind === "file" || st.target === "file") { const rd = P.read(r.abs, 0, EDIT_MAX); if (!rd.more) cur = rd; else throw new FsError(`${r.addr} is too big to replace this way`, "too_large"); } }
      catch (e) { if (!(e instanceof FsError && e.reason === "not_found")) throw e; }
      checkRevision(r.addr, cur ? revisionOf(cur.data) : null, a.expected_revision, { mayOverwrite: false });
      // (over the version checked, atomically: its etag; a new file: only if there's still none)
      const w = cur ? P.write(r.abs, body, { etag: cur.etag }) : P.write(r.abs, body, { create: true, parents: true });
      if ("conflict" in w) throw new EditError(`${r.addr} changed meanwhile: read it again`);
      return `Wrote ${r.addr} (${MB(body.length)}${w.created ? ", a new file" : ", replacing what was there"}). Its revision now: ${revisionOf(body)}.`;
    }),
  });

  t.register({
    name: "edit",
    description: `Change part of a text file of this host's: old_string (exact, unique, or replace_all) replaced by new_string. ${REVISION_HELP}`,
    inputSchema: { type: "object", properties: { path: ADDR, old_string: { type: "string" }, new_string: { type: "string" }, replace_all: { type: "boolean" }, expected_revision: { type: "string" } }, required: ["path", "old_string", "new_string"], additionalProperties: false },
    handler: run((a) => {
      const r = resolve(a.path);
      const rd = P.read(r.abs, 0, EDIT_MAX);
      if (rd.more) throw new FsError(`${r.addr} is too big to edit this way`, "too_large");
      // (text only: a file that isn't UTF-8, or has a NUL, would be changed in bytes the edit never named)
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(rd.data); } catch { throw new EditError(`${r.addr} isn't UTF-8 text: edit changes text files only (write replaces a whole file)`); }
      if (text.includes("\u0000")) throw new EditError(`${r.addr} is a binary file: edit changes text files only`);
      checkRevision(r.addr, revisionOf(rd.data), a.expected_revision, { mayOverwrite: true });
      const { next, n, line } = applyEdit(r.addr, text, a);
      const body = Buffer.from(next, "utf8");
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
}
