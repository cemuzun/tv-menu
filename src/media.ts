export type StoredObject = {
  data: Uint8Array
  mime: string
  cacheControl: string
}

export interface MediaStore {
  put(key: string, data: Uint8Array, mime: string, cacheControl: string): Promise<void>
  get(key: string): Promise<StoredObject | null>
  delete(key: string): Promise<void>
}

export class MemoryMedia implements MediaStore {
  readonly files = new Map<string, StoredObject>()

  async put(key: string, data: Uint8Array, mime: string, cacheControl: string): Promise<void> {
    this.files.set(key, { data, mime, cacheControl })
  }

  async get(key: string): Promise<StoredObject | null> {
    return this.files.get(key) ?? null
  }

  async delete(key: string): Promise<void> {
    this.files.delete(key)
  }
}
