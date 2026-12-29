// OpenRouter's answer to "Sign in with OpenRouter" (web/agents/om/or-signin.ts), which sent the person here with a code in the
// address. In the head: the code is taken out of the address and its history entry at once, and kept for the tab that asked,
// if one did. At the end of the body, the same file again: what the person is told.
(() => {
  const ASKED = "sb-openrouter-asked", ANSWER = "sb-openrouter-answer", OPEN_MS = 2 * 3600000;
  if (!document.body) {
    const q = new URLSearchParams(location.search), code = q.get("code"), state = q.get("state");
    history.replaceState(null, "", location.pathname);
    let said = code ? "nobody" : "none";
    try {
      const asked = JSON.parse(localStorage.getItem(ASKED) || "null") || {}, at = state && Object.hasOwn(asked, state) ? asked[state] : 0;
      if (code && code.length <= 2000 && typeof at === "number" && Date.now() - at < OPEN_MS) {
        delete asked[state];
        localStorage.setItem(ASKED, JSON.stringify(asked));
        // (each in a place of its own: another tab's may be waiting too)
        localStorage.setItem(`${ANSWER}-${state}`, JSON.stringify({ code, at: Date.now() }));
        said = "yes";
      }
    } catch { said = "nobody"; }
    window.__said = said;
    return;
  }
  const [head, then] = {
    yes: ["Back to Sagebrush", "Your key is waiting in the tab you came from. You can close this one."],
    none: ["Nothing was allowed", "OpenRouter gave no key. You can close this tab, and sign in again from Sagebrush if you want to."],
    nobody: ["No tab of Sagebrush asked for this", "Nothing was kept. Sign in again from Sagebrush, in this same browser, or paste a key there."],
  }[window.__said] ?? ["", ""];
  document.getElementById("said").textContent = head;
  document.getElementById("then").textContent = then;
})();
