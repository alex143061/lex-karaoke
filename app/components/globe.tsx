'use client';

import QRCode from 'qrcode';
import { useEffect, useRef } from 'react';
import { landDots } from '../../lib/land-dots';

/**
 * A globe made of points of light, drawn on a 2D canvas.
 * With `story`, the canvas fills the window and follows the page: it sits wherever the
 * `[data-globe]` slots are, and the same points regroup as you scroll:
 * globe → QR code → song lineup → microphone → globe.
 */

const COUNT = landDots.length / 2;
const COLORS = ['#ffc233', '#ff7a45', '#ff5c86', '#ffeede'];
const [AMBER, FLAME, ROSE, CREAM] = [0, 1, 2, 3];
const RAD = Math.PI / 180;

type Shape = { xyz: Float32Array; color: Uint8Array; flat: boolean };
type Dot = [x: number, y: number, z: number, color: number];

const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
const ease = (v: number) => v * v * (3 - 2 * v);
const onSphere = (lat: number, lon: number): [number, number, number] => [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];

/** Every shape uses exactly COUNT dots, sorted top to bottom, so points travel short distances. */
function toShape(dots: Dot[], flat: boolean): Shape {
  dots.sort((a, b) => b[1] - a[1]);
  const xyz = new Float32Array(COUNT * 3);
  const color = new Uint8Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const [x, y, z, c] = dots[Math.floor((i * dots.length) / COUNT)];
    xyz.set([x, y, z], i * 3);
    color[i] = c;
  }
  return { xyz, color, flat };
}

function globeShape() {
  return toShape(Array.from({ length: COUNT }, (_, i): Dot => {
    const lat = landDots[i * 2] / 10;
    return [...onSphere(lat, landDots[i * 2 + 1] / 10), lat > 38 ? AMBER : lat > 4 ? FLAME : ROSE];
  }), false);
}

function qrShape() {
  const { size, data } = QRCode.create('lex-karaoke', { errorCorrectionLevel: 'L' }).modules;
  const cell = 1.5 / size;
  const dots: Dot[] = [];
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    if (!data[row * size + col]) continue;
    const finder = (row < 7 && col < 7) || (row < 7 && col >= size - 7) || (row >= size - 7 && col < 7);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) dots.push([(col + (b + 0.5) / 3) * cell - 0.75, 0.75 - (row + (a + 0.5) / 3) * cell, 0, finder ? AMBER : CREAM]);
  }
  return toShape(dots, true);
}

function lineupShape() {
  const dots: Dot[] = [];
  const step = 0.033;
  const fill = (x0: number, x1: number, y0: number, y1: number, color: number) => {
    for (let y = y0; y > y1; y -= step) for (let x = x0; x < x1; x += step) dots.push([x, y, 0, color]);
  };
  [0.95, 0.7, 0.85, 0.6, 0.78].forEach((length, row) => {
    const top = 0.84 - row * 0.36;
    const yours = row === 1;
    fill(-0.9, -0.5, top, top - 0.24, yours ? ROSE : FLAME); // thumbnail
    fill(-0.38, -0.38 + 1.28 * length, top - 0.02, top - 0.1, yours ? ROSE : CREAM); // title
    fill(-0.38, -0.38 + 0.6 * length, top - 0.17, top - 0.22, yours ? ROSE : AMBER); // singer
  });
  return toShape(dots, true);
}

function micShape() {
  const dots: Dot[] = [];
  const tilt = -28 * RAD;
  const push = (x: number, y: number, z: number, color: number) => dots.push([x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt), z, color]);
  const ring = (y: number, radius: number, count: number, color: number, turn = 0) => {
    for (let i = 0; i < count; i++) { const a = ((i + turn) / count) * Math.PI * 2; push(Math.cos(a) * radius, y, Math.sin(a) * radius, color); }
  };
  // Grille, collar, tapered handle.
  for (let k = 1; k < 24; k++) { const a = (k / 25) * Math.PI; ring(0.56 + 0.42 * Math.cos(a), 0.42 * Math.sin(a), Math.round(66 * Math.sin(a)) + 3, k < 9 ? AMBER : k < 17 ? FLAME : ROSE, (k % 2) / 2); }
  for (let k = 0; k < 3; k++) ring(0.17 - k * 0.032, 0.31, 64, AMBER);
  for (let k = 0; k < 30; k++) ring(0.05 - k * 0.037, 0.25 - k * 0.0034, 32, CREAM, (k % 2) / 2);
  return toShape(dots, false);
}

