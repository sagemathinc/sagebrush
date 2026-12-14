// A north-up chart of the current layout. Paint the footprints once per layout, then only the
// moving arrow, field of view and keyboard cursor. Map clicks use the inverse of the same transform.
import * as THREE from "three";
import { sizeOf } from "./sizes.ts";

const W = 220, H = 164;
const colors = ["#61e1ce", "#ffb96e", "#b6a2ff", "#76c5ff", "#ff93af", "#c1df75"];
const clamp = THREE.MathUtils.clamp;

export function navigation(root: HTMLElement, travel: (target: THREE.Vector3, extent?: THREE.Vector3) => void) {
  const map = root.querySelector<HTMLCanvasElement>('[data-c="map"]')!;
  const trigger = root.querySelector<HTMLButtonElement>('[data-c="travel"]')!;
  const list = root.querySelector<HTMLElement>('[data-c="places"]')!;
  const chart = document.createElement("canvas");
  chart.width = map.width = W * 2;
  chart.height = map.height = H * 2;
  const g = chart.getContext("2d")!, ink = map.getContext("2d")!;
  g.scale(2, 2);
  ink.scale(2, 2);
  const center = new THREE.Vector3();
  let scale = 1, dirty = true, cursor: THREE.Vector2 | null = null;
  const X = (x) => W / 2 + (x - center.x) * scale;
  const Z = (z) => H / 2 + (z - center.z) * scale;
  const places: { name: string; bounds: THREE.Box3; members: number[]; color: string }[] = [];
  let boxes: THREE.Box3[] = [];

  function menu(open: boolean) {
    list.hidden = !open;
    trigger.setAttribute("aria-expanded", String(open));
    if (open) list.querySelector("button")?.focus();
    else if (list.contains(document.activeElement)) trigger.focus();
  }
  trigger.onclick = () => menu(!!list.hidden);
  root.addEventListener("pointerdown", (e) => {
    if (!list.hidden && !list.contains(e.target as Node) && !trigger.contains(e.target as Node)) menu(false);
  });
  list.onkeydown = (e) => {
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const buttons = Array.from(list.querySelectorAll("button"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + (e.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length].focus();
  };
  function jump(i: number) {
    const p = places[i];
    if (!p) return;
    menu(false);
    travel(p.bounds.getCenter(new THREE.Vector3()), p.bounds.getSize(new THREE.Vector3()));
  }
  let layoutPositions: Float64Array | null = null;
  function layout(nodes, positions: Float64Array, home: THREE.Vector3, refresh = false) {
    if (!refresh && layoutPositions === positions) return;
    layoutPositions = positions;
    menu(false);
    list.replaceChildren();
    places.length = 0;
    const groups = new Map<string, typeof places[number]>();
    const bounds = new THREE.Box3().expandByPoint(home);
    boxes = nodes.map((nd, i) => {
      // Folders are separate rooms even though their shared group is "directories".
      const room = nd.kind === "dir" || !nd.group;
      const name = room ? nd.title || nd.id : nd.group.split("/")[0] || nd.group;
      const key = room ? "room:" + nd.id : "group:" + name;
      if (!groups.has(key)) {
        const p = { name, bounds: new THREE.Box3(), members: [], color: colors[places.length % colors.length] };
        groups.set(key, p);
        places.push(p);
      }
      const p = groups.get(key)!;
      const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3().fromArray(positions, 3 * i), new THREE.Vector3(...sizeOf(nd)));
      p.members.push(i);
      p.bounds.union(box);
      bounds.union(box);
      return box;
    });
    trigger.disabled = !places.length;
    const span = bounds.getSize(new THREE.Vector3());
    bounds.getCenter(center);
    scale = Math.min((W - 36) / Math.max(12, span.x), (H - 36) / Math.max(12, span.z));
    g.clearRect(0, 0, W, H);
    const labels: number[][] = [];
    places.forEach(({ name, bounds, color, members }, i) => {
      const button = document.createElement("button"), badge = document.createElement("b");
      badge.style.color = color;
      badge.textContent = i < 9 ? String(i + 1) : "•";
      button.append(badge, name);
      button.onclick = () => jump(i);
      list.append(button);
      const x = X(bounds.min.x), z = Z(bounds.min.z);
      const w = X(bounds.max.x) - x, h = Z(bounds.max.z) - z;
      g.beginPath();
      g.roundRect(x - 5, z - 5, w + 10, h + 10, 5);
      g.fillStyle = color + "22"; g.fill();
      g.strokeStyle = color + "96"; g.stroke();
      g.fillStyle = color;
      for (const j of members) {
        const b = boxes[j];
        g.fillRect(X(b.min.x), Z(b.min.z) - 1, Math.max(2, X(b.max.x) - X(b.min.x)), Math.max(2, Z(b.max.z) - Z(b.min.z)));
      }
      if (i < 9) labels.push([x + w / 2, z - 7]);
    });
    const used: number[][] = [];
    labels.forEach(([x, z], i) => {
      if (used.some(([a, b]) => Math.hypot(a - x, b - z) < 17)) return;
      used.push([x, z]);
      g.beginPath(); g.arc(x, z, 8, 0, 2 * Math.PI);
      g.fillStyle = "#0c1c2c"; g.fill();
      g.strokeStyle = g.fillStyle = places[i].color; g.stroke();
      g.textAlign = "center"; g.font = "bold 11px system-ui";
      g.fillText(String(i + 1), x, z + 4);
    });
    dirty = true;
  }
  function point(x, z) {
    map.blur();
    travel(new THREE.Vector3(center.x + (x - W / 2) / scale, 0, center.z + (z - H / 2) / scale));
  }
  map.onclick = (e) => {
    const r = map.getBoundingClientRect();
    point((e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height);
  };
  map.onfocus = () => { cursor = new THREE.Vector2(W / 2, H / 2); dirty = true; };
  map.onblur = () => { cursor = null; dirty = true; };
  map.onkeydown = (e) => {
    if (!cursor || e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? 1 : 6;
    switch (e.key) {
      case "ArrowLeft": cursor.x = Math.max(0, cursor.x - step); break;
      case "ArrowRight": cursor.x = Math.min(W, cursor.x + step); break;
      case "ArrowUp": cursor.y = Math.max(0, cursor.y - step); break;
      case "ArrowDown": cursor.y = Math.min(H, cursor.y + step); break;
      case "Enter": case " ": point(cursor.x, cursor.y); break;
      case "Escape": map.blur(); break;
      default: return;
    }
    dirty = true;
    e.stopPropagation(); e.preventDefault();
  };
  function shortcut(k: string) {
    if (k === "escape" && !list.hidden) menu(false);
    else if (k === "m") { menu(false); map.focus(); }
    else if (k === "t" && places.length) menu(!!list.hidden);
    else if (/^[1-9]$/.test(k) && places[+k - 1]) jump(+k - 1);
    else return false;
    return true;
  }
  let lastX, lastZ, lastAngle, lastFov;
  function draw(camera: THREE.PerspectiveCamera, target: THREE.Vector3) {
    const p = camera.position, angle = Math.atan2(target.x - p.x, p.z - target.z);
    const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
    const x = clamp(X(p.x), 10, W - 10), z = clamp(Z(p.z), 10, H - 10);
    if (!dirty && lastX === x && lastZ === z && lastAngle === angle && lastFov === half) return;
    lastX = x; lastZ = z; lastAngle = angle; lastFov = half; dirty = false;
    ink.clearRect(0, 0, W, H);
    ink.drawImage(chart, 0, 0, W, H);
    ink.save();
    ink.translate(x, z); ink.rotate(angle);
    const cone = ink.createRadialGradient(0, 0, 0, 0, 0, 52);
    cone.addColorStop(0, "#81edffbc"); cone.addColorStop(1, "#81edff12");
    ink.fillStyle = cone;
    ink.beginPath(); ink.moveTo(0, 0); ink.arc(0, 0, 52, -Math.PI / 2 - half, -Math.PI / 2 + half);
    ink.fill();
    ink.beginPath(); ink.moveTo(0, -10); ink.lineTo(7, 7); ink.lineTo(0, 4); ink.lineTo(-7, 7); ink.closePath();
    ink.lineWidth = 2.5; ink.strokeStyle = "#091622"; ink.stroke();
    ink.fillStyle = "#fff"; ink.fill(); ink.restore();
    if (cursor) {
      ink.strokeStyle = "#fff"; ink.lineWidth = 2;
      ink.beginPath(); ink.arc(cursor.x, cursor.y, 6, 0, Math.PI * 2); ink.stroke();
    }
  }
  function clearance(p: THREE.Vector3) {
    let d = Infinity;
    for (const b of boxes) d = Math.min(d, b.distanceToPoint(p));
    return d;
  }
  return { layout, draw, shortcut, clearance };
}
