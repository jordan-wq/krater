// The moving water, mist and light on Home, drawn with WebGL over a still picture. Without WebGL the picture stays.
// Start it with mountScenes(), which returns a function that stops everything and frees the graphics memory.
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
const FRAG = `precision highp float;
uniform sampler2D tex; uniform vec2 res,off,size,shaft; uniform vec2 fade;
uniform float t,light,hor,mistY; uniform vec4 glowA,glowB;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return .55*noise(p)+.3*noise(p*2.1+7.)+.15*noise(p*4.3+3.);}
void main(){
 vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
 vec2 uv=(p-off)/size;
 float d=clamp((uv.y-hor)/(1.-hor),0.,1.6);
 float w=smoothstep(0.,.08,d);
 float q=2.6/(d+.16);
 float asp=size.x/size.y;
 float bend=2.2*noise(vec2(uv.x*asp*5.+t*.12,q*.8))+1.1*sin(uv.x*asp*4.+t*.3);
 float wave=sin(q*6.+t*1.05+bend*1.5)+.6*sin(q*10.-t*1.4-bend*2.3+uv.x*asp*7.);
 vec2 s=uv+w*wave*vec2((.0012+.0042*d)/asp*1.6,.0014+.0016*d);
 s.x=1.-abs(mod(s.x,2.)-1.);
 vec3 c=texture2D(tex,vec2(s.x,clamp(s.y,.002,.998))).rgb;
 float sky=1.-smoothstep(hor-.1,hor+.05,uv.y);
 float lum=dot(c,vec3(.3,.6,.1));
 float ray=fbm(vec2(dot(uv,shaft)*9.,t*.07))-.5;
 c*=1.+ray*1.05*smoothstep(.08,.42,lum)*(.35+.65*sky);
 vec3 side=mix(vec3(.55,.25,.15),vec3(.25,.5,.43),smoothstep(0.,.75,uv.x));
 float band=exp(-pow((uv.y-mistY)/.085,2.));
 float m=fbm(vec2(uv.x*asp*2.2-t*.035,uv.y*8.+t*.012));
 c+=side*band*smoothstep(.36,.85,m)*.2;
 float gl=pow(clamp(wave*.42+.1,0.,1.),2.5)*smoothstep(.25,.7,noise(vec2(uv.x*asp*9.-t*.2,q*2.)));
 c+=w*gl*(c*1.3+side*.03);
 vec2 ga=(uv-glowA.xy)*vec2(asp,1.),gb=(uv-glowB.xy)*vec2(asp,1.);
 float rip=.6+.4*wave;
 c+=w*rip*glowA.z*vec3(.88,.36,.2)*exp(-dot(ga*vec2(5.5,3.2),ga*vec2(5.5,3.2)));
 c+=w*rip*glowB.z*vec3(.3,.9,.7)*exp(-dot(gb*vec2(5.5,3.2),gb*vec2(5.5,3.2)));
 c*=mix(.28,1.,light);
 vec3 bg=vec3(.047,.0588,.0549);
 float k=1.;
 if(fade.x>.5)k*=smoothstep(0.,.2,uv.y);
 if(fade.y>.5)k*=1.-smoothstep(.8,1.,uv.y);
 c=mix(bg,c,k);
 c+=(hash(p+fract(t)*61.)-.5)*.018;
 gl_FragColor=vec4(c,1.);}`;
const UNIFORMS = ['res', 'off', 'size', 'shaft', 'fade', 't', 'light', 'hor', 'mistY', 'glowA', 'glowB'];

/** Width and height of public/brand/hero-water.jpg. */
const RATIO = 714 / 1280;
/** The moment shown when nothing may move. */
const STILL_SECONDS = 4;

function makeGL(canvas, picture) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, 'a');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, picture);
  return { gl, u: Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)])) };
}

function makeScene(el, still, wake) {
  const img = el.querySelector('img');
  const canvas = el.querySelector('canvas');
  const born = performance.now();
  let gl = null;
  let box = null;
  let dead = false;
  const scene = { active: false, draw, stop };

  function resize() {
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (!W || !H) return;
    const w = Math.max(W, H / RATIO);
    const h = w * RATIO;
    const dpr = Math.min(devicePixelRatio || 1, 1.4);
    box = { H, w, h, x: (W - w) / 2, y: (H - h) * 0.65, dpr };
    Object.assign(img.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${w}px`, height: `${h}px` });
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    draw(performance.now());
  }

  function draw(now) {
    if (!gl || !box) return;
    const { gl: g, u } = gl;
    const { H, w, h, x, y, dpr } = box;
    const t = still ? STILL_SECONDS : (now - born) / 1000;
    g.viewport(0, 0, canvas.width, canvas.height);
    g.uniform2f(u.res, canvas.width, canvas.height);
    g.uniform2f(u.off, x * dpr, y * dpr);
    g.uniform2f(u.size, w * dpr, h * dpr);
    g.uniform2f(u.shaft, 0.72, 0.69);
    g.uniform2f(u.fade, y > 1 ? 1 : 0, y + h < H - 1 ? 1 : 0);
    g.uniform1f(u.t, t);
    g.uniform1f(u.light, el.dataset.scene === 'hero' ? ease(0, 1.5, t) : 1);
    g.uniform1f(u.hor, 0.72);
    g.uniform1f(u.mistY, 0.63);
    g.uniform4f(u.glowA, 0.18, 0.88, 0.08, 0);
    g.uniform4f(u.glowB, 0.82, 0.88, 0.08, 0);
    g.drawArrays(g.TRIANGLES, 0, 3);
  }

  function stop() {
    dead = true;
    scene.active = false;
    sizes.disconnect();
    sight.disconnect();
    gl?.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  const sizes = new ResizeObserver(resize);
  sizes.observe(el);
  const sight = new IntersectionObserver((entries) => {
    scene.active = entries.at(-1).isIntersecting;
    if (scene.active) wake();
  }, { rootMargin: '10%' });
  sight.observe(el);
  // If anything fails here, the still picture stays.
  img.decode().then(() => {
    if (dead) return;
    gl = makeGL(canvas, img);
    if (!gl) return;
    resize();
    el.classList.add('is-live');
  }).catch(() => {});
  return scene;
}

/** Runs every [data-scene] inside `root` while it is on screen. `still` draws one picture and no motion. */
export function mountScenes(root, still) {
  let running = false;
  let scenes = [];
  const frame = (now) => {
    const seen = scenes.filter((s) => s.active);
    running = seen.length > 0;
    if (!running) return;
    seen.forEach((s) => s.draw(now));
    requestAnimationFrame(frame);
  };
  const wake = () => {
    if (still || running) return;
    running = true;
    requestAnimationFrame(frame);
  };
  scenes = [...root.querySelectorAll('[data-scene]')].map((el) => makeScene(el, still, wake));
  return () => scenes.forEach((s) => s.stop());
}
