// A path as an agent writes it, for the tools that keep one (a file watch, a note's file-exists check): the address the
// file tools take ("lite:~/x", "lite:/home/me/x"), "~/x", the absolute path, or a name in the working folder. Kept as
// "/x" from the working folder's top, the form those tools check and store; shown back as an address.
//   - "/x" by itself is read as the absolute path if it's in the working folder; else as x in that folder (what these
//     tools took before), unless the computer has a top folder of that name ("/tmp/log"): then it's refused, never
//     quietly read as another file.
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
      const outside = () => no(`${s.slice(0, 200)} is outside ${show("/")}, the folder this can read`);
      let abs: string;
      if (/^[^\/~]+:/.test(s)) {
        let a;
        try { a = parse(s); } catch (e) { return no((e as Error).message); }
        if (a.place !== o.place()) return no(a.place === CLOUD_PLACE ? "the Cloud drive isn't on this host" : `${a.place} isn't this host (this host is ${o.place()})`);
        abs = resolve(resolveHome(a, home).path);
        // (the home folder may be written through a link)
        if (!inside(abs, work) && inside(abs, resolve(o.home))) abs = join(home, relative(resolve(o.home), abs));
        if (!inside(abs, work)) return outside();
      } else if (s === "~" || s.startsWith("~/")) {
        abs = resolve(home, "./" + s.slice(1));
        if (!inside(abs, work)) return outside();
      } else if (s.startsWith("/") && (inside(resolve(s), work) || inside(resolve(s), resolve(o.work)))) {
        abs = inside(resolve(s), work) ? resolve(s) : join(work, relative(resolve(o.work), resolve(s)));
      } else {
        abs = resolve(work, "./" + s);
        if (!inside(abs, work)) return outside();
        const top = s.startsWith("/") ? s.split("/").find(Boolean) : undefined;
        if (top && !existsSync(join(work, top)) && existsSync("/" + top)) return outside();
      }
      return { ok: true, path: kept(abs), missing: !existsSync(abs) };
    },
  };
}
