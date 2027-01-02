// The relay token, asked for by `sagebrush-host install --relay-token`: typed or pasted at a terminal, which shows nothing of
// it, or read from standard input (`install --relay-token < FILE`). So it's in no command line, which other programs can
// read, and in no shell's history, where `export SB_RELAY_TOKEN=...` leaves it. (That one still counts, for scripts.)
import type { Readable } from "node:stream";

type In = Readable & { isTTY?: boolean; setRawMode?(on: boolean): unknown };
/** The longest a token may be, and the most that's read of a file that isn't one. */
const MOST = 512;
const QUESTION = "Paste this computer's relay token and press Enter (nothing is shown): ";
const NOTHING = "Nothing was changed";

/** The token, or what's wrong with it, which never says any of it. */
function checked(s: string): string {
  const t = s.trim();
  if (!t) throw new Error(`no relay token was given. ${NOTHING}`);
  if (t.length > MOST || !/^[\x21-\x7e]+$/.test(t)) throw new Error(`that isn't a relay token: one is a single word of at most ${MOST} letters, digits and signs. ${NOTHING}`);
  return t;
}

export async function askToken(input: In = process.stdin, show: (s: string) => void = (s) => void process.stderr.write(s)): Promise<string> {
  const typed = !!input.isTTY;
  if (typed && !input.setRawMode) throw new Error(`this terminal can't hide what's typed: give the token as a file, install --relay-token < FILE. ${NOTHING}`);
  if (typed) { input.setRawMode!(true); show(QUESTION); }
  input.setEncoding("utf8");
  try {
    return checked(await new Promise<string>((ok, no) => {
      let s = "";
      const over = (f: () => void) => { input.off("data", data); input.off("end", end); input.off("error", fail); input.pause(); f(); };
      const end = () => over(() => ok(s)), fail = (e: Error) => over(() => no(new Error(`the relay token couldn't be read: ${e.message}. ${NOTHING}`)));
      const data = (d: string) => {
        if (!typed) { s += d; if (s.length > 4 * MOST) end(); return; }
        // (some terminals put marks around what's pasted)
        for (const c of d.replace(/\x1b\[20[01]~/g, "")) {
          if (c === "\r" || c === "\n" || c === "\x04") return end();
          if (c === "\x03") return over(() => no(new Error(`stopped. ${NOTHING}`)));
          if (c === "\x7f" || c === "\b") s = s.slice(0, -1);
          else if (c === "\x15") s = "";
          else if (s.length <= MOST) s += c;
        }
      };
      input.on("data", data); input.on("end", end); input.on("error", fail);
      input.resume();
    }));
  } finally { if (typed) { input.setRawMode!(false); show("\n"); } }
}
