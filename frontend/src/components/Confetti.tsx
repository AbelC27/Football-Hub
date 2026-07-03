"use client";

import { useEffect, useRef } from "react";

/**
 * Lightweight canvas confetti. A single full-screen canvas is mounted once
 * (in the layout) and listens for the "terraball:celebrate" event. Call the
 * exported `celebrate()` helper from anywhere to fire a burst — e.g. when a
 * goal is scored or a fantasy pick earns points. No dependencies.
 */

const CELEBRATE_EVENT = "terraball:celebrate";

export function celebrate(options?: { particleCount?: number }) {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(CELEBRATE_EVENT, { detail: options }));
}

interface Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    color: string;
    rotation: number;
    vr: number;
    life: number;
}

const COLORS = ["#16a34a", "#2563eb", "#f59e0b", "#ef4444", "#a855f7", "#ffffff"];

export function ConfettiCanvas() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const particlesRef = useRef<Particle[]>([]);
    const rafRef = useRef<number | null>(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const resize = () => {
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
        };
        resize();
        window.addEventListener("resize", resize);

        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        const spawn = (count: number) => {
            const cx = canvas.width / 2;
            for (let i = 0; i < count; i++) {
                const angle = (Math.PI * 2 * i) / count + Math.random();
                const speed = 4 + Math.random() * 7;
                particlesRef.current.push({
                    x: cx + (Math.random() - 0.5) * 200,
                    y: canvas.height * 0.3,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed - 4,
                    size: 5 + Math.random() * 7,
                    color: COLORS[Math.floor(Math.random() * COLORS.length)],
                    rotation: Math.random() * Math.PI,
                    vr: (Math.random() - 0.5) * 0.3,
                    life: 1,
                });
            }
        };

        const tick = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const particles = particlesRef.current;
            for (let i = particles.length - 1; i >= 0; i--) {
                const p = particles[i];
                p.vy += 0.18; // gravity
                p.x += p.vx;
                p.y += p.vy;
                p.rotation += p.vr;
                p.life -= 0.008;
                if (p.life <= 0 || p.y > canvas.height + 30) {
                    particles.splice(i, 1);
                    continue;
                }
                ctx.save();
                ctx.globalAlpha = Math.max(0, p.life);
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rotation);
                ctx.fillStyle = p.color;
                ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
                ctx.restore();
            }
            if (particles.length > 0) {
                rafRef.current = requestAnimationFrame(tick);
            } else {
                rafRef.current = null;
            }
        };

        const onCelebrate = (e: Event) => {
            if (reduceMotion) return;
            const detail = (e as CustomEvent).detail as { particleCount?: number } | undefined;
            spawn(detail?.particleCount ?? 120);
            if (rafRef.current == null) {
                rafRef.current = requestAnimationFrame(tick);
            }
        };

        window.addEventListener(CELEBRATE_EVENT, onCelebrate);
        return () => {
            window.removeEventListener("resize", resize);
            window.removeEventListener(CELEBRATE_EVENT, onCelebrate);
            if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
        };
    }, []);

    return (
        <canvas
            ref={canvasRef}
            aria-hidden
            className="pointer-events-none fixed inset-0 z-[200]"
        />
    );
}
