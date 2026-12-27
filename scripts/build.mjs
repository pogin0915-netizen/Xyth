import { build as bundle } from 'esbuild';
import { rmSync } from 'node:fs';
import { build as buildRenderer } from 'vite';

rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], logLevel: 'warning' };
await Promise.all([
  bundle({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.cjs', mainFields: ['module', 'main'], conditions: ['node', 'import'] }),
  bundle({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload/preload.cjs' }),
]);
await buildRenderer({ logLevel: 'warn' });
