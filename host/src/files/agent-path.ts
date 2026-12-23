// A path as an agent writes it, for the tools that keep one (a file watch, a note's file-exists check): the address the
// file tools take ("lite:~/x", "lite:/home/me/x"), "~/x", the absolute path, or a name in the working folder. Kept as
// "/x" from the working folder's top, the form those tools check and store; shown back as an address.
//   - "/x" is the absolute path. Only if the computer has no top folder of that name is it x in the working folder (what
//     these tools took before): "/tmp/log" is never quietly read as another file.
//   - This only names a file. What may be read is still checked where it's read (main.ts underWork, watches/reach.ts).
import { existsSync, realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { CLOUD_PLACE, parse, resolveHome } from "../address.ts";

export type Named = { ok: true; path: string; missing: boolean } | { ok: false; why: string };
export type AgentPaths = { take(given: unknown): Named; show(kept: string): string };

export function agentPaths(o: { work: string; home: string; place: () => string }): AgentPaths {
  const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };
  const work = real(o.work), home = real(o.home);
  const inside = (p: string, root: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
  /** An absolute path in the working folder's own terms (it, or the home folder, may be written through a link). */
  const within = (abs: string): string | null => {
    const as = [abs, ...[[resolve(o.work), work], [resolve(o.home), home]].filter(([w]) => inside(abs, w)).map(([w, r]) => join(r, relative(w, abs)))];
    return as.find((p) => inside(p, work)) ?? null;
  };
  const kept = (abs: string) => `/${relative(work, abs).split(sep).join("/")}`;
  const show = (p: string) => {
    const abs = resolve(work, "./" + p);
    return `${o.place()}:${abs === home ? "~" : inside(abs, home) ? `~/${relative(home, abs).split(sep).join("/")}` : abs}`;
  };
  return {
    show,
    take(given) {
      if (typeof given !== "string" || !given.trim()) return { ok: false, why: `path is a file: ${show("/")}/…` };
      const s = given.trim(), no = (why: string): Named => ({ ok: false, why });
      let abs: string | null;
      if (/^[^\/~]+:/.test(s)) {
        let a;
        try { a = parse(s); } catch (e) { return no((e as Error).message); }
        if (a.place !== o.place()) return no(a.place === CLOUD_PLACE ? "the Cloud drive isn't on this host" : `${a.place} isn't this host (this host is ${o.place()})`);
        abs = within(resolve(resolveHome(a, home).path));
      } else if (s === "~" || s.startsWith("~/")) abs = within(resolve(home, "./" + s.slice(1)));
      else {
        abs = s.startsWith("/") ? within(resolve(s)) : null;
        const top = s.startsWith("/") ? s.split("/").find((x) => x && x !== ".") : undefined;
        if (!abs && !(top && existsSync("/" + top))) abs = within(resolve(work, "./" + s));
      }
      if (!abs) return no(`${s.slice(0, 200)} is outside ${show("/")}, the folder this can read`);
      return { ok: true, path: kept(abs), missing: !existsSync(abs) };
    },
  };
}
