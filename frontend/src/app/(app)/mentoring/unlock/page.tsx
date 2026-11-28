"use client";

import { ArrowLeft, Check, Clock, Info } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/button";
import { inr, useM, useMOverview, usePlans } from "@/lib/mentorship";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

function Unlock() {
  const moveId = useSearchParams().get("move");
  const plans = usePlans();
  const ov = useMOverview();
  const [chosen, setChosen] = useState<string | null>(null);
  const me = useMe();
  const [phone, setPhone] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const req = useM<{ plan_key: string; move_id: string | null; phone: string; note: string }>("POST", "/api/mentorship/access-requests");
  const back = moveId ? `/mentoring/${moveId}` : "/mentoring";

  if (plans.isLoading || ov.isLoading) return <div className="card mx-auto h-96 max-w-5xl animate-pulse" />;
  const access = ov.data?.access;
  const pending = ov.data?.pending_request;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href={back} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-violet">
        <ArrowLeft className="h-4 w-4" /> Back
      </Link>
      <header>
        <h1 className="text-2xl font-bold text-ink">Unlock mentorship</h1>
        <p className="mt-1 text-sm text-ink-soft">Pick a plan to see your matched mentors and book live sessions.</p>
      </header>

      {access ? (
        <p className="card flex items-center gap-2 p-5 text-sm text-ink">
          <Check className="h-4 w-4 text-emerald-600" /> You already have {access.plan_name} with {access.sessions_left} session{access.sessions_left === 1 ? "" : "s"} left.{" "}
          <Link href={back} className="font-semibold text-azure-ink hover:underline">
            Continue
          </Link>
        </p>
      ) : pending || req.isSuccess ? (
        <section className="card flex gap-3 p-6">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
          <div>
            <p className="font-semibold text-ink">Request received for {pending?.plan_name ?? plans.data?.find((p) => p.key === chosen)?.name}</p>
            <p className="mt-1 text-sm text-ink-soft">
              Our team will contact you by email{req.variables?.phone || me.data?.phone ? " or phone" : ""} to complete the payment, usually within one working day. Your plan unlocks as soon as it&apos;s confirmed, and you&apos;ll get a notification.
            </p>
            <Link href={back} className="mt-3 inline-block text-sm font-semibold text-azure-ink hover:underline">
              Back to your move
            </Link>
          </div>
        </section>
      ) : (
        <>
          <p className="flex gap-2 rounded-xl bg-status-amber px-4 py-3 text-sm text-status-amberInk">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            During the beta, payments aren&apos;t taken inside CareerOS. Choose a plan and our team will contact you to complete it.
          </p>
          <div className="grid gap-4 md:grid-cols-3" role="radiogroup" aria-label="Plans">
            {plans.data?.map((p) => (
              <button
                key={p.key}
                role="radio"
                aria-checked={chosen === p.key}
                onClick={() => setChosen(p.key)}
                className={cn("card relative flex flex-col p-5 text-left transition", chosen === p.key ? "ring-2 ring-violet" : "hover:border-violet/30")}
              >
                {p.badge && <span className="absolute -top-2.5 right-4 rounded-full bg-brand-gradient px-2.5 py-0.5 text-xs font-semibold text-white">{p.badge}</span>}
                <p className="text-base font-bold text-ink">{p.name}</p>
                <p className="mt-1 text-sm text-ink-soft">{p.description}</p>
                <p className="mt-3 text-3xl font-bold text-ink">{inr(p.price_inr)}</p>
                <p className="text-xs text-ink-muted">
                  {p.session_credits} session{p.session_credits === 1 ? "" : "s"} · valid {p.duration_days} days
                </p>
                <ul className="mt-3 space-y-1.5 text-sm text-ink-soft">
                  {p.includes.map((x) => (
                    <li key={x} className="flex gap-1.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                      {x}
                    </li>
                  ))}
                </ul>
              </button>
            ))}
          </div>
          {chosen && (
            <form
              className="card space-y-3 p-5 sm:p-6"
              onSubmit={(e) => {
                e.preventDefault();
                req.mutate({ plan_key: chosen, move_id: moveId, phone: phone ?? me.data?.phone ?? "", note });
              }}
            >
              <h2 className="text-base font-bold text-ink">How should we reach you?</h2>
              <p className="text-sm text-ink-soft">We&apos;ll use your account email. Add a phone number if you prefer a call or WhatsApp.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="ph" className="mb-1 block text-xs font-medium text-ink-soft">
                    Phone (optional)
                  </label>
                  <input id="ph" type="tel" maxLength={20} value={phone ?? me.data?.phone ?? ""} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98765 43210" className="input h-10" />
                </div>
                <div>
                  <label htmlFor="nt" className="mb-1 block text-xs font-medium text-ink-soft">
                    Anything we should know? (optional)
                  </label>
                  <input id="nt" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="input h-10" />
                </div>
              </div>
              {req.isError && (
                <p className="rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
                  {req.error.message}
                </p>
              )}
              <Button type="submit" loading={req.isPending}>
                Request {plans.data?.find((p) => p.key === chosen)?.name}
              </Button>
            </form>
          )}
        </>
      )}
    </div>
  );
}

export default function UnlockPage() {
  return (
    <Suspense fallback={<div className="card mx-auto h-96 max-w-5xl animate-pulse" />}>
      <Unlock />
    </Suspense>
  );
}
