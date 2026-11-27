import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
for (const path of ['index.html', 'style.css', 'src']) await cp(path, 'dist/' + path, { recursive: true });
await writeFile('dist/.nojekyll', '');
