import { figureJSON } from "./figure.mjs";
const modules = new Map();
const renderer = (url) => {
  if (!modules.has(url)) modules.set(url, import(url).catch((e) => { modules.delete(url); throw e; }));
  return modules.get(url);
};

// A disconnected cell gives up its plot immediately. A late import or render cannot resurrect it.
export class PlotlyOutput extends HTMLElement {
  connectedCallback() {
    const epoch = this.epoch = (this.epoch ?? 0) + 1;
    this.ready = renderer(this.rendererUrl).then(async (m) => {
      if (!this.isConnected || epoch !== this.epoch) return;
      delete this.dataset.error;
      this.view = m.mount(this, this.figure, (png) => this.onImage?.(png));
      await this.view.ready;
    }).catch((e) => {
      if (!this.isConnected || epoch !== this.epoch) return;
      this.view?.dispose(); this.view = null;
      this.textContent = `Plotly figure could not be shown: ${String(e?.message ?? e).slice(0, 200)}`;
      this.dataset.error = "true";
      throw e;
    });
    // The output remains readable even when its asset is unavailable. Exports still observe the rejection.
    this.ready.catch(() => {});
  }
  disconnectedCallback() {
    this.epoch = (this.epoch ?? 0) + 1;
    this.view?.dispose(); this.view = null;
  }
  async prepareImage() {
    await this.ready;
    return this.view?.capture();
  }
  update(value) {
    this.figure = figureJSON(value);
    this.onFigure?.(this.figure);
    this.ready = this.view ? this.view.update(this.figure) : this.ready;
    this.ready?.catch(() => {});
    return this.ready;
  }
}
if (!customElements.get("sb-plotly-output")) customElements.define("sb-plotly-output", PlotlyOutput);
