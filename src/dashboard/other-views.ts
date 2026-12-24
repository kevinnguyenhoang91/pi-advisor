import type { OutcomeStats } from "../outcome-stats.ts";
import { ADOPTIONS, VALIDATIONS } from "../outcomes.ts";
import { redactSecrets } from "../redaction.ts";
import { barTable } from "./charts.ts";
import { html } from "./html.ts";
import { formatTime } from "./layout.ts";
import type {
  BenchmarkArm,
  BenchmarkResult,
  ProjectData,
  RecordedDecision,
  RecordedOutcome,
} from "./types.ts";

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

const outcomeMatrix = (
  count: (adoption: string, validation: string) => number
) =>
  html`<div class="scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">Advice</th>
          ${VALIDATIONS.map((validation) => html`<th class="number" scope="col">Validation ${validation}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${ADOPTIONS.map(
          (adoption) =>
            html`<tr>
              <th scope="row">${adoption}</th>
              ${VALIDATIONS.map((validation) => html`<td class="number">${count(adoption, validation)}</td>`)}
            </tr>`
        )}
      </tbody>
    </table>
  </div>`;

export const outcomesView = (
  outcomes: RecordedOutcome[],
  ledger: OutcomeStats
) =>
  html`<section class="card">
      <h2>This project (${outcomes.length})</h2>
      ${
        outcomes.length > 0
          ? outcomeMatrix(
              (adoption, validation) =>
                outcomes.filter(
                  (outcome) =>
                    outcome.adoption === adoption &&
                    outcome.validationStatus === validation
                ).length
            )
          : html`<p>
              No outcomes are recorded in this project's saved sessions. Turn on
              outcome logging in /advisor-settings to collect them.
            </p>`
      }
    </section>
    <section class="card">
      <h2>All projects (${ledger.total})</h2>
      <p class="muted">
        From the local outcome ledger, which does not record which project an
        outcome came
        from.${
          ledger.malformedLines > 0
            ? ` ${ledger.malformedLines} malformed lines were skipped.`
            : ""
        }
      </p>
      ${
        ledger.total > 0
          ? html`${outcomeMatrix((adoption, validation) => {
                const row = Object.entries(ledger.validationByAdoption).find(
                  ([key]) => key === adoption
                )?.[1];

                const key = validation === "not-run" ? "notRun" : validation;

                return (
                  Object.entries(row ?? {}).find(
                    ([name]) => name === key
                  )?.[1] ?? 0
                );
              })}
              <p class="muted">
                ${formatTime(ledger.firstTimestamp ?? "")} to
                ${formatTime(ledger.lastTimestamp ?? "")}
              </p>`
          : html`<p>The ledger is empty.</p>`
      }
    </section>`;

const armRows = (arms: BenchmarkArm[], key: "catchRate" | "falseAlarmRate") =>
  arms.flatMap((arm) => {
    const value = arm[key];

    return value === undefined
      ? []
      : [{ display: percent(value), label: arm.name, value }];
  });

export const benchmarkView = (results: BenchmarkResult[]) =>
  html`${results.map(
    (result) =>
      html`<section class="card${result.status === "PASS" ? "" : " notice"}">
        <h2>${result.status} · ${formatTime(result.generatedAt)}</h2>
        <p class="muted">
          ${result.live ? "Live models" : "Offline run"}${result.status === "PASS" ? "" : ". Do not use these numbers as a result."}
        </p>
        ${
          result.arms.length > 0
            ? html`<div class="columns">
                <div>
                  ${barTable("Catch rate (higher is better)", armRows(result.arms, "catchRate"), 1)}
                </div>
                <div>
                  ${barTable("False-alarm rate (lower is better)", armRows(result.arms, "falseAlarmRate"), 1)}
                </div>
              </div>`
            : html`<p>No arm scores were recorded.</p>`
        }${
          result.warnings.length > 0
            ? html`<h3>Warnings</h3>
                <ul>
                  ${result.warnings.map((warning) => html`<li>${warning}</li>`)}
                </ul>`
            : undefined
        }
      </section>`
  )}`;

export const projectView = ({ commits, records, releases }: ProjectData) =>
  html`<section class="card">
      <h2>Recorded decisions (${records.length})</h2>
      ${
        records.length > 0
          ? html`<ul>
              ${records.map(({ id, path, status, title }) => html`<li><a href="/record/${id}">${title}</a> <span class="muted">${status ? `${status} · ` : ""}${path}</span></li>`)}
            </ul>`
          : html`<p>
              No decision records found in docs/adr, docs/adrs or
              docs/decisions.
            </p>`
      }
    </section>
    <section class="card">
      <h2>Shipped changes by release</h2>
      <p class="muted">
        From CHANGELOG.md. These are changes, not formal decision records.
      </p>
      ${
        releases.length > 0
          ? releases.map(
              ({ heading, sections }) =>
                html`<details>
                  <summary>
                    ${heading}
                    <span class="muted"
                      >(${sections.reduce((total, { items }) => total + items.length, 0)})</span
                    >
                  </summary>
                  ${sections.map(
                    ({ items, name }) =>
                      html`<h3>${name}</h3>
                        <ul>
                          ${items.map((item) => html`<li>${item}</li>`)}
                        </ul>`
                  )}
                </details>`
            )
          : html`<p>No changelog entries found.</p>`
      }
    </section>
    <section class="card">
      <h2>Feature, refactor and breaking commits (${commits.length})</h2>
      ${
        commits.length > 0
          ? html`<details>
              <summary>Show commits</summary>
              <div class="scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Commit</th>
                      <th scope="col">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${commits.map(
                      ({ date, hash, subject }) =>
                        html`<tr>
                          <td class="nowrap">${date.slice(0, 10)}</td>
                          <td>${hash}</td>
                          <td>${subject}</td>
                        </tr>`
                    )}
                  </tbody>
                </table>
              </div>
            </details>`
          : html`<p>No matching commits found.</p>`
      }
    </section>`;

export const recordView = ({ body, path, title }: RecordedDecision) =>
  html`<p><a href="/project">Back to project decisions</a></p>
    <section class="card">
      <h2>${title}</h2>
      <p class="muted">${path}</p>
      <pre>${redactSecrets(body)}</pre>
    </section>`;
