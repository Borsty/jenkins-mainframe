// Makes the script of the plugin, and the demo as one HTML file that also works from file://
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const WEBAPP = 'src/main/webapp';

async function bundle(entry: string): Promise<string> {
  const result = await build({ entryPoints: [entry], bundle: true, minify: true, write: false });
  return result.outputFiles[0].text;
}

await writeFile(`${WEBAPP}/mainframe.js`, await bundle('src/main/js/live.ts'));

const script = (await bundle('src/main/js/demo-page.ts')).replaceAll('</script', '<\\/script');
const style = await readFile(`${WEBAPP}/mainframe.css`, 'utf8');
const page = await readFile('src/main/js/demo.html', 'utf8');
await mkdir('dist', { recursive: true });
await writeFile(
  'dist/mainframe.html',
  page
    .replace('<!-- style -->', () => `<style>${style}</style>`)
    .replace('<!-- script -->', () => `<script>${script}</script>`),
);
