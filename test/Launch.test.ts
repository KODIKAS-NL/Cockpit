// The launcher's rules: nothing in an untrusted folder, no project-relative paths, no shell.
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LaunchRefused, launchSync, refusal, setWorkspaceTrusted } from '../src/cli/Launch';

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

afterEach(() => setWorkspaceTrusted(true));

describe('refusal', () => {
  it('accepts a bare name and absolute paths', () => {
    expect(refusal('claude', 'darwin')).toBeUndefined();
    expect(refusal('/opt/homebrew/bin/claude', 'darwin')).toBeUndefined();
    expect(refusal('claude', 'win32')).toBeUndefined();
    expect(refusal('C:\\Program Files\\nodejs\\claude.cmd', 'win32')).toBeUndefined();
  });

  it('refuses everything while the folder is not trusted', () => {
    setWorkspaceTrusted(false);
    expect(refusal('claude', 'darwin')).toBe('untrusted');
    expect(refusal('/usr/bin/true', 'linux')).toBe('untrusted');
  });

  it('refuses an empty program', () => {
    expect(refusal('', 'darwin')).toBe('empty');
    expect(refusal('  ', 'win32')).toBe('empty');
  });

  it('refuses a relative path, which would resolve inside the project', () => {
    expect(refusal('./tools/claude', 'darwin')).toBe('relative');
    expect(refusal('bin/claude', 'linux')).toBe('relative');
    expect(refusal('tools\\claude.cmd', 'win32')).toBe('relative');
    expect(refusal('.\\claude.cmd', 'win32')).toBe('relative');
  });

  it('refuses cmd.exe metacharacters in a Windows program path', () => {
    // The shape of the reported proof of concept.
    expect(refusal('echo.x>%USERPROFILE%\\marker.txt&rem', 'win32')).toBe('shell');
    expect(refusal('claude&calc', 'win32')).toBe('shell');
    expect(refusal('claude|calc', 'win32')).toBe('shell');
    expect(refusal('C:\\a"b\\claude.cmd', 'win32')).toBe('shell');
  });
});

describe('launchSync', () => {
  it('runs the program without a shell and passes arguments untouched', () => {
    const arg = 'a & b | c > d %PATH% $HOME `x`';
    const r = launchSync(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', arg], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(arg);
  });

  it('throws before starting anything when refused', () => {
    setWorkspaceTrusted(false);
    expect(() => launchSync(process.execPath, ['--version'], { encoding: 'utf8' })).toThrow(LaunchRefused);
  });
});

describe('manifest', () => {
  const props: Record<string, any> = Object.assign(
    {},
    ...[pkg.contributes.configuration].flat().map((c: any) => c.properties ?? {}),
  );

  it('declares limited support for untrusted folders', () => {
    const u = pkg.capabilities.untrustedWorkspaces;
    expect(u.supported).toBe('limited');
    for (const k of ['permissionMode', 'modePins', 'allowAgents', 'systemPrompt.enabled', 'systemPrompt.text']) {
      expect(u.restrictedConfigurations).toContain(`cockpitDaemon.${k}`);
    }
  });

  it('keeps what picks a program out of the folder settings', () => {
    for (const k of ['claudePath', 'tootegaPath', 'tootegaServer', 'tootegaEnabled', 'engine', 'ffmpegPath', 'daemon.socketPath']) {
      expect(props[`cockpitDaemon.${k}`]?.scope, k).toBe('machine');
    }
  });
});
