---
"claude-simple-stats-bar": minor
---

Show today's spend for the workspace after the session cost in the status bar (`$X today`), hideable with the new `claudeSimpleStatsBar.showTodayCost` setting (default `true`); the tooltip and session panel now show today and this month (calendar month-to-date) for the workspace, and a session's whole cost counts toward the day it started. Subagent runs now count toward the session that spawned them, turns copied into a resumed or forked session are counted once (so per-session costs no longer include the parent session's turns), and turns on models without a price are counted as $0 with a note saying how many.
