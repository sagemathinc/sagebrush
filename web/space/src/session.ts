// The chat and figure use only this session. Suggestions are optional for a live connection.
export interface AgentSession {
  readonly messages: readonly { from: "you" | "agent"; text: string }[];
  readonly state: "starting" | "ready" | "busy" | "offline";
  readonly suggestions?: readonly string[];
  send(text: string): void;
  onChange(f: () => void): () => void;
  stop(): void;
}

// Both keyboards share this queue. A session may notify synchronously inside send.
export function conversation(session: AgentSession, draw: () => void) {
  const pending: string[] = [];
  let sending = false;
  function changed() {
    if (sending) return;
    sending = true;
    try {
      while (session.state === "ready" && pending.length) session.send(pending.shift()!);
    } finally {
      sending = false;
      draw();
    }
  }
  const off = session.onChange(changed);
  return {
    get messages() { return session.messages; },
    get suggestions() { return session.suggestions ?? []; },
    get state() { return session.state; },
    get status() {
      const line = { starting: "Starting the agent…", ready: "Agent", busy: "The agent is working…", offline: "Agent offline" };
      return line[session.state] + (pending.length ? ` · ${pending.length} queued` : "");
    },
    send(text: string) {
      if (!text.trim() || session.state === "offline") return;
      pending.push(text.trim());
      changed();
    },
    stop() { pending.length = 0; off(); session.stop(); },
  };
}
