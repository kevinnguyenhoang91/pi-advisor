import type { TimeBucket } from "./decision-stats.ts";
import { html } from "./html.ts";
import { GATE_DECISIONS } from "./types.ts";

const WIDTH = 960;
const HEIGHT = 200;
const LEFT = 36;
const TOP = 10;
const PLOT_HEIGHT = 160;
const BASELINE = TOP + PLOT_HEIGHT;
const MAX_BAR_WIDTH = 24;
const MAX_AXIS_LABELS = 8;
const SEGMENT_GAP = 2;

export const barCell = (share: number) =>
  html`<td class="bar-cell">
    <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 100 12">
      <rect
        class="bar"
        height="12"
        width="${Math.max(0, Math.min(1, share)) * 100}" />
    </svg>
  </td>`;

export const barTable = (
  caption: string,
  rows: { display?: string; label: string; value: number }[],
  max = Math.max(1, ...rows.map(({ value }) => value))
) =>
  html`<table>
    <thead>
      <tr>
        <th scope="col">${caption}</th>
        <th aria-hidden="true"></th>
        <th class="number" scope="col">Value</th>
      </tr>
    </thead>
    <tbody>
      ${rows.map(
        ({ display, label, value }) =>
          html`<tr>
            <td>${label}</td>
            ${barCell(value / max)}
            <td class="number">${display ?? value}</td>
          </tr>`
      )}
    </tbody>
  </table>`;

const axisMaximum = (largest: number) => {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, largest)));

  const step = [1, 2, 4, 5, 10].find(
    (candidate) => candidate * magnitude >= largest
  );

  return Math.max(2, (step ?? 10) * magnitude);
};

const segmentPath = (
  x: number,
  y: number,
  width: number,
  height: number,
  rounded: boolean
) => {
  const radius = rounded ? Math.min(4, height, width / 2) : 0;

  return `M${x} ${y + height}V${y + radius}Q${x} ${y} ${x + radius} ${y}H${x + width - radius}Q${x + width} ${y} ${x + width} ${y + radius}V${y + height}Z`;
};

const column = (
  bucket: TimeBucket,
  x: number,
  width: number,
  maximum: number
) => {
  const visible = GATE_DECISIONS.filter((decision) => bucket[decision] > 0);
  let top = BASELINE;

  return visible.map((decision, index) => {
    const height = (bucket[decision] / maximum) * PLOT_HEIGHT;
    top -= height;
    const gap = index === 0 ? 0 : Math.min(SEGMENT_GAP, height / 2);

    return html`<path
      class="${decision}-fill"
      d="${segmentPath(x, top, width, height - gap, index === visible.length - 1)}" />`;
  });
};

export const timelineChart = (buckets: TimeBucket[], days: number) => {
  const maximum = axisMaximum(
    Math.max(
      ...buckets.map(
        ({ blocked, proceed, revise }) => blocked + proceed + revise
      )
    )
  );

  const band = (WIDTH - LEFT) / buckets.length;
  const barWidth = Math.min(MAX_BAR_WIDTH, band * 0.7);
  const labelEvery = Math.ceil(buckets.length / MAX_AXIS_LABELS);
  const span = days === 1 ? "day" : `${days} days starting`;

  return html`<div class="legend">
      ${GATE_DECISIONS.map(
        (decision) =>
          html`<span
            ><svg aria-hidden="true" viewBox="0 0 10 10">
              <rect
                class="${decision}-fill"
                height="10"
                rx="2"
                width="10" /></svg
            >${decision}</span
          >`
      )}
    </div>
    <div class="scroll">
      <svg
        aria-label="Loop-gate decisions per ${span}"
        class="timeline"
        role="group"
        viewBox="0 0 ${WIDTH} ${HEIGHT}">
        ${[0, 0.5, 1].map((fraction) => {
          const y = BASELINE - fraction * PLOT_HEIGHT;

          return html`<line
              x1="${LEFT}"
              x2="${WIDTH}"
              y1="${y}"
              y2="${y}" /><text text-anchor="end" x="${LEFT - 8}" y="${y + 4}"
              >${maximum * fraction}</text
            >`;
        })}
        ${buckets.map((bucket, index) => {
          const x = LEFT + index * band;
          const summary = `${bucket.label}: ${GATE_DECISIONS.map((decision) => `${bucket[decision]} ${decision}`).join(", ")}`;

          return html`${column(bucket, x + (band - barWidth) / 2, barWidth, maximum)}${
              index % labelEvery === 0
                ? html`<text
                    text-anchor="middle"
                    x="${x + band / 2}"
                    y="${BASELINE + 18}"
                    >${bucket.label.slice(5)}</text
                  >`
                : undefined
            }<rect
              aria-label="${summary}"
              class="hit"
              height="${PLOT_HEIGHT}"
              role="img"
              tabindex="0"
              width="${band}"
              x="${x}"
              y="${TOP}"
              ><title>${summary}</title></rect
            >`;
        })}
      </svg>
    </div>
    <details>
      <summary>Show as table</summary>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">
                ${days === 1 ? "Day (UTC)" : `${days} days from (UTC)`}
              </th>
              ${GATE_DECISIONS.map((decision) => html`<th class="number" scope="col">${decision}</th>`)}
            </tr>
          </thead>
          <tbody>
            ${buckets.map(
              (bucket) =>
                html`<tr>
                  <td>${bucket.label}</td>
                  ${GATE_DECISIONS.map((decision) => html`<td class="number">${bucket[decision]}</td>`)}
                </tr>`
            )}
          </tbody>
        </table>
      </div>
    </details>`;
};
