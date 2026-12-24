import { DECISION_STATUSES, GATE_DECISIONS } from "./types.ts";
import type { AdvisorDecision, DecisionStatus } from "./types.ts";

const DAY_MS = 86_400_000;
const MAX_BUCKETS = 30;

export const FILTER_KEYS = ["session", "status", "trigger", "model"] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];

export type DecisionFilters = Partial<Record<FilterKey, string>>;

export interface TimeBucket {
  blocked: number;
  label: string;
  proceed: number;
  revise: number;
}

const filterValue = (decision: AdvisorDecision, key: FilterKey) => {
  if (key === "session") {
    return decision.sessionId;
  }

  return decision[key] ?? "unknown";
};

export const filterDecisions = (
  decisions: readonly AdvisorDecision[],
  filters: DecisionFilters
) =>
  decisions.filter((decision) =>
    FILTER_KEYS.every(
      (key) => !filters[key] || filterValue(decision, key) === filters[key]
    )
  );

export const filterOptions = (
  decisions: readonly AdvisorDecision[],
  key: FilterKey
) => {
  const options = new Map<string, string>();

  for (const decision of decisions) {
    const value = filterValue(decision, key);
    options.set(value, key === "session" ? decision.sessionLabel : value);
  }

  return [...options].map(([value, label]) => ({ label, value }));
};

export const countBy = (
  decisions: readonly AdvisorDecision[],
  value: (decision: AdvisorDecision) => string
) => {
  const counts = new Map<string, number>();

  for (const decision of decisions) {
    const key = value(decision);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return [...counts]
    .map(([label, count]) => ({ count, label }))
    .toSorted((left, right) => right.count - left.count);
};

export const statusCounts = (decisions: readonly AdvisorDecision[]) => {
  // SAFETY: DECISION_STATUSES enumerates every key in the returned record.
  const counts = Object.fromEntries(
    DECISION_STATUSES.map((status) => [status, 0])
  ) as Record<DecisionStatus, number>;

  for (const { status } of decisions) {
    counts[status] += 1;
  }

  return counts;
};

export const knownCost = (decisions: readonly AdvisorDecision[]) => {
  let calls = 0;
  let total = 0;

  for (const { usage } of decisions) {
    if (usage?.cost !== undefined) {
      calls += 1;
      total += usage.cost;
    }
  }

  return { calls, total };
};

interface GateTimeline {
  buckets: TimeBucket[];
  days: number;
}

const dayStart = (time: number) => Math.floor(time / DAY_MS) * DAY_MS;

/** Groups gate decisions into equal UTC spans, widening the span to fit the chart. */
export const gateTimeline = (
  decisions: readonly AdvisorDecision[]
): GateTimeline => {
  const gates = decisions.flatMap(({ status, timestamp }) => {
    const decision = GATE_DECISIONS.find((value) => value === status);
    const time = Date.parse(timestamp);

    return decision && Number.isFinite(time) ? [{ decision, time }] : [];
  });

  if (gates.length === 0) {
    return { buckets: [], days: 1 };
  }

  let earliest = Infinity;
  let latest = -Infinity;

  for (const { time } of gates) {
    earliest = Math.min(earliest, time);
    latest = Math.max(latest, time);
  }

  const first = dayStart(earliest);
  const last = dayStart(latest);

  const totalDays = (last - first) / DAY_MS + 1;
  const days = Math.ceil(totalDays / MAX_BUCKETS);

  const buckets = Array.from(
    { length: Math.ceil(totalDays / days) },
    (_value, index): TimeBucket => ({
      blocked: 0,
      label: new Date(first + index * days * DAY_MS).toISOString().slice(0, 10),
      proceed: 0,
      revise: 0,
    })
  );

  for (const { decision, time } of gates) {
    buckets[Math.floor((time - first) / (days * DAY_MS))][decision] += 1;
  }

  return { buckets, days };
};
