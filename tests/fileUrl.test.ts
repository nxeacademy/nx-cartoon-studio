import { describe, it, expect } from 'vitest';
import { pathToFileUrl, cssImageUrl } from '../src/shared/fileUrl';

// Regression tests for the v0.4.0 bug Boss reported from the real EXE:
// clips from "Our Village_ A Peaceful Village.png" rendered as dark labels
// because the timeline painted an UNQUOTED CSS url() from a raw file path —
// a space invalidated the declaration. Bangla file names and '#' must work
// too (a raw '#' truncates a file:// URL at the fragment).
describe('pathToFileUrl', () => {
  it('percent-encodes spaces in a POSIX path (Boss\'s exact file)', () => {
    const u = pathToFileUrl('/Users/pc/Pictures/Our Village_ A Peaceful Village.png');
    expect(u).toBe('file:///Users/pc/Pictures/Our%20Village_%20A%20Peaceful%20Village.png');
    expect(u).not.toContain(' ');
  });

  it('converts a Windows path with backslashes and spaces, keeping the drive colon', () => {
    const u = pathToFileUrl('C:\\Users\\pc\\My Pictures\\photo 1.jpg');
    expect(u).toBe('file:///C:/Users/pc/My%20Pictures/photo%201.jpg');
  });

  it('encodes Bangla characters and a raw # so the URL cannot truncate', () => {
    const name = 'আমার ছবি #1.png';
    const u = pathToFileUrl(`/home/user/${name}`);
    expect(u.startsWith('file:///home/user/')).toBe(true);
    expect(u).not.toContain('#');
    expect(u).not.toContain(' ');
    // …and the encoding round-trips back to the exact original file name.
    expect(decodeURIComponent(u.split('/').pop()!)).toBe(name);
  });

  it('encodes a literal % instead of leaving a bad percent escape', () => {
    const u = pathToFileUrl('/media/100% sure.png');
    expect(u).toContain('100%25%20sure.png');
  });

  it('passes through URLs and app-relative paths untouched', () => {
    expect(pathToFileUrl('blob:http://localhost/abc')).toContain('blob:');
    expect(pathToFileUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
    expect(pathToFileUrl('sample-assets/boy.png')).toBe('sample-assets/boy.png');
    expect(pathToFileUrl('https://example.com/a b.png')).toBe('https://example.com/a b.png');
    expect(pathToFileUrl('./rel/path.png')).toBe('./rel/path.png');
    expect(pathToFileUrl('')).toBe('');
  });
});

describe('cssImageUrl', () => {
  it('always quotes the URL so spaces cannot invalidate the declaration', () => {
    expect(cssImageUrl('file:///a b/c.png')).toBe('url("file:///a b/c.png")');
  });
  it('composes with pathToFileUrl for a spaced file name', () => {
    const css = cssImageUrl(pathToFileUrl('/pics/Our Village_ A Peaceful Village.png'));
    expect(css).toBe('url("file:///pics/Our%20Village_%20A%20Peaceful%20Village.png")');
  });
  it('escapes embedded quotes and backslashes', () => {
    expect(cssImageUrl('a"b\\c')).toBe('url("a\\"b\\\\c")');
  });
});
