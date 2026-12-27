// A request's source, for what is bounded per source: the fleet's routes, the relay for agent hosts, and the self-hosted
// server's sync. A file of its own, with no import and no database, so none of them needs another's code.

/**
 * A request's source for the per-source bound (SEC W1): an IPv4 address as itself; an IPv6 address by its /64 (the
 * first four groups, expanded), so one machine rotating through its /64 is one source; an IPv4-mapped IPv6 address as
 * its IPv4 address, in any of its written forms (::ffff:a.b.c.d, ::ffff:hhhh:hhhh, fully expanded). Anything that
 * isn't one strict address is "unknown" (one shared bucket).
 * The address is the caller's to vouch for (at Cloudflare's edge, cf-connecting-ip).
 */
export function sourceOf(ip: string | null): string {
  if (!ip || ip.length > 64) return "unknown";
  const v4 = ipv4Octets(ip);
  if (v4) return v4.join(".");
  const pct = ip.indexOf("%");
  // (a zone id, when present, is non-empty and has no further "%")
  if (pct === 0 || pct === ip.length - 1 || ip.indexOf("%", pct + 1) >= 0) return "unknown";
  const g = ipv6Groups((pct < 0 ? ip : ip.slice(0, pct)).toLowerCase());
  if (!g) return "unknown";
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  return `${g.slice(0, 4).map((x) => x.toString(16)).join(":")}::/64`;
}

/** Dotted-quad IPv4: four decimal octets of at most 255, no leading zeros. Else null. */
function ipv4Octets(s: string): number[] | null {
  const p = s.split(".");
  return p.length === 4 && p.every((o) => /^(0|[1-9][0-9]{0,2})$/.test(o) && Number(o) <= 255) ? p.map(Number) : null;
}

/** An IPv6 address (lowercase, no zone) as its 8 groups: at most one "::" standing for at least one group, 1-4 hex
 * digits per group, and a dotted IPv4 only as the last 32 bits. Else null. */
function ipv6Groups(s: string): number[] | null {
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const part = (text: string, last: boolean): number[] | null => {
    if (text === "") return [];
    const items = text.split(":"), out: number[] = [];
    for (let i = 0; i < items.length; i++) {
      const v4 = last && i === items.length - 1 ? ipv4Octets(items[i]) : null;
      if (v4) out.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
      else if (/^[0-9a-f]{1,4}$/.test(items[i])) out.push(parseInt(items[i], 16));
      else return null;
    }
    return out;
  };
  const head = part(halves[0], halves.length === 1);
  if (!head) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const tail = part(halves[1], true);
  if (!tail || head.length + tail.length > 7) return null;
  return [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail];
}
