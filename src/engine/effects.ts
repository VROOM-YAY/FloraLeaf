// Effect, transition and filter catalogues. All shaders here are written for FloraLeaf.
import { EXTRA_EFFECTS, EXTRA_FILTERS, EXTRA_TRANSITIONS } from './effects-extra';
import { MORE_EFFECTS, MORE_FILTERS, MORE_TRANSITIONS } from './effects-more';

export interface FxParam { key: string; label: string; min: number; max: number; def: number; }
export interface FxDef { id: string; name: string; category: string; params: FxParam[]; glsl: string; }

const p = (key: string, label: string, def: number, min = 0, max = 1): FxParam => ({ key, label, min, max, def });
const amount = (def = 0.5) => p('amount', 'Amount', def);
const speed = (def = 0.5) => p('speed', 'Speed', def);

/* Every effect defines vec4 fx(vec2 uv). Available: S(uv) samples the layer premultiplied,
   uRes, uTime (seconds), P0..P3 (params in order), hash(), noise(). */
export const EFFECTS: FxDef[] = [
  { id: 'blur', name: 'Soft Blur', category: 'Blur', params: [amount(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 acc=vec4(0.); float r=P0*0.06; const int N=48;
      for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996; float d=sqrt(f/float(N))*r;
        acc+=S(uv+vec2(cos(a),sin(a)*uRes.x/uRes.y)*d); }
      return acc/float(N); }` },
  { id: 'zoomblur', name: 'Radial Zoom Blur', category: 'Blur', params: [amount(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 acc=vec4(0.); vec2 d=uv-.5; const int N=24;
      for(int i=0;i<N;i++){ acc+=S(.5+d*(1.-P0*.35*float(i)/float(N))); }
      return acc/float(N); }` },
  { id: 'motionblur', name: 'Directional Blur', category: 'Blur', params: [amount(0.3), p('angle', 'Angle', 0, 0, 1)], glsl: `
    vec4 fx(vec2 uv){ vec4 acc=vec4(0.); float a=P1*6.28318; vec2 d=vec2(cos(a),sin(a))*P0*.08; const int N=20;
      for(int i=0;i<N;i++){ acc+=S(uv+d*(float(i)/float(N-1)-.5)); }
      return acc/float(N); }` },
  { id: 'mosaic', name: 'Pixel Mosaic', category: 'Blur', params: [amount(0.3)], glsl: `
    vec4 fx(vec2 uv){ float n=mix(180.,12.,P0); vec2 g=vec2(n,n*uRes.y/uRes.x); return S((floor(uv*g)+.5)/g); }` },
  { id: 'regionmosaic', name: 'Region Redact', category: 'Blur',
    params: [p('x', 'Center X', 0.5), p('y', 'Center Y', 0.5), p('size', 'Size', 0.25), amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=abs(uv-vec2(P0,P1)); float s=P2*.5; if(d.x>s||d.y>s*uRes.x/uRes.y) return S(uv);
      float n=mix(120.,16.,P3); vec2 g=vec2(n,n*uRes.y/uRes.x); return S((floor(uv*g)+.5)/g); }` },

  { id: 'rgbsplit', name: 'RGB Split', category: 'Glitch', params: [amount(0.35), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ float o=P0*.03*(1.+.6*sin(uTime*(2.+P1*18.))); vec4 c=S(uv);
      return vec4(S(uv+vec2(o,0.)).r,c.g,S(uv-vec2(o,0.)).b,c.a); }` },
  { id: 'glitch', name: 'Digital Tear', category: 'Glitch', params: [amount(0.5), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float t=floor(uTime*(4.+P1*20.)); float band=floor(uv.y*(8.+hash(vec2(t,1.))*24.));
      float h=hash(vec2(band,t)); float on=step(1.-P0*.6,h); vec2 q=uv; q.x+=on*(hash(vec2(band,t+3.))-.5)*.25*P0;
      vec4 c=S(q); c.r=S(q+vec2(on*.012,0.)).r; c.b=S(q-vec2(on*.012,0.)).b; return c; }` },
  { id: 'vhs', name: 'Worn Tape', category: 'Glitch', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ float w=sin(uv.y*220.+uTime*9.)*.0012*P0+(noise(vec2(uv.y*30.,uTime*3.))-.5)*.008*P0;
      vec2 q=uv+vec2(w,0.); vec4 c=S(q); c.r=S(q+vec2(.004*P0,0.)).r; c.b=S(q-vec2(.004*P0,0.)).b;
      float line=.92+.08*sin(uv.y*uRes.y*1.2); float tr=smoothstep(.02,.0,abs(fract(uv.y-uTime*.13)-.5))*.25*P0;
      c.rgb=c.rgb*mix(1.,line,P0)+tr*c.a; return c; }` },
  { id: 'scanlines', name: 'CRT Lines', category: 'Glitch', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float l=.5+.5*sin(uv.y*uRes.y*2.1); c.rgb*=mix(1.,.6+.4*l,P0); return c; }` },

  { id: 'shake', name: 'Camera Shake', category: 'Motion', params: [amount(0.4), speed(0.6)], glsl: `
    vec4 fx(vec2 uv){ float t=uTime*(4.+P1*20.); vec2 o=vec2(noise(vec2(t,3.))-.5,noise(vec2(t,9.))-.5)*P0*.09;
      return S((uv-.5)*(1.-P0*.09)+.5+o); }` },
  { id: 'pulse', name: 'Beat Pulse', category: 'Motion', params: [amount(0.4), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float k=pow(fract(uTime*(.5+P1*3.)),2.); float z=1.-P0*.18*(1.-k); return S((uv-.5)*z+.5); }` },
  { id: 'wave', name: 'Water Ripple', category: 'Motion', params: [amount(0.3), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=uv-.5; float r=length(d); float w=sin(r*40.-uTime*(2.+P1*10.))*P0*.015; return S(uv+normalize(d+1e-5)*w); }` },
  { id: 'sway', name: 'Heat Haze', category: 'Motion', params: [amount(0.3), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ float n=noise(vec2(uv.y*18.,uTime*(1.+P1*5.)))-.5; return S(uv+vec2(n*P0*.03,0.)); }` },

  { id: 'mirror', name: 'Mirror Fold', category: 'Stylize', params: [p('axis', 'Vertical', 0)], glsl: `
    vec4 fx(vec2 uv){ vec2 q=uv; if(P0<.5) q.x=.5-abs(q.x-.5); else q.y=.5-abs(q.y-.5); return S(q); }` },
  { id: 'kaleido', name: 'Kaleidoscope', category: 'Stylize', params: [p('sides', 'Sides', 0.4), speed(0.2)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=uv-.5; d.x*=uRes.x/uRes.y; float n=floor(3.+P0*9.); float a=atan(d.y,d.x)+uTime*P1*.5; float s=6.28318/n;
      a=abs(mod(a,s)-s*.5); vec2 q=length(d)*vec2(cos(a),sin(a)); q.x/=uRes.x/uRes.y; return S(q+.5); }` },
  { id: 'grid', name: 'Tile Grid', category: 'Stylize', params: [p('count', 'Count', 0.2)], glsl: `
    vec4 fx(vec2 uv){ float n=floor(2.+P0*6.); return S(fract(uv*n)); }` },
  { id: 'edges', name: 'Ink Sketch', category: 'Stylize', params: [amount(0.8)], glsl: `
    vec4 fx(vec2 uv){ vec2 e=1.5/uRes; float a=dot(S(uv-vec2(e.x,0.)).rgb,vec3(.33)),b=dot(S(uv+vec2(e.x,0.)).rgb,vec3(.33));
      float c=dot(S(uv-vec2(0.,e.y)).rgb,vec3(.33)),d=dot(S(uv+vec2(0.,e.y)).rgb,vec3(.33));
      float g=clamp(length(vec2(a-b,c-d))*5.,0.,1.); vec4 o=S(uv); return vec4(mix(o.rgb,vec3(1.-g)*o.a,P0),o.a); }` },
  { id: 'posterize', name: 'Poster Print', category: 'Stylize', params: [p('levels', 'Levels', 0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float n=floor(2.+(1.-P0)*10.); c.rgb=floor(c.rgb*n)/n; return c; }` },
  { id: 'duotone', name: 'Leaf Duotone', category: 'Stylize', params: [amount(0.8)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float l=dot(c.rgb,vec3(.3,.59,.11));
      vec3 d=mix(vec3(.647,.435,1.)*.55,vec3(.53,.68,.22)*1.3,l); return vec4(mix(c.rgb,d*c.a,P0),c.a); }` },
  { id: 'invert', name: 'Negative', category: 'Stylize', params: [amount(1)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); return vec4(mix(c.rgb,c.a-c.rgb,P0),c.a); }` },
  { id: 'lens', name: 'Lens Correction', category: 'Optics', params: [p('k', 'Distortion', 0.5), p('zoom', 'Zoom', 0.2)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=uv-.5; float k=(P0-.5)*1.2; vec2 q=d*(1.+k*dot(d,d)*2.)*(1.-P1*.3); return S(q+.5); }` },
  { id: 'fisheye', name: 'Fisheye', category: 'Optics', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=uv-.5; float r=length(d); float z=1.+P0*(r*r*3.-.5); return S(d*z+.5); }` },
  { id: 'aberration', name: 'Lens Fringe', category: 'Optics', params: [amount(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=(uv-.5)*P0*.05*length(uv-.5)*2.; vec4 c=S(uv); return vec4(S(uv+d).r,c.g,S(uv-d).b,c.a); }` },

  { id: 'filmgrain', name: 'Film Grain', category: 'Retro', params: [amount(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float n=hash(uv*uRes+fract(uTime)*91.)-.5; c.rgb+=n*P0*.3*c.a; return c; }` },
  { id: 'oldfilm', name: 'Aged Reel', category: 'Retro', params: [amount(0.6)], glsl: `
    vec4 fx(vec2 uv){ float t=floor(uTime*14.); vec2 q=uv+vec2(0.,(hash(vec2(t,2.))-.5)*.006*P0); vec4 c=S(q);
      float l=dot(c.rgb,vec3(.3,.59,.11)); vec3 sep=vec3(l*1.08,l*.92,l*.72); c.rgb=mix(c.rgb,sep,P0);
      float scratch=step(.997,hash(vec2(floor(uv.x*220.),t)))*.5; float fl=.92+.08*hash(vec2(t,5.));
      vec2 v=uv-.5; c.rgb=(c.rgb*fl+scratch*P0*c.a)*(1.-dot(v,v)*P0*1.4); return c; }` },
  { id: 'sepia', name: 'Sepia Wash', category: 'Retro', params: [amount(0.7)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 s=vec3(dot(c.rgb,vec3(.393,.769,.189)),dot(c.rgb,vec3(.349,.686,.168)),dot(c.rgb,vec3(.272,.534,.131)));
      return vec4(mix(c.rgb,s,P0),c.a); }` },

  { id: 'flash', name: 'Strobe Flash', category: 'Light', params: [amount(0.6), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float k=pow(1.-fract(uTime*(.5+P1*5.)),5.); c.rgb+=k*P0*c.a; return c; }` },
  { id: 'lightleak', name: 'Light Leak', category: 'Light', params: [amount(0.6), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float t=uTime*(.2+P1); float n=noise(uv*2.+vec2(t,-t*.7));
      float e=smoothstep(.2,1.,n)*smoothstep(.6,0.,uv.x+sin(t)*.3); vec3 l=mix(vec3(1.,.45,.1),vec3(.647,.435,1.),uv.y)*e*P0;
      c.rgb=1.-(1.-c.rgb)*(1.-l); return c; }` },
  { id: 'glow', name: 'Bloom Glow', category: 'Light', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 acc=vec4(0.); const int N=24; for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996; float d=sqrt(f/float(N))*.03;
        vec4 s=S(uv+vec2(cos(a),sin(a))*d); acc+=s*smoothstep(.5,1.,dot(s.rgb,vec3(.33))); }
      vec4 c=S(uv); c.rgb+=acc.rgb/float(N)*P0*3.; return c; }` },
  { id: 'rays', name: 'Sun Rays', category: 'Light', params: [amount(0.5), p('x', 'Source X', 0.75), p('y', 'Source Y', 0.15)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 d=uv-vec2(P1,P2); float a=atan(d.y,d.x);
      float r=noise(vec2(a*6.,uTime*.25))*smoothstep(1.1,.0,length(d)); c.rgb+=vec3(1.,.93,.75)*r*r*P0*c.a; return c; }` },

  { id: 'snow', name: 'Snowfall', category: 'Weather', params: [amount(0.6), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float acc=0.; for(int i=1;i<=4;i++){ float s=float(i)*7.;
        vec2 q=uv*vec2(s*uRes.x/uRes.y,s); q.y-=uTime*(.5+P1*2.)*float(i)*.4; q.x+=sin(uTime*.6+float(i))*.4;
        vec2 g=floor(q); vec2 f=fract(q)-.5; vec2 o=(vec2(hash(g),hash(g+7.))-.5)*.7;
        acc+=smoothstep(.09,.0,length(f-o))*step(1.-P0*.8,hash(g+3.)); }
      c.rgb=mix(c.rgb,vec3(c.a),clamp(acc,0.,1.)); return c; }` },
  { id: 'rain', name: 'Rain Streaks', category: 'Weather', params: [amount(0.6), speed(0.7)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float acc=0.; for(int i=1;i<=3;i++){ float s=float(i)*30.;
        vec2 q=vec2(uv.x*s+uv.y*3.,uv.y*s*.14-uTime*(1.+P1*5.)*float(i)); vec2 g=floor(q); vec2 f=fract(q);
        acc+=smoothstep(.08,.0,abs(f.x-.5))*smoothstep(0.,.5,f.y)*smoothstep(1.,.5,f.y)*step(1.-P0*.5,hash(g)); }
      c.rgb=mix(c.rgb,vec3(.8,.87,1.)*c.a,clamp(acc*.5,0.,1.)); return c; }` },
  { id: 'petals', name: 'Drifting Leaves', category: 'Weather', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); for(int i=1;i<=3;i++){ float s=float(i)*4.+2.;
        vec2 q=uv*vec2(s*uRes.x/uRes.y,s); q.y-=uTime*(.2+P1)*.6; q.x+=sin(uTime*.8+float(i)*2.)*.5;
        vec2 g=floor(q); vec2 f=fract(q)-.5; float a=hash(g)*6.28+uTime; mat2 m=mat2(cos(a),-sin(a),sin(a),cos(a)); vec2 r=m*(f-(vec2(hash(g+1.),hash(g+2.))-.5)*.5);
        float l=smoothstep(.02,.0,abs(r.x)*1.8+r.y*r.y*6.-.12)*step(1.-P0*.7,hash(g+5.));
        vec3 col=mix(vec3(.53,.68,.22),vec3(.647,.435,1.),hash(g+8.)); c.rgb=mix(c.rgb,col*c.a,l); }
      return c; }` },
];

