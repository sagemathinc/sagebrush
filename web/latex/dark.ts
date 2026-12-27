// What the pages that show the LaTeX editor add to its styles: how it says that its preview is on its way (editor.ts `wait`),
// and the editor on a dark page: its panes, the source's colours and its notices. The page of the document itself stays
// white, as it prints. Beside style.ts, not in it: added by the notebook page's script (boot.ts), and in
// the editor's own page by the build (web/build.ts, frame.html); each rule names <html>, so it counts over style.ts's own wherever the two stand.
export const DARK_CSS = `
/* (over the page to come, taking no room of its own) */
.tex-page .tex-wait { left: 0; z-index: 2; display: flex; align-items: flex-start; justify-content: center; font: 13px/1.4 system-ui, sans-serif; color: #5d645f; opacity: 0; animation: tex-wait .2s .4s forwards; }
.tex-wait > * { flex: none; max-width: calc(100% - 48px); margin-top: 54px; }
.tex-wait:not(.no) > span::before { content: ""; display: inline-block; width: 11px; height: 11px; margin-right: 8px; vertical-align: -1px; border: 2px solid #c9cdc0; border-top-color: #4a6b4a; border-radius: 50%; animation: tex-turn .8s linear infinite; }
.tex-page .tex-right[data-redraw]::before { content: ""; display: block; position: sticky; z-index: 2; top: 10px; width: 10px; height: 10px; box-sizing: border-box; margin: 0 10px -10px auto; border: 2px solid #8f988f; border-top-color: transparent; border-radius: 50%; animation: tex-turn .8s linear infinite; }
.tex-wait.no { flex-wrap: wrap; gap: 0 10px; } .tex-wait.no > button { margin-top: 48px; font: inherit; padding: 4px 10px; border: 1px solid #c9cdc0; border-radius: 6px; background: #fff; color: inherit; cursor: pointer; }
@keyframes tex-wait { to { opacity: 1; } } @keyframes tex-turn { to { transform: rotate(360deg); } }
:root .tex-page { background: light-dark(#eef0f2, #111412); color: light-dark(#222, #e4e6e1); }
:root .tex-page .tex-left { background: light-dark(#fbfbf8, #161917); border-right-color: light-dark(#ccc, #39403a); }
:root .tex-page .tex-right { background: light-dark(#e3e5e8, #0f1210); }
:root .tex-page .tex-src { caret-color: light-dark(#1d2330, #e4e6e1); } :root .tex-page :is(.tex-hl, .tex-ed.bare .tex-src) { color: light-dark(#1d2330, #dfe2dc); }
:root .tex-page .c-cmd { color: light-dark(#2a4d9b, #8fb5f2); } :root .tex-page .c-cmt { color: light-dark(#7a7a72, #8f988f); } :root .tex-page .c-math { color: light-dark(#8a3b12, #e6b673); }
:root .tex-page .c-brace { color: light-dark(#6b6b6b, #a3aba4); } :root .tex-page .c-verb { color: light-dark(#2b6b38, #8fd3a6); }
:root .tex-page .tex-hl .diag-err { color: light-dark(#b3261e, #ff8a80); } :root .tex-page .tex-hl .diag-warn { color: light-dark(#8a5a00, #e3c26b); }
:root .tex-page .tex-banner { background: light-dark(#fff4d6, #332a12); color: light-dark(#222, #f0e6c8); border-bottom-color: light-dark(#e3c96b, #5d4a14); }
:root .tex-page .tex-banner a { color: light-dark(#1a55a8, #8fb5f2); } :root .tex-page .tex-banner-x { color: light-dark(#5a4a12, #d8c890); }
:root .tex-page .tex-conflict { background: light-dark(#fde7e3, #3a2320); border-bottom-color: light-dark(#e0a89c, #6b3e36); }
:root .tex-page .tex-wait { color: light-dark(#5d645f, #a3aba4); } :root .tex-wait.no > button { background: light-dark(#fff, #1d211e); border-color: light-dark(#c9cdc0, #39403a); color: inherit; }
:root .tex-page .toolarge { color: light-dark(#8a3b12, #e6b673); }
:root .tex-page .tex-right > .tex-preview, :root :is(.sb-cm-pop, .sb-cm-sheet, .sb-cm-list, .sb-cm-bubble, .sb-cm-go) { color-scheme: light; color: #222; }
:root .tex-filemenu { background: light-dark(#fff, #1d211e) !important; color: light-dark(#222, #e4e6e1) !important; border-color: light-dark(#c8ccc9, #39403a) !important; }
`;
export function addDark() {
  if (document.getElementById("sb-tex-dark")) return;
  document.head.append(Object.assign(document.createElement("style"), { id: "sb-tex-dark", textContent: DARK_CSS }));
}
