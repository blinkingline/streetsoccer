// Builds dist/ (the page, its scripts and the online client) and dist-server/ (the game server).
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/vendor/geebkit', { recursive: true });
for (const f of ['index.html', 'style.css', 'game.js', 'renderer.js', 'ai.js']) cpSync(f, `dist/${f}`);
cpSync('vendor/geebkit/theme.css', 'dist/vendor/geebkit/theme.css');

await build({
  entryPoints: ['src/online.ts'], outfile: 'dist/online.js', bundle: true, format: 'iife', target: 'es2020', minify: true,
  define: { HUB_URL: JSON.stringify(process.env.SS_HUB_URL ?? 'https://games.geeb.us') },
});
await build({
  entryPoints: { main: 'server/main.ts' }, outdir: 'dist-server', outExtension: { '.js': '.mjs' },
  bundle: true, platform: 'node', format: 'esm', target: 'node20', packages: 'external', sourcemap: true,
});
console.log('built dist/ and dist-server/main.mjs');