export interface TransDef { id: string; name: string; category: string; glsl: string; }

/* Every transition defines vec4 tr(vec2 uv, float t), blending A(uv) into B(uv). */
export const TRANSITIONS: TransDef[] = [
  { id: 'fade', name: 'Crossfade', category: 'Basic', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),t); }` },
  { id: 'dip', name: 'Dip to Black', category: 'Basic', glsl: `vec4 tr(vec2 uv,float t){ vec4 c=t<.5?A(uv):B(uv); float k=abs(t-.5)*2.; return vec4(c.rgb*k,c.a); }` },
  { id: 'dipwhite', name: 'Dip to White', category: 'Basic', glsl: `vec4 tr(vec2 uv,float t){ vec4 c=t<.5?A(uv):B(uv); float k=1.-abs(t-.5)*2.; return vec4(mix(c.rgb,vec3(c.a),k),c.a); }` },
  { id: 'wipeleft', name: 'Wipe Left', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),step(1.-t,uv.x)); }` },
  { id: 'wiperight', name: 'Wipe Right', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),step(uv.x,t)); }` },
  { id: 'wipeup', name: 'Wipe Up', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),step(1.-t,uv.y)); }` },
  { id: 'wipedown', name: 'Wipe Down', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),step(uv.y,t)); }` },
  { id: 'iris', name: 'Iris Open', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); return mix(A(uv),B(uv),smoothstep(t*1.3,t*1.3-.03,length(d))); }` },
  { id: 'clock', name: 'Clock Sweep', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=uv-.5; float a=(atan(d.x,-d.y)+3.14159)/6.28318; return mix(A(uv),B(uv),step(a,t)); }` },
  { id: 'blinds', name: 'Blinds', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),step(fract(uv.y*9.),t)); }` },
  { id: 'dissolve', name: 'Noise Dissolve', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float n=noise(uv*14.)*.7+hash(uv*uRes)*.3; return mix(A(uv),B(uv),smoothstep(n-.05,n+.05,t*1.1-.05)); }` },
  { id: 'slideleft', name: 'Push Left', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 q=uv+vec2(e,0.); return q.x<1.?A(q):B(q-vec2(1.,0.)); }` },
  { id: 'slideright', name: 'Push Right', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 q=uv-vec2(e,0.); return q.x>0.?A(q):B(q+vec2(1.,0.)); }` },
  { id: 'slideup', name: 'Push Up', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 q=uv+vec2(0.,e); return q.y<1.?A(q):B(q-vec2(0.,1.)); }` },
  { id: 'slidedown', name: 'Push Down', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 q=uv-vec2(0.,e); return q.y>0.?A(q):B(q+vec2(0.,1.)); }` },
  { id: 'zoomin', name: 'Zoom Through', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 d=uv-.5; vec4 a=A(.5+d*(1.-e*.8)); vec4 b=B(.5+d*(1.8-e*.8)); return mix(a,b,smoothstep(.35,.65,t)); }` },
  { id: 'zoomout', name: 'Zoom Back', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 d=uv-.5; vec4 a=A(.5+d*(1.+e*.9)); vec4 b=B(.5+d*(.4+e*.6)); return mix(a,b,smoothstep(.35,.65,t)); }` },
  { id: 'spin', name: 'Spin Swap', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); float a=e*6.28318; vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float z=1.+sin(t*3.14159)*1.2; d=mat2(cos(a),-sin(a),sin(a),cos(a))*d*z; d.x/=uRes.x/uRes.y; vec2 q=fract(d+.5); return mix(A(q),B(q),smoothstep(.4,.6,t)); }` },
  { id: 'whip', name: 'Whip Pan', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec4 acc=vec4(0.); const int N=14; for(int i=0;i<N;i++){ float o=float(i)/float(N)*.22*sin(t*3.14159); vec2 q=vec2(fract(uv.x+e*2.+o),uv.y); acc+=mix(A(q),B(q),step(.5,t)); } return acc/float(N); }` },
  { id: 'blurswap', name: 'Blur Swap', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float r=sin(t*3.14159)*.05; vec4 acc=vec4(0.); const int N=24; for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996; vec2 o=vec2(cos(a),sin(a))*sqrt(f/float(N))*r; acc+=mix(A(uv+o),B(uv+o),t); } return acc/float(N); }` },
  { id: 'glitchcut', name: 'Glitch Cut', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); float band=floor(uv.y*16.); float o=(hash(vec2(band,floor(t*12.)))-.5)*.4*k; vec2 q=vec2(fract(uv.x+o),uv.y); vec4 c=t<.5?A(q):B(q); vec4 r=t<.5?A(q+vec2(.02*k,0.)):B(q+vec2(.02*k,0.)); return vec4(r.r,c.g,c.b,c.a); }` },
  { id: 'pixelate', name: 'Pixel Swap', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); float n=mix(400.,14.,k); vec2 g=vec2(n,n*uRes.y/uRes.x); vec2 q=(floor(uv*g)+.5)/g; return mix(A(q),B(q),smoothstep(.4,.6,t)); }` },
  { id: 'flare', name: 'Flash Burn', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec4 c=mix(A(uv),B(uv),smoothstep(.4,.6,t)); float k=pow(sin(t*3.14159),3.); c.rgb+=vec3(1.,.9,.7)*k*c.a; return c; }` },
  { id: 'leafwipe', name: 'Leaf Sweep', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float w=sin(uv.y*7.+t*5.)*.06; float e=t*1.3-.15; float m=smoothstep(e+.03,e-.03,uv.x+w); vec4 c=mix(A(uv),B(uv),m); float rim=smoothstep(.05,.0,abs(uv.x+w-e)); c.rgb=mix(c.rgb,mix(vec3(.53,.68,.22),vec3(.647,.435,1.),uv.y),rim*.9*sin(t*3.14159)); return c; }` },
];

