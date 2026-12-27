'use strict';

// Collects the license texts of everything a client build redistributes and
// emits them as one text file next to the bundle. Embedded builds also cover
// the Go modules, because that output is compiled into the server executable.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const FILE_NAME = 'third-party-notices.txt';
const PLUGIN_NAME = 'ThirdPartyNoticesPlugin';
const REPOSITORY_ROOT = path.resolve(__dirname, '../..');
const LICENSE_FILE = /^(?:licen[sc]e|copying|copyright|notice|patents)(?:[-._].*)?$/i;
const GO_TARGETS = ['linux/amd64', 'linux/arm64', 'windows/amd64', 'windows/arm64'];
const RULE = '='.repeat(78);
// Vue CLI builds the legacy bundle first and the modern one in a child process,
// and both write the same file. The child inherits this list so that packages
// used only by the legacy bundle, such as polyfills, keep their notice.
const LEGACY_PACKAGES = 'TW_NOTICES_LEGACY_PACKAGES';

// Sources that no package manager describes.
const STATIC_NOTICES = [
  { title: 'Dashboard layout (CodePen, Filip Vitas)', file: 'codepen-filip-vitas.txt' },
  { title: 'Phosphor Icons', file: 'phosphor-icons.txt' },
];

const readText = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();

function licenseTexts(directory) {
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && LICENSE_FILE.test(entry.name))
    .map(entry => entry.name)
    .sort()
    .map(name => readText(path.join(directory, name)));
}

// Maps a bundled file to the npm package directory that owns it, or null for
// first-party files. The last node_modules segment wins for nested packages.
function packageDirectory(file) {
  const normalized = file.replace(/\\/g, '/');
  const marker = '/node_modules/';
  const index = normalized.lastIndexOf(marker);
  if (index < 0) return null;
  const base = index + marker.length;
  const parts = normalized.slice(base).split('/');
  const name = parts.slice(0, parts[0].startsWith('@') ? 2 : 1).join('/');
  return normalized.slice(0, base) + name;
}

// Some packages declare MIT in package.json but do not publish the text.
function declaredMitText(manifest) {
  if (manifest.license !== 'MIT') return null;
  const author = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name;
  const template = readText(path.join(__dirname, 'mit-template.txt'));
  return template.replace('{holder}', () => author || `${manifest.name} contributors`);
}

function repositoryUrl(manifest) {
  const repository = typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
  return repository || manifest.homepage || `https://www.npmjs.com/package/${manifest.name}`;
}

