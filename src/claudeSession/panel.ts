import * as vscode from "vscode";
import { UsageTotals } from "./transcriptParser";
import { formatUsd } from "./pricing";
import { lastNDates, modelTotals, monthToDateDates, SpendSummary, sumDays, unpricedTurnCount } from "./history";

export type HistoryRange = 7 | 30;

export interface PanelSessionInfo {
  file: string;
  /** Friendly session name from the running CLI process, else the transcript's title, else its short session id. */
  name: string;
  /** When the session was last active or ended, e.g. "last active 4:52 PM" or "ended yesterday at 11:47 AM". */
  when: string;
  usage: UsageTotals;
  cost: number | undefined;
  isPrimary: boolean;
}

/** How many sessions show by default before the rest collapse behind "Show more". */
const VISIBLE_SESSION_LIMIT = 6;

const RANGE_STATE_KEY = "claudeSimpleStatsBar.historyRange";

/** Floating webview panel opened from the status bar: spend today/this month, session breakdown, compaction status, 7/30-day spend chart. */
export class ClaudeSessionPanel implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  /**
   * `update()` replaces the webview's entire HTML (on a 2s poll by default), which
   * would reset any in-page toggle state — so the "show more" expansion is tracked
   * here instead of relying on the webview's own DOM/JS state surviving re-renders.
   */
  private sessionListExpanded = false;
  private range: HistoryRange;

  constructor(
    private readonly onSwitchPrimary: (file: string) => void,
    private readonly onRangeChange: () => void,
    private readonly rangeStore?: vscode.Memento
  ) {
    this.range = rangeStore?.get<number>(RANGE_STATE_KEY) === 30 ? 30 : 7;
  }

  get isVisible(): boolean {
    return !!this.panel;
  }

  reveal(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Beside);
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      "claudeSimpleStatsBarPanel",
      "Claude Session",
      vscode.ViewColumn.Beside,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });
    this.panel.webview.onDidReceiveMessage((message) => {
      if (message?.type === "switchPrimary" && typeof message.file === "string") {
        this.onSwitchPrimary(message.file);
      } else if (message?.type === "openSettings") {
        vscode.commands.executeCommand("workbench.action.openSettings", "@ext:rcanpahali.claude-simple-stats-bar");
      } else if (message?.type === "toggleSessionList" && typeof message.expanded === "boolean") {
        this.sessionListExpanded = message.expanded;
      } else if (message?.type === "setRange" && (message.days === 7 || message.days === 30)) {
        this.range = message.days;
        void this.rangeStore?.update(RANGE_STATE_KEY, message.days);
        this.onRangeChange();
      }
    });
  }

  update(sessions: PanelSessionInfo[], spend: SpendSummary): void {
    if (!this.panel) return;
    this.panel.webview.html = renderHtml(sessions, spend, this.sessionListExpanded, this.range);
  }

  dispose(): void {
    this.panel?.dispose();
  }
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

function renderSessionRow(s: PanelSessionInfo, extra: boolean): string {
  const total =
    s.usage.inputTokens + s.usage.outputTokens + s.usage.cacheCreationTokens + s.usage.cacheReadTokens;
  const costLabel = s.cost === undefined ? "n/a" : formatUsd(s.cost);

  return `
    <li class="session${s.isPrimary ? " primary" : ""}${extra ? " extra" : ""}">
      <span class="dot">${s.isPrimary ? "●" : "○"}</span>
      <span class="name" title="${esc(s.file)}"><span class="title">${esc(s.name)}</span><span class="when">${esc(s.when)}</span></span>
      <span class="model">${esc(s.usage.model ?? "unknown")}</span>
      <span class="tokens">${formatTokenCount(total)} tok</span>
      <span class="cost">${costLabel}</span>
      ${s.isPrimary ? "" : `<button class="switch" data-file="${esc(s.file)}">Make primary</button>`}
    </li>`;
}

function renderCompaction(primary: PanelSessionInfo | undefined): string {
  if (!primary) return "";
  const count = primary.usage.compactionCount;
  if (count === 0) {
    return `<p class="compaction">No compaction this session.</p>`;
  }
  const { manualCompactionCount: manual, autoCompactionCount: auto } = primary.usage;
  const when = primary.usage.lastCompactionTimestamp
    ? new Date(primary.usage.lastCompactionTimestamp).toLocaleString()
    : "unknown time";
  return `<p class="compaction">Compacted ${count}x this session (${manual} manual, ${auto} auto) &middot; last ${esc(when)}</p>`;
}

