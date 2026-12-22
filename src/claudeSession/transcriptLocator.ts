import * as fs from "fs";
import * as os from "os";
import * as path from "path";

/**
 * Claude Code stores per-workspace session transcripts under
 * ~/.claude/projects/<slug>/<session-id>.jsonl, where <slug> is the
 * workspace's absolute path with every non-alphanumeric character
 * (separators, dots, spaces, underscores, ...) replaced by "-".
 * This mirrors observed on-disk layout, not a documented public API,
 * so treat it as best-effort and expect it to need updates if Claude
 * Code changes its storage format.
 */
function encodeWorkspacePath(workspacePath: string): string {
  return workspacePath.replace(/[^a-zA-Z0-9]/g, "-");
}

export function findProjectTranscriptDir(
  workspacePath: string
): string | undefined {
  const slug = encodeWorkspacePath(workspacePath);
  const dir = path.join(os.homedir(), ".claude", "projects", slug);
  return fs.existsSync(dir) ? dir : undefined;
}

/** Resolves transcript directories for every folder in a (possibly multi-root) workspace. */
export function findAllProjectTranscriptDirs(
  workspacePaths: readonly string[]
): string[] {
  const dirs = new Set<string>();
  for (const workspacePath of workspacePaths) {
    const dir = findProjectTranscriptDir(workspacePath);
    if (dir) dirs.add(dir);
  }
  return [...dirs];
}

/** Every Claude Code project directory on this device, whichever workspace it belongs to. */
export function findEveryProjectTranscriptDir(): string[] {
  const root = path.join(os.homedir(), ".claude", "projects");
  try {
    return fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(root, entry.name));
  } catch {
    return [];
  }
}

export function findLatestTranscript(dir: string): string | undefined {
  const files = findAllTranscripts([dir]);
  return files[0]?.file;
}

export interface TranscriptFileInfo {
  file: string;
  mtimeMs: number;
  size: number;
  birthtimeMs: number;
  /** For a subagent transcript: the session transcript that spawned it. */
  parent?: string;
}

/**
 * Subagent runs (Task tool etc.) write their own transcripts next to the session that spawned them:
 * `<project>/<session-id>/subagents/agent-*.jsonl`. Their spend belongs to that parent session.
 */
export function findSessionSubagentTranscripts(sessionFile: string): TranscriptFileInfo[] {
  const dir = path.join(sessionFile.replace(/\.jsonl$/, ""), "subagents");
  const results = findAllTranscripts([dir]);
  return results.map((info) => ({ ...info, parent: sessionFile }));
}

/** Subagent transcripts of every session found directly under the given project directories. */
export function findSubagentTranscripts(projectDirs: readonly string[]): TranscriptFileInfo[] {
  const results: TranscriptFileInfo[] = [];
  for (const dir of projectDirs) {
    let sessionIds: string[];
    try {
      sessionIds = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      continue;
    }
    for (const id of sessionIds) {
      results.push(...findSessionSubagentTranscripts(path.join(dir, `${id}.jsonl`)));
    }
  }
  return results;
}

/** Lists every .jsonl transcript across the given directories, most recently modified first. */
export function findAllTranscripts(dirs: readonly string[]): TranscriptFileInfo[] {
  const results: TranscriptFileInfo[] = [];

  for (const dir of dirs) {
    let names: string[];
    try {
      names = fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".jsonl"))
        .map((entry) => entry.name);
    } catch {
      continue;
    }

    for (const name of names) {
      const full = path.join(dir, name);
      try {
        const stat = fs.statSync(full);
        results.push({ file: full, mtimeMs: stat.mtimeMs, size: stat.size, birthtimeMs: stat.birthtimeMs });
      } catch {
        continue;
      }
    }
  }

  return results.sort((a, b) => b.mtimeMs - a.mtimeMs);
}
