import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = resolve(root, 'dist')
const release = resolve(root, 'release')
const text = file => readFileSync(file, 'utf8')
const licenses = ['three', '@dimforge/rapier2d-compat', 'lucide', '@fontsource/cormorant-garamond']
  .map(pkg => pkg + '\n\n' + text(resolve(root, 'node_modules', pkg, 'LICENSE'))).join('\n\n')
writeFileSync(resolve(dist, 'notices.txt'), licenses)

// Static deployment and the double-click edition share the exact production
// build. Reject a split entry or leftover URL instead of silently shipping an
// offline page that would try to fetch an ES module under file://.
let html = text(resolve(dist, 'index.html'))
let scripts = 0
html = html.replace(/\s*<link rel="preload"[^>]*>/g, '')
  .replace(/<script type="module"[^>]* src="([^"]+)"><\/script>/g, (_, path) => {
    scripts++
    const js = text(resolve(dist, path)).replace(/<\/script/gi, '<\\/script')
    return '<script type="module">' + js + '</script>'
  })
  .replace(/<link rel="stylesheet"[^>]* href="([^"]+)">/g, (_, path) =>
    '<style>' + text(resolve(dist, path)) + '</style>')
  .replace(/(src|href)="\.\/(mark\.svg|media\/\w+\.webp)"/g, (_, attr, path) => {
    const mime = path.endsWith('.svg') ? 'image/svg+xml' : 'image/webp'
    return attr + '="data:' + mime + ';base64,' + readFileSync(resolve(dist, path)).toString('base64') + '"'
  })
if (scripts !== 1 || /<(img|link|script)\b[^>]*\s(?:href|src)="(?!data:)/.test(html)) {
  throw new Error('Unresolved asset in the portable edition')
}
html = html.replace('</body>', () => '<!--\n' + licenses.replaceAll('-->', '-- >') + '\n-->\n</body>')
mkdirSync(release, { recursive: true })
const target = resolve(release, '冰奏.html')
writeFileSync(target, html)
console.log('Offline edition ' + target + ' (' + (Buffer.byteLength(html) / 1e6).toFixed(2) + ' MB)')
