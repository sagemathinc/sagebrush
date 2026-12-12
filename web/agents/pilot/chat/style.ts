// The conversation pane's own rules (classes pc-*), added once to the page by mountChat. The turn, tool, prompt and
// diff rules are the Agents page's (the shell's chat.css); these lay out the pane and draw what it adds.
export const CSS = `
.quote-ref { border: 1px dashed var(--line, #e2dfd6); border-radius: 6px; padding: 0 5px; color: var(--muted, #6b6458); font-size: 12px; white-space: nowrap; }
.pc { display: flex; flex-direction: column; min-height: 0; flex: 1; position: relative; }
.pc-stream { flex: 1; overflow: auto; padding: 12px 14px; min-height: 0; }
.pc-empty { color: var(--muted, #6b6458); padding: 24px 4px; }
.pc-newer { position: absolute; left: 50%; transform: translateX(-50%); bottom: 132px; border-radius: 14px; box-shadow: 0 2px 10px rgba(0,0,0,.12); z-index: 3; }
.pc-small { font-size: 12px; color: var(--muted, #6b6458); }
.pc-sp { flex: 1; }
.pc-msg { font-size: 13px; border: 1px solid var(--line, #e2dfd6); border-radius: 10px; padding: 8px 12px; margin: 10px 0; background: #fbfaf7; }
.pc-msg.in { border-left: 3px solid #6a5acd; }
.pc-msg.out { border-left: 3px solid #9aa3a0; margin-left: 32px; }
.pc-dir { color: #6a5acd; font-weight: 600; }
.pc-msg.out .pc-dir { color: #6b6458; }
.pc-msg-body p { margin: 4px 0; }
.pc-sheet textarea, .pc-sheet select { width: 100%; box-sizing: border-box; }
.pc-receipt { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; margin: 8px 0; padding: 6px 10px; border-radius: 10px; background: #eef5f1; border: 1px solid #cfe3d7; }
.pc-receipt.declined, .pc-receipt.refused { background: #f6f4ef; border-color: var(--line, #e2dfd6); }
.pc-seal { font-weight: 700; color: #2e7d32; }
.pc-receipt.declined .pc-seal, .pc-receipt.refused .pc-seal { color: #8a8478; }
.pc-receipt pre, .pc-statement { background: #1f1d1a; color: #e9e6dc; padding: 8px 10px; border-radius: 8px; font-size: 12px; white-space: pre-wrap; margin: 6px 0; }
.pc-queue[hidden] { display: none; }
.pc-queue { border-top: 1px solid var(--line, #e2dfd6); padding: 6px 12px; background: #fffaf0; display: grid; gap: 4px; font-size: 13px; }
.pc-q { display: flex; gap: 8px; align-items: center; }
.pc-q button { margin-left: auto; }
.pc-acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 6px 12px; border-top: 1px solid var(--line, #e2dfd6); }
.pc-acts:empty { display: none; }
.pc-state { font-size: 11px; border-radius: 8px; padding: 0 6px; background: #f0eee8; }
.pc-state.q { background: #fff1cc; color: #9a5b00; }
.pc-state.d, .pc-state.a { background: #e6f4e4; color: #2e7d32; }
.pc-danger { color: #b3261e; border-color: #e2b9b0; }
.pc-compose { display: flex; gap: 8px; padding: 8px 12px 4px; align-items: flex-end; }
.pc-box { flex: 1; min-width: 0; border: 1px solid #d5d1c4; background: #fff; border-radius: 12px; padding: 6px 10px; box-shadow: 0 1px 6px #0000000d; }
.pc-box:focus-within { border-color: #b5b0a0; }
.pc-compose[hidden] { display: none; }
.pc-hint { font-size: 12px; color: var(--muted, #6b6458); padding: 0 12px 8px; min-height: 16px; }
.pc-sheet { position: absolute; inset: 0; background: rgba(31,29,26,.35); display: flex; align-items: flex-end; justify-content: center; z-index: 6; }
.pc-sheet-card { background: #fff; border-radius: 14px 14px 0 0; padding: 14px 16px; width: 100%; max-width: 560px; display: grid; gap: 8px; box-shadow: 0 -6px 24px rgba(0,0,0,.15); }
.pc-sheet-card h4 { margin: 0; font-size: 15px; }
.pc-sheet-card label { display: grid; gap: 4px; font-size: 13px; color: var(--muted, #6b6458); }
.pc-sheet .row { display: flex; gap: 8px; }
.pc-msg { padding: 4px 10px; margin: 6px 0; }
.pc-line { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.pc-who { border: 0; background: none; padding: 0; color: var(--acc, #2f5d50); font-weight: 600; cursor: pointer; flex: none; }
.pc-who:hover { text-decoration: underline; }
.pc-subj { border: 0; background: none; padding: 0; text-align: left; flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; color: inherit; }
.pc-msg.open .pc-subj { white-space: normal; font-weight: 600; }
.pc-line time.ta { font-size: 12px; color: var(--muted, #6b6458); flex: none; cursor: pointer; }
.pc-meta { display: grid; grid-template-columns: max-content 1fr; gap: 2px 10px; font-size: 12px; color: var(--muted, #6b6458); margin: 6px 0 2px; }
.pc-meta dt { font-weight: 600; }
.pc-meta dd { margin: 0; }
.pc-msg.waiting { border-style: dashed; }
.pc-turnhead { display: flex; align-items: baseline; gap: 8px; font-weight: 600; font-size: 14px; margin: 4px 0 4px; padding-left: 8px; border-left: 3px solid transparent; }
.pc-turnhead.p-high { border-left-color: #c77700; }
.pc-turnhead.p-low .pc-turnsubj { color: #7d776c; font-weight: 500; }
.pc-turnsubj { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pc-more { display: block; margin: 0 auto 10px; }
.pc-more[hidden] { display: none; }
.pc-qnote { font-weight: 600; }
`;
