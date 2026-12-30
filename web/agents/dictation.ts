// Dictation into the Agents page's composer (#1791): a mic button by Send, where the browser can turn speech into
// text (SpeechRecognition). It is off until the person turns it on: the first click says, next to the mic, that the
// voice goes to the browser's speech service (Google's, in Chrome) and asks; the answer is kept in this browser, and
// Turn off (while listening) takes it back. While it listens, what is heard collects in the line by the mic, never in
// the draft: the draft stays the person's alone. Stop (the mic again) puts what was heard at the end of the draft;
// Discard drops it. Sending, another chat, a hidden tab or a failure stop it, and what was heard goes into the draft
// it was spoken for: the words recognized are never lost without the person's Discard (a part still being recognized
// when it stops is). Where the browser
// can't turn speech into text, there is no mic at all. The service gives bare words: spoken.ts writes them, with the marks
// that were said and a sentence's end at a long pause.

import { type Phrase, written } from "./spoken";

import { icon } from "../workspace/icons";

export const DICTATION_COPY = {
  start: "Dictate",
  stop: "Stop dictating and add the words to the message",
  title: "Dictate: speak, then click again to add your words to the message",
  ask: "Dictation sends your voice to your browser's speech service (Google's, in Chrome).",
  turnOn: "Turn on",
  notNow: "Not now",
  listening: "Listening (your browser's speech service)…",
  marks: "You can say “comma”, “period” or “new line”; a pause ends the sentence.",
  turnOff: "Turn off",
  discard: "Discard",
  denied: "The microphone isn't allowed for this page. Allow it in the browser's site settings to dictate.",
  noMic: "No microphone was found.",
  network: "Dictation needs the browser's speech service, which couldn't be reached.",
  failed: "Dictation stopped",
} as const;

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export interface DictationHost {
  /** where the button goes: before this element */
  before: HTMLElement;
  /** the chat whose draft the composer holds: dictation belongs to the one it started in */
  conversation(): string;
  /** that chat's draft, as it is */
  draft(conversation: string): string;
  /** adds words at the end of a chat's draft (the composer's, if that chat is shown) */
  append(conversation: string, text: string): void;
  toast(text: string, ms?: number): void;
}

// (the person turned dictation on in this browser: "1"; absent, it asks first)
const ON_KEY = "sb-dictation-on-v1";
export const dictationOn = () => { try { return localStorage.getItem(ON_KEY) === "1"; } catch { return false; } };
export const setDictation = (on: boolean) => { try { on ? localStorage.setItem(ON_KEY, "1") : localStorage.removeItem(ON_KEY); } catch {} };
/** A choice made in another window, including clearing this site's storage. */
export function onDictationChange(changed: (on: boolean) => void) {
  const other = (e: StorageEvent) => {
    if ((e.key === ON_KEY || e.key === null) && e.storageArea === localStorage) changed(e.newValue === "1");
  };
  window.addEventListener("storage", other);
  return () => window.removeEventListener("storage", other);
}
const join = (a: string, b: string) => (!a ? b : !b ? a : a + " " + b);

