import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const catalogue = readFileSync(new URL('../../docs/UI-DETAIL-CHECKS.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

interface Entry { id: string; body: string }

function entries(markdown: string): Entry[] {
  return markdown.split(/\n(?=#{2,3} )/).flatMap(section => {
    const id = /^### ((?:UI|V)-\d+[a-z]?) /.exec(section)?.[1];
    return id ? [{ id, body: section }] : [];
  });
}

/** What makes an entry unusable as a check: a repeated id, or nothing to look for. */
function problems(markdown: string): string[] {
  const seen = new Set<string>();
  return entries(markdown).flatMap(({ id, body }) => {
    const found: string[] = [];
    if (seen.has(id)) found.push(`${id} is repeated`);
    seen.add(id);
    if (!/\*\*(?:Check|Detect|Pass)/.test(body)) found.push(`${id} says neither how to detect it nor when it passes`);
    return found;
  });
}

describe('the UI detail catalogue', () => {
  it('has unique ids and a way to check every entry', () => {
    expect(entries(catalogue).length).toBeGreaterThan(50);
    expect(problems(catalogue)).toEqual([]);
  });

  it('reports a repeated id and an entry without a check', () => {
    const broken = '# T\n### UI-01 One\n- **Pass:** ok\n### UI-01 Two\n- **Symptom:** bad\n';
    expect(problems(broken)).toEqual(['UI-01 is repeated', 'UI-01 says neither how to detect it nor when it passes']);
  });
});
