"use client";

import { ArrowRight, Clock, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { currentStep, FlowSteps } from "@/components/mentorship/flow";
import { Button, buttonVariants } from "@/components/ui/button";
import { TIER_NAME, useM, useMOverview, type MoveSummary } from "@/lib/mentorship";
import { useMe, useUpdateProfile } from "@/lib/queries";
import { useState } from "react";

/** Mentoring needs a way to reach the user; Google sign-ins and older accounts add their number here once. */
function PhoneGate() {
  const update = useUpdateProfile();
  const [phone, setPhone] = useState("");
  const [ok, setOk] = useState(false);
  return (
    <form
      className="card space-y-3 p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        update.mutate({ phone, contact_ok: ok });
      }}
    >
      <h2 className="text-base font-bold text-ink">Add your mobile number to start</h2>
      <p className="text-sm text-ink-soft">Your mentor and our team use it to reach you about sessions. It isn&apos;t shown to other users.</p>
      <div className="flex max-w-sm">
        <span className="flex items-center rounded-l-xl border border-r-0 border-line bg-canvas px-3 text-sm text-ink-soft">+91</span>
        <input type="tel" inputMode="tel" aria-label="Mobile number" required value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" className="input rounded-l-none" />
      </div>
      <label className="flex items-start gap-2 text-sm text-ink-soft">
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 h-4 w-4 accent-violet" />
        The CareerOS team may call or WhatsApp me about mentoring and career guidance.
      </label>
      {update.isError && (
        <p className="text-sm text-status-redInk" role="alert">
          {update.error.message}
        </p>
      )}
      <Button type="submit" loading={update.isPending} disabled={phone.replace(/\D/g, "").length < 10}>
        Save and continue
      </Button>
    </form>
  );
}

const STATUS_TEXT: Record<MoveSummary["status"], string> = {
  draft: "Intake in progress",
  diagnosed: "Diagnostic ready",
  matched: "Mentor chosen",
  active: "90-day plan running",
  completed: "Completed",
  abandoned: "Closed",
};

export default function MentoringHub() {
  const router = useRouter();
  const ov = useMOverview();
  const me = useMe();
  const start = useM<undefined, MoveSummary>("POST", "/api/mentorship/moves");

  if (ov.isLoading) return <div className="card mx-auto h-96 max-w-5xl animate-pulse" />;
  if (ov.isError || !ov.data) return <p className="card mx-auto max-w-lg p-8 text-center text-ink-soft">Couldn&apos;t load Mentoring. Refresh to try again.</p>;
  const d = ov.data;
  const open = d.moves.find((m) => ["draft", "diagnosed", "matched", "active"].includes(m.status));
  const past = d.moves.filter((m) => m !== open);
  const step = currentStep(open?.status ?? null, { unlocked: !!d.access });

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-ink">Mentoring</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Take one career move at a time: answer a few questions, get an honest AI diagnostic for free, then work with a matched mentor on a 90-day plan.
        </p>
      </header>

      <section className="card p-5 sm:p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-ink">How it works</h2>
          <p className="text-xs text-ink-muted">
            <span className="mr-3 inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-200" /> Free</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-violet-soft ring-1 ring-violet/30" /> After unlocking</span>
          </p>
        </div>
        <FlowSteps current={open ? step : 1} unlocked={!!d.access} />
        <p className="mt-3 text-xs text-ink-muted">After 90 days, your next career move starts again from intake.</p>
      </section>

      {me.data && !me.data.phone ? (
        <PhoneGate />
      ) : open ? (
        <section className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-ink">Your current move · {TIER_NAME[open.tier]}</p>
            <p className="mt-1 text-lg font-semibold text-ink">{open.target_move || "New career move"}</p>
            <p className="text-sm text-ink-soft">
              {STATUS_TEXT[open.status]}
              {open.mentor_name && ` · with ${open.mentor_name}`}
              {open.day && ` · day ${Math.min(open.day, 90)} of 90`}
            </p>
          </div>
          <Link href={`/mentoring/${open.id}`} className={buttonVariants()}>
            Continue <ArrowRight className="h-4 w-4" />
          </Link>
        </section>
      ) : (
        <section className="card flex flex-wrap items-center gap-4 bg-brand-gradient p-6 text-white">
          <Sparkles className="h-8 w-8 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold">Start a career move</p>
            <p className="text-sm text-white/85">About 15 minutes of questions, then your free readiness score and 3 possible paths.</p>
          </div>
          <Button
            variant="outline"
            loading={start.isPending}
            onClick={() => start.mutate(undefined, { onSuccess: (m) => router.push(`/mentoring/${m.id}`) })}
          >
            Start now
          </Button>
          {start.isError && <p className="w-full text-sm text-white" role="alert">{start.error.message}</p>}
        </section>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-base font-bold text-ink">Your access</h2>
          {d.access ? (
            <p className="mt-2 text-sm text-ink-soft">
              <span className="font-semibold text-ink">{d.access.plan_name}</span> · {d.access.sessions_left} session{d.access.sessions_left === 1 ? "" : "s"} left · until{" "}
              {new Date(d.access.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
            </p>
          ) : d.pending_request ? (
            <p className="mt-2 flex gap-2 text-sm text-ink-soft">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              You asked to unlock {d.pending_request.plan_name}. Our team will contact you to complete it, usually within a working day.
            </p>
          ) : (
            <>
              <p className="mt-2 text-sm text-ink-soft">Intake and the AI diagnostic are free. Unlock a plan to get matched with a mentor.</p>
              <Link href="/mentoring/unlock" className="mt-3 inline-block text-sm font-semibold text-azure-ink hover:underline">
                See plans
              </Link>
            </>
          )}
        </section>
        <section className="card p-5">
          <h2 className="text-base font-bold text-ink">Want to mentor?</h2>
          <p className="mt-2 text-sm text-ink-soft">Experienced professionals can apply to mentor people making moves they&apos;ve already made.</p>
          <Link href="/mentor-portal" className="mt-3 inline-block text-sm font-semibold text-azure-ink hover:underline">
            Open the mentor portal
          </Link>
        </section>
      </div>

      {past.length > 0 && (
        <section className="card p-5">
          <h2 className="text-base font-bold text-ink">Past moves</h2>
          <ul className="mt-3 divide-y divide-line">
            {past.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <Link href={`/mentoring/${m.id}`} className="min-w-0 truncate font-medium text-ink hover:text-violet">
                  {m.target_move || "Career move"}
                </Link>
                <span className="shrink-0 text-ink-muted">{STATUS_TEXT[m.status]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
