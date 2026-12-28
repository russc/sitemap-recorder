// Tiny static server with SPA fallback for the fixture app.  `npm run fixture` -> http://localhost:4173
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4173);

createServer((req, res) => {
  const html = readFileSync(join(dir, 'index.html'));
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
}).listen(port, () => console.log(`fixture on http://localhost:${port}`));
