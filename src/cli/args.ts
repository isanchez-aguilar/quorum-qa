import { validatePathspecs } from '../context/git.js';
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const REVIEW_MODES = ['general', 'feature', 'redesign', 'bughunt', 'contract', 'refactor', 'runtime'] as const;

export interface ParsedFlags {
  force?: boolean;
  from?: string;
  finding?: string;
  reason?: string;
  expires?: string;
  verbose?: boolean;
  visual?: boolean;
  help?: boolean;
  version?: boolean;
  mode?: (typeof REVIEW_MODES)[number];
  radius?: number;
  min?: number;
  days?: number;
  diff?: string;
  paths?: string[];
  spec?: string;
  inventory?: string;
  images?: string;
  rules?: string;
  copy?: string;
  author?: string;
  since?: string;
  dryRun?: boolean;
  reproduce?: boolean;
  noHostPrompt?: boolean;
  allowUnproven?: boolean;
  probe?: boolean;
  json?: boolean;
  format?: 'json';
  out?: string;
  sarif?: string;
  noCache?: boolean;
  noChecks?: boolean;
  sequentialChecks?: boolean;
  trustHeadConfig?: boolean;
  mutation?: boolean;
  deterministicOnly?: boolean;
  allowApiChange?: boolean;
  strictFlows?: boolean;
}

export interface ParsedArgs {
  // 'help' and 'version' when only that flag was given; '' when there is no command at all.
  command: string;
  flags: ParsedFlags;
  positionals: string[];
}

type BooleanFlag = 'force' | 'verbose' | 'sequentialChecks' | 'visual' | 'strictFlows' | 'mutation' | 'help' | 'version' | 'dryRun' | 'reproduce' | 'noHostPrompt' | 'allowUnproven' | 'probe' | 'json' | 'noCache' | 'noChecks' | 'trustHeadConfig' | 'deterministicOnly' | 'allowApiChange';
type ValueFlag = 'paths' | 'from' | 'finding' | 'reason' | 'expires' | 'mode' | 'radius' | 'min' | 'days' | 'diff' | 'spec' | 'inventory' | 'images' | 'rules' | 'copy' | 'author' | 'since' | 'out' | 'sarif' | 'format';

const BOOLEAN_FLAGS: Record<string, BooleanFlag> = {
  force: 'force',
  verbose: 'verbose',
  visual: 'visual',
  'strict-flows': 'strictFlows',
  mutation: 'mutation',
  help: 'help',
  version: 'version',
  'dry-run': 'dryRun',
  'deterministic-only': 'deterministicOnly',
  'allow-api-change': 'allowApiChange',
  reproduce: 'reproduce',
  'no-host-prompt': 'noHostPrompt',
  'allow-unproven': 'allowUnproven',
  probe: 'probe',
  json: 'json',
  'no-cache': 'noCache',
  'no-checks': 'noChecks',
  'sequential-checks': 'sequentialChecks',
  'trust-head-config': 'trustHeadConfig',
};

const VALUE_FLAGS: Record<string, ValueFlag> = {
  from: 'from', finding: 'finding', reason: 'reason', expires: 'expires',
  format: 'format',
  min: 'min',
  days: 'days',
  radius: 'radius',
  mode: 'mode',
  diff: 'diff',
  paths: 'paths',
  spec: 'spec',
  inventory: 'inventory',
  images: 'images',
  rules: 'rules',
  copy: 'copy',
  author: 'author',
  since: 'since',
  out: 'out',
  sarif: 'sarif',
};

function has(table: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(table, key);
}

export function parseArgs(argv: string[]): ParsedArgs {
  const flags: ParsedFlags = {};
  const positionals: string[] = [];
  let command: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;

    if (!token.startsWith('-')) {
      if (command === undefined) command = token;
      else positionals.push(token);
      continue;
    }

    if (!token.startsWith('--') || token.length === 2) {
      throw new UsageError(`Unknown option: ${token}`);
    }

    const eq = token.indexOf('=');
    const name = eq === -1 ? token.slice(2) : token.slice(2, eq);
    const inlineValue = eq === -1 ? undefined : token.slice(eq + 1);

    if (has(BOOLEAN_FLAGS, name)) {
      if (inlineValue !== undefined) {
        throw new UsageError(`Option --${name} does not take a value.`);
      }
      const key = BOOLEAN_FLAGS[name] as BooleanFlag;
      flags[key] = true;
      continue;
    }

    if (has(VALUE_FLAGS, name)) {
      const key = VALUE_FLAGS[name] as ValueFlag;
      if (key !== 'paths' && flags[key] !== undefined) {
        throw new UsageError(`Option --${name} was given more than once.`);
      }
      let value = inlineValue;
      if (value === undefined) {
        const next = argv[i + 1];
        if (next === undefined || (next.startsWith('-') && next !== '-' && !(key === 'radius' && /^-\d/.test(next)))) {
          throw new UsageError(`Option --${name} needs a value.`);
        }
        value = next;
        i++;
      }
      if (value === '') {
        throw new UsageError(`Option --${name} needs a non-empty value.`);
      }
      if (key === 'paths') {
        try { validatePathspecs([value]); } catch (error) { throw new UsageError((error as Error).message); }
        (flags.paths ??= []).push(value);
      } else if (key === 'mode') {
        if (!(REVIEW_MODES as readonly string[]).includes(value)) {
          throw new UsageError(
            `Unknown mode "${value}". Allowed modes: ${REVIEW_MODES.join(', ')}.`,
          );
        }
        flags.mode = value as (typeof REVIEW_MODES)[number];
      } else if (key === 'format') {
        if (value !== 'json') throw new UsageError('--format must be json.');
        flags.format = value;
      } else if (key === 'radius') {
        if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new UsageError('--radius must be an integer.');
        flags.radius = Math.min(200, Math.max(1, Number(value)));
      } else if (key === 'min' || key === 'days') {
        const [min, max] = key === 'min' ? [2, 50] : [1, 3650];
        if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min! || Number(value) > max!) {
          throw new UsageError(`--${key} must be an integer between ${min} and ${max}.`);
        }
        flags[key] = Number(value);
      } else {
        flags[key] = value;
      }
      continue;
    }

    throw new UsageError(`Unknown option: --${name}`);
  }

  if (command === undefined) {
    if (flags.help) command = 'help';
    else if (flags.version) command = 'version';
    else command = '';
  }

  if (flags.mode === 'bughunt') flags.radius ??= 40;
  return { command, flags, positionals };
}
