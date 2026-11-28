"use client";

import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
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

export default function AdminMentorship() {
  const me = useMe();
  const stats = useQuery({ queryKey: ["admin", "stats"], queryFn: () => api<Stats>("/api/admin/mentorship/stats"), enabled: !!me.data?.is_admin });
  const [tab, setTab] = useState<"requests" | "mentors" | "prices" | "access">("requests");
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
      {tab === "mentors" && <MentorsTab />}
      {tab === "prices" && <PricesTab />}
      {tab === "access" && <GrantTab />}
    </div>
  );
}
