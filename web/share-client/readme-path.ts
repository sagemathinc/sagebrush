// The file a relative link in a GitHub README names (web/share-client/view.ts).

/** An address's path with its percent-encodings read as UTF-8, once; one that isn't an encoding, or not of UTF-8, stays as
 * written (`notes%20100%.ipynb` is `notes 100%.ipynb`). */
export const decodePath = (path: string) =>
  path.replace(/%[0-7][\da-f]|%[cd][\da-f]%[89ab][\da-f]|%e[\da-f](?:%[89ab][\da-f]){2}|%f[0-7](?:%[89ab][\da-f]){3}/gi, (e) => { try { return decodeURIComponent(e); } catch { return e; } });

/** The path in the repository that `href` names, from the folder `dir` ("" or "a/b/"). */
export function readmePath(dir: string, href: string): string {
  const out = dir ? dir.replace(/\/$/, "").split("/") : [];
  for (const s of decodePath(href.replace(/[?#].*$/, "")).split("/")) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); }
  return out.join("/");
}
