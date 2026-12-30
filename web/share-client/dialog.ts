// The Share dialog's file list and upload (share-ux-plan r2 §1, §3, §4): drawn
// from metadata only (no file is read to open it), virtualized rows in one
// stable order, the files the notebook uses pre-checked as the analysis finds
// them (picker.ts, shared with Download's), each with why, and an upload of an
// immutable snapshot of the checks, reading only the checked files.
//
// One open belongs to one notebook (#172 r2's review, CORR-172, item 2): its
// identity is taken when it opens, checked after every wait and at Upload, and
// a switch of notebooks closes the dialog (the page waits for an upload to end
// first: idle(), invalidate()).  While uploading, the dialog can't be closed:
// a close that gets through (a second Esc, a programmatic close) shows it again,
// and opening Share again only shows it (UI-4, UI-B1).
import { createPicker, type PickerHost } from "./picker";
import { AUTHOR_HINT, dayOf, type LazyFile, type LinkKind, type LinksEnd } from "./upload";
import { published, shareNow, when, type Opened } from "./versions";

/** What a link of each kind lets be read (design/e2e-encryption.md, "Two kinds of link"): said before anything is sent, and on the link. */
export const KIND_SAYS: Record<LinkKind, string> = {
  private: "Anyone with the link can read this. Sagebrush's servers can't.",
  public: "Anyone with the link can read this, and so can Sagebrush.",
};
export const KINDS = {
  plan: "Private links come with a plan or a trial.",
  ended: "A new version of a private link needs a plan or a trial. This one stays as it is.",
  // (the plan, or the site licence, is over, and it's known since when: for 30 days others still have the link, then its owner only)
  until: (day: string) => `You can no longer create or update private links. This link opens for others until ${day}. After that only you can open it. A new version needs a plan or a trial.`,
  closed: "You can no longer create or update private links.",
  again: "With a plan or a site licence it opens for others again.",
  onlyYou: "Only you can open this now. Sagebrush's servers can't read it.",
  // (it isn't known here whether others can open it: another account's link, or the site didn't say)
  sealed: "Sagebrush's servers can't read it.",
  keep: "Keep this link: Sagebrush doesn't have its key and can't show it again on another device.",
  keyless: "This private link's key isn't in this browser, so the link can't be shown here, or get a new version.",
  works: "It still works for whoever has it.",
  instead: {
    private: "This makes a new, private link. The public one works until you end it, and what was public may have been copied.",
    public: "This makes a new, public link, which Sagebrush can read. The private one works until you end it.",
  } as Record<LinkKind, string>,
  insteadStays: "This makes a new, public link, which Sagebrush can read. The private one stays until you end it.",
  still: {
    private: (at: string, opens: Opens = null) => `The private link you had, ${at}, ${opens === true ? "still works" : opens === false ? "is still there, though only you can open it now" : "is still there"}. End it? That can't be undone.`,
    public: (at: string) => `The public link you had, ${at}, still works, and Sagebrush can read it. End it? That can't be undone.`,
  } as Record<LinkKind, (at: string, opens?: Opens) => string>,
  gone: { private: "The private link you had has ended.", public: "The public link you had has ended. What was public may have been copied." } as Record<LinkKind, string>,
  notOver: (works: boolean) => `It couldn't be ended${works ? ": it still works" : ""}. Try again in a moment.`,
  another: (works: boolean) => `This link belongs to another account, so it wasn't ended${works ? ": it still works" : ""}. Sign in to that account to end it.`,
  notFound: "Sagebrush's server doesn't find this link now, so it couldn't be ended.",
  doubt: "Sagebrush's server says that this link is public, though it was made as a private one here. No new version goes to it. Make a new link, and end this one.",
};
/** Where a site has private links beside the public ones: the notebook's own link's kind, and the choice for a new one. */
/** Whether others can open a private link now, as the site says of this account's own; "theirs": it isn't one of this account's; null: not known */
export type Opens = boolean | "theirs" | null;
export interface ShareKinds {
  /** whether the person may make a private one now ("unknown": it couldn't be asked, which is neither) */
  may: () => "yes" | "no" | "unknown";
  /** once the plan of who is signed in has ended, where that is known: till when their own private links open for others */
  ends: () => LinksEnd | null;
  /** …and of the link it has, or of one it had */
  opens: (id?: string) => Opens;
  /** of the link it has, as made or as its key here says; and the site says that it's private, though nothing here does. (That one is
   *  public is never taken from the site where anything here says private.) */
  kind: () => LinkKind;
  isPrivate: () => void;
  /** a private one whose key isn't in this browser */
  keyless: () => boolean;
  /** of the try that got no answer (after unsure() said there is one) */
  tried: () => LinkKind;
  /** a private one's list of files, from what the site has of it */
  open: (c: any) => Promise<Opened>;
  /** the links it had before, not yet settled; ending one, for everybody ("there": it couldn't be; "another": it's another account's; "gone": the server doesn't find it, which isn't proof that it ended); and leaving it be */
  before: () => { id: string; kind: LinkKind }[];
  end: (id: string) => Promise<"ended" | "gone" | "there" | "another">;
  leave: (id: string) => void;
}

