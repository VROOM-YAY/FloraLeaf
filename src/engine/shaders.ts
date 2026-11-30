export const VERT_FULL = `#version 300 es
in vec2 aPos; out vec2 vUv;
void main(){ vUv=aPos; gl_Position=vec4(aPos*2.-1.,0.,1.); }`;

/* Layer quad. aPos is 0..1 over the clip; uCorners maps it to canvas pixels. */
export const VERT_LAYER = `#version 300 es
in vec2 aPos; out vec2 vUv;
uniform vec2 uCenter; uniform vec2 uHalf; uniform float uRot; uniform vec2 uCanvas;
void main(){ vUv=aPos; vec2 q=(aPos-.5)*2.*uHalf; float c=cos(uRot),s=sin(uRot);
  q=vec2(q.x*c-q.y*s,q.x*s+q.y*c)+uCenter; gl_Position=vec4(q/uCanvas*2.-1.,0.,1.); }`;

export const FRAG_LAYER = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform sampler2D uCurve; uniform sampler3D uLut;
uniform vec4 uCrop; uniform vec2 uFlip; uniform float uOpacity; uniform vec2 uTexel; uniform float uTime;
uniform float uC[32];
uniform vec3 uLift,uGamma,uGain; uniform vec3 uHsl[8];
uniform sampler2D uSeg; uniform vec3 uSegP;          // person mask: enabled, threshold, feather
uniform vec4 uFaces[6]; uniform int uFaceCount; uniform vec2 uFaceP; // centre+size in source uv / style, amount
uniform float uUseCurve,uLutAmt;
uniform vec4 uChroma; uniform vec3 uKey;           // enabled, similarity, smoothness, spill
uniform vec4 uMaskA; uniform vec4 uMaskB;           // x,y,w,h / shape,rot,feather,invert
uniform float uAspect;
uniform vec4 uBorder; uniform float uBorderW; uniform float uShadow; uniform float uWipe;

float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
vec3 rgb2hsv(vec3 c){ vec4 K=vec4(0.,-1./3.,2./3.,-1.); vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
  vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r)); float d=q.x-min(q.w,q.y);
  return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-10)),d/(q.x+1e-10),q.x); }
vec3 hsv2rgb(vec3 c){ vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.); return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y); }
vec3 ycc(vec3 c){ float y=luma(c); return vec3(y,(c.b-y)/1.8556,(c.r-y)/1.5748); }
vec3 rgbFromYcc(vec3 q){ float r=q.x+1.5748*q.z, b=q.x+1.8556*q.y; return vec3(r,(q.x-.2126*r-.0722*b)/.7152,b); }

float maskAlpha(vec2 uv){
  int shape=int(uMaskB.x+.5); if(shape==0) return 1.;
  vec2 p=(uv-.5-uMaskA.xy); p.x*=uAspect;
  float a=radians(uMaskB.y); p=mat2(cos(a),sin(a),-sin(a),cos(a))*p;
  vec2 s=max(uMaskA.zw,vec2(.001))*.5; s.x*=uAspect; float f=max(uMaskB.z*.25,.0015); float d;
  if(shape==1) d=-p.y;
  else if(shape==2) d=abs(p.y)-s.y;
  else if(shape==3) d=(length(p/s)-1.)*min(s.x,s.y);
  else if(shape==4){ vec2 q=abs(p)-s; d=length(max(q,0.))+min(max(q.x,q.y),0.); }
  else if(shape==5){ vec2 q=p/s*1.15; q.y=-q.y+.2; float x=q.x,y=q.y; float u=x*x+y*y-1.; float h=u*u*u-x*x*y*y*y; d=clamp(h,-1.,1.)*min(s.x,s.y)*.8; }
  else { vec2 q=p/s; float ang=atan(q.x,-q.y); float r=length(q); float seg=6.28318/5.; float m=abs(mod(ang+seg*.5,seg)-seg*.5)/(seg*.5);
    d=(r-mix(1.,.45,m))*min(s.x,s.y); }
  float al=1.-smoothstep(-f,f,d);
  return uMaskB.w>.5?1.-al:al;
}

