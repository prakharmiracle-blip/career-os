"use client";

import { Check, Lock, Sparkles } from "lucide-react";
import Link from "next/link";

import { ScoreRing } from "@/components/mentorship/flow";
import { Button, buttonVariants } from "@/components/ui/button";
import { useM, useMatches, type MentorCard, type Move } from "@/lib/mentorship";
import { cn } from "@/lib/utils";

export function DiagnosticView({ move, onEdit }: { move: Move; onEdit: () => void }) {
  const d = move.diagnostic!;
  const pick = useM<{ index: number }>("POST", `/api/mentorship/moves/${move.id}/path`);
  const editable = move.status === "diagnosed";
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start gap-5">
        <ScoreRing score={d.readiness_score} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-ink">Your AI diagnostic</h2>
          <p className="mt-1 max-w-[70ch] text-[15px] leading-relaxed text-ink">{d.summary}</p>
          <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> AI-written from your answers{move.diagnosed_at && ` on ${new Date(move.diagnosed_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`}. {d.confidence_note}
          </p>
        </div>
        {editable && (
          <div className="text-right text-xs text-ink-muted">
            <Button variant="outline" size="sm" onClick={onEdit}>
              Edit my answers
            </Button>
            {move.next_free_diagnostic && <p className="mt-1">Next free re-run: {new Date(move.next_free_diagnostic).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>}
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold text-ink">Strengths</h3>
          <ul className="mt-2 space-y-2">
            {d.strengths.map((s) => (
              <li key={s.title} className="rounded-lg bg-emerald-50 px-3 py-2 text-sm">
                <span className="font-medium text-ink">{s.title}</span>
                <span className="block text-ink-soft">{s.evidence}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink">Gaps to close</h3>
          <ul className="mt-2 space-y-2">
            {d.gaps.map((g) => (
              <li key={g.title} className="rounded-lg bg-status-amber/60 px-3 py-2 text-sm">
                <span className="font-medium text-ink">{g.title}</span>
                <span className="block text-ink-soft">{g.why}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <h3 className="mt-6 text-sm font-semibold text-ink">Your 3 paths {editable && <span className="font-normal text-ink-muted">· pick the one you want to pursue</span>}</h3>
      <div className="mt-2 grid gap-3 lg:grid-cols-3">
        {d.paths.map((p, i) => {
          const chosen = move.chosen_path === i;
          return (
            <div key={p.title} className={cn("flex flex-col rounded-xl border p-4", chosen ? "border-violet bg-violet-soft/50" : "border-line")}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-ink">{p.title}</p>
                <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-violet-ink ring-1 ring-violet/20">{p.fit}% fit</span>
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                Ready in about {p.months_to_ready} month{p.months_to_ready === 1 ? "" : "s"}
              </p>
              <p className="mt-2 text-sm text-ink-soft">
                <span className="font-medium text-ink">Risk: </span>
                {p.risk}
              </p>
              <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-ink-soft">
                {p.first_actions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ol>
              <div className="mt-auto pt-3">
                {chosen ? (
                  <p className="flex items-center gap-1 text-sm font-semibold text-violet-ink">
                    <Check className="h-4 w-4" /> Your chosen path
                  </p>
                ) : (
                  editable && (
                    <Button size="sm" variant="outline" loading={pick.isPending && pick.variables?.index === i} onClick={() => pick.mutate({ index: i })}>
                      Choose this path
                    </Button>
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function MentorTile({ m, reasons, score, action }: { m: MentorCard; reasons: string[]; score?: number; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col rounded-xl border border-line p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-gradient text-sm font-bold text-white">
          {m.name.split(" ").map((x) => x[0]).slice(0, 2).join("")}
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-ink">{m.name}</p>
          <p className="truncate text-xs text-ink-soft">
            {m.current_role} · {m.years_exp} yrs
          </p>
        </div>
        {score ? <span className="ml-auto shrink-0 rounded-full bg-violet-soft px-2 py-0.5 text-xs font-semibold text-violet-ink">{score}% match</span> : null}
      </div>
      <p className="mt-3 text-sm text-ink">{m.headline}</p>
      <ul className="mt-2 space-y-1 text-sm text-ink-soft">
        {reasons.map((r) => (
          <li key={r} className="flex gap-1.5">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />
            {r}
          </li>
        ))}
      </ul>
      {m.next_slots?.[0] && (
        <p className="mt-2 text-xs text-ink-muted">
          Next free: {new Date(m.next_slots[0].starts_at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
        </p>
      )}
      {action && <div className="mt-auto pt-3">{action}</div>}
    </div>
  );
}

export function MatchSection({ move }: { move: Move }) {
  const matches = useMatches(move.id, !!move.diagnostic);
  const choose = useM<{ mentor_id: number }>("POST", `/api/mentorship/moves/${move.id}/mentor`);
  const refresh = useM("POST", `/api/mentorship/moves/${move.id}/matches/refresh`);
  if (matches.isLoading) return <div className="card h-56 animate-pulse" />;
  const r = matches.data;
  if (!r) return null;
  const empty = r.matches.length === 0;

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-ink">Your 3 best-matched mentors</h2>
        {!r.locked && !empty && (
          <Button variant="ghost" size="sm" loading={refresh.isPending} onClick={() => refresh.mutate(undefined)}>
            Refresh matches
          </Button>
        )}
      </div>
      {move.chosen_path === null && <p className="mt-1 text-sm text-ink-soft">Tip: choose a path above and your matches will be tuned to it.</p>}

      {empty ? (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-5 text-center text-sm text-ink-soft">
          We&apos;re still onboarding mentors for this kind of move. Our team will match you by hand, usually within 2 working days.
        </p>
      ) : r.locked ? (
        <div className="relative mt-4">
          <div className="grid gap-3 md:grid-cols-3" aria-hidden>
            {r.matches.map((m) => (
              <div key={m.rank} className="rounded-xl border border-line p-4">
                <div className="flex items-center gap-3">
                  <span className="h-11 w-11 rounded-full bg-violet-soft blur-[2px]" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3 w-2/3 rounded bg-canvas blur-[2px]" />
                    <div className="h-2.5 w-1/2 rounded bg-canvas blur-[2px]" />
                  </div>
                  <span className="rounded-full bg-violet-soft px-2 py-0.5 text-xs font-semibold text-violet-ink">{m.score}%</span>
                </div>
                <p className="mt-3 text-sm text-ink">{m.teaser}</p>
                <p className="text-xs text-ink-muted">{m.years_exp} years of experience</p>
                {m.reasons[0] && <p className="mt-2 text-sm text-ink-soft blur-[3px]">{m.reasons[0]}</p>}
              </div>
            ))}
          </div>
          <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-white/70 p-4 text-center backdrop-blur-[1px]">
            <Lock className="h-6 w-6 text-violet-ink" aria-hidden />
            <p className="mt-2 font-semibold text-ink">We found {r.matches.length} mentors who fit your move</p>
            <p className="text-sm text-ink-soft">Unlock a plan to see who they are and book a 1:1 session.</p>
            <Link href={`/mentoring/unlock?move=${move.id}`} className={cn(buttonVariants(), "mt-3")}>
              Unlock your mentor match
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {r.matches.map((x) => (
            <MentorTile
              key={x.mentor.id}
              m={x.mentor}
              reasons={x.reasons}
              score={x.score}
              action={
                <Button className="w-full" loading={choose.isPending && choose.variables?.mentor_id === x.mentor.id} onClick={() => choose.mutate({ mentor_id: x.mentor.id })}>
                  Choose {x.mentor.name.split(" ")[0]}
                </Button>
              }
            />
          ))}
        </div>
      )}
      {choose.isError && (
        <p className="mt-3 text-sm text-status-redInk" role="alert">
          {choose.error.message}
        </p>
      )}
    </section>
  );
}

export { MentorTile };
