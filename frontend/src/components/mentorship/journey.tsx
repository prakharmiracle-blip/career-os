"use client";

import { CalendarClock, Check, ExternalLink, ShieldCheck, Video } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { isPlan, useM, when, type MilestoneT, type Move, type SessionT } from "@/lib/mentorship";
import { cn } from "@/lib/utils";

const err = (e: Error | null) =>
  e && (
    <p className="mt-2 rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
      {e.message}
    </p>
  );

/* ------------------------------------------------------------------ booking */
export function BookSession({ move, sessionsLeft }: { move: Move; sessionsLeft: number }) {
  const [slot, setSlot] = useState<number | null>(null);
  const [goals, setGoals] = useState("");
  const book = useM<{ slot_id: number; goals: string }>("POST", `/api/mentorship/moves/${move.id}/sessions`);
  const m = move.mentor!;
  if (move.sessions.some((s) => s.status === "booked")) return null;
  if (sessionsLeft < 1)
    return <p className="card p-5 text-sm text-ink-soft">You&apos;ve used all the sessions in your plan. Ask our team if you&apos;d like to add more.</p>;
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
        <CalendarClock className="h-5 w-5 text-violet" aria-hidden /> Book a session with {m.name.split(" ")[0]}
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        {sessionsLeft} session{sessionsLeft === 1 ? "" : "s"} left in your plan. Times are shown in your time zone.
      </p>
      {m.next_slots?.length ? (
        <div className="mt-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Available times">
          {m.next_slots.map((s) => (
            <button
              key={s.id}
              role="radio"
              aria-checked={slot === s.id}
              onClick={() => setSlot(s.id)}
              className={cn("rounded-lg border px-3 py-2 text-sm", slot === s.id ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white text-ink")}
            >
              {when(s.starts_at)}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-4 text-sm text-ink-soft">{m.name.split(" ")[0]} has no open times in the next 3 weeks. We&apos;ve let them know; check back soon.</p>
      )}
      <label htmlFor="goals" className="mt-4 block text-sm font-medium text-ink">
        What do you want to get out of this session?
      </label>
      <textarea id="goals" rows={3} maxLength={1500} value={goals} onChange={(e) => setGoals(e.target.value)} placeholder="Which skills should I learn first? Is my 6-month timeline realistic?" className="input mt-1.5 h-auto py-2.5" />
      <p className="mt-1 text-xs text-ink-muted">Your mentor sees this with your intake and diagnostic before the call.</p>
      {err(book.error)}
      <Button className="mt-4" disabled={!slot} loading={book.isPending} onClick={() => slot && book.mutate({ slot_id: slot, goals })}>
        Book this time
      </Button>
    </section>
  );
}

/* ------------------------------------------------------------------ sessions */
function Review({ s }: { s: SessionT }) {
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const save = useM<{ rating: number; review: string }>("POST", `/api/mentorship/sessions/${s.id}/review`);
  if (s.rating) return <p className="mt-2 text-sm text-ink-soft">You rated this session {s.rating}/5.</p>;
  return (
    <div className="mt-3 rounded-lg bg-canvas p-3">
      <p className="text-sm font-medium text-ink">How useful was this session?</p>
      <div className="mt-1.5 flex gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} aria-pressed={rating === n} onClick={() => setRating(n)} className={cn("h-8 w-8 rounded-lg border text-sm font-semibold", rating === n ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white")}>
            {n}
          </button>
        ))}
      </div>
      <textarea rows={2} aria-label="Review" maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Optional: what helped most?" className="input mt-2 h-auto bg-white py-2 text-sm" />
      <Button size="sm" className="mt-2" disabled={!rating} loading={save.isPending} onClick={() => save.mutate({ rating, review: text })}>
        Send rating
      </Button>
    </div>
  );
}

