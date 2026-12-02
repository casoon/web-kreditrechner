import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stylesheet } from '@casoon/chartlet';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const opengridPkg = resolve(app, 'node_modules/@casoon/opengrid/pkg');
if (existsSync(opengridPkg)) {
  mkdirSync(resolve(app, 'public/vendor/opengrid'), { recursive: true });
  cpSync(opengridPkg, resolve(app, 'public/vendor/opengrid'), { recursive: true });
}

mkdirSync(resolve(app, 'public/vendor'), { recursive: true });
writeFileSync(
  resolve(app, 'public/vendor/chartlet.css'),
  stylesheet({ types: ['line', 'time', 'bar', 'heatmap'] })
);

const pdfPkg = resolve(app, 'node_modules/@casoon/lightweight-pdf/pkg');
if (existsSync(pdfPkg)) {
  mkdirSync(resolve(app, 'public/vendor/lightweight-pdf'), { recursive: true });
  cpSync(pdfPkg, resolve(app, 'public/vendor/lightweight-pdf'), { recursive: true });
}
