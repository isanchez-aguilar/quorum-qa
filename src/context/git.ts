import { canonicalPath } from '../paths.js';
import type { CommandRunner } from '../types/index.js';
import { resolveCommand } from '../checks/resolver.js';
import { CommandOutputLimitError } from '../process/runner.js';

export function validatePathspecs(paths: readonly string[]): void {
  for (const value of paths) {
    // Validate the pattern after Git's long or short magic prefix as well.
    const pattern = value.replace(/^:\([^)]*\)/, '').replace(/^:[/!^]+:?/, '');
    if (!pattern.trim() || /[\x00-\x1f\x7f]/.test(value)
      || /^[\\/]/.test(pattern) || /^[a-zA-Z]:/.test(pattern)
      || pattern.split(/[\\/]/).includes('..') || value === ':') {
      throw new Error(`Invalid pathspec: ${value}; use a non-empty repository-relative path without '..'.`);
    }
  }
}

export function validateRef(ref: string, allowRange = true): void {
  const name = (part: string) => /^[a-zA-Z0-9_][a-zA-Z0-9_./-]*$/.test(part)
    && !part.includes('..') && !part.includes('//') && !part.endsWith('.')
    && !part.endsWith('/') && !part.split('/').some(segment => segment.startsWith('.') || segment.endsWith('.lock'));
  // Ancestry suffixes like HEAD~1 or main~~ are allowed. '^' stays out: it is cmd.exe's
  // escape character, and refs reach git through cmd shims on Windows.
  const plain = (part: string) => {
    const match = /^(.*?)((?:~\d{0,4})*)$/.exec(part);
    return match !== null && name(match[1]!);
  };
  const parts = allowRange ? ref.split(/\.{2,3}/) : [ref];
  if (parts.length > 2 || !parts.every(plain)) throw new Error(`Invalid git ref: ${ref}`);
}

export async function git(args: string[], cwd: string, runner: CommandRunner) {
  const resolved = resolveCommand('git', ['-c', 'color.ui=false', '-c', 'core.quotePath=false', ...args], { cwd });
  return runner(resolved.file, resolved.args, { cwd, timeoutMs: 30_000,
    windowsVerbatimArguments: resolved.windowsVerbatimArguments });
}

async function output(args: string[], cwd: string, runner: CommandRunner): Promise<string> {
  const result = await git(args, cwd, runner);
  if (result.exitCode !== 0) throw new Error(`git ${args[0]} failed (${result.exitCode}): ${result.stderr}`);
  return result.stdout;
}

export async function revParse(ref: string, cwd: string, runner: CommandRunner): Promise<string> {
  validateRef(ref, false);
  return (await output(['rev-parse', '--verify', `${ref}^{commit}`], cwd, runner)).trim();
}

export async function mergeBase(base: string, head: string, cwd: string, runner: CommandRunner): Promise<string> {
  validateRef(base, false);
  validateRef(head, false);
  return (await output(['merge-base', base, head], cwd, runner)).trim();
}

export async function diffRange(range: string, cwd: string, runner: CommandRunner, includeSnapshots = true, paths: string[] = []): Promise<string> {
  validateRef(range);
  validatePathspecs(paths);
  await requireWorktreeRoot(cwd, runner);
  try {
    const excludes = includeSnapshots ? [] : [':(exclude,glob)**/*.snap', ':(exclude,glob)**/__snapshots__/**', ':(exclude,glob)**/meta/*_snapshot.json', ':(exclude,glob)**/meta/_journal.json'];
    return await output(['diff', ...DIFF_OPTIONS, '--unified=3', range, '--', ...paths, ...excludes], cwd, runner);
  } catch (error) {
    if (error instanceof CommandOutputLimitError && error.exitCode === 0) {
      return error.stdout + '\n[Quorum: command output truncated]\n';
    }
    throw error;
  }
}

export async function changedFiles(range: string, cwd: string, runner: CommandRunner, paths: string[] = []): Promise<Array<{ status: string; path: string }>> {
  validateRef(range);
  validatePathspecs(paths);
  await requireWorktreeRoot(cwd, runner);
  const text = await output(['diff', ...DIFF_OPTIONS, '--name-status', '-z', range, '--', ...paths], cwd, runner);
  const fields = text.split('\0');
  fields.pop();
  if (fields.length % 2) throw new Error('Incomplete git changed-files output');
  const files = [];
  for (let i = 0; i < fields.length; i += 2) files.push({ status: fields[i]!, path: fields[i + 1]! });
  return files;
}

export async function fileExistsAtCommit(commit: string, file: string, cwd: string, runner: CommandRunner): Promise<boolean> {
  validateRef(commit, false);
  await requireWorktreeRoot(cwd, runner);
  // Resolve the commit first so a missing revision is not mistaken for a new file.
  const sha = await revParse(commit, cwd, runner);
  if (!file || file.includes('\0')) throw new Error('Invalid git path');
  const result = await git(['cat-file', '-e', `${sha}:${file}`], cwd, runner);
  if (result.exitCode === 0) return true;
  if (result.exitCode === 128 || result.exitCode === 1) return false;
  throw new Error(`git cat-file failed (${result.exitCode}): ${result.stderr}`);
}

export async function worktreeRoot(cwd: string, runner: CommandRunner): Promise<string> {
  return canonicalPath((await output(['rev-parse', '--show-toplevel'], cwd, runner)).trim());
}

const DIFF_OPTIONS = ['--no-color', '--src-prefix=a/', '--dst-prefix=b/', '--no-renames', '--no-ext-diff', '--no-textconv'];

export async function requireWorktreeRoot(cwd: string, runner: CommandRunner): Promise<string> {
  const root = await worktreeRoot(cwd, runner);
  if (canonicalPath(cwd) !== canonicalPath(root)) throw new Error('cwd must be the repository root');
  return root;
}
