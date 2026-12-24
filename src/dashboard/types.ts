import type { RecordValue } from "../content-utils.ts";
import type { OutcomeStats } from "../outcome-stats.ts";
import type { AdvisorUsageSnapshot } from "../usage.ts";

export const GATE_DECISIONS = ["proceed", "revise", "blocked"] as const;

export const DECISION_STATUSES = [
  ...GATE_DECISIONS,
  "advised",
  "skipped",
  "failed",
] as const;

export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export interface SessionLog {
  entries: RecordValue[];
  id: string;
  malformedLines: number;
  name?: string;
  startedAt: string;
}

export interface SessionScan {
  sessions: SessionLog[];
  unreadableFiles: number;
}

export interface RecordedOutcome {
  adoption: string;
  adviceId: string;
  timestamp: string;
  validationStatus: string;
}

export interface AdvisorDecision {
  adviceId?: string;
  effect?: string;
  failure?: string;
  id: string;
  kind: "consultation" | "gate";
  model?: string;
  outcome?: RecordedOutcome;
  question?: string;
  response: string;
  sessionId: string;
  sessionLabel: string;
  status: DecisionStatus;
  timestamp: string;
  trigger: string;
  usage?: AdvisorUsageSnapshot;
}

export interface AdvisorData {
  decisions: AdvisorDecision[];
  malformedLines: number;
  outcomes: RecordedOutcome[];
  sessionCount: number;
  unreadableFiles: number;
}

export interface BenchmarkArm {
  catchRate?: number;
  falseAlarmRate?: number;
  name: string;
}

export interface BenchmarkResult {
  arms: BenchmarkArm[];
  generatedAt: string;
  live: boolean;
  status: string;
  warnings: string[];
}

export interface RecordedDecision {
  body: string;
  id: string;
  path: string;
  status?: string;
  title: string;
}

export interface ReleaseNotes {
  heading: string;
  sections: { items: string[]; name: string }[];
}

export interface ShippedCommit {
  date: string;
  hash: string;
  subject: string;
}

export interface ProjectData {
  commits: ShippedCommit[];
  records: RecordedDecision[];
  releases: ReleaseNotes[];
}

export interface DashboardSources {
  advisor: () => Promise<AdvisorData>;
  benchmark: () => Promise<BenchmarkResult[]>;
  ledger: () => Promise<OutcomeStats>;
  project: () => Promise<ProjectData>;
}
