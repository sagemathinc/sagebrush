// Which chat a dialog is about, in the words its title has (../dialog-head.ts).
import type { About } from "../dialog-head";
import { session } from "./session";
import { hostAgents } from "./state";

export function aboutChat(chat: string): About {
  const on = hostAgents?.agentIn(chat);
  if (on) return { title: on.title, place: `on ${on.host}`, ...(on.handle ? { name: on.handle } : {}) };
  return { title: session.chat(chat)?.title || "This chat", place: "in this browser" };
}
