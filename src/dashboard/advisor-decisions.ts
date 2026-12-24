import { createHash } from "node:crypto";

import { contentParts, isRecord, isString } from "../content-utils.ts";
import type { JsonValue, RecordValue } from "../content-utils.ts";
import { snapshotAdvisorUsage } from "../usage.ts";
import { GATE_DECISIONS } from "./types.ts";
import type {
  AdvisorData,
  AdvisorDecision,
  DecisionStatus,
  RecordedOutcome,
  SessionLog,
  SessionScan,
} from "./types.ts";

const MANUAL_FAILURE_PREFIX = "**Advisor consultation failed:**";

interface SessionCursor {
  calls: Map<string, RecordValue>;
  loopQuestion?: string;
  session: SessionLog;
  turnQuestion?: string;
}

interface AdvisorToolCall {
  args: RecordValue;
  details: RecordValue;
  failed: boolean;
  name: AdvisorToolName;
}

type AdvisorToolName = "ask_advisor" | "record_advisor_outcome";

const isAdvisorTool = (
  value: JsonValue | undefined
): value is AdvisorToolName =>
  value === "ask_advisor" || value === "record_advisor_outcome";

const text = (value: JsonValue | undefined) =>
  isString(value) && value ? value : undefined;

const record = (value: JsonValue | undefined): RecordValue =>
  isRecord(value) ? value : {};

const contentText = (content: JsonValue | undefined) =>
  contentParts(content)
    .map((part) => {
      if (isString(part)) {
        return part;
      }

      return isRecord(part) && isString(part.text) ? part.text : "";
    })
    .filter(Boolean)
    .join("\n");

const entryKey = (entry: RecordValue) =>
  isString(entry.id) && isString(entry.timestamp)
    ? `${entry.id}\0${entry.timestamp}`
    : undefined;

const baseDecision = (
  key: string,
  entry: RecordValue,
  details: RecordValue,
  { session }: SessionCursor
) => ({
  adviceId: text(details.adviceId),
  id: createHash("sha256").update(key).digest("hex").slice(0, 20),
  model: text(details.advisor),
  sessionId: session.id,
  sessionLabel: session.name ?? session.id.slice(0, 8),
  timestamp: String(entry.timestamp),
  usage: snapshotAdvisorUsage(details.usage),
});

const gateStatus = (details: RecordValue): DecisionStatus =>
  GATE_DECISIONS.find((value) => value === details.decision) ?? "failed";

const fromCustomMessage = (
  key: string,
  entry: RecordValue,
  cursor: SessionCursor
): AdvisorDecision | undefined => {
  const details = record(entry.details);
  const response = text(details.text) ?? contentText(entry.content);
  const base = baseDecision(key, entry, details, cursor);

  switch (entry.customType) {
    case "advisor-loop-result": {
      return {
        ...base,
        effect: text(details.effect),
        failure: text(details.failure),
        kind: "gate",
        question: cursor.loopQuestion,
        response,
        status: gateStatus(details),
        trigger: "repeated-tool-call",
      };
    }

    case "advisor-turn-gate-result": {
      return {
        ...base,
        kind: "consultation",
        question: cursor.turnQuestion,
        response,
        status: "advised",
        trigger: "turn-gate",
      };
    }

    case "advisor-manual-result": {
      return {
        ...base,
        kind: "consultation",
        question: text(details.question),
        response,
        status: response.startsWith(MANUAL_FAILURE_PREFIX)
          ? "failed"
          : "advised",
        trigger: "manual",
      };
    }

    default: {
      return undefined;
    }
  }
};

const toolCallsFrom = (
  message: RecordValue,
  cursor: SessionCursor
): AdvisorToolCall[] => {
  const details = record(message.details);

  if (isAdvisorTool(message.toolName)) {
    return [
      {
        args: cursor.calls.get(String(message.toolCallId)) ?? {},
        details,
        failed: message.isError === true,
        name: message.toolName,
      },
    ];
  }

  // OMP runs extension tools as bash commands and nests each result here.
  return contentParts(details.toolCommands).flatMap((command) =>
    isRecord(command) &&
    command.mode === "execute" &&
    isAdvisorTool(command.tool)
      ? [
          {
            args: record(command.args),
            details: record(command.inner),
            failed: command.exitCode !== 0,
            name: command.tool,
          },
        ]
      : []
  );
};

