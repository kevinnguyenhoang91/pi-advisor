import { createReadStream } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

import { isRecord, isString } from "../content-utils.ts";
import type { RecordValue } from "../content-utils.ts";
import type { SessionLog, SessionScan } from "./types.ts";

const HEADER_SCAN_LINES = 5;
const RELEVANT_LINE = /advisor|"type"\s*:\s*"session_info"/u;

interface CachedSession {
  mtimeMs: number;
  session?: SessionLog;
  size: number;
}

const canonicalPath = async (path: string) => {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
};

const readLines = async function* readLines(path: string) {
  let pending: string[] = [];

  for await (const chunk of createReadStream(path, { encoding: "utf-8" })) {
    const parts = String(chunk).split("\n");
    pending.push(parts[0]);

    for (const part of parts.slice(1)) {
      yield pending.join("");
      pending = [part];
    }
  }

  const last = pending.join("");

  if (last) {
    yield last;
  }
};

const parseLine = (line: string): RecordValue | undefined => {
  try {
    const value: unknown = JSON.parse(line);

    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
};

const sessionFromHeader = async (
  header: RecordValue,
  cwd: string
): Promise<SessionLog | undefined> => {
  if (
    !isString(header.id) ||
    !isString(header.cwd) ||
    (await canonicalPath(header.cwd)) !== cwd
  ) {
    return undefined;
  }

  return {
    entries: [],
    id: header.id,
    malformedLines: 0,
    name: isString(header.title) ? header.title : undefined,
    startedAt: isString(header.timestamp) ? header.timestamp : "",
  };
};

const readSession = async (
  path: string,
  cwd: string
): Promise<SessionLog | undefined> => {
  let session: SessionLog | undefined;
  let lineNumber = 0;

  for await (const line of readLines(path)) {
    lineNumber += 1;

    if (!session) {
      const header = parseLine(line);

      if (header?.type === "session") {
        session = await sessionFromHeader(header, cwd);

        if (!session) {
          return undefined;
        }
      } else if (lineNumber >= HEADER_SCAN_LINES) {
        return undefined;
      }

      continue;
    }

    if (!RELEVANT_LINE.test(line)) {
      continue;
    }

    const entry = parseLine(line);

    if (!entry) {
      session.malformedLines += 1;
    } else if (entry.type === "session_info" && isString(entry.name)) {
      session.name = entry.name;
    } else if (entry.type === "message" || entry.type === "custom_message") {
      session.entries.push(entry);
    }
  }

  return session;
};

/** Reads session files without the host SessionManager, whose open() may rewrite them. */
export const createSessionReader = (sessionDir: string, cwd: string) => {
  const cache = new Map<string, CachedSession>();

  const read = async (path: string) => {
    const { mtimeMs, size } = await stat(path);
    const cached = cache.get(path);

    if (cached && cached.mtimeMs === mtimeMs && cached.size === size) {
      return cached.session;
    }

    const session = await readSession(path, await canonicalPath(cwd));
    cache.set(path, { mtimeMs, session, size });

    return session;
  };

  return async (): Promise<SessionScan> => {
    const names = sessionDir
      ? await readdir(sessionDir).catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") {
            return [];
          }

          throw error;
        })
      : [];

    const sessions: SessionLog[] = [];
    let unreadableFiles = 0;

    for (const name of names) {
      if (!name.endsWith(".jsonl")) {
        continue;
      }

      try {
        const session = await read(join(sessionDir, name));

        if (session) {
          sessions.push(session);
        }
      } catch {
        unreadableFiles += 1;
      }
    }

    sessions.sort((left, right) =>
      left.startedAt.localeCompare(right.startedAt)
    );

    return { sessions, unreadableFiles };
  };
};
