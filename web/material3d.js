// What a surface is made of, for all that the 3D view shades: the names a scene may give, and the shader's function
//   vec4 shade(int m, vec3 color, float alpha, vec3 N, vec3 V)
// (N, the normal, and V, the way to the eye, unit and in the view's coordinates). The room that shiny things mirror is a
// few lines of arithmetic, no picture. One plain script: window.SagebrushMaterial3d = { NAMES, GLSL }.
(function () {
  "use strict";
  if (typeof window === "undefined" || window.SagebrushMaterial3d) return;

  // ------------------------------------------------------------------ materials
  // The room a shiny thing mirrors is a formula too: a few lights on a dark wall, the same for every material.
  // (dir: in the view's coordinates, x to the right, y up, z to the eye; m: the material's number)
  const NAMES = { plain: 0, porcelain: 1, metal: 2, glass: 3, film: 4, crystal: 5 };
  const GLSL = `
float glow(float x,float w){x/=w;return 1./(1.+x*x);}
vec3 bands(float t){return .5+.5*cos(6.28318*(t+vec3(.32,.12,-.12)));}
vec3 room(vec3 r){
  float a=.66*r.y+.49*r.x-.32*r.z+.43*r.x*r.x,b=.61*r.x-.31*r.y+.5*r.z-.21*r.y*r.y;
  vec3 v=mix(vec3(.10,.11,.15),vec3(.42,.47,.58),smoothstep(-.6,1.,r.y));
  v+=vec3(1.,.98,.94)*(glow(a-.52,.05)*1.5+glow(a-.5,.2)*.5);
  v+=vec3(.55,.72,1.)*(glow(b+.45,.07)*.7+glow(b+.4,.25)*.3);
  return v;
}
vec3 studio(vec3 r,float ph){
  float x=r.x,y=r.y,z=r.z,h=.66*y+.49*x-.32*z+.43*x*x,j=.61*x-.31*y+.5*z-.21*y*y,q=.74*y-.45*x+.42*z-.5*z*z;
  vec3 v=vec3(.03,.05,.14)+vec3(.09,.32,.88)*glow(h+.52,.32);
  v+=vec3(.21,.86,.99)*glow(h+.55,.075)*smoothstep(-.45,.25,z-x)+vec3(.73,.99,1.)*glow(h+.62,.012)*smoothstep(-.34,.47,z-x);
  v+=vec3(.36,.18,.93)*glow(j+.31,.17)+vec3(.96,.49,.28)*glow(h-.54,.13)*(.7+.5*x)+vec3(1.,.87,.64)*glow(h-.51,.025)*(.6+.6*x);
  v+=vec3(.92,.73,.98)*glow(j-.6,.11)+vec3(1.,.99,.98)*glow(j-.68,.013);
  v+=bands(q*.6+ph)*glow(q+.77,.24)+vec3(1.,.92,.9)*glow(q+.7,.045)*smoothstep(-.4,.12,-x);
  return v;
}
// colour and opacity of a point with the normal N, seen from the direction V (both unit, towards the eye)
vec4 shade(int m,vec3 c,float alpha,vec3 N,vec3 V){
  if(dot(N,V)<0.)N=-N;
  vec3 L=normalize(vec3(-.4,.6,1.)),H=normalize(L+V),r=reflect(-V,N);
  float d=dot(N,L),e=1.-clamp(dot(N,V),0.,1.),fr=.04+.62*e*e*e*e*e,s=max(dot(N,H),0.);
  if(m==1){ // porcelain: soft, a clear glaze over it
    vec3 v=c*(.22+.66*pow(.5+.5*d,1.6))+c*c*.06*(1.-e);
    v+=room(r)*fr*.55+vec3(.5)*pow(s,300.)+vec3(.05)*pow(s,24.);
    return vec4(v,alpha);
  }
  if(m==2){ // metal: its colour is in what it mirrors
    vec3 v=room(r)*mix(c,vec3(1.),fr)*1.1+c*.14*max(d,0.)+mix(c,vec3(1.),.5)*pow(s,120.)*.6;
    return vec4(v/(.75+.32*v),alpha);
  }
  if(m==3){ // glass: clear in the middle, bright at its edge
    vec3 v=c*(.30+.30*e)+room(r)*(.10+.6*fr)+vec3(1.)*pow(s,300.)*1.3;
    return vec4(v,clamp(alpha*(.06+.72*pow(e,2.2))+pow(s,300.),0.,1.));
  }
  if(m==4){ // a film as of soap, its colours by the thickness that is seen, in a room of its own
    vec3 m=vec3(N.x,-N.y,max(N.z,0.)),q=vec3(r.x,-r.y,r.z);
    float ph=.11+.11*N.z-.15*m.x+.10*m.y;
    vec3 v=vec3(.005,.008,.042)+bands(ph+.21*e)*.075;
    v+=vec3(.32,.09,.68)*glow(m.y+.7*m.x+.9,.29)+vec3(.01,.57,.74)*glow(m.y+.7*m.x-.73,.28);
    v+=studio(q,ph)*(.13+1.06*e*e)+vec3(.6,.94,1.)*2.*pow(max(0.,dot(q,vec3(-.5623,-.5823,.5823))),55.);
    v+=vec3(.94,.99,1.)*glow(e-.82,.049)+vec3(.54,.88,1.)*glow(e-.94,.15);
    return vec4(v/(.9+.42*v),alpha);
  }
  if(m==5){ // crystal: like glass, clearer, its lights harder (its edges are the solid's: web/solid3d.js)
    vec3 v=c*(.22+.35*e)+room(r)*(.16+.6*fr)+vec3(1.)*pow(s,500.)*1.6;
    return vec4(v,clamp(alpha*(.06+.5*pow(e,2.4)+.35*glow(r.y-.35,.12))+pow(s,500.),0.,1.));
  }
  float sp=pow(s,48.);
  return vec4(c*(.3+.62*abs(d))+vec3(.16*sp)+.06*(vec3(1.)-c),alpha);
}
`;

  window.SagebrushMaterial3d = { NAMES, GLSL };
})();
