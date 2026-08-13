/**
 * manifest.test.ts — source hygiene and the shipped shell. Everything here is invisible to players
 * and load-bearing.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = process.cwd();
const html = readFileSync(resolve(root, 'index.html'), 'utf8');

const srcFiles = (dir: string): string[] => {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else out.push(p);
  }
  return out;
};
const ALL = srcFiles(resolve(root, 'src'));
const TS = ALL.filter((f) => f.endsWith('.ts'));

describe('the shipped shell', () => {
  it('carries exactly the two sanctioned external scripts and nothing else', () => {
    const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
    const external = scripts.filter((s) => /^https?:/.test(s));
    expect(external.sort()).toEqual([
      'https://feedback.benrichardson.dev/w.js',
      'https://static.cloudflareinsights.com/beacon.min.js',
    ]);
  });

  it('loads no third-party fonts or CDN stylesheets', () => {
    const links = [...html.matchAll(/<link[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    for (const l of links) expect(l.startsWith('http'), `external link: ${l}`).toBe(false);
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)/);
    expect(html).not.toMatch(/@import\s+url\(/);
  });

  it('has no canonical link — Pages already 301s the .github.io host', () => {
    expect(html).not.toMatch(/rel="canonical"/);
  });

  it('ships the SEO and PWA assets the head references', () => {
    for (const f of [
      'public/og.png', 'public/robots.txt', 'public/sitemap.xml', 'public/favicon.svg',
      'public/CNAME', 'public/manifest.webmanifest',
      'public/icons/icon-192.png', 'public/icons/icon-512.png',
      'public/icons/icon-512-maskable.png', 'public/icons/apple-touch-icon.png',
      'public/133936b7b2ab337d2e2288fd7dd7c30f.txt',
    ]) {
      expect(() => statSync(resolve(root, f)), f).not.toThrow();
    }
  });

  it('declares the iOS home-screen set, which the manifest cannot cover', () => {
    // iOS ignores the manifest's icons entirely.
    expect(html).toMatch(/rel="apple-touch-icon"/);
    expect(html).toMatch(/name="apple-mobile-web-app-capable"/);
    expect(html).toMatch(/name="apple-mobile-web-app-title"/);
  });

  it('registers no service worker — a stale cache would serve an old build after every deploy', () => {
    for (const f of TS) expect(readFileSync(f, 'utf8')).not.toMatch(/serviceWorker\s*\.\s*register/);
  });

  it('the manifest colours match the stylesheet, so the splash is not a different game', () => {
    const manifest = JSON.parse(readFileSync(resolve(root, 'public/manifest.webmanifest'), 'utf8'));
    const css = readFileSync(resolve(root, 'src/styles/main.css'), 'utf8');
    const bg = css.match(/--bg:\s*(#[0-9a-f]{6})/i)?.[1];
    expect(manifest.background_color).toBe(bg);
    expect(manifest.theme_color).toBe(bg);
  });
});

describe('source hygiene', () => {
  it('has no literal control bytes', () => {
    /**
     * A raw control byte compiles and runs perfectly, then `file` reports the source as "data", git
     * treats it as binary, diff refuses it — and plain grep silently matches NOTHING in it, so any
     * audit that greps the file gets an all-clear it did not earn.
     */
    for (const f of ALL) {
      const body = readFileSync(f, 'utf8');
      const bad = [...body].filter((c) => {
        const n = c.charCodeAt(0);
        return (n < 32 && n !== 9 && n !== 10 && n !== 13) || n === 127;
      });
      expect(bad.length, `${f} contains ${bad.length} literal control byte(s)`).toBe(0);
    }
  });

  it('ships no console noise', () => {
    for (const f of TS) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/\bconsole\.(log|error|warn|info|debug)\s*\(/);
    }
  });

  it('every first-party source file carries its SPDX header', () => {
    for (const f of TS) {
      if (f.endsWith('.d.ts')) continue;
      expect(readFileSync(f, 'utf8').slice(0, 200), f).toContain('SPDX-License-Identifier: AGPL-3.0-or-later');
    }
  });

  it('never copies engine source or reaches into node_modules', () => {
    for (const f of TS) {
      const body = readFileSync(f, 'utf8');
      expect(body, f).not.toMatch(/from '.*node_modules/);
      expect(body, f).not.toMatch(/from '\.\/engine\//);
    }
  });

  it('does not vendor the feedback widget — it is hosted, and shipping a copy forks it', () => {
    expect(ALL.some((f) => /feedback\.ts$/.test(f))).toBe(false);
    for (const f of TS) expect(readFileSync(f, 'utf8'), f).not.toMatch(/mountFeedback/);
  });

  it('does not name the source board game anywhere a player could see', () => {
    // Mechanic only. The identity is not ours to use.
    const surfaces = [html, ...TS.map((f) => readFileSync(f, 'utf8')), readFileSync(resolve(root, 'README.md'), 'utf8')];
    for (const s of surfaces) {
      expect(s.toLowerCase()).not.toContain('splendor');
    }
  });

  it('avoids nouns a sibling game already owns', () => {
    // A free repo name is not a free name: check the shipped vocabulary, not just the title.
    const banned = /\b(gem|facet|glint|prism|onyx|crystal|ingot|sluice|veer)\b/i;
    for (const f of TS) {
      const body = readFileSync(f, 'utf8');
      expect(body.match(banned)?.[0] ?? '', f).toBe('');
    }
  });

  it('declares the engine as a pinned dependency and never trystero directly', () => {
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@ben-gy/game-engine']).toMatch(/^github:ben-gy\/gh-game-engine#v\d+\.\d+\.\d+$/);
    // Trystero arrives THROUGH the engine, pinned. A direct range re-opens the door to the game and
    // the engine resolving different builds of it.
    expect(pkg.dependencies.trystero).toBeUndefined();
    expect(pkg.devDependencies?.trystero).toBeUndefined();
    expect(pkg.license).toBe('AGPL-3.0-or-later');
  });
});

