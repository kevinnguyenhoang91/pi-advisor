import { html, Markup } from "./html.ts";
import { DASHBOARD_STYLES, REFRESH_SCRIPT } from "./styles.ts";

export type TabPath = "/" | "/benchmark" | "/outcomes" | "/project";

export interface PageFrame {
  hasBenchmark: boolean;
  nonce: string;
  project: string;
  revision: string;
}

const TABS: { label: string; path: TabPath }[] = [
  { label: "Advisor decisions", path: "/" },
  { label: "Advice outcomes", path: "/outcomes" },
  { label: "Benchmark", path: "/benchmark" },
  { label: "Project decisions", path: "/project" },
];

export const formatTime = (value: string) => {
  const time = Date.parse(value);

  return Number.isFinite(time)
    ? new Date(time).toLocaleString("en", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "unknown";
};

export const formatCost = (value: number | undefined) => {
  if (value === undefined) {
    return "unknown";
  }

  return `$${value.toFixed(value > 0 && value < 1 ? 4 : 2)}`;
};

export const page = (
  frame: PageFrame,
  active: TabPath,
  title: string,
  body: Markup
) =>
  html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta content="width=device-width, initial-scale=1" name="viewport" />
        <title>${title} · Advisor dashboard</title>
        <style nonce="${frame.nonce}">
          ${new Markup(DASHBOARD_STYLES)}
        </style>
      </head>
      <body>
        <header>
          <h1>Advisor dashboard</h1>
          <div class="muted path">${frame.project}</div>
          <nav aria-label="Views">
            ${TABS.flatMap(({ label, path }) => (path === "/benchmark" && !frame.hasBenchmark ? [] : [html`<a href="${path}" ${path === active ? html` aria-current="page"` : undefined}>${label}</a>`]))}
          </nav>
        </header>
        <main>${body}</main>
        <button
          data-revision="${frame.revision}"
          hidden
          id="refresh"
          type="button">
          New decisions. Refresh
        </button>
        <script nonce="${frame.nonce}">
          ${new Markup(REFRESH_SCRIPT)};
        </script>
      </body>
    </html>`.value;
