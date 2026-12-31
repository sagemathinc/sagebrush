// (tests) The host, for a suite with several browsers on it that isn't about how a new one is let in: the person says yes to
// each at once, on the host itself (sessions.ts: one let in by the code while another is here waits for that).
import { startHost as start } from "../src/main.ts";

export function yesToAll(H) {
  const S = H.transport?.sessions ?? H.sessions;
  if (!S) { setTimeout(() => yesToAll(H), 5); return H; }
  const hello = S.hello.bind(S);
  S.hello = (key, o) => {
    const r = hello(key, o);
    if (!r.ok || !r.device.unanswered) return r;
    S.answerHere(key);
    return { ...r, device: S.here(key) };
  };
  return H;
}
export const startHost = (o) => yesToAll(start(o));
