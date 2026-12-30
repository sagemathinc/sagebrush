// What is typed in a whiteboard's open note, kept by the one keeper of typed text (agents/page/kept-files.ts, its rules on
// whose it is, how long and how much) till the note is left and saved, and given back when the whiteboard is opened again:
// for a board on its own page or beside a chat (board/page.ts), and for a file's board, which is a frame that keeps nothing
// itself (agents/page/location-file.ts). What the text is, and how it goes back: board/note-kept.ts.
import { fileUnkept, flush, isKept, keepFile, keepInTab, leftFor, mayBeLeft, onUnkept, settling, tabText, takeLeft, takeTab } from "../agents/page/kept-files";
import { HOSTS_FORGOTTEN, UNSAVED_PREFIX } from "../workspace/hostlink/sign-out";

export { BOARD_OF } from "../agents/page/kept-files";

export interface NotesKept {
  /** The text as it is now, kept at once; null: the board has all of it. `name`: the board's, for the person. */
  keep(text: string | null, name?: string): void;
  /** What a page gone before this one left, given to `back` if there is any. `say`: why what is typed can't be kept, as that changes. */
  left(back: (text: string) => void, say?: (why: string) => void): void;
  /** the board isn't shown here any more; what is kept stays */
  end(): void;
}
// (this page's own: its board shown afresh gets it again)
const mine = new Map<string, string>();
if (typeof window !== "undefined") window.addEventListener(HOSTS_FORGOTTEN, () => mine.clear());

/** The keeper of the open notes of the board at `path` of `place`. */
export function keepNotes(place: string, path: string): NotesKept {
  const k = UNSAVED_PREFIX + JSON.stringify([place, path]);
  // (`ready`: not while a text of a page before is being taken, which would be let go for this one)
  let ready = true, on = true, last: { text: string | null; name?: string } | null = null, tell: (() => void) | null = null;
  const put = () => {
    if (!last) return;
    const { text, name } = last;
    last = null;
    if (text === null) mine.delete(k); else mine.set(k, text);
    keepFile(k, text === null ? null : { text, base: null, ...(name ? { name } : {}) });
    if (text !== null) flush();
  };
  // (the tab's own copy, where the browser's storage had no room: kept on at once, as typed when it was)
  const fromTab = (): string | undefined => {
    const at = tabText(k)?.at, v = takeTab(k);
    if (!v) return undefined;
    keepFile(k, v, at);
    if (!isKept(k)) keepInTab(k, v, at);
    return v.text;
  };
  if (typeof window !== "undefined") window.addEventListener("pagehide", put);
  return {
    keep(text, name) { if (!on) return; last = { text, name }; if (ready) put(); },
    left(back, say) {
      if (say) { let was = ""; onUnkept.add((tell = () => { const why = fileUnkept(k); if (on && why && why !== was) say(why); was = why; })); }
      const own = mine.get(k);
      if (own !== undefined) return back(own);
      // (true: there is nothing more to look for)
      const look = async (): Promise<boolean> => {
        try {
          await settling();
          // (only read at first, which takes a moment where another tab writes in this board, and what is typed here is kept
          //  meanwhile. Something typed by then: the other text is for the next opening)
          if (!tabText(k) && !(await leftFor(k, null)) || mine.has(k)) return false;
          ready = false;
          const text = fromTab() ?? (await takeLeft(k, "text"))?.text;
          if (on && text) { mine.set(k, text); back(text); }
          return !!text;
        } catch (e) { console.warn("typed text:", e); return true; } finally { ready = true; put(); }
      };
      // (the page that had it may take a while to be known as gone, after a crash say: looked for a few times more, while
      //  nothing is typed here)
      void (async () => {
        for (let i = 0; on && i < 6; i++) {
          if (!mine.has(k) && await look()) return;
          if (!mayBeLeft(k)) return;
          await new Promise((r) => setTimeout(r, 3000));
        }
      })();
    },
    end() { put(); on = false; if (tell) onUnkept.delete(tell); if (typeof window !== "undefined") window.removeEventListener("pagehide", put); },
  };
}