export function mountDictation(h: DictationHost) {
  const Ctor = ((globalThis as any).SpeechRecognition ?? (globalThis as any).webkitSpeechRecognition) as (new () => Recognition) | undefined;
  if (!Ctor) return { finish() {}, available: false };
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}) => Object.assign(document.createElement(tag), props);
  const btn = el("button", { id: "mic", type: "button", title: DICTATION_COPY.title });
  btn.append(icon("mic"));
  btn.setAttribute("aria-label", DICTATION_COPY.start);
  btn.setAttribute("aria-pressed", "false");
  // (asked next to the mic, before anything is heard: where the voice goes, Turn on or Not now)
  const ask = el("span", { id: "mic-ask", className: "mic-ask", hidden: true });
  const on = el("button", { type: "button", className: "primary", textContent: DICTATION_COPY.turnOn });
  const not = el("button", { type: "button", textContent: DICTATION_COPY.notNow });
  ask.append(el("span", { textContent: DICTATION_COPY.ask }), " ", on, " ", not);
  /** Asked, or put away: with Escape too (which then stops no turn), or by going on to something else. */
  const asked = (shown: boolean, back = !shown) => {
    ask.hidden = !shown;
    if (shown) ask.setAttribute("role", "dialog"); else ask.removeAttribute("role");
    if (back) btn.focus();
  };
  ask.setAttribute("aria-label", DICTATION_COPY.start);
  document.addEventListener("keydown", (e) => { if (ask.hidden || e.key !== "Escape") return; e.preventDefault(); e.stopPropagation(); asked(false); }, true);
  document.addEventListener("pointerdown", (e) => { if (!ask.hidden && !ask.contains(e.target as Node) && !btn.contains(e.target as Node)) asked(false, false); }, true);
  // (while listening: what is heard so far, and Discard and Turn off; mounted once, so the keyboard stays on them)
  const status = el("span", { id: "mic-status", className: "mic-status", hidden: true });
  status.setAttribute("role", "status");
  const label = el("span", { className: "mic-label", textContent: DICTATION_COPY.listening });
  const heardEl = el("span", { className: "mic-heard" });
  const off = el("button", { type: "button", className: "link", textContent: DICTATION_COPY.turnOff });
  const discard = el("button", { type: "button", className: "link", textContent: DICTATION_COPY.discard });
  const wordsBox = el("span", { className: "mic-words" });
  wordsBox.append(label, " ", heardEl);
  status.append(wordsBox, discard, off);
  h.before.before(btn, ask, status);

  let rec: Recognition | null = null;
  // (the chat it is listening for, and what has been heard for it: final words, and the part still being recognized)
  let conv = "";
  let heard: Phrase[] = [];
  let interim = "";
  /** (when the last phrase was over, and how long the pause after it was, once the next has begun: a part the service
   *  takes back was none) */
  let over = 0, gap: number | null = null, lang = "";
  const paused = () => (gap ??= over ? performance.now() - over : 0);

  function draw() {
    const listening = !!rec;
    btn.classList.toggle("rec", listening);
    btn.setAttribute("aria-pressed", String(listening));
    btn.setAttribute("aria-label", listening ? DICTATION_COPY.stop : DICTATION_COPY.start);
    status.hidden = !listening;
    heardEl.textContent = !listening ? "" : written(interim ? [...heard, { text: interim, after: gap ?? 0 }] : heard, lang, h.draft(conv), false) || (/^en\b/i.test(lang) ? DICTATION_COPY.marks : "");
    heardEl.classList.toggle("hint", listening && !heard.length && !interim);
    // (the last words heard are in sight)
    wordsBox.scrollTop = wordsBox.scrollHeight;
  }
  function start() {
    if (rec) return; // (one at a time)
    let r: Recognition;
    try {
      r = new Ctor!();
      r.continuous = true;
      r.interimResults = true;
      r.lang = lang = navigator.language || "en-US";
    } catch (err) {
      h.toast(`${DICTATION_COPY.failed}: ${(err as Error)?.message ?? err}`, 8000);
      return;
    }
    conv = h.conversation();
    heard = [];
    interim = "";
    over = 0; gap = null;
    r.onresult = (e) => {
      if (rec !== r) return;
      // (new final words added once, from resultIndex; the part still being recognized, from every result not final)
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const text = (res[0]?.transcript ?? "").trim();
        if (text && res.isFinal) { heard.push({ text, after: paused() }); over = performance.now(); gap = null; }
      }
      interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        const text = (res[0]?.transcript ?? "").trim();
        if (text && !res.isFinal) interim = join(interim, text);
      }
      if (interim) paused(); else gap = null;
      draw();
    };
    r.onerror = (e) => {
      if (rec !== r) return;
      // (no speech heard, or stopped here: nothing to say)
      if (e.error === "no-speech" || e.error === "aborted") return;
      h.toast(e.error === "not-allowed" || e.error === "service-not-allowed" ? DICTATION_COPY.denied : e.error === "audio-capture" ? DICTATION_COPY.noMic : e.error === "network" ? DICTATION_COPY.network : `${DICTATION_COPY.failed}: ${e.error}`, 8000);
    };
    // (it ended by itself (silence, a failure): what was heard goes into its draft, never sent)
    r.onend = () => { if (rec === r) finish(); };
    rec = r;
    try {
      r.start();
    } catch (err) {
      rec = null;
      draw();
      h.toast(`${DICTATION_COPY.failed}: ${(err as Error)?.message ?? err}`, 8000);
      return;
    }
    draw();
  }
  /** Stops listening; what was heard (final words only) goes at the end of the draft of the chat it was spoken for. */
  function finish() {
    const r = rec;
    if (!r) return;
    rec = null;
    try { r.abort(); } catch {}
    const words = written(heard, lang, h.draft(conv), true);
    heard = []; interim = "";
    draw();
    if (words) h.append(conv, words);
  }
  /** Discard: listening stops, and what was heard is dropped; the draft is as it was. */
  function drop() {
    const r = rec;
    if (!r) return;
    rec = null;
    try { r.abort(); } catch {}
    heard = []; interim = "";
    draw();
  }
  btn.onclick = () => {
    if (rec) return finish();
    if (dictationOn()) return start();
    asked(!!ask.hidden); // (a second click on the mic puts the question away)
    if (!ask.hidden) setTimeout(() => on.focus(), 0); // (after the click's own handling, which may move focus)
  };
  on.onclick = () => { setDictation(true); asked(false); start(); };
  not.onclick = () => asked(false);
  off.onclick = () => { finish(); setDictation(false); btn.focus(); };
  discard.onclick = () => { drop(); btn.focus(); };
  // (two windows can both be visible. Turn off ends this recording even if Voice is turned on again at once)
  onDictationChange((on) => { if (!on) finish(); });
  // (never in the background: a hidden tab stops listening)
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") finish(); });
  return { finish, available: true };
}
