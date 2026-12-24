import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { collectCommitSubjects } from "../git.ts";
import type {
  ProjectData,
  RecordedDecision,
  ReleaseNotes,
  ShippedCommit,
} from "./types.ts";

const RECORD_DIRECTORIES = ["docs/adr", "docs/adrs", "docs/decisions"];
const MAX_RELEASES = 20;
const MAX_COMMITS = 200;

const SHIPPED_SUBJECT =
  /^(?:(?:feat|refactor|perf)(?:\([^)]*\))?!?|\w+(?:\([^)]*\))?!):/u;

const TITLE = /^#\s+(?<title>.+)$/mu;
const INLINE_STATUS = /^(?:[-*]\s*)?\**status\**\s*:\**\s*(?<status>.+)$/imu;
const STATUS_SECTION = /^##\s+status\s*\n+(?<status>[^\n#]+)/imu;

export const parseRecordedDecision = (
  path: string,
  body: string
): RecordedDecision => ({
  body,
  id: createHash("sha256").update(path).digest("hex").slice(0, 20),
  path,
  status: (
    STATUS_SECTION.exec(body)?.groups?.status ??
    INLINE_STATUS.exec(body)?.groups?.status
  )?.trim(),
  title: TITLE.exec(body)?.groups?.title?.trim() ?? path,
});

export const parseChangelog = (source: string): ReleaseNotes[] => {
  const releases: ReleaseNotes[] = [];

  for (const line of source.split(/\r?\n/u)) {
    const release = releases.at(-1);

    if (line.startsWith("## ")) {
      releases.push({ heading: line.slice(3).trim(), sections: [] });
    } else if (release && line.startsWith("### ")) {
      release.sections.push({ items: [], name: line.slice(4).trim() });
    } else if (release && /^[-*]\s/u.test(line)) {
      if (release.sections.length === 0) {
        release.sections.push({ items: [], name: "Changes" });
      }

      release.sections.at(-1)?.items.push(line.slice(2).trim());
    }
  }

  return releases
    .filter(({ sections }) => sections.some(({ items }) => items.length > 0))
    .slice(0, MAX_RELEASES);
};

export const shippedCommits = (commits: ShippedCommit[]) =>
  commits
    .filter(({ subject }) => SHIPPED_SUBJECT.test(subject))
    .slice(0, MAX_COMMITS);

const readRecords = async (cwd: string) => {
  const records: RecordedDecision[] = [];

  for (const directory of RECORD_DIRECTORIES) {
    const files = await readdir(join(cwd, directory), {
      withFileTypes: true,
    }).catch(() => []);

    for (const file of files) {
      if (!file.isFile() || !file.name.endsWith(".md")) {
        continue;
      }

      const path = `${directory}/${file.name}`;
      const body = await readFile(join(cwd, path), "utf-8").catch(() => "");

      if (body) {
        records.push(parseRecordedDecision(path, body));
      }
    }
  }

  return records.toSorted((left, right) => right.path.localeCompare(left.path));
};

export const readProjectData = async (cwd: string): Promise<ProjectData> => {
  const [records, changelog, commits] = await Promise.all([
    readRecords(cwd),
    readFile(join(cwd, "CHANGELOG.md"), "utf-8").catch(() => ""),
    collectCommitSubjects(cwd),
  ]);

  return {
    commits: shippedCommits(commits),
    records,
    releases: parseChangelog(changelog),
  };
};