export interface ShareDialogHost extends Omit<PickerHost, "notebook"> {
  dlg: HTMLDialogElement;
  /** the notebook: its file name in the share, and its bytes */
  notebook: () => { path: string; data: Uint8Array };
  /** made ready just before the notebook is taken for a share: its images read again (#1872), so what is shared is
   * what the workspace has now; none: nothing to do */
  prepareNotebook?: () => Promise<void>;
  /** one file's bytes at upload; throws if it is no longer the file listed (fid) */
  readFile: (f: { path: string; fid?: string }) => Promise<Uint8Array>;
  upload: (o: { files: LazyFile[]; title: string; license: string; author: string; kind?: LinkKind; anew?: boolean }, progress: (done: number, total: number) => void) => Promise<{ url: string; again: boolean; frozen?: string; version?: string }>;
  /** the notebook's edit history as a file to publish with it (a .sbreplay, up to now), or null where it has none */
  history?: () => Promise<{ path: string; data: Uint8Array; versions: number } | null>;
  /** (tests only) every row of the file list shown, and the list open */
  allFiles?: () => boolean;
  /** the notebook's published link, if it has one (its share_id), else null */
  published?: () => string | null;
  /** whether an earlier first upload of it may have been published, though no answer came (its record is kept) */
  unsure?: () => Promise<boolean>;
  /** private links beside the public ones, asked as it opens (its elements are the dialog's); none: every link is public */
  kinds?: () => ShareKinds | null;
}

