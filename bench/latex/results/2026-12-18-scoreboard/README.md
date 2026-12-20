# Scoreboard baseline, 2026-12-18

The first committed run with math in the score (the scorer of #18099). 46 of 108 typeset documents pass (42.6%), text median 0.91; 2,524 formulas aren't drawn. The 2026-12-17 tables were made by the earlier scorer (19.4%), which counted KaTeX's MathML copy of each formula as text.

- **Preview:** b1b874101f, the head of #18025 (TikZ drawing in a lazy chunk), which landed as 3d9eb68f; the CLI built from it with `pnpm run build:cli`.
- **Scorer:** `scoreboard.mjs` at d5c8ddcb (blob 23a149b6), the #18099 scorer before its last round. What landed (2622cd14) also counts a red command inside a script, a `\text` or a bold formula (any `mord` class) as red, so with the landed scorer *red* would come out somewhat higher and *text* could shift slightly. The fidelity and corpus files are the landed ones (`fidelity.mjs` ccd2dc9d, `corpus-large.json` a682635d).
- **Run:** a 16-CPU spot VM, `--jobs 10`, pdfTeX from TeX Live 2023; 4.6 minutes.

Only the tables are committed: the run's `scoreboard.json` lists missing words from the documents, which this repository's added-text checks don't take; it is kept with the run.

The next baseline is to be made with the landed scorer on a master commit.
