"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { TIER_NAME, useM, useQuestions, type Move, type Question, type Tier } from "@/lib/mentorship";
import { cn } from "@/lib/utils";

const STEP_TITLES = ["Where you are", "Where you want to go", "What you bring", "How you'll work"];
const LOADING = ["Reading your answers…", "Looking at your resume and skills…", "Weighing your constraints…", "Writing your 3 paths…"];

function Field({ q, value, onChange }: { q: Question; value: string | string[] | undefined; onChange: (v: string | string[]) => void }) {
  const id = `q-${q.key}`;
  const label = (
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
      {q.label} {q.required && <span className="text-status-redInk" aria-label="required">*</span>}
    </label>
  );
  if (q.kind === "select")
    return (
      <div>
        {label}
        <select id={id} value={(value as string) || ""} onChange={(e) => onChange(e.target.value)} className="input h-11">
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
    <div>
      {label}
      {q.kind === "textarea" ? (
        <textarea id={id} rows={3} maxLength={1500} value={(value as string) || ""} placeholder={q.placeholder} onChange={(e) => onChange(e.target.value)} className="input h-auto py-2.5" />
      ) : (
        <input id={id} maxLength={300} value={(value as string) || ""} placeholder={q.placeholder} onChange={(e) => onChange(e.target.value)} className="input h-11" />
      )}
    </div>
  );
}

export function Intake({ move, onDone }: { move: Move; onDone?: () => void }) {
  const [tier, setTier] = useState<Tier>(move.tier);
  const qs = useQuestions(tier);
  const [answers, setAnswers] = useState(move.answers);
  const [step, setStep] = useState(1);
  const save = useM<{ answers: Move["answers"]; tier?: Tier }, { tier: Tier; missing: string[] }>("PATCH", `/api/mentorship/moves/${move.id}/answers`);
  const run = useM("POST", `/api/mentorship/moves/${move.id}/diagnostic`);
  const [tierTouched, setTierTouched] = useState(false);
  const [msg, setMsg] = useState(0);

  useEffect(() => {
    if (!run.isPending) return;
    const t = setInterval(() => setMsg((m) => (m + 1) % LOADING.length), 3500);
    return () => clearInterval(t);
  }, [run.isPending]);

  const questions = qs.data?.questions ?? [];
  const inStep = questions.filter((q) => q.step === step);
  const missingHere = inStep.filter((q) => q.required && !String(answers[q.key] ?? "").trim());
  const persist = (then?: () => void) =>
    save.mutate(
      { answers, tier: tierTouched ? tier : undefined },
      {
        onSuccess: (r) => {
          if (!tierTouched) setTier(r.tier);
          then?.();
        },
      },
    );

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-ink">
            Step {step} of 4 · {STEP_TITLES[step - 1]}
          </p>
          <h2 className="text-lg font-bold text-ink">Tell us about your move</h2>
        </div>
        <label className="flex items-center gap-2 text-xs text-ink-soft">
          Your track
          <select
            value={tier}
            onChange={(e) => {
              setTier(e.target.value as Tier);
              setTierTouched(true);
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
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-canvas" aria-hidden>
        <div className="h-full bg-brand-gradient transition-all" style={{ width: `${step * 25}%` }} />
      </div>

      <div className="mt-5 space-y-4">
        {qs.isLoading ? <div className="h-40 animate-pulse rounded-xl bg-canvas" /> : inStep.map((q) => <Field key={q.key} q={q} value={answers[q.key]} onChange={(v) => setAnswers((a) => ({ ...a, [q.key]: v }))} />)}
      </div>

      {(save.isError || run.isError) && (
        <p className="mt-4 rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
          {(run.error ?? save.error)?.message}
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" disabled={step === 1} onClick={() => persist(() => setStep((s) => s - 1))}>
          Back
        </Button>
        {step < 4 ? (
          <Button disabled={missingHere.length > 0} loading={save.isPending} onClick={() => persist(() => setStep((s) => s + 1))}>
            Save and continue
          </Button>
        ) : (
          <Button disabled={missingHere.length > 0} loading={save.isPending} onClick={() => persist(() => run.mutate(undefined, { onSuccess: () => onDone?.() }))}>
            <Sparkles className="h-4 w-4" /> Run my free AI diagnostic
          </Button>
        )}
      </div>
      {missingHere.length > 0 && <p className="mt-2 text-right text-xs text-ink-muted">Answer the questions marked * to continue.</p>}
    </section>
  );
}