export function Sessions({ move }: { move: Move }) {
  const cancel = useM<{ id: number }>("POST", (b) => `/api/mentorship/sessions/${b.id}/cancel`);
  const shown = move.sessions.filter((s) => s.status !== "cancelled");
  if (!shown.length) return null;
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-lg font-bold text-ink">Sessions</h2>
      <ul className="mt-3 space-y-3">
        {shown.map((s) => (
          <li key={s.id} className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-ink">
                {when(s.starts_at)} · {s.duration_min} min with {s.mentor_name}
              </p>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", s.status === "booked" ? "bg-status-amber text-status-amberInk" : s.status === "completed" ? "bg-status-green text-status-greenInk" : "bg-canvas text-ink-soft")}>
                {{ booked: "Upcoming", completed: "Done", no_show: "Missed", cancelled: "Cancelled" }[s.status]}
              </span>
            </div>
            {s.status === "booked" && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <a href={s.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-azure px-3 py-2 text-sm font-semibold text-white hover:bg-azure-ink">
                  <Video className="h-4 w-4" /> Join video call
                </a>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={cancel.isPending}
                  onClick={() => {
                    const late = new Date(s.starts_at).getTime() - Date.now() < 24 * 3600 * 1000;
                    if (window.confirm(late ? "It's less than 24 hours away, so this session won't be returned to your plan. Cancel anyway?" : "Cancel this session? It will be returned to your plan.")) cancel.mutate({ id: s.id });
                  }}
                >
                  Cancel
                </Button>
                <p className="w-full text-xs text-ink-muted">The link opens a video room in your browser. Free cancellation up to 24 hours before.</p>
              </div>
            )}
            {s.notes && (
              <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-lg bg-canvas p-3">
                  <p className="font-semibold text-ink">Decisions</p>
                  <p className="mt-1 whitespace-pre-line text-ink-soft">{s.notes.decisions}</p>
                </div>
                <div className="rounded-lg bg-canvas p-3">
                  <p className="font-semibold text-ink">Next steps</p>
                  <p className="mt-1 whitespace-pre-line text-ink-soft">{s.notes.next_steps}</p>
                </div>
              </div>
            )}
            {s.status === "completed" && <Review s={s} />}
          </li>
        ))}
      </ul>
      {err(cancel.error)}
    </section>
  );
}

