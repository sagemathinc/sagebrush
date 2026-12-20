// The relay as a program (relay.ts):
//   bun host/src/relay/main.ts --origin wss://relay.example --tokens tokens.json [--port 41970] [--hostname 127.0.0.1]
//                              [--ip-header cf-connecting-ip]   (only behind a proxy that sets it: else it's forged at will)
//   bun host/src/relay/main.ts --origin ws://127.0.0.1:41970 --open        (every host and client admitted: a test relay)
// The relay is gated: it doesn't start without --tokens (admission.ts) or an explicit --open. It logs host ids,
// accounts and counts, never a payload, a token or an address; once an hour, each account's pipes and bytes.
import { openAdmission, tokensAdmission } from "./admission.ts";
import { startRelay, type MeterEvent } from "./relay.ts";

const argv = process.argv.slice(2);
const opt = (k: string) => { const eq = argv.find((a) => a.startsWith(k + "=")); if (eq) return eq.slice(k.length + 1); const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const fail = (why: string) => { console.error(`sb-relay: ${why}`); process.exit(2); };

const port = Number(opt("--port") ?? process.env.SB_RELAY_PORT ?? 41970);
if (!Number.isInteger(port) || port < 0 || port > 65535) fail("--port: 0 to 65535");
const hostname = opt("--hostname") ?? "127.0.0.1";
const origin = opt("--origin");
if (!origin) fail("--origin: the relay's public origin, the one hosts sign for (wss://relay.example)");
const tokens = opt("--tokens");
if (!tokens && !argv.includes("--open")) fail("the relay is gated: --tokens FILE (the accounts admitted), or --open to admit every host and client");
let admit;
try { admit = tokens ? tokensAdmission(tokens) : openAdmission; } catch (e) { fail(String((e as Error).message)); }
const log = (s: string) => console.log(`[relay] ${s}`);

const use = new Map<string, { pipes: number; bytes: number }>();
const meter = (e: MeterEvent) => { const u = use.get(e.account) ?? { pipes: 0, bytes: 0 }; u.pipes++; u.bytes += e.up + e.down; use.set(e.account, u); };
setInterval(() => { for (const [a, u] of use) log(`account ${a}: ${u.pipes} pipes, ${u.bytes} bytes in the last hour`); use.clear(); }, 3600_000).unref?.();

let relay;
try { relay = startRelay({ origin: origin!, hostname, port, admit: admit!, meter, log, ipHeader: opt("--ip-header") }); } catch (e) { fail(String((e as Error).message)); }
console.log(`sb-relay: listening on ${hostname}:${relay!.port} as ${relay!.origin}${tokens ? "" : " (open: every host admitted)"}`);
