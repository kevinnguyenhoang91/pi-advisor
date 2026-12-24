import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RecordValue } from "../src/content-utils.ts";
import {
  advisorRevision,
  collectAdvisorData,
} from "../src/dashboard/advisor-decisions.ts";
import { parseBenchmarkReport } from "../src/dashboard/benchmark-decisions.ts";
import {
  filterDecisions,
  gateTimeline,
  knownCost,
} from "../src/dashboard/decision-stats.ts";
import {
  parseChangelog,
  parseRecordedDecision,
  shippedCommits,
} from "../src/dashboard/project-decisions.ts";
import { createSessionReader } from "../src/dashboard/session-reader.ts";
import { collectCommitSubjects } from "../src/git.ts";
import {
  assistantCall,
  customMessage,
  sessionHeader,
  toolResult,
  writeSession,
} from "./helpers/dashboard-session.ts";

const directories: string[] = [];

const project = () => {
  const root = mkdtempSync(join(tmpdir(), "advisor-dashboard-"));
  directories.push(root);
  const cwd = join(root, "project");
  const sessions = join(root, "sessions");
  mkdirSync(cwd);
  mkdirSync(sessions);

  return { cwd, sessions };
};

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { force: true, recursive: true });
  }
});

const load = async ({ cwd, sessions }: { cwd: string; sessions: string }) =>
  collectAdvisorData(await createSessionReader(sessions, cwd)());

const toolCommand = (tool: string, args: RecordValue, inner: RecordValue) => ({
  args,
  exitCode: 0,
  inner,
  mode: "execute",
  tool,
});

