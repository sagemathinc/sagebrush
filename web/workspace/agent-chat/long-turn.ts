// What keeps an open model's long turn in hand, the same in the page (web/agents/om/pi-harness.ts) and on a host
// (host/src/agents/openmodel/pi.ts): what of its transcript each request is given (senderOf) and what the next turn has
// (keptOf); a model going in circles (circling); and a line in the chat at each full dollar it has cost (dollarsOf). No DOM.

/** A message of Pi's transcript, as far as this reads it. */
type Msg = { role?: string; content?: unknown };

/** What an empty reply is answered with, once. */
export const EMPTY_NUDGE = "Your last reply was empty. Reply to the person now: call a tool if you still need one, or give your answer.";
/** …one cut off at its length, whose words so far the person has. */
export const CUT_NUDGE = "Your last reply was cut off at its length limit. Go on exactly where it stopped, without repeating anything or saying that it was cut.";
export const TEXT_CALL_NUDGE = "Your last reply was a tool call written as text, not a call: it has been run for you. Now reply to the person in plain words (or call a tool the proper way).";
export const LAST_REPLY = "You have one reply left: give your final answer now.";
/** How a steer (the person's words sent while the turn runs) starts, as the model is told it. */
export const STEER_PREFIX = "The person adds, while you work: ";
/** …and how one starts that isn't the person's: another agent's message, or what the host has to say. */
export const TOLD_PREFIX = "This came while you work, and isn't the person's words: ";
/** What stands in a transcript for steps cut away. */
export const STEPS_CUT = "[Earlier steps of this work were left out here, to make room. What they changed is as they left it.]";
/** (a steer or one of our own nudges is in the middle of an exchange, never where one starts) */
export const inExchange = (t: string) => t.startsWith(STEER_PREFIX) || t.startsWith(TOLD_PREFIX) || t.startsWith(TEXT_CALL_NUDGE) || t === EMPTY_NUDGE || t === CUT_NUDGE || t === LAST_REPLY || t === STEPS_CUT;

/** How much of a run's transcript a request has at most, in characters of JSON (some 70,000 tokens), and what it's cut to
 *  then: well under it, so what's sent stays the same for many steps (a provider charges less for what it has just read).
 *  A model with less room says so: these are halved, and it's asked again. */
