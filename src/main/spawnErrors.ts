/**
 * Phase 11 (F8) — plain-language spawn errors.
 *
 * When a child process fails to START, Node reports raw errno codes
 * ("spawn ENAMETOOLONG", "spawn ENOENT …"). Boss saw the raw code as
 * the whole export error in v1.0.0. These strings must never be the
 * message a user reads: map the known codes to a sentence that says
 * what happened and what to try, and keep the raw detail available
 * for the render log via `spawnErrorDetail`.
 */
export function describeSpawnError(e: { code?: string; message?: string }): string {
  switch (e.code) {
    case 'ENAMETOOLONG':
      return 'Windows refused to start the render: the command was too long for this project. Try exporting fewer scenes at once, or shorten the project/output file paths.';
    case 'ENOENT':
      return 'The FFmpeg render engine could not be found. Reinstall NX Cartoon Studio — its video engine is missing.';
    case 'EACCES':
    case 'EPERM':
      return 'Windows blocked the render engine from starting (permission denied). Check that your antivirus has not quarantined the app, and that the output folder is writable.';
    case 'ENOMEM':
      return 'The computer ran out of memory while starting the render. Close other apps and try a lower export resolution.';
    case 'EINVAL':
      return 'Windows could not start the render with these settings. Try a different output folder or file name.';
    default:
      return 'The render engine failed to start. See the render log for details.';
  }
}

/** Raw detail for logs (never the headline message). */
export function spawnErrorDetail(e: { code?: string; message?: string }): string {
  return `${e.code ? `[${e.code}] ` : ''}${e.message || String(e)}`;
}
