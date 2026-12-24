import { randomBytes, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";

import { isRecordOf } from "../content-utils.ts";
import { advisorRevision } from "./advisor-decisions.ts";
import { advisorView, decisionView } from "./advisor-view.ts";
import { FILTER_KEYS } from "./decision-stats.ts";
import type { DecisionFilters } from "./decision-stats.ts";
import type { Markup } from "./html.ts";
import { page } from "./layout.ts";
import type { TabPath } from "./layout.ts";
import {
  benchmarkView,
  outcomesView,
  projectView,
  recordView,
} from "./other-views.ts";
import type { AdvisorData, DashboardSources } from "./types.ts";

const LAUNCH_CODE_TTL_MS = 60_000;

export interface DashboardServer {
  close: () => void;
  launchUrl: () => string;
}

export interface DashboardOptions {
  now?: () => number;
  project: string;
  sources: DashboardSources;
}

interface View {
  body: Markup;
  tab: TabPath;
  title: string;
}

const token = () => randomBytes(32).toString("base64url");

const sameToken = (left: string, right: string) => {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);

  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  );
};

const cookieValue = (request: IncomingMessage, name: string) =>
  request.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);

const send = (
  response: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {}
) => {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Content-Type": "text/plain; charset=utf-8",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(body);
};

const filtersFrom = (query: URLSearchParams): DecisionFilters =>
  Object.fromEntries(
    FILTER_KEYS.flatMap((key) => {
      const value = query.get(key);

      return value ? [[key, value]] : [];
    })
  );

const viewFor = async (
  url: URL,
  data: AdvisorData,
  sources: DashboardSources
): Promise<View | undefined> => {
  const [, section, id] = url.pathname.split("/");

  switch (url.pathname) {
    case "/": {
      const requested = Number(url.searchParams.get("page"));

      return {
        body: advisorView(
          data,
          filtersFrom(url.searchParams),
          Number.isSafeInteger(requested) && requested > 0 ? requested : 1
        ),
        tab: "/",
        title: "Decisions",
      };
    }

    case "/outcomes": {
      return {
        body: outcomesView(data.outcomes, await sources.ledger()),
        tab: "/outcomes",
        title: "Outcomes",
      };
    }

    case "/benchmark": {
      return {
        body: benchmarkView(await sources.benchmark()),
        tab: "/benchmark",
        title: "Benchmark",
      };
    }

    case "/project": {
      return {
        body: projectView(await sources.project()),
        tab: "/project",
        title: "Project",
      };
    }

    default: {
      break;
    }
  }

  if (section === "decision") {
    const decision = data.decisions.find((candidate) => candidate.id === id);

    return (
      decision && { body: decisionView(decision), tab: "/", title: "Decision" }
    );
  }

  if (section === "record") {
    const { records } = await sources.project();
    const record = records.find((candidate) => candidate.id === id);

    return (
      record && {
        body: recordView(record),
        tab: "/project",
        title: record.title,
      }
    );
  }

  return undefined;
};

export const startDashboardServer = async ({
  now = Date.now,
  project,
  sources,
}: DashboardOptions): Promise<DashboardServer> => {
  const launchCodes = new Map<string, number>();
  const session = token();
  let host = "";
  let cookieName = "";

  const redeem = (code: string) => {
    const expiresAt = launchCodes.get(code);
    launchCodes.delete(code);

    return expiresAt !== undefined && now() <= expiresAt;
  };

  const respond = async (
    request: IncomingMessage,
    response: ServerResponse
  ) => {
    if (request.headers.host !== host) {
      send(response, 421, "Unexpected host.");

      return;
    }

    if (request.method !== "GET") {
      send(response, 405, "Method not allowed.", { Allow: "GET" });

      return;
    }

    const url = new URL(request.url ?? "/", `http://${host}`);

    if (url.pathname.startsWith("/launch/")) {
      if (redeem(url.pathname.slice("/launch/".length))) {
        send(response, 303, "", {
          Location: "/",
          "Set-Cookie": `${cookieName}=${session}; HttpOnly; SameSite=Strict; Path=/`,
        });
      } else {
        send(
          response,
          403,
          "This link has expired or was already used. Run /advisor-dashboard again."
        );
      }

      return;
    }

    if (!sameToken(cookieValue(request, cookieName) ?? "", session)) {
      send(response, 403, "Run /advisor-dashboard to open the dashboard.");

      return;
    }

    const data = await sources.advisor();
    const revision = advisorRevision(data);

    if (url.pathname === "/revision") {
      send(response, 200, revision);

      return;
    }

    const view = await viewFor(url, data, sources);

    if (!view) {
      send(response, 404, "Not found.");

      return;
    }

    const nonce = randomBytes(16).toString("base64");
    const benchmark = await sources.benchmark();

    const body = page(
      { hasBenchmark: benchmark.length > 0, nonce, project, revision },
      view.tab,
      view.title,
      view.body
    );

    send(response, 200, body, {
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
      "Content-Type": "text/html; charset=utf-8",
    });
  };

  const server = createServer(async (request, response) => {
    try {
      await respond(request, response);
    } catch {
      if (!response.headersSent) {
        send(response, 500, "The dashboard could not read this data.");
      }
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();

  if (!isRecordOf(address)) {
    server.close();
    throw new Error("The dashboard server has no local port.");
  }

  host = `127.0.0.1:${address.port}`;
  cookieName = `advisor_dashboard_${address.port}`;
  server.unref();

  return {
    close: () => {
      launchCodes.clear();
      server.close();
      server.closeAllConnections();
    },
    launchUrl: () => {
      for (const [code, expiresAt] of launchCodes) {
        if (expiresAt < now()) {
          launchCodes.delete(code);
        }
      }

      const code = token();
      launchCodes.set(code, now() + LAUNCH_CODE_TTL_MS);

      return `http://${host}/launch/${code}`;
    },
  };
};