vec3 grade(vec3 c,vec2 uv){
  float exposure=uC[0],bright=uC[1],contrast=uC[2],sat=uC[3],vib=uC[4],temp=uC[5],tint=uC[6],hi=uC[7],sh=uC[8],wh=uC[9],bl=uC[10],hue=uC[11],fade=uC[12],vig=uC[14],grain=uC[15];
  c*=exp2(exposure*2.);
  c.r+=temp*.18; c.b-=temp*.18; c.g-=tint*.14; c.rb+=tint*.07;
  c+=bright*.3;
  c=(c-.5)*(1.+contrast)+.5;
  float l=luma(c);
  c+=hi*.35*smoothstep(.5,1.,l)+sh*.35*(1.-smoothstep(0.,.5,l))+wh*.2*smoothstep(.75,1.,l)+bl*.2*(1.-smoothstep(0.,.25,l));
  c=c+uLift*(1.-clamp(c,0.,1.))*.5; c=c*(1.+uGain);
  c=pow(max(c,0.),1./max(1.+uGamma,vec3(.1)));
  l=luma(c);
  c=mix(vec3(l),c,1.+sat);
  float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));
  c=mix(vec3(l),c,1.+vib*(1.-(mx-mn)));
  vec3 h=rgb2hsv(clamp(c,0.,1.));
  h.x=fract(h.x+hue*.5);
  float centers[8]=float[8](0.,.083,.167,.333,.5,.667,.75,.875);
  vec3 acc=vec3(0.); for(int i=0;i<8;i++){ float dd=abs(h.x-centers[i]); dd=min(dd,1.-dd); acc+=uHsl[i]*smoothstep(.09,.0,dd); }
  h.x=fract(h.x+acc.x*.08); h.y=clamp(h.y*(1.+acc.y),0.,1.); h.z=clamp(h.z*(1.+acc.z*.5),0.,1.);
  c=hsv2rgb(h);
  c=mix(c,.14+c*.74,fade);
  if(uC[18]!=0.){ float lf=clamp(luma(c),0.,1.); c+=uC[18]*.45*(1.-lf)*(1.-lf); }
  if(uC[19]>0.){ float g=dot(c,vec3(.3,.59,.11)); vec3 tone=uC[20]>0.?vec3(1.08,.98,.85):vec3(.86,.96,1.1); c=mix(c,g*mix(vec3(1.),tone,abs(uC[20])),uC[19]); }
  if(uC[22]>0.||uC[24]>0.){ float w=smoothstep(0.,1.,clamp(luma(c)+uC[25]*.5,0.,1.));
    c+=(hsv2rgb(vec3(uC[21],1.,1.))-.5)*(1.-w)*uC[22]*.3; c+=(hsv2rgb(vec3(uC[23],1.,1.))-.5)*w*uC[24]*.3; }
  if(uUseCurve>.5){ c=clamp(c,0.,1.); c=vec3(texture(uCurve,vec2(c.r,.5)).r,texture(uCurve,vec2(c.g,.5)).g,texture(uCurve,vec2(c.b,.5)).b); }
  if(uLutAmt>0.){ c=mix(c,texture(uLut,clamp(c,0.,1.)).rgb,uLutAmt); }
  vec2 v=uv-.5; c*=1.-vig*smoothstep(.15,.75,dot(v,v)*2.);
  c+=(hash(uv*911.+uTime)-.5)*grain*.25;
  return clamp(c,0.,1.);
}