export interface FilterDef { id: string; name: string; category: string; adjust: Record<string, number>; }

/** Original looks, built only from the colour controls. */
export const FILTERS: FilterDef[] = [
  { id: 'meadow', name: 'Meadow', category: 'Nature', adjust: { saturation: 0.18, temperature: 0.08, shadows: 0.1, vibrance: 0.2 } },
  { id: 'fern', name: 'Fern', category: 'Nature', adjust: { tint: -0.14, saturation: 0.08, contrast: 0.1 } },
  { id: 'moss', name: 'Moss', category: 'Nature', adjust: { tint: -0.1, saturation: -0.16, fade: 0.14, temperature: 0.06 } },
  { id: 'canopy', name: 'Canopy', category: 'Nature', adjust: { contrast: 0.2, shadows: -0.12, tint: -0.08, temperature: -0.05 } },
  { id: 'lagoon', name: 'Lagoon', category: 'Nature', adjust: { temperature: -0.2, saturation: 0.16, highlights: 0.1 } },
  { id: 'lilac', name: 'Lilac Dusk', category: 'Mood', adjust: { tint: 0.2, temperature: -0.1, fade: 0.1, contrast: 0.06 } },
  { id: 'ember', name: 'Ember', category: 'Mood', adjust: { temperature: 0.3, contrast: 0.14, saturation: 0.1, highlights: -0.1 } },
  { id: 'midnight', name: 'Midnight', category: 'Mood', adjust: { temperature: -0.28, exposure: -0.18, contrast: 0.18, saturation: -0.14 } },
  { id: 'dawn', name: 'First Light', category: 'Mood', adjust: { temperature: 0.16, tint: 0.08, exposure: 0.08, fade: 0.08 } },
  { id: 'storm', name: 'Stormfront', category: 'Mood', adjust: { saturation: -0.3, contrast: 0.24, temperature: -0.1, shadows: -0.1 } },
  { id: 'polaroid', name: 'Instant Print', category: 'Film', adjust: { fade: 0.24, temperature: 0.12, contrast: -0.08, saturation: -0.06 } },
  { id: 'kodaish', name: 'Warm Stock', category: 'Film', adjust: { temperature: 0.14, contrast: 0.14, saturation: 0.12, blacks: 0.06 } },
  { id: 'cinema', name: 'Teal Cinema', category: 'Film', adjust: { contrast: 0.2, temperature: -0.08, tint: -0.04, saturation: -0.04, fade: 0.04 } },
  { id: 'faded', name: 'Faded Reel', category: 'Film', adjust: { fade: 0.34, contrast: -0.12, saturation: -0.18 } },
  { id: 'mono', name: 'Silver', category: 'Mono', adjust: { saturation: -1, contrast: 0.14 } },
  { id: 'noir', name: 'Noir', category: 'Mono', adjust: { saturation: -1, contrast: 0.4, shadows: -0.2, vignette: 0.4 } },
  { id: 'ash', name: 'Ash', category: 'Mono', adjust: { saturation: -1, fade: 0.2, contrast: -0.1 } },
  { id: 'crisp', name: 'Crisp', category: 'Clean', adjust: { contrast: 0.12, sharpen: 0.3, vibrance: 0.14 } },
  { id: 'bright', name: 'Daylight', category: 'Clean', adjust: { exposure: 0.14, shadows: 0.16, highlights: -0.1 } },
  { id: 'pastelsoft', name: 'Pastel', category: 'Clean', adjust: { fade: 0.16, saturation: -0.1, exposure: 0.1, contrast: -0.1 } },
];

EFFECTS.push(...EXTRA_EFFECTS, ...MORE_EFFECTS);
TRANSITIONS.push(...EXTRA_TRANSITIONS, ...MORE_TRANSITIONS);
FILTERS.push(...EXTRA_FILTERS, ...MORE_FILTERS);

// Lookups by id, used on every rendered frame.
export const EFFECT_BY_ID = new Map(EFFECTS.map((e) => [e.id, e]));
export const TRANSITION_BY_ID = new Map(TRANSITIONS.map((t) => [t.id, t]));
export const FILTER_BY_ID = new Map(FILTERS.map((f) => [f.id, f]));

export const effectDefaults = (def: FxDef) => Object.fromEntries(def.params.map((x) => [x.key, x.def]));
