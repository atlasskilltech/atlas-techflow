"use client";

/**
 * The voice screen's particle sphere. A few thousand points on a sphere,
 * slowly turning; it breathes while listening, swirls while thinking and
 * pulses with Vincenzo's voice while he speaks (`level` 0–1).
 */
import { useEffect, useRef } from "react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

const COUNT = 2200;

export function Orb({ state, level, onClick }: { state: OrbState; level: () => number; onClick?: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    // points on a sphere (Fibonacci), with a little jitter so it looks like dust
    const pts: { x: number; y: number; z: number; s: number }[] = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < COUNT; i++) {
      const y = 1 - (i / (COUNT - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const t = golden * i;
      const j = 1 + (Math.random() - 0.5) * 0.04;
      pts.push({ x: Math.cos(t) * r * j, y: y * j, z: Math.sin(t) * r * j, s: Math.random() });
    }
    let raf = 0;
    let angle = 0;
    let smooth = 0;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const draw = (now: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const st = stateRef.current;
      const target =
        st === "speaking" ? 0.15 + level() * 0.9 : st === "listening" ? 0.12 + Math.sin(now / 260) * 0.08 : st === "thinking" ? 0.08 : 0.03;
      smooth += (target - smooth) * 0.15;
      const speed = st === "thinking" ? 0.012 : st === "speaking" ? 0.006 : 0.0025;
      if (!reduce) angle += speed;
      const R = Math.min(w, h) * 0.36 * (1 + smooth * 0.25);
      const cx = w / 2;
      const cy = h / 2;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const tilt = 0.35;
      const ct = Math.cos(tilt);
      const stl = Math.sin(tilt);
      for (const p of pts) {
        // rotate around Y, then tilt around X
        let x = p.x * ca - p.z * sa;
        let z = p.x * sa + p.z * ca;
        let y = p.y * ct - z * stl;
        z = p.y * stl + z * ct;
        const wobble = 1 + smooth * 0.18 * Math.sin(now / 180 + p.s * 12);
        x *= wobble;
        y *= wobble;
        const depth = (z + 1.6) / 2.6; // 0.23 (back) … 1 (front)
        const px = cx + x * R;
        const py = cy + y * R;
        const edge = Math.sqrt(x * x + y * y); // rim glows brighter
        const a = Math.min(1, 0.15 + depth * 0.55 + Math.max(0, edge - 0.82) * 2.2);
        const size = 0.6 + depth * 1.1 + (p.s > 0.97 ? 0.8 : 0);
        ctx.fillStyle = p.s > 0.9 || edge > 0.93 ? `rgba(230,255,248,${a})` : `rgba(45,212,170,${a * 0.85})`;
        ctx.fillRect(px, py, size, size);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [level]);

  return (
    <canvas
      ref={ref}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      aria-label={onClick ? "Tap to talk" : undefined}
      className="h-full w-full cursor-pointer"
    />
  );
}
