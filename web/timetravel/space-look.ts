// A space (.space.json) as it was: the 3D view in a frame, the same one from version to version, so that one stays where one
// stands. It is only looked at (web/space/src/look.ts): nothing is run or changed there.
/** `show`: done once what is on the screen is this text's: as it looked, or (false) why it can't be shown; never, if another is asked for first. */
export type Look = { el: HTMLElement; show(text: string): Promise<boolean | void>; end(): void };

/** `path`: the space's file, as the live view has it. */
export function spaceLook(path: string): Look {
  const el = Object.assign(document.createElement("div"), { className: "space-look" }), f = document.createElement("iframe");
  const note = Object.assign(document.createElement("p"), { className: "tt-note", hidden: true });
  let space: unknown = null, ready = false, nth = 0, there = (_: boolean) => {};
  el.style.cssText = "flex:1;min-height:0;display:flex;flex-direction:column";
  f.title = `${path.split("/").pop() || path}, as it was`;
  f.style.cssText = "flex:1;min-height:0;width:100%;border:0;display:block";
  f.src = "/space/?embed=1&look=1";
  note.setAttribute("role", "status");
  const post = (m: object) => f.contentWindow?.postMessage({ version: 1, ...m }, location.origin);
  const send = () => { if (ready && space) post({ sagebrush: "space-load", revision: nth, name: path, space, selected: null }); };
  const says = (why: string) => { there(!why); note.hidden = !why; note.textContent = why; f.style.visibility = why ? "hidden" : ""; };
  const heard = (e: MessageEvent) => {
    const m = e.data;
    if (e.source !== f.contentWindow || e.origin !== location.origin || m?.version !== 1) return;
    if (m.sagebrush === "space-ready") { ready = true; send(); }
    else if (m.sagebrush === "space-shown" && m.revision === nth) says(m.error ? `This version can't be shown in 3D: ${m.error}` : "");
    else if (m.sagebrush === "space-read" && Number.isSafeInteger(m.id)) post({ sagebrush: "space-file", id: m.id, error: "a past version reads no files" });
  };
  addEventListener("message", heard);
  el.append(note, f);
  return {
    el,
    show(text) {
      nth++;
      const done = new Promise<boolean>((ok) => { there = ok; });
      try { space = JSON.parse(text); if (!space || typeof space !== "object" || Array.isArray(space)) throw new Error("it isn't a space"); } catch { space = null; says("This version can't be shown in 3D: it isn't a space."); return done; }
      send();
      return done;
    },
    end() { removeEventListener("message", heard); el.remove(); },
  };
}
