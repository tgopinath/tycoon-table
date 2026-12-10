import * as THREE from 'three';

/** Purely visual effects: pooled sparks, puffs and ripples. Nothing here touches game state. */

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Soft round glow used by sparks, the table lamp pool and the active-player halo. */
export function glowTexture(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.35)', size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(0.35, mid); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft rounded-rectangle shadow (blurred once on a canvas) to ground the board on the table. */
export function contactShadowTexture(): THREE.CanvasTexture {
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = 'rgba(0,0,0,1)';
  ctx.beginPath(); ctx.roundRect(40, 40, N - 80, N - 80, 22); ctx.fill();
  return new THREE.CanvasTexture(c);
}

/** Darkens the far table so the lamp-lit board reads as the centre of attention. */
export function vignetteTexture(): THREE.CanvasTexture {
  const N = 512, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(N / 2, N / 2, N * 0.14, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, 'rgba(0,0,0,0.12)'); g.addColorStop(0.6, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0.92)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, N, N);
  return new THREE.CanvasTexture(c);
}

const VERT = `
attribute float size; attribute float alpha; attribute vec3 tint;
varying float vA; varying vec3 vC;
uniform float scale;
void main() {
  vA = alpha; vC = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * scale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D map; varying float vA; varying vec3 vC;
void main() {
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(vC * t.rgb, t.a * vA);
  if (gl_FragColor.a < 0.01) discard;
}`;

type P = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; age: number; size: number; grav: number; drag: number; r: number; g: number; b: number; grow: number };

export class Fx {
  readonly enabled = !reduceMotion();
  private max = 220;
  private ps: P[] = [];
  private points: THREE.Points;
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array; private size: Float32Array; private alpha: Float32Array; private tint: Float32Array;
  private rings: { m: THREE.Mesh; t0: number; dur: number; s0: number; s1: number; a: number }[] = [];
  private ringPool: THREE.Mesh[] = [];
  private col = new THREE.Color();
  private last = 0;
  density = 1;

  constructor(private scene: THREE.Scene) {
    const n = this.max;
    this.pos = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n); this.tint = new Float32Array(n * 3);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTexture() }, scale: { value: 400 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  /** Keeps point sprites the same on-screen size across resolutions. */
  setViewport(heightPx: number, fovDeg: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg / 2)));
  }

  private emit(o: Partial<P> & { x: number; y: number; z: number }, color: THREE.ColorRepresentation) {
    if (!this.enabled || this.ps.length >= this.max) return;
    this.col.set(color);
    this.ps.push({ vx: 0, vy: 0, vz: 0, life: 0.6, age: 0, size: 0.1, grav: 0, drag: 0, grow: 0, r: this.col.r, g: this.col.g, b: this.col.b, ...o });
  }

  /** Bright sparks thrown up and out, falling back under gravity. */
  sparks(at: THREE.Vector3, color: THREE.ColorRepresentation, n = 14, power = 1) {
    n = Math.round(n * this.density);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (0.8 + Math.random() * 1.6) * power;
      this.emit({ x: at.x, y: at.y, z: at.z, vx: Math.cos(a) * s, vy: (2 + Math.random() * 2.6) * power, vz: Math.sin(a) * s,
        life: 0.55 + Math.random() * 0.45, size: 0.07 + Math.random() * 0.08, grav: 9, drag: 1.5 }, color);
    }
  }
  /** Soft ring of dust kicked out along the table surface. */
  puff(at: THREE.Vector3, color: THREE.ColorRepresentation = '#f3e6cf', n = 10, radius = 1) {
    n = Math.round(n * this.density);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, s = (0.9 + Math.random() * 0.7) * radius;
      this.emit({ x: at.x + Math.cos(a) * 0.08, y: at.y + 0.04, z: at.z + Math.sin(a) * 0.08, vx: Math.cos(a) * s, vy: 0.25 + Math.random() * 0.3, vz: Math.sin(a) * s,
        life: 0.5 + Math.random() * 0.3, size: 0.14 + Math.random() * 0.1, grow: 0.35, drag: 4 }, color);
    }
  }
  /** Expanding flat ring on the board surface. */
  ripple(at: THREE.Vector3, color: THREE.ColorRepresentation, s0 = 0.3, s1 = 1.3, dur = 650, opacity = 0.85) {
    if (!this.enabled) return;
    const m = this.ringPool.pop() ?? new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.copy(at);
    (m.material as THREE.MeshBasicMaterial).color.set(color);
    m.renderOrder = 4;
    this.scene.add(m);
    this.rings.push({ m, t0: performance.now(), dur, s0, s1, a: opacity });
  }

  update(now: number) {
    const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016);
    this.last = now;
    let w = 0;
    for (let i = 0; i < this.ps.length; i++) {
      const p = this.ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.21) { p.y = 0.21; p.vy *= -0.3; }
      const f = p.age / p.life;
      this.pos[w * 3] = p.x; this.pos[w * 3 + 1] = p.y; this.pos[w * 3 + 2] = p.z;
      this.size[w] = p.size * (1 + p.grow * f * 4);
      this.alpha[w] = (1 - f) * (1 - f) * (f < 0.08 ? f / 0.08 : 1);
      this.tint[w * 3] = p.r; this.tint[w * 3 + 1] = p.g; this.tint[w * 3 + 2] = p.b;
      this.ps[w] = p; w++;
    }
    this.ps.length = w;
    this.geo.setDrawRange(0, w);
    if (w) for (const a of ['position', 'size', 'alpha', 'tint']) (this.geo.getAttribute(a) as THREE.BufferAttribute).needsUpdate = true;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i], t = Math.min(1, (now - r.t0) / r.dur), e = 1 - (1 - t) ** 3;
      const s = r.s0 + (r.s1 - r.s0) * e;
      r.m.scale.set(s, s, s);
      (r.m.material as THREE.MeshBasicMaterial).opacity = r.a * (1 - t);
      if (t >= 1) { this.scene.remove(r.m); this.ringPool.push(r.m); this.rings.splice(i, 1); }
    }
  }
}
