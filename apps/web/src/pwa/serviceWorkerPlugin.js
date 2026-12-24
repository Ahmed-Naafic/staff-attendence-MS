import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/*
 * Build step for the service worker (used by vite.config.js; runs in Node, never in the browser).
 * After `vite build` it writes dist/sw.js: the list of this build's files to precache, a version
 * (a hash of every precached file's name and content), the rules of swRules.js and the runtime of
 * sw.js. A new build therefore always has a new version, and an unchanged build keeps its version.
 */

// Static files the worker may precache. Never HTML pages (pages always come from the network) or maps.
const PRECACHE_EXT = /\.(js|css|woff2|png|svg|webp|jpg|jpeg|ico)$/i;

/**
 * Paths (from /) of the bundle's files to precache: the entry chunk, the chunks it imports at start
 * and their CSS — the app shell. Pages loaded later (lazy chunks) and fonts are not precached: offline
 * the app shows the offline page, so they would only cost a phone's data on install; they still load
 * from the network (and the browser's HTTP cache) as before.
 * chunks: [{ fileName, type, isEntry, imports, viteMetadata }].
 */
export function bundlePaths(chunks) {
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const keep = new Set();
  const visit = (name) => {
    const c = byName.get(name);
    if (!c || keep.has(name)) return;
    keep.add(name);
    for (const css of c.viteMetadata?.importedCss ?? []) keep.add(css);
    for (const dep of c.imports ?? []) visit(dep);
  };
  for (const c of chunks) if (c.type === 'chunk' && c.isEntry) visit(c.fileName);
  return [...keep].filter((f) => PRECACHE_EXT.test(f)).map((f) => `/${f.split(sep).join('/')}`);
}

/** Every file under public/ (recursively) as a path from /, except dot-files and the worker itself. */
export function publicPaths(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue;
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(`/${relative(dir, full).split(sep).join('/')}`);
    }
  };
  walk(dir);
  return out.filter((p) => p !== '/sw.js' && (PRECACHE_EXT.test(p) || p.endsWith('.html')));
}

/** The worker's source for a precache list and the contents that decide its version. */
export function serviceWorkerSource({ precache, contents, rules, runtime }) {
  const hash = createHash('sha256');
  for (const path of [...precache].sort()) hash.update(path).update('\0').update(contents.get(path) ?? '').update('\0');
  const version = hash.digest('hex').slice(0, 16);
  // swRules.js is a module; in the classic worker its exports become plain declarations.
  const plainRules = rules.replace(/^export /gm, '');
  return { version, source: `/* Kormeer platform service worker · build ${version} · generated, do not edit */\nconst PRECACHE = ${JSON.stringify(precache)};\nconst VERSION = ${JSON.stringify(version)};\n${plainRules}\n${runtime}` };
}

/** The Vite plugin: emits sw.js into the build. */
export function serviceWorker({ root }) {
  return {
    name: 'edutrack-service-worker',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.values(bundle);
      const fromBundle = bundlePaths(files);
      const publicDir = join(root, 'public');
      const fromPublic = publicPaths(publicDir);
      const precache = [...new Set([...fromBundle, ...fromPublic])];
      const contents = new Map();
      for (const f of files) contents.set(`/${f.fileName}`, f.type === 'chunk' ? f.code : f.source);
      for (const p of fromPublic) contents.set(p, readFileSync(join(publicDir, p.slice(1))));
      const { source } = serviceWorkerSource({
        precache,
        contents,
        rules: readFileSync(join(root, 'src/pwa/swRules.js'), 'utf8'),
        runtime: readFileSync(join(root, 'src/pwa/sw.js'), 'utf8'),
      });
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
