import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { parseTranscriptWithTurns, UsageTotals } from "./transcriptParser";
import { estimateCostUsd, formatUsd, ModelPricing, resolvePricing } from "./pricing";
import { SessionManager } from "./sessionManager";
import { ClaudeSessionPanel, PanelSessionInfo } from "./panel";
import { activeSessionWhen, endedSessionWhen, loadSessionNames, shortSessionId } from "./sessionNames";
import {
  HISTORY_RETENTION_DAYS,
  lastNDates,
  monthToDateDates,
  SpendHistory,
  SpendSummary,
  sumDays,
  unpricedTurnCount,
} from "./history";
import {
  findAllTranscripts,
  findEveryProjectTranscriptDir,
  findSessionSubagentTranscripts,
  findSubagentTranscripts,
  TranscriptFileInfo,
} from "./transcriptLocator";

/** How often the scan of every project's transcripts for changes may run (the primary session still refreshes every poll). */
const FULL_SCAN_INTERVAL_MS = 30_000;

function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

export class ClaudeSessionStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private readonly sessionManager: SessionManager;
  private readonly panel: ClaudeSessionPanel;
  private readonly history: SpendHistory;

  private watcher?: fs.FSWatcher;
  private pollTimer?: ReturnType<typeof setInterval>;
  private currentFile?: string;

  /** Parsed totals per transcript, reused until the file's size/mtime or the context-window override changes. */
  private readonly usageCache = new Map<string, { stamp: string; override: number; totals: UsageTotals }>();
  private scanning = false;
  private lastScanMs = 0;
  private disposed = false;

  /** 0 means "auto-detect from the model" — see `contextWindow.ts`. */
  private contextWindowTokens = 0;
  private pollIntervalMs = 2000;
  private pricing: Record<string, ModelPricing> = {};
  private showModel = false;
  private showCompactionCount = true;
  private showTodayCost = true;

  constructor(context: vscode.ExtensionContext) {
    this.item = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      -1000
    );
    this.item.command = "claudeSimpleStatsBar.openPanel";

    this.sessionManager = new SessionManager(context.workspaceState);
    this.panel = new ClaudeSessionPanel(
      (file) => {
        this.sessionManager.setManualPrimary(file);
        this.refresh();
      },
      () => this.refresh(),
      context.globalState
    );

    this.history = new SpendHistory(context.globalStorageUri.fsPath);
    // Spend history used to live per workspace; that store is superseded and no longer read.
    const legacyDir = context.storageUri?.fsPath;
    if (legacyDir) fs.rmSync(path.join(legacyDir, "history.json"), { force: true });

    this.reloadConfig();
  }

  reloadConfig(): void {
    const cfg = vscode.workspace.getConfiguration("claudeSimpleStatsBar");
    this.contextWindowTokens = cfg.get<number>("contextWindowTokens", 0);
    this.pricing = resolvePricing(cfg.get<Record<string, ModelPricing>>("pricing", {}));
    this.showModel = cfg.get<boolean>("showModel", false);
    this.showCompactionCount = cfg.get<boolean>("showCompactionCount", true);
    this.showTodayCost = cfg.get<boolean>("showTodayCost", true);

    const newPollIntervalMs = cfg.get<number>("pollIntervalMs", 2000);
    if (newPollIntervalMs !== this.pollIntervalMs || !this.pollTimer) {
      this.pollIntervalMs = newPollIntervalMs;
      if (this.pollTimer) clearInterval(this.pollTimer);
      this.pollTimer = setInterval(() => this.refresh(), this.pollIntervalMs);
    }

    this.item.show();
    this.refresh();
  }

  private ensureWatching(file: string): void {
    if (this.currentFile === file) return;

    this.watcher?.close();
    this.currentFile = file;
    try {
      this.watcher = fs.watch(file, () => this.refresh());
    } catch {
      // Best effort — the poll timer still covers updates if watching fails.
    }
  }

  /** Parses a transcript unless it is unchanged since the last parse, and records its turns in the spend history. */
  private loadUsage(info: TranscriptFileInfo): UsageTotals {
    const stamp = `${info.size}:${info.mtimeMs}`;
    const hit = this.usageCache.get(info.file);
    if (hit && hit.stamp === stamp && hit.override === this.contextWindowTokens) return hit.totals;

    const { totals, turns } = parseTranscriptWithTurns(info.file, this.contextWindowTokens);
    this.history.ingest(info.file, info, turns);
    this.usageCache.set(info.file, { stamp, override: this.contextWindowTokens, totals });
    return totals;
  }

  /** Records a transcript's turns in the spend history unless it is unchanged since last time. */
  private recordSpend(info: TranscriptFileInfo): void {
    if (this.history.isCurrent(info.file, info)) return;
    const { turns } = parseTranscriptWithTurns(info.file, this.contextWindowTokens);
    this.history.ingest(info.file, info, turns);
  }

  /**
   * Reads every transcript of every Claude Code project on this device (sessions and their subagent
   * runs) that changed since the stored history, yielding between files so a first-time rebuild
   * never blocks the extension host. Transcripts untouched for longer than the history retention
   * hold nothing the history would show, so they are skipped.
   */
  private async scanAllTranscripts(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const dirs = findEveryProjectTranscriptDir();
      const cutoffMs = Date.now() - HISTORY_RETENTION_DAYS * 86_400_000;
      const files = [...findAllTranscripts(dirs), ...findSubagentTranscripts(dirs)].filter((f) => f.mtimeMs >= cutoffMs);
      for (const info of files) {
        if (this.disposed) return;
        if (this.history.isCurrent(info.file, info)) continue;
        this.recordSpend(info);
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      this.history.prune();
      this.history.save();
    } finally {
      this.scanning = false;
      this.lastScanMs = Date.now();
    }
    if (!this.disposed) this.refresh();
  }

  private maybeScan(): void {
    if (!this.scanning && Date.now() - this.lastScanMs >= FULL_SCAN_INTERVAL_MS) {
      void this.scanAllTranscripts();
    }
  }

  refresh(): void {
    this.maybeScan();

    const primary = this.sessionManager.resolvePrimary();
    const sessions = this.sessionManager.listSessions();
    const sessionNames = loadSessionNames();

    // Load first: parsing records new turns, and the summary must include them.
    const usageByFile = new Map<string, UsageTotals>();
    for (const s of sessions) usageByFile.set(s.file, this.loadUsage(s));
    // The live session's subagents are picked up on every refresh; the periodic scan covers the rest.
    if (primary) for (const sub of findSessionSubagentTranscripts(primary)) this.recordSpend(sub);
    const spend = this.history.summary(this.pricing);

    const panelSessions: PanelSessionInfo[] = sessions.map((s) => {
      const usage = usageByFile.get(s.file)!;
      const sessionId = path.basename(s.file, ".jsonl");
      const liveName = sessionNames.get(sessionId);
      const name = liveName ?? usage.title ?? shortSessionId(sessionId);
      const when = liveName ? activeSessionWhen(s.mtimeMs) : endedSessionWhen(s.mtimeMs);
      return { file: s.file, name, when, usage, cost: this.sessionCostOf(s.file, usage, spend), isPrimary: s.file === primary };
    });

    this.history.saveIfDue();

    const now = new Date();
    const todaySegment = this.showTodayCost ? ` · ${formatUsd(sumDays(spend, lastNDates(1, now)))} today` : "";
    const usage = primary ? usageByFile.get(primary) : undefined;

    if (!primary || !usage) {
      this.watcher?.close();
      this.watcher = undefined;
      this.currentFile = undefined;
      this.item.text = `$(hubot) no session${todaySegment}`;
      this.item.tooltip = this.buildNoSessionTooltip(spend, now);
      if (this.panel.isVisible) this.panel.update(panelSessions, spend);
      return;
    }

    this.ensureWatching(primary);

    const totalTokens =
      usage.inputTokens +
      usage.outputTokens +
      usage.cacheCreationTokens +
      usage.cacheReadTokens;

    const contextPct = Math.min(
      100,
      Math.round((usage.lastTurnInputTokens / usage.contextWindowTokens) * 100)
    );

    const cost = this.sessionCostOf(primary, usage, spend);
    const costLabel = cost === undefined ? "n/a" : formatUsd(cost);
    const modelSegment = this.showModel ? `$(dashboard) ${usage.model ?? "claude"} · ` : "";
    const compactionSegment =
      this.showCompactionCount && usage.compactionCount > 0 ? `$(sync) ${usage.compactionCount} · ` : "";

    this.item.text =
      `${modelSegment}` +
      `$(pulse) ${formatTokenCount(totalTokens)} tok · ` +
      `${contextPct}% ctx · ` +
      `${compactionSegment}` +
      `$(credit-card) ${costLabel}${todaySegment}`;
    this.item.tooltip = this.buildTooltip(usage, contextPct, costLabel, spend, now);

    if (this.panel.isVisible) {
      this.panel.update(panelSessions, spend);
    }
  }

  /** Cost of the turns this transcript owns (turns copied from a parent session excluded), falling back to a whole-file estimate. */
  private sessionCostOf(file: string, usage: UsageTotals, spend: SpendSummary): number | undefined {
    return spend.sessionCost.has(file) ? spend.sessionCost.get(file) : estimateCostUsd(usage, this.pricing);
  }

  private appendSpendLines(md: vscode.MarkdownString, spend: SpendSummary, now: Date): void {
    md.appendMarkdown(
      `- $(calendar) Today: ${formatUsd(sumDays(spend, lastNDates(1, now)))}\n` +
        `- $(calendar) This month: ${formatUsd(sumDays(spend, monthToDateDates(now)))}\n`
    );
  }

  private appendUnpricedNote(md: vscode.MarkdownString, spend: SpendSummary, now: Date): void {
    const unpriced = unpricedTurnCount(spend, now);
    if (unpriced > 0) {
      md.appendMarkdown(
        `\n_${unpriced} turn${unpriced === 1 ? "" : "s"} on unpriced models ${unpriced === 1 ? "is" : "are"} not included in today / this month._\n`
      );
    }
  }

  private buildNoSessionTooltip(spend: SpendSummary, now: Date): vscode.MarkdownString {
    const md = new vscode.MarkdownString();
    md.supportThemeIcons = true;
    md.appendMarkdown("**$(hubot) Claude Code Session**\n\n");
    md.appendMarkdown("No Claude Code session transcript found for this workspace.\n\n");
    this.appendSpendLines(md, spend, now);
    this.appendUnpricedNote(md, spend, now);
    md.appendMarkdown(`\nClick for the full session panel (all sessions, 7/30-day history).`);
    return md;
  }

  private buildTooltip(
    usage: UsageTotals,
    contextPct: number,
    costLabel: string,
    spend: SpendSummary,
    now: Date
  ): vscode.MarkdownString {
    const md = new vscode.MarkdownString();
    md.supportThemeIcons = true;
    md.appendMarkdown("**$(hubot) Claude Code Session**\n\n");
    md.appendMarkdown(`- $(dashboard) Model: ${usage.model ?? "unknown"}\n`);
    md.appendMarkdown(`- $(arrow-down) Input tokens: ${usage.inputTokens.toLocaleString()}\n`);
    md.appendMarkdown(`- $(arrow-up) Output tokens: ${usage.outputTokens.toLocaleString()}\n`);
    md.appendMarkdown(`- $(save) Cache write: ${usage.cacheCreationTokens.toLocaleString()}\n`);
    md.appendMarkdown(`- $(history) Cache read: ${usage.cacheReadTokens.toLocaleString()}\n`);
    md.appendMarkdown(`- $(graph-line) Context used (last turn): ~${contextPct}%\n`);
    if (usage.compactionCount > 0) {
      md.appendMarkdown(
        `- $(sync) Compacted ${usage.compactionCount}x this session ` +
          `(${usage.manualCompactionCount} manual /compact · ${usage.autoCompactionCount} auto)\n`
      );
    }
    md.appendMarkdown(`- $(credit-card) Estimated cost (this session): ${costLabel}\n`);
    this.appendSpendLines(md, spend, now);
    md.appendMarkdown(`\nTranscript: \`${this.currentFile}\`\n`);
    this.appendUnpricedNote(md, spend, now);
    if (costLabel === "n/a") {
      md.appendMarkdown(
        "\n_Unknown model — set `claudeSimpleStatsBar.pricing` to enable a cost estimate for it._"
      );
    }
    md.appendMarkdown(`\n\nClick for the full session panel (all sessions, 7/30-day history).`);
    return md;
  }

  openPanel(): void {
    this.lastScanMs = 0;
    this.panel.reveal();
    this.refresh();
  }

  async switchPrimarySession(): Promise<void> {
    const sessions = this.sessionManager.listSessions();
    if (sessions.length === 0) {
      vscode.window.showInformationMessage(
        "No Claude Code session transcripts found for this workspace."
      );
      return;
    }

    const sessionNames = loadSessionNames();
    const items = sessions.map((s) => {
      const sessionId = path.basename(s.file, ".jsonl");
      return {
        label: sessionNames.get(sessionId) ?? shortSessionId(sessionId),
        description: new Date(s.mtimeMs).toLocaleString(),
        file: s.file,
      };
    });

    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: "Select the session to treat as primary",
    });
    if (!picked) return;

    this.sessionManager.setManualPrimary(picked.file);
    this.refresh();
  }

  dispose(): void {
    this.disposed = true;
    this.history.save();
    this.watcher?.close();
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.panel.dispose();
    this.item.dispose();
  }
}
