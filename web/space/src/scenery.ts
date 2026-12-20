// Display only. The worker supplies the colour field. A second layer fades it into
// the horizon and adds stars and the ringed planet without resampling the result.
import * as THREE from "three";

function canvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c.getContext("2d")!;
}
function tile(g: CanvasRenderingContext2D) {
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function panorama(dark: boolean, horizon: number) {
  const w = 1024, h = 768, g = canvas(w, h);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, dark ? "#070d22" : "#a3c4f2");
  sky.addColorStop(0.66, dark ? "#212449" : "#c4dff7");
  sky.addColorStop(0.91, dark ? "#214055" : "#fce6d7");
  sky.addColorStop(1, "#" + new THREE.Color(horizon).getHexString());
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  // A repeatable scattering of stars, thinning towards the poles and the mist at the horizon.
  let seed = 37;
  const random = () => (seed = Math.imul(seed, 16807) >>> 0) / 2 ** 32;
  g.fillStyle = "#fff";
  for (let i = 0; i < 750; i++) {
    const x = random() * w, y = random() * h;
    g.globalAlpha = (0.2 + 0.8 * random()) * Math.sin(Math.PI * y / h);
    g.fillRect(x, y, 1.6, 1.6);
    if (i % 19 === 0) { g.fillRect(x - 3, y, 8, 1); g.fillRect(x, y - 3, 1, 8); }
  }
  g.globalAlpha = 1;
  g.translate(840, 704);
  g.rotate(-0.28);
  const disc = g.createLinearGradient(0, -16, 0, 16);
  disc.addColorStop(0, "#fff");
  disc.addColorStop(1, dark ? "#67c9ff" : "#ffcc80");
  g.fillStyle = disc;
  g.strokeStyle = dark ? "#c1f7ff" : "#fff";
  g.lineWidth = 1.5;
  g.beginPath(); g.ellipse(0, 0, 32, 5, 0, Math.PI, 2 * Math.PI); g.stroke();
  g.shadowColor = dark ? "#66baff" : "#ffbd89";
  g.shadowBlur = 24;
  g.beginPath(); g.arc(0, 0, 16, 0, 2 * Math.PI); g.fill();
  g.beginPath(); g.ellipse(0, 0, 32, 5, 0, 0, Math.PI); g.stroke();
  const t = tile(g);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function decorateSky(material) {
  let theme;
  const backdrop = { value: null };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.backdrop = backdrop;
    shader.fragmentShader = "uniform sampler2D backdrop;\n" + shader.fragmentShader.replace("#include <map_fragment>", `
      #include <map_fragment>
      #ifdef USE_MAP
        vec2 uvSky = vec2((vMapUv.x / 14.0) * 3.0 + 0.25, (vMapUv.y + 3.135) / 3.5 - 1.0);
        vec3 base = texture2D(backdrop, uvSky).rgb;
        float fade = smoothstep(0.0, 0.14, uvSky.y) * (1.0 - smoothstep(0.72, 1.0, uvSky.y));
        diffuseColor.rgb = mix(base, diffuseColor.rgb, fade * 0.67 * diffuseColor.a * (1.0 - smoothstep(0.66, 1.0, base.g)));
        diffuseColor.a = 1.0;
      #endif
    `);
  };
  return (dark, horizon) => {
    if (theme === dark) return;
    theme = dark;
    backdrop.value?.dispose();
    backdrop.value = panorama(dark, horizon);
  };
}

// The four columns of the NumPy sheet tile independently on the sides and posts.
// Share one set of crops across all rooms showing the same sheet.
const names = ["Rule 30", "Sine wave", "Truchet tiles", "Lissajous curve"];
let sheet = "";
const tiles = new Map<number, THREE.CanvasTexture>();
export function motif(nd, image) {
  if (image.src !== sheet) {
    for (const t of tiles.values()) t.dispose();
    tiles.clear();
    sheet = image.src;
  }
  let h = 2166136261;
  for (const c of String(nd.group ?? nd.kind)) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  const i = h % names.length;
  if (!tiles.has(i)) {
    const n = image.height, g = canvas(n);
    g.drawImage(image, n * i, 0, n, n, 0, 0, n, n);
    const t = tile(g);
    t.name = names[i];
    tiles.set(i, t);
  }
  return tiles.get(i);
}
