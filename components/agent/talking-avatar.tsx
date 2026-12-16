"use client";

/**
 * Vincenzo himself on the voice screen (in place of the particle ball). His
 * portrait sits in the middle and comes alive with the conversation:
 *
 *   idle      — a slow breathing glow
 *   listening — rings ripple outward, a mic badge shows
 *   thinking  — a ring turns around him
 *   speaking  — his mouth moves and the rings pulse with his voice (`level` 0–1)
 *
 * Everything is driven from one animation frame loop writing styles through
 * refs, so the 60fps work never re-renders React.
 */
import { useEffect, useRef } from "react";
import { Mic } from "lucide-react";
import { cn } from "@/lib/utils";
import { AGENT_AVATAR, AGENT_NAME } from "@/lib/agent/persona";

export type AvatarState = "idle" | "listening" | "thinking" | "speaking";

/** Where his mouth is in the round frame (fractions of the frame; the portrait fills its width, top-aligned). */
const MOUTH = { x: 0.508, y: 0.566, w: 0.075 };

const TINT: Record<AvatarState, string> = {
  idle: "45, 212, 191",
  listening: "248, 113, 113",
  thinking: "129, 140, 248",
  speaking: "45, 212, 191",
};

export function TalkingAvatar({ state, level, onClick }: { state: AvatarState; level: () => number; onClick?: () => void }) {
  const stateRef = useRef(state);
  const faceRef = useRef<HTMLDivElement>(null);
  const mouthRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const ringRefs = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const s = stateRef.current;
      const raw = s === "speaking" ? level() : s === "listening" ? 0.25 + 0.15 * Math.sin(t * 3) : 0;
      smooth += (raw - smooth) * 0.35;
      const tint = TINT[s];

      // mouth: opens with the voice, with a little jitter so it reads as syllables
      if (mouthRef.current) {
        const open = s === "speaking" ? Math.max(0.08, Math.min(1, smooth * (0.75 + 0.35 * Math.abs(Math.sin(t * 17))))) : 0;
        mouthRef.current.style.transform = `translate(-50%, -50%) scaleY(${0.2 + open * 1.1}) scaleX(${0.85 + open * 0.2})`;
        mouthRef.current.style.opacity = open > 0.05 ? String(0.45 + open * 0.35) : "0";
      }

      // face: breathes, nods a little while talking
      if (faceRef.current) {
        const breathe = 1 + 0.012 * Math.sin(t * 1.6);
        const nod = s === "speaking" ? smooth * 2.2 * Math.sin(t * 6) : 0;
        const tilt = s === "thinking" ? 2.5 * Math.sin(t * 1.2) : s === "listening" ? -1.5 : 0;
        faceRef.current.style.transform = `translateY(${nod}px) rotate(${tilt}deg) scale(${breathe + smooth * 0.03})`;
        faceRef.current.style.boxShadow = `0 0 ${30 + smooth * 70}px rgba(${tint}, ${0.35 + smooth * 0.45}), 0 0 0 3px rgba(${tint}, 0.85)`;
      }

      if (glowRef.current) {
        glowRef.current.style.background = `radial-gradient(circle, rgba(${tint}, ${0.22 + smooth * 0.3}) 0%, rgba(${tint}, 0) 65%)`;
        glowRef.current.style.transform = `translate(-50%, -50%) scale(${1 + smooth * 0.25})`;
      }

      // rings: ripple outward while listening / speaking, sit still otherwise
      ringRefs.current.forEach((el, i) => {
        if (!el) return;
        if (s === "listening" || s === "speaking") {
          const p = (t * (s === "speaking" ? 0.55 + smooth * 0.6 : 0.45) + i / 3) % 1;
          el.style.transform = `translate(-50%, -50%) scale(${1 + p * (0.55 + smooth * 0.3)})`;
          el.style.opacity = String((1 - p) * (0.55 + smooth * 0.3));
        } else {
          el.style.transform = `translate(-50%, -50%) scale(${1.04 + i * 0.09})`;
          el.style.opacity = s === "thinking" ? "0.25" : String(0.12 + 0.06 * Math.sin(t * 1.6 + i));
        }
        el.style.borderColor = `rgba(${tint}, 0.9)`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [level]);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={state === "listening" ? "Stop listening" : `Talk to ${AGENT_NAME}`}
      className="absolute inset-0 flex items-center justify-center outline-none"
    >
      <div className="relative h-[min(300px,62vw)] w-[min(300px,62vw)]">
        <div ref={glowRef} className="pointer-events-none absolute left-1/2 top-1/2 h-[190%] w-[190%] rounded-full" />
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            ref={(el) => {
              ringRefs.current[i] = el;
            }}
            className="pointer-events-none absolute left-1/2 top-1/2 h-full w-full rounded-full border-2"
          />
        ))}
        {state === "thinking" ? (
          <div className="pointer-events-none absolute -inset-4 animate-spin rounded-full border-4 border-transparent border-t-indigo-400 border-r-indigo-400/40 [animation-duration:1.4s]" />
        ) : null}
        <div ref={faceRef} className="relative h-full w-full overflow-hidden rounded-full bg-[#0b1d24] will-change-transform">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={AGENT_AVATAR} alt={AGENT_NAME} draggable={false} className="h-full w-full select-none object-cover object-top" />
          <div
            ref={mouthRef}
            aria-hidden
            className="pointer-events-none absolute rounded-[50%] bg-[#5a2626]"
            style={{
              left: `${MOUTH.x * 100}%`,
              top: `${MOUTH.y * 100}%`,
              width: `${MOUTH.w * 100}%`,
              height: "3.2%",
              opacity: 0,
              boxShadow: "inset 0 1px 2px rgba(0,0,0,0.6)",
            }}
          />
        </div>
        {state === "listening" ? (
          <span className={cn("absolute bottom-[6%] right-[6%] flex h-11 w-11 items-center justify-center rounded-full bg-red-500 text-white shadow-lg ring-4 ring-[#081420]")}>
            <Mic className="h-5 w-5" />
          </span>
        ) : null}
      </div>
    </button>
  );
}
