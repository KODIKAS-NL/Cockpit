// Starting a program Cockpit runs on the user's behalf: the Claude CLI, the Tootega agent,
// ffmpeg. Every launch goes through here, so the rules hold in one place:
//
//  - Nothing starts in a folder VS Code has not trusted (Restricted Mode). Claude loads the
//    project's own settings and hooks, and a folder's settings must not pick what runs.
//  - The program is a bare name (looked up in PATH) or an absolute path. A relative path with a
//    separator (`./tools/x`) would resolve inside the project, so it is refused.
//  - No shell. On Windows `claude` is often a `.cmd` shim that Node refuses to run without one
//    (CVE-2024-27980); cross-spawn resolves it through PATHEXT and escapes the command line for
//    cmd.exe, so nothing in a path or an argument is read as shell syntax. A program path holding
//    cmd.exe's own metacharacters is refused outright, as no real install path has them.
import * as path from 'node:path';
import type { ChildProcess, SpawnOptions, SpawnSyncOptions, SpawnSyncReturns } from 'node:child_process';
import crossSpawn from 'cross-spawn';

let trusted = true;

/** The editor says whether the folder is trusted. Untrusted: every launch is refused. */
export function setWorkspaceTrusted(value: boolean): void {
  trusted = value;
}

export function workspaceTrusted(): boolean {
  return trusted;
}

export type RefusedReason = 'untrusted' | 'empty' | 'relative' | 'shell';

export class LaunchRefused extends Error {
  constructor(
    readonly reason: RefusedReason,
    program: string,
  ) {
    super(`refused to start ${JSON.stringify(program)}: ${REASONS[reason]}`);
    this.name = 'LaunchRefused';
  }
}

const REASONS: Record<RefusedReason, string> = {
  untrusted: 'the folder is not trusted (Restricted Mode)',
  empty: 'no program given',
  relative: 'a relative path would resolve inside the project; use a name in PATH or an absolute path',
  shell: 'the path holds characters cmd.exe would read as commands',
};

const CMD_META = /["%!^&|<>`\r\n]/;

/** Why `program` may not be started, or undefined when it may. */
export function refusal(program: string, platform: NodeJS.Platform = process.platform): RefusedReason | undefined {
  if (!trusted) return 'untrusted';
  if (!program || !program.trim()) return 'empty';
  const p = platform === 'win32' ? path.win32 : path.posix;
  const hasSeparator = platform === 'win32' ? /[\\/]/.test(program) : program.includes('/');
  if (platform === 'win32' && CMD_META.test(program)) return 'shell';
  if (hasSeparator && !p.isAbsolute(program)) return 'relative';
  return undefined;
}

/** Throws LaunchRefused when `program` may not be started. */
export function assertLaunchable(program: string): void {
  const why = refusal(program);
  if (why) throw new LaunchRefused(why, program);
}

/** `child_process.spawn`, after the checks above, without a shell. */
export function launch(program: string, args: string[], options: Omit<SpawnOptions, 'shell'> = {}): ChildProcess {
  assertLaunchable(program);
  return crossSpawn(program, args, { ...options, shell: false });
}

/** `child_process.spawnSync`, after the checks above, without a shell. */
export function launchSync(
  program: string,
  args: string[],
  options: Omit<SpawnSyncOptions, 'shell'> & { encoding: BufferEncoding },
): SpawnSyncReturns<string> {
  assertLaunchable(program);
  return crossSpawn.sync(program, args, { ...options, shell: false }) as SpawnSyncReturns<string>;
}
