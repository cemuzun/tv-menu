import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, normalize, sep } from 'node:path'
import type { MediaStore, StoredObject } from './media.js'

type Meta = { mime: string; cacheControl: string }

export class FileMedia implements MediaStore {
  constructor(private readonly root: string) {}

  private pathFor(key: string): string {
    if (key.includes('..') || key.startsWith('/') || key.includes('\\')) {
      throw new Error('Invalid media key')
    }
    const root = normalize(this.root)
    const rooted = root.endsWith(sep) ? root : root + sep
    const full = normalize(join(root, key))
    if (full !== root && !full.startsWith(rooted)) throw new Error('Invalid media key')
    return full
  }

  async put(key: string, data: Uint8Array, mime: string, cacheControl: string): Promise<void> {
    const path = this.pathFor(key)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
    const meta: Meta = { mime, cacheControl }
    await writeFile(path + '.meta.json', JSON.stringify(meta))
  }

  async get(key: string): Promise<StoredObject | null> {
    try {
      const path = this.pathFor(key)
      const data = new Uint8Array(await readFile(path))
      const raw = await readFile(path + '.meta.json', 'utf8')
      const meta = JSON.parse(raw) as Meta
      return { data, mime: meta.mime, cacheControl: meta.cacheControl }
    } catch {
      return null
    }
  }

  async delete(key: string): Promise<void> {
    const path = this.pathFor(key)
    await rm(path, { force: true })
    await rm(path + '.meta.json', { force: true })
  }
}
