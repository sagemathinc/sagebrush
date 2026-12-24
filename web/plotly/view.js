// The real renderer and its vendor stay in this lazy entry, never in the notebook page bundle.
// Vendor provenance and license: vendor/plotly/README.md and LICENSE.
import "../vendor/plotly/plotly-sagebrush.min.js";
import { figureJSON } from "./figure.mjs";
import plotlyLicense from "../vendor/plotly/LICENSE" with { type: "text" };
import dependencyNotices from "../vendor/plotly/THIRD-PARTY-NOTICES.txt" with { type: "text" };

// Self-contained exports carry the exact notices with their optional renderer.
export const licenses = Object.freeze({ plotly: plotlyLicense, dependencies: dependencyNotices });

const Plotly = globalThis.Plotly;
if (!Plotly?.react || !Plotly?.toImage || !Plotly?.purge) throw new Error("The bundled Plotly renderer is unavailable");

/** Own one plot's DOM, observers and Plotly resources until its output element is disconnected. */
export function mount(container, initial, onImage = () => {}) {
  let disposed = false, generation = 0, queue = Promise.resolve(), moved = 0;
  const plot = document.createElement("div");
  plot.className = "sb-plotly-live";
  plot.style.cssText = "width:100%;min-height:360px";
  const still = document.createElement("img");
  still.className = "sb-plotly-static";
  still.alt = "Plotly figure";
  container.replaceChildren(plot, still);
  // (`viewed`: only the view moved, so the page's own print shows it; the picture saved with the output stays)
  const captureImage = async (epoch, viewed = false) => {
    if (disposed || epoch !== generation) return;
      const url = await Plotly.toImage(plot, { format: "png", width: Math.max(1, Math.min(2000, Math.round(plot.clientWidth || 640))), height: Math.max(1, Math.min(2000, Math.round(plot.clientHeight || 450))), scale: 1 });
      if (disposed || epoch !== generation) return;
      if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(url)) throw new Error("Plotly did not produce a PNG");
      still.src = url;
      if (!viewed) onImage(url.slice(url.indexOf(",") + 1));
  };
  // (Ctrl+P prints the static picture and can't wait for one to be drawn: it is drawn again shortly after a zoom, a
  // pan, a turn or a legend's click ends.  Its failure leaves the last picture.)
  const viewMoved = (e) => {
    // (the window's size alone: a page of figures isn't drawn again for each)
    if (e?.autosize === true && Object.keys(e).length === 1) return;
    clearTimeout(moved);
    if (disposed) return;
    moved = setTimeout(() => {
      const epoch = generation;
      queue = queue.catch(() => {}).then(() => captureImage(epoch, true).catch(() => {}));
    }, 300);
  };
  const update = (value) => {
    const f = figureJSON(value), epoch = ++generation;
    // Plotly mutates its input: each update gets a fresh validated JSON clone.
    queue = queue.catch(() => {}).then(async () => {
      if (disposed || epoch !== generation) return;
      await Plotly.react(plot, f.data, { ...f.layout, autosize: f.layout.autosize ?? true }, { ...f.config, showLink: false, displaylogo: false, sendData: false, plotGlPixelRatio: 1 });
      if (disposed) { Plotly.purge(plot); return; }
      // (drawing anew may drop its listeners)
      for (const e of ["plotly_relayout", "plotly_restyle", "plotly_update"]) { plot.removeListener(e, viewMoved); plot.on(e, viewMoved); }
      if (epoch !== generation) return;
      await captureImage(epoch);
    });
    return queue;
  };
  const resize = new ResizeObserver(() => {
    if (!disposed && plot._fullLayout) Promise.resolve(Plotly.Plots.resize(plot)).catch(() => {});
  });
  resize.observe(container);
  return {
    ready: update(initial), update,
    capture() {
      const epoch = generation;
      queue = queue.then(() => captureImage(epoch));
      return queue;
    },
    dispose() {
      if (disposed) return;
      disposed = true; generation++;
      clearTimeout(moved);
      resize.disconnect();
      Plotly.purge(plot);
      container.replaceChildren();
    },
  };
}
