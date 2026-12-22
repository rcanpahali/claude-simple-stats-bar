# Claude Simple Stats Bar (VS Code)

[![Visual Studio Marketplace Version](https://vsmarketplacebadges.dev/version/rcanpahali.claude-simple-stats-bar.svg)](https://marketplace.visualstudio.com/items?itemName=rcanpahali.claude-simple-stats-bar)
[![Open VSX Version](https://img.shields.io/open-vsx/v/rcanpahali/claude-simple-stats-bar)](https://open-vsx.org/extension/rcanpahali/claude-simple-stats-bar)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.90.0-blue?logo=visualstudiocode)](https://code.visualstudio.com/)
[![License: MIT](https://img.shields.io/github/license/rcanpahali/claude-simple-stats-bar)](LICENSE)

Claude Code has no built-in status bar for session stats - this extension fills that gap, showing tokens, context left, session cost, and what you've spent today across all your Claude Code projects live in VS Code.

![The Claude segment: total tokens, context used, compaction count, session cost, and today's spend](docs/images/statusbar-hero.png)

Minimal by default. Turn on `showModel` for the model name:

![The Claude segment with the model name turned on, in front of tokens, context percentage, compaction count, session cost, and today's spend](docs/images/statusbar-full.png)

## Features

- Live status bar segment: tokens, context %, session cost, and today's spend across all your projects.
- Hover for the token breakdown and this month's spend.
- Click for a session panel with a 7 or 30-day spend chart and spend by model.
- Configurable pricing and poll interval.

## Claude segment

- **Context %** is your last message only, not the whole session - it tells you whether your next message will fit.
- **`$X today`** is your spend since midnight across every project on this machine, so it reads the same whichever project you switch to (subagent runs included). Hide it with `showTodayCost`.
- **Compaction count** appears once the session compacts (manual and auto-compact combined).

## Session panel

Click the segment, or run **Claude Simple Stats Bar: Open Session Panel**:

![Session panel showing sessions in this workspace with their titles and last-active/ended timestamps, a "Show more sessions" link, an Extension Settings button, a compaction note, today's and this month's spend, a 7/30-day spend chart, and spend by model](docs/images/panel-anatomy.png)

1. **Sessions in this workspace** - every transcript found here, with the primary one marked. Each row shows the session's title (the name you gave it with `/rename`, or the one Claude Code generated) with a timestamp underneath: `last active <time>` for a still-running session, or a scaled `ended <time>` for one that's finished. A session with no title shows a short id instead. Only the 6 most recent show by default - click **Show more sessions** to reveal the rest. With more than one session running, use **Make primary**, or the **Switch Primary Session** command, to pick which one shows in the status bar - the pick persists across VS Code restarts.
2. **Today / This month** - spend across all your projects, with this month meaning the calendar month so far. Turns on models without a price count as $0, and a note says how many.
3. **Last 7 / 30 days** - a spend chart and per-model breakdown for the range picked with the **7 days / 30 days** toggle (remembered across restarts, default 7). Kept locally for 35 days; Claude Code itself deletes transcripts after about 30 days, so a first run can only show what is still on disk.
4. **Compaction** - how many times the session has compacted, split into manual `/compact` and auto-compact, and when the last one happened.

## Hover tooltip

Hover the segment for a per-category token breakdown, this session's estimated cost, your spend today and this month across all projects, and the transcript path. Turns on models without a price count as $0, and a note says how many:

![Tooltip shown when hovering over the Claude segment, with a per-category token breakdown, session cost, today's and this month's spend, and the transcript path](docs/images/statusbar-hover.png)

## Where the data comes from

There's no public API for Claude Code session telemetry. This extension reads the same `.jsonl` transcript files Claude Code already writes to disk, under `~/.claude/projects/<workspace-path-with-slashes-replaced-by-dashes>/<session-id>.jsonl`. The sessions list comes from the matching directory of every folder in a (possibly multi-root) workspace, and the most recently modified file is the primary session, kept up to date as it changes. Spend (today, this month, the 7/30-day chart and spend by model) is totalled from every project folder under `~/.claude/projects`, not just this workspace's. Subagent runs count toward the session that spawned them.

## Requirements

- VS Code 1.90 or newer.
- The Claude Code CLI, writing transcripts locally under `~/.claude/projects/`. This extension has no other data source.

## Settings

| Setting                                    | Default | What it does                                                              |
| ------------------------------------------ | ------- | ------------------------------------------------------------------------- |
| `claudeSimpleStatsBar.pollIntervalMs`      | `2000`  | How often to re-check the transcript file.                                |
| `claudeSimpleStatsBar.contextWindowTokens` | `0`     | Override the model's context window size. `0` auto-detects.               |
| `claudeSimpleStatsBar.showModel`           | `false` | Show the model name in the status bar.                                    |
| `claudeSimpleStatsBar.showCompactionCount` | `true`  | Show the compaction count after the context %, once the session compacts. |
| `claudeSimpleStatsBar.showTodayCost`       | `true`  | Show today's spend (all projects) after the session cost.                 |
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
