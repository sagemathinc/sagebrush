// That the person's hosts work together (host/docs/global.md): signed by this browser once for each host it uses, one paired
// here or one that another of their browsers added whose word counts here (workspace/hostlink/account-local.ts), from the key
// pinned here (the host's own word has no part in it), and taken back when the person turns that off
// or forgets the host. Their hosts go by it (host/src/peers/peers.ts); in this page nothing does.
import { type HostData, sayOf } from "../../../host/src/global/hostword";
import { oneLine } from "../../../host/src/memory/read";
import type { Copy } from "./copy";

export type Host = { id: string; name: string; key: string };
export function openTogether(copy: Copy) {
  const nameOf = (h: Host) => oneLine(h.name).slice(0, 80) || "a computer";
  const make = (h: Host, linked: boolean) => copy.make("host", h.key, { id: h.id, name: nameOf(h), linked } satisfies HostData, "person");
  return {
    /** The person says whether that host works with their others. */
    say: (h: Host, linked: boolean) => copy.turn(() => make(h, linked)),
    /** Whether another host than this one is known to work with others. */
    others: (h: Host) => [...copy.all()].some((k) => k.rec.kind === "host" && k.rec.of !== h.key && sayOf(copy.of(k.rec.of))?.linked === true),
    /** This browser is connected to a host it uses, and has all that host has: its yes, where no browser known here
     *  said one. Where anybody said no, only the person changes that: with the switch, or by pairing (`again`: just now). That
     *  counts over a no by any browser, also one that isn't known here: whether it was theirs, a host may know. */
    met: (h: Host, again: boolean) => copy.turn(async () => {
      const l = copy.of(h.key), its = l.filter((k) => k.person), on = sayOf(its)?.linked;
      if (again ? on !== true || sayOf(l)?.linked !== true : on === undefined && !l.some((k) => k.rec.data.linked === false)) await make(h, true);
    }),
  };
}
