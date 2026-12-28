import { expect, it } from 'vitest';
import { parseArgs } from '../../src/cli/args.js';
import { main } from '../../src/cli/index.js';

it.each(['', ' ', '/tmp/code', 'C:/code', 'C:\\code', '\\\\server\\share', '..', 'apps/../secret', '..\\secret', ':(glob)/tmp/*', ':(top)../secret', ':'])('rejects unsafe pathspec %j', value => {
  expect(() => parseArgs(['review', '--paths', value])).toThrow();
});
it('parses repeated paths with a diff range', () => {
  expect(parseArgs(['review', '--diff', 'base...HEAD', '--paths', 'apps/api', '--paths=apps/web/**']).flags)
    .toMatchObject({ diff: 'base...HEAD', paths: ['apps/api', 'apps/web/**'] });
});
it('documents paths in help', async () => {
  let out = '';
  expect(await main(['review', '--help'], { out: text => { out += text; }, err() {} })).toBe(0);
  expect(out).toContain('--paths <pathspec>');
});
it.each(['runtime', 'refactor', 'bughunt', 'contract', 'redesign'])('rejects paths for unsupported %s mode', async mode => {
  let err = '';
  expect(await main(['review', '--mode', mode, '--paths', 'src'], { out() {}, err: text => { err += text; } })).toBe(2);
  expect(err).toMatch(/--paths|--rules/);
});
