// Restarting a daemon that launchd does not run: a stand-in process that answers `hello`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { launchAgentInstalled, probeDaemon, restartDaemon } from '../src/daemon/service';

let dir: string;
let sock: string;
const pids: number[] = [];

const SERVER = `
const net = require('node:net'), fs = require('node:fs');
const sock = process.argv[1];
const s = net.createServer((c) => { c.on('error', () => {}); c.on('data', () => c.write(JSON.stringify({ type: 'hello_ok', version: 1, pid: process.pid }) + '\\n')); });
s.listen(sock);
process.on('SIGTERM', () => { fs.rmSync(sock, { force: true }); process.exit(0); });
`;

function startFake(): ReturnType<typeof spawn> {
  const child = spawn(process.execPath, ['-e', SERVER, sock], { stdio: 'ignore' });
  pids.push(child.pid!);
  return child;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restart-'));
  sock = path.join(dir, 'd.sock');
  // A home without a launchd agent, so the machine's own one is never touched.
  vi.stubEnv('HOME', dir);
  if (launchAgentInstalled()) throw new Error('HOME is not isolated');
});

afterEach(() => {
  for (const pid of pids.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function running(): Promise<number> {
  for (let i = 0; i < 100; i++) {
    const pid = await probeDaemon(sock, 500);
    if (pid) return pid;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('the stand-in did not start');
}

describe('restartDaemon', () => {
  it('leaves the start to whoever runs the daemon', async () => {
    const first = startFake();
    const old = await running();
    first.once('exit', () => startFake()); // the menu bar app
    const startFallback = vi.fn();
    const r = await restartDaemon({ socketPath: sock, startFallback, supervisorMs: 5000 });
    expect(r.ok).toBe(true);
    expect(startFallback).not.toHaveBeenCalled();
    expect(await running()).not.toBe(old);
  });

  it('starts one itself when nothing brings it back', async () => {
    startFake();
    const old = await running();
    const r = await restartDaemon({ socketPath: sock, startFallback: () => void startFake(), supervisorMs: 300, startMs: 5000 });
    expect(r.ok).toBe(true);
    expect(await running()).not.toBe(old);
  });

  it('reports a daemon that is not running, and starts nothing', async () => {
    const startFallback = vi.fn();
    const r = await restartDaemon({ socketPath: sock, startFallback });
    expect(r.ok).toBe(false);
    expect(startFallback).not.toHaveBeenCalled();
  });
});
