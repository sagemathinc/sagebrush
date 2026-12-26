// A bundled script's text in ASCII: every other character of it becomes its \uXXXX escape (a character above U+FFFF,
// its two surrogates' escapes), which means the same in a string, a template, a regular expression and a name.
//
// Why: V8 keeps a script with one character above U+00FF as a two-byte string, so a few thousand of them in the CLI's
// 34 MB bundle (the names' ʹ, catalog summaries, messages) made every start read, hash and hold 68 MB, for every mode:
// about 95 ms of each start.
//
// The two places where an escape would mean something else are refused, so that the build stops there: after an odd run
// of backslashes ("\é" would become "\\u00e9"), and in a String.raw template, whose text is taken as written.
export function asciiSource(text) {
  const at = (i) => JSON.stringify(text.slice(Math.max(0, i - 40), i + 20));
  const raw = /\bString\.raw\s*`(?:[^`\\]|\\[^])*`/g;
  for (let m; (m = raw.exec(text)); ) if (/[^\x00-\x7f]/.test(m[0])) throw new Error(`ascii-source: a String.raw template with a character outside ASCII, near ${at(m.index + m[0].search(/[^\x00-\x7f]/))}`);
  return text.replace(/[^\x00-\x7f]/g, (c, i) => {
    let b = 0;
    while (text[i - 1 - b] === "\\") b++;
    if (b % 2) throw new Error(`ascii-source: a backslash before a character outside ASCII, near ${at(i)}`);
    return "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0");
  });
}
