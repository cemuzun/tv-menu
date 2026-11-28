import type { MediaStore, StoredObject } from './media.js'

export interface R2ObjectLike {
  arrayBuffer(): Promise<ArrayBuffer>
  httpMetadata?: { contentType?: string; cacheControl?: string }
}

export interface R2Like {
  put(
    key: string,
    value: Uint8Array | ArrayBuffer | string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<unknown>
  get(key: string): Promise<R2ObjectLike | null>
  delete(key: string): Promise<void>
}

export class R2Media implements MediaStore {
  constructor(private readonly bucket: R2Like) {}

  async put(key: string, data: Uint8Array, mime: string, cacheControl: string): Promise<void> {
    await this.bucket.put(key, data, {
      httpMetadata: { contentType: mime, cacheControl },
    })
  }

  async get(key: string): Promise<StoredObject | null> {
    const object = await this.bucket.get(key)
    if (!object) return null
    const data = new Uint8Array(await object.arrayBuffer())
    return {
      data,
      mime: object.httpMetadata?.contentType ?? 'application/octet-stream',
      cacheControl: object.httpMetadata?.cacheControl ?? 'public, max-age=31536000, immutable',
    }
  }

  async delete(key: string): Promise<void> {
    await this.bucket.delete(key)
  }
}
