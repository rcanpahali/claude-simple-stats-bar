# Changelog

## 0.9.2

### Patch Changes

- 08e479f: Added built-in pricing for `claude-opus-5-6` ($4 input / $20 output, $5 cache write, $0.20 cache read) and `claude-sonnet-5-6` ($2 input / $10 output, $2.50 cache write, $0.10 cache read), so sessions on these models show a cost instead of `n/a`.

## 0.9.1

### Patch Changes

- 9a0a778: Today's spend, this month's spend, the 7/30-day chart and spend by model now cover every Claude Code project on the device instead of only the open workspace, so the figures no longer change when you switch projects. The status bar also keeps showing `$X today` when the workspace has no session, and the "this workspace" / "a session counts toward the day it started" notes are gone from the tooltip and panel. The sessions list is still per workspace. The first scan after updating reads every project's recent transcripts once, in the background.
- 9a0a778: Reading Claude Code transcripts now uses far less memory and is about twice as fast: files are read in small chunks and only the lines holding token usage, compactions and titles are parsed, instead of loading each whole transcript (often tens of MB) into memory. This matters most for the first scan of all projects after updating.
- 9a0a778: The panel's sessions list now shows each session's title (the name set with `/rename`, or the one Claude Code generated) instead of a short id for sessions that have ended, with `last active` / `ended` on a second line so a long title never hides it. A session without any title still shows its short id.
- 9a0a778: Spend is now counted on the day each turn actually happened, instead of crediting a session's whole cost to the day it started. A session that stays open past midnight, or for several days, now shows what it spent today in today's figure, and the 7/30-day chart splits it across the days it ran.

## 0.9.0

### Minor Changes

- Simplified the README so it describes only what you see and can do: removed the cost-rounding note and the internal polling, throttling and de-duplication details from the data-source section.

## 0.8.0

### Minor Changes

