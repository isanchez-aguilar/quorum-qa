import { expect, it, vi } from 'vitest';
import { buildReviewDiff, DIFF_TRUNCATION_MARKER, MAX_DIFF_BYTES } from '../../src/context/index.js';
import { diffRange } from '../../src/context/git.js';
import type { CommandRunner } from '../../src/types/index.js';

vi.mock('../../src/context/git.js', () => ({ diffRange: vi.fn() }));
const runner = vi.fn<CommandRunner>();

it.each([false, true])('preserves the exact byte boundary (includeSnapshots=%s)', async includeSnapshots => {
  const raw = 'x'.repeat(MAX_DIFF_BYTES);
  vi.mocked(diffRange).mockResolvedValueOnce(raw);
  const result = await buildReviewDiff('base..head', '.', runner, includeSnapshots);
  expect(result).toEqual({ diff: raw, diffTruncated: false, includeSnapshots });
  expect(diffRange).toHaveBeenLastCalledWith('base..head', '.', runner, includeSnapshots, []);
});

it('reserves the marker bytes without splitting UTF-8 when the selected diff exceeds the cap', async () => {
  const end = MAX_DIFF_BYTES - Buffer.byteLength(DIFF_TRUNCATION_MARKER);
  const prefix = 'x'.repeat(end - 1);
  vi.mocked(diffRange).mockResolvedValueOnce(prefix + '€'.repeat(20));
  const result = await buildReviewDiff('base..head', '.', runner);
  expect(result.diff).toBe(prefix + DIFF_TRUNCATION_MARKER);
  expect(Buffer.byteLength(result.diff)).toBeLessThanOrEqual(MAX_DIFF_BYTES);
  expect(result.diffTruncated).toBe(true);
});

it('retains upstream command-output truncation even below the review byte cap', async () => {
  const raw = 'synthetic diff\n[Quorum: command output truncated]\n';
  vi.mocked(diffRange).mockResolvedValueOnce(raw);
  expect(await buildReviewDiff('base..head', '.', runner)).toMatchObject({ diff: raw, diffTruncated: true });
});