const cities: [number, number][] = [[14.6, 121], [35.7, 139.7], [51.5, -0.1], [40.7, -74], [-23.5, -46.6], [-33.9, 151.2], [6.5, 3.4], [19.4, -99.1], [28.6, 77.2], [59.3, 18], [34, -118.2], [-26.2, 28]];
const routes = [[0, 1], [1, 10], [2, 3], [3, 4], [5, 0], [6, 2], [7, 3], [8, 0], [9, 8], [11, 8], [4, 6], [10, 7]].map(([a, b]) => {
  const from = onSphere(...cities[a]);
  const to = onSphere(...cities[b]);
  const angle = Math.acos(clamp(from[0] * to[0] + from[1] * to[1] + from[2] * to[2], -1, 1));
  return Array.from({ length: 33 }, (_, i) => {
    const t = i / 32;
    const p = Math.sin((1 - t) * angle) / Math.sin(angle);
    const q = Math.sin(t * angle) / Math.sin(angle);
    const lift = 1 + 0.22 * angle * Math.sin(t * Math.PI);
    return [0, 1, 2].map((n) => (from[n] * p + to[n] * q) * lift);
  });
});

export default function Globe({ story = false }: { story?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shapes = story ? [globeShape(), qrShape(), lineupShape(), micShape(), globeShape()] : [globeShape()];
    const slot = (name: string) => document.querySelector<HTMLElement>(`[data-globe="${name}"]`);
    const slots = { hero: slot('hero'), song: slot('song'), encore: slot('encore') };
    const song = slots.song?.closest('section');

    // One soft round sprite per colour is much cheaper than drawing thousands of arcs.
    const sprites = COLORS.map((color) => {
      const dot = document.createElement('canvas');
      dot.width = dot.height = 24;
      const c = dot.getContext('2d')!;
      c.fillStyle = color; c.beginPath(); c.arc(12, 12, 11, 0, 7); c.fill();
      return dot;
    });
    const seeds = Float32Array.from({ length: COUNT }, (_, i) => Math.abs(Math.sin(i * 91.7) * 43758.5) % 1);

    let width = 0, height = 0, dpr = 1, frame = 0;
    let stage = -1, spin = 0, last = 0;
    const started = performance.now();
    const pointer = { x: -9999, y: -9999, tiltX: 0, tiltY: 0 };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth; height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      if (still) request();
    };

    /** Where the globe sits, and which shape it should be (0 to 4, fractions are mid-change). */
    const place = () => {
      const box = (el: HTMLElement | null) => {
        const r = el!.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: Math.min(r.width, r.height) / 2 };
      };
      if (!story || !song || !slots.hero || !slots.encore) return { x: width / 2, y: height / 2, r: Math.min(width, height) * 0.375, target: 0 };
      const s = song.getBoundingClientRect();
      if (s.bottom < 0) return { ...box(slots.encore), target: 4 };
      const range = s.height - height;
      const p = range > height * 0.5 ? clamp(-s.top / range) : clamp((height - s.top) / (height + s.height)); // unpinned fallback
      const arrive = ease(clamp(1 - s.top / height));
      const a = box(slots.hero), b = box(slots.song);
      return {
        x: a.x + (b.x - a.x) * arrive, y: a.y + (b.y - a.y) * arrive, r: a.r + (b.r - a.r) * arrive,
        target: clamp((arrive - 0.35) / 0.65) + ease(clamp((p - 0.27) / 0.12)) + ease(clamp((p - 0.6) / 0.12)),
      };
    };

    const draw = (now: number) => {
      frame = 0;
      if (!still) request();
      const dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      const { x: cx, y: cy, r, target } = place();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (cy + r * 1.4 < 0 || cy - r * 1.4 > height) { stage = target; return; } // off screen

      // Follow the scroll with a little inertia; jumps between sections are not animated.
      stage = still || stage < 0 || Math.abs(target - stage) > 1.5 ? (still ? Math.round(target) : target) : stage + (target - stage) * (1 - Math.exp(-dt * 7));
      if (!still) spin += dt * 0.14;
      const from = Math.min(Math.floor(stage), shapes.length - 1);
      const to = Math.min(from + 1, shapes.length - 1);
      const mix = stage - from;
      const A = shapes[from], B = shapes[to];
      const intro = still ? 1 : clamp((now - started) / 1900);

      pointer.tiltX += ((pointer.x > -999 ? (pointer.x / width - 0.5) * 0.5 : 0) - pointer.tiltX) * 0.06;
      pointer.tiltY += ((pointer.y > -999 ? (pointer.y / height - 0.5) * 0.35 : 0) - pointer.tiltY) * 0.06;
      const turn = -2.1 + spin + window.scrollY * 0.0011 + pointer.tiltX; // opens on Asia and the Pacific
      const angles = (shape: Shape) => {
        const yaw = shape.flat ? -0.3 + Math.sin(spin * 5) * 0.12 + pointer.tiltX : turn;
        const pitch = shape.flat ? 0.08 + pointer.tiltY : 0.3 + pointer.tiltY;
        return [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
      };
      const rotate = (a: number[], x: number, y: number, z: number, out: number[]) => {
        const rx = x * a[0] + z * a[1];
        const rz = z * a[0] - x * a[1];
        out[0] = rx; out[1] = y * a[2] - rz * a[3]; out[2] = y * a[3] + rz * a[2];
      };
      const angleA = angles(A), angleB = angles(B);
      const isGlobe = (n: number) => n === 0 || n === 4;
      const globeness = ((isGlobe(from) ? 1 - mix : 0) + (isGlobe(to) ? mix : 0)) * intro;

      // The planet itself: a dark body with a warm, lit edge.
      if (globeness > 0.02) {
        ctx.globalAlpha = clamp(globeness * globeness);
        const halo = ctx.createRadialGradient(cx, cy, r * 0.94, cx, cy, r * 1.32);
        halo.addColorStop(0, 'rgba(255,110,60,.34)'); halo.addColorStop(0.3, 'rgba(255,80,70,.12)'); halo.addColorStop(1, 'rgba(255,80,70,0)');
        ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(cx, cy, r * 1.32, 0, 7); ctx.fill();
        const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.45, r * 0.1, cx, cy, r * 1.02);
        body.addColorStop(0, '#4a1822'); body.addColorStop(0.6, '#230b12'); body.addColorStop(0.94, '#2f0e14'); body.addColorStop(1, '#a83a26');
        ctx.fillStyle = body; ctx.beginPath(); ctx.arc(cx, cy, r * 1.02, 0, 7); ctx.fill();
      }

      const a = [0, 0, 0], b = [0, 0, 0];
      const size = clamp(r * 0.0135, 1.7, 5.4);
      for (let i = 0; i < COUNT; i++) {
        const n = i * 3, seed = seeds[i];
        rotate(angleA, A.xyz[n], A.xyz[n + 1], A.xyz[n + 2], a);
        let m = 0;
        if (mix > 0) {
          m = ease(clamp(mix * 1.5 - seed * 0.5)); // each point leaves at its own moment
          rotate(angleB, B.xyz[n], B.xyz[n + 1], B.xyz[n + 2], b);
          const burst = 1 + Math.sin(m * Math.PI) * (0.2 + seed * 0.55);
          for (let k = 0; k < 3; k++) a[k] = (a[k] + (b[k] - a[k]) * m) * burst;
        }
        if (intro < 1) { const e = 1 - (1 - clamp(intro * 1.4 - seed * 0.4)) ** 4; const far = 1 + (1 - e) * (1.2 + seed * 2.4); a[0] *= far; a[1] *= far; a[2] *= far; }
        const depth = 1 / (1 - a[2] * 0.16);
        let px = cx + a[0] * r * depth, py = cy - a[1] * r * depth;
        const dx = px - pointer.x, dy = py - pointer.y, near = dx * dx + dy * dy;
        if (near < 8100 && near > 0) { const d = Math.sqrt(near), shove = (1 - d / 90) ** 2 * 26; px += (dx / d) * shove; py += (dy / d) * shove; }
        const shade = a[2] < 0 ? 0.13 : 0.45 + 0.55 * clamp(a[2] * 1.6);
        const flat = (A.flat ? 1 - m : 0) + (B.flat ? m : 0);
        ctx.globalAlpha = (shade + (1 - shade) * flat) * Math.min(1, intro * 2.5);
        const s = size * depth;
        ctx.drawImage(sprites[m > 0.5 ? B.color[i] : A.color[i]], px - s / 2, py - s / 2, s, s);
      }

      // Songs travelling between cities.
      if (globeness > 0.6) {
        const angle = isGlobe(from) ? angleA : angleB;
        const strength = (globeness - 0.6) / 0.4;
        ctx.lineCap = 'round';
        routes.forEach((route, index) => {
          const head = still ? 1 : (spin * 1.7 + index * 0.37) % 1.7;
          for (let k = 1; k < route.length; k++) {
            const t = k / (route.length - 1);
            const age = head - t;
            if (age < 0 || age > 0.6) continue;
            rotate(angle, route[k - 1][0], route[k - 1][1], route[k - 1][2], a);
            rotate(angle, route[k][0], route[k][1], route[k][2], b);
            if (b[2] < 0 && b[0] * b[0] + b[1] * b[1] < 1) continue; // behind the planet
            const da = 1 / (1 - a[2] * 0.16), db = 1 / (1 - b[2] * 0.16);
            ctx.globalAlpha = strength * (1 - age / 0.6);
            ctx.strokeStyle = COLORS[index % 2 ? CREAM : AMBER];
            ctx.lineWidth = clamp(r * 0.007, 1.2, 3);
            ctx.beginPath(); ctx.moveTo(cx + a[0] * r * da, cy - a[1] * r * da); ctx.lineTo(cx + b[0] * r * db, cy - b[1] * r * db); ctx.stroke();
          }
        });
      }
      ctx.globalAlpha = 1;
    };
    function request() { if (!frame) frame = requestAnimationFrame(draw); }

    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || still) return;
      const box = canvas.getBoundingClientRect();
      pointer.x = event.clientX - box.left; pointer.y = event.clientY - box.top;
    };
    const leave = () => { pointer.x = pointer.y = -9999; };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    window.addEventListener('pointermove', move);
    document.documentElement.addEventListener('pointerleave', leave);
    if (still) window.addEventListener('scroll', request, { passive: true });
    request();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('scroll', request);
    };
  }, [story]);

  return <canvas ref={ref} className={story ? 'globe-canvas is-story' : 'globe-canvas'} aria-hidden="true" />;
}