- 7241fb0: Show today's spend for the workspace after the session cost in the status bar (`$X today`), hideable with the new `claudeSimpleStatsBar.showTodayCost` setting (default `true`); the tooltip and session panel now show today and this month (calendar month-to-date) for the workspace, and a session's whole cost counts toward the day it started. Subagent runs now count toward the session that spawned them, turns copied into a resumed or forked session are counted once (so per-session costs no longer include the parent session's turns), and turns on models without a price are counted as $0 with a note saying how many.
- 7241fb0: Remove the 6-segment context fill bar and the CALM/MED/WARN/CRIT severity tag with its tier icons, along with the `claudeSimpleStatsBar.showContextBar` and `claudeSimpleStatsBar.showSeverityTag` settings; context is always shown as a plain `NN% ctx`.
- 7241fb0: Add a 7 days / 30 days toggle to the session panel's spend chart and per-model breakdown (default 7 days, remembered across restarts); spend history is kept for 35 days instead of 7, and rebuilt once from the transcripts still on disk on upgrade.

### Patch Changes

- 7241fb0: Show every cost in whole cents, truncated rather than rounded (`$3.687` now shows as `$3.68`) instead of three decimals.

## 0.7.0

### Minor Changes

- 10b63dd: Added a compaction count to the status bar, shown as `$(sync) N` between the context percentage and the cost once the session has compacted at least once. It is controlled by the new `claudeSimpleStatsBar.showCompactionCount` setting (default `true`). The count is now exact: it reads Claude Code's own `compact_boundary` transcript entries instead of guessing from token drops, so it no longer misses compactions or reports false ones. The tooltip and session panel show the split between manual `/compact` and auto-compact and drop the "~" and "(heuristic)" wording.

## 0.6.0

### Minor Changes

- 7039d9a: Added `claude-fable-5-2` to `DEFAULT_PRICING` ($8/$40 per MTok input/output, $10 5-minute cache write, $0.20 cache read), matching Anthropic's published rates for Claude Fable 5.2.

### Patch Changes

- b685b55: Removed the editor-stats status bar item (active file path, cursor line/column, and line count) that the extension added alongside the Claude segment. The extension now adds only the Claude session segment to the status bar.

## 0.5.0

### Minor Changes

- Cost estimates now price 1-hour cache writes separately from 5-minute ones. Claude Code writes to the 1-hour cache, which Anthropic bills at 2x the input rate rather than the 1.25x of `cacheWritePerMillion`, so cache-write costs were previously underestimated by about 40%. The rate defaults to 2x `inputPerMillion` and can be overridden per model with the new optional `cacheWrite1hPerMillion` key in `claudeSimpleStatsBar.pricing`.

### Patch Changes

- Fixed token counts and cost estimates being inflated roughly 2-3x. Claude Code writes one transcript line per content block of an API response (thinking, text, each tool call), each repeating that response's full `usage`; the transcript parser now counts each `message.id` once. The stored 7-day spend history is discarded and rebuilt from the transcripts on disk, since its totals were inflated the same way.
- Fixed the status bar not finding any session for workspaces whose path contains characters other than letters, digits, and path separators (e.g. `my-site.com` or a `.claude/worktrees/...` folder). The transcript directory lookup now replaces every non-alphanumeric character with `-`, matching how Claude Code names its `~/.claude/projects/` folders.
- Fixed the status bar showing "no session" in a VS Code window with no folder open. Claude Code runs from the home directory in that case, so the extension now looks up that directory's transcripts when there are no workspace folders.

## 0.4.12

### Patch Changes

- Corrected the default `claude-sonnet-5-5` cache read rate from $0.20 to $0.10 per million tokens, and added default pricing for `claude-haiku-5-5` ($0.10 input / $0.50 output / $0.125 cache write / $0.01 cache read per million tokens, the rates for prompts up to 100,000 tokens).

## 0.4.11

### Patch Changes

- Added default pricing for `claude-sonnet-5-5` ($2 input / $10 output / $2.50 cache write / $0.20 cache read per million tokens), so Sonnet 5.5 sessions now show a cost estimate without a `claudeSimpleStatsBar.pricing` override.

## 0.4.10

### Patch Changes

- Added `claude-opus-5-5` to `DEFAULT_PRICING` ($4/$20 per MTok input/output, $5 5-minute cache write, $0.20 cache read) and to `DEFAULT_CONTEXT_WINDOW_TOKENS` (1M tokens), matching Anthropic's published rates for Claude Opus 5.5.

## 0.4.9

### Patch Changes

- Add `claude-sonnet-4-6` to the built-in pricing defaults ($3/$15 per 1M input/output, $3.75 cache write, $0.30 cache read), so sessions and history entries on that model get a cost estimate instead of none. Also add `claude-sonnet-4-6` and `claude-fable-5-1` to the built-in context window defaults (1M tokens each).

## 0.4.8

### Patch Changes

- d955bd5: Added `claude-fable-5-1` to `DEFAULT_PRICING` ($10/$50 per MTok input/output, $12.50 5-minute cache write, $0.25 cache read), matching Anthropic's published rates for Claude Fable 5.1.

## 0.4.7

### Patch Changes

- Replaced the manual `prepare-release` skill with a `release-it` + `@changesets/cli` pipeline. `npm run release` now consumes queued changesets, bumps the version, and rewrites `CHANGELOG.md`, then creates a GitHub Release that triggers automatic publishing to the VS Code Marketplace and Open VSX.

## 0.4.6

### Patch Changes

- **Changed:** `claudeSimpleStatsBar.showModel` and `claudeSimpleStatsBar.showSeverityTag` now default to `false`, so the status bar shows just tokens, context percentage, and cost out of the box. Turn either on to add back the model name or the CALM/MED/WARN/CRIT tag.

## 0.4.5

### Patch Changes

- **Added:** `claudeSimpleStatsBar.showModel` and `claudeSimpleStatsBar.showSeverityTag` settings, both on by default. Turn `showModel` off to hide the model name (and its icon) from the status bar; turn `showSeverityTag` off to hide the CALM/MED/WARN/CRIT tag (and its icon), leaving just the bare percentage.

## 0.4.4

### Patch Changes

- **Fixed:** README images on the Marketplace listing pointed at `.../raw/HEAD/docs/images/*.png`, which 404s — `vsce` infers the branch for these links from the local git checkout, and the publish workflow's `actions/checkout` leaves it in a detached-HEAD state. `vsce package` now runs with `--githubBranch main` so the links always resolve to `main` regardless of checkout state.

## 0.4.3

### Patch Changes

- **Changed:** Updated `claude-sonnet-5` default pricing to $2/$10 per million input/output tokens (from $3/$15).
- **Fixed:** The "Last 7 days" chart and "Spend by model" breakdown in the session panel now attribute each turn's cost to the calendar day it actually happened on (read from the transcript's own per-turn timestamp), instead of the day the extension first observed it. Previously, any transcript predating the extension's tracking of it — a fresh install, or a workspace whose history file had gone missing — had its entire lifetime spend dumped onto "today," while the days that spend actually happened on showed $0.00. Existing `history.json` files from before this fix are discarded once and rebuilt from transcripts on next launch.