describe("dashboard session data", () => {
  test("maps gates, consultations, skips, failures and outcomes", async () => {
    const paths = project();

    const file = writeSession(paths.sessions, "a", [
      sessionHeader("session-a", paths.cwd),
      customMessage("1", "advisor-loop-call", { question: "Loop?" }),
      customMessage("2", "advisor-loop-result", {
        advisor: "p/m",
        decision: "blocked",
        effect: "session-blocked",
        text: "Stop.",
        usage: { cost: { total: 0.25 }, input: 10 },
      }),
      customMessage("3", "advisor-loop-result", {
        effect: "continued",
        failure: "provider-error",
        text: "Down.",
      }),
      customMessage("4", "advisor-turn-gate-result", { text: "Turn." }),
      customMessage("5", "advisor-manual-result", {
        text: "**Advisor consultation failed:** nope",
      }),
      assistantCall("6", "call-1", "ask_advisor", { question: "Q" }),
      toolResult("7", "call-1", "ask_advisor", {
        adviceId: "advice-1",
        text: "Advice.",
      }),
      toolResult("8", "call-2", "ask_advisor", {
        jev: { kind: "trivial", reason: "r", skipped: true },
      }),
      toolResult("9", "call-3", "ask_advisor", {}, true),
      assistantCall("10", "call-4", "record_advisor_outcome", {
        adoption: "followed",
        adviceId: "advice-1",
        validationStatus: "passed",
      }),
      toolResult("11", "call-4", "record_advisor_outcome", { recorded: true }),
      assistantCall("12", "call-5", "record_advisor_outcome", {
        adoption: "followed",
        adviceId: "advice-2",
        validationStatus: "passed",
      }),
      toolResult("13", "call-5", "record_advisor_outcome", { recorded: false }),
    ]);

    const before = readFileSync(file);
    const data = await load(paths);

    expect(data.decisions.map(({ status }) => status).toReversed()).toEqual([
      "blocked",
      "failed",
      "advised",
      "failed",
      "advised",
      "skipped",
      "failed",
    ]);
    const blocked = data.decisions.at(-1);
    expect(blocked?.question).toBe("Loop?");
    expect(blocked?.effect).toBe("session-blocked");
    expect(blocked?.usage?.cost).toBe(0.25);
    expect(data.outcomes).toHaveLength(1);
    expect(
      data.decisions.find(({ adviceId }) => adviceId === "advice-1")?.outcome
        ?.validationStatus
    ).toBe("passed");
    expect(knownCost(data.decisions)).toEqual({ calls: 1, total: 0.25 });
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  test("reads Advisor tools that OMP ran as bash commands", async () => {
    const paths = project();

    const asked = toolCommand(
      "ask_advisor",
      { question: "Q" },
      { adviceId: "advice-1", advisor: "p/m", question: "Q", text: "Advice." }
    );

    writeSession(paths.sessions, "a", [
      { title: "", type: "title", v: 1 },
      sessionHeader("session-a", paths.cwd),
      toolResult("1", "call-1", "bash", {
        toolCommands: [
          asked,
          { ...asked, exitCode: 1, inner: null },
          { ...asked, mode: "help" },
          toolCommand("other_tool", {}, {}),
        ],
      }),
      toolResult("2", "call-2", "bash", {
        toolCommands: [
          toolCommand(
            "record_advisor_outcome",
            {
              adoption: "followed",
              adviceId: "advice-1",
              validationStatus: "passed",
            },
            { recorded: true }
          ),
        ],
      }),
      toolResult("3", "call-3", "bash", { note: "advisor mentioned" }),
    ]);
    const { decisions } = await load(paths);

    expect(decisions.map(({ status }) => status)).toEqual([
      "advised",
      "failed",
    ]);
    expect(decisions[0].model).toBe("p/m");
    expect(decisions[0].outcome?.adoption).toBe("followed");
    expect(new Set(decisions.map(({ id }) => id)).size).toBe(2);
  });

  test("accepts a title line, excludes other projects and dedupes forks", async () => {
    const paths = project();

    const gate = customMessage("1", "advisor-loop-result", {
      decision: "revise",
      text: "Change.",
    });

    writeSession(paths.sessions, "a", [
      { title: "Named", type: "title", v: 1 },
      sessionHeader("session-a", paths.cwd),
      gate,
    ]);
    writeSession(paths.sessions, "b", [
      sessionHeader("session-b", paths.cwd, "2026-02-01T00:00:00.000Z"),
      gate,
    ]);
    writeSession(paths.sessions, "c", [
      sessionHeader("session-c", "/somewhere/else"),
      customMessage("9", "advisor-loop-result", { decision: "proceed" }),
    ]);
    const data = await load(paths);

    expect(data.sessionCount).toBe(2);
    expect(data.decisions).toHaveLength(1);
    expect(data.decisions[0].sessionId).toBe("session-a");
  });

  test("counts malformed lines and notices appended decisions", async () => {
    const paths = project();

    const file = writeSession(paths.sessions, "a", [
      sessionHeader("session-a", paths.cwd),
      customMessage("1", "advisor-loop-result", { decision: "proceed" }),
    ]);

    const read = createSessionReader(paths.sessions, paths.cwd);
    const first = collectAdvisorData(await read());
    writeFileSync(
      file,
      `${readFileSync(file, "utf-8")}{"advisor":\n${JSON.stringify(
        customMessage("2", "advisor-loop-result", { decision: "revise" })
      )}`
    );
    const second = collectAdvisorData(await read());

    expect(second.malformedLines).toBe(1);
    expect(second.decisions).toHaveLength(2);
    expect(advisorRevision(first) === advisorRevision(second)).toBe(false);
  });

  test("treats a missing session directory as empty", async () => {
    const paths = project();
    const read = createSessionReader(join(paths.sessions, "none"), paths.cwd);

    const missing = await read();
    const unset = await createSessionReader("", paths.cwd)();

    expect(missing.sessions).toHaveLength(0);
    expect(unset.sessions).toHaveLength(0);
  });

  test("buckets long ranges without losing gate decisions", async () => {
    const paths = project();
    writeSession(paths.sessions, "a", [
      sessionHeader("session-a", paths.cwd),
      customMessage(
        "1",
        "advisor-loop-result",
        { decision: "proceed" },
        "2026-01-01T00:00:00.000Z"
      ),
      customMessage(
        "2",
        "advisor-loop-result",
        { decision: "revise" },
        "2026-12-24T23:00:00.000Z"
      ),
    ]);
    const { decisions } = await load(paths);
    const { buckets } = gateTimeline(decisions);

    expect(buckets.length <= 30).toBe(true);
    expect(buckets[0].proceed).toBe(1);
    expect(buckets.at(-1)?.revise).toBe(1);
    expect(filterDecisions(decisions, { status: "revise" })).toHaveLength(1);
  });
});

describe("dashboard project and benchmark data", () => {
  test("parses decision records, releases and shipped commits", async () => {
    const record = parseRecordedDecision(
      "docs/adr/1.md",
      "# Use X\n\n## Status\n\nAccepted\n"
    );

    expect(record.title).toBe("Use X");
    expect(record.status).toBe("Accepted");
    expect(
      parseChangelog("## Unreleased\n\n## 1.0.0\n\n### Added\n\n- One\n- Two\n")
    ).toEqual([
      {
        heading: "1.0.0",
        sections: [{ items: ["One", "Two"], name: "Added" }],
      },
    ]);

    const commits = await collectCommitSubjects("/unused", async () =>
      [
        "a\u001F2026-01-01\u001Ffeat: one",
        "b\u001F2026-01-01\u001Ffix: two",
        "c\u001F2026-01-01\u001Ffix(api)!: three",
      ].join("\n")
    );

    expect(shippedCommits(commits).map(({ hash }) => hash)).toEqual(["a", "c"]);
  });

  test("keeps unavailable benchmark rates unknown", () => {
    const result = parseBenchmarkReport(
      JSON.stringify({
        generatedAt: "2026-01-01T00:00:00.000Z",
        metrics: {
          arms: { cheap: { catchRate: 0.5, falseAlarmRate: "unavailable" } },
        },
        status: "INVALID",
        tier: "decisions",
        warnings: ["careful"],
      })
    );

    expect(result?.status).toBe("INVALID");
    expect(result?.arms[0].catchRate).toBe(0.5);
    expect(result?.arms[0].falseAlarmRate).toBeUndefined();
    expect(parseBenchmarkReport("not json")).toBeUndefined();
  });
});