export const SENT_MAX = 240_000;
/** A provider's words for a request longer than its model takes. */
export const TOO_LONG = /context (?:length|window|size)|maximum context|too many (?:input )?tokens|prompt is too long|exceeds? the (?:model's )?(?:maximum|context)/i;

/** What a message of the person's side says (Pi keeps it as text, or as parts); null: another's. */
export const userTextOf = (m: unknown): string | null => {
  const { role, content: c } = (m ?? {}) as Msg;
  if (role !== "user") return null;
  return typeof c === "string" ? c : Array.isArray(c) ? c.map((p: any) => (p?.type === "text" ? String(p.text ?? "") : "")).join("") : null;
};

/** A turn of many steps, too long by itself: what was asked, and its latest steps. The results of its older calls are cut
 *  short first, then its first steps go, each call with its result. None: not even its last step fits. */
function latestSteps<M>(s: M[], chars: number): M[] {
  const l = [...s], size = (m: unknown) => JSON.stringify(m).length + 1;
  let n = JSON.stringify(l).length, at = 1;
  for (let i = 0; i < l.length && n > chars; i++) {
    const m = l[i] as any;
    if (m?.role !== "toolResult" || !Array.isArray(m.content)) continue;
    const cut = { ...m, content: m.content.map((p: any) => (p?.type === "text" && String(p.text ?? "").length > 300 ? { ...p, text: String(p.text).slice(0, 300) + " [… cut here, to make room]" } : p)) };
    n -= size(m) - size(cut); l[i] = cut;
  }
  if (n > chars) n += STEPS_CUT.length + 60;
  // (what the person added on the way is kept: it holds for the steps after it)
  const added: M[] = [];
  while (at < l.length && (n > chars || (at > 1 && (l[at] as Msg).role !== "assistant"))) { const m = l[at++]; const t = userTextOf(m); if (t?.startsWith(STEER_PREFIX) || t?.startsWith(TOLD_PREFIX)) added.push(m); else n -= size(m); }
  return at === 1 ? l : at < l.length ? [l[0], ...added, { role: "user", content: STEPS_CUT, timestamp: 0 } as M, ...l.slice(at)] : [];
}
/** A conversation's Pi transcript, at most `chars` characters of JSON: whole exchanges dropped from the start (an exchange:
 *  from a person's message to the next one), so a tool call never loses its result; of one too long by itself, its latest
 *  steps. `thin`: too long, the model's thinking goes first (a model needs it for the calls of the turn it's in, so only
 *  once that turn is over). */
export function trimSession<M>(s: M[], chars = 60_000, thin = false): M[] {
  let out = s;
  if (thin && JSON.stringify(out).length > chars) out = out.map((m) => { const { role, content } = m as Msg; return role === "assistant" && Array.isArray(content) ? { ...m, content: content.filter((c: any) => c?.type !== "thinking") } : m; });
  while (JSON.stringify(out).length > chars) {
    const next = out.findIndex((m, i) => { const t = i > 0 ? userTextOf(m) : null; return t !== null && !inExchange(t); });
    if (next <= 0) return latestSteps(out, chars);
    out = out.slice(next);
  }
  return out;
}
/** What of a run's transcript the next turn has: all of it, as long as a request may have it; else as much as one is cut to,
 *  the model being told what was left out. */
export const keptOf = <M>(all: M[], thin = false): M[] => (JSON.stringify(all).length <= SENT_MAX ? all : trimSession(all, SENT_MAX / 2, thin));

/** What a request is given of the transcript: all of it, or once that's too long what was asked and the latest steps, the
 *  same until it's too long again. `less`: the model has room for less than it was sent (false: it has been halved enough). */
export function senderOf() {
  let most = SENT_MAX, head: { was: number; put: unknown[] } | null = null;
  const of = <M>(all: M[]): M[] => {
    const now = head ? [...(head.put as M[]), ...all.slice(head.was)] : all;
    if (JSON.stringify(now).length <= most) return now;
    const sys = now.filter((m) => (m as Msg).role === "system"), kept = trimSession(now.filter((m) => (m as Msg).role !== "system"), most / 2);
    // (one message alone is longer than that: it's sent, and the provider says)
    if (!kept.length) return now;
    head = { was: all.length, put: [...sys, ...kept] };
    return head.put as M[];
  };
  return { of, less(all: unknown[]): boolean { if (most <= SENT_MAX / 16) return false; most = Math.min(most, JSON.stringify(of(all)).length) / 2; head = null; return true; } };
}

/** How many times over two, three or four calls, each with the same result every time, are a model going in circles. (More
 *  of them than of one call: it may be waiting for something.) */
export const CIRCLE_STOP = 10;
/** The last calls of a run, each with its result. `add`: how many calls it goes round (0: it doesn't); `again`: those calls,
 *  if this one is the next of them (null: it isn't, or it doesn't go round); `clear`: counted afresh. */
export function circling() {
  let lately: { k: string; r: string }[] = [], round = 0;
  return {
    add(k: string, r: string): number {
      lately.push({ k, r }); if (lately.length > 4 * CIRCLE_STOP) lately.shift();
      round = 0;
      for (let p = 2; p <= 4 && !round; p++) { const l = lately.slice(-p * CIRCLE_STOP); if (l.length === p * CIRCLE_STOP && l.every((x, i) => x.k === l[i % p].k && x.r === l[i % p].r)) round = p; }
      return round;
    },
    again: (k: string): string[] | null => (round && lately.at(-round)!.k === k ? lately.slice(-round).map((x) => x.k) : null),
    clear() { lately = []; round = 0; },
  };
}

/** The line in the chat at each full dollar a turn has cost, where its provider says what it costs: its message's id and
 *  words. Asked as the turn goes on to its next call, so never after its answer. The page puts Stop beside the last one
 *  while the turn runs (view.ts, by the id). */
export function dollarsOf(suffix = "") {
  let said = 0;
  return (cost: number): { id: string; text: string } | null => {
    const n = Math.floor(cost + 1e-9);
    if (!(n > said) || !Number.isFinite(n)) return null;
    said = n;
    return { id: `cost-${n}${suffix && `-${suffix}`}`, text: `_This turn has cost $${n.toLocaleString("en-US")} so far._` };
  };
}
export const isDollars = (id: string) => /^cost-\d+(?:-|$)/.test(id);
