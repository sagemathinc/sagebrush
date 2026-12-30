// The buttons of "Where to run a host" (pages.ts): each copies its one line for the person's agent, and says so. Where the
// browser lets no page copy, the line is shown and selected.
for (const b of document.querySelectorAll("button.agent")) {
  const said = b.parentElement.querySelector(".said"), line = b.dataset.line;
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(line);
      said.textContent = "Copied. Paste it to Claude Code or Codex there.";
    } catch {
      said.textContent = line;
      getSelection()?.selectAllChildren(said);
    }
  });
}
