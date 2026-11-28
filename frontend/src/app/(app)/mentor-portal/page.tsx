"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Plus, ShieldCheck, Sparkles, Trash2, Video } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { TIER_NAME, useM, when, type CheckInT, type Diagnostic, type PlanT, type SessionT, type Slot, type Tier } from "@/lib/mentorship";
import { cn } from "@/lib/utils";

interface Profile {
  id: number;
  status: "applied" | "active" | "paused" | "rejected";
  name: string;
  headline: string;
  bio: string;
  current_role: string;
  company: string;
  years_exp: number;
  domains: string[];
  skills: string[];
  transitions: string[];
  tiers: Tier[];
  languages: string[];
  linkedin: string;
  meeting_url: string;
}
interface Brief {
  move_id: string;
  mentee_name: string;
  tier: Tier;
  status: string;
  day: number | null;
  title: string;
  answers: { section: string; key: string; label: string; value: string }[];
  sections: Record<string, string>;
  mentor_notes: Partial<Record<NoteKey, string>>;
  readiness_score: number | null;
  summary: string | null;
  gaps: Diagnostic["gaps"];
  strengths: Diagnostic["strengths"];
  chosen_path: Diagnostic["paths"][number] | null;
}
type PSession = SessionT & { brief: Brief };
type Mentee = Brief & { week: number | null; plan: PlanT | null; has_completed_session: boolean; checkins: CheckInT[] };

type NoteKey = "assessment" | "concerns" | "challenges" | "insights" | "direction";
const NOTE_FIELDS: [NoteKey, string][] = [
  ["assessment", "Mentor's assessment"],
  ["concerns", "Candidate's main concerns"],
  ["challenges", "Major career challenges"],
  ["insights", "Additional insights from the discussion"],
  ["direction", "Recommended primary direction (initial view)"],
];

function MentorNotes({ b }: { b: Brief }) {
  const [f, setF] = useState<Partial<Record<NoteKey, string>>>(b.mentor_notes ?? {});
  const save = useM<Partial<Record<NoteKey, string>>>("PUT", `/api/mentor-portal/moves/${b.move_id}/notes`);
  return (
    <details className="mt-3 rounded-lg border border-line p-3" open={!!Object.values(b.mentor_notes ?? {}).some(Boolean)}>
      <summary className="cursor-pointer text-sm font-semibold text-ink">
        F. Mentor&apos;s notes <span className="font-normal text-ink-muted">· only you and the CareerOS team see these</span>
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {NOTE_FIELDS.map(([k, label]) => (
          <div key={k} className={k === "direction" ? "sm:col-span-2" : ""}>
            <label htmlFor={`mn-${b.move_id}-${k}`} className="mb-1 block text-xs font-medium text-ink-soft">
              {label}
            </label>
            <textarea id={`mn-${b.move_id}-${k}`} rows={2} maxLength={3000} value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="input h-auto py-2 text-sm" />
          </div>
        ))}
      </div>
      {err(save.error)}
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" variant="outline" loading={save.isPending} onClick={() => save.mutate(f)}>
          Save notes
        </Button>
        {save.isSuccess && <span className="text-xs text-emerald-700">Saved</span>}
      </div>
    </details>
  );
}
const err = (e: Error | null) =>
  e && (
    <p className="mt-2 rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
      {e.message}
    </p>
  );
const csv = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

