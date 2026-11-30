// What a person signs in the pilot: the statement shown in full, then signed with a device key made in the page
// (ECDSA P-256, WebCrypto, not extractable) and verified at once, as the real flow will be signed with the person's
// passkey or device key. The demo's key lives only in this tab; nothing is sent anywhere.

export interface Receipt { id: string; t: number; title: string; statement: string; keyId: string; sig: string; outcome: "signed" | "declined" | "refused" }

let key: Promise<{ pair: CryptoKeyPair; id: string }> | null = null;
const b64u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The tab's device key, made once: its pair and a short id (the first bytes of its public key's SHA-256). */
export function deviceKey() {
  key ??= (async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
    const id = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", raw)).slice(0, 4), (x) => x.toString(16).padStart(2, "0")).join("");
    return { pair, id };
  })();
  return key;
}

/** The signing sheet over `host`: the statement, "Sign with this device", Cancel. Resolves to the receipt (declined if
 *  cancelled), or null if the sheet couldn't be shown. */
export function sign(host: HTMLElement, title: string, statement: string, now: number): Promise<Receipt | null> {
  return new Promise((resolve) => {
    const id = `sig-${Math.random().toString(36).slice(2, 8)}`;
    const sheet = document.createElement("div");
    sheet.className = "pc-sheet";
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-label", `Sign: ${title}`);
    sheet.innerHTML = `<div class="pc-sheet-card"><h4></h4>
      <div class="pc-small">You are signing exactly this. The agent's host checks the signature before it acts.</div>
      <pre class="pc-statement"></pre>
      <div class="pc-small pc-key">Device key …</div>
      <div class="row"><button class="primary small pc-go">Sign with this device</button><button class="small pc-no">Cancel</button></div></div>`;
    // (the title and the statement as text, never markup)
    sheet.querySelector("h4")!.textContent = `Sign: ${title}`;
    sheet.querySelector(".pc-statement")!.textContent = statement;
    host.append(sheet);
    const go = sheet.querySelector<HTMLButtonElement>(".pc-go")!, no = sheet.querySelector<HTMLButtonElement>(".pc-no")!;
    void deviceKey().then((k) => { sheet.querySelector(".pc-key")!.textContent = `Device key ${k.id} · this browser`; });
    go.focus();
    const done = (r: Receipt) => { sheet.remove(); resolve(r); };
    no.onclick = () => done({ id, t: now, title, statement, keyId: "", sig: "", outcome: "declined" });
    sheet.addEventListener("keydown", (ev) => { if (ev.key === "Escape") no.click(); });
    go.onclick = async () => {
      go.disabled = no.disabled = true;
      go.textContent = "Waiting for your device…";
      try {
        const k = await deviceKey(), data = new TextEncoder().encode(statement);
        // (a beat for the device's own prompt, as a passkey would show one)
        await new Promise((r) => setTimeout(r, 600));
        const s = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k.pair.privateKey, data);
        const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k.pair.publicKey, s, data);
        done({ id, t: now, title, statement, keyId: k.id, sig: b64u(s), outcome: ok ? "signed" : "refused" });
      } catch {
        done({ id, t: now, title: `${title}: this browser couldn't sign`, statement, keyId: "", sig: "", outcome: "refused" });
      }
    };
  });
}