## 0.4.2

### Patch Changes

- **Changed:** `claudeSimpleStatsBar.showContextBar` now defaults to `false`, so the context-usage segment shows just the icon, tag, and percentage out of the box. Turn it on to bring the 6-segment fill bar back.

## 0.4.1

### Patch Changes

- **Added:** Badge row in the README: Marketplace and Open VSX version, supported VS Code engine, license, GitHub Sponsors, and Buy Me a Coffee.

## 0.4.0

### Minor Changes

- **Added:** `claudeSimpleStatsBar.showContextBar` setting to hide the 6-segment fill bar while keeping the severity icon, tag, and percentage.
- **Added:** "Extension Settings" button in the session panel, opening the Settings UI filtered to this extension.
- **Changed:** Renamed all command and setting ids from `claudeStatusline.*` to `claudeSimpleStatsBar.*` to match the extension's display name, superseding the 0.3.0 decision to leave them unchanged — update any existing `settings.json`/`keybindings.json` entries.
- **Changed:** Rewrote the README for the Marketplace listing and moved version history into this changelog.
- **Changed:** Updated the extension icon.
- **Changed:** Context-usage indicator now shows a 6-segment fill bar and a `CALM`/`MED`/`WARN`/`CRIT` severity tag, replacing the icon-only escalation (calm <50%, medium 50–69%, warning 70–89%, critical ≥90%). The severity icon sits next to the tag; the segment's leading icon is now always `$(dashboard)`.
- **Changed:** Hover tooltip's "Context used" line now shows just the percentage (e.g. `~58%`) instead of repeating the status bar's severity tag and fill bar — that escalation is status-bar-only. Its Model line also now uses the same `$(dashboard)` icon as the status bar, replacing a mismatched one.
- **Changed:** `claudeSimpleStatsBar.contextWindowTokens` now defaults to `0`, which auto-detects the context window from the transcript's model (1,000,000 for Sonnet/Opus/Fable, 200,000 for Haiku 4.5) instead of always assuming 1,000,000; set it to a nonzero value to override.
- **Changed:** "Switch Primary Session" (and the panel's "Make primary") now persists the pinned session in workspace state, surviving a VS Code restart.
- **Changed:** Trimmed settings descriptions for brevity.
- **Changed:** Session panel rows now show a timestamp next to the name to distinguish concurrent or same-named sessions: `last active <time>` for sessions with a live CLI process, and a scaled `ended <time>` for those without one — a clock time today, "yesterday" plus a clock time, or a full date with weekday (and year, if not this year).
- **Removed:** `claudeSimpleStatsBar.sessionFile` setting — pinning a session is now handled entirely by "Switch Primary Session" / "Make primary", which persists across restarts.
- **Removed:** `claudeSimpleStatsBar.enabled` setting — disabling just the Claude segment while keeping this extension's editor-stats segment is no longer possible; disable the whole extension from the Extensions list instead.

## 0.3.0

### Minor Changes

- **Added:** Multi-session tracking: every Claude Code transcript found in the workspace is detected, with a switchable "primary" session.
- **Added:** Session panel (`Claude Simple Stats Bar: Open Session Panel`) showing sessions in the workspace, 7-day spend history, and per-model spend.
- **Added:** `Claude Simple Stats Bar: Switch Primary Session` command.
- **Added:** Compaction detection heuristic, surfaced in the session panel.
- **Added:** `claudeStatusline.pricing` setting for configuring or overriding per-model cost rates.
- **Changed:** Renamed the extension from "Claude Statusline" to "Claude Simple Stats Bar" (command and setting ids are unchanged, so existing `settings.json` entries keep working).

## 0.2.0

### Minor Changes

- **Added:** Initial release: status bar item showing model, total tokens, context-window usage %, and estimated cost for the active Claude Code session.
- **Added:** Auto-detection of the current workspace's transcript under `~/.claude/projects/`.
- **Added:** `claudeStatusline.enabled`, `claudeStatusline.pollIntervalMs`, `claudeStatusline.contextWindowTokens`, and `claudeStatusline.sessionFile` settings.
- **Added:** `Claude Simple Stats Bar: Refresh` command.
