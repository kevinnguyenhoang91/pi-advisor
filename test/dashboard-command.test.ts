import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";

import { registerDashboardCommand } from "../src/commands/dashboard.ts";
import { mockPi } from "./helpers/mock-pi.ts";

const setup = () => {
  const commands = new Map<string, any>();
  const sent: { message: any; options: any }[] = [];
  const opened: string[] = [];
  const notices: string[] = [];

  const command = registerDashboardCommand(
    { pi: mockPi({ commands, sent }) },
    async (url) => {
      opened.push(url);

      return true;
    }
  );

  const run = (hasUI: boolean, cwd = tmpdir()) =>
    commands.get("advisor-dashboard").handler("", {
      cwd,
      hasUI,
      sessionManager: { getSessionDir: () => "" },
      ui: { notify: (message: string) => notices.push(message) },
    });

  return { command, notices, opened, run, sent };
};

describe("/advisor-dashboard", () => {
  test("starts nothing without a UI", async () => {
    const { opened, run } = setup();
    await run(false);

    expect(opened).toHaveLength(0);
  });

  test("replaces the server when the host switches projects", async () => {
    const { command, opened, run } = setup();
    await run(true);
    await run(true, "/other-project");

    const reachable = await fetch(opened[0]).then(
      () => true,
      () => false
    );

    expect(new URL(opened[0]).origin === new URL(opened[1]).origin).toBe(false);
    expect(reachable).toBe(false);
    await command.close();
  });

  test("reuses the server, keeps links out of the session and closes", async () => {
    const { command, notices, opened, run, sent } = setup();
    await run(true);
    await run(true);

    expect(new URL(opened[0]).origin).toBe(new URL(opened[1]).origin);
    expect(notices).toHaveLength(2);
    expect(notices[0].includes(opened[0])).toBe(false);
    expect(sent).toHaveLength(0);
    await command.close();
    await command.close();

    const reachable = await fetch(opened[1]).then(
      () => true,
      () => false
    );

    expect(reachable).toBe(false);
  });
});
