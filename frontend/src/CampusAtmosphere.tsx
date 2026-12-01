import { useEffect, useRef, type CSSProperties } from "react";
import "./campus-atmosphere.css";

const FORMULA_TOKENS = [
  { text: "a² + b² = c²",        size: 22, x: 6,  y: 14, color: "var(--brand)",      drift: 26, delay: 0   },
  { text: "e^(iπ) + 1 = 0",      size: 28, x: 78, y: 24, color: "var(--brand-bright)", drift: 32, delay: 4   },
  { text: "∫ f(x) dx",           size: 32, x: 14, y: 62, color: "var(--brand)",      drift: 28, delay: 8   },
  { text: "Σᵢ₌₁ⁿ xᵢ",            size: 26, x: 60, y: 78, color: "var(--brand-bright)", drift: 30, delay: 2   },
  { text: "sin²θ + cos²θ = 1",   size: 18, x: 30, y: 38, color: "var(--ink-3)",      drift: 24, delay: 6   },
  { text: "f(x) = ax + b",       size: 22, x: 86, y: 60, color: "var(--brand)",      drift: 34, delay: 12  },
  { text: "∇ · E = ρ/ε₀",        size: 24, x: 22, y: 84, color: "var(--brand-bright)", drift: 28, delay: 10  },
  { text: "lim n→∞",             size: 20, x: 50, y: 12, color: "var(--ink-3)",      drift: 22, delay: 14  },
  { text: "π ≈ 3.14159",          size: 18, x: 70, y: 46, color: "var(--brand)",      drift: 26, delay: 16  },
  { text: "dy/dx",               size: 26, x: 38, y: 70, color: "var(--brand-bright)", drift: 30, delay: 18  },
  { text: "E = mc²",              size: 24, x: 4,  y: 50, color: "var(--brand)",      drift: 28, delay: 1   },
  { text: "∞",                   size: 64, x: 92, y: 8,  color: "var(--brand-soft-2)", drift: 40, delay: 5   },
  { text: "∀ x ∈ ℝ",              size: 20, x: 6,  y: 86, color: "var(--ink-3)",      drift: 24, delay: 7   },
  { text: "P(A|B) = P(B|A)P(A) / P(B)", size: 14, x: 44, y: 90, color: "var(--ink-3)", drift: 20, delay: 9 },
  { text: "Δx → 0",              size: 22, x: 84, y: 86, color: "var(--brand)",      drift: 26, delay: 11  },
];

const GEOMETRY_TOKENS = [
  { shape: "hex",      x: 12, y: 18, size: 60, rotate: -6,  drift: 36, delay: 0 },
  { shape: "circle",   x: 88, y: 28, size: 48, rotate: 0,   drift: 32, delay: 6 },
  { shape: "pentagon", x: 8,  y: 78, size: 52, rotate: 0,   drift: 40, delay: 12 },
  { shape: "diamond",  x: 90, y: 80, size: 40, rotate: 28,  drift: 30, delay: 4 },
];

const PARTICLE_FIELD = [
  { x:  4,  y:  8,  r: 1.6, kind: "bright" },
  { x:  9,  y: 32,  r: 1.2, kind: "dim" },
  { x: 14,  y: 70,  r: 1.8, kind: "bright" },
  { x: 22,  y: 18,  r: 1.0, kind: "dim" },
  { x: 28,  y: 88,  r: 1.6, kind: "bright" },
  { x: 33,  y: 44,  r: 1.4, kind: "dim" },
  { x: 40,  y: 12,  r: 1.8, kind: "bright" },
  { x: 46,  y: 76,  r: 1.2, kind: "dim" },
  { x: 52,  y: 28,  r: 1.6, kind: "bright" },
  { x: 58,  y: 60,  r: 1.0, kind: "dim" },
  { x: 63,  y:  6,  r: 1.6, kind: "bright" },
  { x: 68,  y: 92,  r: 1.4, kind: "dim" },
  { x: 74,  y: 38,  r: 1.8, kind: "bright" },
  { x: 81,  y: 14,  r: 1.2, kind: "dim" },
  { x: 86,  y: 64,  r: 1.6, kind: "bright" },
  { x: 92,  y: 30,  r: 1.4, kind: "dim" },
  { x: 96,  y: 82,  r: 1.6, kind: "bright" },
  { x: 18,  y: 54,  r: 1.0, kind: "dim" },
  { x: 50,  y: 48,  r: 1.4, kind: "dim" },
  { x: 78,  y: 50,  r: 1.2, kind: "dim" },
];

