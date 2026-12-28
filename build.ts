// Bundles everything into one HTML file that also works from file://
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const result = await build({ entryPoints: ['src/main.ts'], bundle: true, minify: true, write: false });
const script = result.outputFiles[0].text.replaceAll('</script', '<\\/script');
const page = await readFile('src/index.html', 'utf8');
await mkdir('dist', { recursive: true });
await writeFile(
  'dist/mainframe.html',
  page.replace('<!-- script -->', () => `<script>${script}</script>`),
);
console.log(`dist/mainframe.html, ${Math.round(script.length / 1024)} KB of script`);
