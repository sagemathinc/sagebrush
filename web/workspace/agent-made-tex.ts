// A .tex a paired agent made (created it, or built it with latex_build) runs once by itself in the LaTeX editor that
// shows it, as a notebook the agent created does (decided Nov 19 2026): under the grant it was made under, still in
// force with May run code and Everything (AgentPairing.mayRunCreated), and only at the revision the agent left it at.
// The editor is another page than the pairing's (the editor's own tab, or a frame of the Agents page, which asks for it:
// madeIn), so it is asked over this site's own channel (a BroadcastChannel: this origin's pages only), and the pairing answers yes once. The
// run is the editor's own Run, as the person's would be: what the agent's build ran is never written as theirs.
/** The channel's name. */
export const MADE_CHANNEL = "sagebrush-agent-made";
/** The editor's question: may the file `fid`, at revision `rev`, run once by itself? `id`: its answer's. */
export type TexMayRun = { t: "tex-may-run"; id: string; fid: string; rev: number };
/** The pairing's answer: yes only; no answer is no. */
export type TexMayRunYes = { t: "tex-may-run"; id: string; ok: true };
/** The pairing's word that its agent made `fid` at `rev`: an editor showing that revision asks. */
export type TexMade = { t: "tex-made"; fid: string; rev: number };
/** What of a BroadcastChannel an editor uses to ask: that channel, or the page around it (web/latex/place-ws.ts). */
export type MadeChannel = { postMessage(m: TexMayRun): void; onmessage: ((e: { data: any }) => void) | null; close(): void };

/** The same for a page that shows `path` in the editor's frame, whose own versions are the file's SHA-256: `ask`: may the file
 *  with these bytes run once by itself, answered by the pairing or, unanswered, no; `on` is told the bytes a paired agent
 *  made it with. `stat`, `read`: the file as it is. */
export function madeIn(stat: () => Promise<{ fid?: string; rev?: number } | undefined>, read: () => Promise<{ sha256: string }>) {
  // (its bytes and its revision of one moment, or null: changed meanwhile, or not there)
  const now = async () => {
    const e = await stat(), { sha256 } = await read(), then = await stat();
    return e?.fid && e.rev !== undefined && then?.fid === e.fid && then.rev === e.rev ? { fid: e.fid, rev: e.rev, sha256 } : null;
  };
  const chan = typeof BroadcastChannel === "function" ? new BroadcastChannel(MADE_CHANNEL) : null;
  const waiting = new Map<string, () => void>();
  let told: ((sha256: string) => void) | null = null;
  if (chan) chan.onmessage = (e: MessageEvent) => {
    const m = e.data as TexMade | TexMayRunYes;
    if (m?.t === "tex-may-run" && "ok" in m && m.ok === true) waiting.get(m.id)?.();
    else if (m?.t === "tex-made") void now().then((f) => { if (f && f.fid === m.fid && f.rev === m.rev) told?.(f.sha256); }, () => {});
  };
  return {
    async ask(sha256: string): Promise<boolean> {
      const f = chan && (await now().catch(() => null));
      if (!f || f.sha256 !== sha256) return false;
      const id = crypto.randomUUID();
      return new Promise((done) => {
        const end = (yes: boolean) => { clearTimeout(t); waiting.delete(id); done(yes); };
        const t = setTimeout(() => end(false), 5_000);
        waiting.set(id, () => end(true));
        chan!.postMessage({ t: "tex-may-run", id, fid: f.fid, rev: f.rev } satisfies TexMayRun);
      });
    },
    on(f: (sha256: string) => void) { told = f; },
    close() { chan?.close(); },
  };
}