void main(){
  if(uShadow>0.){ vec2 q=abs(vUv-.5)*2.; float e=.9; float a=(1.-smoothstep(e,1.,q.x))*(1.-smoothstep(e,1.,q.y)); o=vec4(0.,0.,0.,a*uShadow*uOpacity); return; }
  vec2 uv=vUv; if(uFlip.x>.5) uv.x=1.-uv.x; if(uFlip.y>.5) uv.y=1.-uv.y;
  vec2 src=vec2(mix(uCrop.x,1.-uCrop.z,uv.x),mix(uCrop.y,1.-uCrop.w,uv.y));
  vec4 t=texture(uTex,src);
  // Face redaction samples the source differently inside each detected face.
  if(uFaceCount>0){
    bool inFace=false;
    for(int i=0;i<6;i++){ if(i>=uFaceCount) break; vec4 f=uFaces[i]; vec2 d=(src-f.xy)/max(f.zw*.5,vec2(1e-4)); if(dot(d,d)<1.) inFace=true; }
    if(inFace){
      if(uFaceP.x<.5){ vec2 cell=mix(10.,56.,uFaceP.y)*uTexel; t=texture(uTex,(floor(src/cell)+.5)*cell); }
      else if(uFaceP.x<1.5){ vec4 acc=vec4(0.); for(int i=0;i<24;i++){ float fi=float(i)+.5; float an=fi*2.39996; acc+=texture(uTex,src+vec2(cos(an),sin(an))*sqrt(fi/24.)*uTexel*mix(8.,40.,uFaceP.y)); } t=acc/24.; }
      else t=vec4(0.,0.,0.,t.a);
    }
  }
  vec3 c=t.rgb; float a=t.a;
  // Clarity: local contrast against a small neighbourhood. Dehaze: contrast against a wide one,
  // minus a veil that grows with local brightness (haze is bright), plus a little saturation.
  // Working locally keeps shadow detail that a global stretch would crush on dark footage.
  if(uC[16]!=0.||uC[17]!=0.){
    vec3 near=vec3(0.), far=vec3(0.);
    for(int i=0;i<8;i++){ float an=float(i)*.785; vec2 dir=vec2(cos(an),sin(an))*uTexel; near+=texture(uTex,src+dir*10.).rgb; far+=texture(uTex,src+dir*36.).rgb; }
    near/=8.; far/=8.;
    if(uC[16]!=0.) c+=(luma(c)-luma(near))*uC[16]*1.8;
    float dz=uC[17];
    if(dz!=0.){ c=far+(c-far)*(1.+dz*.9)-dz*.06*luma(far); float lz=luma(c); c=mix(vec3(lz),c,1.+dz*.3); }
  }
  if(uSegP.x>.5){ float m=texture(uSeg,src).r; a*=smoothstep(uSegP.y-uSegP.z,uSegP.y+uSegP.z+.001,m); }
  if(uC[13]>0.){ vec3 n=texture(uTex,src+vec2(uTexel.x,0.)).rgb+texture(uTex,src-vec2(uTexel.x,0.)).rgb+texture(uTex,src+vec2(0.,uTexel.y)).rgb+texture(uTex,src-vec2(0.,uTexel.y)).rgb;
    c+=(c-n*.25)*uC[13]*2.5; }
  if(uChroma.x>.5){
    // Distance in BT.709 YCbCr. Brightness counts more for a pale or grey key colour (a white
    // or black backdrop), and little for a strong one, so shadows on a green screen still key.
    vec3 kq=ycc(uKey); float ksat=length(kq.yz);
    float lw=mix(1.,.18,clamp(ksat*3.,0.,1.));
    // A 3x3 weighted average of the distance smooths the jagged, blocky edges of compressed video.
    float d=0.;
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
      vec3 s=ycc(texture(uTex,src+vec2(float(i),float(j))*uTexel).rgb);
      float w=(i==0?2.:1.)*(j==0?2.:1.);
      d+=w*length(vec3(s.yz-kq.yz,(s.x-kq.x)*lw));
    }
    d*=1.6/16.;
    float thr=uChroma.y*.5, soft=uChroma.z*.5+.002;
    float k=smoothstep(thr,thr+soft,d); k=k*k*(3.-2.*k); a*=k;
    // Spill: take the key colour's tint out of nearby pixels (green fringes, reflections)
    // while keeping their brightness, instead of greying them out.
    if(uChroma.w>0.&&ksat>.02){
      vec3 p=ycc(c); vec2 kd=kq.yz/ksat; float s=dot(p.yz,kd);
      float near=1.-smoothstep(thr,thr+soft+.45,d);
      if(s>0.) p.yz-=kd*s*clamp(uChroma.w*(.35+near),0.,1.);
      c=rgbFromYcc(p);
    }
  }
  c=grade(c,vUv);
  if(uBorderW>0.){ vec2 q=min(vUv,1.-vUv)*vec2(uAspect,1.); if(min(q.x,q.y)<uBorderW){ c=uBorder.rgb; a=1.; } }
  a*=maskAlpha(vUv)*uOpacity*(1.-smoothstep(uWipe-.02,uWipe,vUv.x));
  o=vec4(c*a,a);
}`;

export const FRAG_BLEND = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uDst; uniform sampler2D uSrc; uniform int uMode;
vec3 blend(vec3 b,vec3 s){
  if(uMode==1) return b*s;
  if(uMode==2) return 1.-(1.-b)*(1.-s);
  if(uMode==3) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,b));
  if(uMode==4) return min(b,s);
  if(uMode==5) return max(b,s);
  if(uMode==6) return min(b/max(1.-s,1e-3),1.);
  if(uMode==7) return 1.-min((1.-b)/max(s,1e-3),1.);
  if(uMode==8) return mix(2.*b*s,1.-2.*(1.-b)*(1.-s),step(.5,s));
  if(uMode==9) return (1.-2.*s)*b*b+2.*s*b;
  if(uMode==10) return abs(b-s);
  if(uMode==11) return b+s-2.*b*s;
  if(uMode==12) return min(b+s,1.);
  if(uMode==13) return max(b+s-1.,0.);
  return s;
}
void main(){ vec4 d=texture(uDst,vUv); vec4 s=texture(uSrc,vUv); vec3 sc=s.a>0.?s.rgb/s.a:vec3(0.);
  o=vec4(mix(d.rgb,blend(d.rgb,sc),s.a),1.); }`;

export const FRAG_BLIT = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o; uniform sampler2D uTex;
void main(){ o=vec4(texture(uTex,vec2(vUv.x,1.-vUv.y)).rgb,1.); }`;

const COMMON = `
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y); }`;

export const fxFragment = (body: string) => `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uRes; uniform float uTime; uniform float P0,P1,P2,P3;
vec4 S(vec2 uv){ return texture(uTex,uv); }
${COMMON}
${body}
void main(){ o=fx(vUv); }`;

export const transFragment = (body: string) => `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uA,uB; uniform vec2 uRes; uniform float uT;
vec4 A(vec2 uv){ return texture(uA,uv); }
vec4 B(vec2 uv){ return texture(uB,uv); }
${COMMON}
${body}
void main(){ o=tr(vUv,uT); }`;
