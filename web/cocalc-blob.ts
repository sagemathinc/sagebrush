// A CoCalc notebook's pasted picture (plan v3.24 §7, sagebrush#4192): `/blobs/<name>?uuid=<uuid>`, served by CoCalc
// without auth (the uuid is the capability). Only that exact form: a file name, then the uuid and nothing else, in that
// case (CoCalc writes them lower case; `/BLOBS/`, `UUID=` or an upper-case uuid is not one). The name is what
// encodeURIComponent writes: letters, digits, `_.-!~*'()` and percent escapes (`My%20plot.png`, sagebrush#5398), read
// once as UTF-8 (cocalcBlob; written again with encodeURIComponent): not only dots, `.%2E` included (`..` would climb
// to the site's root), and no `/`, `\` or control character (C0, DEL or C1) in it. An address is read as the browser
// reads an attribute value (cocalcBlobSrc), and only then checked.
const COCALC_BLOB = /^\/blobs\/((?:[\w.!~*'()-]|%[0-9A-Fa-f]{2}){1,200})\?uuid=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
// (a CoCalc pasted picture's name, its escapes decoded once, and uuid; null if not one: a malformed escape or one
// that isn't UTF-8, or a name that is only dots or has a `/`, `\` or control character, \p{Cc})
export function cocalcBlob(src: string): { name: string; uuid: string } | null {
  const m = COCALC_BLOB.exec(src.trim());
  if (!m) return null;
  let name: string;
  try { name = decodeURIComponent(m[1]); } catch { return null; }
  if (/^\.+$/.test(name) || /[/\\\p{Cc}]/u.test(name)) return null;
  return { name, uuid: m[2] };
}
