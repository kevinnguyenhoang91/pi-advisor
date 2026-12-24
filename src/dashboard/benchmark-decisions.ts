import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { isNumber, isRecord, isString } from "../content-utils.ts";
import type { JsonValue } from "../content-utils.ts";
import type { BenchmarkArm, BenchmarkResult } from "./types.ts";

const MAX_REPORTS = 10;

const rate = (value: JsonValue | undefined) =>
  isNumber(value) && value >= 0 && value <= 1 ? value : undefined;

export const parseBenchmarkReport = (
  source: string
): BenchmarkResult | undefined => {
  let report: unknown;

  try {
    report = JSON.parse(source);
  } catch {
    return undefined;
  }

  if (
    !isRecord(report) ||
    report.tier !== "decisions" ||
    !isString(report.status) ||
    !isString(report.generatedAt) ||
    !isRecord(report.metrics)
  ) {
    return undefined;
  }

  const arms: BenchmarkArm[] = Object.entries(
    isRecord(report.metrics.arms) ? report.metrics.arms : {}
  ).flatMap(([name, value]) =>
    isRecord(value)
      ? [
          {
            catchRate: rate(value.catchRate),
            falseAlarmRate: rate(value.falseAlarmRate),
            name,
          },
        ]
      : []
  );

  return {
    arms,
    generatedAt: report.generatedAt,
    live: report.metrics.live === true,
    status: report.status,
    warnings: Array.isArray(report.warnings)
      ? report.warnings.filter(isString)
      : [],
  };
};

export const readBenchmarkResults = async (
  cwd: string
): Promise<BenchmarkResult[]> => {
  const directory = join(cwd, "bench", "reports");
  const names = await readdir(directory).catch(() => []);

  const latest = names
    .filter((name) => name.endsWith("-decisions.json"))
    .toSorted()
    .toReversed()
    .slice(0, MAX_REPORTS);

  const results = await Promise.all(
    latest.map(async (name) =>
      parseBenchmarkReport(
        await readFile(join(directory, name), "utf-8").catch(() => "")
      )
    )
  );

  return results.filter((result) => result !== undefined);
};
