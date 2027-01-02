// Copies of one indexed body, balls, rods and tubes. The scene gives lengths in
// world units and matrices in column order. All arrays are base64, as in mesh2.
// gen-viewer3d.mjs puts this module in the standalone viewer too.
(function () {
  "use strict";
  if (typeof window === "undefined" || window.SagebrushCopies3d) return;
  const types = ["copies", "balls", "rods", "tube"];
  const lon = 10, lat = 6, sides = 12;
  const sphereVertices = (lat - 1) * lon + 2, sphereTriangles = 2 * (lat - 1) * lon;
  const F = Float32Array, I = Uint32Array;
  const normalFloat = (x) => Math.abs(x) >= 2 ** -126 && Number.isFinite(Math.fround(x));
  const det = (a, i) =>
    a[i] * (a[i + 5] * a[i + 10] - a[i + 6] * a[i + 9]) +
    a[i + 1] * (a[i + 6] * a[i + 8] - a[i + 4] * a[i + 10]) +
    a[i + 2] * (a[i + 4] * a[i + 9] - a[i + 5] * a[i + 8]);

  // Sizes can be known before even decoding the body. bin then verifies the
  // encoding and charges bytes to the same budget as the rest of the scene.
  function check(o, ctx) {
    const { no, bin, color, positions, finiteArray, indicesBelow, spend, spendIdx, charge, mid, sc, span } = ctx;
    const count = (s, stride) => {
      if (typeof s !== "string" || !s.length || s.length % 4) no("has a malformed " + o.type + " array");
      const n = (s.length / 4 * 3 - (s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0)) / (4 * stride);
      if (!Number.isInteger(n)) no("has incomplete " + o.type + " data");
      return n;
    };
    const read = (obj, k, Type, n) => {
      const a = bin(obj, k, Type);
      if (a.length !== n) no("has malformed " + k);
      return a;
    };
    const colors = (obj, n) => {
      if (obj.colors != null) indicesBelow(read(obj, "colors", I, n), 0x1000000, "colors");
    };
    if (!["plain", "porcelain", "metal", "glass", "film"].includes(o.material ?? "plain")) no("has an unknown material");
    if (o.type === "copies") {
      const body = o.of;
      if (body?.type !== "mesh2" || body.wireframe || body.attribute != null || body.color_map != null) {
        no("needs one indexed mesh for copies");
      }
      const n = count(o.matrices, 16), t = count(body.indices, 3), v = count(body.positions, 3);
      charge(n, t);
      spend(v);
      spendIdx(n * t * 3);
      color(body.color, "body");
      if (o.color != null) color(o.color, "copies");
      if (body.flat_shading != null && typeof body.flat_shading !== "boolean") no("has malformed flat shading");
      colors(o, n);
      colors(body, v);
      const a = read(o, "matrices", F, n * 16), p = read(body, "positions", F, v * 3);
      finiteArray(a, "matrices");
      finiteArray(p, "body");
      indicesBelow(read(body, "indices", I, t * 3), v, "body");
      // Transform the body's bounding box, in linear time in vertices + instances.
      const extent = [0, 0, 0];
      for (let i = 0; i < p.length; i++) extent[i % 3] = Math.max(extent[i % 3], Math.abs(p[i]));
      const scaled = new F(16);
      for (let i = 0; i < a.length; i += 16) {
        if (a[i + 3] || a[i + 7] || a[i + 11] || a[i + 15] !== 1 || !normalFloat(det(a, i))) {
          no("needs nonsingular affine matrices within float range");
        }
        for (let k = 0; k < 3; k++) {
          let bound = Math.abs(a[i + 12 + k] - mid[k]);
          for (let j = 0; j < 3; j++) {
            const x = a[i + k + 4 * j];
            bound += Math.abs(x) * extent[j];
            scaled[k + 4 * j] = x * sc[k];
          }
          if (!(bound * sc[k] <= 1e6)) no("has copies far outside the box");
        }
        const d = det(scaled, 0);
        if (!d || !Number.isFinite(d)) no("has a singular matrix in display coordinates");
      }
      return;
    }
    color(o.color, o.type);
    const radius = (r) => {
      if (!(typeof r === "number" && normalFloat(r) && r > 0 && r <= span && sc.every((s) => normalFloat(r * s) && r * s <= 1e6))) {
        no("has a radius outside the drawing range");
      }
    };
    const v = count(o.positions, 3);
    spend(v);
    let pairs;
    if (o.type === "tube") {
      const s = o.sides ?? sides;
      if (!Number.isInteger(s) || s < 3 || s > 32 || v < 2 || o.colors != null) no("has a malformed tube");
      spend(v * sphereVertices + (v - 1) * (4 * s + 2));
      spendIdx(3 * (v * sphereTriangles + (v - 1) * 4 * s));
      for (const r of read(o, "radii", F, v)) radius(r);
    } else {
      radius(o.radius);
      if (o.type === "balls") {
        charge(v, sphereTriangles);
        spend(sphereVertices);
        spendIdx(3 * v * sphereTriangles);
        colors(o, v);
      } else {
        const n = count(o.pairs, 2);
        charge(n, 4 * sides);
        spend(4 * sides + 2);
        spendIdx(3 * n * 4 * sides);
        pairs = read(o, "pairs", I, 2 * n);
        indicesBelow(pairs, v, "rods");
        colors(o, n);
      }
    }
    const p = read(o, "positions", F, 3 * v);
    positions(p, o.type);
    if (o.type === "balls") return;
    for (let j = 0; j < (pairs ? pairs.length / 2 : v - 1); j++) {
      const a = 3 * (pairs ? pairs[2 * j] : j), b = 3 * (pairs ? pairs[2 * j + 1] : j + 1);
      const axis = sc.map((s, k) => Math.fround(p[b + k] - p[a + k]) * s);
      if (!normalFloat(Math.hypot(...axis))) no("has a segment outside the drawing range");
    }
  }

  // Shared unit bodies. Keep the caps' normals separate from the sides'.
  function sphere() {
    const p = [0, 0, 1], idx = [], last = sphereVertices - 1;
    for (let i = 1; i < lat; i++) {
      const phi = Math.PI * i / lat, r = Math.sin(phi);
      for (let j = 0; j < lon; j++) {
        const t = 2 * Math.PI * j / lon, a = 1 + (i - 1) * lon + j, b = 1 + (i - 1) * lon + (j + 1) % lon;
        p.push(r * Math.cos(t), r * Math.sin(t), Math.cos(phi));
        if (i === 1) idx.push(0, a, b);
        if (i === lat - 1) idx.push(a, last, b);
        else idx.push(a, a + lon, b, b, a + lon, b + lon);
      }
    }
    p.push(0, 0, -1);
    return { pos: new F(p), nor: new F(p), idx: new I(idx) };
  }
  function cylinder(s) {
    const p = [], n = [], idx = [];
    for (let z = 0; z < 2; z++) {
      for (let j = 0; j < s; j++) {
        const t = 2 * Math.PI * j / s, x = Math.cos(t), y = Math.sin(t), b = (j + 1) % s;
        p.push(x, y, z);
        n.push(x, y, 0);
        if (!z) idx.push(j, b, j + s, j + s, b, b + s);
      }
    }
    // Cap even the tube segments. The sphere and rings have different
    // tessellations, so at some angles the end is just outside its joint.
    for (let z = 0; z < 2; z++) {
      const k = p.length / 3;
      p.push(0, 0, z);
      n.push(0, 0, 2 * z - 1);
      for (let j = 0; j < s; j++) {
        p.push(p[3 * j], p[3 * j + 1], z);
        n.push(0, 0, 2 * z - 1);
        const a = k + j + 1, b = k + 1 + (j + 1) % s;
        if (z) idx.push(k, a, b);
        else idx.push(k, b, a);
      }
    }
    return { pos: new F(p), nor: new F(n), idx: new I(idx) };
  }

  // Each batch has one indexed body, one display transform per instance and
  // either a colour per instance or the body's original vertex colours.
  function build(o, { decoded, mid, sc, cross, unit, sub, vertexColors, normals }) {
    const data = decoded.get(o), batches = [];
    function batch(mesh, count, color) {
      const colors = vertexColors({ color }, count);
      const packed = data.colors;
      if (o.colors) {
        for (let j = 0; j < count; j++) {
          const c = packed[j];
          colors.set([c >> 16, (c >> 8) & 255, c & 255].map((x) => x / 255), 3 * j);
        }
      }
      const matrices = new F(count * 16), taper = new F(count * 2).fill(1);
      const b = { ...mesh, matrices, taper, colors, alpha: o.opacity ?? 1, material: o.material ?? "plain" };
      batches.push(b);
      return b;
    }
    if (o.type === "copies") {
      const body = o.of, { positions: pos, indices: idx } = decoded.get(body);
      const b = batch(
        { pos, idx, nor: normals(pos, idx), flat: !!body.flat_shading },
        data.matrices.length / 16,
        o.color ?? body.color,
      );
      b.matrices.set(data.matrices);
      if (!o.colors && body.colors) b.vertex = vertexColors(body, pos.length / 3);
    } else {
      const p = data.positions, r = o.type === "tube" ? data.radii : null;
      const pairs = o.type === "rods" ? data.pairs : null;
      const point = (j) => p.subarray(3 * j, 3 * j + 3);
      if (!pairs) {
        const b = batch(sphere(), p.length / 3, o.color);
        for (let j = 0; j < p.length / 3; j++) {
          const k = r ? r[j] : o.radius;
          b.matrices.set([k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, ...point(j), 1], 16 * j);
        }
      }
      if (pairs || r) {
        const count = pairs ? pairs.length / 2 : p.length / 3 - 1;
        const b = batch(cylinder(r ? o.sides ?? sides : sides), count, o.color);
        for (let j = 0; j < count; j++) {
          const a = point(pairs ? pairs[2 * j] : j), z = sub(point(pairs ? pairs[2 * j + 1] : j + 1), a);
          const dir = unit(z), u = unit(cross(dir, Math.abs(dir[2]) < .9 ? [0, 0, 1] : [1, 0, 0])), v = cross(dir, u);
          const k = r ? Math.max(r[j], r[j + 1]) : o.radius;
          b.matrices.set([...u.map((x) => x * k), 0, ...v.map((x) => x * k), 0, ...z, 0, ...a, 1], 16 * j);
          if (r) b.taper.set([r[j] / k, r[j + 1] / k], 2 * j);
        }
      }
    }
    for (const b of batches) {
      const m = b.matrices;
      b.extent = [0, 0, 0];
      for (let j = 0; j < b.pos.length; j++) b.extent[j % 3] = Math.max(b.extent[j % 3], Math.abs(b.pos[j]));
      for (let i = 0; i < m.length; i += 16) {
        for (let k = 0; k < 3; k++) {
          m[i + k] *= sc[k];
          m[i + 4 + k] *= sc[k];
          m[i + 8 + k] *= sc[k];
          m[i + 12 + k] = (m[i + 12 + k] - mid[k]) * sc[k];
        }
      }
    }
    return batches;
  }

  // Use the very same triangles for picking, including the two ring radii.
  function pick({ pos, idx, matrices: m, taper, alpha, extent }, tri, origin, dir) {
    if (!alpha) return;
    const q = new Float64Array(9);
    // A miss of the instance box skips every face of its mesh.
    for (let i = 0; i < m.length; i += 16) {
      let near = 0, far = Infinity;
      for (let k = 0; k < 3; k++) {
        const d = m[i + 12 + k] - origin[k];
        const r = Math.abs(m[i + k]) * extent[0] + Math.abs(m[i + 4 + k]) * extent[1] + Math.abs(m[i + 8 + k]) * extent[2];
        if (!dir[k]) {
          if (Math.abs(d) > r) far = -1;
        } else {
          const a = (d - r) / dir[k], b = (d + r) / dir[k];
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
      }
      if (near > far) continue;
      for (let t = 0; t < idx.length; t += 3) {
        for (let j = 0; j < 3; j++) {
          const a = 3 * idx[t + j], z = pos[a + 2], r = taper[i / 8] + z * (taper[i / 8 + 1] - taper[i / 8]);
          const x = pos[a] * r, y = pos[a + 1] * r;
          for (let k = 0; k < 3; k++) q[3 * j + k] = m[i + k] * x + m[i + 4 + k] * y + m[i + 8 + k] * z + m[i + 12 + k];
        }
        tri(q, 0, 3, 6);
      }
    }
  }

  // An inverse transpose up to a common positive factor. Form the cofactors
  // once per instance in double precision, then rescale before sending to GL.
  function normalMatrices(m) {
    const out = new F(9 * m.length / 16);
    for (let i = 0; i < m.length; i += 16) {
      const a = [];
      for (let j = 0; j < 3; j++) {
        const x = i + 4 * ((j + 1) % 3), y = i + 4 * ((j + 2) % 3);
        a.push(m[x + 1] * m[y + 2] - m[x + 2] * m[y + 1], m[x + 2] * m[y] - m[x] * m[y + 2], m[x] * m[y + 1] - m[x + 1] * m[y]);
      }
      const scale = Math.sign(det(m, i)) / Math.max(...a.map(Math.abs));
      for (let j = 0; j < 9; j++) out[9 * i / 16 + j] = a[j] * scale;
    }
    return out;
  }

  function make(gl, compile, buf, batches) {
    const { NAMES, GLSL } = window.SagebrushMaterial3d;
    const p = compile(
      gl,
      `#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 nor;
layout(location=2) in mat4 A;
layout(location=6) in vec2 taper;
layout(location=7) in vec3 color;
layout(location=8) in mat3 normalMatrix;
uniform mat4 M,P;
out vec3 point,normal,tint;
void main(){
  vec3 x=pos, n=nor;
  x.xy*=taper.x+x.z*(taper.y-taper.x);
  if(n.z==0.) n.z+=taper.x-taper.y;
  vec4 q=M*A*vec4(x,1.);
  point=q.xyz;
  normal=mat3(M)*normalMatrix*n;
  tint=color;
  gl_Position=P*q;
}`,
      `#version 300 es
precision highp float;
in vec3 point,normal,tint;
uniform float alpha;
uniform int material;
uniform bool facets,ortho;
out vec4 outColor;
${GLSL}
void main(){
  vec3 n=facets?cross(dFdx(point),dFdy(point)):normal;
  outColor=shade(material,tint,alpha,normalize(n),ortho?vec3(0,0,1):normalize(-point));
}`,
    );
    if (!p) return null;
    const u = (name) => gl.getUniformLocation(p, name);
    const M = u("M"), P = u("P"), ortho = u("ortho"), facets = u("facets"), alpha = u("alpha"), material = u("material");
    const vaos = [];
    const draws = batches.filter((b) => b.alpha > 0).map((b) => {
      const vao = gl.createVertexArray();
      vaos.push(vao);
      gl.bindVertexArray(vao);
      function attribute(i, data, size, divisor, columns = 1) {
        buf(data);
        for (let j = 0; j < columns; j++) {
          gl.enableVertexAttribArray(i + j);
          gl.vertexAttribPointer(i + j, size, gl.FLOAT, false, 4 * size * columns, 4 * size * j);
          gl.vertexAttribDivisor(i + j, divisor);
        }
      }
      attribute(0, b.pos, 3, 0);
      attribute(1, b.nor, 3, 0);
      attribute(2, b.matrices, 4, 1, 4);
      attribute(6, b.taper, 2, 1);
      attribute(7, b.vertex || b.colors, 3, b.vertex ? 0 : 1);
      attribute(8, normalMatrices(b.matrices), 3, 1, 3);
      buf(b.idx, gl.ELEMENT_ARRAY_BUFFER);
      gl.bindVertexArray(null);
      return {
        translucent: b.alpha < 1 || b.material === "glass",
        draw() {
          gl.bindVertexArray(vao);
          gl.uniform1f(alpha, b.alpha);
          gl.uniform1i(material, NAMES[b.material]);
          gl.uniform1i(facets, b.flat ? 1 : 0);
          gl.drawElementsInstanced(gl.TRIANGLES, b.idx.length, gl.UNSIGNED_INT, 0, b.matrices.length / 16);
        },
      };
    });
    const transparent = draws.filter((d) => d.translucent);
    const draw = (view, projection) => {
      gl.useProgram(p);
      gl.uniformMatrix4fv(M, false, view);
      gl.uniformMatrix4fv(P, false, projection);
      gl.uniform1i(ortho, projection[15] ? 1 : 0);
      for (const d of draws) if (!d.translucent) d.draw();
      if (transparent.length) {
        // Resolve the nearest transparent surface across *all* instances
        // before blending its colour, independent of submission order.
        gl.colorMask(false, false, false, false);
        for (const d of transparent) d.draw();
        gl.colorMask(true, true, true, true);
        // Coplanar or exactly coincident instances have equal depth. Blend
        // once per sample even in that case, marking it on the first pass.
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 0, 1);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.depthFunc(gl.EQUAL);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        for (const d of transparent) d.draw();
        gl.disable(gl.BLEND);
        gl.disable(gl.STENCIL_TEST);
        gl.depthFunc(gl.LESS);
      }
      gl.bindVertexArray(null);
    };
    draw.free = () => { for (const v of vaos) gl.deleteVertexArray(v); };
    return draw;
  }
  window.SagebrushCopies3d = { types, check, build, make, pick };
})();
