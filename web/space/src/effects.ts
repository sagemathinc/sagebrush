import * as THREE from "three";

function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// Soft silhouettes projected along the key light onto each stand's floor,
// with a tighter patch at the foot. All share one draw call. No shadow map
// or per-frame pass. The projection is only needed when the layout changes.
export function standShadows(scene, sun) {
  const map = paint(128, 128, (g) => {
    g.filter = "blur(8px)";
    g.fillStyle = "#fff"; g.fillRect(18, 18, 92, 92);
  });
  // As with the ribbons, bias the depth test against the very large floor
  // triangles. A small lift alone can lose the entire shadow at grazing angles.
  const material = new THREE.MeshBasicMaterial({ map, color: 0x091331, transparent: true, opacity: 0.24, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const plane = new THREE.PlaneGeometry();
  let batch;
  return (objects, show: boolean) => {
    if (batch) { scene.remove(batch); batch.dispose(); batch = null; }
    if (!show || !objects.length) return;
    batch = new THREE.InstancedMesh(plane, material, objects.length * 3);
    batch.name = "stand shadows";
    const dx = -sun.position.x / sun.position.y, dz = -sun.position.z / sun.position.y, m = new THREE.Matrix4();
    let count = 0;
    for (const o of objects) {
      const [, foot] = o.userData.post;
      if (!foot.visible) continue;
      const { x, y, z } = o.position, { width, height } = o.children[0].geometry.parameters;
      const base = y + foot.position.y, rise = y - base;
      // Local x runs along the slab, local y runs along the light's projection.
      batch.setMatrixAt(count++, m.set(width * 1.4, height * dx * 1.4, 0, x + dx * rise,
        0, 0, 1, base + 0.04, 0, height * dz * 1.4, 0, z + dz * rise, 0, 0, 0, 1));
      const halfPost = (rise - height / 2) / 2;
      batch.setMatrixAt(count++, m.set(0.45, 2.7 * halfPost * dx, 0, x + dx * halfPost,
        0, 0, 1, base + 0.04, 0, 2.7 * halfPost * dz, 0, z + dz * halfPost, 0, 0, 0, 1));
      batch.setMatrixAt(count++, m.set(2.9, 0, 0, x, 0, 0, 1, base + 0.04, 0, -1.9, 0, z, 0, 0, 0, 1));
    }
    batch.count = count;
    scene.add(batch);
  };
}

// Keep text untouched. A slightly larger, inside-out box shows just its rim.
// Only the selection gets the soft spill, a blurred quad behind the slab.
export function focusLights() {
  const rim = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
  const hover = rim(), selected = rim();
  hover.name = "hover rim"; selected.name = "selection rim";
  const map = paint(256, 256, (g) => {
    g.shadowColor = "#fff"; g.shadowBlur = 26;
    g.fillStyle = "#fff"; g.fillRect(41, 41, 174, 174);
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  glow.name = "selection glow";
  return {
    clear() { hover.removeFromParent(); selected.removeFromParent(); glow.removeFromParent(); },
    theme(dark: boolean) {
      hover.material.color.set(dark ? 0xffce66 : 0xe4520c);
      selected.material.color.set(dark ? 0xeaffff : 0x145bd6);
      glow.material.color.set(dark ? 0x00eaff : 0x159fff);
    },
    mark(o, value: number) {
      const slab = o.children[0], { width, height, depth } = slab.geometry.parameters;
      for (const m of [hover, selected, glow]) if (m.parent === slab) m.removeFromParent();
      if (!value) return;
      const border = value >= 0.4 ? selected : hover;
      border.scale.set(width + 0.18, height + 0.18, depth + 0.08);
      slab.add(border);
      if (border === selected) {
        glow.scale.set(width * 1.5, height * 1.5, 1);
        glow.position.z = -depth / 2 - 0.01;
        slab.add(glow);
      }
    },
  };
}

// The same moving strip of ink wraps both the floor ribbons and the
// straight lines in air. Animate one texture transform, even for many links.
export function linkInk() {
  const ink = paint(128, 1, (g) => {
    const ramp = g.createLinearGradient(0, 0, 128, 0);
    for (const [at, alpha] of [[0, 0.45], [0.55, 0.45], [0.89, 1], [0.98, 1], [1, 0.45]])
      ramp.addColorStop(at, `rgba(255,255,255,${alpha})`);
    g.fillStyle = ramp; g.fillRect(0, 0, 128, 1);
  });
  ink.wrapS = THREE.RepeatWrapping;
  return ink;
}
