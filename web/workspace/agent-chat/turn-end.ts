/** Sent as an ordinary message, including by older pages, when the person chooses Go on. */
export const GO_ON = "Go on. Your last turn was cut short.";

// Why an agent's turn ended in another way than well: one table of kinds, for the host (host/src/agents) and the page. A
// driver names the kind by what its program or provider says in fields; else by words known to be its own; else it's
// "unknown", with the sentence it gave. Never guessed.
//
//   filter      the provider's safety filter stopped it
//   limit       a usage limit of the sign-in is reached; it's over at some time
//   full        the chat is longer than its model takes, and couldn't be made shorter
//   credit      the account or key has no money left, or no more than it may spend
//   signin      the program isn't signed in, or its key is refused
//   overloaded  the provider can't answer now (its own errors, 5xx)
//   network     the provider can't be reached from the agent's computer
//   program     the agent's program ended, or couldn't start
//   host        the host was stopped or restarted, or couldn't write the turn down
//   stopped     the person pressed Stop
//   unknown     anything else
export const END_KINDS = ["filter", "full", "limit", "credit", "signin", "overloaded", "network", "program", "host", "stopped", "unknown"] as const;
export type EndKind = (typeof END_KINDS)[number];
export const isEndKind = (x: unknown): x is EndKind => typeof x === "string" && (END_KINDS as readonly string[]).includes(x);

/** For a row of a list, after "Stopped: ". */
export const END_ROW: Record<EndKind, string> = {
  filter: "flagged by the provider", full: "the chat is too long for its model", limit: "usage limit reached", credit: "out of credit", signin: "not signed in", overloaded: "the provider was overloaded",
  network: "couldn't reach the provider", program: "its program ended", host: "its host stopped", stopped: "by you", unknown: "an error",
};

/** …beside a name in a narrow list, where the whole is in its tip. */
export const END_SHORT: Record<EndKind, string> = { filter: "flagged", full: "too long", limit: "limit reached", credit: "no credit", signin: "signed out", overloaded: "overloaded", network: "no connection", program: "cut off", host: "cut off", stopped: "stopped", unknown: "error" };

