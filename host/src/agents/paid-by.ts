// Which subscription a turn ran on, in numbers that say nothing: a chat's log has eight random hex digits (a turn's `sub`),
// drawn once for each subscription and made from nothing. What the number stands for is in this one file (paid-by.json) alone,
// and only the answer to a paired client joins the two (verbs/usage.ts).
//   - `of`: the same on every computer for the same subscription, as its program says whose it is: a hash of the program, the
//     address and the organization. Whoever knows an address can work it out, so it isn't anonymous, and it's in no log and
//     no agent's tool. A program that names no organization: not given out, and the number means something on this computer
//     only (`is` is kept all the same, to know another account by).
//   - Another account signed in under the same name has another number; one that comes back has the one it had.
//   - A number this file doesn't have (a chat from elsewhere) stands for nothing here.
import { randomBytes } from "node:crypto";
import { readState, type StateFormat, writeState } from "../state-file.ts";

/** n: the number. is: whose, as its program said it; whole: with the organization. at: when it was drawn (ms) */
type Sub = { n: string; agent: string; is?: string; whole?: true; at: number };
/** here: the number of each sign-in that's here (agent/id) */
type Book = { subs: Sub[]; here: Record<string, string> };
export const SUB_RE = /^[0-9a-f]{8}$/;
export const PAID_BY: StateFormat<Book> = {
  name: "subscriptions' numbers", version: 1, initial: () => ({ subs: [], here: {} }),
  check(d: any) {
    if (!d || !Array.isArray(d.subs) || !d.subs.every((s: any) => s && SUB_RE.test(s.n) && typeof s.agent === "string" && (s.is === undefined || typeof s.is === "string") && (s.whole === undefined || s.whole === true) && Number.isSafeInteger(s.at))) throw new Error("subs: a list of {n, agent, is?, whole?, at}");
    if (!d.here || typeof d.here !== "object" || Array.isArray(d.here) || !Object.values(d.here).every((n) => d.subs.some((s: Sub) => s.n === n))) throw new Error("here: sign-ins, each with its number");
    return d;
  },
};
/** For a paired client: what a number stands for. `ids`: the sign-ins that have it now */
export type SubSaid = { agent: string; of?: string; ids: string[] };

export class PaidBy {
  private book: Book = PAID_BY.initial();
  private keeps = true;
  constructor(private file: string, private log: (s: string) => void = () => {}) {
    // (one that can't be read, or is a newer host's, is left as it is: then nothing is noted)
    try { this.book = readState(file, PAID_BY); } catch (e) { this.keeps = false; log(`which subscription has which number couldn't be read, so a turn's isn't noted: ${(e as Error).message}`); }
  }
  private save(next: Book): boolean {
    if (!this.keeps) return false;
    try { writeState(this.file, PAID_BY, next); } catch (e) { this.log(`a subscription's number couldn't be saved: ${(e as Error).message}`); return false; }
    this.book = next;
    return true;
  }
  private at(sign: string) { const n = this.book.here[sign]; return n === undefined ? undefined : this.book.subs.find((s) => s.n === n); }
  /** The number of this sign-in's subscription, for the turn that begins; none if it can't be kept. */
  of(agent: string, id: string): string | undefined {
    const sign = `${agent}/${id}`, have = this.at(sign);
    if (have) return have.n;
    return this.draw(agent, sign);
  }
  private draw(agent: string, sign: string, whose: Pick<Sub, "is" | "whole"> = {}): string | undefined {
    let n: string;
    do n = randomBytes(4).toString("hex"); while (this.book.subs.some((s) => s.n === n));
    return this.save({ subs: [...this.book.subs, { n, agent, ...whose, at: Date.now() }], here: { ...this.book.here, [sign]: n } }) ? n : undefined;
  }
  /** Its program says whose it is (`whole`: and named the organization). */
  said(agent: string, id: string, is: string, whole: boolean) {
    const whose = { is, ...(whole ? { whole: true as const } : {}) };
    const sign = `${agent}/${id}`, have = this.at(sign), known = this.book.subs.find((s) => s.agent === agent && s.is === is);
    if (have?.is === is) return;
    // (the turns before it was said were this one's: another account's would have ended the number)
    if (have && have.is === undefined) { this.save({ subs: this.book.subs.map((s) => (s === have ? { ...s, ...whose } : s)), here: known ? { ...this.book.here, [sign]: known.n } : this.book.here }); return; }
    if (known) this.save({ ...this.book, here: { ...this.book.here, [sign]: known.n } });
    else this.draw(agent, sign, whose);
  }
  /** Signed out, removed, or another account's now. */
  left(agent: string, id: string) {
    const { [`${agent}/${id}`]: n, ...here } = this.book.here;
    if (n === undefined) return;
    // (not written down: in this run at least it isn't taken for the next one's)
    if (!this.save({ ...this.book, here })) this.book = { ...this.book, here };
  }
  /** What these numbers stand for; one that isn't this computer's is left out. */
  says(numbers: Iterable<string>): Record<string, SubSaid> {
    const out: Record<string, SubSaid> = {};
    for (const n of new Set(numbers)) {
      const s = this.book.subs.find((x) => x.n === n);
      if (s) out[n] = { agent: s.agent, ...(s.is && s.whole ? { of: s.is } : {}), ids: Object.entries(this.book.here).filter(([, x]) => x === n).map(([k]) => k.slice(k.indexOf("/") + 1)) };
    }
    return out;
  }
}
