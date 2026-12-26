// The order of the calls to a host while its link goes over to another way in (web/agents/page/host-live.ts). On one
// connection they arrive as they were made; made on two, a later one can overtake an earlier one that is still on its way
// on the old. So where the order counts (two messages of a chat, two writes of a file), a call waits until those before
// it about the same thing have been answered on the way they went, or are known to be lost; or, where one that was lost may
// go again, until that has been seen to (`Till`). On one and the same connection nothing waits, but for one that says so
// (`asks`), or was lost there.

/** A place in the order: what it's about, and the connection it went on (none: it hasn't gone). `lost`: it went, no answer
 *  came and it isn't known whether it arrived. `asks`: whether it may well be refused, so that a message after it waits
 *  for its answer on the same connection too. `gave`: what it was for came back to the person. `after`: those before it,
 *  until it goes. `early`: a message still held up by something else. `behind`: made while a
 *  choice is still being kept, which it waits for: the calls that keep that don't wait for it. */
export type Place = { readonly n: number; readonly about: readonly string[]; way?: unknown; lost?: boolean; asks?: () => boolean; gave?: true; early?: boolean; behind?: boolean; till?: Till; after: readonly Place[] };
/** Till when a call waits for one before it that went another way:
 *  - "gone": it's answered, or lost. (What names what it's for, a file or the turn it stops: it goes past what itself waits
 *    for one that's lost, so Stop isn't held up by a setting.)
 *  - "ready": also when it's lost, till it has gone again and been answered, or was given back to the person; when it hasn't
 *    gone yet (`early`); and, on the same connection too, when it may be refused (`asks`). (A message.)
 *  - "known": so too, and when it was lost on the same connection. (What a message runs under, or stops whatever runs: one
 *    sent before it isn't to run after it.)
 *  - "kept": as "known", but for what is `behind`. (The call that keeps a choice.) */
export type Till = "gone" | "ready" | "known" | "kept";

/** Paths, or other names: the same one, or a folder and what's in it. */
const same = (a: string, b: string) => a === b || a.startsWith(b.endsWith("/") ? b : `${b}/`) || b.startsWith(a.endsWith("/") ? a : `${a}/`);
/** Looked at again after so long, also when nobody says that something changed (the link may have closed). */
const LOOK_MS = 250;

export class InTurn {
  private n = 0;
  private places = new Set<Place>();
  private waiting = new Set<() => void>();
  /** `way`: the connection a call made now goes on; none: there's no link just now, or it isn't told. */
  constructor(private way: () => unknown, private waitMs = 15_000) {}

  begin(about: readonly string[]): Place { const p: Place = { n: ++this.n, about, after: [] }; p.after = this.earlier(p); this.places.add(p); return p; }
  /** Those before it about the same thing that aren't over. */
  earlier(p: Place): Place[] { return [...this.places].filter((x) => x.n < p.n && x.about.some((a) => p.about.some((b) => same(a, b)))); }
  /** It goes now. */
  gone(p: Place) { p.way = this.way(); p.lost = false; this.look(); }
  /** It went, and no answer came. */
  missed(p: Place) { if (!p.lost) { p.lost = true; this.look(); } }
  /** It's made while this choice is being kept. */
  behind(p: Place, choice?: Promise<unknown>): Place { if (choice) { const over = () => { p.behind = false; this.look(); }; p.behind = true; void choice.then(over, over); } return p; }
  /** Whether something about this is still to come back, after one before it that did. */
  comesBack(about: string): boolean { return [...this.places].some((p) => p.about.includes(about) && p.after.some((x) => x.gave)); }
  /** It has been answered, or never went, or nothing waits for it any more. */
  over(p: Place) { p.after = []; if (this.places.delete(p)) this.look(); }
  private look() { for (const f of [...this.waiting]) f(); }

  /** Whether it has to wait for one before it. */
  private before(p: Place, till: Till): boolean {
    const way = this.way();
    // (without a link the call fails at once, and says so)
    if (!way) return false;
    return this.earlier(p).some((x) => {
      if (till === "kept" && x.behind && !x.way) return false;
      if (x.early) return till !== "gone";
      if (x.lost && (till === "known" || till === "kept")) return true;
      if (x.way === way) return till === "ready" && !!x.asks?.();
      return till !== "gone" || (!x.lost && !(!x.way && (x.till === "known" || x.till === "kept")));
    });
  }
  /** Until it may go: null at once when nothing is before it (so the call is made as if there were no order), else whether
   *  its turn came in time. */
  turn(p: Place, till: Till = "gone"): Promise<boolean> | null {
    if (!this.before(p, till)) return null;
    const until = performance.now() + this.waitMs;
    return (async () => {
      while (this.before(p, till)) {
        if (performance.now() >= until) return false;
        await new Promise<void>((r) => { const go = () => { clearTimeout(t); this.waiting.delete(go); r(); }, t = setTimeout(go, LOOK_MS); this.waiting.add(go); });
      }
      return true;
    })();
  }
  /** A call in its turn; `late` instead if that didn't come. `of`: it's part of what has that place, and more is to come;
   *  `choice`: one being kept now. */
  async run<T>(about: readonly string[], call: () => Promise<T>, late: () => T | Promise<T>, o: { of?: Place; till?: Till; choice?: Promise<unknown> } = {}): Promise<T> {
    const { of, till } = o, p = of ?? this.behind(Object.assign(this.begin(about), { till }), till === "known" ? o.choice : undefined);
    try {
      const wait = this.turn(p, till);
      if (wait && !(await wait)) return await late();
      if (!of) this.gone(p);
      return await call();
    } finally { if (!of) this.over(p); }
  }
}

/** What a call changes on the host, if its place among others counts: files by their paths, a notebook's interpreter by its
 *  id. (A chat's: host-chats.ts. A terminal's typing has its own numbers, by which the host puts it in order.) */
export function changes(method: string, params: unknown): string[] | null {
  const p = (params ?? {}) as Record<string, unknown>, given = (...l: unknown[]) => { const s = l.filter((x): x is string => typeof x === "string"); return s.length ? s : null; };
  if (/^fs\.(write|mkdir|rename|copy|trash)$/.test(method)) return given(p.path, p.from, p.to);
  if (/^kernel\.(start|send|interrupt|stop)$/.test(method)) return typeof p.id === "string" ? [`kernel ${p.id}`] : null;
  return null;
}