function renderChart(spend: SpendSummary, range: HistoryRange): string {
  const days = lastNDates(range);
  const dayTotals = days.map((day) => sumDays(spend, [day]));

  const maxTotal = Math.max(0.01, ...dayTotals);
  const barWidth = range === 7 ? 36 : 14;
  const gap = range === 7 ? 12 : 5;
  const chartHeight = 100;
  const labelPadding = 16; // headroom so the tallest bar's value label never clips off the top

  const bars = days
    .map((day, i) => {
      const total = dayTotals[i];
      const h = Math.max(1, Math.round((total / maxTotal) * chartHeight));
      const x = i * (barWidth + gap);
      const barTopY = labelPadding + (chartHeight - h);
      const cx = x + barWidth / 2;
      // 7 days: label and value on every bar. 30 days: bars are too narrow for values, label every 5th day.
      const showLabel = range === 7 || (days.length - 1 - i) % 5 === 0;
      const label = showLabel
        ? `<text x="${cx}" y="${labelPadding + chartHeight + 14}" class="bar-label" text-anchor="middle">${day.slice(5)}</text>`
        : "";
      const value =
        range === 7
          ? `<text x="${cx}" y="${barTopY - 4}" class="bar-value" text-anchor="middle">${formatUsd(total)}</text>`
          : "";
      return `
        <rect x="${x}" y="${barTopY}" width="${barWidth}" height="${h}" class="bar" />${label}${value}`;
    })
    .join("");

  const svgWidth = days.length * (barWidth + gap);
  return `<svg width="${svgWidth}" height="${labelPadding + chartHeight + 24}" class="chart">${bars}</svg>`;
}

function renderModelBreakdown(spend: SpendSummary, range: HistoryRange): string {
  const entries = modelTotals(spend, lastNDates(range));
  if (entries.length === 0) return "<p>No spend recorded yet.</p>";

  return `<ul class="model-breakdown">${entries
    .map(
      ([model, cost]) =>
        `<li><span class="model">${esc(model)}</span><span class="cost">${formatUsd(cost)}</span></li>`
    )
    .join("")}</ul>`;
}

function renderSummary(spend: SpendSummary): string {
  const now = new Date();
  const today = sumDays(spend, lastNDates(1, now));
  const month = sumDays(spend, monthToDateDates(now));
  const unpriced = unpricedTurnCount(spend, now);
  const unpricedNote =
    unpriced > 0
      ? `<p class="summary-note">${unpriced} turn${unpriced === 1 ? "" : "s"} on unpriced models ${unpriced === 1 ? "is" : "are"} not included.</p>`
      : "";
  return `
  <div class="summary">
    <div class="stat"><span class="label">Today</span><span class="value">${formatUsd(today)}</span></div>
    <div class="stat"><span class="label">This month</span><span class="value">${formatUsd(month)}</span></div>
  </div>
  ${unpricedNote}`;
}

