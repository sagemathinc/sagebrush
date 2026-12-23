// The pilot's message editor (G3): Sagebrush's own Notion-like Markdown editor (board/blocks.ts, the one the agents
// page's composer uses), with its keys: Shift+Enter sends (as in Sagebrush's notebooks) and Enter is a new line, or,
// with the "Enter sends" setting (off by default), the other way round as in claude.ai; Alt+Enter queues. A picture
// pasted or dropped goes into the text as an attachment, shown as it will be sent. Used by the chat's composer and by
// every question's own answer.
import { BlockEditor } from "../../board/blocks";
import { render as markdown } from "../../markdown";
import { htmlToMarkdown } from "./selection";

const ENTER_KEY = "pilot-enter-sends";
export const enterSends = () => localStorage.getItem(ENTER_KEY) === "1";
export const setEnterSends = (on: boolean) => localStorage.setItem(ENTER_KEY, on ? "1" : "0");
export const sendKeyHint = () => (enterSends() ? "Enter sends · Shift+Enter for a new line" : "Shift+Enter sends · Enter for a new line");

// (pictures pasted or dropped, by attachment id: the page's own until the backend stores them with the chat)
const attachments: Record<string, Record<string, string>> = {};
let nextId = 1;
/** Markdown as the pilot shows it, pictures attached in this page included */
export const md = (src: string) => markdown(src, { texParens: true, remote: "click", attachments } as Parameters<typeof markdown>[1]);

export type Editor = { el: HTMLElement; get value(): string; set value(v: string); focus(): void; editor: BlockEditor };
export function makeEditor(o: { value?: string; placeholder?: string; onChange?: (v: string) => void; onSend?: () => void; onQueue?: () => void; minRows?: number }): Editor {
  const ed = new BlockEditor(o.value ?? "", {
    render: md,
    placeholder: o.placeholder,
    onChange: (v) => o.onChange?.(v),
    onKey(e) {
      if (e.key !== "Enter" || e.isComposing) return false;
      const plain = !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey, shift = e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;
      if (e.altKey && o.onQueue) return (e.preventDefault(), o.onQueue(), true);
      if (o.onSend && (enterSends() ? plain : shift)) return (e.preventDefault(), o.onSend(), true);
      return false;
    },
  });
  const el = document.createElement("div");
  el.className = "pe";
  el.append(ed.el);
  // (pictures: pasted or dropped files become attachments, in the capture phase, before the editor's own text paste)
  const take = async (files: FileList | null | undefined, ev: Event) => {
    const imgs = Array.from(files ?? []).filter((f) => /^image\//.test(f.type));
    if (!imgs.length) return;
    ev.preventDefault(); ev.stopPropagation();
    for (const f of imgs) {
      const b64 = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.readAsDataURL(f); });
      const id = `pic${nextId++}.${(f.type.split("/")[1] ?? "png").replace(/[^a-z0-9]/g, "")}`;
      attachments[id] = { [f.type]: b64 };
      const v = ed.value;
      ed.value = `${v}${v && !v.endsWith("\n") ? "\n\n" : ""}![${f.name || "picture"}](attachment:${id})\n`;
      o.onChange?.(ed.value);
    }
  };
  // (formatted text pasted, from this page or any other: its Markdown, at the cursor)
  const pasteHtml = (ev: ClipboardEvent) => {
    const html = ev.clipboardData?.getData("text/html"); if (!html || ev.clipboardData?.files.length) return false;
    // (parsed in an inert document: nothing in pasted HTML loads or runs, not even an <img onerror>)
    const md = htmlToMarkdown(new DOMParser().parseFromString(html, "text/html").body);
    if (!md) return false;
    ev.preventDefault(); ev.stopPropagation();
    const ta = ed.field;
    if (ta) { ta.focus(); document.execCommand("insertText", false, md); }
    else { const v = ed.value; ed.value = v + (v && !v.endsWith("\n") ? "\n\n" : "") + md; o.onChange?.(ed.value); }
    return true;
  };
  el.addEventListener("paste", (ev) => { if (!pasteHtml(ev as ClipboardEvent)) void take((ev as ClipboardEvent).clipboardData?.files, ev); }, true);
  el.addEventListener("dragover", (ev) => { if (Array.from((ev as DragEvent).dataTransfer?.items ?? []).some((i) => i.kind === "file")) ev.preventDefault(); });
  el.addEventListener("drop", (ev) => void take((ev as DragEvent).dataTransfer?.files, ev), true);
  if (o.minRows) el.style.minHeight = `${o.minRows * 1.5}em`;
  // (a click in the box's empty space puts the cursor at the end, as in a plain text box)
  el.addEventListener("mousedown", (ev) => { if (ev.target === el || ev.target === ed.el) { ev.preventDefault(); ed.focus("end"); } });
  return { el, editor: ed, get value() { return ed.value; }, set value(v: string) { ed.value = v; }, focus: () => ed.focus("end") };
}

export const EDITOR_CSS = `
.pe { cursor: text; max-height: 40vh; overflow-y: auto; min-height: 1.6em; }
.pe .mb { min-height: 1.4em; }
.pe img { max-width: 100%; max-height: 240px; border-radius: 6px; }
`;
