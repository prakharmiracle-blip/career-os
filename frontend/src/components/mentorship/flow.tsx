import { Check, Lock } from "lucide-react";

import type { MoveStatus } from "@/lib/mentorship";
import { cn } from "@/lib/utils";

export const STEPS = [
  { key: "signup", title: "Sign up", sub: "CareerOS account", paid: false },
  { key: "intake", title: "Intake", sub: "15 min questions", paid: false },
  { key: "diagnostic", title: "AI diagnostic", sub: "score + 3 paths", paid: false },
  { key: "unlock", title: "Unlock", sub: "pick a plan", paid: false },
  { key: "match", title: "Mentor match", sub: "3 best mentors", paid: true },
  { key: "session", title: "Live session", sub: "1:1 video call", paid: true },
  { key: "plan", title: "90-day plan", sub: "mentor approves", paid: true },
  { key: "followup", title: "Follow-up", sub: "nudges + proof", paid: true },
] as const;

/** Index of the step the user is on now, from the move's status and what's happened so far. */
export function currentStep(status: MoveStatus | null, opts: { unlocked: boolean; hasCompletedSession?: boolean; planApproved?: boolean }) {
  if (!status || status === "completed" || status === "abandoned") return 1;
  if (status === "draft") return 1;
  if (status === "diagnosed") return opts.unlocked ? 4 : 3;
  if (status === "matched") return opts.hasCompletedSession ? 6 : 5;
  return opts.planApproved ? 7 : 6;
}

export function FlowSteps({ current, unlocked, compact = false }: { current: number; unlocked: boolean; compact?: boolean }) {
  return (
    <ol className={cn("grid gap-2", compact ? "grid-cols-4 sm:grid-cols-8" : "grid-cols-2 sm:grid-cols-4")} aria-label="Mentorship steps">
      {STEPS.map((s, i) => {
        const done = i < current;
        const now = i === current;
        const locked = s.paid && !unlocked;
        return (
          <li
            key={s.key}
            aria-current={now ? "step" : undefined}
            className={cn(
              "rounded-xl border",
              compact ? "px-2 py-2" : "px-3 py-2.5",
              s.paid ? "border-violet/25 bg-violet-soft/50" : "border-emerald-200 bg-emerald-50",
              now && "ring-2 ring-violet ring-offset-2",
              !done && !now && "opacity-75",
            )}
          >
            <p className={cn("flex items-center gap-1.5 font-semibold text-ink", compact ? "text-xs leading-tight" : "text-sm")}>
              {done ? <Check className="h-3.5 w-3.5 text-emerald-600" aria-label="Done" /> : locked ? <Lock className="h-3.5 w-3.5 text-violet-ink" aria-label="Paid" /> : null}
              <span>{s.title}</span>
            </p>
            {!compact && <p className="text-xs text-ink-soft">{s.sub}</p>}
          </li>
        );
      })}
    </ol>
  );
}

export function ScoreRing({ score, label = "Readiness" }: { score: number; label?: string }) {
  const c = 2 * Math.PI * 34;
  const color = score >= 70 ? "#16a34a" : score >= 45 ? "#d97706" : "#dc2626";
  return (
    <div className="relative h-24 w-24 shrink-0">
      <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90" role="img" aria-label={`${label} score ${score} out of 100`}>
        <circle cx="40" cy="40" r="34" fill="none" stroke="#E7E9F5" strokeWidth="8" />
        <circle cx="40" cy="40" r="34" fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-bold text-ink">{score}</span>
        <span className="text-[10px] uppercase tracking-wide text-ink-muted">{label}</span>
      </div>
    </div>
  );
}