type ShapeKind = "triangle" | "hex" | "circle" | "square" | "diamond" | "pentagon";

function shapePath(shape: ShapeKind, size: number): string {
  const r = size / 2;
  const cx = 0, cy = 0;
  switch (shape) {
    case "triangle":
      return `M 0 ${-r} L ${r * 0.866} ${r * 0.5} L ${-r * 0.866} ${r * 0.5} Z`;
    case "hex":
      return [0, 60, 120, 180, 240, 300]
        .map((deg) => {
          const rad = (deg * Math.PI) / 180;
          return `${cx + r * Math.cos(rad)} ${cy + r * Math.sin(rad)}`;
        })
        .map((p, i) => (i === 0 ? `M ${p}` : `L ${p}`))
        .join(" ") + " Z";
    case "circle":
      return `M ${r} 0 A ${r} ${r} 0 1 1 ${-r} 0 A ${r} ${r} 0 1 1 ${r} 0 Z`;
    case "square":
      return `M ${-r} ${-r} L ${r} ${-r} L ${r} ${r} L ${-r} ${r} Z`;
    case "diamond":
      return `M 0 ${-r} L ${r} 0 L 0 ${r} L ${-r} 0 Z`;
    case "pentagon":
      return [0, 72, 144, 216, 288]
        .map((deg) => {
          const rad = ((deg - 90) * Math.PI) / 180;
          return `${cx + r * Math.cos(rad)} ${cy + r * Math.sin(rad)}`;
        })
        .map((p, i) => (i === 0 ? `M ${p}` : `L ${p}`))
        .join(" ") + " Z";
  }
}

export function CampusAtmosphere() {
  const progress = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const paint = () => {
      frame = 0;
      const height = document.documentElement.scrollHeight - window.innerHeight;
      if (progress.current) progress.current.style.transform = `scaleX(${height > 0 ? Math.min(1, window.scrollY / height) : 0})`;
    };
    const update = () => { if (!frame) frame = requestAnimationFrame(paint); };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);
  return <>
    <div className="bg-canvas" aria-hidden="true">
      <div className="bg-band b1" /><div className="bg-band b2" /><div className="bg-band b3" />
      <div className="bg-ring r1" /><div className="bg-ring r2" /><div className="bg-ring r3" />
      <div className="bg-grid" />
      <div className="bg-formulas">
        {FORMULA_TOKENS.map(f => <span key={f.text} className="bg-formula" style={{
          left: `${f.x}%`, top: `${f.y}%`, fontSize: f.size, color: f.color,
          "--drift": `${f.drift}s`, "--drift-delay": `-${f.delay}s`,
        } as CSSProperties}>{f.text}</span>)}
      </div>
      <svg className="bg-geometry" viewBox="0 0 100 100" preserveAspectRatio="none">
        {GEOMETRY_TOKENS.map(g => <g key={g.shape} className="bg-shape" style={{
          "--drift": `${g.drift}s`, "--drift-delay": `-${g.delay}s`,
        } as CSSProperties}>
          <g transform={`translate(${g.x} ${g.y}) rotate(${g.rotate})`}>
            <g className="bg-shape-rotor"><path d={shapePath(g.shape as ShapeKind, g.size)} fill="none" stroke="var(--brand)" strokeWidth=".2" strokeOpacity=".5" /></g>
          </g>
        </g>)}
      </svg>
      <svg className="bg-particle-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        {PARTICLE_FIELD.map((p, i) => <circle key={i} className={`bg-particle ${p.kind}`}
          cx={p.x} cy={p.y} r={p.r / 6} style={{ animationDelay: `${(i % 6) * .7}s` }} />)}
      </svg>
    </div>
    <div className="scroll-progress" aria-hidden="true"><span ref={progress} /></div>
  </>;
}
