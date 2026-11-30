// Third batch of looks, all written for FloraLeaf. Same conventions as effects.ts:
// effects define vec4 fx(vec2 uv), transitions define vec4 tr(vec2 uv, float t).
// In both, uv.y = 0 is the top of the frame and colours are premultiplied.
import type { FilterDef, FxDef, FxParam, TransDef } from './effects';

const p = (key: string, label: string, def: number, min = 0, max = 1): FxParam => ({ key, label, min, max, def });
const amount = (def = 0.5) => p('amount', 'Amount', def);
const speed = (def = 0.5) => p('speed', 'Speed', def);
const ASP = 'vec2(uRes.x/uRes.y,1.)';

export const MORE_EFFECTS: FxDef[] = [
  // ---- 360° footage ----
  { id: 'panorama', name: '360° Panorama View', category: '360°', params: [p('yaw', 'Look left / right', 0.5), p('pitch', 'Look up / down', 0.5), p('fov', 'Field of view', 0.4)], glsl: `
    vec4 fx(vec2 uv){ float yaw=(P0-.5)*6.28318; float pitch=(P1-.5)*3.14159; float fov=radians(mix(40.,140.,P2));
      vec2 q=(uv-.5)*${ASP}*2.*tan(fov*.5);
      vec3 d=normalize(vec3(q.x,-q.y,1.));
      float cp=cos(pitch),sp=sin(pitch); d=vec3(d.x,d.y*cp+d.z*sp,-d.y*sp+d.z*cp);
      float cy=cos(yaw),sy=sin(yaw); d=vec3(d.x*cy+d.z*sy,d.y,-d.x*sy+d.z*cy);
      float lon=atan(d.x,d.z); float lat=asin(clamp(d.y,-1.,1.));
      return S(vec2(lon/6.28318+.5,.5-lat/3.14159)); }` },
  { id: 'tinyplanet', name: 'Tiny Planet', category: '360°', params: [p('zoom', 'Zoom', 0.5), p('turn', 'Turn', 0)], glsl: `
    vec4 fx(vec2 uv){ vec2 q=(uv-.5)*${ASP}; float r=length(q)*mix(5.,1.4,P0); float a=atan(q.y,q.x)+P1*6.28318+1.5708;
      float lat=2.*atan(r)-1.5708; return S(vec2(fract(a/6.28318),clamp(.5-lat/3.14159,0.,1.))); }` },
  { id: 'rabbithole', name: 'Rabbit Hole', category: '360°', params: [p('zoom', 'Zoom', 0.5), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec2 q=(uv-.5)*${ASP}; float r=length(q)*mix(5.,1.4,P0); float a=atan(q.y,q.x)+uTime*P1;
      float lat=1.5708-2.*atan(r); return S(vec2(fract(a/6.28318),clamp(.5-lat/3.14159,0.,1.))); }` },

  // ---- Distort ----
  { id: 'twirl', name: 'Twirl', category: 'Distort', params: [p('amount', 'Twist', 0.75), p('radius', 'Radius', 0.5)], glsl: `
    vec4 fx(vec2 uv){ vec2 q=(uv-.5)*${ASP}; float r=length(q); float a=(P0-.5)*12.*max(0.,1.-r/max(P1,.05));
      float s=sin(a),c=cos(a); q=mat2(c,-s,s,c)*q; q.x/=uRes.x/uRes.y; return S(q+.5); }` },
  { id: 'bulge', name: 'Bulge / Pinch', category: 'Distort', params: [p('amount', 'Pinch ↔ bulge', 0.75), p('radius', 'Radius', 0.45), p('x', 'Centre X', 0.5), p('y', 'Centre Y', 0.5)], glsl: `
    vec4 fx(vec2 uv){ vec2 c0=vec2(P2,P3); vec2 q=(uv-c0)*${ASP}; float r=length(q); float R=max(P1,.05); float k=(P0-.5)*2.;
      if(r<R){ float f=pow(r/R,1.+k*.85); q=normalize(q+1e-6)*f*R; } q.x/=uRes.x/uRes.y; return S(q+c0); }` },
  { id: 'flag', name: 'Waving Flag', category: 'Distort', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ float ph=uv.x*10.-uTime*(2.+P1*8.); vec4 c=S(vec2(uv.x,uv.y+sin(ph)*P0*.04)); c.rgb*=1.+cos(ph)*P0*.22; return c; }` },
  { id: 'shockwave', name: 'Shockwave', category: 'Distort', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec2 q=(uv-.5)*${ASP}; float t=fract(uTime*(.3+P1)); float d=length(q)-t*1.2; float w=exp(-d*d*400.)*P0*.06;
      vec4 c=S(uv-normalize(q+1e-5)/${ASP}*w); c.rgb+=w*4.*c.a; return c; }` },
  { id: 'glasstiles', name: 'Glass Tiles', category: 'Distort', params: [p('size', 'Tile size', 0.4), p('strength', 'Strength', 0.5)], glsl: `
    vec4 fx(vec2 uv){ float n=mix(30.,5.,P0); vec2 g=vec2(n*uRes.x/uRes.y,n); vec2 f=fract(uv*g)-.5; vec4 c=S(uv+f*P1*.05);
      c.rgb+=(.5-length(f))*.08*P1*c.a; return c; }` },
  { id: 'pixeldrift', name: 'Pixel Drift', category: 'Distort', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec2 b=floor(uv*vec2(24.,14.)); float n=noise(b*.3+uTime*(.5+P1*3.));
      vec2 q=uv+vec2(n-.5,noise(b*.3+9.+uTime)-.5)*P0*.06*step(.55,n); return S(q); }` },

  // ---- Blur ----
  { id: 'focusblur', name: 'Focus Spot', category: 'Blur', params: [amount(0.6), p('y', 'Focus Y', 0.5), p('size', 'Focus size', 0.35)], glsl: `
    vec4 fx(vec2 uv){ vec2 d=(uv-vec2(.5,P1))*${ASP}; float k=smoothstep(P2*.5,P2*.5+.35,length(d))*P0; vec4 acc=vec4(0.); const int N=20;
      for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996; acc+=S(uv+vec2(cos(a),sin(a)*uRes.x/uRes.y)*sqrt(f/float(N))*k*.03); }
      return acc/float(N); }` },
  { id: 'frosted', name: 'Frosted Glass', category: 'Blur', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec2 o=(vec2(hash(uv*uRes),hash(uv*uRes+7.))-.5)*P0*.04; vec4 c=S(uv+o); c.rgb=mix(c.rgb,c.rgb*.9+.08*c.a,P0); return c; }` },
  { id: 'dreamglow', name: 'Dream Glow', category: 'Light', params: [amount(0.6)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec4 b=vec4(0.); const int N=16; for(int i=0;i<N;i++){ float f=float(i)+.5; float a=f*2.39996;
        b+=S(uv+vec2(cos(a),sin(a))*sqrt(f/float(N))*.02/${ASP}); } b/=float(N);
      vec3 o=1.-(1.-c.rgb)*(1.-b.rgb*.8); o=mix(o,o*o*1.2,.3); return vec4(mix(c.rgb,o,P0),c.a); }` },

  // ---- Stylize ----
  { id: 'hexpixel', name: 'Hexagon Mosaic', category: 'Stylize', params: [p('size', 'Cell size', 0.4)], glsl: `
    vec2 hexCenter(vec2 q){ vec2 s=vec2(1.,1.7320508); vec2 a=mod(q,s)-s*.5; vec2 b=mod(q-s*.5,s)-s*.5; return dot(a,a)<dot(b,b)?q-a:q-b; }
    vec4 fx(vec2 uv){ float n=mix(160.,18.,P0); vec2 q=uv*${ASP}*n; return S(hexCenter(q)/n/${ASP}); }` },
  { id: 'triangles', name: 'Triangle Mosaic', category: 'Stylize', params: [p('size', 'Cell size', 0.4)], glsl: `
    vec4 fx(vec2 uv){ float n=mix(120.,14.,P0); vec2 q=uv*${ASP}*n; vec2 i=floor(q); vec2 f=fract(q);
      vec2 c=i+(f.x>f.y?vec2(.66,.33):vec2(.33,.66)); return S(c/n/${ASP}); }` },
  { id: 'watercolor', name: 'Watercolour', category: 'Stylize', params: [amount(0.8)], glsl: `
    vec4 fx(vec2 uv){ vec4 acc=vec4(0.); for(int i=0;i<12;i++){ float a=float(i)*2.39996; acc+=S(uv+vec2(cos(a),sin(a))*(.003+.004*P0)/${ASP}); } acc/=12.;
      vec2 e=2./uRes; float ed=length(S(uv+vec2(e.x,0.)).rgb-S(uv-vec2(e.x,0.)).rgb)+length(S(uv+vec2(0.,e.y)).rgb-S(uv-vec2(0.,e.y)).rgb);
      vec3 col=floor(acc.rgb*6.+.5)/6.; col=mix(acc.rgb,col,.5); col*=1.-ed*P0*.8;
      col+=(noise(uv*uRes/6.)*.08+noise(uv*12.)*.06-.04)*acc.a; return vec4(mix(S(uv).rgb,col,P0),acc.a); }` },
  { id: 'cartoon', name: 'Cartoon', category: 'Stylize', params: [amount(0.9)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 e=1.2/uRes;
      float gx=dot(S(uv+vec2(e.x,0.)).rgb-S(uv-vec2(e.x,0.)).rgb,vec3(.33)); float gy=dot(S(uv+vec2(0.,e.y)).rgb-S(uv-vec2(0.,e.y)).rgb,vec3(.33));
      float edge=smoothstep(.12,.3,length(vec2(gx,gy))*3.); vec3 q=floor(c.rgb*5.+.5)/5.; q=mix(vec3(dot(q,vec3(.33))),q,1.3);
      return vec4(mix(c.rgb,mix(q,vec3(0.),edge)*c.a,P0),c.a); }` },
  { id: 'colorsketch', name: 'Colour Pencil', category: 'Stylize', params: [amount(0.9)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 e=1.5/uRes; float g=length(S(uv+vec2(e.x,0.)).rgb-S(uv-vec2(e.x,0.)).rgb)+length(S(uv+vec2(0.,e.y)).rgb-S(uv-vec2(0.,e.y)).rgb);
      float k=clamp(g*2.5,0.,1.); vec3 paper=vec3(.97,.95,.9); vec3 s=paper*(1.-k)+c.rgb*.25*k; s=mix(s,mix(paper,c.rgb,.35),.4);
      return vec4(mix(c.rgb,s*c.a,P0),c.a); }` },
  { id: 'echo', name: 'Ghost Echo', category: 'Stylize', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 o=vec2(sin(uTime*1.5),cos(uTime*1.2))*P0*.03; vec4 a=S(uv+o),b=S(uv-o);
      return vec4(max(c.rgb,max(a.rgb,b.rgb)*.5),max(c.a,max(a.a,b.a)*.5)); }` },
  { id: 'gradientwash', name: 'Gradient Wash', category: 'Stylize', params: [amount(0.6), speed(0.3)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 g=mix(vec3(.53,.68,.22),vec3(.647,.435,1.),clamp(uv.x*.7+uv.y*.5+sin(uTime*(.2+P1))*.2,0.,1.));
      vec3 o=mix(2.*c.rgb*g,c.a-2.*(c.a-c.rgb)*(1.-g),step(.5*c.a,c.rgb)); return vec4(mix(c.rgb,o,P0),c.a); }` },
  { id: 'huecycle', name: 'Rainbow Shift', category: 'Stylize', params: [amount(0.8), speed(0.3)], glsl: `
    vec3 hrot(vec3 c,float a){ const vec3 k=vec3(.57735); float ca=cos(a); return c*ca+cross(k,c)*sin(a)+k*dot(k,c)*(1.-ca); }
    vec4 fx(vec2 uv){ vec4 c=S(uv); return vec4(mix(c.rgb,clamp(hrot(c.rgb,uTime*(1.+P1*5.)+uv.x*2.),0.,c.a),P0),c.a); }` },

  // ---- Glitch ----
  { id: 'drip', name: 'Light Drip', category: 'Glitch', params: [amount(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec4 m=c; float lm=dot(m.rgb,vec3(.33));
      for(int i=1;i<16;i++){ vec4 s=S(uv-vec2(0.,float(i)*P0*.006)); float l=dot(s.rgb,vec3(.33)); if(l>.6&&l>lm){ m=s; lm=l; } }
      return mix(c,m,.85); }` },
  { id: 'matrix', name: 'Code Rain', category: 'Glitch', params: [amount(0.6), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 g=uRes/14.; vec2 cell=floor(uv*g); float sp=.5+hash(vec2(cell.x,1.))*1.5;
      float y=fract(-uv.y*.5+uTime*sp*(.2+P1)*.5+hash(vec2(cell.x,3.))); float trail=pow(y,6.);
      float glyph=step(.5,hash(cell+floor(uTime*8.)))*.7+.3; vec2 f=fract(uv*g); float shape=step(.15,f.x)*step(f.x,.85)*step(.1,f.y)*step(f.y,.9);
      vec3 col=vec3(.2,1.,.35)*trail*glyph*shape; c.rgb=mix(c.rgb,c.rgb*.35,P0*.6)+col*P0; return c; }` },

  // ---- Light ----
  { id: 'shine', name: 'Shine Sweep', category: 'Light', params: [amount(0.6), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float t=fract(uTime*(.15+P1*.6)); float d=uv.x+uv.y*.5-(t*2.2-.5); c.rgb+=vec3(1.,.98,.92)*exp(-d*d*120.)*P0*c.a; return c; }` },
  { id: 'disco', name: 'Disco Lights', category: 'Light', params: [amount(0.6), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 add=vec3(0.); for(int i=0;i<4;i++){ float fi=float(i);
        vec2 q=vec2(.5+.4*sin(uTime*(.6+P1)*(1.+fi*.3)+fi*2.),.5+.35*cos(uTime*(.5+P1)*(1.2+fi*.2)+fi));
        add+=(.5+.5*cos(6.28*(fi*.25+vec3(0.,.33,.67))))*smoothstep(.25,0.,length((uv-q)*${ASP})); }
      c.rgb=c.rgb*(1.-P0*.4)+add*P0*c.a; return c; }` },

  // ---- Particles and weather ----
  { id: 'embers', name: 'Rising Embers', category: 'Particles', params: [amount(0.5), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 add=vec3(0.); for(int i=0;i<3;i++){ float s=float(i)*5.+6.; vec2 q=uv*vec2(s*uRes.x/uRes.y,s);
        q.y+=uTime*(.3+P1)*(.6+float(i)*.3); q.x+=sin(uTime+q.y*.7+float(i))*.2; vec2 id=floor(q); vec2 f=fract(q)-.5; float h=hash(id+float(i)*5.);
        if(h<1.-P0*.5) continue; vec2 o=(vec2(hash(id+1.),hash(id+2.))-.5)*.6;
        add+=mix(vec3(1.,.35,.05),vec3(1.,.8,.3),hash(id+3.))*smoothstep(.12,0.,length(f-o))*(.6+.4*sin(uTime*6.+h*20.)); }
      c.rgb+=add; c.a=max(c.a,clamp(dot(add,vec3(.33)),0.,1.)); return c; }` },
  { id: 'starfield', name: 'Warp Stars', category: 'Particles', params: [amount(0.6), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 q0=(uv-.5)*${ASP}; float add=0.; for(int i=0;i<4;i++){ float z=fract(float(i)*.25+uTime*(.05+P1*.3));
        vec2 q=q0*mix(20.,1.,z); vec2 id=floor(q); vec2 f=fract(q)-.5; float h=hash(id+float(i)*13.); if(h>P0*.25) continue;
        add+=smoothstep(.06*z+.01,0.,length(f-(vec2(hash(id+1.),hash(id+2.))-.5)*.7))*z*1.5; }
      c.rgb+=vec3(add); c.a=max(c.a,clamp(add,0.,1.)); return c; }` },
  { id: 'glitter', name: 'Glitter', category: 'Particles', params: [amount(0.5), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 g=floor(uv*uRes/3.); float h=hash(g); float tw=pow(max(0.,sin(uTime*(3.+P1*8.)+h*40.)),20.);
      c.rgb+=mix(vec3(1.,.85,.5),vec3(.85,.7,1.),hash(g+3.))*tw*step(1.-P0*.08,h)*1.5; return c; }` },
  { id: 'lightning', name: 'Lightning', category: 'Weather', params: [amount(0.7), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float t=floor(uTime*(2.+P1*6.)); float f=step(.8,hash(vec2(t,1.)))*hash(vec2(t,2.));
      float bx=hash(vec2(t,3.))*.6+.2+(noise(vec2(uv.y*8.,t))-.5)*.25+(noise(vec2(uv.y*30.,t+5.))-.5)*.05;
      float bolt=smoothstep(.006,0.,abs(uv.x-bx))*step(uv.y,hash(vec2(t,4.))*.6+.4)*step(.55,hash(vec2(t,6.)));
      c.rgb+=(vec3(.85,.9,1.)*bolt*2.+vec3(.6,.7,1.)*f*.6)*P0; return c; }` },
  { id: 'underwater', name: 'Underwater', category: 'Weather', params: [amount(0.7)], glsl: `
    vec4 fx(vec2 uv){ vec2 w=vec2(noise(uv*6.+uTime*.6),noise(uv*6.-uTime*.5))-.5; vec4 c=S(uv+w*.01*P0);
      float ca=pow(abs(sin(noise(uv*9.+uTime*.4)*12.)),8.)*.25; c.rgb=mix(c.rgb,c.rgb*vec3(.55,.85,1.)+(vec3(0.,.04,.08)+ca)*c.a,P0); return c; }` },

  // ---- Frames and retro ----
  { id: 'heartframe', name: 'Heart Vignette', category: 'Frames', params: [amount(0.8), p('size', 'Size', 0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 q=(uv-.5)*${ASP}*2.4/(P1*1.5+.5); q.y=-q.y+.3; float hy=q.y-sqrt(abs(q.x)); float h=q.x*q.x+hy*hy;
      float m=smoothstep(.9,1.25,h)*P0; c.rgb=mix(c.rgb,vec3(1.,.55,.7),m); c.a=max(c.a,m); return c; }` },
  { id: 'filmstrip', name: 'Film Strip', category: 'Frames', params: [p('size', 'Border', 0.5)], glsl: `
    vec4 fx(vec2 uv){ float bw=P0*.09; if(uv.x<bw||uv.x>1.-bw){ float k=fract(uv.y*uRes.y/uRes.x*18.); float hole=step(.35,k)*step(k,.75);
        float inx=uv.x<bw?abs(uv.x-bw*.5)/(bw*.5):abs(uv.x-(1.-bw*.5))/(bw*.5); return inx<.45&&hole>0.?vec4(.92,.9,.85,1.):vec4(.05,.05,.05,1.); }
      return S(vec2((uv.x-bw)/(1.-2.*bw),uv.y)); }` },
  { id: 'projector', name: 'Old Projector', category: 'Retro', params: [amount(0.7)], glsl: `
    vec4 fx(vec2 uv){ float t=floor(uTime*24.); vec4 c=S(uv+vec2(0.,(hash(vec2(t,1.))-.5)*.003*P0)); float fl=1.+(hash(vec2(t,2.))-.5)*.25*P0;
      vec2 v=uv-.5; c.rgb*=fl*(1.-dot(v,v)*P0*1.8); c.rgb=mix(c.rgb,c.rgb*vec3(1.05,1.,.88),P0); return c; }` },
  { id: 'cybergrid', name: 'Cyber Grid', category: 'Stylize', params: [amount(0.65), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float hz=max(.04,uv.y-.45); vec2 g=vec2((uv.x-.5)/hz*3.,1./hz+uTime*(1.+P1*4.));
      vec2 f=abs(fract(g)-.5); float line=smoothstep(.06,0.,min(f.x,f.y))*smoothstep(.45,.95,uv.y);
      vec3 neon=mix(vec3(.65,.3,1.),vec3(.1,.9,1.),uv.y)*line; c.rgb=mix(c.rgb,c.rgb*vec3(.75,.7,1.)+neon*1.4,P0); return c; }` },
  { id: 'ledwall', name: 'LED Matrix Wall', category: 'Stylize', params: [p('size', 'LED size', 0.45), p('glow', 'Brightness', 0.6)], glsl: `
    vec4 fx(vec2 uv){ float n=mix(140.,28.,P0); vec2 g=vec2(n*uRes.x/uRes.y,n); vec2 id=floor(uv*g)+.5; vec2 f=fract(uv*g)-.5;
      vec4 c=S(id/g); float dotMask=smoothstep(.48,.28,length(f)); vec3 led=c.rgb*dotMask*(.8+P1*.7);
      return vec4(led,c.a); }` },
  { id: 'anamorphic', name: 'Anamorphic Streak', category: 'Light', params: [amount(0.6), p('threshold', 'Threshold', 0.65)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec3 streak=vec3(0.); const int N=16;
      for(int i=-N;i<=N;i++){ float o=float(i)/float(N)*.18; vec3 s=S(uv+vec2(o,0.)).rgb; float l=dot(s,vec3(.33));
        streak+=max(0.,l-P1)*vec3(.35,.65,1.)*exp(-abs(float(i))*.12); }
      c.rgb+=streak*P0*.35*c.a; return c; }` },
  { id: 'neonpulse', name: 'Neon Border Pulse', category: 'Frames', params: [amount(0.8), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); vec2 d=min(uv,1.-uv); float b=min(d.x*uRes.x/uRes.y,d.y);
      float pulse=.6+.4*sin(uTime*(2.+P1*6.)); float glow=exp(-b*28.)*P0*pulse;
      vec3 col=mix(vec3(.53,.68,.22),vec3(.65,.44,1.),.5+.5*sin(uv.x*4.+uv.y*4.+uTime*2.));
      c.rgb=mix(c.rgb,col,glow); c.a=max(c.a,glow); return c; }` },
  { id: 'frostframe', name: 'Frosty Edges', category: 'Weather', params: [amount(0.7)], glsl: `
    vec4 fx(vec2 uv){ float n=noise(uv*18.)*.5+noise(uv*42.)*.25; float r=length((uv-.5)*1.5)+n*.35;
      float m=smoothstep(.55,1.05,r)*P0; vec4 c=S(uv+(vec2(noise(uv*30.),noise(uv*30.+9.))-.5)*m*.02);
      c.rgb=mix(c.rgb,vec3(.82,.93,1.)*c.a,m*.75); return c; }` },
  { id: 'vhsrewind', name: 'VHS Rewind', category: 'Glitch', params: [amount(0.65), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float y=fract(uv.y+uTime*(.4+P1)); float band=smoothstep(.08,0.,abs(y-.3))+smoothstep(.05,0.,abs(y-.75));
      float j=(hash(vec2(floor(uv.y*80.),floor(uTime*30.)))-.5)*band*.08*P0;
      vec4 c=S(vec2(uv.x+j,uv.y)); float n=hash(uv*uRes+uTime*100.)*band*P0;
      c.rgb=mix(c.rgb,vec3(n),band*P0*.55); return c; }` },
  { id: 'nightvision', name: 'Night Vision', category: 'Stylize', params: [amount(0.85)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float l=dot(c.rgb,vec3(.299,.587,.114));
      float scan=.92+.08*sin(uv.y*uRes.y*1.4); float gr=(hash(uv*uRes+uTime*60.)-.5)*.14;
      float vig=1.-dot(uv-.5,uv-.5)*1.4; vec3 nv=vec3(.12,1.,.25)*pow(clamp(l*1.4+gr,0.,1.),.8)*scan*vig;
      return vec4(mix(c.rgb,nv*c.a,P0),c.a); }` },
  { id: 'halftonecolor', name: 'CMYK Halftone', category: 'Stylize', params: [p('size', 'Dot size', 0.45), amount(0.85)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float n=mix(140.,36.,P0); vec2 q=uv*${ASP}*n;
      vec2 f=fract(q)-.5; float d=length(f)*1.4; vec3 dots=smoothstep(d-.15,d+.15,c.rgb*1.15);
      return vec4(mix(c.rgb,dots*c.a,P1),c.a); }` },
  { id: 'heatwave', name: 'Desert Heat', category: 'Distort', params: [amount(0.6), speed(0.5)], glsl: `
    vec4 fx(vec2 uv){ float w=sin(uv.y*28.-uTime*(3.+P1*7.))*cos(uv.x*16.+uTime*2.)*.008*P0;
      vec4 c=S(uv+vec2(w,w*.5)); c.rgb=mix(c.rgb,c.rgb*vec3(1.08,.98,.86),P0*.5); return c; }` },
  { id: 'auroraglow', name: 'Northern Lights', category: 'Light', params: [amount(0.65), speed(0.4)], glsl: `
    vec4 fx(vec2 uv){ vec4 c=S(uv); float w=sin(uv.x*6.+uTime*(.6+P1*2.)+noise(uv*3.+uTime*.3)*3.);
      float curtain=smoothstep(.6,0.,abs(uv.y-.35+w*.12))*(1.-uv.y);
      vec3 col=mix(vec3(.1,1.,.55),vec3(.6,.3,1.),uv.x+.3*sin(uTime));
      c.rgb+=col*curtain*P0*c.a; return c; }` },
];

export const MORE_TRANSITIONS: TransDef[] = [
  { id: 'slideover', name: 'Slide Over', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); return uv.x>1.-e?B(vec2(uv.x-(1.-e),uv.y)):A(uv); }` },
  { id: 'uncover', name: 'Uncover', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); return uv.x<1.-e?A(vec2(uv.x+e,uv.y)):B(uv); }` },
  { id: 'squeeze', name: 'Squeeze', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); return uv.x<1.-e?A(vec2(uv.x/max(1.-e,1e-4),uv.y)):B(vec2((uv.x-(1.-e))/max(e,1e-4),uv.y)); }` },
  { id: 'fold', name: 'Fold', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); if(uv.x<1.-e){ vec4 a=A(vec2(uv.x/max(1.-e,1e-4),uv.y)); return vec4(a.rgb*(1.-e*.6),a.a); }
      vec4 b=B(vec2((uv.x-(1.-e))/max(e,1e-4),uv.y)); return vec4(b.rgb*(.4+.6*e),b.a); }` },
  { id: 'windowslice', name: 'Window Slices', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float i=floor(uv.x*10.); float q=clamp((t-i/10.*.4)/.6,0.,1.); q=q*q*(3.-2.*q);
      return uv.y<q?B(vec2(uv.x,uv.y+1.-q)):A(vec2(uv.x,uv.y-q)); }` },
  { id: 'bounceup', name: 'Spring Up', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float u=t-1.; float e=1.+2.70158*u*u*u+1.70158*u*u; float off=1.-e; return uv.y>=off?B(vec2(uv.x,uv.y-off)):A(uv); }` },
  { id: 'swap', name: 'Card Swap', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); float sa=1.-e*.4, sb=.6+e*.4; vec2 ca=vec2(.5-e*.6,.5), cb=vec2(1.1-e*.6,.5);
      vec2 qa=(uv-ca)/sa+.5, qb=(uv-cb)/sb+.5;
      bool ina=all(greaterThanEqual(qa,vec2(0.)))&&all(lessThanEqual(qa,vec2(1.))); bool inb=all(greaterThanEqual(qb,vec2(0.)))&&all(lessThanEqual(qb,vec2(1.)));
      vec4 o=vec4(0.,0.,0.,1.); if(t<.5){ if(inb) o=B(qb); if(ina) o=A(qa); } else { if(ina) o=A(qa); if(inb) o=B(qb); } return o; }` },
  { id: 'zoomspin', name: 'Zoom Spin', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float a=k*1.2*(t<.5?1.:-1.);
      d=mat2(cos(a),-sin(a),sin(a),cos(a))*d*(1.-k*.5); d.x/=uRes.x/uRes.y; vec2 q=d+.5; return mix(A(q),B(q),smoothstep(.4,.6,t)); }` },
  { id: 'rotate2d', name: 'Rotate', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float asp=uRes.x/uRes.y; vec2 d=(uv-.5)*vec2(asp,1.); float e=t*t*(3.-2.*t); float a=(t<.5?e:e-1.)*1.5708;
      float s=1.+sin(t*3.14159)*.6; vec2 q=mat2(cos(a),-sin(a),sin(a),cos(a))*d*s; q.x/=asp; q+=.5;
      if(q.x<0.||q.x>1.||q.y<0.||q.y>1.) return vec4(0.,0.,0.,1.); return t<.5?A(q):B(q); }` },
  { id: 'lenszoom', name: 'Lens Bulge', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec2 d=uv-.5; vec2 q=.5+d*(1.-k*.6*(1.-length(d)*1.4)); return mix(A(q),B(q),smoothstep(.4,.6,t)); }` },
  { id: 'stretchswap', name: 'Stretch', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec2 q=vec2((uv.x-.5)/(1.+k*3.)+.5,uv.y); return mix(A(q),B(q),smoothstep(.45,.55,t)); }` },
  { id: 'whipup', name: 'Whip Up', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec4 acc=vec4(0.); const int N=14;
      for(int i=0;i<N;i++){ float o=float(i)/float(N)*.22*sin(t*3.14159); vec2 q=vec2(uv.x,fract(uv.y+e*2.+o)); acc+=mix(A(q),B(q),step(.5,t)); } return acc/float(N); }` },
  { id: 'pagepeel', name: 'Page Peel', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float d=(uv.x+(1.-uv.y))*.5-(t*1.6-.3); if(d<0.) return B(uv);
      vec4 a=A(uv); float edge=1.-smoothstep(0.,.03,d); return vec4(mix(a.rgb*mix(.55,1.,smoothstep(0.,.06,d)),vec3(.95)*a.a,edge*.6),a.a); }` },
  { id: 'polka', name: 'Polka Dots', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 g=vec2(12.*uRes.x/uRes.y,12.); vec2 f=fract(uv*g)-.5; return length(f)<t*.75?B(uv):A(uv); }` },
  { id: 'fan', name: 'Fan Open', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=uv-vec2(.5,1.05); float a=abs(atan(d.x,-d.y))/3.14159; return mix(A(uv),B(uv),step(a,t)); }` },
  { id: 'pinwheel', name: 'Pinwheel', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=uv-.5; float b=fract((atan(d.y,d.x)+3.14159)/6.28318*4.); return mix(A(uv),B(uv),step(b,t)); }` },
  { id: 'lumawipe', name: 'Soft Diagonal', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float g=(uv.x+uv.y)*.5; return mix(A(uv),B(uv),1.-smoothstep(t*1.25-.25,t*1.25,g)); }` },
  { id: 'curtain', name: 'Curtain Open', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t)*.5; float d=abs(uv.x-.5); return d<e?B(uv):A(vec2(uv.x+(uv.x<.5?e:-e),uv.y)); }` },
  { id: 'shutterblinds', name: 'Venetian Blinds', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ float f=fract(uv.y*12.); return f<t?B(uv):A(uv); }` },
  { id: 'spiralwipe', name: 'Spiral Wipe', category: 'Wipe', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float a=(atan(d.y,d.x)+3.14159)/6.28318;
      float s=length(d)*1.2+a*.35; return mix(A(uv),B(uv),1.-smoothstep(t*1.4-.1,t*1.4,s)); }` },
  { id: 'flashbang', name: 'Camera Flash', category: 'Camera', glsl: `vec4 tr(vec2 uv,float t){ vec4 c=mix(A(uv),B(uv),smoothstep(.35,.65,t)); float f=pow(sin(t*3.14159),3.);
      return vec4(mix(c.rgb,vec3(1.,.98,.92)*c.a,f*.85),c.a); }` },
  { id: 'diagonalpush', name: 'Diagonal Push', category: 'Slide', glsl: `vec4 tr(vec2 uv,float t){ float e=t*t*(3.-2.*t); vec2 q=uv+vec2(e,e);
      return q.x<1.&&q.y<1.?A(q):B(uv-vec2(1.-e,1.-e)); }` },
  { id: 'gridflip', name: 'Tile Flip', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec2 n=vec2(8.,5.); vec2 id=floor(uv*n); vec2 f=fract(uv*n); float d=(id.x+id.y)/(n.x+n.y);
      float q=clamp((t-d*.5)/.5,0.,1.); float s=abs(cos(q*3.14159)); if(abs(f.x-.5)>s*.5) return vec4(0.,0.,0.,1.);
      vec2 q2=(id+vec2((f.x-.5)/max(s,1e-3)+.5,f.y))/n; return q<.5?A(q2):B(q2); }` },
  { id: 'waterdrop', name: 'Water Drop', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float r=length(d);
      float w=sin(r*50.-t*25.)*.02*(1.-t); vec2 q=uv+normalize(d+1e-5)*w; return r<t*1.25?B(q):A(q); }` },
  { id: 'sparkdissolve', name: 'Sparkle Dissolve', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float n=hash(floor(uv*uRes/4.)); vec4 c=mix(A(uv),B(uv),step(n,t)); c.rgb+=vec3(1.,.95,.8)*step(abs(n-t),.02)*1.5*c.a; return c; }` },
  { id: 'chromaswap', name: 'RGB Swap', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159)*.04; vec4 a=mix(A(uv),B(uv),t);
      return vec4(mix(A(uv+vec2(k,0.)),B(uv+vec2(k,0.)),t).r,a.g,mix(A(uv-vec2(k,0.)),B(uv-vec2(k,0.)),t).b,a.a); }` },
  { id: 'leakfade', name: 'Light Leak Fade', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec4 c=mix(A(uv),B(uv),smoothstep(.35,.65,t));
      vec3 l=mix(vec3(1.,.5,.15),vec3(.65,.44,1.),clamp(uv.y+sin(t*4.)*.3,0.,1.))*smoothstep(.2,1.,noise(uv*2.+t*2.)+k*.5)*k; c.rgb=1.-(1.-c.rgb)*(1.-l*c.a); return c; }` },
  { id: 'inkbleed', name: 'Ink Bleed', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float r=length(d)+noise(uv*8.)*.25+noise(uv*24.)*.1; float th=t*1.3;
      vec4 c=mix(A(uv),B(uv),1.-smoothstep(th-.02,th,r)); c.rgb*=1.-(1.-smoothstep(0.,.04,abs(r-th)))*.6*sin(t*3.14159); return c; }` },
  { id: 'kaleidotrans', name: 'Kaleido Swap', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec2 d=(uv-.5)*vec2(uRes.x/uRes.y,1.); float a=atan(d.y,d.x)+k*2.; float s=6.28318/6.;
      float aa=mix(a,abs(mod(a,s)-s*.5),k); vec2 q=length(d)*vec2(cos(aa),sin(aa)); q.x/=uRes.x/uRes.y; q+=.5; return mix(A(q),B(q),smoothstep(.4,.6,t)); }` },
  { id: 'glitchmosh', name: 'Block Mosh', category: 'Stylized', glsl: `vec4 tr(vec2 uv,float t){ float k=sin(t*3.14159); vec2 b=floor(uv*vec2(16.,9.)); float h=hash(b+floor(t*10.));
      vec2 q=uv+(vec2(hash(b+1.),hash(b+2.))-.5)*.2*k*step(.6,h); return h<t?B(q):A(q); }` },
  { id: 'dipviolet', name: 'Dip to Violet', category: 'Basic', glsl: `vec4 tr(vec2 uv,float t){ vec4 c=t<.5?A(uv):B(uv); float k=1.-abs(t-.5)*2.; return vec4(mix(c.rgb,vec3(.647,.435,1.)*c.a,k),c.a); }` },
];

