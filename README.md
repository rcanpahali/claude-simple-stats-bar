# Claude Simple Stats Bar (VS Code)

[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version/rcanpahali.claude-simple-stats-bar.svg)](https://marketplace.visualstudio.com/items?itemName=rcanpahali.claude-simple-stats-bar)
[![Open VSX Version](https://img.shields.io/open-vsx/v/rcanpahali/claude-simple-stats-bar)](https://open-vsx.org/extension/rcanpahali/claude-simple-stats-bar)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.90.0-blue?logo=visualstudiocode)](https://code.visualstudio.com/)
[![License: MIT](https://img.shields.io/github/license/rcanpahali/claude-simple-stats-bar)](LICENSE)

Claude Code has no built-in status bar for session stats - this extension fills that gap, showing model, tokens, context left, and cost live in VS Code.

![The Claude segment: total tokens, context used, compaction count, and estimated cost](docs/images/statusbar-hero.png)

Minimal by default. Turn on `showModel` and `showSeverityTag` for the model name and the severity tag:

![The Claude segment with the model name and severity tag turned on, in front of tokens, context percentage, compaction count, and cost](docs/images/statusbar-full.png)

## Features

- A status bar segment shows total tokens, context used, compaction count, and estimated cost - model name and severity tag are opt-in. It updates live as you chat.
- Hover the segment for a full token breakdown and the transcript path.
- Click the segment for a session panel listing every session in the workspace, a 7-day spend chart, and spend by model.
- Pricing and poll interval are both configurable.

## Where the data comes from

There's no public API for Claude Code session telemetry. This extension reads the same `.jsonl` transcript files Claude Code already writes to disk, under `~/.claude/projects/<workspace-path-with-slashes-replaced-by-dashes>/<session-id>.jsonl`. It scans every folder in a (possibly multi-root) workspace for a matching directory and picks the most recently modified file as primary, re-parsing it on file changes plus a periodic poll as a fallback.

## Requirements

- VS Code 1.90 or newer.
- The Claude Code CLI, writing transcripts locally under `~/.claude/projects/`. This extension has no other data source.

## Claude segment

Context % is just your last message, not the whole session. It tells you if your next message will fit, not how much you've used so far. The optional severity tag colors that percentage: CALM under 50%, MED 50-69%, WARN 70-89%, CRIT 90% or higher.

Once the session compacts, a sync icon and count appear after the context %. The count covers both manual `/compact` and auto-compact. Hover for the split.

Hover the segment for a per-category token breakdown and the transcript path:

![Tooltip shown when hovering over the Claude segment, with a per-category token breakdown and the transcript path](docs/images/statusbar-hover.png)

## Session panel

Click the segment, or run **Claude Simple Stats Bar: Open Session Panel**:

![Session panel showing sessions in this workspace with last-active/ended timestamps, a "Show more sessions" link, an Extension Settings button, a compaction note, a 7-day spend chart, and spend by model](docs/images/panel-anatomy.png)

1. **Sessions in this workspace** - every transcript found here, with the primary one marked. Each row shows a timestamp to tell sessions apart: `last active <time>` for a still-running session, or a scaled `ended <time>` for one that's finished. Only the 6 most recent show by default - click **Show more sessions** to reveal the rest. With more than one session running, use **Make primary**, or the **Switch Primary Session** command, to pick which one shows in the status bar - the pick persists across VS Code restarts.
2. **Last 7 days** - a spend chart and per-model breakdown, stored locally and pruned past 7 days.
3. **Compaction** - how many times the session has compacted, split into manual `/compact` and auto-compact, and when the last one happened.

## Settings

| Setting                                    | Default | What it does                                                              |
| ------------------------------------------ | ------- | ------------------------------------------------------------------------- |
| `claudeSimpleStatsBar.pollIntervalMs`      | `2000`  | How often to re-check the transcript file.                                |
| `claudeSimpleStatsBar.contextWindowTokens` | `0`     | Override the model's context window size. `0` auto-detects.               |
| `claudeSimpleStatsBar.showContextBar`      | `false` | Show the 6-segment fill bar next to the context-usage tag.                |
| `claudeSimpleStatsBar.showModel`           | `false` | Show the model name in the status bar.                                    |
| `claudeSimpleStatsBar.showSeverityTag`     | `false` | Show the CALM/MED/WARN/CRIT severity tag next to the context %.           |
| `claudeSimpleStatsBar.showCompactionCount` | `true`  | Show the compaction count after the context %, once the session compacts. |
| `claudeSimpleStatsBar.pricing`             | `{}`    | Per-model USD rates per 1M tokens. See [Cost estimates](#cost-estimates). |

## Commands

| Command                                           | What it does                                                           |
| ------------------------------------------------- | ---------------------------------------------------------------------- |
| `Claude Simple Stats Bar: Refresh`                | Force a re-read of the current transcript.                             |
| `Claude Simple Stats Bar: Open Session Panel`     | Open the webview panel (also bound to clicking the Claude segment).    |
| `Claude Simple Stats Bar: Switch Primary Session` | Pick which concurrent session in this workspace is tracked as primary. |

## Cost estimates

Built-in USD rates cover the current Sonnet/Opus/Haiku/Fable lineup (as of 2026-12), so cost works without setup. Treat it as a rough estimate, since pricing changes. Override or add a model's rate via `claudeSimpleStatsBar.pricing`:

```json
{
  "claudeSimpleStatsBar.pricing": {
    "claude-sonnet-5": {
      "inputPerMillion": 3,
      "outputPerMillion": 15,
      "cacheWritePerMillion": 3.75,
      "cacheReadPerMillion": 0.3
    }
  }
}
```

Models with neither a built-in default nor a configured entry show cost as `n/a`.

## Build from source

```bash
git clone https://github.com/rcanpahali/claude-simple-stats-bar.git
cd claude-simple-stats-bar
npm install && npm run package
code --install-extension claude-simple-stats-bar-*.vsix
```

Re-run `npm run package` after code changes and reinstall, or press `F5` to launch an Extension Development Host without installing anything.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

[![Sponsor](https://img.shields.io/github/sponsors/rcanpahali?logo=githubsponsors&label=Sponsor)](https://github.com/sponsors/rcanpahali)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/rcanpahali)
