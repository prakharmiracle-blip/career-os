"use client";

import { useState } from "react";

const W = 320;
const H = 150;
const PAD = { l: 22, r: 4, t: 12, b: 24 };

const label = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** New postings per week, single series: one hue, thin rounded bars, hover tooltip, table for screen readers. */
export function HiringChart({ weeks }: { weeks: { week_start: string; postings: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...weeks.map((w) => w.postings));
  const top = Math.max(2, Math.ceil(max / 2) * 2);
  const step = (W - PAD.l - PAD.r) / weeks.length;
  const bw = Math.min(20, step * 0.5);
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / top);
  const ticks = [0, top / 2, top];

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="New job postings per week, last 8 weeks">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#E7E9F5" strokeWidth={1} />
            <text x={PAD.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize="10" fill="#7A7E9C">
              {t}
            </text>
          </g>
        ))}
        {weeks.map((w, i) => {
          const x = PAD.l + step * i + (step - bw) / 2;
          const h = y(0) - y(w.postings);
          const r = Math.min(4, h / 2);
          return (
            <g key={w.week_start} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* hit target wider than the bar */}
              <rect x={PAD.l + step * i} y={PAD.t} width={step} height={H - PAD.t - PAD.b} fill="transparent" />
              {w.postings > 0 && (
                <path
                  d={`M${x},${y(0)} V${y(w.postings) + r} Q${x},${y(w.postings)} ${x + r},${y(w.postings)} H${x + bw - r} Q${x + bw},${y(w.postings)} ${x + bw},${y(w.postings) + r} V${y(0)} Z`}
                  fill={hover === i ? "#5B4BD6" : "#6C5CE7"}
                  opacity={hover === null || hover === i ? 1 : 0.55}
                />
              )}
              {i % 2 === 1 && (
                <text x={PAD.l + step * i + step / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="#7A7E9C">
                  {label(w.week_start)}
                </text>
              )}
            </g>
          );
        })}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} stroke="#C9CCE0" strokeWidth={1} />
      </svg>
      {hover !== null && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 rounded-lg bg-navy-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
          style={{ left: `${((PAD.l + step * hover + step / 2) / W) * 100}%`, top: 0 }}
          role="status"
        >
          Week of {label(weeks[hover]!.week_start)}: <span className="font-semibold">{weeks[hover]!.postings}</span> posting{weeks[hover]!.postings === 1 ? "" : "s"}
        </div>
      )}
      <table className="sr-only">
        <caption>New job postings per week</caption>
        <thead>
          <tr>
            <th>Week starting</th>
            <th>Postings</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.week_start}>
              <td>{label(w.week_start)}</td>
              <td>{w.postings}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
