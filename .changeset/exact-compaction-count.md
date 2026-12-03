---
"claude-simple-stats-bar": minor
---

Added a compaction count to the status bar, shown as `$(sync) N` between the context percentage and the cost once the session has compacted at least once. It is controlled by the new `claudeSimpleStatsBar.showCompactionCount` setting (default `true`). The count is now exact: it reads Claude Code's own `compact_boundary` transcript entries instead of guessing from token drops, so it no longer misses compactions or reports false ones. The tooltip and session panel show the split between manual `/compact` and auto-compact and drop the "~" and "(heuristic)" wording.
