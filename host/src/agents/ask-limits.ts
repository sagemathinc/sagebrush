// How much of a sign-in's limits is used, asked of its own program without a turn: for one that no agent here has worked on
// lately, whose number nothing else brings. Codex by its app server's account/rateLimits/read, Claude Code by the get_usage
// its own processes are asked too (claude.ts). Nothing is sent to a model, no session is kept, and no sign-in is read here:
// the program uses its own. A program that doesn't say it in time, or has no such answer, says nothing: never a guess.
import { createHash } from "node:crypto";
import type { AgentKind } from "./programs.ts";
import { agentEnv } from "./turn.ts";

/** infos: as Pool.report takes them; mark: whose they are, as a hash, where the program says that here only (Codex) */
export type Limits = { infos: Record<string, unknown>[]; mark?: string };
const ASK_MS = 60_000;

/** Codex's rate limits (as a rule primary: the 5-hour window, secondary: the week), in the shape the pool reads Claude's in. */
export function codexInfos(rl: any): Record<string, unknown>[] {
  if (!rl || typeof rl !== "object") return [];
  return ([[rl.primary, "five_hour"], [rl.secondary, "seven_day"]] as const).flatMap(([w, nth]) => {
    if (!w || typeof w.usedPercent !== "number") return [];
    // (some plans have only a week, said first: it goes by its length, where that's said. One of another length is neither,
    //  and goes by that. An update may leave a window out, so each also says its place)
    const mins = w.windowDurationMins, type = typeof mins !== "number" ? nth : mins === 300 ? "five_hour" : mins === 10_080 ? "seven_day" : `minutes_${mins}`;
    const used = w.usedPercent / 100;
    return [{ status: used >= 1 ? "rejected" : "allowed", rateLimitType: type, utilization: Math.min(1, Math.max(0, used)), resetsAt: w.resetsAt, place: nth, ...(typeof mins === "number" ? {} : { unsaid: true }) }];
  });
}
/** Claude Code's answer to get_usage (utilization in percent, resets_at as ISO time), as its rate_limit_event says it, but
 *  with no status: a limit hit is told, and lifted, by that event alone. */
export function claudeInfos(r: any): Record<string, unknown>[] {
  return (["five_hour", "seven_day"] as const).flatMap((type) => {
    const w = r?.rate_limits?.[type], resetsAt = Math.floor(Date.parse(w?.resets_at) / 1000);
    return typeof w?.utilization === "number" && Number.isFinite(resetsAt) ? [{ rateLimitType: type, utilization: w.utilization / 100, resetsAt }] : [];
  });
}

/** null: it didn't say. `env`: the variable of the sign-in's folder; `off`: it's to end now. Its process is gone when this
 *  answers. */
export async function askLimits(k: AgentKind, bin: string, env: Record<string, string>, cwd: string, off?: AbortSignal, ms = ASK_MS): Promise<Limits | null> {
  const argv = k === "codex" ? [bin, "app-server"]
    : [bin, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--no-session-persistence", "--strict-mcp-config", "--setting-sources", "", "--tools", ""];
  let p: Bun.Subprocess<"pipe", "pipe", "ignore">;
  try { p = Bun.spawn(argv, { cwd, stdin: "pipe", stdout: "pipe", stderr: "ignore", env: { ...agentEnv(), DISABLE_AUTOUPDATER: "1", ...env } }); } catch { return null; }
  const end = () => { try { p.kill(9); } catch {} }, timer = setTimeout(end, ms);
  off?.addEventListener("abort", end); if (off?.aborted) end();
  const send = (m: unknown) => { try { p.stdin.write(JSON.stringify(m) + "\n"); p.stdin.flush(); } catch {} };
  try {
    if (k === "codex") send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "sagebrush-host", version: "1" } } });
    else send({ type: "control_request", request_id: "limits", request: { subtype: "get_usage", skip_behaviors: true } });
    const dec = new TextDecoder(), got: Record<number, any> = {};
    let buf = "";
    for await (const b of p.stdout) {
      buf += dec.decode(b, { stream: true });
      for (let i; (i = buf.indexOf("\n")) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m: any; try { m = JSON.parse(line); } catch { continue; }
        if (k === "claude") {
          if (m?.type === "control_response" && m.response?.request_id === "limits") return m.response.subtype === "success" ? { infos: claudeInfos(m.response.response) } : null;
          continue;
        }
        if (m?.method || typeof m?.id !== "number") continue;
        if (m.error && m.id !== 3) return null;
        got[m.id] = m.result ?? {};
        if (m.id === 1) {
          send({ jsonrpc: "2.0", method: "initialized" });
          send({ jsonrpc: "2.0", id: 2, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } });
          send({ jsonrpc: "2.0", id: 3, method: "account/read", params: {} });
        }
        if (got[2] && got[3]) {
          // (a workspace's people have limits of their own each: both together say whose these are)
          const who = got[3].account?.email, of = got[2].accountId;
          return { infos: codexInfos(got[2].rateLimitsByLimitId?.codex ?? got[2].rateLimits), ...(typeof who === "string" && who ? { mark: createHash("sha256").update(`codex\0${who}\n${typeof of === "string" ? of : ""}`).digest("hex").slice(0, 32) } : {}) };
        }
      }
    }
    return null;
  } catch { return null; }
  finally { clearTimeout(timer); off?.removeEventListener("abort", end); end(); await p.exited; }
}