function renderHtml(sessions: PanelSessionInfo[], spend: SpendSummary, sessionListExpanded: boolean, range: HistoryRange): string {
  const primary = sessions.find((s) => s.isPrimary);
  const rows = sessions
    .map((s, i) => renderSessionRow(s, i >= VISIBLE_SESSION_LIMIT))
    .join("");
  const extraCount = Math.max(0, sessions.length - VISIBLE_SESSION_LIMIT);
  const moreLabel = `Show ${extraCount} more session${extraCount === 1 ? "" : "s"}`;
  const showMoreButton =
    extraCount > 0
      ? `<button class="show-more" id="showMoreBtn" data-more-label="${esc(moreLabel)}">${
          sessionListExpanded ? "Show fewer sessions" : moreLabel
        }</button>`
      : "";

  return `<!doctype html>
<html>
<head>
<meta charset="UTF-8" />
<style>
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 16px; }
  .toolbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
  .toolbar h1 { font-size: 1.3em; margin: 0; font-weight: 700; }
  button.settings { background: transparent; color: var(--vscode-foreground); border: 1px solid var(--vscode-button-border, #5a5a5a); padding: 3px 10px; border-radius: 3px; cursor: pointer; font-size: 0.85em; }
  button.settings:hover { background: var(--vscode-toolbar-hoverBackground, #2a2d2e); }
  h2 { font-size: 1.1em; margin-top: 24px; margin-bottom: 8px; }
  ul { list-style: none; padding: 0; margin: 0; }
  li.session { display: flex; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid var(--vscode-widget-border, #444); }
  li.session .name { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; font-weight: 600; }
  li.session .name .title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  li.session .name .when { font-weight: 400; font-size: 0.82em; color: var(--vscode-descriptionForeground); }
  li.session.primary .name .title { color: var(--vscode-charts-green, #4ec9b0); }
  li.session .model, li.session .tokens { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  li.session .cost { font-variant-numeric: tabular-nums; min-width: 60px; text-align: right; }
  button.switch { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border: none; padding: 2px 8px; border-radius: 3px; cursor: pointer; font-size: 0.85em; }
  button.switch:hover { background: var(--vscode-button-hoverBackground); }
  ul.sessions li.session.extra { display: none; }
  ul.sessions.expanded li.session.extra { display: flex; }
  button.show-more { background: transparent; color: var(--vscode-textLink-foreground, #3794ff); border: none; padding: 7px 0 0; cursor: pointer; font-size: 0.85em; display: block; }
  button.show-more:hover { text-decoration: underline; }
  .compaction { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  .chart .bar { fill: var(--vscode-charts-blue, #3794ff); }
  .chart .bar-label, .chart .bar-value { fill: var(--vscode-descriptionForeground); font-size: 10px; }
  ul.model-breakdown li { display: flex; justify-content: space-between; padding: 3px 0; }
  .summary { display: flex; gap: 32px; }
  .summary .stat { display: flex; flex-direction: column; gap: 2px; }
  .summary .label { color: var(--vscode-descriptionForeground); font-size: 0.85em; }
  .summary .value { font-size: 1.5em; font-weight: 700; font-variant-numeric: tabular-nums; }
  .summary-note { color: var(--vscode-descriptionForeground); font-size: 0.85em; margin: 6px 0 0; }
  .section-head { display: flex; align-items: center; justify-content: space-between; margin: 24px 0 8px; }
  .section-head h2 { margin: 0; }
  .range-toggle { display: inline-flex; border: 1px solid var(--vscode-button-border, #5a5a5a); border-radius: 3px; overflow: hidden; }
  .range-toggle button { background: transparent; color: var(--vscode-foreground); border: none; padding: 3px 12px; cursor: pointer; font-size: 0.85em; }
  .range-toggle button + button { border-left: 1px solid var(--vscode-button-border, #5a5a5a); }
  .range-toggle button.active { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  .range-toggle button:not(.active):hover { background: var(--vscode-toolbar-hoverBackground, #2a2d2e); }
</style>
</head>
<body>
  <div class="toolbar">
    <h1>Usage Summary</h1>
    <button class="settings" id="openSettings">&#9881; Extension Settings</button>
  </div>
  ${renderSummary(spend)}

  <h2>Sessions (this workspace)</h2>
  <ul class="sessions${sessionListExpanded ? " expanded" : ""}" id="sessionList">${rows || "<li>No Claude Code session transcripts found for this workspace.</li>"}</ul>
  ${showMoreButton}
  ${renderCompaction(primary)}

  <div class="section-head">
    <h2>Last ${range} days</h2>
    <div class="range-toggle" role="group" aria-label="History range">
      <button data-range="7"${range === 7 ? ' class="active"' : ""}>7 days</button>
      <button data-range="30"${range === 30 ? ' class="active"' : ""}>30 days</button>
    </div>
  </div>
  ${renderChart(spend, range)}

  <h2>Spend by model (${range} days)</h2>
  ${renderModelBreakdown(spend, range)}

  <script>
    const vscode = acquireVsCodeApi();
    document.querySelectorAll("button.switch").forEach((btn) => {
      btn.addEventListener("click", () => {
        vscode.postMessage({ type: "switchPrimary", file: btn.getAttribute("data-file") });
      });
    });
    document.querySelectorAll(".range-toggle button").forEach((btn) => {
      btn.addEventListener("click", () => {
        vscode.postMessage({ type: "setRange", days: Number(btn.getAttribute("data-range")) });
      });
    });
    document.getElementById("openSettings").addEventListener("click", () => {
      vscode.postMessage({ type: "openSettings" });
    });
    const sessionList = document.getElementById("sessionList");
    const showMoreBtn = document.getElementById("showMoreBtn");
    if (showMoreBtn) {
      const moreLabel = showMoreBtn.getAttribute("data-more-label");
      showMoreBtn.addEventListener("click", () => {
        const expanded = sessionList.classList.toggle("expanded");
        showMoreBtn.textContent = expanded ? "Show fewer sessions" : moreLabel;
        vscode.postMessage({ type: "toggleSessionList", expanded });
      });
    }
  </script>
</body>
</html>`;
}