/* ------------------------------------------------------------------ 90-day plan */
function ProofDialog({ m, open, onOpenChange }: { m: MilestoneT; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [url, setUrl] = useState(m.proof_url);
  const [note, setNote] = useState(m.proof_note);
  const save = useM<{ done: boolean; proof_url: string; proof_note: string }>("PATCH", `/api/mentorship/milestones/${m.id}`);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Done: ${m.title}`} description={`Show your proof: ${m.deliverable || "a link or a short note"}. Your mentor will check it.`} className="max-w-md">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ done: true, proof_url: url.trim(), proof_note: note }, { onSuccess: () => onOpenChange(false) });
          }}
        >
          <div>
            <label htmlFor={`pu-${m.id}`} className="mb-1 block text-xs font-medium text-ink-soft">
              Link (GitHub, Drive, LinkedIn post, certificate…)
            </label>
            <input id={`pu-${m.id}`} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className="input h-10" />
          </div>
          <div>
            <label htmlFor={`pn-${m.id}`} className="mb-1 block text-xs font-medium text-ink-soft">
              Or a short note
            </label>
            <textarea id={`pn-${m.id}`} rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="input h-auto py-2 text-sm" />
          </div>
          {err(save.error)}
          <Button type="submit" className="w-full" loading={save.isPending} disabled={!url.trim() && !note.trim()}>
            Mark as done
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MilestoneRow({ m }: { m: MilestoneT }) {
  const [open, setOpen] = useState(false);
  const undo = useM<{ done: boolean; proof_url: string; proof_note: string }>("PATCH", `/api/mentorship/milestones/${m.id}`);
  const late = !m.done && m.due_date && new Date(m.due_date) < new Date(new Date().toDateString());
  return (
    <li className={cn("rounded-lg border p-3", m.done ? "border-emerald-200 bg-emerald-50/60" : late ? "border-red-200" : "border-line bg-white")}>
      <p className={cn("text-sm font-medium text-ink", m.done && "line-through decoration-emerald-600/50")}>{m.title}</p>
      {m.deliverable && <p className="text-xs text-ink-soft">Proof: {m.deliverable}</p>}
      <p className={cn("mt-1 text-xs", late ? "font-semibold text-status-redInk" : "text-ink-muted")}>
        Day {m.due_day}
        {m.due_date && ` · ${new Date(m.due_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`}
        {late && " · overdue"}
      </p>
      {m.done ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          {m.verified ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
              <ShieldCheck className="h-3.5 w-3.5" /> Verified by mentor
            </span>
          ) : (
            <span className="text-ink-muted">Waiting for mentor to verify</span>
          )}
          {m.proof_url && (
            <a href={m.proof_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-azure-ink hover:underline">
              Proof <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <button className="text-ink-muted hover:underline" onClick={() => undo.mutate({ done: false, proof_url: m.proof_url, proof_note: m.proof_note })}>
            Undo
          </button>
        </div>
      ) : (
        <Button size="sm" variant="outline" className="mt-2" onClick={() => setOpen(true)}>
          <Check className="h-3.5 w-3.5" /> Mark done
        </Button>
      )}
      <ProofDialog m={m} open={open} onOpenChange={setOpen} />
    </li>
  );
}

export function PlanBoard({ move }: { move: Move }) {
  if (!isPlan(move.plan)) return null;
  const p = move.plan;
  const day = Math.min(90, move.day ?? 1);
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Your 90-day plan</h2>
          <p className="text-sm text-ink-soft">Approved by your mentor. Mark each step done with proof.</p>
        </div>
        <div className="w-full max-w-xs">
          <div className="flex justify-between text-xs text-ink-soft">
            <span>Day {day} of 90</span>
            <span>{p.progress}% done</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Plan completion">
            <div className="h-full bg-emerald-500" style={{ width: `${p.progress}%` }} />
          </div>
        </div>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {([30, 60, 90] as const).map((b) => (
          <div key={b}>
            <h3 className="mb-2 text-sm font-semibold text-ink">
              Days {b - 29}–{b} <span className="font-normal text-ink-muted">· {{ 30: "Foundations", 60: "Build proof", 90: "Make the move" }[b]}</span>
            </h3>
            <ul className="space-y-2">
              {p.milestones.filter((m) => m.bucket === b).map((m) => (
                <MilestoneRow key={m.id} m={m} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ weekly check-in */
export function CheckInCard({ move }: { move: Move }) {
  const [mood, setMood] = useState(0);
  const [progress, setProgress] = useState("");
  const [blockers, setBlockers] = useState("");
  const save = useM<{ mood: number; progress: string; blockers: string }>("POST", `/api/mentorship/moves/${move.id}/checkins`);
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-lg font-bold text-ink">Week {move.week} check-in</h2>
      {move.checked_in_this_week ? (
        <p className="mt-2 flex items-center gap-1.5 text-sm text-emerald-700">
          <Check className="h-4 w-4" /> Done for this week. Your mentor can see it.
        </p>
      ) : (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ mood, progress, blockers });
          }}
        >
          <fieldset>
            <legend className="text-sm font-medium text-ink">How&apos;s it going? (1 = struggling, 5 = great)</legend>
            <div className="mt-1.5 flex gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button type="button" key={n} aria-pressed={mood === n} onClick={() => setMood(n)} className={cn("h-9 w-9 rounded-lg border text-sm font-semibold", mood === n ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white")}>
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="ci-p" className="mb-1 block text-sm font-medium text-ink">
              What did you get done this week?
            </label>
            <textarea id="ci-p" rows={2} required minLength={3} maxLength={1500} value={progress} onChange={(e) => setProgress(e.target.value)} className="input h-auto py-2" />
          </div>
          <div>
            <label htmlFor="ci-b" className="mb-1 block text-sm font-medium text-ink">
              Anything blocking you? <span className="font-normal text-ink-muted">(your mentor is alerted)</span>
            </label>
            <textarea id="ci-b" rows={2} maxLength={1500} value={blockers} onChange={(e) => setBlockers(e.target.value)} className="input h-auto py-2" />
          </div>
          {err(save.error)}
          <Button type="submit" disabled={!mood || progress.trim().length < 3} loading={save.isPending}>
            Send check-in
          </Button>
        </form>
      )}
      {move.checkins.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
          {move.checkins.slice(0, 4).map((c) => (
            <li key={c.id} className="py-2">
              <span className="font-medium text-ink">Week {c.week}</span> <span className="text-ink-muted">· mood {c.mood}/5</span>
              <p className="text-ink-soft">{c.progress}</p>
              {c.blockers && <p className="text-status-redInk">Blocked: {c.blockers}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
