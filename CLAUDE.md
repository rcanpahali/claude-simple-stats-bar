# CLAUDE.md

Instructions for Claude Code when working in this repo.

## Prototype before implementing visual changes

Any visual change to the status bar item or its tooltip — bar style, icons, severity tiers, spacing, colors — gets prototyped before it gets implemented:

1. Update the HTML prototype under `prototypes/` (currently `prototypes/rule-ticks.html`, which covers the status bar, tooltip, and session panel previews as tabs sharing one slider) to show the change.
2. Get explicit sign-off on the prototype from whoever asked for it.
3. Only then implement it in `src/claudeSession/claudeStatusBar.ts`.
4. If the change affects a screenshot in `docs/images/` (referenced from README.md), regenerate it from the now-updated prototype (see "Screenshots always come from the prototype" below) and update the README's alt text/caption if it describes what changed.

Don't skip straight to step 3 from a description of the change, even a precise one — the point is seeing and reacting to the actual rendered result first.

This does not apply to non-visual changes (bug fixes, refactors, new settings, parsing logic, etc.) — only to anything that changes what the status bar or tooltip look like. Step 4 doesn't apply either if nothing in `docs/images/` shows the changed area.

Prototypes stay in the repo (`prototypes/`, excluded from the packaged VSIX via `.vscodeignore`), not published as external links.

## Screenshots always come from the prototype, never a live run

Any doc screenshot (`docs/images/*.png`) is captured from `prototypes/rule-ticks.html`, not from launching the actual extension. Use `npm run screenshot <bar|tooltip|panel> <output-path>` — it headlessly renders the prototype with Playwright and screenshots one tab's stage element. This keeps screenshots reproducible and free of real session data (transcript paths, costs, project names) that a live run would expose.

## README is for end users, not implementation details

`README.md` (and anything else under `docs/` the Marketplace page shows) describes what the user sees and can do - not how the extension computes it. Before adding or editing a README line, ask: would someone using the status bar act on this or be confused without it? If not, leave it out.

Keep out of the README:

- Rounding, truncation, or formatting internals (e.g. "costs are truncated to whole cents (`$3.687` shows as `$3.68`)").
- Throttle/poll/debounce timings, caching, and re-parse strategy.
- De-duplication, parsing, or file-layout mechanics beyond the one-line "where the data comes from" explanation.
- Internal identifiers, function names, or file paths in `src/`.

This detail belongs in code comments or the CHANGELOG entry. When a changeset describes an internal behavior like this, the changeset can keep it - the README should not.

## Changesets, not CHANGELOG.md edits or version bumps

Every user-facing change to the shipped extension (new setting, behavior change, fix) gets a changeset: add a file to `.changeset/` right after making the change, named `<kebab-case-description>.md`:

```md
---
"claude-simple-stats-bar": patch
---

Full-sentence description of the change, in the same style as existing CHANGELOG.md entries (names the exact setting/behavior, states default and what it does).
```

Choosing the bump type — the version is `0.x`, so `minor` bumps the middle number (0.8.0 → 0.9.0) and is a real feature release; don't reach for it by habit:

- `patch` (the default): bug fixes, wording/doc tweaks that users see in the extension, small behavior adjustments, pricing rate corrections.
- `minor`: only a new setting or a new capability users can see or use (new status bar segment, new panel feature). Removing a setting or feature also counts.
- `major`: only if the user explicitly says so.
- No changeset at all: changes that don't touch the shipped extension — README/docs-only edits, CLAUDE.md, prototypes, scripts, CI, refactors with no behavior change. Don't create a release just for these.

If unsure between `patch` and `minor`, choose `patch`. If a change would have you write `minor`, say so to the user when you add the changeset so they can veto it before release.

Never edit `CHANGELOG.md` directly and never bump `version` in `package.json` — `npm run release` (see below) consumes every pending changeset and does both, run only when the user explicitly asks for a release.

## Releasing

`npm run release` runs `release-it`, which: consumes every file in `.changeset/` and bumps the version and `CHANGELOG.md` (via `changeset version`), commits, tags, and pushes, then creates a GitHub Release. That Release publishing triggers the `Publish Extension` GitHub Actions workflow (`.github/workflows/publish.yml`), which builds the `.vsix` and publishes it to the VS Code Marketplace and Open VSX. Requires the `gh` CLI to be authenticated locally (`release-it` picks up `gh auth token` for creating the GitHub Release).

## Think twice before touching disk reads or writes

Transcripts are huge (up to tens of MB each, ~95% tool output we never use) and the extension lives inside the user's editor. When changing anything that reads or writes files: check metadata (`stat`) before content, never load a whole file into memory, screen lines before `JSON.parse`, don't rewrite a store more often than needed, and measure time and peak memory on real `~/.claude/projects` data before calling it done.

## Keeping model pricing current

Run the `update-pricing` skill (`.claude/skills/update-pricing/`) to reconcile `DEFAULT_PRICING` in `src/claudeSession/pricing.ts` against Anthropic's currently published rates.
