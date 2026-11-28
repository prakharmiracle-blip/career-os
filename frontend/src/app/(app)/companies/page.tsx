"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { CompanyLogo } from "@/components/company-logo";
import { useCompanies, useIndustries } from "@/lib/queries";

export default function CompaniesPage() {
  const [draft, setDraft] = useState("");
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("");
  const [sort, setSort] = useState("jobs");
  const list = useCompanies({ q, industry, sort });
  const industries = useIndustries();

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-bold text-ink">Company Insights</h1>
      <p className="mt-1 text-sm text-ink-soft">Salaries and hiring from listings on CareerOS, and interview experiences shared by job seekers like you.</p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <form
          role="search"
          className="relative min-w-[240px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setQ(draft.trim());
          }}
        >
          <label htmlFor="co-q" className="sr-only">
            Search companies
          </label>
          <input id="co-q" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Search companies..." className="input h-11 rounded-full pl-5 pr-12" />
          <button type="submit" aria-label="Search" className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-brand-gradient text-white">
            <Search className="h-4 w-4" />
          </button>
        </form>
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          Industry
          <select value={industry} onChange={(e) => setIndustry(e.target.value)} className="h-10 rounded-full border border-line bg-white px-3 text-sm text-ink">
            <option value="">All</option>
            {industries.data?.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-10 rounded-full border border-line bg-white px-3 text-sm text-ink">
            <option value="jobs">Most open jobs</option>
            <option value="experiences">Most interview experiences</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>

      <div className="mt-6">
        {list.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="card h-32 animate-pulse" />
            ))}
          </div>
        ) : !list.data?.length ? (
          <div className="card p-10 text-center">
            <p className="font-semibold text-ink">No companies match</p>
            <p className="mt-1 text-sm text-ink-soft">Try another name or clear the industry filter.</p>
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.map((c) => (
              <li key={c.id} className="card relative p-5 transition hover:border-violet/30">
                <div className="flex items-center gap-3.5">
                  <CompanyLogo company={c} />
                  <div className="min-w-0">
                    <h2 className="truncate text-[15px] font-semibold text-ink">
                      <Link href={`/companies/${c.id}`} className="after:absolute after:inset-0 after:rounded-card">
                        {c.name}
                      </Link>
                    </h2>
                    <p className="text-sm text-ink-soft">{c.industry || "Industry not listed"}</p>
                  </div>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-tile-blue px-2 py-2">
                    <dt className="text-[11px] text-ink-soft">Open jobs</dt>
                    <dd className="text-base font-bold text-tile-blueInk">{c.open_jobs}</dd>
                  </div>
                  <div className="rounded-lg bg-tile-lav px-2 py-2">
                    <dt className="text-[11px] text-ink-soft">Interviews shared</dt>
                    <dd className="text-base font-bold text-tile-lavInk">{c.experiences}</dd>
                  </div>
                  <div className="rounded-lg bg-tile-amber px-2 py-2">
                    <dt className="text-[11px] text-ink-soft">Difficulty</dt>
                    <dd className="text-base font-bold text-tile-amberInk">{c.avg_difficulty != null ? `${c.avg_difficulty}/5` : "—"}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
