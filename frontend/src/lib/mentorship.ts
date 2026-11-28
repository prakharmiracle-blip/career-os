"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api";

export type Tier = "launchpad" | "accelerate" | "lead" | "boardroom";
export type MoveStatus = "draft" | "diagnosed" | "matched" | "active" | "completed" | "abandoned";

export interface Question {
  key: string;
  section: string;
  label: string;
  kind: "text" | "textarea" | "select" | "multi" | "number";
  options?: string[];
  placeholder?: string;
  required?: boolean;
}
export interface Diagnostic {
  readiness_score: number;
  summary: string;
  strengths: { title: string; evidence: string }[];
  gaps: { title: string; why: string }[];
  paths: { title: string; fit: number; months_to_ready: number; risk: string; first_actions: string[] }[];
  confidence_note: string;
}
export interface Slot {
  id: number;
  starts_at: string;
  duration_min: number;
  booked?: boolean;
}
export interface MentorCard {
  id: number;
  name: string;
  headline: string;
  bio: string;
  current_role: string;
  company: string;
  years_exp: number;
  domains: string[];
  skills: string[];
  transitions: string[];
  languages: string[];
  linkedin: string;
  next_slots?: Slot[];
}
export interface SessionT {
  id: number;
  move_id: string;
  starts_at: string;
  duration_min: number;
  meeting_url: string;
  goals: string;
  status: "booked" | "completed" | "cancelled" | "no_show";
  notes: { decisions: string; next_steps: string; private_note?: string } | null;
  rating: number | null;
  review: string;
  mentor_name: string;
}
export interface MilestoneT {
  id: number;
  bucket: 30 | 60 | 90;
  title: string;
  deliverable: string;
  due_day: number;
  due_date: string | null;
  done: boolean;
  done_at: string | null;
  proof_url: string;
  proof_note: string;
  verified: boolean;
}
export interface PlanT {
  id: number;
  status: "draft" | "approved";
  ai_drafted: boolean;
  approved_at: string | null;
  progress: number;
  milestones: MilestoneT[];
}
export interface CheckInT {
  id: number;
  week: number;
  mood: number;
  progress: string;
  blockers: string;
  created_at: string;
}
export interface MoveSummary {
  id: string;
  tier: Tier;
  status: MoveStatus;
  target_move: string;
  readiness_score: number | null;
  mentor_name: string | null;
  day: number | null;
  created_at: string;
}
export interface Move extends MoveSummary {
  answers: Record<string, string | string[]>;
  missing: string[];
  diagnostic: Diagnostic | null;
  diagnosed_at: string | null;
  next_free_diagnostic: string | null;
  chosen_path: number | null;
  mentor: MentorCard | null;
  week: number | null;
  started_at: string | null;
  plan: PlanT | { status: "draft" } | null;
  sessions: SessionT[];
  checkins: CheckInT[];
  checked_in_this_week: boolean;
}
export interface Access {
  plan_key: string;
  plan_name: string;
  sessions_left: number;
  expires_at: string;
}
export interface MOverview {
  features: { key: string; name: string; paid: boolean }[];
  access: Access | null;
  pending_request: { plan_key: string; plan_name: string; created_at: string } | null;
  moves: MoveSummary[];
  unread: number;
  ai_enabled: boolean;
}
export interface PlanCard {
  key: string;
  name: string;
  description: string;
  price_inr: number;
  duration_days: number;
  session_credits: number;
  includes: string[];
  badge: string;
  active: boolean;
  sort: number;
}
export type Matches =
  | { locked: true; matches: { rank: number; score: number; years_exp: number; teaser: string; reasons: string[] }[] }
  | { locked: false; chosen_mentor_id: number | null; matches: { rank: number; score: number; reasons: string[]; mentor: MentorCard }[] };
export interface NotificationT {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string;
  read: boolean;
  created_at: string;
}

export const TIER_NAME: Record<Tier, string> = { launchpad: "Launchpad", accelerate: "Accelerate", lead: "Lead", boardroom: "Boardroom" };
export const inr = (n: number) => "₹" + n.toLocaleString("en-IN");
export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const isPlan = (p: Move["plan"]): p is PlanT => !!p && "milestones" in p;

const K = {
  overview: ["mentorship", "overview"] as const,
  move: (id: string) => ["mentorship", "move", id] as const,
};

export function useMOverview() {
  return useQuery({ queryKey: K.overview, queryFn: () => api<MOverview>("/api/mentorship/overview") });
}
export function useQuestions(tier: Tier) {
  return useQuery({
    queryKey: ["mentorship", "questions", tier],
    queryFn: () => api<{ questions: Question[]; sections: Record<string, string> }>(`/api/mentorship/questions?tier=${tier}`),
    staleTime: Infinity,
  });
}
export function useMove(id: string) {
  return useQuery({ queryKey: K.move(id), queryFn: () => api<Move>(`/api/mentorship/moves/${id}`) });
}
export function useMatches(id: string, enabled: boolean) {
  return useQuery({ queryKey: ["mentorship", "matches", id], queryFn: () => api<Matches>(`/api/mentorship/moves/${id}/matches`), enabled });
}
export function usePlans() {
  return useQuery({ queryKey: ["mentorship", "plans"], queryFn: () => api<PlanCard[]>("/api/mentorship/plans") });
}
export function useNotifications() {
  return useQuery({ queryKey: ["notifications"], queryFn: () => api<NotificationT[]>("/api/mentorship/notifications"), refetchInterval: 120_000 });
}

/** POST/PATCH/PUT/DELETE helper that refreshes everything mentorship-related afterwards. */
export function useM<TBody = unknown, TOut = unknown>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string | ((b: TBody) => string)) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TBody) => api<TOut>(typeof path === "function" ? path(body) : path, { method, json: method === "DELETE" ? undefined : body ?? {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mentorship"] });
      qc.invalidateQueries({ queryKey: ["mentor-portal"] });
      qc.invalidateQueries({ queryKey: ["admin"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}
