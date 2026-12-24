import { writeFileSync } from "node:fs";
import { join } from "node:path";

import type { RecordValue } from "../../src/content-utils.ts";

const DEFAULT_TIME = "2026-01-01T00:00:00.000Z";

const entryTime = (id: string) =>
  new Date(Date.parse(DEFAULT_TIME) + Number(id) * 1000).toISOString();

export const sessionHeader = (
  id: string,
  cwd: string,
  timestamp = DEFAULT_TIME
) => ({ cwd, id, timestamp, type: "session", version: 3 });

export const customMessage = (
  id: string,
  customType: string,
  details: RecordValue,
  timestamp = entryTime(id)
) => ({
  content: "",
  customType,
  details,
  display: true,
  id,
  parentId: null,
  timestamp,
  type: "custom_message",
});

export const assistantCall = (
  id: string,
  callId: string,
  name: string,
  args: RecordValue
) => ({
  id,
  message: {
    content: [{ arguments: args, id: callId, name, type: "toolCall" }],
    role: "assistant",
  },
  parentId: null,
  timestamp: entryTime(id),
  type: "message",
});

export const toolResult = (
  id: string,
  toolCallId: string,
  toolName: string,
  details: RecordValue,
  isError = false
) => ({
  id,
  message: {
    content: [],
    details,
    isError,
    role: "toolResult",
    toolCallId,
    toolName,
  },
  parentId: null,
  timestamp: entryTime(id),
  type: "message",
});

export const writeSession = (
  directory: string,
  name: string,
  entries: RecordValue[]
) => {
  const path = join(directory, `${name}.jsonl`);
  writeFileSync(
    path,
    `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`
  );

  return path;
};