/* ------------------------------------------------------------------ profile form (apply + edit) */
function ProfileForm({ initial, mode }: { initial?: Profile; mode: "apply" | "edit" }) {
  const [f, setF] = useState({
    headline: initial?.headline ?? "", bio: initial?.bio ?? "", current_role: initial?.current_role ?? "", company: initial?.company ?? "",
    years_exp: initial?.years_exp ?? 5, domains: initial?.domains.join(", ") ?? "", skills: initial?.skills.join(", ") ?? "",
    transitions: initial?.transitions.join(", ") ?? "", tiers: initial?.tiers ?? (["accelerate"] as Tier[]), languages: initial?.languages.join(", ") ?? "English",
    linkedin: initial?.linkedin ?? "", meeting_url: initial?.meeting_url ?? "",
  });
  const save = useM(mode === "apply" ? "POST" : "PUT", mode === "apply" ? "/api/mentor-portal/apply" : "/api/mentor-portal/profile");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const input = (k: keyof typeof f, label: string, hint?: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`mp-${k}`} className="mb-1 block text-xs font-medium text-ink-soft">
        {label}
      </label>
      <input id={`mp-${k}`} value={f[k] as string | number} onChange={set(k)} className="input h-10" {...props} />
      {hint && <p className="mt-0.5 text-[11px] text-ink-muted">{hint}</p>}
    </div>
  );
  return (
    <form
      className="card space-y-4 p-5 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          ...f, years_exp: Number(f.years_exp), domains: csv(f.domains), skills: csv(f.skills), transitions: csv(f.transitions), languages: csv(f.languages),
        });
      }}
    >
      <h2 className="text-lg font-bold text-ink">{mode === "apply" ? "Apply to mentor on CareerOS" : "Your mentor profile"}</h2>
      {mode === "apply" && <p className="text-sm text-ink-soft">Mentees see this profile when you&apos;re matched with them. Our team reviews every application.</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {input("headline", "Headline", "One line mentees will see first", { required: true, minLength: 5, maxLength: 160, placeholder: "Data science manager who moved from QA into analytics" })}
        {input("years_exp", "Years of experience", undefined, { type: "number", min: 1, max: 50, required: true })}
        {input("current_role", "Current role", undefined, { maxLength: 120 })}
        {input("company", "Company or industry", undefined, { maxLength: 120 })}
        {input("transitions", "Moves you've made yourself", "Comma separated, e.g. QA Engineer → Data Analyst")}
        {input("domains", "Areas", "Comma separated, e.g. Data Analytics, Product")}
        {input("skills", "Skills you can teach", "Comma separated")}
        {input("languages", "Languages", "Comma separated")}
        {input("linkedin", "LinkedIn URL", undefined, { type: "url", placeholder: "https://linkedin.com/in/…" })}
        {input("meeting_url", "Your video meeting link (optional)", "Google Meet or Zoom. If empty, each session gets its own video room.", { type: "url", placeholder: "https://meet.google.com/…" })}
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-ink-soft">Who you want to mentor</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(TIER_NAME) as Tier[]).map((t) => (
            <button
              type="button"
              key={t}
              aria-pressed={f.tiers.includes(t)}
              onClick={() => setF({ ...f, tiers: f.tiers.includes(t) ? f.tiers.filter((x) => x !== t) : [...f.tiers, t] })}
              className={cn("rounded-full border px-3 py-1.5 text-sm", f.tiers.includes(t) ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white text-ink-soft")}
            >
              {TIER_NAME[t]} <span className="text-xs text-ink-muted">{{ launchpad: "freshers", accelerate: "3–10 yrs", lead: "senior", boardroom: "CXO" }[t]}</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="mp-bio" className="mb-1 block text-xs font-medium text-ink-soft">
          About you
        </label>
        <textarea id="mp-bio" rows={4} maxLength={2000} value={f.bio} onChange={set("bio")} className="input h-auto py-2 text-sm" />
      </div>
      {err(save.error)}
      {save.isSuccess && mode === "edit" && <p className="text-sm text-emerald-700">Saved.</p>}
      <Button type="submit" loading={save.isPending}>
        {mode === "apply" ? "Send application" : "Save profile"}
      </Button>
    </form>
  );
}

/* ------------------------------------------------------------------ sessions */
function BriefView({ b, goals }: { b: Brief; goals?: string }) {
  return (
    <div className="mt-3 grid gap-3 rounded-lg bg-canvas p-3 text-sm md:grid-cols-2">
      <div className="space-y-3">
        {[...new Set(b.answers.map((a) => a.section))].map((sec) => (
          <dl key={sec} className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-ink">{b.sections[sec] ?? "Earlier answers"}</p>
            {b.answers
              .filter((a) => a.section === sec)
              .map((a) => (
                <div key={a.key}>
                  <dt className="inline font-medium text-ink">{a.label}: </dt>
                  <dd className="inline whitespace-pre-line text-ink-soft">{a.value}</dd>
                </div>
              ))}
          </dl>
        ))}
      </div>
      <div className="space-y-2">
        {b.readiness_score != null && (
          <p>
            <span className="font-medium text-ink">AI readiness: {b.readiness_score}/100.</span> <span className="text-ink-soft">{b.summary}</span>
          </p>
        )}
        {b.chosen_path && (
          <p>
            <span className="font-medium text-ink">Chosen path:</span> <span className="text-ink-soft">{b.chosen_path.title}</span>
          </p>
        )}
        {b.gaps.length > 0 && (
          <p>
            <span className="font-medium text-ink">Gaps:</span> <span className="text-ink-soft">{b.gaps.map((g) => g.title).join(", ")}</span>
          </p>
        )}
        {goals && (
          <p className="rounded-md bg-violet-soft/70 px-2 py-1.5">
            <span className="font-medium text-ink">Wants from this session:</span> <span className="text-ink-soft">{goals}</span>
          </p>
        )}
      </div>
    </div>
  );
}

function CloseSession({ s }: { s: PSession }) {
  const [f, setF] = useState({ decisions: "", next_steps: "", private_note: "" });
  const done = useM<{ outcome: string } & typeof f>("POST", `/api/mentor-portal/sessions/${s.id}/complete`);
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <p className="text-sm font-semibold text-ink">Close this session</p>
      {(["decisions", "next_steps"] as const).map((k) => (
        <div key={k}>
          <label htmlFor={`${k}-${s.id}`} className="mb-1 block text-xs font-medium text-ink-soft">
            {k === "decisions" ? "Decisions you made together" : "Next steps for the mentee"} *
          </label>
          <textarea id={`${k}-${s.id}`} rows={2} maxLength={2000} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="input h-auto py-2 text-sm" />
        </div>
      ))}
      <div>
        <label htmlFor={`pn-${s.id}`} className="mb-1 block text-xs font-medium text-ink-soft">
          Private note (only you see this)
        </label>
        <input id={`pn-${s.id}`} maxLength={2000} value={f.private_note} onChange={(e) => setF({ ...f, private_note: e.target.value })} className="input h-10 text-sm" />
      </div>
      {err(done.error)}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={done.isPending && done.variables?.outcome === "completed"} disabled={!f.decisions.trim() || !f.next_steps.trim()} onClick={() => done.mutate({ outcome: "completed", ...f })}>
          Save notes and close
        </Button>
        <Button size="sm" variant="ghost" loading={done.isPending && done.variables?.outcome === "no_show"} onClick={() => window.confirm("Mark that the mentee didn't join?") && done.mutate({ outcome: "no_show", ...f })}>
          Mentee didn&apos;t join
        </Button>
      </div>
    </div>
  );
}

