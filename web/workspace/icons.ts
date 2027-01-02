// The page's own line icons, one colour (the text's around them), instead of emoji: those are drawn by each system in its
// own colours and sizes. All on a 24 by 24 grid. `icon` makes one for the page; `iconHtml` the same as HTML, for the
// chat's log, which is made as text: every part of it is from the table below, never from a file, a chat or a host.
const PATHS = {
  bookmark: "M7 3.5h10v17l-5-4-5 4z",
  message: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  chat: "M4 5h16v11H9l-5 4z",
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.5h8.4A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z",
  "folder-open": "M20 10.7V9a1.5 1.5 0 0 0-1.5-1.5h-7.4L9.1 5H4.5A1.5 1.5 0 0 0 3 6.5v11M3 17.5l2.7-5.9a1.5 1.5 0 0 1 1.4-.9h13.3a1 1 0 0 1 .9 1.4l-2.6 6a1.5 1.5 0 0 1-1.4.9H4.5A1.5 1.5 0 0 1 3 17.5z",
  "folder-new": "M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2.5h8.4A1.5 1.5 0 0 1 21 9v8.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM12 10.7v5M9.5 13.2h5",
  file: "M6.5 3H14l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3zM14 3v5h5",
  document: "M6.5 3H14l5 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3zM14 3v5h5M8.5 12.5h7M8.5 16.5h5",
  notebook: "M7 3h11a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 18 21H7zM4 7.5h3M4 12h3M4 16.5h3M11 8h5",
  code: "M8 7.5 3.5 12 8 16.5M16 7.5l4.5 4.5-4.5 4.5",
  diff: "M12 4.5v9M7.5 9h9M7.5 18.5h9",
  image: "M4 5h16v14H4zM4 16l4.5-4.5 4 4 2.5-2.5 5 5M9 8.7v.1",
  board: "M4 4.5h16v15H4zM12 4.5v15M4 12h16",
  space: "M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zM8 14.3c-3 1.7-5 3-4.6 3.7.5.9 4.9-.8 9.8-3.6s8.4-5.7 7.9-6.6c-.4-.7-2.6-.2-5.5 1",
  tex: "M17.5 7.5V5h-11l6 7-6 7h11v-2.5",
  link: "M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8",
  // (My files, a cloud)
  mine: "M7 18.5a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18 10.6a4 4 0 0 1-.5 7.9z",
  menu: "M4 7h16M4 12h16M4 17h16",
  flag: "M6.5 21V4h11.5l-3 4 3 4H6.5",
  laptop: "M5.5 5.5h13v9.5h-13zM2.5 18.5h19",
  computer: "M3.5 4.5h17v11.5h-17zM12 16v4M8.5 20h7",
  trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5a1.5 1.5 0 0 0 1.5 1.5h6.4a1.5 1.5 0 0 0 1.5-1.5L17.5 7M10.2 11v6M13.8 11v6",
  mic: "M12 3.5A2.5 2.5 0 0 1 14.5 6v5.5a2.5 2.5 0 0 1-5 0V6A2.5 2.5 0 0 1 12 3.5zM6 11.5a6 6 0 0 0 12 0M12 17.5V21",
  lock: "M6 10.5h12V20H6zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5",
  pin: "M9 4h6l-1 6 3.5 3.5h-11L10 10zM12 13.5V21",
  upload: "M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19.5h14",
} as const;
export type IconName = keyof typeof PATHS;
const DRAWN = { viewBox: "0 0 24 24", width: "16", height: "16", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };

export const isIcon = (s: string): s is IconName => Object.hasOwn(PATHS, s);
export function icon(name: IconName): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  s.setAttribute("class", "ic"); s.dataset.icon = name;
  for (const [k, v] of Object.entries(DRAWN)) s.setAttribute(k, v);
  p.setAttribute("d", PATHS[name]);
  s.append(p);
  return s;
}
export const iconHtml = (name: IconName): string => `<svg class="ic" data-icon="${name}" ${Object.entries(DRAWN).map(([k, v]) => `${k}="${v}"`).join(" ")}><path d="${PATHS[name]}"/></svg>`;
/** A file's icon, by its name. */
export const fileIcon = (name: string): IconName => (/\.ipynb$/i.test(name) ? "notebook" : /\.(png|jpe?g|gif|webp|svg)$/i.test(name) ? "image" : /\.tex$/i.test(name) ? "tex" : /\.space\.json$/i.test(name) ? "space" : /\.board\.json$/i.test(name) ? "board" : /\.(md|markdown)$/i.test(name) ? "document" : "file");
