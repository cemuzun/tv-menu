import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

export function nodeAssets(root: string): (request: Request) => Promise<Response | null> {
  const base = normalize(root)
  const rooted = base.endsWith(sep) ? base : base + sep
  return async (request) => {
    const url = new URL(request.url)
    let pathname = decodeURIComponent(url.pathname)
    if (pathname.includes('\0') || pathname.includes('..')) return null
    if (pathname === '/') pathname = '/index.html'
    const candidates = [pathname]
    if (pathname.endsWith('/')) candidates.push(`${pathname}index.html`)
    else if (!extname(pathname)) candidates.push(`${pathname}/index.html`)
    for (const candidate of candidates) {
      const full = normalize(join(base, candidate))
      if (full !== base && !full.startsWith(rooted)) return null
      try {
        const info = await stat(full)
        if (!info.isFile()) continue
        const data = await readFile(full)
        const type = TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream'
        return new Response(data, {
          headers: {
            'content-type': type,
            'cache-control': 'no-cache',
          },
        })
      } catch {
        continue
      }
    }
    return null
  }
}
