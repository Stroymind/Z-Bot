import { cp, mkdir, readFile, rm, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dest = path.join(root, 'www');
const files = [
  'index.html', 'app.css', 'desktop.css', 'app.js', 'desktop.js', 'i18n.js', 'db.js', 'engines.js', 'formats.js', 'book-finder.js', 'phone-use.js', 'task-engine.js', 'runtime-client.js', 'device-runtime.js', 'accounts.js', 'ai-accounts-ui.js', 'app-config.js', 'agent-surface.js', 'agent-runtime.js', 'agent-harness.js', 'self-drive.js', 'bots.js', 'bot-importer.js', 'connectors.js', 'memory.js', 'sync.js', 'importer.js',
  'settings.js', 'bilingual.js', 'epub-repair.js', 'knowledge.js', 'ai.js', 'workspace.js', 'stacks.js', 'cosmos.js', 'command.js', 'reader-bridge.js',
  'sw.js', 'manifest.webmanifest'
];
const dirs = ['fonts', 'icons', 'vendor'];

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });
for (const file of files) await cp(path.join(root, file), path.join(dest, file));
for (const dir of dirs) await cp(path.join(root, dir), path.join(dest, dir), { recursive: true });

// Guard: fail immediately if any JS file in www/ imports a local ./module missing from www/
for (const file of files.filter(f => f.endsWith('.js'))) {
  const src = await readFile(path.join(dest, file), 'utf8');
  for (const m of src.matchAll(/\bfrom\s+['"](\.\/[^'"]+)['"]/g)) {
    const dep = path.resolve(dest, m[1]);
    try { await access(dep); } catch { throw new Error(`Missing synced module imported by ${file}: ${m[1]}`); }
  }
}
console.log('已同步并校验全部阅读器文件到 www/');
