---
"claude-simple-stats-bar": patch
---

Reading Claude Code transcripts now uses far less memory and is about twice as fast: files are read in small chunks and only the lines holding token usage, compactions and titles are parsed, instead of loading each whole transcript (often tens of MB) into memory. This matters most for the first scan of all projects after updating.
