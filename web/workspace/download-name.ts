// The name a file is downloaded under. A file system holds a name of 255 bytes, and one of 195 Chinese characters is 585: a
// browser cuts it its own way, or gives the download up. (A path here is counted in characters: paths.ts.)
import { splitExt } from "./paths";

/** The room left for what a browser adds: " (2)" where the name is taken, and Chrome's ".crdownload" till it's all there. */
const ADDED = 16;
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** What a person sees as one character each, an accent or a joined emoji with it. */
const characters = (s: string): string[] => (typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : [...s]);

/** `name`, cut to `most` bytes if it is longer: before its extension, and never within a character. */
export function downloadName(name: string, most = 255 - ADDED): string {
  if (bytes(name) <= most) return name;
  // (an end that long is no extension)
  const [b, x] = splitExt(name), [base, ext] = bytes(x) <= 40 ? [b, x] : [name, ""];
  const cut = (parts: string[]) => {
    let out = "", left = most - bytes(ext);
    for (const c of parts) if ((left -= bytes(c)) >= 0) out += c; else break;
    return out.trimEnd();
  };
  return (cut(characters(base)) || cut([...base])) + ext;
}
