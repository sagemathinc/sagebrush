// What the store may write to a log about an error: its name, its message without anything that names a volume, an
// object, a bucket, a file or a token, and the names of the functions it came through (never their files).

export function errorLine(e: unknown): string {
  if (!(e instanceof Error)) return "a thrown " + typeof e;
  // (cut first: the patterns below then have little to go over. From the first quote to the last goes whole, or to the end:
  //  a path with spaces is quoted, may hold a quote itself, and may have been cut)
  const msg = e.message.slice(0, 1000)
    .replace(/['"`].*['"`]/s, "<name>").replace(/['"`].*/s, "<name>")
    .replace(/\bSB(?:T\d|Owner|Admin)\S*(?:\s+[A-Za-z0-9_:.-]{20,})?/g, "<token>")
    .replace(/(?:[a-z]+:\/\/|[A-Za-z]:\\)?\S*[/\\]\S*/g, "<path>")
    .replace(/\S*%(?:2f|5c)\S*/gi, "<path>")
    .replace(/\b(bucket|volume|host) \S+/g, "$1 <name>")
    .replace(/[A-Za-z0-9_-]{20,}/g, "<id>")
    .replace(/[\x00-\x1f\x7f]+/g, " ")
    .slice(0, 200);
  const at = [...(e.stack ?? "").matchAll(/^\s+at (?:async )?([A-Za-z_$][\w$.]{0,60}) \(/gm)].slice(0, 6).map((m) => m[1]);
  return `${/^\w{1,40}$/.test(e.name) ? e.name : "Error"}: ${msg}${at.length ? ` (in ${at.join(" < ")})` : ""}`;
}