function SessionsTab() {
  const q = useQuery({ queryKey: ["mentor-portal", "sessions"], queryFn: () => api<PSession[]>("/api/mentor-portal/sessions") });
  const [open, setOpen] = useState<number | null>(null);
  if (q.isLoading) return <div className="card h-40 animate-pulse" />;
  const rows = (q.data ?? []).filter((s) => s.status !== "cancelled");
  const upcoming = rows.filter((s) => s.status === "booked").sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = rows.filter((s) => s.status !== "booked");
  if (!rows.length) return <p className="card p-6 text-sm text-ink-soft">No sessions yet. Add your available times so matched mentees can book you.</p>;
  return (
    <div className="space-y-5">
      {[["Upcoming", upcoming], ["Past", past]].map(([title, list]) =>
        (list as PSession[]).length ? (
          <section key={title as string} className="card p-5">
            <h2 className="text-base font-bold text-ink">{title as string}</h2>
            <ul className="mt-3 space-y-3">
              {(list as PSession[]).map((s) => {
                const started = new Date(s.starts_at) <= new Date();
                return (
                  <li key={s.id} className="rounded-xl border border-line p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-ink">
                        {s.brief.mentee_name} <span className="font-normal text-ink-muted">· {TIER_NAME[s.brief.tier]} · {when(s.starts_at)}</span>
                      </p>
                      <div className="flex items-center gap-2">
                        {s.status === "booked" && (
                          <a href={s.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-azure px-3 py-1.5 text-xs font-semibold text-white">
                            <Video className="h-3.5 w-3.5" /> Join
                          </a>
                        )}
                        <button className="inline-flex items-center gap-1 text-sm text-azure-ink" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                          Brief <ChevronDown className={cn("h-4 w-4 transition", open === s.id && "rotate-180")} />
                        </button>
                      </div>
                    </div>
                    {open === s.id && (
                      <>
                        <BriefView b={s.brief} goals={s.goals} />
                        <MentorNotes b={s.brief} />
                      </>
                    )}
                    {s.notes && (
                      <p className="mt-2 text-sm text-ink-soft">
                        <span className="font-medium text-ink">Decisions:</span> {s.notes.decisions} <span className="font-medium text-ink">Next:</span> {s.notes.next_steps}
                      </p>
                    )}
                    {s.rating && <p className="mt-1 text-xs text-ink-muted">Mentee rating: {s.rating}/5 {s.review && `· “${s.review}”`}</p>}
                    {s.status === "booked" && started && <CloseSession s={s} />}
                    {s.status === "booked" && !started && <p className="mt-2 text-xs text-ink-muted">You can write notes and close the session once it starts.</p>}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ mentees + plan editor */
type Draft = { id?: number; bucket: 30 | 60 | 90; title: string; deliverable: string; due_day: number };

function PlanEditor({ m, aiEnabled }: { m: Mentee; aiEnabled: boolean }) {
  const [rows, setRows] = useState<Draft[] | null>(null);
  const plan = m.plan;
  const draft = useM<undefined, PlanT>("POST", `/api/mentor-portal/moves/${m.move_id}/plan/draft`);
  const save = useM<{ milestones: Draft[] }, PlanT>("PUT", `/api/mentor-portal/moves/${m.move_id}/plan`);
  const approve = useM("POST", `/api/mentor-portal/moves/${m.move_id}/plan/approve`);
  const verify = useM<{ id: number }>("POST", (b) => `/api/mentor-portal/milestones/${b.id}/verify`);
  const list: Draft[] = rows ?? plan?.milestones.map(({ id, bucket, title, deliverable, due_day }) => ({ id, bucket, title, deliverable, due_day })) ?? [];
  const edit = (i: number, patch: Partial<Draft>) => setRows(list.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  if (!m.has_completed_session) return <p className="mt-3 text-sm text-ink-soft">Hold your first session, then write {m.mentee_name.split(" ")[0]}&apos;s 90-day plan here.</p>;

  if (plan?.status === "approved")
    return (
      <div className="mt-3">
        <p className="text-sm text-ink-soft">
          Plan approved · day {Math.min(90, m.day ?? 1)} of 90 · <span className="font-semibold text-ink">{plan.progress}% done</span>
        </p>
        <ul className="mt-2 space-y-1.5 text-sm">
          {plan.milestones.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2">
              <span className={cn("h-2.5 w-2.5 rounded-full", x.done ? "bg-emerald-500" : "bg-line")} aria-hidden />
              <span className={cn("text-ink", x.done && "line-through decoration-emerald-600/50")}>
                Day {x.due_day}: {x.title}
              </span>
              {x.proof_url && (
                <a href={x.proof_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-azure-ink">
                  proof <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {x.proof_note && <span className="text-xs text-ink-muted">“{x.proof_note}”</span>}
              {x.done && !x.verified && (
                <Button size="sm" variant="outline" loading={verify.isPending && verify.variables?.id === x.id} onClick={() => verify.mutate({ id: x.id })}>
                  Verify
                </Button>
              )}
              {x.verified && <ShieldCheck className="h-4 w-4 text-emerald-600" aria-label="Verified" />}
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold text-ink">90-day plan (draft)</p>
        {aiEnabled && (
          <Button size="sm" variant="outline" loading={draft.isPending} onClick={() => draft.mutate(undefined, { onSuccess: () => setRows(null) })}>
            <Sparkles className="h-3.5 w-3.5" /> {list.length ? "Redraft with AI" : "Draft with AI"}
          </Button>
        )}
        {plan?.ai_drafted && <span className="text-xs text-ink-muted">AI draft from the diagnostic and your session notes. Edit before approving.</span>}
      </div>
      {list.map((r, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-line p-2 sm:grid-cols-[90px_1fr_1fr_80px_32px]">
          <select aria-label="Phase" value={r.bucket} onChange={(e) => edit(i, { bucket: Number(e.target.value) as Draft["bucket"] })} className="input h-9 text-sm">
            <option value={30}>1–30</option>
            <option value={60}>31–60</option>
            <option value={90}>61–90</option>
          </select>
          <input aria-label="Milestone" value={r.title} onChange={(e) => edit(i, { title: e.target.value })} placeholder="Milestone" className="input h-9 text-sm" />
          <input aria-label="Proof" value={r.deliverable} onChange={(e) => edit(i, { deliverable: e.target.value })} placeholder="Proof, e.g. GitHub link" className="input h-9 text-sm" />
          <input aria-label="Due day" type="number" min={r.bucket - 29} max={r.bucket} value={r.due_day} onChange={(e) => edit(i, { due_day: Number(e.target.value) })} className="input h-9 text-sm" />
          <button aria-label="Remove milestone" onClick={() => setRows(list.filter((_, k) => k !== i))} className="flex items-center justify-center rounded-lg text-ink-muted hover:bg-status-red hover:text-status-redInk">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ))}
      <Button size="sm" variant="ghost" onClick={() => setRows([...list, { bucket: 30, title: "", deliverable: "", due_day: 14 }])}>
        <Plus className="h-3.5 w-3.5" /> Add milestone
      </Button>
      {err(draft.error ?? save.error ?? approve.error)}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!list.length || list.some((r) => r.title.trim().length < 3)} loading={save.isPending} onClick={() => save.mutate({ milestones: list }, { onSuccess: () => setRows(null) })}>
          Save draft
        </Button>
        <Button
          size="sm"
          disabled={!plan?.milestones.length || rows !== null}
          loading={approve.isPending}
          onClick={() => window.confirm(`Approve this plan? ${m.mentee_name.split(" ")[0]}'s 90 days start today.`) && approve.mutate(undefined)}
        >
          Approve plan
        </Button>
        {rows !== null && <span className="self-center text-xs text-ink-muted">Save your changes before approving.</span>}
      </div>
    </div>
  );
}

function MenteesTab({ aiEnabled }: { aiEnabled: boolean }) {
  const q = useQuery({ queryKey: ["mentor-portal", "mentees"], queryFn: () => api<Mentee[]>("/api/mentor-portal/mentees") });
  if (q.isLoading) return <div className="card h-40 animate-pulse" />;
  if (!q.data?.length) return <p className="card p-6 text-sm text-ink-soft">No mentees yet. When a matched mentee chooses you, they&apos;ll appear here.</p>;
  return (
    <div className="space-y-4">
      {q.data.map((m) => (
        <section key={m.move_id} className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-bold text-ink">
              {m.mentee_name} <span className="text-sm font-normal text-ink-muted">· {TIER_NAME[m.tier]}</span>
            </h2>
            <span className="text-xs text-ink-muted">{m.status === "active" ? `Week ${m.week} · day ${Math.min(90, m.day ?? 1)}` : m.status}</span>
          </div>
          <p className="text-sm text-ink-soft">{m.title}</p>
          <details className="mt-2">
            <summary className="cursor-pointer text-sm text-azure-ink">Full profile and diagnostic</summary>
            <BriefView b={m} />
          </details>
          <MentorNotes b={m} />
          <PlanEditor m={m} aiEnabled={aiEnabled} />
          {m.checkins.length > 0 && (
            <div className="mt-3 border-t border-line pt-3 text-sm">
              <p className="font-semibold text-ink">Recent check-ins</p>
              {m.checkins.map((c) => (
                <p key={c.id} className="mt-1 text-ink-soft">
                  <span className="text-ink">Week {c.week} · {c.mood}/5:</span> {c.progress} {c.blockers && <span className="text-status-redInk">Blocked: {c.blockers}</span>}
                </p>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ availability */
function AvailabilityTab() {
  const q = useQuery({ queryKey: ["mentor-portal", "slots"], queryFn: () => api<Slot[]>("/api/mentor-portal/slots") });
  const add = useM<{ starts_at: string[]; duration_min: number }, { added: number }>("POST", "/api/mentor-portal/slots");
  const del = useM<{ id: number }>("DELETE", (b) => `/api/mentor-portal/slots/${b.id}`);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("18:00");
  const [weeks, setWeeks] = useState(1);
  const [dur, setDur] = useState(45);
  const submit = () => {
    const base = new Date(`${date}T${time}`);
    const times = Array.from({ length: weeks }, (_, i) => new Date(base.getTime() + i * 7 * 86400000).toISOString());
    add.mutate({ starts_at: times, duration_min: dur });
  };
  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="text-base font-bold text-ink">Add available times</h2>
        <p className="text-sm text-ink-soft">Times are in your time zone. Mentees can book from 2 hours ahead.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-ink-soft">
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input mt-1 h-10" />
          </label>
          <label className="text-xs font-medium text-ink-soft">
            Time
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="input mt-1 h-10" />
          </label>
          <label className="text-xs font-medium text-ink-soft">
            Length
            <select value={dur} onChange={(e) => setDur(Number(e.target.value))} className="input mt-1 h-10">
              {[30, 45, 60].map((d) => (
                <option key={d} value={d}>
                  {d} min
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-ink-soft">
            Repeat weekly
            <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} className="input mt-1 h-10">
              {[1, 2, 4, 8].map((w) => (
                <option key={w} value={w}>
                  {w === 1 ? "Just once" : `${w} weeks`}
                </option>
              ))}
            </select>
          </label>
          <Button disabled={!date || !time} loading={add.isPending} onClick={submit}>
            Add
          </Button>
        </div>
        {err(add.error)}
        {add.isSuccess && <p className="mt-2 text-sm text-emerald-700">Added {add.data.added} time{add.data.added === 1 ? "" : "s"}.</p>}
      </section>
      <section className="card p-5">
        <h2 className="text-base font-bold text-ink">Your upcoming times</h2>
        {!q.data?.length ? (
          <p className="mt-2 text-sm text-ink-soft">No times yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {q.data.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-ink">
                  {when(s.starts_at)} · {s.duration_min} min
                </span>
                {s.booked ? (
                  <span className="rounded-full bg-status-green px-2 py-0.5 text-xs font-semibold text-status-greenInk">Booked</span>
                ) : (
                  <button aria-label="Remove time" onClick={() => del.mutate({ id: s.id })} className="rounded-lg p-1.5 text-ink-muted hover:bg-status-red hover:text-status-redInk">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ page */
export default function MentorPortal() {
  const me = useQuery({ queryKey: ["mentor-portal", "me"], queryFn: () => api<{ profile: Profile | null; ai_enabled: boolean }>("/api/mentor-portal/me") });
  const [tab, setTab] = useState<"sessions" | "mentees" | "availability" | "profile">("sessions");
  if (me.isLoading) return <div className="card mx-auto h-96 max-w-5xl animate-pulse" />;
  const p = me.data?.profile;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-ink">Mentor portal</h1>
        <p className="mt-1 text-sm text-ink-soft">Briefs before every session, notes after, and a 90-day plan you approve for each mentee.</p>
      </header>
      {!p ? (
        <ProfileForm mode="apply" />
      ) : p.status !== "active" ? (
        <>
          <p className="card p-5 text-sm text-ink-soft">
            {p.status === "applied"
              ? "Thanks for applying. Our team is reviewing your profile and will notify you when you're approved."
              : p.status === "paused"
                ? "Your mentor profile is paused, so new mentees can't book you. Contact the CareerOS team to resume."
                : "Your application wasn't approved this time. Contact the CareerOS team if you have questions."}
          </p>
          <ProfileForm mode="edit" initial={p} />
        </>
      ) : (
        <>
          <div className="flex gap-1 overflow-x-auto rounded-full bg-white p-1 shadow-card" role="tablist">
            {(["sessions", "mentees", "availability", "profile"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cn("rounded-full px-4 py-2 text-sm font-semibold capitalize", tab === t ? "bg-brand-gradient text-white" : "text-ink-soft hover:text-ink")}>
                {t}
              </button>
            ))}
          </div>
          {tab === "sessions" && <SessionsTab />}
          {tab === "mentees" && <MenteesTab aiEnabled={!!me.data?.ai_enabled} />}
          {tab === "availability" && <AvailabilityTab />}
          {tab === "profile" && <ProfileForm mode="edit" initial={p} />}
        </>
      )}
    </div>
  );
}
