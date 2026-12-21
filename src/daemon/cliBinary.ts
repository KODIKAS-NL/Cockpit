// Which CLI binary a command name leads to right now. The daemon compares it with the one a
// process was started from: an update replaces the binary, a running process keeps the old one.
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Identifies the file behind `command` (a path, or a name looked up in `pathEnv`): its real path,
 * size and modification time. An update either moves the symlink (native installer) or rewrites
 * the file (npm). Undefined when it cannot be found, for example halfway through an update.
 */
export function binaryFingerprint(command: string, pathEnv = ''): string | undefined {
  const candidates = /[\\/]/.test(command)
    ? [command]
    : pathEnv.split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, command));
  for (const file of candidates) {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      const real = fs.realpathSync(file);
      const st = fs.statSync(real);
      if (st.isFile()) return `${real}:${st.size}:${st.mtimeMs}`;
    } catch {
      /* not here: the next PATH entry */
    }
  }
  return undefined;
}
