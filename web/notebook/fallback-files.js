// One run, one notebook folder. Only relative names and bytes cross the port. Keep the
// destination, permission check and overwrite preconditions here, in the page.
import { PROJECT_BOUNDS } from "../project/project-port.ts";
import { normPath, parentOf, join, within, TRASH, MAX_PATH } from "../workspace/paths.ts";

function pathIn(folder, name) {
  if (typeof name !== "string" || !name || name.length > MAX_PATH || name.includes("\\") || name.includes(":") ||
      name.split("/").some((s) => !s || s.startsWith(".")) || /\.(ipynb|board\.json)$/i.test(name))
    throw new Error("Expected a relative data file path in the notebook folder");
  const path = join(folder, name);
  if (normPath(path) !== path || within(path, TRASH)) throw new Error("Invalid project file path");
  return path;
}

// Exclude entries that cannot be represented in a snapshot before
// validating paths. The page still rejects such names in a save batch.
function excluded(path) {
  return within(path, TRASH) || path.includes(":") || path.includes("\\") ||
    path.split("/").some((s) => s.startsWith(".")) || /\.(ipynb|board\.json)$/i.test(path);
}

// FileSync lists one directory at a time. Check the notebook folder's ancestors too.
// The service enforces project confinement on each operation, including races with a move.
async function* projectEntries(project, folder, live) {
  let dir = "";
  for (const name of folder.slice(1).split("/").filter(Boolean)) {
    if (!live()) throw new Error("Notebook closed");
    const e = (await project.list(dir)).find((x) => x.name === name);
    if (!e?.isDir || e.isSymlink) throw new Error("Expected a notebook folder without symbolic links");
    dir = dir ? dir + "/" + name : name;
  }
  const queue = [folder];
  for (const parent of queue) {
    if (!live()) throw new Error("Notebook closed");
    for (const e of await project.list(parent.slice(1))) {
      if (e.isSymlink || e.name.includes("/") || excluded(join(parent, e.name))) continue;
      const path = pathIn(parent, e.name);
      yield { path, kind: e.isDir ? "folder" : "file", size: e.size };
      if (e.isDir) queue.push(path);
    }
  }
}

export async function fallbackFiles({ workspace, project, owner, live, allowed, wrote }) {
  const book = String(owner).startsWith("cocalc:") ? "/" + owner.slice("cocalc:".length).replace(/^\/+/, "") : await workspace.pathOf("notebook", owner);
  const folder = book ? parentOf(normPath(book)) : "/";
  if (folder !== "/") pathIn("/", folder.slice(1));
  const prefix = folder === "/" ? "/" : folder + "/";
  const files = [], dirs = new Set(), bases = new Map();
  // One port message gets the native project port's single-transfer budget.
  const { fileBytes: budget, entries: count } = PROJECT_BOUNDS;
  let room = budget;
  function check(name, size) {
    if (size > room) throw new Error(`${name}: fallback files exceed the ${budget / 2 ** 20} MiB notebook folder limit`);
  }
  const entries = project ? projectEntries(project, folder, live) : await workspace.list(folder, { recursive: true });
  for await (const e of entries) {
    if (!live()) throw new Error("Notebook closed");
    if (e.kind !== "file" && e.kind !== "folder") continue;
    const name = e.path.slice(prefix.length);
    if (!name || excluded(e.path)) continue;
    if (pathIn(folder, name) !== e.path) throw new Error("Invalid notebook listing");
    if (files.length + dirs.size >= count) throw new Error(`Too many fallback files (limit ${count})`);
    if (e.kind === "folder") { dirs.add(name); continue; }
    check(name, e.size);
    const r = project ? await project.read(e.path.slice(1)) : await workspace.read(e.path);
    const bytes = project ? r.bytes : r.content;
    if (!(bytes instanceof Uint8Array)) throw new Error(`Cannot read ${name}`);
    check(name, bytes.length);
    room -= bytes.length;
    // Structured clone copies the whole backing buffer, even for a subarray.
    files.push([name, bytes.buffer instanceof ArrayBuffer && bytes.buffer.byteLength === bytes.length ? bytes : new Uint8Array(bytes)]);
    bases.set(e.path, project ? r.sha256 : { base: r.rev, expect: r.entry });
  }
  if (!live()) throw new Error("Notebook closed");
  const io = { reads: [...bases.keys()], writes: [] };
  return {
    message: { files, dirs: [...dirs].sort(), budget, count },
    io,
    async save(changes) {
      // A frame is untrusted. Validate the whole batch before writing anything. No
      // shared buffers, aliases into larger buffers, deletions or link operations.
      if (!Array.isArray(changes) || changes.length > count) throw new Error("Invalid fallback file list");
      room = budget;
      const writes = new Map();
      for (const row of changes) {
        if (!Array.isArray(row) || row.length !== 2) throw new Error("Invalid fallback file");
        const [name, bytes] = row, path = pathIn(folder, name);
        if (project && parentOf(path) !== folder && !dirs.has(parentOf(path).slice(prefix.length)))
          throw new Error("Write to an existing project folder");
        if (writes.has(path) || !(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) ||
            bytes.buffer.resizable || bytes.buffer.byteLength !== bytes.length) throw new Error("Invalid fallback file bytes");
        check(name, bytes.length);
        room -= bytes.length;
        writes.set(path, bytes);
      }
      for (const [path, bytes] of writes) {
        const admit = () => {
          if (!live() || !allowed(path)) throw new Error(`${path}: writing is not allowed. Check File > Permissions and rerun.`);
        };
        admit();
        const base = bases.get(path);
        if (project) {
          if (bases.has(path)) await project.writeIfUnchanged(path.slice(1), bytes, base);
          else await project.create(path.slice(1), bytes);
        } else if (base) await workspace.write(path, bytes, { ...base, admit });
        else await workspace.create(path, { content: bytes, admit });
        io.writes.push(path);
        wrote?.(path, bytes);
      }
    },
  };
}