/** A link as the screen has it: a private one's key is in what is copied, and in nobody's picture of the screen. */
const shownAs = (url: string) => url.replace(/#k=.*/, "#…");
const $ = (root: ParentNode, sel: string) => root.querySelector(sel) as HTMLElement;
export function createShareDialog(h: ShareDialogHost) {
  const d = h.dlg;
  const btn = $(d, "#shareupload") as HTMLButtonElement, prog = $(d, "#shareprogress"), out = $(d, "#shareresult");
  const closeBtn = d.querySelector("form button") as HTMLButtonElement | null;
  const linkBtn = d.querySelector("#sharelink") as HTMLButtonElement | null;
  // (who it's by, as typed, shown on the page as "by …": any names, or none; never the account's name.  A notebook
  // published before starts with its latest version's, unless the person types first)
  const authorIn = $(d, "#shareauthor") as HTMLInputElement;
  authorIn.placeholder = AUTHOR_HINT;
  authorIn.addEventListener("input", () => (authorIn.dataset.typed = "1"));
  let authorOpen = 0;
  let busy = false;
  let idleWaiters: (() => void)[] = [];
  // (the link this open published, until the notebook's own record of it is read at the next open)
  let publishedNow: string | null = null;
  const link = () => publishedNow ?? h.published?.() ?? null;
  // (edit history: off unless checked, each open; said plainly either way, with what checking it adds)
  const hist = d.querySelector("#sharehist") as HTMLInputElement | null, histNote = d.querySelector("#sharehistnote") as HTMLElement | null;
  let histFile: Promise<{ path: string; data: Uint8Array; versions: number } | null> | null = null;
  // (unchecked: no line, the empty box says it)
  const NO_HISTORY = "";
  if (hist && histNote) {
    if (!h.history) hist.closest("label")!.hidden = histNote.hidden = true;
    hist.addEventListener("change", async () => {
      histNote.hidden = !hist.checked;
      if (!hist.checked) { histNote.textContent = NO_HISTORY; return; }
      histNote.textContent = "History up to this version is included. It can contain text you later deleted.";
      const f = await (histFile ??= h.history!().catch(() => null));
      if (!hist.checked) return;
      histNote.textContent = f
        ? `History up to this version is included (${f.versions} versions). It can contain text you later deleted. Adds ${h.fmtSize(f.data.length)}.`
        : "This notebook has no edit history here to include.";
    });
  }
  // (the Link tab, one screen: one link card, one status line, and one button, shown only when there is something to
  // publish: every publish is a version, the link always shows the latest)
  const card = { link: $(d, "#sharecardlink") as HTMLAnchorElement, none: $(d, "#sharecardnone"), copy: $(d, "#sharecardcopy") as HTMLButtonElement, more: $(d, "#sharecardmore") as HTMLButtonElement, menu: $(d, "#sharecardmenu"), version: $(d, "#shareversionlink") as HTMLButtonElement };
  const state = $(d, "#sharestate"), optsum = $(d, "#shareoptsum"), filesum = $(d, "#sharefilesum");
  let pubOpen = 0, count = 0, upToDate = false, optsTouched = false, frozenNow: string | null = null;
  // (its first upload may have been published, no answer came: said until it's known, never "Not published yet")
  let unsure = false;
  const CHECKING = "Checking…";
  // (what a new link is to be; `anew`: one is made though it has one, the other kind, or the key of the one it has is elsewhere)
  let K: ShareKinds | null = null;
  let choice: LinkKind = "public", anew = false;
  // (the site calls a link public that was made as private here: nothing goes to it)
  let doubt = false;
  const kindBox = $(d, "#sharekind") as HTMLFieldSetElement, kindNote = $(d, "#sharekindnote"), kindBack = $(d, "#sharekindback") as HTMLButtonElement, keepNote = $(d, "#sharekeep"), other = $(d, "#sharekindother") as HTMLButtonElement, beforeBox = $(d, "#sharebefore");
  const radios = [...d.querySelectorAll<HTMLInputElement>("#sharekind input")];
  const drawKind = () => {
    if (!K) return;
    const has = !!link(), may = K.may(), ends = K.ends(), kind = K.kind(), opens = K.opens(), keyless = has && K.keyless(), stuck = keyless || (has && doubt);
    // (chosen between only while there is a choice: not of a link it has, nor of a try that may have made one)
    kindBox.hidden = has && !(stuck && !unsure);
    for (const r of radios) { r.checked = r.value === choice; r.disabled = busy || (unsure && r.value !== choice) || (r.value === "private" && may === "no"); }
    ($(d, "#sharekindplan")).hidden = may !== "no";
    kindNote.hidden = !(has && anew) || stuck;
    if (!kindNote.hidden) kindNote.firstChild!.textContent = (choice === "public" && opens !== true ? KINDS.insteadStays : KINDS.instead[choice]) + " ";
    kindBack.hidden = unsure;
    kindBack.disabled = other.disabled = busy;
    keepNote.hidden = !has || kind !== "private";
    // (what may not be: a new version of a private one once the plan has ended)
    const ended = has && kind === "private" && may === "no";
    keepNote.textContent = doubt ? KINDS.doubt : (keyless ? KINDS.keyless + (opens === true ? ` ${KINDS.works}` : "") : KINDS.keep) + (!ended || opens === "theirs" ? "" : opens === false ? `${ends ? ` ${KINDS.closed}` : ""} ${KINDS.again}` : opens && ends ? ` ${KINDS.until(dayOf(ends.at))}` : keyless ? "" : ` ${KINDS.ended}`);
    if (ended && !anew) btn.hidden = true;
    other.hidden = stuck || unsure || anew || (kind === "public" && may === "no");
    other.textContent = kind === "public" ? "Make a private link instead…" : "Make a public link instead…";
    if (has) { who.firstChild!.textContent = doubt ? "Made as a private link. " : `${kind === "private" ? "Private" : "Public"} link. ${kind === "public" || opens === true ? KIND_SAYS[kind] : opens === false ? KINDS.onlyYou : KINDS.sealed} `; card.link.parentElement!.hidden = keyless; cardBox.append(keepNote); }
    else who.firstChild!.textContent = "Whoever has the link can also run it and make a copy. ";
  };
  /** Each of the links it had before: asked once whether it ends, and what became of it said. */
  const drawBefore = () => {
    if (!K) return;
    beforeBox.replaceChildren(...K.before().map(({ id, kind }) => {
      const row = document.createElement("div"), say = document.createElement("span"), end = document.createElement("button"), leave = document.createElement("button");
      row.dataset.id = id;
      end.type = leave.type = "button";
      say.textContent = KINDS.still[kind](`${location.host}/s/${id}`, K!.opens(id)) + " ";
      end.textContent = "End it";
      leave.textContent = "Keep it";
      end.onclick = async () => {
        end.disabled = leave.disabled = true;
        const is = await K!.end(id).catch(() => "there" as const);
        if (is === "ended") row.replaceChildren(KINDS.gone[kind]);
        else { say.textContent = (is === "another" ? KINDS.another(kind === "public") : is === "gone" ? KINDS.notFound : KINDS.notOver(kind === "public" || K!.opens(id) === true)) + " "; end.disabled = leave.disabled = false; }
      };
      leave.onclick = () => { K!.leave(id); row.remove(); };
      row.append(say, end, " ", leave);
      return row;
    }));
  };
  for (const r of radios) r.addEventListener("change", () => { if (r.checked) choice = r.value as LinkKind; showButton(); });
  if (other) {
    other.addEventListener("click", () => { if (!K) return; card.menu.hidden = true; card.more.setAttribute("aria-expanded", "false"); choice = K.kind() === "public" ? "private" : "public"; anew = true; out.textContent = ""; showButton(); btn.focus(); });
    kindBack.addEventListener("click", () => { anew = false; showButton(); });
  }
  /** What a new one is to be until the person says: private for whoever may have one, and where that isn't known (then the site is
   *  asked as it's made, and nothing goes in its place). */
  const startKind = () => { anew = false; if (K) { choice = K.may() === "no" ? "public" : "private"; anew = !!link() && (K.keyless() || doubt); drawBefore(); } };
  const sayUnsure = () => {
    unsure = true;
    if (K) { choice = K.tried(); anew = !!link(); }
    state.textContent = anew ? `A new ${choice} link may have been made: the site's answer didn't arrive. Try again to get it.` : "It may have been published: the site's answer didn't arrive. Try again to get its link.";
    showButton(); draw();
  };
  const label = () => (unsure && (!link() || anew) ? "Try again" : K && (anew || !link()) ? (choice === "private" ? "Make private link" : anew ? "Make public link" : "Publish link") : link() ? (count ? `Publish version ${count + 1}` : "Publish new version") : "Publish link");
  // (the button shows unless the share is up to date and nothing in Options was changed)
  const showButton = () => { btn.hidden = !busy && !!link() && upToDate && !optsTouched && !anew; btn.textContent = busy ? "Publishing…" : label(); drawKind(); };
  const cardBox = $(d, "#sharecard"), who = $(d, "#sharewho"), stateRow = $(d, ".sharestaterow");
  const setCard = (url: string | null) => {
    cardBox.hidden = !url;
    card.link.hidden = card.copy.hidden = card.more.hidden = !url;
    card.none.hidden = !!url;
    // (the line on who can see it: in the card once there is a link; before, under the button, saying "once")
    who.firstChild!.textContent = url ? "Anyone with the link can view, run and copy it, and Sagebrush can read it. " : "Once published, anyone with the link can view, run and copy it, and Sagebrush can read it. ";
    who.classList.toggle("under", !url);
    if (url) cardBox.append(who); else stateRow.after(who);
    card.menu.hidden = true;
    card.more.setAttribute("aria-expanded", "false");
    if (url) { card.link.href = url; card.link.textContent = shownAs(url).replace(/^https?:\/\//, ""); }
    drawKind();
  };
  const copyTo = async (text: string, b: HTMLButtonElement, done = "Copied") => {
    try { await navigator.clipboard.writeText(text); b.textContent = done; } catch { b.textContent = "Couldn't copy"; }
    setTimeout(() => (b.textContent = b === card.copy ? "Copy" : "Copy a link to this version only"), 2000);
  };
  card.copy.addEventListener("click", () => { const u = link(); if (u) void copyTo(u, card.copy); });
  card.more.addEventListener("click", () => { card.menu.hidden = !card.menu.hidden; card.more.setAttribute("aria-expanded", String(!card.menu.hidden)); });
  card.version.addEventListener("click", () => { if (frozenNow) void copyTo(frozenNow, card.version, "Copied: this version only"); card.menu.hidden = true; });
  // (the published state, in one line: which version and when, and whether it has changed since)
  const showPublished = async (url: string) => {
    const me = ++pubOpen, id = new URL(url).pathname.match(/^\/s\/([a-z2-7]{12})/)?.[1];
    setCard(url);
    state.textContent = "Published";
    if (!id) return;
    const p = await published(id, h.notebook(), K?.open).catch(() => null);
    if (me !== pubOpen || !p) return;
    if (K && p.kind && p.kind !== K.kind()) { if (p.kind === "private") K.isPrivate(); else doubt = true; url = link() ?? url; if (!unsure) startKind(); setCard(url); }
    count = p.count;
    frozenNow = p.latest ? new URL(`/s/${id}@${p.latest.slice(0, 16)}`, url).href + new URL(url).hash : null;
    upToDate = p.changed === "";
    if (unsure) return void showButton();
    const at = `Version ${p.count} · ${when(p.latestMs)}`;
    state.textContent = p.changed === "" ? `${at} · up to date` : p.changed ? `You've changed it since version ${p.count}: ${p.changed}` : at;
    showButton();
  };
  // (Options, folded, said in one line: title · license · history · files)
  const licenseIn = $(d, "#sharelicense") as HTMLSelectElement, titleField = $(d, "#sharetitlein") as HTMLInputElement;
  const summarize = () => {
    const n = picker?.selection?.summary(h.bounds()).files ?? 1;
    const lic = licenseIn.selectedOptions[0]?.textContent ?? "";
    filesum.textContent = n <= 1 ? "This notebook" : `This notebook and ${n - 1} more file${n === 2 ? "" : "s"}`;
    optsum.textContent = [titleField.value.trim() || "untitled", licenseIn.value ? lic : "no license", hist?.checked ? "with history" : "no history", n === 1 ? "1 file" : `${n} files`].join(" · ");
  };
  const touched = () => { optsTouched = true; summarize(); showButton(); };
  for (const el of ["#sharetitlein", "#shareauthor"]) $(d, el).addEventListener("input", touched);
  for (const el of ["#sharelicense", "#sharehist"]) $(d, el).addEventListener("change", touched);
  // (Add files…: the picker opens only on demand, the notebook and the files it uses shown; the rest by search)
  const pickerBox = $(d, "#sharepicker"), addFiles = $(d, "#shareaddfiles") as HTMLButtonElement, search = $(d, "#sharesearch") as HTMLInputElement;
  let query = "";
  addFiles.addEventListener("click", () => { pickerBox.hidden = !pickerBox.hidden; addFiles.setAttribute("aria-expanded", String(!pickerBox.hidden)); if (!pickerBox.hidden) { draw(); search.focus(); } });
  search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); $(d, "#sharelist").scrollTop = 0; draw(); });
  // (License's ⓘ: one sentence on "None given" and the policies, in place)
  const licInfo = $(d, "#sharelicinfo"), licPop = $(d, "#sharelicpop");
  licInfo.addEventListener("click", () => { licPop.hidden = !licPop.hidden; licInfo.setAttribute("aria-expanded", String(!licPop.hidden)); });
  // (the tabs: Link, Download, Quick link; one shown at a time)
  const tabs = [["#sharetab-link", "#shareup"], ["#sharetab-dl", "#sharepanel-dl"], ["#sharetab-quick", "#sharepanel-quick"]].map(([t, p]) => [$(d, t), $(d, p)] as const).filter(([t]) => t); // (the Agents page's dialog has none of them: it publishes a link)
  const showTab = (k: number) => tabs.forEach(([t, p], i) => { t.setAttribute("aria-selected", String(i === k)); p.hidden = i !== k; });
  tabs.forEach(([t], k) => t.addEventListener("click", () => showTab(k)));
  const picker = createPicker(d, "share", { ...h, notebook: () => { const nb = h.notebook(); return { path: nb.path, size: nb.data.length }; } }, () => busy, (s) => {
    btn.disabled = busy || !!s.over;
    if (!busy) d.dataset.files = picker?.selection?.state ?? ""; // (the Agents page's shows what the analysis said by it)
    // (under the list, what will be shared: the checked files, not the list's length)
    $(d, "#sharecount").textContent = `Sharing ${s.files} file${s.files === 1 ? "" : "s"}${s.sizesKnown ? ` · ${h.fmtSize(s.bytes)}` : ""}${s.over ? ` — ${s.over}` : ""}`;
    summarize();
  },
    (r) => !!(h.allFiles?.() || r.notebook || r.checked || r.reason || (query && r.path.toLowerCase().includes(query))),
    // (a changed file selection is a change to publish, as an edited title is)
    () => touched());
  const { status, draw } = picker;

  const setBusy = (b: boolean) => {
    busy = b;
    btn.setAttribute("aria-busy", String(b));
    $(d, "#sharelist").setAttribute("aria-busy", String(b));
    btn.classList.toggle("busy", b);
    showButton();
    for (const id of ["#shareall", "#sharenone", "#sharetitlein", "#shareauthor", "#sharelicense", "#shareaddfiles", "#sharesearch"]) ($(d, id) as HTMLInputElement).disabled = b;
    if (hist) hist.disabled = b;
    card.more.disabled = b;
    // (Copy link closes the dialog: not while uploading, CORR-172, item 4)
    if (linkBtn) linkBtn.disabled = b;
    if (closeBtn) {
      closeBtn.disabled = b;
      closeBtn.title = b ? "Publishing…" : "Close";
    }
    draw();
    if (!b) for (const f of idleWaiters.splice(0)) f();
  };
  // (closing is refused while uploading, UI-4)
  d.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  d.addEventListener("close", () => {
    // (the browser fires close as a queued task: one that arrives once the dialog is open again
    // belongs to a close before this open, which has already reset everything for itself; acting
    // on it would drop the new open's list, train 4's web-sync)
    if (d.open) return;
    // (a close that got through anyway, a second Esc whose cancel can't be refused, or a
    // programmatic close: shown again, the upload's state as it is, UI-B1)
    if (busy) {
      setTimeout(() => busy && !d.open && d.showModal(), 0);
      return;
    }
    picker.reset();
  });

  async function open() {
    // (while uploading, Share only shows the dialog, the upload's own state: UI-B1)
    if (busy) {
      if (!d.open) d.showModal();
      return;
    }
    if (h.notebookId() !== null) {
      publishedNow = null;
      out.textContent = "";
      prog.textContent = "";
      if (hist && histNote) { hist.checked = false; histNote.textContent = NO_HISTORY; histFile = null; }
      const now = link();
      pubOpen++;
      count = 0; upToDate = false; optsTouched = false; frozenNow = null; unsure = doubt = false;
      K = h.kinds?.() ?? null;
      startKind();
      showTab(0);
      licPop.hidden = true; licInfo.setAttribute("aria-expanded", "false");
      if (histNote) histNote.hidden = true;
      (d.querySelector("#shareopts") as HTMLDetailsElement).open = false;
      pickerBox.hidden = true; addFiles.setAttribute("aria-expanded", "false"); search.value = ""; query = "";
      if (h.allFiles?.()) { (d.querySelector("#shareopts") as HTMLDetailsElement).open = true; pickerBox.hidden = false; }
      if (now) void showPublished(now);
      else { setCard(null); state.textContent = h.unsure ? CHECKING : "Not published yet"; }
      showButton();
      const me = ++authorOpen;
      // (said only once what is kept here of an earlier try has been read)
      const known = (say: () => void) => { if (me === authorOpen && !link() && state.textContent === CHECKING) say(); };
      // (one it has, and a try of another in its place)
      if (now && K) void h.unsure?.().then((is) => { if (is && me === authorOpen && !busy) sayUnsure(); }, () => {});
      if (!now) void h.unsure?.().then((is) => known(() => { if (is) sayUnsure(); else state.textContent = "Not published yet"; }), () => known(() => { state.textContent = "This browser couldn't check whether it was published. Publish link finds its link, if it was."; }));
      authorIn.value = "";
      delete authorIn.dataset.typed;
      // (and its title: a notebook published before keeps its published title, unless the person types another.
      // Marked, so the page doesn't put the notebook's name over it)
      const titleIn = $(d, "#sharetitlein") as HTMLInputElement;
      delete titleIn.dataset.published;
      delete titleIn.dataset.typed;
      titleIn.oninput = () => (titleIn.dataset.typed = "1");
      const id = now ? new URL(now).pathname.match(/^\/s\/([a-z2-7]{12})/)?.[1] : null;
      if (id) void shareNow(id).then(async (c) => (c?.kind === "private" ? K?.open(c) : c)).then((c) => {
        if (me === authorOpen && !authorIn.dataset.typed && typeof c?.manifest?.author === "string") authorIn.value = c.manifest.author;
        // (only over the page's default, the notebook's name, or nothing: never over a title typed or set meanwhile)
        const untouched = titleIn.value === "" || titleIn.value === titleIn.dataset.nameDefault;
        if (me === authorOpen && !titleIn.dataset.typed && untouched && typeof c?.manifest?.title === "string" && c.manifest.title) { titleIn.value = c.manifest.title; titleIn.dataset.published = "1"; }
      }, () => {});
    }
    // (not to be pressed before the files are listed: there's nothing yet to publish. The list's first drawing lets it be.
    //  What was chosen the last time goes first, with its count: opened again at once, no close may have come between)
    picker.reset();
    btn.disabled = true;
    $(d, "#sharecount").textContent = "";
    summarize();
    await picker.open("Share");
    // (the summary once the page has set the title: the notebook's name, or the published title read back)
    setTimeout(summarize, 0);
    setTimeout(summarize, 600);
  }

  btn.addEventListener("click", async () => {
    if (!picker.selection || busy) return;
    // (the selection is this notebook's: never another's bytes with its files, CORR-172, item 2)
    if (!picker.mine()) {
      out.textContent = "The notebook changed since Share was opened: open Share again.";
      return;
    }
    // (its images read again first, then the notebook as it is now, bounded like any file, CORR-172, item 3; the publish
    //  is reserved before that read, so a second click meanwhile does nothing, and every way out before it starts lets it go)
    setBusy(true);
    // (a read that fails lets the reservation go, as every other way out before the start does)
    try { await h.prepareNotebook?.(); } catch (e: any) {
      setBusy(false);
      out.textContent = `Couldn't read the notebook's images: ${e?.message ?? e}. Nothing was published.`;
      return;
    }
    if (!d.open || !picker.mine()) {
      if (d.open) out.textContent = "The notebook changed since Share was opened: open Share again.";
      setBusy(false);
      return;
    }
    const nb = h.notebook();
    const max = h.bounds().maxFileBytes;
    if (max !== undefined && nb.data.length > max) {
      out.textContent = `This notebook (${h.fmtSize(nb.data.length)}) is larger than your plan's largest file.`;
      setBusy(false);
      return;
    }
    const { snap, stillRunning } = picker.take();
    const title = ($(d, "#sharetitlein") as HTMLInputElement).value;
    const license = ($(d, "#sharelicense") as HTMLSelectElement).value;
    const author = authorIn.value;
    out.textContent = "";
    if (stillRunning) status.textContent = state.textContent = "Finding the files stopped: publishing what you checked.";
    try {
      const files: LazyFile[] = snap.map((r) => (r.notebook ? { path: nb.path, size: nb.data.length, read: async () => nb.data } : { path: r.path.replace(/^\/+/, ""), size: r.size, read: () => h.readFile(r) }));
      // (the history as it is at this publish, made now: nothing after it)
      if (hist?.checked && h.history) {
        const f = await h.history();
        if (f) files.push({ path: f.path, size: f.data.length, read: async () => f.data });
      }
      const r = await h.upload({ files, title, license, author, ...(K ? { kind: anew || !link() ? choice : K.kind(), anew } : {}) }, (done, total) => {
        prog.textContent = total ? `uploading ${h.fmtSize(done)} of ${h.fmtSize(total)}` : "";
      });
      prog.textContent = "";
      // (said only once it is true, UI-B3)
      if (stillRunning) status.textContent = "Finding the files stopped: what you checked was published.";

      publishedNow = r.url;
      // (said once it is true, in the one status line: this version's number, and the link (the latest) copied; this
      // version's own link is in the card's ⋯ menu and under Your shares, never piled up here)
      const n = r.again ? (count ? count + 1 : 0) : 1;
      let copied = false;
      try { await navigator.clipboard.writeText(r.url); copied = true; } catch {}
      unsure = anew = doubt = false;
      setCard(r.url);
      drawBefore();
      count = n; upToDate = true; optsTouched = false; frozenNow = r.frozen ?? null;
      const made = (n: number) => `${K?.kind() === "private" && n === 1 ? "Private link made" : n ? `Published version ${n}` : "Published"} · ${copied ? "link copied" : "copy the link above"}`;
      state.textContent = made(n);
      // (the same outcome, with the link, kept out of sight and out of the live announcement (the status line says
      // it): what scripts and tests read back after a publish)
      const sr = document.createElement("span");
      sr.className = "sharesr";
      sr.setAttribute("aria-hidden", "true");
      sr.append(r.again && n > 1 ? `Published version ${n}. ` : "Published. ", copied ? "Link copied: " : "Link: ", Object.assign(document.createElement("a"), { href: r.url, textContent: shownAs(r.url), tabIndex: -1 }));
      out.replaceChildren(sr);
      // (and the count read back: a publish from another device meanwhile corrects it)
      void showPublished(r.url).then(() => { if (state.textContent?.endsWith("up to date")) state.textContent = made(n && count); });
    } catch (e: any) {
      prog.textContent = "";
      if (e?.unsure) {
        if (stillRunning) status.textContent = "Finding the files stopped.";
        // (a link it has already: what the site has now says whether the new version is there)
        const mine = link();
        if (mine && !anew) void showPublished(mine);
        else sayUnsure();
      } else if (e?.settled) {
        // (the site said what became of the try before this, or of the link: what the notebook has now is what's shown)
        if (stillRunning) status.textContent = "Finding the files stopped.";
        publishedNow = null; unsure = false; doubt = !!e.doubted; startKind(); count = 0; upToDate = false; frozenNow = null;
        const now = link();
        if (now) void showPublished(now);
        else { pubOpen++; setCard(null); state.textContent = "Not published yet"; }
      } else {
        // (refused for certain, an earlier try's fate with it: no longer "may have been")
        if (unsure && (e?.code === "plan" || e?.code === "unknown")) { unsure = false; startKind(); const now = link(); if (now) void showPublished(now); else state.textContent = "Not published yet"; }
        if (stillRunning) status.textContent = state.textContent = "Finding the files stopped: nothing was published.";
      }
      // (a message that says what happened and what to do next (`plain`: a share deleted, its link let go) stands alone)
      out.textContent = e?.plain ? String(e.message) : (e?.unsure ? "No answer from the site: " : "Publishing failed: ") + (e?.message ?? e);
    } finally {
      picker.selection?.thaw();
      setBusy(false);
    }
  });

  return {
    open,
    /** a switch of notebooks: this notebook's open ends (call after idle()) */
    invalidate() {
      if (busy) return;
      picker.reset();
      if (d.open) d.close();
    },
    /** resolves once no upload is running */
    idle(): Promise<void> {
      return busy ? new Promise((r) => idleWaiters.push(r)) : Promise.resolve();
    },
    get busy() {
      return busy;
    },
    /** the notebook the current selection was made for */
    get notebook() {
      return picker.notebook;
    },
    get selection() {
      return picker.selection;
    },
    get analyzing() {
      return picker.analyzing;
    },
    get generation() {
      return picker.generation;
    },
  };
}
