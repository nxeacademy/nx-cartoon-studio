/**
 * URL helpers for local media paths — the fix for the v0.4.0 timeline
 * thumbnail bug Boss hit with "Our Village_ A Peaceful Village.png":
 * the clip component painted `backgroundImage: url(<raw file path>)` with an
 * UNQUOTED CSS url(), so any path containing a space invalidated the whole
 * declaration and clips rendered as dark labels. Raw `#` and `%` in file
 * names break even <img src="file://…"> URLs (fragment truncation / bad
 * percent escapes), and non-ASCII (e.g. Bangla) file names need UTF-8
 * percent-encoding. Every place that turns a filesystem path into a URL —
 * renderer <img>/<video>/<audio> src, CSS backgrounds, and the main-process
 * media:file-url IPC — must go through these helpers.
 */

/** Already-a-URL or app-relative paths are returned untouched. */
const PASSTHROUGH = /^(blob:|data:|https?:|sample-assets\/|\.\/|\.\.\/)/;

export function pathToFileUrl(p: string): string {
  if (!p || PASSTHROUGH.test(p)) return p;
  const slashed = p.replace(/\\/g, '/');
  const segments = slashed.split('/');
  const encoded = segments.map((seg, i) => {
    if (seg === '') return seg; // leading/trailing/double slashes keep their place
    if (i === 0 && /^[A-Za-z]:$/.test(seg)) return seg; // Windows drive letter keeps its colon
    return encodeURIComponent(seg);
  });
  const joined = encoded.join('/');
  // POSIX absolute paths already start with '/', producing file:///…;
  // Windows drive paths need the third slash added explicitly.
  return joined.startsWith('/') ? `file://${joined}` : `file:///${joined}`;
}

/**
 * Wrap a URL in a QUOTED CSS url() with the quote/backslash escaped, so the
 * declaration stays valid even if the URL still contains spaces or other
 * CSS-significant characters (defence in depth on top of pathToFileUrl's
 * percent-encoding).
 */
export function cssImageUrl(u: string): string {
  return `url("${u.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`;
}
