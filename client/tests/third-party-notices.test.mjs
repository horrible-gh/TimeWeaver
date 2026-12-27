import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import notices from '../notices/third-party-notices.cjs';

const { packageDirectory, npmNotices, moduleSourceUrl } = notices;

function installPackage(root, manifest, files = {}) {
  const directory = path.join(root, 'node_modules', manifest.name);
  fs.mkdirSync(directory, { recursive: true });
  for (const [name, text] of Object.entries({ 'package.json': JSON.stringify(manifest), 'index.js': '', ...files })) {
    fs.writeFileSync(path.join(directory, name), text);
  }
  return path.join(directory, 'index.js');
}

test('bundled files map to the innermost npm package', () => {
  assert.equal(packageDirectory('/app/src/main.js'), null);
  assert.equal(packageDirectory('/app/node_modules/vue/dist/vue.js'), '/app/node_modules/vue');
  assert.equal(packageDirectory('/app/node_modules/a/node_modules/@b/c/index.js'), '/app/node_modules/a/node_modules/@b/c');
  assert.equal(packageDirectory('C:\\app\\node_modules\\@b\\c\\index.js'), 'C:/app/node_modules/@b/c');
});

test('npm notices keep license files, inlined banners and declared MIT terms', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-notices-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = [
    installPackage(root, { name: 'with-file', version: '1.0.0', license: 'BSD-3-Clause' },
      { 'LICENSE.md': 'Original license text', 'index.js': '/*! inlined (c) Someone, MIT License */' }),
    installPackage(root, { name: '@scope/no-file', version: '2.0.0', license: 'MIT', author: { name: 'Example Author' } }),
  ];
  const [noFile, withFile] = npmNotices(files, true);
  assert.equal(noFile.title, '@scope/no-file 2.0.0');
  assert.match(noFile.texts[0], /Copyright \(c\) Example Author[\s\S]+WITHOUT WARRANTY/);
  assert.deepEqual(withFile.texts, ['Original license text', '/*! inlined (c) Someone, MIT License */']);
});

test('a production build stops when a license text is missing', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tw-notices-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = installPackage(root, { name: 'unknown-terms', version: '1.0.0', license: 'BSD-2-Clause' });
  assert.throws(() => npmNotices([file], true), /unknown-terms@1\.0\.0/);
});

test('Go module source links escape upper-case letters', () => {
  assert.equal(moduleSourceUrl('github.com/Example/mod', 'v1.2.3'),
    'https://proxy.golang.org/github.com/!example/mod/@v/v1.2.3.zip');
});
