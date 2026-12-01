import { cleanDiff } from './diff.js';
import type { CommandRunner, ReviewContext } from '../types/index.js';
import { changedFiles, diffRange, mergeBase, requireWorktreeRoot, revParse } from './git.js';

export const MAX_DIFF_BYTES = 512 * 1024;
export const DIFF_TRUNCATION_MARKER = '\n[Quorum: diff truncated at 512 KiB]\n';

export async function buildReviewContext({ base, head, cwd, mode, runner, exactBase = false, includeSnapshots = false, paths = [] }: {
  base: string; head: string; cwd: string; mode: ReviewContext['mode']; exactBase?: boolean; runner: CommandRunner; includeSnapshots?: boolean; paths?: string[];
}): Promise<ReviewContext> {
  const requestedBaseCommit = await revParse(base, cwd, runner);
  const headCommit = await revParse(head, cwd, runner);
  const root = await requireWorktreeRoot(cwd, runner);
  const mergeBaseCommit = await mergeBase(requestedBaseCommit, headCommit, root, runner);
  const baseCommit = exactBase ? requestedBaseCommit : mergeBaseCommit;
  const range = `${baseCommit}..${headCommit}`;
  return { mode, mergeBaseCommit, ...await buildReviewDiff(range, root, runner, includeSnapshots, paths), baseCommit, requestedBaseCommit, headCommit, worktreeRoot: root,
    touchedFiles: (await changedFiles(range, root, runner, paths)).map(file => file.path) };
}

/** Select snapshots before applying either the command-output or review byte cap. */
export async function buildReviewDiff(range: string, cwd: string, runner: CommandRunner, includeSnapshots = false, paths: string[] = []) {
  const raw = Buffer.from(await diffRange(range, cwd, runner, includeSnapshots, paths));
  let end = MAX_DIFF_BYTES - Buffer.byteLength(DIFF_TRUNCATION_MARKER);
  while (end > 0 && (raw[end]! & 0xc0) === 0x80) end--;
  const diff = raw.length > MAX_DIFF_BYTES
    ? raw.subarray(0, end).toString('utf8') + DIFF_TRUNCATION_MARKER : raw.toString('utf8');
  return { diff, diffTruncated: raw.length > MAX_DIFF_BYTES || cleanDiff(diff).truncated, includeSnapshots };
}
