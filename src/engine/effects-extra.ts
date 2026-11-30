// Second batch of looks, all written for FloraLeaf. Same conventions as effects.ts.
import type { FilterDef, FxDef, FxParam, TransDef } from './effects';

const p = (key: string, label: string, def: number, min = 0, max = 1): FxParam => ({ key, label, min, max, def });
const amount = (def = 0.5) => p('amount', 'Amount', def);
const speed = (def = 0.5) => p('speed', 'Speed', def);
const ASPECT = 'vec2(uRes.x/uRes.y,1.)';

export const EXTRA_EFFECTS: FxDef[] = [
  { id: 'tiltshift', name: 'Tilt Shift', category: 'Blur', params: [p('blur', 'Blur', 0.6), p('y', 'Focus Y', 0.5), p('size', 'Focus size', 0.3)], glsl: `
    vec4 fx(vec2 uv){ float d=abs(uv.y-P1); float k=smoothstep(P2*.5,P2*.5+.25,d)*P0; vec4 acc=vec4(0.); const int N=24;
      for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996; float r=sqrt(f/float(N))*k*.04; acc+=S(uv+vec2(cos(a),sin(a)*uRes.x/uRes.y)*r); }
      vec4 c=acc/float(N); c.rgb*=1.+k*.12; return c; }` },
  { id: 'spinblur', name: 'Spin Blur', category: 'Blur', params: [amount(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=(uv-.5)*${ASPECT}; vec4 acc=vec4(0.); const int N=20;
      for(int i=0;i<N;i++){ float a=(float(i)/float(N-1)-.5)*P0*.3; vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*d; q.x/=uRes.x/uRes.y; acc+=S(q+.5); }
      return acc/float(N); }` },
  { id: 'bokeh', name: 'Bokeh', category: 'Blur', params: [amount(0.5), p('glow', 'Highlights', 0.6)], glsl: `
    vec4 fx(vec2 uv){ vec4 acc=vec4(0.); float ws=0.; const int N=40;
      for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996; float r=sqrt(f/float(N))*P0*.05;
        vec4 s=S(uv+vec2(cos(a),sin(a)*uRes.x/uRes.y)*r); float w=1.+pow(dot(s.rgb,vec3(.33)),3.)*8.*P1; acc+=s*w; ws+=w; }
      return acc/ws; }` },

  { id: 'blockglitch', name: 'Block Glitch', category: 'Glitch', params: [amount(0.5), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float t=floor(uTime*(3.+P1*15.)); vec2 b=floor(uv*vec2(12.,8.)); float h=hash(b+t); vec2 q=uv;
      if(h>1.-P0*.5) q+=(vec2(hash(b+t+1.),hash(b+t+2.))-.5)*.15*P0;
      vec4 c=S(q); if(h>1.-P0*.25) c.rgb=c.gbr; return c; }` },
  { id: 'chromawave', name: 'Chroma Wave', category: 'Glitch', params: [amount(0.4), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ float w=sin(uv.y*30.+uTime*(2.+P1*10.))*P0*.01; vec4 c=S(uv); return vec4(S(uv+vec2(w,0.)).r,c.g,S(uv-vec2(w,0.)).b,c.a); }` },
  { id: 'scanshift', name: 'Signal Roll', category: 'Glitch', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ float band=1.-smoothstep(0.,.06,abs(fract(uv.y-uTime*(.2+P1))-.5)); float n=noise(vec2(uv.y*200.,uTime*20.))-.5;
      return S(uv+vec2(n*band*P0*.08,0.)); }` },
  { id: 'digitalnoise', name: 'Static Noise', category: 'Glitch', params: [amount(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 g=floor(uv*uRes/4.); float n=hash(g+floor(uTime*24.));
      c.rgb=mix(c.rgb,vec3(n)*c.a,P0*.5*step(.5,hash(g*.7+floor(uTime*12.)))); return c; }` },
  { id: 'prism', name: 'Prism Split', category: 'Glitch', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=(uv-.5)*P0*.08; vec4 c=S(uv); return vec4(max(c.r,S(uv+d).r),c.g,max(c.b,S(uv-d).b),c.a); }` },

  { id: 'halftone', name: 'Halftone', category: 'Stylize', params: [p('size', 'Dot size', 0.4), p('color', 'Colour', 0.5)], glsl: `
    vec4 fx(vec2 uv){ float n=mix(140.,30.,P0); vec2 g=vec2(n,n*uRes.y/uRes.x); vec2 cc=(floor(uv*g)+.5)/g; vec4 s=S(cc);
      float l=dot(s.rgb,vec3(.3,.59,.11)); vec2 f=fract(uv*g)-.5; float r=sqrt(max(0.,1.-l))*.6;
      float ink=1.-smoothstep(r-.08,r,length(f)); vec3 col=mix(vec3(1.),vec3(.05),ink); col=mix(col,s.rgb*mix(1.,.45,ink),P1);
      return vec4(col*s.a,s.a); }` },
  { id: 'comic', name: 'Comic Ink', category: 'Stylize', params: [amount(0.6)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 e=1.5/uRes;
      float a=dot(S(uv-vec2(e.x,0.)).rgb,vec3(.33)),b=dot(S(uv+vec2(e.x,0.)).rgb,vec3(.33)),d=dot(S(uv-vec2(0.,e.y)).rgb,vec3(.33)),f=dot(S(uv+vec2(0.,e.y)).rgb,vec3(.33));
      float edge=smoothstep(.08,.25,length(vec2(a-b,d-f))*P0*4.); vec3 q=floor(c.rgb*4.+.5)/4.; q=mix(vec3(dot(q,vec3(.33))),q,1.4);
      return vec4(mix(q,vec3(0.),edge)*c.a,c.a); }` },
  { id: 'paint', name: 'Oil Paint', category: 'Stylize', params: [p('brush', 'Brush', 0.4)], glsl: `
    vec4 fx(vec2 uv){ vec2 e=(1.+P0*3.)/uRes; vec3 m0=vec3(0.),m1=vec3(0.),m2=vec3(0.),m3=vec3(0.),s0=vec3(0.),s1=vec3(0.),s2=vec3(0.),s3=vec3(0.);
      for(int j=0;j<=3;j++) for(int i=0;i<=3;i++){ vec2 o=vec2(float(i),float(j))*e;
        vec3 a=S(uv-o).rgb; m0+=a; s0+=a*a; vec3 b=S(uv+vec2(o.x,-o.y)).rgb; m1+=b; s1+=b*b;
        vec3 c=S(uv+o).rgb; m2+=c; s2+=c*c; vec3 d=S(uv+vec2(-o.x,o.y)).rgb; m3+=d; s3+=d*d; }
      m0/=16.; m1/=16.; m2/=16.; m3/=16.;
      vec3 v0=abs(s0/16.-m0*m0),v1=abs(s1/16.-m1*m1),v2=abs(s2/16.-m2*m2),v3=abs(s3/16.-m3*m3);
      float t0=v0.r+v0.g+v0.b,t1=v1.r+v1.g+v1.b,t2=v2.r+v2.g+v2.b,t3=v3.r+v3.g+v3.b;
      vec3 r=m0; float best=t0; if(t1<best){best=t1;r=m1;} if(t2<best){best=t2;r=m2;} if(t3<best){r=m3;}
      return vec4(r,S(uv).a); }` },
  { id: 'emboss', name: 'Emboss', category: 'Stylize', params: [amount(0.8)], glsl: `
    vec4 fx(vec2 uv){ vec2 e=1.5/uRes; vec4 c=S(uv); vec3 d=S(uv-e).rgb-S(uv+e).rgb; float g=.5+dot(d,vec3(.33))*2.;
      return vec4(mix(c.rgb,vec3(g)*c.a,P0),c.a); }` },
  { id: 'crosshatch', name: 'Pencil Hatch', category: 'Stylize', params: [amount(0.8)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float l=dot(c.rgb,vec3(.3,.59,.11)); vec2 q=uv*uRes; float h=1.;
      if(l<.8&&mod(q.x+q.y,10.)<1.5) h=0.; if(l<.6&&mod(q.x-q.y,10.)<1.5) h=0.;
      if(l<.4&&mod(q.x+q.y-5.,10.)<1.5) h=0.; if(l<.2&&mod(q.x-q.y-5.,10.)<1.5) h=0.;
      return vec4(mix(c.rgb,vec3(h)*c.a,P0),c.a); }` },
  { id: 'neonedge', name: 'Neon Outline', category: 'Stylize', params: [amount(0.8)], glsl: `
    vec4 fx(vec2 uv){ vec2 e=1.5/uRes; vec4 c=S(uv);
      float gx=dot(S(uv+vec2(e.x,0.)).rgb-S(uv-vec2(e.x,0.)).rgb,vec3(.33)), gy=dot(S(uv+vec2(0.,e.y)).rgb-S(uv-vec2(0.,e.y)).rgb,vec3(.33));
      float g=clamp(length(vec2(gx,gy))*6.,0.,1.); vec3 col=mix(vec3(.53,.68,.22),vec3(.647,.435,1.),clamp(uv.y+sin(uTime)*.2,0.,1.))*g*2.;
      return vec4(mix(c.rgb,col*c.a+c.rgb*.15,P0),c.a); }` },
  { id: 'thermal', name: 'Thermal Cam', category: 'Stylize', params: [amount(1)], glsl: `
    vec3 heat(float t){ vec3 a=mix(vec3(0.,0.,.3),vec3(.6,0.,.7),smoothstep(0.,.3,t)); a=mix(a,vec3(1.,.2,0.),smoothstep(.3,.6,t));
      a=mix(a,vec3(1.,.9,0.),smoothstep(.6,.85,t)); return mix(a,vec3(1.),smoothstep(.85,1.,t)); }
    vec4 fx(vec2 uv){ vec4 c=S(uv); float l=dot(c.rgb,vec3(.3,.59,.11)); return vec4(mix(c.rgb,heat(l)*c.a,P0),c.a); }` },
  { id: 'nightvision2', name: 'Night Vision', category: 'Stylize', params: [amount(1)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float l=dot(c.rgb,vec3(.3,.59,.11))*1.6+(hash(uv*uRes+fract(uTime)*50.)-.5)*.2;
      vec2 v=uv-.5; float vig=1.-dot(v,v)*2.2; float line=.9+.1*sin(uv.y*uRes.y*1.5);
      return vec4(mix(c.rgb,vec3(.15,1.,.2)*l*vig*line*c.a,P0),c.a); }` },
  { id: 'infrared', name: 'Infrared', category: 'Stylize', params: [amount(0.9)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 ir=vec3(c.g*1.2+c.r*.3,c.r*.4,c.b*.8+c.g*.3); ir=mix(ir,vec3(1.,.85,.95)*dot(ir,vec3(.33))*1.4,.3);
      return vec4(mix(c.rgb,ir,P0),c.a); }` },
  { id: 'colorpop', name: 'Colour Pop', category: 'Stylize', params: [p('hue', 'Keep hue', 0), p('range', 'Range', 0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 q=c.rgb/max(c.a,1e-4); float mx=max(q.r,max(q.g,q.b)),mn=min(q.r,min(q.g,q.b)),d=mx-mn; float h=0.;
      if(d>1e-4){ if(mx==q.r) h=mod((q.g-q.b)/d,6.); else if(mx==q.g) h=(q.b-q.r)/d+2.; else h=(q.r-q.g)/d+4.; h/=6.; }
      float dist=abs(h-P0); dist=min(dist,1.-dist); float keep=(1.-smoothstep(P1*.075,P1*.25+.02,dist))*step(.15,d);
      float g=dot(q,vec3(.3,.59,.11)); return vec4(mix(vec3(g),q,keep)*c.a,c.a); }` },
  { id: 'mirror4', name: 'Quad Mirror', category: 'Stylize', params: [], glsl: `
    vec4 fx(vec2 uv){ vec2 q=1.-abs(uv*2.-1.); return S(q); }` },
  { id: 'split3', name: 'Triple Strip', category: 'Stylize', params: [], glsl: `
    vec4 fx(vec2 uv){ return S(vec2(fract(uv.x*3.)/3.+1./3.,uv.y)); }` },
  { id: 'letterbox', name: 'Cinema Bars', category: 'Stylize', params: [p('size', 'Bar size', 0.6)], glsl: `
    vec4 fx(vec2 uv){ float bar=P0*.18; return (uv.y<bar||uv.y>1.-bar)?vec4(0.,0.,0.,1.):S(uv); }` },
  { id: 'gameboy', name: 'Handheld Pixel', category: 'Retro', params: [p('pixel', 'Pixel size', 0.4)], glsl: `
    vec4 fx(vec2 uv){ float n=mix(320.,80.,P0); vec2 g=vec2(n,n*uRes.y/uRes.x); vec4 c=S((floor(uv*g)+.5)/g);
      float l=floor(dot(c.rgb,vec3(.3,.59,.11))*3.99)/3.;
      vec3 pal=l<.2?vec3(.06,.22,.06):l<.5?vec3(.19,.38,.19):l<.8?vec3(.55,.67,.06):vec3(.61,.74,.06); return vec4(pal*c.a,c.a); }` },
  { id: 'crt', name: 'Tube TV', category: 'Retro', params: [amount(0.7)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=uv-.5; vec2 q=.5+d*(1.+dot(d,d)*P0*.35); if(q.x<0.||q.x>1.||q.y<0.||q.y>1.) return vec4(0.,0.,0.,1.);
      vec4 c=S(q); float line=.75+.25*sin(q.y*uRes.y*3.14159); float m=mod(floor(q.x*uRes.x),3.);
      vec3 mask=m<1.?vec3(1.,.7,.7):m<2.?vec3(.7,1.,.7):vec3(.7,.7,1.); c.rgb*=mix(vec3(1.),mask*line*1.25,P0);
      c.rgb*=1.-dot(d,d)*P0*1.2; return c; }` },
  { id: 'eightmm', name: 'Home Movie', category: 'Retro', params: [amount(0.7)], glsl: `
    vec4 fx(vec2 uv){ float t=floor(uTime*18.); vec2 q=uv+vec2(hash(vec2(t,3.))-.5,hash(vec2(t,4.))-.5)*.004*P0; vec4 c=S(q);
      c.rgb=mix(c.rgb,c.rgb*vec3(1.08,.98,.82)+vec3(.03,.02,0.)*c.a,P0); c.rgb*=.93+.07*hash(vec2(t,9.))*P0;
      c.rgb+=(hash(uv*uRes+t)-.5)*.12*P0*c.a; vec2 v=uv-.5; c.rgb*=1.-dot(v,v)*P0*1.5; return c; }` },
  { id: 'dust', name: 'Film Dust', category: 'Retro', params: [amount(0.6)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float t=floor(uTime*12.); vec2 g=floor(uv*uRes/3.);
      float spot=step(1.-P0*.004,hash(g+t)); float hair=step(.998,hash(vec2(floor(uv.x*90.+sin(uv.y*7.+t)*2.),t)))*step(.5,P0);
      c.rgb=mix(c.rgb,vec3(.05)*c.a,max(spot,hair*.6)); return c; }` },
  { id: 'polaroid', name: 'Photo Frame', category: 'Retro', params: [p('size', 'Border', 0.5)], glsl: `
    vec4 fx(vec2 uv){ float b=P0*.06; float bb=b*2.4; float ar=uRes.x/uRes.y; vec2 inner=vec2(b/ar*1.,b);
      if(uv.x<inner.x||uv.x>1.-inner.x||uv.y<b||uv.y>1.-bb) return vec4(vec3(.97,.96,.93),1.);
      vec2 q=vec2((uv.x-inner.x)/(1.-2.*inner.x),(uv.y-b)/(1.-b-bb)); return S(q); }` },

  { id: 'zoompunch', name: 'Zoom Punch', category: 'Motion', params: [amount(0.5), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float k=exp(-fract(uTime*(.5+P1*3.))*6.); return S((uv-.5)/(1.+P0*.25*k)+.5); }` },
  { id: 'swing', name: 'Pendulum', category: 'Motion', params: [amount(0.4), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ float a=sin(uTime*(1.+P1*6.))*P0*.15; vec2 d=(uv-.5)*${ASPECT}; d=mat2(cos(a),-sin(a),sin(a),cos(a))*d*(1.-P0*.12); d.x/=uRes.x/uRes.y; return S(d+.5); }` },
  { id: 'bounce', name: 'Bounce', category: 'Motion', params: [amount(0.4), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float b=abs(sin(uTime*(2.+P1*8.)))*P0*.06; return S((uv-.5)*(1.-P0*.06)+.5+vec2(0.,b-P0*.03)); }` },
  { id: 'kenburns', name: 'Slow Drift Zoom', category: 'Motion', params: [amount(0.5), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ float z=1.-P0*.2*(.5+.5*sin(uTime*(.2+P1))); vec2 o=vec2(sin(uTime*(.13+P1*.5)),cos(uTime*(.11+P1*.4)))*.03*P0; return S((uv-.5)*z+.5+o); }` },
  { id: 'dolly', name: 'Vertigo', category: 'Motion', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ float z=.5+.5*sin(uTime*(.5+P1*2.)); vec2 d=uv-.5; d*=vec2(1.-P0*.15*z,1.-P0*.3*z); return S(d+.5); }` },

  { id: 'flare', name: 'Lens Flare', category: 'Light', params: [amount(0.6), p('x', 'Source X', 0.25), p('y', 'Source Y', 0.25)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 asp=${ASPECT}; vec2 L=vec2(P1,P2); vec2 d=(uv-L)*asp; vec3 fl=vec3(1.,.9,.7)*(.02/(dot(d,d)+.002))*.08;
      for(int i=1;i<5;i++){ vec2 gp=mix(L,vec2(.5),float(i)*.55); float r=length((uv-gp)*asp); fl+=vec3(.5,.6,1.)*(1.-smoothstep(0.,.05+float(i)*.015,r))*.15; }
      fl+=vec3(1.,.8,.6)*exp(-abs(d.y)*60.)*.15*(1.-smoothstep(0.,.6,abs(d.x))); c.rgb+=fl*P0*max(c.a,.0); return c; }` },
  { id: 'rainbowleak', name: 'Rainbow Leak', category: 'Light', params: [amount(0.6), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float t=uTime*(.1+P1*.5); vec3 rb=.5+.5*cos(6.28318*(uv.x*.8+uv.y*.4+t+vec3(0.,.33,.67)));
      float m=smoothstep(.2,1.,noise(uv*1.5+t))*P0; c.rgb=1.-(1.-c.rgb)*(1.-rb*m*.7*c.a); return c; }` },
  { id: 'spotlight', name: 'Spotlight', category: 'Light', params: [amount(0.7), p('x', 'Centre X', 0.5), p('move', 'Movement', 0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 L=vec2(P1+sin(uTime*.7)*.1*P2,.5+cos(uTime*.5)*.1*P2); float d=length((uv-L)*${ASPECT});
      float k=1.-smoothstep(.15,.45,d); c.rgb*=mix(1.,.15+k*1.2,P0); return c; }` },
  { id: 'sparkle', name: 'Twinkle', category: 'Light', params: [amount(0.5), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 g=uv*vec2(24.*uRes.x/uRes.y,24.); vec2 id=floor(g); vec2 f=fract(g)-.5; float h=hash(id);
      float tw=pow(max(0.,sin(uTime*(2.+P1*6.)+h*30.)),8.);
      float star=(1.-smoothstep(0.,.06,abs(f.x)))*(1.-smoothstep(0.,.4,abs(f.y)))+(1.-smoothstep(0.,.06,abs(f.y)))*(1.-smoothstep(0.,.4,abs(f.x)));
      c.rgb+=vec3(1.,.95,.8)*star*tw*step(1.-P0*.25,h)*.8; return c; }` },

  { id: 'confetti', name: 'Confetti', category: 'Particles', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); for(int i=1;i<=3;i++){ float s=float(i)*6.+4.; vec2 q=uv*vec2(s*uRes.x/uRes.y,s);
        q.y-=uTime*(.3+P1)*(.6+float(i)*.2); q.x+=sin(uTime+float(i))*.3; vec2 id=floor(q); vec2 f=fract(q)-.5; float h=hash(id+float(i)*7.);
        if(h<1.-P0*.6) continue; float a=uTime*3.+h*20.; vec2 r=mat2(cos(a),-sin(a),sin(a),cos(a))*(f-(vec2(hash(id+1.),hash(id+2.))-.5)*.5);
        float rect=step(abs(r.x),.12)*step(abs(r.y),.05+.05*abs(sin(a))); vec3 col=.55+.45*cos(6.28*(h*3.+vec3(0.,.33,.67)));
        c.rgb=mix(c.rgb,col,rect); c.a=max(c.a,rect); } return c; }` },
  { id: 'hearts', name: 'Floating Hearts', category: 'Particles', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); for(int i=1;i<=3;i++){ float s=float(i)*3.+3.; vec2 q=uv*vec2(s*uRes.x/uRes.y,s);
        q.y+=uTime*(.2+P1)*(.5+float(i)*.15); q.x+=sin(uTime*.7+float(i)*2.+q.y)*.2; vec2 id=floor(q); vec2 f=fract(q)-.5; float h=hash(id+float(i)*3.);
        if(h<1.-P0*.5) continue; vec2 k=(f-(vec2(hash(id+4.),hash(id+5.))-.5)*.4)*3.2; k.y=-k.y+.25;
        float hy=k.y-sqrt(abs(k.x)); float heart=step(k.x*k.x+hy*hy,.35); vec3 col=mix(vec3(1.,.3,.55),vec3(.647,.435,1.),hash(id+6.));
        c.rgb=mix(c.rgb,col,heart*.9); c.a=max(c.a,heart*.9); } return c; }` },
  { id: 'fireflies', name: 'Fireflies', category: 'Particles', params: [amount(0.6), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 add=vec3(0.); for(int i=0;i<24;i++){ float fi=float(i); vec2 q=vec2(hash(vec2(fi,1.)),hash(vec2(fi,2.)));
        q+=vec2(sin(uTime*(.3+P1)+fi),cos(uTime*(.25+P1)*1.3+fi*2.))*.08; float d=length((uv-fract(q))*${ASPECT});
        add+=vec3(.75,1.,.4)*.0008/(d*d+.0004)*(.5+.5*sin(uTime*3.+fi*5.)); }
      c.rgb+=add*P0*.6; return c; }` },
  { id: 'bubbles', name: 'Bubbles', category: 'Particles', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); for(int i=1;i<=3;i++){ float s=float(i)*4.+3.; vec2 q=uv*vec2(s*uRes.x/uRes.y,s);
        q.y+=uTime*(.2+P1)*(.4+float(i)*.2); q.x+=sin(uTime+q.y*.5+float(i))*.15; vec2 id=floor(q); vec2 f=fract(q)-.5; float h=hash(id+float(i));
        if(h<1.-P0*.5) continue; float r=.15+.2*hash(id+2.); float d=length(f-(vec2(hash(id+3.),hash(id+4.))-.5)*.3);
        float rim=smoothstep(r-.05,r,d)*(1.-smoothstep(r,r+.02,d)); float glint=1.-smoothstep(0.,.05,length(f-vec2(-.3*r,.3*r)));
        c.rgb+=vec3(.85,.95,1.)*(rim*.7+glint*.6); } return c; }` },
  { id: 'fog', name: 'Rolling Fog', category: 'Particles', params: [amount(0.5), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float n=noise(uv*3.+vec2(uTime*.05*(1.+P1*4.),0.))*.6+noise(uv*7.-uTime*.03)*.4;
      c.rgb=mix(c.rgb,vec3(.85,.88,.9)*max(c.a,1.),n*P0*.8); return c; }` },
];

/* Transitions: vec4 tr(vec2 uv, float t) blending A(uv) into B(uv). */
export const EXTRA_TRANSITIONS: TransDef[] = [
  { id: 'cube', name: 'Cube Turn', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float x=t*t*(3.-2.*t); if(uv.x<1.-x){ float u=uv.x/max(1.-x,1e-4); float y=(uv.y-.5)*(1.+.3*x*u)+.5; return (y<0.||y>1.)?vec4(0.,0.,0.,1.):A(vec2(u,y)); }
      float u=(uv.x-(1.-x))/max(x,1e-4); float y=(uv.y-.5)*(1.+.3*(1.-x)*(1.-u))+.5; return (y<0.||y>1.)?vec4(0.,0.,0.,1.):B(vec2(u,y)); }` },
  { id: 'doorway', name: 'Doorway', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); float h=.5*e; if(uv.x<.5-h) return A(vec2(uv.x+h,uv.y)); if(uv.x>.5+h) return A(vec2(uv.x-h,uv.y));
      vec4 b=B((uv-.5)*(1.-.2*(1.-e))+.5); return vec4(b.rgb*(.5+.5*e),b.a); }` },
  { id: 'zoomblur', name: 'Cross Zoom', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec4 acc=vec4(0.); const int N=20; for(int i=0;i<N;i++){ vec2 q=(uv-.5)*(1.-k*.4*float(i)/float(N))+.5; acc+=mix(A(q),B(q),smoothstep(.4,.6,t)); } return acc/float(N); }` },
  { id: 'rotatescale', name: 'Twist Out', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float e=t<.5?t*2.:(1.-t)*2.; float a=(t<.5?1.:-1.)*e*1.57; float s=1.+e*2.;
      vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*d*s; q.x/=uRes.x/uRes.y; q+=.5; if(q.x<0.||q.x>1.||q.y<0.||q.y>1.) return vec4(0.,0.,0.,1.); return t<.5?A(q):B(q); }` },
  { id: 'bounceslide', name: 'Spring Slide', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float u=t-1.; float e=1.+2.70158*u*u*u+1.70158*u*u; float off=1.-e; return uv.x>=off?B(vec2(uv.x-off,uv.y)):A(uv); }` },
  { id: 'rowslide', name: 'Row Cascade', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float row=floor(uv.y*8.); float q=clamp((t-row/8.*.5)/.5,0.,1.); q=q*q*(3.-2.*q); float edge=1.-q; return uv.x>edge?B(vec2(uv.x-edge,uv.y)):A(uv); }` },
  { id: 'crosswarp', name: 'Cross Warp', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float x=smoothstep(0.,1.,t*2.+uv.x-1.); return mix(A((uv-.5)*(1.-x)+.5),B((uv-.5)*x+.5),x); }` },
  { id: 'splitv', name: 'Barn Doors', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float m=1.-smoothstep(t*.5-.01,t*.5+.01,abs(uv.x-.5)); return mix(A(uv),B(uv),m); }` },
  { id: 'splith', name: 'Horizon Open', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float m=1.-smoothstep(t*.5-.01,t*.5+.01,abs(uv.y-.5)); return mix(A(uv),B(uv),m); }` },
  { id: 'diamond', name: 'Diamond', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=abs(uv-.5)*vec2(uRes.x/uRes.y,1.); float m=1.-smoothstep(t*1.6-.02,t*1.6,d.x+d.y); return mix(A(uv),B(uv),m); }` },
  { id: 'heartwipe', name: 'Heart Reveal', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 q=(uv-.5)*vec2(uRes.x/uRes.y,1.)/max(t*1.6,1e-3)*1.6; q.y=-q.y+.25; float hy=q.y-sqrt(abs(q.x)); float h=q.x*q.x+hy*hy; return mix(A(uv),B(uv),step(h,.35)); }` },
  { id: 'starwipe', name: 'Star Reveal', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 q=(uv-.5)*vec2(uRes.x/uRes.y,1.); float a=atan(q.x,-q.y); float seg=6.28318/5.; float m=abs(mod(a+seg*.5,seg)-seg*.5)/(seg*.5);
      float r=length(q)/mix(1.,.45,m); return mix(A(uv),B(uv),1.-smoothstep(t*1.4-.02,t*1.4,r)); }` },
  { id: 'squares', name: 'Square Pop', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 g=vec2(10.,10.*uRes.y/uRes.x); vec2 f=fract(uv*g)-.5; float q=clamp((t-hash(floor(uv*g))*.5)/.5,0.,1.); float s=q*.5; return (abs(f.x)<s&&abs(f.y)<s)||q>=1.?B(uv):A(uv); }` },
  { id: 'shutter', name: 'Shutter', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ return mix(A(uv),B(uv),step(fract(uv.x*10.),t)); }` },
  { id: 'wind', name: 'Wind Sweep', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float r=hash(vec2(0.,floor(uv.y*uRes.y/3.))); float m=1.-smoothstep(-.2,0.,uv.x*.8+r*.2-t*1.2); return mix(A(uv),B(uv),m); }` },
  { id: 'circlecrop', name: 'Circle Out-In', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float r=length((uv-.5)*vec2(uRes.x/uRes.y,1.)); float R=(t<.5?1.-t*2.:(t-.5)*2.)*1.1; return r<R?(t<.5?A(uv):B(uv)):vec4(0.,0.,0.,1.); }` },
  { id: 'ripple', name: 'Ripple', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=uv-.5; float w=sin(length(d)*40.-t*20.)*.03*sin(t*3.14159); vec2 q=uv+normalize(d+1e-5)*w; return mix(A(q),B(q),smoothstep(.3,.7,t)); }` },
  { id: 'swirl', name: 'Swirl', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159)*6.; vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float a=k*max(0.,.8-length(d)); d=mat2(cos(a),-sin(a),sin(a),cos(a))*d; d.x/=uRes.x/uRes.y; vec2 q=d+.5; return mix(A(q),B(q),smoothstep(.35,.65,t)); }` },
  { id: 'burn', name: 'Burn Away', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float n=noise(uv*6.)*.6+noise(uv*20.)*.4; float th=t*1.2-.1; vec4 c=mix(B(uv),A(uv),smoothstep(th-.02,th+.02,n)); c.rgb+=vec3(1.,.45,.05)*(1.-smoothstep(0.,.08,abs(n-th)))*2.*c.a; return c; }` },
  { id: 'lumadissolve', name: 'Light Dissolve', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float l=dot(A(uv).rgb,vec3(.33)); return mix(A(uv),B(uv),smoothstep(l-.1,l+.1,t*1.2-.1)); }` },
  { id: 'filmburn', name: 'Film Burn', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec4 c=mix(A(uv),B(uv),smoothstep(.45,.55,t)); c.rgb+=vec3(1.,.55,.2)*smoothstep(.3,1.,noise(uv*3.+t*4.)+k*.6)*k*1.5; return c; }` },
  { id: 'glaresweep', name: 'Glare Sweep', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec4 c=mix(A(uv),B(uv),smoothstep(.3,.7,t)); float band=1.-smoothstep(0.,.12,abs(uv.x+uv.y*.4-t*1.6+.2)); c.rgb+=vec3(1.,.97,.9)*band*sin(t*3.14159)*c.a; return c; }` },
  { id: 'colorphase', name: 'Colour Phase', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec4 a=A(uv),b=B(uv); return vec4(mix(a.r,b.r,smoothstep(0.,.6,t)),mix(a.g,b.g,smoothstep(.2,.8,t)),mix(a.b,b.b,smoothstep(.4,1.,t)),mix(a.a,b.a,t)); }` },
  { id: 'morph', name: 'Morph', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec4 a=A(uv),b=B(uv); vec2 off=(a.rg-b.rg)*.15*sin(t*3.14159); return mix(A(uv+off*t),B(uv-off*(1.-t)),t); }` },
];

export const EXTRA_FILTERS: FilterDef[] = [
  { id: 'golden', name: 'Golden Hour', category: 'Mood', adjust: { temperature: 0.35, highlights: -0.1, shadows: 0.12, saturation: 0.12, splitBalance: 0.2 } },
  { id: 'neon', name: 'Neon Night', category: 'Mood', adjust: { tint: 0.22, contrast: 0.22, saturation: 0.3, temperature: -0.18, dehaze: 0.2 } },
  { id: 'cyber', name: 'Cyber Teal', category: 'Mood', adjust: { shadowSat: 0.5, shadowHue: 0.5, highlightSat: 0.4, highlightHue: 0.9, contrast: 0.18 } },
  { id: 'arcticnature', name: 'Arctic', category: 'Nature', adjust: { temperature: -0.32, exposure: 0.08, saturation: -0.12, clarity: 0.2 } },
  { id: 'desert', name: 'Desert Dust', category: 'Nature', adjust: { temperature: 0.24, fade: 0.14, saturation: -0.08, tint: 0.04 } },
  { id: 'mint', name: 'Mint', category: 'Clean', adjust: { tint: -0.12, exposure: 0.06, fade: 0.08, vibrance: 0.1 } },
  { id: 'peach', name: 'Peach', category: 'Clean', adjust: { temperature: 0.12, tint: 0.1, exposure: 0.08, fade: 0.06 } },
  { id: 'highkey', name: 'High Key', category: 'Clean', adjust: { exposure: 0.24, shadows: 0.3, contrast: -0.12, fillLight: 0.3 } },
  { id: 'lowkey', name: 'Low Key', category: 'Mood', adjust: { exposure: -0.2, contrast: 0.3, blacks: -0.15, vignette: 0.5 } },
  { id: 'rosevintage', name: 'Vintage Rose', category: 'Film', adjust: { fade: 0.2, tint: 0.12, highlightSat: 0.3, highlightHue: 0.95, saturation: -0.1 } },
  { id: 'clarityboost', name: 'Crystal', category: 'Clean', adjust: { clarity: 0.45, dehaze: 0.2, vibrance: 0.18 } },
  { id: 'warmbw', name: 'Warm Mono', category: 'Mono', adjust: { bw: 1, bwTone: 0.5, contrast: 0.12 } },
  { id: 'coolbw', name: 'Blue Mono', category: 'Mono', adjust: { bw: 1, bwTone: -0.5, contrast: 0.16 } },
];
