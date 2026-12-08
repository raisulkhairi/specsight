import { assetUrl } from './api'
import { cropPixels, type Border } from './focusBorder'

/** The part of an image inside `border`, as base64 PNG; null if the image cannot be read. */
export async function cropImage(imageId: string, border: Border): Promise<string | null> {
  try {
    // an <img>, not createImageBitmap: that cannot read SVG
    const img = new Image()
    img.src = assetUrl(imageId)
    await img.decode()
    const r = cropPixels(border, { width: img.naturalWidth, height: img.naturalHeight })
    const canvas = document.createElement('canvas')
    canvas.width = r.width
    canvas.height = r.height
    canvas.getContext('2d')!.drawImage(img, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height)
    return canvas.toDataURL('image/png').split(',')[1] || null
  } catch {
    return null
  }
}