export const MORE_FILTERS: FilterDef[] = [
  { id: 'pop', name: 'Pop', category: 'Clean', adjust: { saturation: 0.25, contrast: 0.15, vibrance: 0.2 } },
  { id: 'vlog', name: 'Vlog Bright', category: 'Clean', adjust: { exposure: 0.12, vibrance: 0.2, shadows: 0.15, highlights: -0.12 } },
  { id: 'food', name: 'Tasty', category: 'Clean', adjust: { temperature: 0.12, saturation: 0.2, clarity: 0.15, exposure: 0.05 } },
  { id: 'portrait', name: 'Soft Portrait', category: 'Clean', adjust: { clarity: -0.25, fillLight: 0.2, temperature: 0.06, contrast: -0.05 } },
  { id: 'pastel', name: 'Pastel Dream', category: 'Clean', adjust: { fade: 0.18, exposure: 0.1, saturation: -0.15, vibrance: 0.25, highlights: -0.15 } },
  { id: 'spring', name: 'Spring', category: 'Nature', adjust: { tint: -0.1, exposure: 0.08, vibrance: 0.25, temperature: 0.05 } },
  { id: 'autumn', name: 'Autumn', category: 'Nature', adjust: { temperature: 0.25, tint: 0.06, saturation: 0.15, highlightHue: 0.08, highlightSat: 0.3 } },
  { id: 'ocean', name: 'Ocean', category: 'Nature', adjust: { temperature: -0.25, tint: -0.05, saturation: 0.15, shadowHue: 0.55, shadowSat: 0.3 } },
  { id: 'sunsetgold', name: 'Sunset Gold', category: 'Nature', adjust: { temperature: 0.32, tint: 0.08, vibrance: 0.22, highlightHue: 0.07, highlightSat: 0.35 } },
  { id: 'emerald', name: 'Emerald Forest', category: 'Nature', adjust: { temperature: -0.08, tint: -0.18, contrast: 0.14, shadowHue: 0.38, shadowSat: 0.35 } },
  { id: 'moodyblue', name: 'Moody Blue', category: 'Mood', adjust: { temperature: -0.2, contrast: 0.15, highlights: -0.15, shadowHue: 0.6, shadowSat: 0.3 } },
  { id: 'nightcity', name: 'Night City', category: 'Mood', adjust: { temperature: -0.15, tint: 0.12, contrast: 0.2, highlightHue: 0.9, highlightSat: 0.25, dehaze: 0.15 } },
  { id: 'cyberpunk', name: 'Cyberpunk', category: 'Mood', adjust: { tint: 0.25, saturation: 0.28, contrast: 0.22, shadowHue: 0.78, shadowSat: 0.45, highlightHue: 0.5, highlightSat: 0.35 } },
  { id: 'arctic', name: 'Arctic Cold', category: 'Mood', adjust: { temperature: -0.35, exposure: 0.06, contrast: 0.12, saturation: -0.15, highlightHue: 0.56, highlightSat: 0.25 } },
  { id: 'seventies', name: 'Seventies', category: 'Film', adjust: { fade: 0.2, temperature: 0.2, tint: 0.05, saturation: -0.1, highlightHue: 0.1, highlightSat: 0.3 } },
  { id: 'vividslide', name: 'Vivid Slide', category: 'Film', adjust: { contrast: 0.25, saturation: 0.2, temperature: 0.05, blacks: -0.08 } },
  { id: 'bleach', name: 'Bleach Bypass', category: 'Film', adjust: { saturation: -0.5, contrast: 0.35, clarity: 0.2 } },
  { id: 'crossproc', name: 'Cross Process', category: 'Film', adjust: { shadowHue: 0.55, shadowSat: 0.5, highlightHue: 0.15, highlightSat: 0.5, contrast: 0.1, saturation: 0.15 } },
  { id: 'cinegreen', name: 'Green Cinema', category: 'Film', adjust: { tint: -0.1, shadowHue: 0.45, shadowSat: 0.4, highlightHue: 0.12, highlightSat: 0.25, contrast: 0.12, saturation: -0.1 } },
  { id: 'kodachrome', name: 'Kodachrome', category: 'Film', adjust: { temperature: 0.14, contrast: 0.22, saturation: 0.18, vibrance: 0.2, shadowSat: 0.15, shadowHue: 0.05 } },
  { id: 'matteblack', name: 'Matte Cinema', category: 'Film', adjust: { fade: 0.28, contrast: 0.18, highlights: -0.15, saturation: -0.12 } },
  { id: 'sepiatone', name: 'Sepia Tone', category: 'Mono', adjust: { bw: 0.9, bwTone: 0.9, fade: 0.1 } },
  { id: 'selenium', name: 'Selenium', category: 'Mono', adjust: { bw: 1, bwTone: -0.8, contrast: 0.2 } },
  { id: 'silverplate', name: 'Silver Plate', category: 'Mono', adjust: { bw: 1, clarity: 0.3, contrast: 0.28, highlights: 0.1, blacks: -0.1 } },
];
