// The one list of what looks like a credential, for everything the host checks or scrubs: memory's notes (never kept),
// messages between agents (never sent), and what other parts scrub before text leaves an agent (open models, later).
// Patterns by their issuers' formats, plus the host's own known secrets by value (its relay token, its agents' tool
// tokens): a text carrying one of those, however it's wrapped, counts too.
export const CREDENTIAL = /sk-or-v1-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{32,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|sbr_[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[A-Za-z0-9._~+/=-]{20,}/;
const CREDENTIAL_G = new RegExp(CREDENTIAL.source, "g");
/** known secrets shorter than this aren't matched by value (too likely to appear by chance) */
const MIN_KNOWN = 16;

/** Whether text carries a credential: one of the patterns, or one of the host's known secrets. */
export function hasCredential(text: string, known: readonly string[] = []): boolean {
  if (CREDENTIAL.test(text)) return true;
  return known.some((k) => k.length >= MIN_KNOWN && text.includes(k));
}

/** Text with every credential (pattern or known value) replaced by [key]. */
export function scrubCredentials(text: string, known: readonly string[] = []): string {
  let out = text.replace(CREDENTIAL_G, "[key]");
  for (const k of known) if (k.length >= MIN_KNOWN) out = out.split(k).join("[key]");
  return out;
}
