// Fails if the website's docker compose example differs from the README's,
// which is the one `npm run test:container` checks. The README is its home:
// change it there, then copy it into site/index.html.
//   node site/check-compose.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const readme = readFileSync(join(root, 'README.md'), 'utf8').replace(/\r\n/g, '\n')
const running = readme.slice(readme.indexOf('## Running it'))
const fromReadme = running.match(/```yaml\n([\s\S]*?)\n```/)?.[1]

const html = readFileSync(join(root, 'site', 'index.html'), 'utf8').replace(/\r\n/g, '\n')
const fromSite = html
  .match(/<code data-compose>([\s\S]*?)<\/code>/)?.[1]
  ?.replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, '&')

if (!fromReadme) throw new Error("no ```yaml block under the README's \"## Running it\"")
if (!fromSite) throw new Error('no <code data-compose> block in site/index.html')
if (fromReadme !== fromSite) {
  console.error('site/index.html\'s compose example differs from the README\'s.\n')
  console.error('README.md:\n' + fromReadme + '\n\nsite/index.html:\n' + fromSite)
  process.exit(1)
}
console.log("the website's compose example matches the README's")