describe('every glyph the game draws actually has a glyph to draw', () => {
  /**
   * Found on the live page, not here: the Tailings button used U+2337 (an APL quad) and the shelf
   * badge used U+25F2, and both rendered as an empty tofu box on the deploy target. A missing glyph
   * is invisible to jsdom, to a unit test and to a contrast check — it is a correctly-sized,
   * correctly-coloured rectangle that means nothing.
   *
   * So the game draws only from a small allow-list of characters with universal font coverage.
   * Adding one means checking it renders on a real page first.
   */
  const ALLOWED = new Set([
    ...'▲◆●■✶✦↓→≡✕✓·—…',
    ...'0123456789',
  ]);

  it('uses no symbol outside the verified set', () => {
    for (const f of TS) {
      const body = readFileSync(f, 'utf8');
      // Only look at what is DRAWN: string and template literals, not comments.
      const stripped = body.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
      const exotic = [...stripped].filter((c) => {
        const n = c.codePointAt(0)!;
        // Anything above Latin-1 that is not on the list, and not part of ordinary prose punctuation.
        if (n < 0x2000) return false;
        if ('‘’“”–—…€'.includes(c)) return false;
        return !ALLOWED.has(c);
      });
      expect([...new Set(exotic)], `${f} draws unverified glyph(s)`).toEqual([]);
    }
  });
});

describe('the sound cues actually exist', () => {
  /**
   * sfx.play() on an unknown cue returns SILENTLY. A sibling game's signature sound was mute through
   * 218 green tests because of one typo'd id, and neither jsdom nor a screenshot can hear it.
   */
  it('every cue passed to play() is defined in the patch table', () => {
    const main = readFileSync(resolve(root, 'src/main.ts'), 'utf8');
    const patchBlock = main.slice(main.indexOf('patches: {'), main.indexOf('});', main.indexOf('patches: {')));
    const defined = new Set([...patchBlock.matchAll(/^\s{4}(\w+):\s*\{/gm)].map((m) => m[1]));
    expect(defined.size, 'no patches parsed — the grep is broken, not the game').toBeGreaterThan(4);

    const used = new Set<string>();
    for (const f of [resolve(root, 'src/main.ts'), resolve(root, 'src/countdown.ts')]) {
      const body = readFileSync(f, 'utf8');
      for (const m of body.matchAll(/\bplay\('([a-z]+)'\)/g)) used.add(m[1]);
      for (const m of body.matchAll(/\bsfx\('([a-z]+)'\)/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(3);
    for (const cue of used) expect(defined.has(cue), `cue '${cue}' is played but has no patch`).toBe(true);
  });

  it('audio is unlocked on a user gesture, or every sound is blocked', () => {
    expect(readFileSync(resolve(root, 'src/main.ts'), 'utf8')).toMatch(/sfx\.unlock\(\)/);
  });
});
