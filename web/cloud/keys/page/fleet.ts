// The signer origin's page (the Dec 12 GPU path, piece 7): where this browser's fleet key is made and used, at
// https://keys(-dev).sagebrush.space/fleet/, an origin of its own, so no other page shares its storage or script.
// This first part is the page itself: it says whether the person is signed in to the signer (GET
// /api/fleet/v1/session, a signer route, same origin) and offers the sign-in. Fleet creation and the host approval come
// in the next changes, here.
//   - Everything it shows is set as text (textContent), never as HTML: the page's CSP also requires Trusted Types, so
//     an HTML sink would throw.
//   - It reads nothing from its URL, and talks only to its own origin (the CSP's connect-src 'self').

const status = document.getElementById("status") as HTMLElement;
const signin = document.getElementById("signin") as HTMLElement;

type Session = { account: string; reauth_ms: number | null; now_ms: number; fresh_ms: number };

async function session(): Promise<Session | null> {
  const r = await fetch("/api/fleet/v1/session", { credentials: "same-origin", cache: "no-store" });
  // (person.ts: no signer session is 401 "unauthenticated"; anything else that isn't 200 is a fault, said as one)
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`the signer answered ${r.status}`);
  const s = (await r.json()) as Session;
  if (typeof s?.account !== "string") throw new Error("the signer's session answer isn't one");
  return s;
}

async function main() {
  try {
    const s = await session();
    if (!s) {
      status.textContent = "Not signed in.";
      signin.hidden = false;
      return;
    }
    status.textContent = "Signed in.";
  } catch (e) {
    status.textContent = `This page couldn't reach Sagebrush: ${String((e as Error)?.message ?? e).slice(0, 200)}`;
  }
}

void main();
