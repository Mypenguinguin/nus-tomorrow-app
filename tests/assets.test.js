// Checks on the files themselves. These need Node, so they are not part of the browser test page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
const walk = (folder) => readdirSync(join(root, folder), { withFileTypes: true }).flatMap((entry) =>
  (entry.isDirectory() ? walk(`${folder}/${entry.name}`) : [relative(root, join(root, folder, entry.name)).split(sep).join('/')]));

const scripts = walk('js');
const assets = /const ASSETS = \[([\s\S]*?)\];/.exec(read('sw.js'))[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));

test('the offline copy has every app file, and nothing that does not exist', () => {
  const needed = ['./', 'index.html', 'manifest.json', 'icon.svg', ...walk('css'), ...walk('icons'), ...scripts].sort();
  assert.deepEqual([...assets].sort(), needed);
});

test('every import points to a real file', () => {
  for (const file of scripts) {
    for (const [, target] of read(file).matchAll(/from '(\.[^']+)'/g)) {
      assert.ok(existsSync(join(root, posix.join(posix.dirname(file), target))), `${file} imports ${target}`);
    }
  }
});

test('the manifest icons exist', () => {
  const manifest = JSON.parse(read('manifest.json'));
  for (const { src } of manifest.icons) assert.ok(existsSync(join(root, src)), src);
});

test('markup is only ever set through the escaping template', () => {
  for (const file of scripts.filter((f) => f !== 'js/ui/html.js')) {
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(read(file)), file);
  }
});

test('there are no inline scripts, which the content security policy would block', () => {
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(read('index.html')));
  for (const file of scripts) assert.ok(!/\son(click|change|input|submit|error|load)=/.test(read(file)), file);
});

test('the browser test page runs every other test file', () => {
  const listed = /const files = \[([^\]]*)\]/.exec(read('tests/index.html'))[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1));
  const files = readdirSync(join(root, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => f.replace('.test.js', '')).filter((f) => f !== 'assets');
  assert.deepEqual(listed, files.sort());
});
