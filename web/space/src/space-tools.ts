// Scene tools for one agent session. The pair protocol maps these calls directly:
// space.add_object creates a note (Markdown), code or plot (Sage), returning its document id.
// position is [x,y,z] in space units, otherwise the editor finds a spot in front of you.
// Plot size and focus distance are optional presentation hints in the same units.
// space.update_object replaces the corresponding text or code, keeping the id and position.
// Each change is one checked, undoable edit. A plot uses the most recent matching space.run
// display, so saving or undoing the change includes its output. No object runs on load.
// space.focus takes the viewer to an id. space.run evaluates Sage in this session's worker
// with the viewer's deadline. It returns text, MIME bundles and an error flag.
import { newKernel, run, SCENE } from "./run.ts";
import type { editSpace } from "./edit.ts";

export type Position = [number, number, number];
type ObjectSpec = { title: string; position?: Position } & (
  { kind: "note"; text: string } | { kind: "code"; code: string } | { kind: "plot"; code: string; size?: Position }
);
type Result = { out: string; displays: Record<string, string>[]; error: boolean };
export interface SpaceTools {
  addObject(spec: ObjectSpec): string;
  updateObject(id: string, change: { text: string } | { code: string }): void;
  focus(id: string, distance?: number): void;
  run(code: string): Promise<Result>;
}

export function sceneTools(editor: ReturnType<typeof editSpace>, focus: (id: string, distance?: number) => void,
  changed: (id: string) => void, status: (message: string) => void) {
  let last: { code: string; result: Result; ranAt: number } | undefined;
  let job: AbortController | undefined, kernel: ReturnType<typeof newKernel> | undefined, stopped = false;
  function check() {
    if (stopped) throw Error("Session closed");
    if (job) throw Error("Already running");
  }
  function content(change: { text: string } | { code: string }) {
    if ("text" in change) return { text: change.text };
    const match = last?.code === change.code ? last : null;
    const r = match?.result;
    const display = (mime: string) => r?.displays.findLast((b) => b[mime])?.[mime];
    const scene = display(SCENE);
    return { text: change.code, lang: "sage", ...(match ? { ranAt: match.ranAt } : {}),
      output: r?.out.trimEnd() ?? "", outputError: !!r?.error,
      scene: scene ? JSON.parse(scene) : null, svg: scene ? null : display("image/svg+xml") ?? null, png: display("image/png") ?? null };
  }
  const tools = (request?: symbol): SpaceTools => ({
    addObject(spec) {
      check();
      const data = content(spec);
      const plot = spec.kind === "plot", solid = plot && "scene" in data && !!data.scene;
      const id = editor.insert({ title: spec.title, kind: solid ? "plot3d" : spec.kind === "note" ? "note" : "code",
        ...data, ...(plot && !solid ? { figure: true, size: spec.size ? [...spec.size] : [9, 7.2, 0.25] } : {}) }, spec.position, request);
      changed(id);
      return id;
    },
    updateObject(id, change) {
      check();
      editor.update(id, content(change), request);
      changed(id);
    },
    focus(id, distance) { check(); focus(id, distance); },
    async run(code) {
      check();
      const controller = job = new AbortController();
      last = undefined;
      try {
        kernel ??= newKernel();
        const r = await run(code, "sage", { kernel, signal: controller.signal });
        const result = { out: r.stopped || r.out, displays: r.displays, error: !!(r.stopped || r.error) };
        if (r.stopped && !stopped) status(r.stopped);
        if (!controller.signal.aborted) last = { code, result, ranAt: Date.now() };
        return result;
      } catch (e) {
        close();
        return { out: String(e?.message ?? e), displays: [], error: true };
      } finally {
        job = undefined;
      }
    },
  });
  function close() {
    void kernel?.then((k) => k.close(), () => {});
    kernel = undefined;
  }
  function cancel() {
    job?.abort();
    close();
  }
  return { tools: tools(), forRequest: () => tools(Symbol()), cancel() { if (job) cancel(); }, stop() { stopped = true; cancel(); } };
}