// Packages can inline other projects and credit them only in a banner comment.
function bannerComments(file) {
  if (!/\.(?:[cm]?js|css)$/i.test(file)) return [];
  const comments = readText(file).match(/\/\*[\s\S]*?\*\//g) || [];
  return comments.filter(text => /^\/\*!|@license/.test(text) && /copyright|\(c\)|licen[sc]e/i.test(text));
}

function npmNotices(files, strict) {
  const packages = new Map();
  for (const file of files) {
    const directory = packageDirectory(file);
    if (!directory) continue;
    if (!packages.has(directory)) packages.set(directory, new Set());
    for (const banner of bannerComments(file)) packages.get(directory).add(banner);
  }
  const notices = new Map();
  for (const [directory, banners] of packages) {
    const manifest = JSON.parse(readText(path.join(directory, 'package.json')));
    const texts = licenseTexts(directory);
    if (!texts.length) {
      const fallback = declaredMitText(manifest);
      if (fallback) texts.push(fallback);
      else if (strict) throw new Error(`No license text found for npm package ${manifest.name}@${manifest.version}`);
    }
    const title = `${manifest.name} ${manifest.version}`;
    const previous = notices.get(title);
    notices.set(title, {
      title,
      details: [`License: ${manifest.license || 'see below'}`, `Source: ${repositoryUrl(manifest)}`],
      texts: [...new Set([...(previous ? previous.texts : []), ...texts, ...banners])],
    });
  }
  return [...notices.values()].sort((a, b) => (a.title < b.title ? -1 : 1));
}

// The module proxy serves the exact source of each version, which also answers
// the source availability terms of the MPL-2.0 modules.
function moduleSourceUrl(modulePath, version) {
  const escaped = value => value.replace(/[A-Z]/g, letter => '!' + letter.toLowerCase());
  return `https://proxy.golang.org/${escaped(modulePath)}/@v/${escaped(version)}.zip`;
}

function goPackages(target) {
  const env = { ...process.env };
  if (target) {
    [env.GOOS, env.GOARCH] = target.split('/');
    env.CGO_ENABLED = '0';
  }
  const format = '{{with .Module}}{{if not .Main}}{{.Path}}\t{{.Version}}\t{{.Dir}}\t{{$.Dir}}{{end}}{{end}}';
  let output;
  try {
    output = execFileSync('go', ['list', '-deps', '-f', format, './cmd/timeweaver'],
      { cwd: REPOSITORY_ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  } catch (error) {
    throw new Error(`Cannot list the Go modules for the third-party notices; embedded builds need Go: ${error.message}`);
  }
  return output.split(/\r?\n/).filter(Boolean).map(line => line.split('\t'));
}

function goNotices() {
  const modules = new Map();
  // The undefined target is the build host, which may not be a release target.
  for (const target of [undefined, ...GO_TARGETS]) {
    for (const [modulePath, version, moduleDirectory, directory] of goPackages(target)) {
      const title = `${modulePath} ${version}`;
      if (!modules.has(title)) {
        modules.set(title, {
          title, details: [`Source: ${moduleSourceUrl(modulePath, version)}`],
          texts: new Set(licenseTexts(moduleDirectory)),
        });
      }
      // Subdirectories can carry the license of code copied from elsewhere.
      const steps = path.relative(moduleDirectory, directory).split(path.sep).filter(Boolean);
      let current = moduleDirectory;
      for (const step of steps) {
        current = path.join(current, step);
        for (const text of licenseTexts(current)) modules.get(title).texts.add(text);
      }
    }
  }
  for (const { title, texts } of modules.values()) {
    if (!texts.size) throw new Error(`No license text found for Go module ${title}`);
  }
  const sorted = [...modules.values()].sort((a, b) => (a.title < b.title ? -1 : 1));
  return [
    { title: 'Go standard library and runtime', details: ['Source: https://go.dev/dl/'],
      texts: [readText(path.join(__dirname, 'go.txt'))] },
    ...sorted.map(notice => ({ ...notice, texts: [...notice.texts] })),
  ];
}

function section(heading, notices) {
  const entries = notices.map(({ title, details, texts }) =>
    [RULE, title, ...details, RULE, '', texts.join('\n\n---\n\n')].join('\n'));
  return [`## ${heading}`, ...entries].join('\n\n');
}

function renderNotices({ files, goModules = false, strict = true }) {
  const parts = [
    'TimeWeaver third-party notices\n\n' +
      'TimeWeaver is distributed under the MIT License. This build also contains the\n' +
      'third-party software listed below, which remains under its own license.',
    section('Design and icons', STATIC_NOTICES.map(({ title, file }) =>
      ({ title, details: [], texts: [readText(path.join(__dirname, file))] }))),
    // The bundle always contains the webpack module loader.
    section('npm packages', npmNotices([...files, require.resolve('webpack/package.json')], strict)),
  ];
  if (goModules) parts.push(section('Go modules', goNotices()));
  return parts.join('\n\n\n') + '\n';
}

function includeLegacyPackages(files) {
  if (!process.env.VUE_CLI_MODERN_MODE) return;
  if (process.env.VUE_CLI_MODERN_BUILD) {
    for (const file of JSON.parse(process.env[LEGACY_PACKAGES] || '[]')) files.add(file);
    return;
  }
  const directories = new Set([...files].map(packageDirectory).filter(Boolean));
  process.env[LEGACY_PACKAGES] = JSON.stringify([...directories].map(directory => `${directory}/package.json`));
}

class ThirdPartyNoticesPlugin {
  constructor(options = {}) {
    this.goModules = Boolean(options.goModules);
  }

  apply(compiler) {
    const strict = compiler.options.mode === 'production';
    // thisCompilation skips the child compilers of the HTML and CSS plugins.
    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, compilation => {
      const files = new Set();
      compilation.hooks.finishModules.tap(PLUGIN_NAME, modules => {
        for (const module of modules) {
          const file = module.nameForCondition && module.nameForCondition();
          if (file && path.isAbsolute(file)) files.add(file);
        }
      });
      const stage = compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL;
      compilation.hooks.processAssets.tap({ name: PLUGIN_NAME, stage }, () => {
        includeLegacyPackages(files);
        const text = renderNotices({ files: [...files].sort(), goModules: this.goModules, strict });
        compilation.emitAsset(FILE_NAME, new compiler.webpack.sources.RawSource(text));
      });
    });
  }
}

module.exports = { FILE_NAME, ThirdPartyNoticesPlugin, packageDirectory, npmNotices, moduleSourceUrl };
