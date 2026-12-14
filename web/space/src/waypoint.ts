// One billboard for the current stop, reused as the tour advances. Its foot follows the slab even
// during Float / Ground. The number is a real button so a tap, Tab and Enter all work.
import * as THREE from "three";

function light() {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 512;
  const g = c.getContext("2d");
  const glow = g.createLinearGradient(0, 0, 256, 0);
  for (const [x, a] of [[0, 0], [0.31, 0.1], [0.46, 0.65], [0.49, 1], [0.51, 1], [0.54, 0.65], [0.69, 0.1], [1, 0]]) {
    glow.addColorStop(x, `rgba(255,178,35,${a})`);
  }
  g.fillStyle = glow;
  g.fillRect(0, 0, 256, 480);
  g.fillStyle = "#fff9cb";
  g.fillRect(125, 0, 6, 480);
  g.shadowColor = "#ff9d00"; g.shadowBlur = 12;
  g.lineWidth = 5; g.strokeStyle = "#ffcc54";
  for (const r of [60, 110]) {
    g.beginPath(); g.ellipse(128, 480, r, r / 5, 0, 0, Math.PI * 2); g.stroke();
  }
  g.fillRect(20, 478, 216, 4);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthWrite: false, fog: false }));
  beam.center.set(0.5, 1 / 16);
  return beam;
}

export function waypoint(scene, camera, pin: HTMLButtonElement, compass: HTMLElement) {
  const beam = light(), point = new THREE.Vector3(), local = new THREE.Vector3();
  const arrow = compass.querySelector("svg"), range = compass.querySelector("span");
  scene.add(beam);
  beam.visible = false;
  function hide() {
    beam.visible = false;
    compass.hidden = pin.hidden = true;
  }
  function draw(p, height: number) {
    const distance = camera.position.distanceTo(p);
    // Camera matrices normally update at render, a frame too late for a moving label.
    camera.updateMatrixWorld();
    local.copy(p).applyMatrix4(camera.matrixWorldInverse);
    compass.hidden = false;
    arrow.style.transform = `rotate(${Math.atan2(local.x, -local.z)}rad)`;
    const label = `${(distance / 5).toFixed(1)} m`; // five scene units per metre (ground.ts)
    if (range.textContent !== label) range.textContent = label;
    beam.visible = true;
    beam.position.copy(p);
    beam.position.y += height / 2;
    const h = Math.max(2, distance * 0.13);
    beam.scale.set(h / 2, h, 1);
    // The sprite is always upright in camera space, even looking down from the balcony.
    point.copy(beam.position).applyMatrix4(camera.matrixWorldInverse);
    point.y += h * 0.9;
    point.applyMatrix4(camera.projectionMatrix);
    pin.hidden = local.z >= 0 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
    if (!pin.hidden) {
      const x = THREE.MathUtils.clamp((1 + point.x) * innerWidth / 2, 26, innerWidth - 26);
      const y = THREE.MathUtils.clamp((1 - point.y) * innerHeight / 2, 26, innerHeight - 26);
      pin.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
    }
  }
  const hit = (ray) => beam.visible && ray.intersectObject(beam).length > 0;
  return { draw, hide, hit };
}
