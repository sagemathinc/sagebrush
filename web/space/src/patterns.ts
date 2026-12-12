// The only programs the viewer can start by itself. They also serve as the initial text of real code objects.
// Each has a small preview on the same domain. The full-size run is exactly the text in the editor.
export const patterns = {
  julia: {
    lang: "python", preview: 72,
    text: `import numpy as np
n = 384  # preview
c = -0.8 + 0.156j
x = np.linspace(-1.65, 1.65, n)
z = x + 1j * x[:, None]
light = np.zeros(z.shape)
for i in range(32):
    inside = np.abs(z) < 2
    light += inside
    z = np.where(inside, z*z + c, 3)
cmap = "magma"
np.sqrt(light)`,
  },
  waves: {
    lang: "matlab", preview: 48,
    text: `n = 256;  % preview
t = (0:n-1) * (2*pi/n);
[x, y] = meshgrid(t, t);
r = cos(2*x) + cos(2*y);
a = exp(-32*sin(4*r).^2);
b = (cos(x).*cos(y)).^2;
cat(3, .07+.1*b, .11+.46*a, .24+.48*a+.2*b)`,
  },
  cells: {
    lang: "python", preview: 32,
    text: `import numpy as np
n = 128  # preview
rule = 110
row = np.zeros(n, dtype=int)
row[n//2] = 1
rows = []
for i in range(n):
    rows.append(row)
    k = 4*np.roll(row, 1) + 2*row + np.roll(row, -1)
    row = (rule >> k) & 1
cmap = "plasma"
np.array(rows)`,
  },
  motifs: {
    lang: "python", preview: 32,
    text: `import numpy as np
n = 128  # preview
rule = 30
row = np.zeros(16, dtype=int)
row[13] = 1
rows = []
for i in range(16):
    rows.append(row)
    k = 4*np.roll(row, 1) + 2*row + np.roll(row, -1)
    row = (rule >> k) & 1
t = (np.arange(n)+0.5)/n
x, y = np.meshgrid(t, t)
cells = np.array(rows)[(16*y).astype(int), (16*x).astype(int)]
wave = np.abs(y-.5-.35*np.sin(4*np.pi*x)) < .035
u, v = 2*x % 1, 2*y % 1
tile = np.abs(np.minimum(u*u+v*v, (1-u)**2+(1-v)**2)-.25) < .05
a, b = (x-.5)/.43, (y-.5)/.43
curve = np.abs(4*a**3-3*a - (2*b**2-1)) < .16
ink = np.hstack((cells, wave, tile, curve))
np.stack((1-.6*ink, 1-.5*ink, 1-.4*ink), axis=2)`,
  },
};

export function preset(nd) {
  return nd.kind === "code" && Object.hasOwn(patterns, nd.pattern) ? patterns[nd.pattern] : null;
}

// On an explicit Run a preset can still offer a draft after its parameters are edited. Remove the marker
// to run just once. Ordinary code objects may have side effects and are always run exactly once.
export function previewCode(nd) {
  const p = preset(nd);
  if (!p || p.lang !== nd.lang || typeof nd.text !== "string") return null;
  const line = /^n = (\d+);? +[#%] preview$/m;
  const size = line.exec(nd.text);
  if (!size || Number(size[1]) <= p.preview) return null;
  return nd.text.replace(line, size[0].replace(size[1], String(p.preview)));
}

// Unconfigured spaces get editable programs without adding boards to a file or to its layout.
// Export materializes the bound programs as ordinary code nodes.
export function defaults(nodes) {
  const ids = new Set(nodes.map(n => n.id));
  return [["julia", "Julia nebula"], ["waves", "Resonance"], ["motifs", "Group motifs"]].map(([pattern, title]) => {
    let id = "@" + pattern;
    while (ids.has(id)) id += "_";
    const { text, lang } = patterns[pattern];
    return { id, title, pattern, lang, text, kind: "code", group: "Patterns" };
  });
}

export function defaultBindings(extra) {
  return { sky: extra[0].id, ground: extra[1].id, sides: extra[2].id };
}