const fromConsultation = (
  key: string,
  entry: RecordValue,
  call: AdvisorToolCall,
  cursor: SessionCursor
): AdvisorDecision => {
  const { args, details, failed } = call;
  let status: DecisionStatus = "advised";

  if (failed) {
    status = "failed";
  } else if (record(details.jev).skipped === true) {
    status = "skipped";
  }

  return {
    ...baseDecision(key, entry, details, cursor),
    kind: "consultation",
    question: text(details.question) ?? text(args.question),
    response: text(details.text) ?? contentText(record(entry.message).content),
    status,
    trigger: "executor-requested",
  };
};

const outcomeFrom = (
  entry: RecordValue,
  { args, details }: AdvisorToolCall
): RecordedOutcome | undefined => {
  if (
    details.recorded !== true ||
    !isString(args.adviceId) ||
    !isString(args.adoption) ||
    !isString(args.validationStatus)
  ) {
    return undefined;
  }

  return {
    adoption: args.adoption,
    adviceId: args.adviceId,
    timestamp: String(entry.timestamp),
    validationStatus: args.validationStatus,
  };
};

const trackContext = (entry: RecordValue, cursor: SessionCursor) => {
  if (entry.customType === "advisor-loop-call") {
    cursor.loopQuestion = text(record(entry.details).question);
  } else if (entry.customType === "advisor-turn-gate-call") {
    cursor.turnQuestion = text(record(entry.details).question);
  }

  const message = record(entry.message);

  if (message.role !== "assistant") {
    return;
  }

  for (const part of contentParts(message.content)) {
    if (isRecord(part) && part.type === "toolCall" && isString(part.id)) {
      cursor.calls.set(part.id, record(part.arguments));
    }
  }
};

export const collectAdvisorData = (scan: SessionScan): AdvisorData => {
  const seen = new Set<string>();
  const decisions: AdvisorDecision[] = [];
  const outcomes = new Map<string, RecordedOutcome>();
  let malformedLines = 0;

  for (const session of scan.sessions) {
    const cursor: SessionCursor = { calls: new Map(), session };
    malformedLines += session.malformedLines;

    for (const entry of session.entries) {
      trackContext(entry, cursor);
      const key = entryKey(entry);

      // Forked sessions copy entries with their original id and timestamp.
      if (!key || seen.has(key)) {
        continue;
      }

      seen.add(key);
      const message = record(entry.message);

      if (entry.type === "custom_message") {
        const decision = fromCustomMessage(key, entry, cursor);

        if (decision) {
          decisions.push(decision);
        }
      } else if (message.role === "toolResult") {
        for (const [index, call] of toolCallsFrom(message, cursor).entries()) {
          if (call.name === "ask_advisor") {
            decisions.push(
              fromConsultation(`${key}\0${index}`, entry, call, cursor)
            );
          } else {
            const outcome = outcomeFrom(entry, call);

            if (outcome) {
              outcomes.set(outcome.adviceId, outcome);
            }
          }
        }
      }
    }
  }

  for (const decision of decisions) {
    if (decision.adviceId) {
      decision.outcome = outcomes.get(decision.adviceId);
    }
  }

  decisions.sort((left, right) =>
    right.timestamp.localeCompare(left.timestamp)
  );

  return {
    decisions,
    malformedLines,
    outcomes: [...outcomes.values()],
    sessionCount: scan.sessions.length,
    unreadableFiles: scan.unreadableFiles,
  };
};

export const advisorRevision = ({ decisions, outcomes }: AdvisorData) => {
  const hash = createHash("sha256");

  for (const { id } of decisions) {
    hash.update(id);
  }

  for (const { adviceId, timestamp } of outcomes) {
    hash.update(`${adviceId}\0${timestamp}`);
  }

  return hash.digest("hex").slice(0, 16);
};
