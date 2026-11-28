"use client";

import { ArrowLeft, Hourglass, PartyPopper } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { DiagnosticView, MatchSection, MentorTile } from "@/components/mentorship/diagnostic";
import { currentStep, FlowSteps } from "@/components/mentorship/flow";
import { Intake } from "@/components/mentorship/intake";
import { BookSession, CheckInCard, PlanBoard, Sessions } from "@/components/mentorship/journey";
import { Button } from "@/components/ui/button";
import { isPlan, TIER_NAME, useM, useMOverview, useMove } from "@/lib/mentorship";

export default function MovePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const move = useMove(id);
  const ov = useMOverview();
  const [editing, setEditing] = useState(false);
  const close = useM("POST", `/api/mentorship/moves/${id}/close`);

  if (move.isLoading || ov.isLoading) return <div className="card mx-auto h-96 max-w-5xl animate-pulse" />;
  if (move.isError || !move.data)
    return (
      <div className="card mx-auto max-w-lg p-10 text-center">
        <p className="font-semibold text-ink">This career move isn&apos;t available</p>
        <Link href="/mentoring" className="mt-3 inline-block text-sm font-semibold text-azure-ink hover:underline">
          Back to Mentoring
        </Link>
      </div>
    );
  const m = move.data;
  const access = ov.data?.access ?? null;
  const unlocked = !!access;
  const completedSession = m.sessions.some((s) => s.status === "completed");
  const planApproved = isPlan(m.plan) && m.plan.status === "approved";
  const step = currentStep(m.status, { unlocked, hasCompletedSession: completedSession, planApproved });
  const closed = m.status === "completed" || m.status === "abandoned";

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Link href="/mentoring" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-violet">
        <ArrowLeft className="h-4 w-4" /> Mentoring
      </Link>
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-violet-ink">{TIER_NAME[m.tier]} track</p>
        <h1 className="text-2xl font-bold text-ink">{m.target_move || "Your new career move"}</h1>
      </header>
      <FlowSteps current={closed ? 8 : step} unlocked={unlocked} compact />

      {closed && (
        <section className="card flex flex-wrap items-center gap-4 p-5">
          <PartyPopper className="h-7 w-7 text-violet" aria-hidden />
          <p className="min-w-0 flex-1 text-sm text-ink-soft">
            This move is {m.status === "completed" ? "complete. Well done." : "closed."} Ready for the next one? It starts again from intake.
          </p>
          <Link href="/mentoring" className="text-sm font-semibold text-azure-ink hover:underline">
            Start your next move
          </Link>
        </section>
      )}

      {(m.status === "draft" || editing) && !closed ? (
        <Intake move={m} onDone={() => setEditing(false)} />
      ) : m.diagnostic && m.status === "diagnosed" ? (
        <DiagnosticView move={m} onEdit={() => setEditing(true)} />
      ) : null}

      {m.status === "diagnosed" && !editing && <MatchSection move={m} />}

      {(m.status === "matched" || m.status === "active") && m.mentor && (
        <section className="card p-5 sm:p-6">
          <h2 className="mb-3 text-lg font-bold text-ink">Your mentor</h2>
          <div className="max-w-md">
            <MentorTile m={m.mentor} reasons={m.mentor.transitions.map((t) => `Made the move: ${t}`)} />
          </div>
        </section>
      )}
      {(m.status === "matched" || m.status === "active") && !m.mentor && (
        <p className="card p-5 text-sm text-ink-soft">Your plan has ended. Unlock a plan again to keep working with your mentor.</p>
      )}

      {m.status === "active" && (
        <>
          <PlanBoard move={m} />
          <CheckInCard move={m} />
        </>
      )}

      {(m.status === "matched" || m.status === "active") && m.mentor && access && <BookSession move={m} sessionsLeft={access.sessions_left} />}
      {!closed && <Sessions move={m} />}

      {m.status === "matched" && completedSession && !planApproved && (
        <section className="card flex items-center gap-3 p-5 text-sm text-ink-soft">
          <Hourglass className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
          {m.mentor?.name.split(" ")[0] ?? "Your mentor"} is preparing your 90-day plan from your session. You&apos;ll get a notification when it&apos;s approved.
        </section>
      )}

      {m.diagnostic && m.status !== "diagnosed" && !editing && (
        <details className="card group p-5">
          <summary className="cursor-pointer text-base font-bold text-ink">
            Your AI diagnostic <span className="font-normal text-ink-muted">· readiness {m.diagnostic.readiness_score}/100</span>
          </summary>
          <div className="mt-4 [&>section]:border-0 [&>section]:p-0 [&>section]:shadow-none">
            <DiagnosticView move={m} onEdit={() => setEditing(true)} />
          </div>
        </details>
      )}

      {!closed && m.status !== "draft" && (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            loading={close.isPending}
            onClick={() => {
              const msg = m.status === "active" ? "Mark this career move as finished? You can then start your next move from intake." : "Close this move without finishing it? You can start a new one any time.";
              if (window.confirm(msg)) close.mutate(undefined, { onSuccess: () => router.push("/mentoring") });
            }}
          >
            {m.status === "active" ? "Finish this move" : "Close this move"}
          </Button>
        </div>
      )}
    </div>
  );
}
