import { redactSecrets } from "../redaction.ts";
import { barTable, timelineChart } from "./charts.ts";
import {
  countBy,
  FILTER_KEYS,
  filterDecisions,
  filterOptions,
  gateTimeline,
  knownCost,
  statusCounts,
} from "./decision-stats.ts";
import type { DecisionFilters } from "./decision-stats.ts";
import { html } from "./html.ts";
import { formatCost, formatTime } from "./layout.ts";
import type { AdvisorData, AdvisorDecision } from "./types.ts";

const PAGE_SIZE = 100;

const tile = (label: string, value: number | string, note: string) =>
  html`<div class="card">
    <div class="muted">${label}</div>
    <div class="value">${value}</div>
    <div class="muted">${note}</div>
  </div>`;

const statusLabel = ({ status }: AdvisorDecision) =>
  html`<span class="status ${status}">${status}</span>`;

const outcomeLabel = ({ outcome }: AdvisorDecision) =>
  outcome
    ? `${outcome.adoption}, validation ${outcome.validationStatus}`
    : "not recorded";

const filterForm = (decisions: AdvisorDecision[], filters: DecisionFilters) =>
  html`<form action="/" method="get">
    ${FILTER_KEYS.map(
      (key) =>
        html`<label
          >${key}<select name="${key}">
            <option value="">All</option>
            ${filterOptions(decisions, key).map(
              ({ label, value }) =>
                html`<option${filters[key] === value ? html` selected` : undefined} value="${value}">${label}</option>`
            )}
          </select></label
        >`
    )}<button type="submit">Apply</button><a href="/">Clear</a>
  </form>`;

const pageLink = (filters: DecisionFilters, index: number, label: string) => {
  const query = new URLSearchParams();

  for (const key of FILTER_KEYS) {
    const value = filters[key];

    if (value) {
      query.set(key, value);
    }
  }

  query.set("page", String(index));

  return html`<a href="/?${query.toString()}">${label}</a> `;
};

const decisionTable = (
  decisions: AdvisorDecision[],
  filters: DecisionFilters,
  requestedPage: number
) => {
  const pages = Math.max(1, Math.ceil(decisions.length / PAGE_SIZE));
  const current = Math.min(requestedPage, pages);

  const visible = decisions.slice(
    (current - 1) * PAGE_SIZE,
    current * PAGE_SIZE
  );

  return html`<div class="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">Time</th>
            <th scope="col">Decision</th>
            <th scope="col">Trigger</th>
            <th scope="col">Effect</th>
            <th scope="col">Model</th>
            <th scope="col">Session</th>
            <th class="number" scope="col">Cost</th>
          </tr>
        </thead>
        <tbody>
          ${visible.map(
            (decision) =>
              html`<tr>
                <td class="nowrap">
                  <a href="/decision/${decision.id}"
                    >${formatTime(decision.timestamp)}</a
                  >
                </td>
                <td>${statusLabel(decision)}</td>
                <td>${decision.trigger}</td>
                <td>${decision.effect ?? "–"}</td>
                <td>${decision.model ?? "unknown"}</td>
                <td>${decision.sessionLabel}</td>
                <td class="number">${formatCost(decision.usage?.cost)}</td>
              </tr>`
          )}
        </tbody>
      </table>
    </div>
    ${
      pages > 1
        ? html`<p>
            ${current > 1 ? pageLink(filters, current - 1, "Newer") : undefined}${current < pages ? pageLink(filters, current + 1, "Older") : undefined}<span
              class="muted"
              >Page ${current} of ${pages}</span
            >
          </p>`
        : undefined
    }`;
};

const scanNotice = ({ malformedLines, unreadableFiles }: AdvisorData) =>
  malformedLines + unreadableFiles > 0
    ? html`<div class="card notice">
        Some history could not be read: ${malformedLines} malformed lines and
        ${unreadableFiles} session files were skipped.
      </div>`
    : undefined;

