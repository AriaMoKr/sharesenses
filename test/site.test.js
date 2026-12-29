// The page and its scripts fit together: what they import and look up is there, and every address is
// relative, so the site works in a folder of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const root = resolve('public');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/s.exec(html)[1]).imports;
const scripts = readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js'));
const source = (f) => readFileSync(join(root, 'js', f), 'utf8');
const importsOf = (code) =>
  [/^\s*(?:import|export)\b[^'";]*?\bfrom\s*['"]([^'"]+)['"]/gm, /^\s*import\s*['"]([^'"]+)['"]/gm, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g].flatMap((re) =>
    [...code.matchAll(re)].map((m) => m[1]),
  );

/** The file a module's import leads to, by the import map. */
function resolved(name, from) {
  if (name.startsWith('.')) return resolve(dirname(from), name);
  if (map[name]) return resolve(root, map[name]);
  const folder = Object.keys(map).find((k) => k.endsWith('/') && name.startsWith(k));
  return folder ? resolve(root, map[folder], name.slice(folder.length)) : null;
}

test('every import leads to a file, through the vendored modules too', () => {
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const name of importsOf(readFileSync(file, 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, ''))) {
      const to = resolved(name, file);
      assert.ok(to && existsSync(to), `${file} imports ${name}`);
      visit(to);
    }
  };
  for (const f of scripts) visit(join(root, 'js', f));
  assert.ok(seen.size > scripts.length);
});

test('every element the scripts look up is on the page', () => {
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  assert.equal(ids.size, [...html.matchAll(/\sid="/g)].length, 'an id is there twice');
  for (const f of scripts) for (const [, id] of source(f).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(ids.has(id), `${f} looks for #${id}`);
  for (const [, id] of html.matchAll(/\sfor="([^"]+)"/g)) assert.ok(ids.has(id), `a label is for #${id}`);
});

test('the README’s sketches are there, and stand on their own', () => {
  const shown = [...readFileSync('README.md', 'utf8').matchAll(/!\[[^\]]+\]\(([^)]+)\)/g)].map((m) => m[1]);
  assert.ok(shown.length > 0);
  for (const file of shown) {
    const svg = readFileSync(file, 'utf8');
    // GitHub and GitLab show it as an image: it's none without its namespace, and nothing it asks for is loaded.
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /, file);
    assert.doesNotMatch(svg, /<script|href=|url\(|@import/, file);
  }
});

test('addresses are relative', () => {
  for (const [, url] of html.matchAll(/\s(?:src|href)="([^"]+)"/g)) assert.ok(!/^(\/|https?:)/.test(url), url);
  for (const to of Object.values(map)) assert.ok(to.startsWith('./'), to);
});
