// Solids f <= 0 and sheets of level lines for the 3D view (web/viewer3d.js), from a formula that is DATA: a list in
// postfix order of numbers, of "x", "y", "z", of the scene's named values ("$t", web/viewer3d.js params) and of the
// operations in OPS. Nothing in it is ever run as it came: check() accepts these words only, and glsl() writes the shader
// from its own table. A formula's numbers are uniforms, so a changed number compiles nothing.
//
// A pixel's ray is followed with interval arithmetic: a stretch of it is passed over only when bounds of f there show that
// it doesn't meet the solid, so that a thin part isn't stepped over; else it is halved, down to a fraction of a pixel.
// (Bounds in 32-bit numbers, not rounded outwards: a picture, never a proof.) The normal is the gradient, by forward
// differentiation of the same list. Where f isn't defined (the root or the logarithm of a negative number) there is no solid.
//
// One plain script, after web/material3d.js: window.SagebrushSolid3d = { check, glsl, make, LIB, MATERIALS, SHADE, LIMITS }.
(function () {
  "use strict";
  if (typeof window === "undefined" || window.SagebrushSolid3d) return;

  const LIMITS = { tokens: 400, numbers: 200, stack: 24, params: 32, steps: 400, levels: 16 };
  // how many values an operation takes
  const OPS = { "+": 2, "-": 2, "*": 2, "/": 2, min: 2, max: 2, neg: 1, sqrt: 1, sin: 1, cos: 1, exp: 1, log: 1, abs: 1, dist: 3 };
  const POWER = /^\^([2-9]|1[0-9]|2[0-4])$/, NAME = /^\$[A-Za-z][A-Za-z0-9_]{0,31}$/;

  /** Why a formula can't be drawn, or null. `known`: the names of the scene's values. */
  function check(f, known) {
    if (!Array.isArray(f) || !f.length || f.length > LIMITS.tokens) return "has a malformed or too long formula";
    let numbers = 0;
    const st = []; // (for each value: whether it depends on the place)
    for (const t of f) {
      if (typeof t === "number") {
        if (!Number.isFinite(t) || Math.abs(t) > 1e30) return "has a formula with a number that is not finite";
        if (++numbers > LIMITS.numbers) return "has a formula with too many numbers";
        st.push(false);
      } else if (t === "x" || t === "y" || t === "z") st.push(true);
      else if (typeof t !== "string") return "has a malformed formula";
      else if (NAME.test(t)) {
        if (!known || !known.has(t.slice(1))) return "has a formula with an unknown value";
        st.push(false);
      } else {
        const n = POWER.test(t) ? 1 : Object.prototype.hasOwnProperty.call(OPS, t) ? OPS[t] : 0;
        if (!n || st.length < n) return "has a malformed formula";
        const a = st.splice(st.length - n);
        // (the distance to a point: the point doesn't move with the place)
        if (t === "dist" && a.some((v) => v)) return "has a malformed formula";
        st.push(t === "dist" || a.some((v) => v));
      }
      if (st.length > LIMITS.stack) return "has a formula that is too deep";
    }
    return st.length === 1 ? null : "has a malformed formula";
  }

  // Intervals (vec2: from, to), and values with their gradient (vec4: the gradient, the value). `off`: not defined there.
  const LIB = `
const float BIG=1e30;
bool off;
vec2 iv(float a){return vec2(a);}
vec2 iadd(vec2 a,vec2 b){return a+b;}
vec2 isub(vec2 a,vec2 b){return a-b.yx;}
vec2 ineg(vec2 a){return -a.yx;}
vec2 imul(vec2 a,vec2 b){vec4 p=vec4(a.x*b.x,a.x*b.y,a.y*b.x,a.y*b.y);return vec2(min(min(p.x,p.y),min(p.z,p.w)),max(max(p.x,p.y),max(p.z,p.w)));}
vec2 idiv(vec2 a,vec2 b){if(b.x<=0.&&b.y>=0.){if(a.x>=0.&&b.x>=0.)return vec2(a.x/max(b.y,1e-30),BIG);return vec2(-BIG,BIG);}return imul(a,1./b.yx);}
vec2 imin(vec2 a,vec2 b){return min(a,b);}
vec2 imax(vec2 a,vec2 b){return max(a,b);}
vec2 iabs(vec2 a){return a.x>=0.?a:a.y<=0.?-a.yx:vec2(0.,max(-a.x,a.y));}
float up(float a,int n){float r=1.;for(int i=0;i<n;i++)r*=a;return r;}
vec2 ipow(vec2 a,int n){if((n&1)==0)a=iabs(a);return vec2(up(a.x,n),up(a.y,n));}
vec2 isqrt(vec2 a){if(a.y<0.)off=true;return sqrt(max(a,0.));}
vec2 iexp(vec2 a){return exp(clamp(a,-69.,69.));}
vec2 ilog(vec2 a){if(a.y<=0.)off=true;return log(max(a,1e-30));}
vec2 icos(vec2 a){
  if(a.y-a.x>=6.2831853)return vec2(-1.,1.);
  vec2 c=cos(a);vec2 r=vec2(min(c.x,c.y),max(c.x,c.y));
  float k=ceil(a.x/6.2831853)*6.2831853;if(k<=a.y)r.y=1.;
  k=ceil((a.x-3.1415927)/6.2831853)*6.2831853+3.1415927;if(k<=a.y)r.x=-1.;
  return r;
}
vec2 isin(vec2 a){return icos(a-1.5707963);}
vec4 gv(float a){return vec4(0.,0.,0.,a);}
vec4 gadd(vec4 a,vec4 b){return a+b;}
vec4 gsub(vec4 a,vec4 b){return a-b;}
vec4 gneg(vec4 a){return -a;}
vec4 gmul(vec4 a,vec4 b){return vec4(a.xyz*b.w+b.xyz*a.w,a.w*b.w);}
vec4 gdiv(vec4 a,vec4 b){float d=abs(b.w)<1e-30?1e-30:b.w;return vec4((a.xyz-b.xyz*(a.w/d))/d,a.w/d);}
vec4 gmin(vec4 a,vec4 b){return a.w<b.w?a:b;}
vec4 gmax(vec4 a,vec4 b){return a.w>b.w?a:b;}
vec4 gabs(vec4 a){return a.w<0.?-a:a;}
vec4 gpow(vec4 a,int n){float p=up(a.w,n-1);return vec4(a.xyz*(float(n)*p),p*a.w);}
vec4 gsqrt(vec4 a){if(a.w<0.)off=true;float s=sqrt(max(a.w,0.));return vec4(a.xyz*(.5/max(s,1e-9)),s);}
vec4 gexp(vec4 a){float e=exp(clamp(a.w,-69.,69.));return vec4(a.xyz*e,e);}
vec4 glog(vec4 a){if(a.w<=0.)off=true;float v=max(a.w,1e-30);return vec4(a.xyz/v,log(v));}
vec4 gsin(vec4 a){return vec4(a.xyz*cos(a.w),sin(a.w));}
vec4 gcos(vec4 a){return vec4(-a.xyz*sin(a.w),cos(a.w));}
`;
  /** The formula as two shader functions, `vec2 bound(o, d, t, h)`: bounds of f on the stretch from t to t + h of the ray
   *  o + t d, and `vec4 value(X)`: f with its gradient; `numbers`: what its uniforms hold (a number, or a value's name). */
  function glsl(f, suffix = "") {
    const numbers = [], st = [], I = [], G = [];
    let n = 0;
    const k = (v) => { numbers.push(v); const i = numbers.length - 1; return `K${suffix}[${i >> 2}].${"xyzw"[i & 3]}`; };
    const put = (i, g) => { const v = "v" + n++; I.push(`vec2 ${v}=${i};`); G.push(`vec4 ${v}=${g};`); st.push(v); };
    for (const t of f) {
      if (typeof t === "number") { const c = k(t); put(`iv(${c})`, `gv(${c})`); }
      else if (NAME.test(t)) { const c = k(t.slice(1)); put(`iv(${c})`, `gv(${c})`); }
      else if (t === "x" || t === "y" || t === "z") {
        const j = "xyz".indexOf(t);
        put(`vec2(min(A.${t},B.${t}),max(A.${t},B.${t}))`, `vec4(${[0, 1, 2].map((i) => (i === j ? "1." : "0.")).join(",")},X.${t})`);
      } else if (t === "dist") {
        const [a, b, c] = st.splice(st.length - 3);
        put(`max(length(.5*(A+B)-vec3(${a}.x,${b}.x,${c}.x))+vec2(-R,R),0.)`, `far(X-vec3(${a}.w,${b}.w,${c}.w))`);
      } else if (t[0] === "^") { const [a] = st.splice(st.length - 1), e = Number(t.slice(1)); put(`ipow(${a},${e})`, `gpow(${a},${e})`); }
      else {
        const name = { "+": "add", "-": "sub", "*": "mul", "/": "div" }[t] || t, a = st.splice(st.length - OPS[t]).join(",");
        put(`i${name}(${a})`, `g${name}(${a})`);
      }
    }
    const v = st[0], rows = Math.max(1, Math.ceil(numbers.length / 4));
    return { numbers, text: `uniform vec4 K${suffix}[${rows}];\n` +
      `vec2 bound${suffix}(vec3 A,vec3 B,float R){off=false;${I.join("")}return ${v};}\n` +
      `vec4 value${suffix}(vec3 X){off=false;${G.join("")}return ${v};}\n` };
  }
  const FAR = "vec4 far(vec3 v){float d=max(length(v),1e-6);return vec4(v/d,d);}\n";

  const { NAMES: MATERIALS, GLSL: SHADE } = window.SagebrushMaterial3d;

  window.SagebrushSolid3d = { check, glsl, LIB: LIB + FAR, SHADE, MATERIALS, LIMITS, make: null };

  // ------------------------------------------------------------------ drawing (WebGL2)
  const VS = "#version 300 es\nin vec3 p;uniform mat4 M;uniform mat4 P;out vec3 wp;void main(){wp=p;gl_Position=P*M*vec4(p,1.0);}";
  const HEAD = "#version 300 es\nprecision highp float;precision highp int;in vec3 wp;out vec4 o_;uniform mat4 M;uniform mat4 P;" +
    "uniform vec3 eye,ahead,mid,sc,lo,hi,color;uniform float alpha,px,ortho;uniform int mat,steps;\n";
  // display coordinates D = (X - mid) * sc; a pixel at distance t is t * px wide (px alone, orthographic)
  const SOLID = `
vec4 look(vec3 D,vec3 dir,vec3 wall){
  vec4 v=value(D/sc+mid);vec3 n=v.xyz/sc;
  // (at the wall of its box the solid is cut: that face is flat)
  if(v.w<0.&&dot(wall,wall)>0.)n=-wall*sign(dir);
  return shade(mat,color,alpha,normalize(mat3(M)*n+vec3(0.,0.,1e-9)),normalize(-mat3(M)*dir));
}
// glass: the more of it a ray goes through, the more of its colour
vec4 through(vec4 c,vec3 O,vec3 dir,float t,float end){
  float g=(end-t)/32.,s=0.;
  for(int i=0;i<32;i++){vec4 v=value((O+dir*(t+(float(i)+.5)*g))/sc+mid);if(!off)s+=clamp(.5-v.w/max(abs(dot(v.xyz/sc,dir))*g,1e-9),0.,1.)*g;}
  float k=1.-exp(-1.5*s),a=1.-(1.-c.a)*(1.-k*alpha);
  return vec4(mix(color*color*.9,c.rgb,c.a/max(c.a+k*alpha*(1.-c.a),1e-6)),a);
}
// crystal: its edges are bright, where the normal turns within a few pixels of the point (e: how much of a small ring
// around it lies past the edge, so the light falls off softly); the edges behind too. Where the box cuts the solid (wall)
// the face is the wall, and its edge is where the solid ends
float edgeAt(vec3 D,float w,vec3 wall){
  vec4 v=value(D/sc+mid);bool cut=v.w<0.&&dot(wall,wall)>0.;vec3 n=normalize((cut?wall:v.xyz/sc)+vec3(0.,0.,1e-20)),a=normalize(cross(n,abs(n.z)<.9?vec3(0.,0.,1.):vec3(1.,0.,0.)))*w*2.2,b=cross(n,a);float e=0.;
  for(int i=0;i<12;i++){float s=float(i)*.5235988;vec3 Q=D+a*cos(s)+b*sin(s);vec4 q=value(Q/sc+mid);
    e+=any(lessThan(Q,lo-w*.3))||any(greaterThan(Q,hi+w*.3))?1.:cut?(off||q.w>length(q.xyz/sc)*w*.05?1.:0.):smoothstep(.02,.1,1.-dot(n,normalize(q.xyz/sc+vec3(0.,0.,1e-20))));}
  return smoothstep(0.,.42,e/12.);
}
// the light that comes through: bent at the face it leaves by and at the one in front, or thrown back inside (that makes
// the sparkle), each colour a little differently. Only light: what stands in the crystal or behind it stays in its place
vec3 lightThrough(vec3 D,vec3 nf,vec3 nb,float k){
  vec3 q=refract(D,nf,1./k);if(dot(q,q)<.5)return room(reflect(D,nf));
  vec3 o=refract(q,-nb,k);
  return room(dot(o,o)<.5?reflect(q,nb):o);
}
// the face's direction at D, inwards or outwards
vec3 faceAt(vec3 D,vec3 wall){vec4 v=value(D/sc+mid);return normalize(mat3(M)*(v.w<0.&&dot(wall,wall)>0.?wall:v.xyz/sc)+vec3(0.,0.,1e-9));}
// (wall: the side of the box the ray came in by, if the solid is cut there; last: the one it goes out by)
vec4 crystal(vec4 c,vec3 O,vec3 dir,float t,float end,float w,vec3 wall,vec3 last){
  float g=(end-t)/40.,out_=t;
  for(int i=0;i<40;i++){float s=t+(float(i)+.5)*g;if(value((O+dir*s)/sc+mid).w<0.)out_=s;}
  float a=out_,b=min(out_+g,end);
  for(int i=0;i<12;i++){float m=.5*(a+b);if(value((O+dir*m)/sc+mid).w<0.)a=m;else b=m;}
  if(value((O+dir*end)/sc+mid).w<0.)a=out_=end;else last=vec3(0.);
  float deep=1.-exp(-.55*(out_-t)),front=edgeAt(O+dir*t,w,wall),back=edgeAt(O+dir*a,w,last)*.45;
  vec4 v=vec4(mix(color*color*.6,c.rgb,c.a/max(c.a+deep*(1.-c.a),1e-6)),1.-(1.-c.a)*(1.-deep*.42*alpha));
  vec3 D=normalize(mat3(M)*dir),nf=faceAt(O+dir*t,wall),nb=faceAt(O+dir*a,last);
  if(dot(nf,D)>0.)nf=-nf;if(dot(nb,D)<0.)nb=-nb;
  vec3 l=vec3(lightThrough(D,nf,nb,1.44).r,lightThrough(D,nf,nb,1.47).g,lightThrough(D,nf,nb,1.51).b);
  l=max(l-.2,0.);l=l/(1.+1.1*l)*mix(vec3(1.),color,.6+.3*deep);
  // (light is added to what is seen through, not laid over it: its part of the opacity is small)
  float la=clamp(max(l.r,max(l.g,l.b))*.4,0.,.3)*alpha;
  v=vec4((v.rgb*v.a+l*.55*alpha)/max(v.a+la*(1.-v.a),1e-6),v.a+la*(1.-v.a));
  float e=max(front,back);
  return vec4(mix(v.rgb,mix(color,vec3(1.),.72),e),max(v.a,e*.95*alpha));
}
void main(){
  vec3 dir=ortho>.5?ahead:normalize(wp-eye),O=ortho>.5?wp-dir*50.:eye;
  vec3 inv=1./(dir+vec3(equal(dir,vec3(0.)))*1e-9),a=(lo-O)*inv,b=(hi-O)*inv,mn=min(a,b),mx=max(a,b);
  float t=max(max(mn.x,mn.y),max(mn.z,0.)),end=min(mx.x,min(mx.y,mx.z));
  if(end<=t)discard;
  float h=(end-t)/6.,start=t,near=1.,nt=0.;bool hit=false;
  for(int i=0;i<steps;i++){
    float g=min(h,end-t);
    vec3 p=(O+dir*t)/sc+mid,q=(O+dir*(t+g))/sc+mid;
    vec2 f=bound(p,q,.5*length(q-p));
    float w=ortho>.5?px:px*t;
    if(off||f.x>0.){
      // (passed close by: how far, in pixels, for a smooth outline)
      if(!off&&g<w*16.){vec4 v=value((O+dir*(t+.5*g))/sc+mid);float m=v.w/max(length(v.xyz/sc)*w,1e-20);if(!off&&m>=0.&&m<near){near=m;nt=t+.5*g;}}
      t+=g;if(t>=end-1e-6)break;h=g*2.;
    }
    else if(g<w*.25){hit=true;break;}
    else h=g*.5;
  }
  // (the steps used up near an edge: what is left of the way is too short to be seen there)
  if(!hit&&near>=1.)discard;
  float wall=max(max(mn.x,mn.y),mn.z);
  vec4 c=vec4(0.);
  if(hit){
    vec3 side=wall>0.&&t<=start?vec3(greaterThanEqual(mn,vec3(wall-1e-5))):vec3(0.);
    c=look(O+dir*t,dir,side);
    if(mat==3)c=through(c,O,dir,t,end);
    if(mat==5)c=crystal(c,O,dir,t,end,ortho>.5?px:px*t,side,vec3(lessThanEqual(mx,vec3(end+1e-5))));
  }
  // (the point passed close by is the face it then hit, a little before it: nothing of its own)
  if(hit&&near<1.){vec4 v=value((O+dir*nt)/sc+mid);float r=-dot(v.xyz/sc,dir);if(r>0.&&v.w<=r*(t-nt+(ortho>.5?px:px*t))*1.5)near=1.;}
  if(near<1.){
    vec4 e=look(O+dir*nt,dir,vec3(0.));
    if(mat==5){float k=edgeAt(O+dir*nt,ortho>.5?px:px*nt,vec3(0.));e=vec4(mix(e.rgb,mix(color,vec3(1.),.72),k),max(e.a,k*.95*alpha));}
    e.a*=1.-near;
    float a=e.a+c.a*(1.-e.a);c=vec4((e.rgb*e.a+c.rgb*c.a*(1.-e.a))/max(a,1e-6),a);
    if(!hit)t=nt;
  }
  vec4 q=P*M*vec4(O+dir*t,1.);// (glass a hair nearer: where a face of it lies on another thing's, the two would show in turn)
  gl_FragDepth=clamp(.5*q.z/q.w+.5-(mat==3||mat==5?2e-5:0.),0.,1.);
  o_=c;
}`;
  // a sheet: the plane's lines f = level, as wide as asked in pixels, and the part f <= 0 tinted
  const SHEET = `
uniform float levels[${LIMITS.levels}],width,grid;uniform int count;uniform vec3 e1,e2,at,inside,net_;
void main(){
  vec3 X=wp/sc+mid;vec4 v=value(X);if(off)discard;
  float g=max(fwidth(v.w),1e-12),line=0.;
  for(int i=0;i<count;i++)line=max(line,1.-smoothstep(width*.5-.5,width*.5+.7,abs(v.w-levels[i])/g));
  vec2 uv=vec2(dot(X-at,e1)/dot(e1,e1),dot(X-at,e2)/dot(e2,e2));
  float edge=grid>0.?1.:0.,net=0.;
  if(grid>0.){vec2 s=uv/grid,w=max(fwidth(s),vec2(1e-6));vec2 n=abs(fract(s+.5)-.5)/w;net=max(1.-n.x,1.-n.y);net=max(net,0.)*.22*(1.-smoothstep(.2,.6,max(w.x,w.y)));}
  float fade=grid>0.?smoothstep(1.,.62,length(uv)):1.;
  float fill=smoothstep(g,-g,v.w)*.45,n=max(net,0.)*fade;
  vec4 c=vec4(inside,fill);
  c=vec4(mix(c.rgb,net_,n/max(n+c.a*(1.-n),1e-6)),n+c.a*(1.-n));
  c=vec4(mix(c.rgb,color,line),max(line,c.a));
  if(c.a<.004)discard;
  o_=vec4(c.rgb,c.a*alpha);
}`;
  /** Its program and buffers in the context `gl`, for the object `o` (as the scene has it): draw(view, value of a name). */
  window.SagebrushSolid3d.make = function (gl, compile, o, geometry) {
    const g = glsl(o.f), sheet = o.type === "sheet";
    const p = compile(gl, VS, HEAD + LIB + FAR + g.text + (sheet ? SHEET : SHADE + SOLID));
    if (!p) return null;
    const u = (n) => gl.getUniformLocation(p, n), at = {}, ap = gl.getAttribLocation(p, "p");
    for (const n of ["M", "P", "K", "eye", "ahead", "mid", "sc", "lo", "hi", "color", "alpha", "px", "ortho", "mat", "steps", "levels", "width", "grid", "count", "e1", "e2", "at", "inside", "net_"]) at[n] = u(n);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geometry.pos), gl.STATIC_DRAW);
    const K = new Float32Array(4 * Math.max(1, Math.ceil(g.numbers.length / 4)));
    const draw = ({ M, P, eye, ahead, ortho, px, valueOf }, faint = 1) => {
      g.numbers.forEach((v, i) => { K[i] = typeof v === "number" ? v : valueOf(v); });
      gl.useProgram(p);
      gl.uniformMatrix4fv(at.M, false, new Float32Array(M));
      gl.uniformMatrix4fv(at.P, false, new Float32Array(P));
      gl.uniform4fv(at.K, K);
      gl.uniform3fv(at.eye, eye); gl.uniform3fv(at.ahead, ahead);
      gl.uniform3fv(at.mid, geometry.mid); gl.uniform3fv(at.sc, geometry.sc);
      gl.uniform3fv(at.lo, geometry.lo); gl.uniform3fv(at.hi, geometry.hi);
      gl.uniform3fv(at.color, geometry.color);
      gl.uniform1f(at.alpha, (o.opacity ?? 1) * faint); gl.uniform1f(at.px, px); gl.uniform1f(at.ortho, ortho ? 1 : 0);
      gl.uniform1i(at.mat, MATERIALS[o.material] ?? 0); gl.uniform1i(at.steps, o.steps ?? 160);
      if (sheet) {
        const l = o.levels ?? [0];
        gl.uniform1fv(at.levels, Float32Array.from({ length: LIMITS.levels }, (_, i) => l[i] ?? 0)); gl.uniform1i(at.count, l.length);
        gl.uniform1f(at.width, (o.width ?? 2) * (window.devicePixelRatio || 1)); gl.uniform1f(at.grid, o.grid ?? 0);
        gl.uniform3fv(at.e1, o.u); gl.uniform3fv(at.e2, o.v); gl.uniform3fv(at.at, o.at);
        gl.uniform3fv(at.inside, geometry.inside); gl.uniform3fv(at.net_, geometry.net);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
      gl.enableVertexAttribArray(ap);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (sheet) gl.disable(gl.CULL_FACE);
      else { gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); }
      gl.drawArrays(gl.TRIANGLES, 0, geometry.pos.length / 3);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
    };
    return { draw, clear: o.type === "sheet" || (o.opacity ?? 1) < 1 || o.material === "glass" || o.material === "crystal", sheet, film: o.material === "film", free: () => gl.deleteBuffer(b) };
  };
})();
