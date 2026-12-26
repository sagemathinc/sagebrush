import { figureJSON } from "./figure.mjs";
import { needsOnce } from "../needs-once.js";
import { keepChunks } from "../keep-chunk.js";
const modules = new Map();
const renderer = (url) => {
  const used = keepChunks("sagebrush-plotly.js");
  if (!modules.has(url)) modules.set(url, import(url).then((m) => (used(), m), (e) => { modules.delete(url); throw navigator.onLine === false ? new Error(needsOnce("Plotly")) : e; }));
  return modules.get(url);
};

// A disconnected cell gives up its plot immediately. A late import or render cannot resurrect it.
export class PlotlyOutput extends HTMLElement {
  connectedCallback() {
    const epoch = this.epoch = (this.epoch ?? 0) + 1;
    this.savedFigure = this.figure;
    if (this.savedPng) this.showSavedImage();
    this.ready = Promise.resolve().then(() => typeof this.rendererUrl === "function" ? this.rendererUrl() : this.rendererUrl).then(renderer).then(async (m) => {
      if (!this.isConnected || epoch !== this.epoch) return;
      delete this.dataset.error;
      this.view = m.mount(this, this.figure, (png) => {
        this.savedPng = png;
        this.savedFigure = this.figure;
        this.onImage?.(png);
      });
      await this.view.ready;
    }).catch((e) => {
      if (!this.isConnected || epoch !== this.epoch) return;
      this.view?.dispose(); this.view = null;
      const message = document.createElement("p");
      message.textContent = `Plotly figure could not be shown: ${String(e?.message ?? e).slice(0, 200)}`;
      this.replaceChildren();
      if (this.savedPng && this.savedFigure === this.figure) this.showSavedImage();
      this.appendChild(message);
      this.dataset.error = "true";
      throw e;
    });
    // Keep the import refusal observable. A previously saved image of this
    // same figure remains usable for reading and exporting while offline.
    this.ready.catch(() => {});
  }
  showSavedImage() {
    const image = new Image();
    image.className = "sb-plotly-static";
    image.alt = "Saved Plotly figure";
    image.style.display = "block";
    image.src = "data:image/png;base64," + this.savedPng;
    this.appendChild(image);
  }
  disconnectedCallback() {
    this.epoch = (this.epoch ?? 0) + 1;
    this.view?.dispose(); this.view = null;
  }
  async prepareImage() {
    try { await this.ready; }
    catch (error) {
      if (this.savedPng && this.savedFigure === this.figure) return this.savedPng;
      throw error;
    }
    return this.view?.capture();
  }
  update(value) {
    this.figure = figureJSON(value);
    this.savedPng = null;
    if (!this.view) this.replaceChildren();
    this.onFigure?.(this.figure);
    this.ready = this.view ? this.view.update(this.figure) : this.ready;
    this.ready?.catch(() => {});
    return this.ready;
  }
}
if (!customElements.get("sb-plotly-output")) customElements.define("sb-plotly-output", PlotlyOutput);
