"use client";

import { ArrowLeft, Info, Sparkles, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { HiringChart } from "@/components/company/hiring-chart";
import { ShareExperience } from "@/components/company/share-experience";
import { CompanyLogo } from "@/components/company-logo";
import { JobRow } from "@/components/job-card";
import { useCompany, useCompanyJobs, useCompanyOverview, useDeleteExperience, useExperiences, type Outcome } from "@/lib/queries";
import { cn } from "@/lib/utils";

const OUTCOME: Record<Outcome, { l: string; cls: string }> = {
  offer: { l: "Got an offer", cls: "bg-status-green text-status-greenInk" },
  rejected: { l: "Not selected", cls: "bg-status-red text-status-redInk" },
  pending: { l: "Waiting to hear", cls: "bg-status-amber text-status-amberInk" },
  withdrew: { l: "Withdrew", cls: "bg-canvas text-ink-soft" },
};

const month = (ym: string) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" });

function Card({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="text-base font-bold text-ink">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-ink-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Overview({ id, fallback }: { id: number; fallback: string }) {
  const ov = useCompanyOverview(id);
  if (ov.isLoading)
    return (
      <div className="space-y-2" role="status" aria-label="Loading overview">
        <div className="h-4 w-full animate-pulse rounded bg-canvas" />
        <div className="h-4 w-4/5 animate-pulse rounded bg-canvas" />
      </div>
    );
  const o = ov.data?.overview;
  if (ov.isError || !o) return <p className="text-sm leading-relaxed text-ink-soft">{fallback || "No overview yet."}</p>;
  if (!o.known) return <p className="text-sm text-ink-soft">We don&apos;t have a reliable public summary for this company yet. Interview experiences below come from CareerOS users.</p>;
  return (
    <div>
      <p className="max-w-[72ch] text-[15px] leading-relaxed text-ink">{o.summary}</p>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        {o.known_for.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink">Known for</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-soft">
              {o.known_for.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
        {o.interview_tips.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold text-ink">Preparing to interview</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-ink-soft">
              {o.interview_tips.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {o.common_roles.length > 0 && (
        <p className="mt-4 text-sm text-ink-soft">
          <span className="font-semibold text-ink">Often hires: </span>
          {o.common_roles.join(", ")}
        </p>
      )}
      <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-muted">
        <Sparkles className="h-3.5 w-3.5" aria-hidden /> AI-written from public information
        {ov.data?.generated_at && ` on ${new Date(ov.data.generated_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`}. It may be out of date; check the company&apos;s own site.
      </p>
    </div>
  );
}

function Experiences({ id }: { id: number }) {
  const [role, setRole] = useState("");
  const list = useExperiences(id, role);
  const del = useDeleteExperience(id);
  return (
    <div>
      <label htmlFor="xp-filter" className="sr-only">
        Filter by role
      </label>
      <input id="xp-filter" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Filter by role, e.g. Data Analyst" className="input h-10 max-w-xs" />
      {!list.data?.length ? (
        <p className="mt-4 rounded-xl bg-canvas px-4 py-5 text-center text-sm text-ink-soft">
          {role ? "No experiences for that role yet." : "No one has shared an interview here yet. Interviewed with them? Your experience helps the next candidate."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {list.data.map((e) => (
            <li key={e.id} className="rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[15px] font-semibold text-ink">{e.role}</p>
                  <p className="text-xs text-ink-muted">
                    Interviewed {month(e.interviewed_on)} <span aria-hidden>•</span> Difficulty {e.difficulty}/5 <span aria-hidden>•</span> Treated {e.rating}/5
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", OUTCOME[e.outcome].cls)}>{OUTCOME[e.outcome].l}</span>
                  {e.mine && (
                    <button onClick={() => del.mutate(e.id)} className="rounded-lg p-1.5 text-ink-muted hover:bg-status-red hover:text-status-redInk" aria-label="Delete my experience">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              {e.rounds.length > 0 && (
                <ol className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft" aria-label="Rounds">
                  {e.rounds.map((r, i) => (
                    <li key={i} className="flex items-center gap-1.5">
                      <span className="rounded-md bg-canvas px-2 py-1">
                        {i + 1}. {r}
                      </span>
                      {i < e.rounds.length - 1 && <span aria-hidden>→</span>}
                    </li>
                  ))}
                </ol>
              )}
              {e.questions.length > 0 && (
                <>
                  <p className="mt-3 text-xs font-semibold text-ink">Questions asked</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-ink-soft">
                    {e.questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </>
              )}
              {e.tips && <p className="mt-3 rounded-lg bg-violet-soft/60 px-3 py-2 text-sm text-ink">Tip: {e.tips}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-ink-muted">Shared by CareerOS users without their names. Experiences are personal and may not reflect every candidate&apos;s process.</p>
    </div>
  );
}

export default function CompanyPage() {
  const id = Number(useParams<{ id: string }>().id);
  const detail = useCompany(id);
  const jobs = useCompanyJobs(id);

  if (detail.isLoading) return <div className="card mx-auto h-96 max-w-6xl animate-pulse" />;
  if (detail.isError || !detail.data)
    return (
      <div className="card mx-auto max-w-lg p-10 text-center">
        <p className="font-semibold text-ink">This company isn&apos;t available</p>
        <Link href="/companies" className="mt-3 inline-block text-sm font-semibold text-azure-ink hover:underline">
          Back to Company Insights
        </Link>
      </div>
    );
  const d = detail.data;
  const s = d.experience_summary;
  const sampleNote = d.sample_data ? "From sample listings on CareerOS during the beta, not this company's real pay or hiring." : `From ${d.open_jobs} open listings on CareerOS.`;

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/companies" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-violet">
        <ArrowLeft className="h-4 w-4" /> Company Insights
      </Link>

      <header className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <CompanyLogo company={d.company} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-ink">{d.company.name}</h1>
          <p className="text-sm text-ink-soft">
            {[d.company.industry, `${d.open_jobs} open job${d.open_jobs === 1 ? "" : "s"}`, `${s.count} interview${s.count === 1 ? "" : "s"} shared`].filter(Boolean).join(" • ")}
          </p>
        </div>
        <ShareExperience companyId={d.company.id} companyName={d.company.name} />
      </header>

      {d.sample_data && (
        <p className="mt-4 flex gap-2 rounded-xl bg-status-amber px-4 py-3 text-sm text-status-amberInk">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          Salary and hiring figures here come from sample listings during the beta, so treat them as a preview of the feature, not real data about {d.company.name}.
        </p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <Card title="Overview">
            <Overview id={d.company.id} fallback={d.company.about} />
          </Card>

          <Card title="Interview experiences" note={s.count ? `${s.count} shared • average difficulty ${s.avg_difficulty}/5 • ${s.outcomes.offer} got an offer` : undefined}>
            <Experiences id={d.company.id} />
          </Card>

          <Card title={`Open roles (${d.open_jobs})`}>
            {jobs.data?.length ? (
              <div className="space-y-3">
                {jobs.data.slice(0, 6).map((j) => (
                  <JobRow key={j.id} job={j} />
                ))}
                {d.open_jobs > 6 && (
                  <Link href={`/jobs?q=${encodeURIComponent(d.company.name)}`} className="inline-block text-sm font-semibold text-azure-ink hover:underline">
                    See all {d.open_jobs} jobs
                  </Link>
                )}
              </div>
            ) : (
              <p className="text-sm text-ink-soft">No open roles listed right now.</p>
            )}
          </Card>
        </div>

        <aside className="space-y-5" aria-label="Pay and hiring">
          <Card title="Salary ranges by role" note={sampleNote}>
            {d.salaries.length ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink-muted">
                    <th className="pb-2 font-medium">Role</th>
                    <th className="pb-2 text-right font-medium">Range (LPA)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {d.salaries.map((r) => (
                    <tr key={r.role}>
                      <td className="py-2 pr-2 text-ink">
                        {r.role}
                        <span className="block text-[11px] text-ink-muted">
                          {r.listings} listing{r.listings === 1 ? "" : "s"}
                        </span>
                      </td>
                      <td className="py-2 text-right font-medium text-ink">
                        ₹ {r.min_lpa}–{r.max_lpa}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-ink-soft">No listings with a stated salary yet.</p>
            )}
          </Card>

          <Card title="New postings per week" note={d.sample_data ? "Sample listings, last 8 weeks" : "Last 8 weeks, listings on CareerOS"}>
            <HiringChart weeks={d.hiring_by_week} />
          </Card>

          {d.top_skills.length > 0 && (
            <Card title="Skills they ask for">
              <div className="flex flex-wrap gap-1.5">
                {d.top_skills.map((k) => (
                  <span key={k} className="pill">
                    {k}
                  </span>
                ))}
              </div>
              {Object.keys(d.work_modes).length > 0 && (
                <p className="mt-4 text-sm text-ink-soft">
                  <span className="font-semibold text-ink">Work mode: </span>
                  {Object.entries(d.work_modes)
                    .map(([m, n]) => `${m} ${n}`)
                    .join(", ")}
                </p>
              )}
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
