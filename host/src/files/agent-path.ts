// A path as an agent writes it, for the tools that keep one (a file watch, a note's file-exists check): the address the
// file tools take ("lite:~/x", "lite:/home/me/x"), "~/x", the absolute path, or a name in the working folder. Kept as
// "/x" from the working folder's top, the form those tools check and store; shown back as an address.
//   - "/x" is the absolute path. Only if the computer has no top folder of that name is it x in the working folder (what
//     these tools took before): "/tmp/log" is never quietly read as another file.
//   - A name with a ":" in it is an address only if what's before it names a place ("lite:~/x", "sb://lite/x"); a file
//     by the whole name comes first, so "build-12:30.log" is that file.
//   - An address is shown so that it reads back as this very file: one that wouldn't (a name ending in ":12", or a
//     space) is shown as its link, "sb://lite/~/x%3A12".
//   - This only names a file. What may be read is still checked where it's read (main.ts underWork, watches/reach.ts);
//     `reach`, that same rule for the working folder, refuses here a path a link takes out of it.
import { existsSync, realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { BROWSER_PLACE, CLOUD_PLACE, format, link, parse, resolveHome, tryParse } from "../address.ts";

export type Named = { ok: true; path: string; missing: boolean } | { ok: false; why: string };
export type AgentPaths = { take(given: unknown): Named; show(kept: string): string };

export function agentPaths(o: { work: string; home: string; place: () => string; reach?: (kept: string) => boolean }): AgentPaths {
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
    const a = { place: o.place(), path: abs === home ? "~" : inside(abs, home) ? `~/${relative(home, abs).split(sep).join("/")}` : abs.split(sep).join("/") };
    try {
      const s = format(a), back = tryParse(s);
      return back && !back.lines && back.path === a.path ? s : link(a);
    } catch { return `${a.place}:${a.path}`; } // (a name no address can have: a control character in it)
  };
  return {
    show,
    take(given) {
      if (typeof given !== "string" || !given.trim()) return { ok: false, why: `path is a file: ${show("/")}/…` };
      const no = (why: string): Named => ({ ok: false, why });
      const file = (n: string) => !n.startsWith("/") && !n.startsWith("~") && existsSync(resolve(work, "./" + n));
      // (a space at the end is part of the name when there's such a file, whichever way it's written)
      const spaced = file(given) || (given.startsWith("/") && (existsSync(given) || existsSync(resolve(work, "./" + given)))) || (given.startsWith("~/") && existsSync(resolve(home, "./" + given.slice(1))));
      const s = spaced ? given : given.trim(), before = /^([^\/~]+):/.exec(s)?.[1];
      let abs: string | null;
      if (before !== undefined && !file(s) && (/^[^\/~]+:[\/~]/.test(s) || [o.place(), CLOUD_PLACE, BROWSER_PLACE].includes(before))) {
        let a;
        try { a = parse(s); } catch (e) { return no((e as Error).message); }
        if (a.place !== o.place()) return no(a.place === CLOUD_PLACE ? "the Cloud drive isn't on this computer" : `${a.place} isn't this computer (this computer is ${o.place()})`);
        abs = within(resolve(resolveHome(a, home).path));
      } else if (s === "~" || s.startsWith("~/")) abs = within(resolve(home, "./" + s.slice(1)));
      else {
        abs = s.startsWith("/") ? within(resolve(s)) : null;
        const top = s.startsWith("/") ? s.split("/").find((x) => x && x !== ".") : undefined;
        if (!abs && !(top && existsSync("/" + top))) abs = within(resolve(work, "./" + s));
      }
      if (!abs || (o.reach && !o.reach(kept(abs)))) return no(`${s.slice(0, 200)} is outside ${show("/")}, the folder this can read`);
      return { ok: true, path: kept(abs), missing: !existsSync(abs) };
    },
  };
}