/** When a turn that goes on by itself does: "at 9:48 AM", with its day if that's another. */
export function againAt(at: number, now = Date.now()): string {
  if (at - now < 60_000) return "in a moment";
  const d = new Date(at), today = d.toDateString() === new Date(now).toDateString();
  return `${today ? "" : `on ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} `}at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

/** …in the narrow list, where the whole is in its tip: the time, or its day if that's more than half a day off. */
export function againShort(at: number, now = Date.now()): string {
  return at - now < 43_200_000 ? againAt(at, now).replace(/^on .* at /, "at ") : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** A provider's sentence as it's quoted elsewhere: one line, nothing in it that can't be seen, not too long. */
export function sentence(s: unknown, max = 300): string {
  const c = [...String(s ?? "").replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ").trim()];
  return c.length > max ? `${c.slice(0, max - 1).join("")}…` : c.join("");
}

// (words that only a program or a provider says of itself: used on an error's own text, never on a reply)
const FILTER = /\bflagged for (?:possible|potential)\b.{0,60}\brisk\b|\b(?:violates?|violating|blocked under|against)\b.{0,60}\busage polic(?:y|ies)\b|\bcontent (?:filter|management policy)\b|^.{0,80}\bflagged: /i;
const CREDIT = /\bcredit balance is too low\b|\bout of credits?\b|\bcredit limit is used up\b|\binsufficient (?:credits?|quota|funds)\b/i;
const LIMIT = /\bhit your (?:[\w-]+ ){0,3}limit\b|\b(?:usage|session|weekly) limit (?:was |has been )?reached\b/i;
const FULL = /\bprompt is too long\b|\bran out of room in the model's context window\b|\bmaximum context length\b|\bcontext (?:length|window) (?:(?:is|was|has been) )?exceeded\b|\bexceeds? the (?:model's )?(?:maximum )?context (?:length|window)\b/i;
const NETWORK = /\bconnection error\b|\bunable to connect to (?:the )?API\b|\bfetch failed\b|\bsocket hang up\b|\bE(?:CONNREFUSED|CONNRESET|NOTFOUND|TIMEDOUT|AI_AGAIN|HOSTUNREACH|NETUNREACH)\b|\berror sending request\b|\bfailed to fetch\b/i;
function byStatus(n: unknown): EndKind | null {
  const s = Number(n);
  return s === 401 ? "signin" : s === 402 ? "credit" : s === 429 ? "limit" : s >= 500 && s < 600 ? "overloaded" : null;
}
function byWords(words: string): EndKind | null { return FILTER.test(words) ? "filter" : CREDIT.test(words) ? "credit" : LIMIT.test(words) ? "limit" : FULL.test(words) ? "full" : NETWORK.test(words) ? "network" : null; }

/** Codex's error: {message, codexErrorInfo} (its app-server protocol). A kind of it that isn't here is "unknown". */
export function codexEnd(err: unknown): EndKind {
  const e = (err ?? {}) as { message?: unknown; codexErrorInfo?: unknown; data?: { codexErrorInfo?: unknown } }, info = e.codexErrorInfo ?? e.data?.codexErrorInfo;
  const name = typeof info === "string" ? info : info && typeof info === "object" ? Object.keys(info)[0] ?? "" : "";
  switch (name) {
    case "cyberPolicy": case "bioPolicy": case "misalignmentPolicyViolation": return "filter";
    case "contextWindowExceeded": return "full";
    case "usageLimitExceeded": case "rateLimitExceeded": case "sessionBudgetExceeded": return "limit";
    case "apiKeySpendLimitExceeded": case "projectSpendLimitExceeded": case "organizationSpendLimitExceeded": return "credit";
    case "serverOverloaded": case "flexUnavailable": case "policyCapacityUnavailable": case "internalServerError": return "overloaded";
    case "unauthorized": return "signin";
    case "httpConnectionFailed": case "responseStreamConnectionFailed": case "responseStreamDisconnected": case "responseTooManyFailedAttempts": {
      const status = (Object.values(info as object)[0] as { httpStatusCode?: unknown } | null)?.httpStatusCode;
      // (401 of a service that isn't its sign-in's: the person's own setting, said in its words)
      return status === null || status === undefined ? "network" : status === 401 ? "unknown" : byStatus(status) ?? "unknown";
    }
    case "": case "other": return byWords(String(e.message ?? "")) ?? "unknown";
    default: return "unknown";
  }
}

/** Claude Code's: `error` of its last message, `status` of its result (api_error_status), `stop` (stop_reason), its words. */
export function claudeEnd(e: { error?: unknown; status?: unknown; stop?: unknown; words?: string }): EndKind {
  const w = e.words ?? "";
  if (e.stop === "refusal" || FILTER.test(w)) return "filter";
  switch (e.error) {
    case "authentication_failed": case "oauth_org_not_allowed": return "signin";
    case "billing_error": return "credit";
    case "rate_limit": return "limit";
    case "overloaded": case "server_error": return "overloaded";
  }
  const said = /^API Error: (?:[A-Za-z ]{0,40}\()?(\d{3})\b/.exec(w)?.[1];
  return byStatus(e.status) ?? byStatus(said) ?? byWords(w) ?? (/^API Error: .{0,40}\bOverloaded\b/i.test(w) ? "overloaded" : "unknown");
}

/** One of an agent in the browser, or an open model there, as its turn has it. */
export const hereEnd = (code: string, words = ""): EndKind => (code === "connection" ? "network" : code === "host_stopped" ? "host" : openEnd(code, words));

/** An open model's: the code of the error, and its words (web/agents/om/words.ts). */
export function openEnd(code: string, words = ""): EndKind {
  if (code === "credit_limit" || code === "no_credits" || code === "credit" || code === "credit_busy") return "credit";
  if (code === "key_refused") return "signin";
  if (code === "free_rate_limited") return "overloaded";
  if (code === "no_provider" || code === "batch_only") return "unknown";
  const own = byWords(words), status = /^[^]* HTTP (\d{3})\. Tried \d/.exec(words)?.[1];
  if (own === "filter" || own === "credit" || own === "full") return own;
  // (a 401 that isn't the person's key refused: a provider's behind OpenRouter. It's over there, whatever its words are)
  return status === "401" ? "unknown" : byStatus(status) ?? own ?? "unknown";
}
