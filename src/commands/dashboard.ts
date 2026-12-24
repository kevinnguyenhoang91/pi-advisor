import { collectAdvisorData } from "../dashboard/advisor-decisions.ts";
import { readBenchmarkResults } from "../dashboard/benchmark-decisions.ts";
import { openBrowser } from "../dashboard/open-browser.ts";
import { readProjectData } from "../dashboard/project-decisions.ts";
import { startDashboardServer } from "../dashboard/server.ts";
import type { DashboardServer } from "../dashboard/server.ts";
import { createSessionReader } from "../dashboard/session-reader.ts";
import { t } from "../i18n.ts";
import { aggregateOutcomeRecords, readOutcomeLog } from "../outcome-stats.ts";
import { notify } from "./runtime.ts";
import type { CommandRuntime } from "./types.ts";

export interface DashboardCommand {
  close: () => Promise<void>;
}

const startForProject = (cwd: string, sessionDir: string) => {
  const readSessions = createSessionReader(sessionDir, cwd);

  return startDashboardServer({
    project: cwd,
    sources: {
      advisor: async () => collectAdvisorData(await readSessions()),
      benchmark: () => readBenchmarkResults(cwd),
      ledger: async () => {
        const log = await readOutcomeLog();

        return aggregateOutcomeRecords(log.records, log.malformedLines);
      },
      project: () => readProjectData(cwd),
    },
  });
};

export const registerDashboardCommand = (
  runtime: Pick<CommandRuntime, "pi">,
  open: typeof openBrowser = openBrowser
): DashboardCommand => {
  let running: Promise<DashboardServer> | undefined;
  let runningFor = "";

  const close = async () => {
    const closing = running;
    running = undefined;
    const server = await closing?.catch(() => undefined);
    server?.close();
  };

  runtime.pi.registerCommand("advisor-dashboard", {
    description: "Open a local web dashboard of decisions for this project",
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) {
        return;
      }

      try {
        const sessionDir = ctx.sessionManager.getSessionDir();
        const target = `${ctx.cwd}\0${sessionDir}`;

        // OMP can switch projects without a session_shutdown event.
        if (running && runningFor !== target) {
          await close();
        }

        runningFor = target;
        running ??= startForProject(ctx.cwd, sessionDir);
        const server = await running;
        const opened = await open(server.launchUrl());

        const prefix = opened
          ? t(
              "dashboard.opening.prefix",
              "Opening the Advisor dashboard. If no page appears, use this link within 60 seconds:"
            )
          : t(
              "dashboard.manual.prefix",
              "Open the Advisor dashboard with this link within 60 seconds:"
            );

        notify(ctx, `${prefix} ${server.launchUrl()}`, "info");
      } catch (error) {
        running = undefined;
        const message = error instanceof Error ? error.message : String(error);
        notify(
          ctx,
          `${t("dashboard.failed.prefix", "Could not open the Advisor dashboard:")} ${message}`,
          "error"
        );
      }
    },
  });

  return { close };
};
