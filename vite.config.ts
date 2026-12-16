import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/** After the build, write the full list of output files into dist/sw.js so the service worker
 *  precaches the whole game on first visit (a true offline PWA, no "visit once first" gaps). */
function precache(): Plugin {
  let out = 'dist';
  return {
    name: 'tycoon-precache',
    apply: 'build',
    configResolved(c) { out = path.resolve(c.root, c.build.outDir); },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = path.join(dir, f.name);
          if (f.isDirectory()) walk(p);
          else files.push('/' + path.relative(out, p).split(path.sep).join('/'));
        }
      };
      walk(out);
      const list = files.filter(f => f !== '/sw.js' && !f.endsWith('.map')).sort();
      const hash = crypto.createHash('sha256');
      for (const f of list) hash.update(f).update(fs.readFileSync(path.join(out, f)));
      const sw = path.join(out, 'sw.js');
      const src = fs.readFileSync(sw, 'utf8')
        .replace('/*__PRECACHE__*/[]', JSON.stringify(['/', ...list.filter(f => f !== '/index.html')]))
        .replace('__VERSION__', hash.digest('hex').slice(0, 12));
      fs.writeFileSync(sw, src);
    },
  };
}

export default defineConfig({ plugins: [precache()] });
