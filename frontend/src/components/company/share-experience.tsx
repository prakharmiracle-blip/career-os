"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useShareExperience, type Outcome } from "@/lib/queries";
import { cn } from "@/lib/utils";

const OUTCOMES: { v: Outcome; l: string }[] = [
  { v: "offer", l: "Got an offer" },
  { v: "rejected", l: "Not selected" },
  { v: "pending", l: "Waiting to hear" },
  { v: "withdrew", l: "I withdrew" },
];

function ListInput({ label, items, setItems, placeholder, max }: { label: string; items: string[]; setItems: (v: string[]) => void; placeholder: string; max: number }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-ink-soft">{label}</legend>
      <ul className="space-y-2">
        {items.map((x, i) => (
          <li key={i} className="flex gap-2">
            <input
              value={x}
              onChange={(e) => setItems(items.map((y, k) => (k === i ? e.target.value : y)))}
              placeholder={placeholder}
              aria-label={`${label} ${i + 1}`}
              className="input h-10"
            />
            {items.length > 1 && (
              <button type="button" onClick={() => setItems(items.filter((_, k) => k !== i))} className="rounded-lg p-2 text-ink-muted hover:bg-canvas" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}>
                <X className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {items.length < max && (
        <button type="button" onClick={() => setItems([...items, ""])} className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-azure-ink hover:underline">
          <Plus className="h-3.5 w-3.5" /> Add another
        </button>
      )}
    </fieldset>
  );
}

function Scale({ label, value, set, low, high }: { label: string; value: number; set: (n: number) => void; low: string; high: string }) {
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium text-ink-soft">{label}</legend>
      <div className="flex gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => set(n)}
            aria-pressed={value === n}
            className={cn("h-9 w-9 rounded-lg border text-sm font-semibold", value === n ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white text-ink-soft")}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-ink-muted">
        1 = {low}, 5 = {high}
      </p>
    </fieldset>
  );
}

export function ShareExperience({ companyId, companyName }: { companyId: number; companyName: string }) {
  const share = useShareExperience(companyId);
  const [open, setOpen] = useState(false);
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [role, setRole] = useState("");
  const [when, setWhen] = useState(thisMonth);
  const [rounds, setRounds] = useState([""]);
  const [questions, setQuestions] = useState([""]);
  const [difficulty, setDifficulty] = useState(3);
  const [rating, setRating] = useState(3);
  const [outcome, setOutcome] = useState<Outcome>("pending");
  const [tips, setTips] = useState("");
  const [done, setDone] = useState(false);

  const reset = () => {
    setRole("");
    setWhen(thisMonth);
    setRounds([""]);
    setQuestions([""]);
    setDifficulty(3);
    setRating(3);
    setOutcome("pending");
    setTips("");
    setDone(false);
    share.reset();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <Button
        onClick={() => {
          reset();
          setOpen(true);
        }}
      >
        Share your interview
      </Button>
      <DialogContent
        title={`Share your ${companyName} interview`}
        description="Your name isn't shown. Describe the process and questions, not people. Don't share anything you agreed to keep confidential."
        className="max-h-[90vh] max-w-lg overflow-y-auto"
      >
        {done ? (
          <div className="text-center">
            <p className="font-semibold text-ink">Thanks for sharing</p>
            <p className="mt-1 text-sm text-ink-soft">Your experience is now on the company page. You can delete it there any time.</p>
            <Button className="mt-4" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              share.mutate(
                { role: role.trim(), interviewed_on: when, rounds, questions, difficulty, rating, outcome, tips },
                { onSuccess: () => setDone(true) },
              );
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="xp-role" className="mb-1 block text-xs font-medium text-ink-soft">
                  Role you interviewed for
                </label>
                <input id="xp-role" required minLength={2} value={role} onChange={(e) => setRole(e.target.value)} placeholder="Data Analyst" className="input h-10" />
              </div>
              <div>
                <label htmlFor="xp-when" className="mb-1 block text-xs font-medium text-ink-soft">
                  Month of interview
                </label>
                <input id="xp-when" type="month" required max={thisMonth} min="2015-01" value={when} onChange={(e) => setWhen(e.target.value)} className="input h-10" />
              </div>
            </div>
            <ListInput label="Rounds, in order" items={rounds} setItems={setRounds} placeholder="Online test, technical, HR…" max={8} />
            <ListInput label="Questions you were asked" items={questions} setItems={setQuestions} placeholder="Write a SQL query to…" max={12} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Scale label="Difficulty" value={difficulty} set={setDifficulty} low="easy" high="very hard" />
              <Scale label="How were you treated?" value={rating} set={setRating} low="poorly" high="very well" />
            </div>
            <fieldset>
              <legend className="mb-1 text-xs font-medium text-ink-soft">Outcome</legend>
              <div className="flex flex-wrap gap-2">
                {OUTCOMES.map((o) => (
                  <button
                    key={o.v}
                    type="button"
                    onClick={() => setOutcome(o.v)}
                    aria-pressed={outcome === o.v}
                    className={cn("rounded-full border px-3 py-1.5 text-sm", outcome === o.v ? "border-violet bg-violet-soft text-violet-ink" : "border-line bg-white text-ink-soft")}
                  >
                    {o.l}
                  </button>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="xp-tips" className="mb-1 block text-xs font-medium text-ink-soft">
                Tips for the next candidate (optional)
              </label>
              <textarea id="xp-tips" value={tips} onChange={(e) => setTips(e.target.value)} rows={3} maxLength={1500} className="input h-auto py-2.5 text-sm" />
            </div>
            {share.isError && (
              <p className="rounded-lg bg-status-red px-3 py-2 text-sm text-status-redInk" role="alert">
                {share.error.message}
              </p>
            )}
            <Button type="submit" className="w-full" loading={share.isPending}>
              Share experience
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
