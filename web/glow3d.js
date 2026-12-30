// The light around points and lines on a dark ground (web/viewer3d.js draws the points and lines themselves, exact and thin).
// Every piece is a segment on the screen (a point: one without length) with a soft light that falls off with the
// distance in pixels. Lights are joined by their maximum, never added: a curve's joints and crossings are no brighter than the
// curve, and no light can cover what is brighter than itself.
//
// What it costs is bounded: all pieces are one draw, and the light gets narrower (bounded(), below) when the pixels it would
// draw over are more than SCREENS pictures, or when the device is slow.
//
// One plain script: window.SagebrushGlow3d = { make(gl, compile, pieces), joined, bounded, pace } (WebGL2).
(function () {
  "use strict";
  if (typeof window === "undefined" || window.SagebrushGlow3d) return;

  // (depth: a little nearer than the segment, so that the surface a curve lies on doesn't cut its light)
  const VS = `#version 300 es
in vec3 a,b;in vec4 ca,cb;in float size;uniform mat4 M,P;uniform vec2 res;uniform float dpr,wide;
flat out vec2 sa,sb;flat out vec4 fa,fb;flat out float s,pt;out vec2 at;
void main(){
  vec4 u=M*vec4(a,1.),v=M*vec4(b,1.);float w=P[3][3]>.5?1.:-u.z,x=P[3][3]>.5?1.:-v.z;
  if(w<.02&&x<.02){gl_Position=vec4(2.,2.,2.,1.);return;}
  if(w<.02)u=mix(u,v,(.02-w)/(x-w));if(x<.02)v=mix(u,v,(w-.02)/(w-x));
  vec4 p=P*u,q=P*v;sa=p.xy/p.w*.5*res;sb=q.xy/q.w*.5*res;
  vec2 d=sb-sa;float l=length(d);pt=a==b?1.:0.;d=l<1e-3?vec2(1.,0.):d/l;
  s=size*dpr*wide;float R=(pt>.5?3.4:32./7.)*s;
  bool end=(gl_VertexID&1)==1;float side=(gl_VertexID&2)==2?1.:-1.;
  at=(end?sb+d*R:sa-d*R)+vec2(-d.y,d.x)*side*R;fa=ca;fb=cb;
  vec4 z=end?v:u,t=P*z;z.z+=(P[3][3]>.5?1.:-z.z)*R*.6*2./(res.y*P[1][1]);vec4 y=P*z;
  gl_Position=vec4(at/(.5*res),max(y.z/y.w,-1.),1.);
}`;
  const FS = `#version 300 es
precision highp float;flat in vec2 sa,sb;flat in vec4 fa,fb;flat in float s,pt;in vec2 at;uniform vec3 ground;uniform float full;out vec4 o;
void main(){
  vec2 d=sb-sa;float k=clamp(dot(at-sa,d)/max(dot(d,d),1e-9),0.,1.),r=length(at-sa-d*k)/s;vec4 c=mix(fa,fb,k);
  float l=pt>.5?max(min(1.-.59*r,1.)*step(r,1.02),.168*(3.4-r)*step(1.02,r)):(.32*exp(-r*r*.214)+.36*exp(-r*r*2.4))*smoothstep(4.57,3.,r);
  l=min(l*c.a*full,1.);if(l<.004)discard;
  // (into the ground's colour, so that it keeps its hue as it fades)
  vec3 v=c.rgb*l;o=vec4(v+ground*(1.-l),max(max(ground.r,max(ground.g,ground.b)),max(v.r,max(v.g,v.b))));
}`;
  const SCREENS = 8;
  /** How wide a light may be, 1 or a part of that, so that it draws over at most SCREENS pictures of width x height
   *  pixels. disks: the sum of the squares of the pieces' widths, bands: of their lengths times their widths, both in
   *  pixels at full width. */
  function bounded(disks, bands, width, height) {
    const most = SCREENS * width * height;
    // (disks w^2 + bands w = most)
    return disks + bands <= most ? 1 : 2 * most / (bands + Math.sqrt(bands * bands + 4 * disks * most));
  }
  /** Watches the frames of a view that moves: after ten slow ones in a row (more than 24 ms from one to the next) the light
   *  has 0.7 of its width, down to a third. Returns next(now), which gives the part. */
  function pace() {
    let last = -1e9, slow = 0, part = 1;
    return (now) => {
      const gap = now - last;
      last = now;
      if (gap > 24 && gap < 200) slow++; else slow = 0;
      if (slow > 9 && part > 1 / 3) { part = Math.max(1 / 3, part * 0.7); slow = 0; }
      return part;
    };
  }
  /** pieces: { a, b (display coordinates), ca, cb (red, green, blue, strength), size (7: as large as a pearl's), each a
   *  list for all }. Returns draw({ M, P, width, height, dpr, ground, full: 1, or how much of its light, part: 1, or how much of its width })
   *  or null. */
  function make(gl, compile, { a, b, ca, cb, size }) {
    const n = size.length, p = n ? compile(gl, VS, FS) : null;
    if (!p) return null;
    const at = ["M", "P", "res", "dpr", "ground", "full", "wide"].map((k) => gl.getUniformLocation(p, k)), vao = gl.createVertexArray();
    const buffers = [];
    gl.bindVertexArray(vao);
    for (const [name, data, k] of [["a", a, 3], ["b", b, 3], ["ca", ca, 4], ["cb", cb, 4], ["size", size, 1]]) {
      const i = gl.getAttribLocation(p, name);
      buffers.push(gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers.at(-1));
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, k, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    let disks = 0, bands = 0;
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(b[3 * i] - a[3 * i], b[3 * i + 1] - a[3 * i + 1], b[3 * i + 2] - a[3 * i + 2]), w = 2 * size[i] * (l ? 32 / 7 : 3.4);
      disks += w * w; bands += l * w;
    }
    const draw = ({ M, P, width, height, dpr, ground, full = 1, part = 1 }) => {
      // (pixels to a display unit in the middle of the scene; nearer than that a part of the scene is outside the picture)
      const unit = Math.min(height / 2, height / 2 * P[5] * Math.hypot(M[0], M[1], M[2]) / (P[15] > 0.5 ? 1 : Math.max(0.02, -M[14])));
      const wide = part * bounded(disks * dpr * dpr * part * part, bands * dpr * part * unit, width, height);
      gl.useProgram(p);
      gl.uniformMatrix4fv(at[0], false, new Float32Array(M));
      gl.uniformMatrix4fv(at[1], false, new Float32Array(P));
      gl.uniform2f(at[2], width, height);
      gl.uniform1f(at[3], dpr);
      gl.uniform3fv(at[4], ground ?? [0, 0, 0]);
      gl.uniform1f(at[5], full);
      gl.uniform1f(at[6], wide);
      gl.bindVertexArray(vao);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.blendEquation(gl.FUNC_ADD);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    };
    draw.free = () => { gl.deleteVertexArray(vao); buffers.forEach((b) => gl.deleteBuffer(b)); };
    return draw;
  }
  /** A list of segments (six numbers each) for the light: pieces shorter than `least` joined with the next, as light is soft. */
  function joined(pos, least) {
    const out = [];
    let from = null;
    for (let i = 0; i + 5 < pos.length; i += 6) {
      const p = from ?? [pos[i], pos[i + 1], pos[i + 2], i], q = [pos[i + 3], pos[i + 4], pos[i + 5]];
      const more = i + 11 < pos.length && [0, 1, 2].every((k) => pos[i + 3 + k] === pos[i + 6 + k]);
      if (more && Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < least) { from = p; continue; }
      out.push([p[0], p[1], p[2], ...q, p[3] / 6, i / 6]);
      from = null;
    }
    return out;
  }
  window.SagebrushGlow3d = { make, joined, bounded, pace };
})();
