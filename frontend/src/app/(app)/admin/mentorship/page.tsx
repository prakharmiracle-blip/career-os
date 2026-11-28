"use client";

import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { inr, TIER_NAME, useM, type PlanCard, type Tier } from "@/lib/mentorship";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

interface Req {
  id: number;
  status: string;
  name: string;
  email: string;
  phone: string;
  note: string;
  plan_key: string;
  plan_name: string;
  price_inr: number;
  created_at: string;
  decided_by: string;
}
interface MentorRow {
  id: number;
  status: string;
  name: string;
  email: string;
  headline: string;
  years_exp: number;
  transitions: string[];
  tiers: Tier[];
  linkedin: string;
  created_at: string;
}
interface Stats {
  moves: Record<string, number>;
  diagnosed: number;
  pending_requests: number;
  active_unlocks: number;
  mentors: Record<string, number>;
  sessions: Record<string, number>;
  avg_rating: number | null;
}
const err = (e: Error | null) =>
  e && (
    <p className="mt-2 rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
      {e.message}
    </p>
  );
const date = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function RequestsTab() {
  const [status, setStatus] = useState("pending");
  const q = useQuery({ queryKey: ["admin", "requests", status], queryFn: () => api<Req[]>(`/api/admin/mentorship/requests?status=${status}`) });
  const decide = useM<{ id: number; approve: boolean; note: string }>("POST", (b) => `/api/admin/mentorship/requests/${b.id}`);
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-ink">Unlock requests</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter" className="h-9 rounded-full border border-line bg-white px-3 text-sm">
          {["pending", "approved", "declined", "all"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <p className="mt-1 flex gap-1.5 text-xs text-ink-muted">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Confirm payment with the user outside CareerOS first. Approving unlocks the plan immediately and notifies them.
      </p>
      {!q.data?.length ? (
        <p className="mt-4 text-sm text-ink-soft">Nothing here.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {q.data.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">
                  {r.name} <span className="font-normal text-ink-muted">· {r.email}{r.phone && ` · ${r.phone}`}</span>
                </p>
                <p className="text-ink-soft">
                  {r.plan_name} ({inr(r.price_inr)}) · {date(r.created_at)}
                  {r.note && ` · “${r.note}”`}
                </p>
              </div>
              {r.status === "pending" ? (
                <div className="flex gap-2">
                  <Button size="sm" loading={decide.isPending && decide.variables?.id === r.id && decide.variables.approve} onClick={() => window.confirm(`Approve ${r.plan_name} for ${r.name}? Only do this once payment is confirmed.`) && decide.mutate({ id: r.id, approve: true, note: "" })}>
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const note = window.prompt("Message to the user (optional)") ?? null;
                      if (note !== null) decide.mutate({ id: r.id, approve: false, note });
                    }}
                  >
                    Decline
                  </Button>
                </div>
              ) : (
                <span className="text-xs text-ink-muted">
                  {r.status} by {r.decided_by}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {err(decide.error)}
    </section>
  );
}

function MentorsTab() {
  const [status, setStatus] = useState("applied");
  const q = useQuery({ queryKey: ["admin", "mentors", status], queryFn: () => api<MentorRow[]>(`/api/admin/mentorship/mentors?status=${status}`) });
  const set = useM<{ id: number; status: string }>("POST", (b) => `/api/admin/mentorship/mentors/${b.id}/status`);
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-ink">Mentors</h2>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter" className="h-9 rounded-full border border-line bg-white px-3 text-sm">
          {["applied", "active", "paused", "rejected", "all"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {!q.data?.length ? (
        <p className="mt-4 text-sm text-ink-soft">Nothing here.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {q.data.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">
                  {m.name} <span className="font-normal text-ink-muted">· {m.email} · {m.years_exp} yrs · {m.status}</span>
                </p>
                <p className="text-ink-soft">{m.headline}</p>
                <p className="text-xs text-ink-muted">
                  {m.tiers.map((t) => TIER_NAME[t]).join(", ")} {m.transitions.length > 0 && `· ${m.transitions.join("; ")}`}{" "}
                  {m.linkedin && (
                    <a href={m.linkedin} target="_blank" rel="noreferrer" className="text-azure-ink hover:underline">
                      LinkedIn
                    </a>
                  )}
                </p>
              </div>
              <div className="flex gap-2">
                {m.status !== "active" && (
                  <Button size="sm" onClick={() => set.mutate({ id: m.id, status: "active" })}>
                    Approve
                  </Button>
                )}
                {m.status === "active" && (
                  <Button size="sm" variant="outline" onClick={() => set.mutate({ id: m.id, status: "paused" })}>
                    Pause
                  </Button>
                )}
                {m.status === "applied" && (
                  <Button size="sm" variant="ghost" onClick={() => set.mutate({ id: m.id, status: "rejected" })}>
                    Reject
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {err(set.error)}
    </section>
  );
}

function PlanEditor({ p }: { p: PlanCard }) {
  const [f, setF] = useState({ ...p, includes: p.includes.join("\n") });
  const save = useM("PUT", `/api/admin/mentorship/plans/${p.key}`);
  const num = (k: "price_inr" | "duration_days" | "session_credits" | "sort", label: string) => (
    <label className="text-xs font-medium text-ink-soft">
      {label}
      <input type="number" min={0} value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} className="input mt-1 h-9" />
    </label>
  );
  return (
    <form
      className="rounded-xl border border-line p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ ...f, includes: f.includes.split("\n") });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs font-medium text-ink-soft">
          Name
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="input mt-1 h-9" />
        </label>
        <label className="text-xs font-medium text-ink-soft">
          Badge
          <input value={f.badge} onChange={(e) => setF({ ...f, badge: e.target.value })} placeholder="Most chosen" className="input mt-1 h-9" />
        </label>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {num("price_inr", "Price (₹)")}
        {num("session_credits", "Sessions")}
        {num("duration_days", "Valid (days)")}
        {num("sort", "Order")}
      </div>
      <label className="mt-2 block text-xs font-medium text-ink-soft">
        Description
        <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="input mt-1 h-9" />
      </label>
      <label className="mt-2 block text-xs font-medium text-ink-soft">
        What&apos;s included (one per line)
        <textarea rows={4} value={f.includes} onChange={(e) => setF({ ...f, includes: e.target.value })} className="input mt-1 h-auto py-2 text-sm" />
      </label>
      <label className="mt-2 flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Shown to users
      </label>
      {err(save.error)}
      <Button type="submit" size="sm" className="mt-3" loading={save.isPending}>
        Save {p.name}
      </Button>
      {save.isSuccess && <span className="ml-2 text-xs text-emerald-700">Saved. Applies to new unlocks only.</span>}
    </form>
  );
}

function PricesTab() {
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: () => api<PlanCard[]>("/api/admin/mentorship/plans") });
  const feats = useQuery({ queryKey: ["admin", "features"], queryFn: () => api<{ key: string; name: string; paid: boolean }[]>("/api/admin/mentorship/features") });
  const toggle = useM<{ key: string; paid: boolean }>("PUT", (b) => `/api/admin/mentorship/features/${b.key}`);
  return (
    <div className="space-y-4">
      <section className="card p-5">
        <h2 className="text-base font-bold text-ink">Free or paid, step by step</h2>
        <p className="text-sm text-ink-soft">Users can use free steps without unlocking a plan.</p>
        <ul className="mt-3 divide-y divide-line">
          {feats.data?.map((f) => (
            <li key={f.key} className="flex items-center justify-between py-2 text-sm">
              <span className="text-ink">{f.name}</span>
              <div className="flex rounded-full bg-canvas p-0.5" role="radiogroup" aria-label={f.name}>
                {[false, true].map((paid) => (
                  <button
                    key={String(paid)}
                    role="radio"
                    aria-checked={f.paid === paid}
                    onClick={() => f.paid !== paid && toggle.mutate({ key: f.key, paid })}
                    className={cn("rounded-full px-3 py-1 text-xs font-semibold", f.paid === paid ? (paid ? "bg-violet text-white" : "bg-emerald-600 text-white") : "text-ink-soft")}
                  >
                    {paid ? "Paid" : "Free"}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="card space-y-3 p-5">
        <h2 className="text-base font-bold text-ink">Plans and prices</h2>
        {plans.data?.map((p) => <PlanEditor key={p.key} p={p} />)}
      </section>
    </div>
  );
}

function GrantTab() {
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: () => api<PlanCard[]>("/api/admin/mentorship/plans") });
  const [f, setF] = useState({ email: "", plan_key: "", note: "" });
  const grant = useM<typeof f, { user: string; plan: string; expires_at: string }>("POST", "/api/admin/mentorship/grant");
  const nudges = useM<undefined, { sent: number }>("POST", "/api/admin/mentorship/nudges/run");
  return (
    <div className="space-y-4">
      <form
        className="card space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          grant.mutate(f);
        }}
      >
        <h2 className="text-base font-bold text-ink">Give access directly</h2>
        <p className="text-sm text-ink-soft">For partners, scholarships, testers, or payments taken offline without a request.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <input required type="email" aria-label="User email" placeholder="user@email.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className="input h-10" />
          <select required aria-label="Plan" value={f.plan_key} onChange={(e) => setF({ ...f, plan_key: e.target.value })} className="input h-10">
            <option value="">Choose plan…</option>
            {plans.data?.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
          <input aria-label="Note" placeholder="Reason (optional)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className="input h-10" />
        </div>
        {err(grant.error)}
        {grant.isSuccess && (
          <p className="text-sm text-emerald-700">
            {grant.data.plan} given to {grant.data.user} until {date(grant.data.expires_at)}.
          </p>
        )}
        <Button type="submit" loading={grant.isPending}>
          Give access
        </Button>
      </form>
      <section className="card p-5">
        <h2 className="text-base font-bold text-ink">Reminders</h2>
        <p className="text-sm text-ink-soft">Reminders go out automatically every hour between 9 AM and 9 PM IST. Run them now to test.</p>
        <Button variant="outline" className="mt-3" loading={nudges.isPending} onClick={() => nudges.mutate(undefined)}>
          Send due reminders now
        </Button>
        {nudges.isSuccess && <p className="mt-2 text-sm text-ink-soft">{nudges.data.sent} new reminder{nudges.data.sent === 1 ? "" : "s"} sent.</p>}
      </section>
    </div>
  );
}

interface Lead {
  id: string;
  name: string;
  email: string;
  phone: string;
  contact_ok: boolean;
  role_type: string;
  signed_up: string;
  sign_in: string;
  target_role: string;
  location: string;
  is_mentor: boolean;
  track: string;
  stage: string;
  target_move: string;
  designation: string;
  experience_years: string;
  current_ctc: string;
  expected_ctc: string;
  notice_period: string;
  readiness: number | null;
  request: string;
  unlocked_plan: string;
}
const SEGMENTS = [
  ["all", "Everyone"],
  ["contact_ok", "OK to contact"],
  ["with_phone", "Has mobile"],
  ["no_mentoring", "Not started mentoring"],
  ["started", "Started mentoring"],
  ["diagnosed", "Diagnostic done"],
  ["requested", "Requested a plan"],
  ["unlocked", "Unlocked"],
] as const;

interface LeadDetail {
  name: string;
  email: string;
  phone: string;
  contact_ok: boolean;
  role_type: string;
  signed_up: string;
  sign_in: string;
  skills: string[];
  resume: { filename: string; uploaded_at: string; skills: string[] } | null;
  access: { plan_key: string; sessions_left: number; expires_at: string } | null;
  requests: { plan_name: string; status: string; created_at: string; phone: string; note: string }[];
  sections: Record<string, string>;
  moves: {
    id: string;
    stage: string;
    track: string;
    title: string;
    created_at: string;
    answers: { section: string; key: string; label: string; value: string }[];
    diagnostic: { readiness_score: number; summary: string; gaps: { title: string }[]; strengths: { title: string }[]; paths: string[] } | null;
    chosen_path: number | null;
    mentor: string | null;
    mentor_notes: Record<string, string>;
  }[];
}
const NOTE_LABELS: Record<string, string> = {
  assessment: "Mentor's assessment",
  concerns: "Candidate's main concerns",
  challenges: "Major career challenges",
  insights: "Additional insights",
  direction: "Recommended primary direction",
};

function LeadDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: ["admin", "lead", id], queryFn: () => api<LeadDetail>(`/api/admin/mentorship/leads/${id}`) });
  const d = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={d?.name ?? "Lead"} description={d ? `${d.email}${d.phone ? ` · ${d.phone}` : ""} · ${d.role_type} · joined ${date(d.signed_up)}` : undefined} className="max-h-[88vh] max-w-3xl overflow-y-auto">
        {!d ? (
          <div className="h-40 animate-pulse rounded-xl bg-canvas" />
        ) : (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap gap-2">
              {d.phone && (
                <a href={`tel:${d.phone}`} className="rounded-full bg-azure px-3 py-1.5 text-xs font-semibold text-white">
                  Call
                </a>
              )}
              {d.phone && d.contact_ok && (
                <a href={`https://wa.me/${d.phone.replace("+", "")}`} target="_blank" rel="noreferrer" className="rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                  WhatsApp
                </a>
              )}
              {!d.contact_ok && <span className="rounded-full bg-canvas px-3 py-1.5 text-xs text-ink-soft">No marketing consent: contact about their own sessions only</span>}
              {d.access && <span className="rounded-full bg-status-green px-3 py-1.5 text-xs font-semibold text-status-greenInk">Unlocked: {d.access.plan_key}</span>}
            </div>
            {d.resume && (
              <p className="text-ink-soft">
                <span className="font-medium text-ink">Resume:</span> {d.resume.filename} (uploaded {date(d.resume.uploaded_at)}) {d.resume.skills.length > 0 && `· ${d.resume.skills.slice(0, 12).join(", ")}`}
              </p>
            )}
            {d.requests.map((r, i) => (
              <p key={i} className="text-ink-soft">
                <span className="font-medium text-ink">Plan request:</span> {r.plan_name} ({r.status}) on {date(r.created_at)}
                {r.note && ` · “${r.note}”`}
              </p>
            ))}
            {d.moves.length === 0 && <p className="text-ink-soft">Hasn&apos;t started Mentoring yet.</p>}
            {d.moves.map((m) => (
              <section key={m.id} className="rounded-xl border border-line p-4">
                <p className="text-base font-bold text-ink">
                  {m.title || "Career move"} <span className="text-sm font-normal text-ink-muted">· {m.track} · {m.stage} · {date(m.created_at)}</span>
                </p>
                {m.diagnostic && (
                  <div className="mt-2 rounded-lg bg-canvas p-3">
                    <p>
                      <span className="font-semibold text-ink">AI readiness {m.diagnostic.readiness_score}/100.</span> <span className="text-ink-soft">{m.diagnostic.summary}</span>
                    </p>
                    <p className="mt-1 text-ink-soft">
                      <span className="font-medium text-ink">Gaps:</span> {m.diagnostic.gaps.map((g) => g.title).join(", ")}
                    </p>
                    <p className="mt-1 text-ink-soft">
                      <span className="font-medium text-ink">Paths:</span> {m.diagnostic.paths.map((p, i) => (i === m.chosen_path ? `${p} (chosen)` : p)).join(" · ")}
                    </p>
                  </div>
                )}
                {[...new Set(m.answers.map((a) => a.section))].map((sec) => (
                  <dl key={sec} className="mt-3 space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-violet-ink">{d.sections[sec] ?? "Earlier answers"}</p>
                    {m.answers
                      .filter((a) => a.section === sec)
                      .map((a) => (
                        <div key={a.key}>
                          <dt className="inline font-medium text-ink">{a.label}: </dt>
                          <dd className="inline whitespace-pre-line text-ink-soft">{a.value}</dd>
                        </div>
                      ))}
                  </dl>
                ))}
                {Object.values(m.mentor_notes).some(Boolean) && (
                  <dl className="mt-3 space-y-1 rounded-lg bg-violet-soft/50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-violet-ink">F. Mentor&apos;s notes {m.mentor && `· ${m.mentor}`}</p>
                    {Object.entries(m.mentor_notes)
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <div key={k}>
                          <dt className="inline font-medium text-ink">{NOTE_LABELS[k] ?? k}: </dt>
                          <dd className="inline whitespace-pre-line text-ink-soft">{v}</dd>
                        </div>
                      ))}
                  </dl>
                )}
              </section>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function LeadsTab() {
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [f, setF] = useState({ q: "", segment: "all", role: "", days: "0" });
  const qs = new URLSearchParams(f).toString();
  const q = useQuery({ queryKey: ["admin", "leads", qs], queryFn: () => api<{ total: number; rows: Lead[] }>(`/api/admin/mentorship/leads?${qs}`) });
  const [downloading, setDownloading] = useState(false);
  const [dlError, setDlError] = useState<string | null>(null);
  const download = async () => {
    setDownloading(true);
    setDlError(null);
    try {
      const res = await fetch(`/api/admin/mentorship/leads.csv?${qs}`, { credentials: "include" });
      if (!res.ok) throw new Error("Couldn't export. Refresh and try again.");
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: `careeros-leads-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setDlError((e as Error).message);
    } finally {
      setDownloading(false);
    }
  };
  const sel = "h-9 rounded-full border border-line bg-white px-3 text-sm";
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-ink">Students & leads {q.data && <span className="font-normal text-ink-muted">· {q.data.total}</span>}</h2>
        <Button size="sm" variant="outline" loading={downloading} onClick={download}>
          Export CSV
        </Button>
      </div>
      <p className="mt-1 text-xs text-ink-muted">Click a name for their full profile, diagnostic and mentor notes. Only call or WhatsApp people marked “OK to contact”. Others gave their number only so mentors can reach them about their own sessions.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setF({ ...f, q: draft });
          }}
        >
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Name, email or mobile" aria-label="Search" className="input h-9 w-56 text-sm" />
        </form>
        <select aria-label="Segment" value={f.segment} onChange={(e) => setF({ ...f, segment: e.target.value })} className={sel}>
          {SEGMENTS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label="Career stage" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} className={sel}>
          <option value="">All stages</option>
          <option value="student">Students</option>
          <option value="fresher">Freshers</option>
          <option value="experienced">Experienced</option>
        </select>
        <select aria-label="Joined" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} className={sel}>
          <option value="0">Any time</option>
          <option value="1">Last 24 hours</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
      </div>
      {err(dlError ? new Error(dlError) : null)}
      {q.isLoading ? (
        <div className="mt-4 h-40 animate-pulse rounded-xl bg-canvas" />
      ) : !q.data?.rows.length ? (
        <p className="mt-4 text-sm text-ink-soft">No one matches these filters.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="text-xs text-ink-muted">
              <tr>
                <th className="pb-2 font-medium">Name</th>
                <th className="pb-2 font-medium">Contact</th>
                <th className="pb-2 font-medium">Stage</th>
                <th className="pb-2 font-medium">Mentoring</th>
                <th className="pb-2 font-medium">Plan</th>
                <th className="pb-2 font-medium">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line align-top">
              {q.data.rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3">
                    <button onClick={() => setOpenId(r.id)} className="text-left font-medium text-azure-ink hover:underline">
                      {r.name}
                    </button>
                    {r.is_mentor && <span className="ml-1.5 rounded bg-violet-soft px-1.5 text-[10px] font-semibold text-violet-ink">MENTOR</span>}
                    <p className="text-xs text-ink-muted">
                      {[r.designation, r.experience_years && `${r.experience_years} yrs`, r.location, r.notice_period && `notice ${r.notice_period}`].filter(Boolean).join(" · ")}
                    </p>
                    {(r.current_ctc || r.expected_ctc) && (
                      <p className="text-xs text-ink-muted">
                        CTC {r.current_ctc || "?"} → expects {r.expected_ctc || "?"}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <p className="text-ink">{r.email}</p>
                    {r.phone ? (
                      <p className="flex flex-wrap items-center gap-1.5 text-xs">
                        <a href={`tel:${r.phone}`} className="text-azure-ink hover:underline">
                          {r.phone}
                        </a>
                        {r.contact_ok ? (
                          <a href={`https://wa.me/${r.phone.replace("+", "")}`} target="_blank" rel="noreferrer" className="text-emerald-700 hover:underline">
                            WhatsApp
                          </a>
                        ) : (
                          <span className="text-ink-muted">· no marketing consent</span>
                        )}
                      </p>
                    ) : (
                      <p className="text-xs text-ink-muted">No mobile</p>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 capitalize text-ink-soft">{r.role_type}</td>
                  <td className="py-2.5 pr-3">
                    <p className="text-ink">
                      {r.stage}
                      {r.readiness != null && <span className="text-ink-muted"> · {r.readiness}/100</span>}
                    </p>
                    {r.target_move && <p className="max-w-[260px] truncate text-xs text-ink-muted" title={r.target_move}>{r.track}: {r.target_move}</p>}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-ink-soft">{r.unlocked_plan ? <span className="font-semibold text-emerald-700">Unlocked</span> : r.request || "—"}</td>
                  <td className="py-2.5 text-xs text-ink-muted">
                    {date(r.signed_up)} · {r.sign_in}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {openId && <LeadDialog id={openId} onClose={() => setOpenId(null)} />}
          {q.data.total > q.data.rows.length && <p className="mt-2 text-xs text-ink-muted">Showing the newest {q.data.rows.length}. Export CSV for all {q.data.total}.</p>}
        </div>
      )}
    </section>
  );
}

export default function AdminMentorship() {
  const me = useMe();
  const stats = useQuery({ queryKey: ["admin", "stats"], queryFn: () => api<Stats>("/api/admin/mentorship/stats"), enabled: !!me.data?.is_admin });
  const [tab, setTab] = useState<"requests" | "leads" | "mentors" | "prices" | "access">("requests");
  if (me.isLoading) return <div className="card mx-auto h-96 max-w-5xl animate-pulse" />;
  if (!me.data?.is_admin) return <p className="card mx-auto max-w-lg p-8 text-center text-sm text-ink-soft">This page is for CareerOS admins.</p>;
  const s = stats.data;
  const sum = (o?: Record<string, number>) => Object.values(o ?? {}).reduce((a, b) => a + b, 0);
  const tiles = s
    ? [
        ["Career moves", sum(s.moves)],
        ["Diagnostics run", s.diagnosed],
        ["Requests waiting", s.pending_requests],
        ["Active unlocks", s.active_unlocks],
        ["Active mentors", s.mentors.active ?? 0],
        ["Sessions done", s.sessions.completed ?? 0],
        ["Avg session rating", s.avg_rating ?? "—"],
      ]
    : [];
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-ink">Admin: Mentorship</h1>
      </header>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map(([k, v]) => (
          <div key={k} className="card px-3 py-3">
            <dt className="text-[11px] text-ink-muted">{k}</dt>
            <dd className="text-xl font-bold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-1 overflow-x-auto rounded-full bg-white p-1 shadow-card" role="tablist">
        {(
          [
            ["requests", "Unlock requests"],
            ["leads", "Students & leads"],
            ["mentors", "Mentors"],
            ["prices", "Prices & free steps"],
            ["access", "Give access"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold", tab === k ? "bg-brand-gradient text-white" : "text-ink-soft hover:text-ink")}>
            {l}
          </button>
        ))}
      </div>
      {tab === "requests" && <RequestsTab />}
      {tab === "leads" && <LeadsTab />}
      {tab === "mentors" && <MentorsTab />}
      {tab === "prices" && <PricesTab />}
      {tab === "access" && <GrantTab />}
    </div>
  );
}
