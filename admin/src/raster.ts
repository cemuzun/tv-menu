import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerSrc

export async function pagesOf(file: File): Promise<File[]> {
  const name = file.name.toLowerCase()
  const pdf = file.type === 'application/pdf' || name.endsWith('.pdf')
  if (!pdf) return [file]
  const data = new Uint8Array(await file.arrayBuffer())
  const doc = await getDocument({ data }).promise
  const pages: File[] = []
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number)
    const base = page.getViewport({ scale: 1 })
    const longest = Math.max(base.width, base.height)
    const scale = Math.min(3, 1920 / longest)
    const viewport = page.getViewport({ scale: Math.max(scale, 1) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('canvas')
    await page.render({ canvasContext: context, viewport }).promise
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('jpeg'))), 'image/jpeg', 0.86)
    })
    pages.push(new File([blob], `sayfa-${number}.jpg`, { type: 'image/jpeg' }))
  }
  return pages
}
