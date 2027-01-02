// The styles of the page with the coordinator in front (page/lead.ts), put in only where that's on: body.lead. Its colours are the
// page's own.
/** (said with an id, so that the rules for the buttons of the page's own header don't win) */
const HEAD = ":is(#lead-top, #lead-page .lead-head)";
export const LEAD_CSS = `
body.lead :is(#side-agents, #side-places, #side-split) { display: none !important; }
body.lead:not(.file-main) #side-files { display: none; }
body.lead.file-main #side-files { flex: 1 1 auto; }
#lead-projects { flex: 0 1 auto; min-height: 90px; overflow-y: auto; display: flex; flex-direction: column; gap: 2px; }
#lead-projects h2 { margin: 4px 0 2px; padding: 0 9px; font-size: 12px; font-weight: 650; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
.lead-row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 34px; flex: none; border: 0; background: none; border-radius: 7px; padding: 5px 9px; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.lead-row:hover { background: light-dark(#e8e5db, #2c302d); } .lead-row.on { background: light-dark(#e2ded2, #303431); font-weight: 600; }
.lead-row > span:first-of-type { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lead-row.quiet { color: var(--muted); } .lead-row .ic { flex: none; }
body.lead nav.side #lead-files { margin-top: auto; } body.lead nav.side #lead-files ~ .side-tools { margin-top: 0; } body.lead.file-main #lead-files { display: none; }
.lead-n { flex: none; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #b45309; color: #fff; font-size: 12px; font-weight: 700; line-height: 18px; text-align: center; }
:is(#lead-top, #lead-page, #lead-projects) :is(button, input):focus-visible { outline: 2px solid var(--accent2); outline-offset: 1px; }

#lead-top { display: none; }
body.lead.lead-chat main > .top > #lead-top { display: flex; flex: 1 1 100%; min-width: 0; order: -9; } body.lead.lead-chat.lead-more main > .top { flex-wrap: wrap; } @container sb-top (min-width: 481px) { body.lead.lead-chat .top #arts-top { display: none; } }
body.lead.lead-chat:not(.lead-more) main > .top > :not(#lead-top) { display: none !important; }
:is(#lead-top, .lead-head) { align-items: center; gap: 8px; min-height: 38px; container: lead-bar / inline-size; }
.lead-head { display: flex; flex: none; padding: 7px 16px; border-bottom: 1px solid var(--line); background: var(--bg); }
:is(#lead-top, .lead-head) h1 { margin: 0; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 17px; font-weight: 650; }
:is(#lead-top, .lead-head) h1 .ic { color: var(--accent2); margin-right: 6px; vertical-align: -2px; }
:is(#lead-top, .lead-head) small { flex: none; color: var(--muted); font-size: 12.5px; }
:is(#lead-top, .lead-head) .sp { flex: 1; }
:is(#lead-top, .lead-head) button { flex: none; font: inherit; color: inherit; cursor: pointer; white-space: nowrap; }
${HEAD} :is(.lead-menu, .lead-back, .lead-dots, .lead-files) { border: 0; background: none; border-radius: 8px; padding: 4px 8px; min-height: 34px; } ${HEAD} .lead-dots { min-width: 36px; font-size: 18px; line-height: 1; } ${HEAD} :is(.lead-menu, .lead-back, .lead-dots, .lead-files):hover { background: light-dark(#e8e5db, #2c302d); }
${HEAD} .lead-back { color: var(--accent2); margin-left: -8px; }
${HEAD} .lead-menu { display: none; margin-left: -8px; } .lead-menu .ic { display: block; width: 20px; height: 20px; }
body.lead:is(.side-hidden, .side-collapsed) ${HEAD} .lead-menu { display: block; }
${HEAD} .lead-agents { font-size: 13.5px; display: flex; align-items: center; gap: 10px; border: 1px solid var(--line); background: var(--card); border-radius: 18px; padding: 4px 13px; min-height: 32px; font-variant-numeric: tabular-nums; }
${HEAD} .lead-agents:hover { background: var(--side); }
.lead-dot { display: inline-block; flex: none; width: 8px; height: 8px; box-sizing: border-box; border-radius: 50%; margin-right: 6px; vertical-align: 1px; } .lead-dot.work { background: var(--ok); } .lead-dot.stuck { background: light-dark(#b3412f, #ff8a80); } .lead-dot.done { border: 1.5px solid var(--muted); } .lead-dot.away { border: 1.5px dotted var(--muted); }
.lead-btn { border: 1px solid var(--line); background: var(--card); color: inherit; border-radius: 8px; padding: 5px 12px; font: inherit; font-size: 13.5px; cursor: pointer; } .lead-btn:hover { background: var(--side); }

#lead-page { display: none; } body.lead-on #lead-page { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; background: var(--paper, var(--bg)); container: lead-page / inline-size; }
body.lead-on :is(main, #artifacts, #sep-pane, #home) { display: none !important; }
.lead-tools { flex: none; display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 18px 8px; } .lead-tools[hidden] { display: none; }
.lead-tools input { flex: 1 1 150px; min-width: 0; box-sizing: border-box; font: inherit; font-size: 16px; padding: 4px 11px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; }
.lead-seg { display: flex; flex-wrap: wrap; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; } .lead-seg button { flex: 1 0 auto; border: 0; background: var(--card); color: inherit; font: inherit; font-size: 13.5px; padding: 5px 11px; white-space: nowrap; cursor: pointer; } .lead-seg button + button { border-left: 1px solid var(--line); } .lead-seg button[aria-pressed="true"] { background: light-dark(#e2ded2, #303431); font-weight: 600; }
.lead-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 10px 14px; }
.lead-list > .lead-row { display: grid; grid-template-columns: minmax(0, 190px) minmax(0, 1fr) auto; gap: 12px; min-height: 38px; } .lead-list > .lead-row > b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .lead-list > .lead-row > span { color: var(--muted); font-size: 14px; } .lead-row small { color: var(--muted); font-size: 12.5px; }
.lead-none { color: var(--muted); padding: 20px; text-align: center; }
.lead-choose { box-sizing: border-box; margin: 5vh auto 0; width: 100%; max-width: 480px; padding: 24px 10px; } .lead-choose > .ic { width: 34px; height: 34px; color: var(--accent2); } .lead-choose h2 { margin: 6px 0 14px; font-size: 21px; line-height: 1.3; overflow-wrap: anywhere; }
.lead-where { margin-top: 12px; } .lead-set { border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--card); margin-bottom: 12px; } .lead-set .lead-row { border-radius: 0; min-height: 52px; } .lead-set .lead-row + .lead-row { border-top: 1px solid var(--line); } .lead-set b { display: block; font-weight: 600; } .lead-set small { display: block; overflow: hidden; text-overflow: ellipsis; } .lead-set .link { flex: none; color: var(--accent2); text-decoration: underline; text-underline-offset: 2px; }

@media (max-width: 900px) { ${HEAD} .lead-menu { display: block; } .lead-row { min-height: 44px; } #lead-projects { flex: 0 1 auto; } }
@media (max-width: 720px) {
  body.lead.lead-chat main > .top, .lead-head { padding: 4px 10px 4px 14px; }
  :is(#lead-top, .lead-head) { gap: 4px; min-height: 42px; } :is(#lead-top, .lead-head) h1 { font-size: 16px; }
  ${HEAD} button[type] { min-height: 40px; } ${HEAD} .lead-agents { gap: 7px; padding: 6px 11px; font-size: 13px; }
  .lead-tools { padding: 10px 12px 6px; } .lead-tools input { min-height: 40px; } .lead-seg { width: 100%; } .lead-seg button { min-height: 40px; padding-inline: 4px; }
  .lead-list { padding: 0 4px 12px; } .lead-btn { min-height: 40px; }
  .lead-list > .lead-row { grid-template-columns: minmax(0, 1fr) auto; gap: 0 10px; padding-block: 7px; } .lead-list > .lead-row > span { grid-row: 2; grid-column: 1 / -1; }
}
/* (by the room the header has, also beside an open file. What doesn't fit goes in this order: the finished ones, the files (they're
   behind ⋯ too), and only in the narrowest the words, which the button's own name says) */
@container lead-bar (max-width: 700px) { .lead-agents .far { display: none; } }
@container lead-bar (max-width: 480px) { ${HEAD} .lead-files { display: none; } }
@container lead-bar (max-width: 330px) { .lead-agents .w, #lead-top h1 .ic { display: none; } }
`;