export const advisorView = (
  data: AdvisorData,
  filters: DecisionFilters,
  requestedPage: number
) => {
  if (data.decisions.length === 0) {
    return html`${scanNotice(data)}
      <div class="card">
        <h2>No Advisor decisions yet</h2>
        <p>
          Decisions appear here after the Advisor reviews work in a saved
          session for this project. ${data.sessionCount} saved sessions were
          checked.
        </p>
      </div>`;
  }

  const decisions = filterDecisions(data.decisions, filters);
  const counts = statusCounts(decisions);
  const gates = decisions.filter(({ kind }) => kind === "gate");
  const cost = knownCost(decisions);
  const { buckets, days } = gateTimeline(decisions);

  return html`${scanNotice(data)}${filterForm(data.decisions, filters)}
    <div class="tiles">
      ${tile("Gate decisions", counts.proceed + counts.revise + counts.blocked, `${counts.proceed} proceed, ${counts.revise} revise`)}${tile("Blocked", counts.blocked, "gate decisions")}${tile("Consultations", counts.advised, `${counts.skipped} skipped, ${counts.failed} failed reviews`)}${tile("Known cost", cost.calls > 0 ? formatCost(cost.total) : "unknown", `reported by ${cost.calls} of ${decisions.length}`)}
    </div>
    <section class="card">
      <h2>Loop-gate decisions over time</h2>
      ${
        buckets.length > 0
          ? timelineChart(buckets, days)
          : html`<p class="muted">
              No loop-gate decisions match these filters.
            </p>`
      }
    </section>
    <div class="columns">
      <section class="card">
        ${barTable(
          "Trigger",
          countBy(decisions, ({ trigger }) => trigger).map(
            ({ count, label }) => ({
              label,
              value: count,
            })
          )
        )}
      </section>
      ${
        gates.length > 0
          ? html`<section class="card">
              ${barTable(
                "Gate effect",
                countBy(gates, ({ effect }) => effect ?? "unknown").map(
                  ({ count, label }) => ({ label, value: count })
                )
              )}
            </section>`
          : undefined
      }
    </div>
    <section class="card">
      <h2>All decisions (${decisions.length})</h2>
      ${decisionTable(decisions, filters, requestedPage)}
    </section>`;
};

export const decisionView = (decision: AdvisorDecision) => {
  const { usage } = decision;

  return html`<p><a href="/">Back to decisions</a></p>
    <section class="card">
      <h2>${statusLabel(decision)}</h2>
      <dl>
        <dt>Time</dt>
        <dd>${formatTime(decision.timestamp)}</dd>
        <dt>Trigger</dt>
        <dd>${decision.trigger}</dd>
        ${
          decision.kind === "gate"
            ? html`<dt>Effect</dt>
                <dd>${decision.effect ?? "unknown"}</dd>`
            : undefined
        }${
          decision.failure
            ? html`<dt>Failure</dt>
                <dd>${decision.failure}</dd>`
            : undefined
        }
        <dt>Model</dt>
        <dd>${decision.model ?? "unknown"}</dd>
        <dt>Session</dt>
        <dd>${decision.sessionLabel}</dd>
        <dt>Tokens</dt>
        <dd>
          ${usage?.input ?? "unknown"} in, ${usage?.output ?? "unknown"} out
        </dd>
        <dt>Cost</dt>
        <dd>${formatCost(usage?.cost)}</dd>
        ${
          decision.kind === "consultation"
            ? html`<dt>Outcome</dt>
                <dd>${outcomeLabel(decision)}</dd>`
            : undefined
        }
      </dl>
    </section>
    <section class="card">
      <h2>Question</h2>
      <pre>
${decision.question ? redactSecrets(decision.question) : "Not recorded"}</pre>
    </section>
    <section class="card">
      <h2>Advisor response</h2>
      <pre>
${decision.response ? redactSecrets(decision.response) : "Not recorded"}</pre>
    </section>`;
};
