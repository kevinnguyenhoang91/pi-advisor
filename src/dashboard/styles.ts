export const DASHBOARD_STYLES = `
:root {
  color-scheme: light dark;
  --page: #f9f9f9; --surface: #fff; --ink: #191919; --muted: #666; --line: #e7e7e7;
  --accent: #2370cd; --bar: #257de0;
  --good: #0aac23; --warning: #fbb315; --critical: #dc3c3d;
}
@media (prefers-color-scheme: dark) {
  :root {
    --page: #0b0b0b; --surface: #191919; --ink: #efefef; --muted: #9c9c9c; --line: #303030;
    --accent: #6aabf1; --bar: #338ced;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font: 14px/1.5 system-ui, sans-serif; }
main, header { max-width: 1120px; margin: 0 auto; padding: 0 20px; }
header { padding-top: 24px; }
h1 { font-size: 20px; margin: 0; }
h2 { font-size: 15px; margin: 0 0 12px; }
h3 { font-size: 14px; margin: 16px 0 4px; }
p { margin: 0 0 12px; }
a { color: var(--accent); }
a:focus-visible, select:focus-visible, button:focus-visible, summary:focus-visible, rect:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.muted { color: var(--muted); }
.path { overflow-wrap: anywhere; }
nav { display: flex; flex-wrap: wrap; gap: 4px 20px; margin: 16px 0 20px; border-bottom: 1px solid var(--line); }
nav a { padding: 8px 0; color: var(--muted); text-decoration: none; border-bottom: 2px solid transparent; }
nav a[aria-current] { color: var(--ink); border-color: var(--accent); }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 16px; margin-bottom: 16px; min-width: 0; }
.tiles, .columns { display: grid; gap: 16px; margin-bottom: 16px; }
.tiles .card, .columns .card { margin-bottom: 0; }
.tiles { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
.columns { grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); }
.value { font-size: 28px; font-weight: 600; line-height: 1.25; }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 12px 8px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--muted); font-weight: 500; }
tbody tr:last-child > * { border-bottom: 0; }
.number { text-align: right; font-variant-numeric: tabular-nums; }
.nowrap { white-space: nowrap; }
.bar-cell { width: 45%; vertical-align: middle; }
.bar-cell svg { display: block; width: 100%; height: 12px; }
.bar { fill: var(--bar); }
.status { white-space: nowrap; }
.status::before { display: inline-block; width: 1.4em; font-weight: 700; content: "\\2022"; color: var(--muted); }
.status.proceed::before { content: "\\2713"; color: var(--good); }
.status.revise::before { content: "\\21BB"; }
.status.blocked::before { content: "\\2715"; color: var(--critical); }
.status.failed::before { content: "!"; color: var(--critical); }
.legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-bottom: 8px; color: var(--muted); }
.legend svg { width: 10px; height: 10px; margin-right: 6px; }
.timeline { display: block; width: 100%; min-width: 800px; }
.timeline text { fill: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.timeline line { stroke: var(--line); }
.proceed-fill { fill: var(--good); } .revise-fill { fill: var(--warning); } .blocked-fill { fill: var(--critical); }
.hit { fill: transparent; } .hit:hover { fill: var(--ink); fill-opacity: .06; }
form { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; margin-bottom: 16px; }
label { display: grid; gap: 4px; color: var(--muted); max-width: 100%; }
label::first-letter { text-transform: uppercase; }
select, button { font: inherit; color: var(--ink); background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; max-width: 260px; }
button { cursor: pointer; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; font: 13px/1.6 ui-monospace, monospace; }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 20px; margin: 0; }
dt { color: var(--muted); } dd { margin: 0; overflow-wrap: anywhere; }
ul { margin: 0; padding-left: 20px; } li { overflow-wrap: anywhere; }
summary { cursor: pointer; }
.notice { border-left: 3px solid var(--warning); }
#refresh { position: fixed; right: 20px; bottom: 20px; box-shadow: 0 2px 12px rgb(0 0 0 / .2); }
#refresh[hidden] { display: none; }
`;

export const REFRESH_SCRIPT = `
const button = document.getElementById("refresh");
button.addEventListener("click", () => location.reload());
const poll = async () => {
  if (document.visibilityState === "visible") {
    try {
      const response = await fetch("/revision");
      if (response.ok && (await response.text()) !== button.dataset.revision) button.hidden = false;
    } catch {
      button.disabled = true;
      button.textContent = "Dashboard stopped. Run /advisor-dashboard again.";
      button.hidden = false;
      return;
    }
  }
  setTimeout(poll, 15000);
};
setTimeout(poll, 15000);
`;
