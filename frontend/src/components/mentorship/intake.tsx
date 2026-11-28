"use client";

import { Check, Loader2, Lock, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ResumeUpload } from "@/components/resume-upload";
import { Button } from "@/components/ui/button";
import { TIER_NAME, useM, useQuestions, type Move, type Question, type Tier } from "@/lib/mentorship";
import { cn } from "@/lib/utils";

const LOADING = ["Reading your profile…", "Looking at your resume and skills…", "Weighing your goals and constraints…", "Writing your 3 paths…"];
type Answers = Move["answers"];

function Field({ q, value, onChange, missing }: { q: Question; value: string | string[] | undefined; onChange: (v: string | string[]) => void; missing: boolean }) {
  const id = `q-${q.key}`;
  const label = (
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
      {q.label} {q.required && <span className="text-status-redInk" aria-label="required">*</span>}
    </label>
  );
  const cls = cn("input", missing && "border-red-300 ring-1 ring-red-200");
  if (q.kind === "select")
    return (
      <div>
        {label}
        <select id={id} value={(value as string) || ""} onChange={(e) => onChange(e.target.value)} className={cn(cls, "h-11")}>
          <option value="">Choose…</option>
          {q.options!.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </div>
    );
  if (q.kind === "multi") {
    const v = (value as string[]) || [];
    return (
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink">{q.label}</legend>
        <div className="flex flex-wrap gap-2">
          {q.options!.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={v.includes(o)}
              onClick={() => onChange(v.includes(o) ? v.filter((x) => x !== o) : [...v, o])}
              className={cn("rounded-full border px-3 py-1.5 text-sm", v.includes(o) ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white text-ink-soft")}
            >
              {o}
            </button>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <div className={cn(q.kind === "textarea" && "sm:col-span-2")}>
      {label}
      {q.kind === "textarea" ? (
        <textarea id={id} rows={3} maxLength={2000} value={(value as string) || ""} placeholder={q.placeholder} onChange={(e) => onChange(e.target.value)} className={cn(cls, "h-auto py-2.5")} />
      ) : (
        <input
          id={id}
          type={q.kind === "number" ? "number" : q.key === "linkedin" ? "url" : "text"}
          inputMode={q.kind === "number" ? "decimal" : undefined}
          step={q.kind === "number" ? "0.5" : undefined}
          min={q.kind === "number" ? 0 : undefined}
          max={q.kind === "number" ? 60 : undefined}
          maxLength={400}
          value={(value as string) || ""}
          placeholder={q.placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn(cls, "h-11")}
        />
      )}
    </div>
  );
}

export function Intake({ move, onDone }: { move: Move; onDone?: () => void }) {
  const [tier, setTier] = useState<Tier>(move.tier);
  const [tierTouched, setTierTouched] = useState(false);
  const qs = useQuestions(tier);
  const [answers, setAnswers] = useState<Answers>(move.answers);
  const [showMissing, setShowMissing] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const dirty = useRef(false);
  const save = useM<{ answers: Answers; tier?: Tier }, { tier: Tier; missing: string[] }>("PATCH", `/api/mentorship/moves/${move.id}/answers`);
  const run = useM("POST", `/api/mentorship/moves/${move.id}/diagnostic`);
  const [msg, setMsg] = useState(0);

  const persist = (then?: () => void) =>
    save.mutate(
      { answers, tier: tierTouched ? tier : undefined },
      {
        onSuccess: (r) => {
          dirty.current = false;
          setSavedAt(new Date());
          if (!tierTouched) setTier(r.tier);
          then?.();
        },
      },
    );

  // Autosave a couple of seconds after the person stops typing: this form is long.
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => persist(), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answers]);

  useEffect(() => {
    if (!run.isPending) return;
    const t = setInterval(() => setMsg((m) => (m + 1) % LOADING.length), 3500);
    return () => clearInterval(t);
  }, [run.isPending]);

  const questions = qs.data?.questions ?? [];
  const sections = qs.data?.sections ?? {};
  const missing = questions.filter((q) => q.required && !String(answers[q.key] ?? "").trim());
  const set = (k: string, v: string | string[]) => {
    dirty.current = true;
    setAnswers((a) => ({ ...a, [k]: v }));
  };
  const submit = () => {
    if (missing.length) {
      setShowMissing(true);
      document.getElementById(`q-${missing[0].key}`)?.focus();
      return;
    }
    persist(() => run.mutate(undefined, { onSuccess: () => onDone?.() }));
  };

  if (run.isPending)
    return (
      <div className="card flex flex-col items-center p-10 text-center" role="status">
        <Loader2 className="h-10 w-10 animate-spin text-violet" aria-hidden />
        <p className="mt-4 text-lg font-semibold text-ink">Running your AI diagnostic</p>
        <p className="mt-1 text-sm text-ink-soft">{LOADING[msg]}</p>
        <p className="mt-4 text-xs text-ink-muted">This usually takes 20–40 seconds.</p>
      </div>
    );

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Your career profile</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-soft">
            The more you share, the sharper your diagnostic and mentor match. Only the questions marked <span className="text-status-redInk">*</span> are required. Your answers save as you type.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs text-ink-soft">
          Your track
          <select
            value={tier}
            onChange={(e) => {
              setTier(e.target.value as Tier);
              setTierTouched(true);
              dirty.current = true;
            }}
            className="h-8 rounded-full border border-line bg-white px-2 text-xs text-ink"
          >
            {(Object.keys(TIER_NAME) as Tier[]).map((t) => (
              <option key={t} value={t}>
                {TIER_NAME[t]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {qs.isLoading ? (
        <div className="mt-5 h-80 animate-pulse rounded-xl bg-canvas" />
      ) : (
        Object.entries(sections).map(([letter, title]) => (
          <fieldset key={letter} className="mt-7 border-t border-line pt-5 first-of-type:border-0 first-of-type:pt-0">
            <legend className="mb-4 text-base font-bold text-ink">
              <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-violet-soft text-xs text-violet-ink">{letter}</span>
              {title}
            </legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {questions
                .filter((q) => q.section === letter)
                .map((q) => (
                  <Field key={q.key} q={q} value={answers[q.key]} onChange={(v) => set(q.key, v)} missing={showMissing && missing.includes(q)} />
                ))}
              {letter === "E" && (
                <div className="sm:col-span-2">
                  <p className="mb-1.5 text-sm font-medium text-ink">Latest resume (PDF or Word)</p>
                  <ResumeUpload compact />
                </div>
              )}
            </div>
          </fieldset>
        ))
      )}

      <p className="mt-6 flex gap-2 rounded-xl bg-canvas px-4 py-3 text-xs text-ink-soft">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        Confidentiality: what you share here is used only to prepare your personalised career blueprint and is never shared with an employer without your written consent. Salary
        benchmarks are indicative, not guaranteed.
      </p>

      {(save.isError || run.isError) && (
        <p className="mt-4 rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
          {(run.error ?? save.error)?.message}
        </p>
      )}
      {showMissing && missing.length > 0 && (
        <p className="mt-4 rounded-lg bg-status-amber px-3 py-2 text-sm text-status-amberInk" role="alert">
          Please answer: {missing.map((q) => q.label).join(" · ")}
        </p>
      )}

      <div className="sticky bottom-0 -mx-5 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-white/95 px-5 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <span className="flex items-center gap-1.5 text-xs text-ink-muted" role="status">
          {save.isPending ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving…
            </>
          ) : savedAt ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" /> Saved {savedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}
            </>
          ) : (
            `${questions.length - missing.length} of ${questions.length} answered`
          )}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" loading={save.isPending && !run.isPending} onClick={() => persist()}>
            Save draft
          </Button>
          <Button onClick={submit}>
            <Sparkles className="h-4 w-4" /> Run my free AI diagnostic
          </Button>
        </div>
      </div>
    </section>
  );
}
