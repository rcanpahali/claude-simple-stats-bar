import * as vscode from "vscode";
import { ClaudeSessionStatusBar } from "./claudeSession/claudeStatusBar";

export function activate(context: vscode.ExtensionContext): void {
  const claudeBar = new ClaudeSessionStatusBar(context);
  context.subscriptions.push(claudeBar);

  context.subscriptions.push(
    vscode.commands.registerCommand("claudeSimpleStatsBar.refresh", () => claudeBar.refresh()),
    vscode.commands.registerCommand("claudeSimpleStatsBar.openPanel", () => claudeBar.openPanel()),
    vscode.commands.registerCommand("claudeSimpleStatsBar.switchPrimarySession", () =>
      claudeBar.switchPrimarySession()
    ),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("claudeSimpleStatsBar")) {
        claudeBar.reloadConfig();
      }
    })
  );
}

export function deactivate(): void {}
