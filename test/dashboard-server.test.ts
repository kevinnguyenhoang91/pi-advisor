import { afterEach, describe, expect, test } from "bun:test";
import { once } from "node:events";
import { request } from "node:http";
import type { IncomingMessage } from "node:http";

import { collectAdvisorData } from "../src/dashboard/advisor-decisions.ts";
import { browserCommands } from "../src/dashboard/open-browser.ts";
import { startDashboardServer } from "../src/dashboard/server.ts";
import type { DashboardServer } from "../src/dashboard/server.ts";
import { aggregateOutcomeRecords } from "../src/outcome-stats.ts";
import { customMessage } from "./helpers/dashboard-session.ts";

const servers: DashboardServer[] = [];
const ADVICE = "<script>alert(1)</script> private advice";

const data = collectAdvisorData({
  sessions: [
    {
      entries: [
        customMessage("1", "advisor-loop-result", {
          advisor: "p/m",
          decision: "revise",
          effect: "tool-blocked",
          text: ADVICE,
        }),
      ],
      id: "session-a",
      malformedLines: 0,
      name: "<b>name</b>",
      startedAt: "",
    },
  ],
  unreadableFiles: 0,
});

const start = async (now?: () => number) => {
  const server = await startDashboardServer({
    now,
    project: "/project",
    sources: {
      advisor: async () => data,
      benchmark: async () => [],
      ledger: async () => aggregateOutcomeRecords([]),
      project: async () => ({ commits: [], records: [], releases: [] }),
    },
  });

  servers.push(server);

  return server;
};

const get = async (
  url: string,
  headers: Record<string, string> = {},
  method = "GET"
) => {
  const outgoing = request(url, { agent: false, headers, method });
  outgoing.end();
  // SAFETY: a client request emits "response" with exactly one IncomingMessage.
  const [response] = (await once(outgoing, "response")) as [IncomingMessage];
  let body = "";

  for await (const chunk of response) {
    body += String(chunk);
  }

  return { body, headers: response.headers, status: response.statusCode };
};

const statusOf = async (...args: Parameters<typeof get>) => {
  const { status } = await get(...args);

  return status;
};

const signIn = async (server: DashboardServer) => {
  const url = server.launchUrl();
  const response = await get(url);

  return {
    cookie: String(response.headers["set-cookie"]?.[0]).split(";")[0],
    origin: new URL(url).origin,
    response,
    url,
  };
};

afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close();
  }
});

describe("dashboard server", () => {
  test("exchanges a launch code once for a strict session cookie", async () => {
    const server = await start();
    const { cookie, origin, response, url } = await signIn(server);

    expect(response.status).toBe(303);
    expect(String(response.headers["set-cookie"])).toContain(
      "HttpOnly; SameSite=Strict"
    );
    expect(await statusOf(url)).toBe(403);
    expect(await statusOf(`${origin}/`)).toBe(403);
    expect(await statusOf(`${origin}/`, { cookie })).toBe(200);
  });

  test("rejects expired codes, foreign hosts and writes", async () => {
    let time = 0;
    const server = await start(() => time);
    const { cookie, origin } = await signIn(server);
    const expired = server.launchUrl();
    time = 60_001;

    expect(await statusOf(expired)).toBe(403);
    expect(await statusOf(`${origin}/`, { cookie, host: "evil.example" })).toBe(
      421
    );
    expect(await statusOf(`${origin}/`, { cookie }, "POST")).toBe(405);
  });

  test("keeps advice out of the list and escapes it on the detail page", async () => {
    const { cookie, origin } = await signIn(await start());
    const list = await get(`${origin}/`, { cookie });

    const detail = await get(`${origin}/decision/${data.decisions[0].id}`, {
      cookie,
    });

    expect(list.body.includes("private advice")).toBe(false);
    expect(list.body).toContain("&lt;b&gt;name&lt;/b&gt;");
    expect(list.body.includes("/benchmark")).toBe(false);
    expect(detail.body).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(detail.body.includes("<script>alert")).toBe(false);
    expect(String(list.headers["content-security-policy"])).toContain(
      "default-src 'none'"
    );
    expect(await statusOf(`${origin}/decision/nope`, { cookie })).toBe(404);
    expect(
      await statusOf(`${origin}/record/..%2F..%2Fetc%2Fpasswd`, { cookie })
    ).toBe(404);
  });

  test("renders every view and the revision", async () => {
    const { cookie, origin } = await signIn(await start());

    for (const path of [
      "/outcomes",
      "/project",
      "/revision",
      "/?status=none",
    ]) {
      expect(await statusOf(`${origin}${path}`, { cookie })).toBe(200);
    }
  });

  test("uses Windows launchers from WSL", () => {
    expect(
      browserCommands("http://x", "linux", true).map(([file]) => file)
    ).toEqual(["wslview", "explorer.exe", "xdg-open"]);
  });
});
