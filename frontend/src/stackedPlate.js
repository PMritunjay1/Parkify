import { registration } from '../shared/plate.js'

// Locate light, rectangular two-row plates without assuming a fixed camera height.
export function findPlate(source) {
  const preview = document.createElement('canvas')
  const width = (preview.width = 320)
  const height = (preview.height = Math.round((width * source.height) / source.width))
  const ctx = preview.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(source, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)
  const mask = new Uint8Array(width * height)
  for (let p = 0; p < mask.length; p++) {
    const i = p * 4
    mask[p] = data[i] > 160 && data[i + 1] > 175 && data[i + 2] > 165
  }
  const queue = new Int32Array(mask.length)
  let best
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue
    let left = width,
      right = 0,
      top = height,
      bottom = 0,
      count = 0
    function visit(index) {
      if (mask[index]) {
        mask[index] = 0
        queue[count++] = index
      }
    }
    visit(p)
    for (let i = 0; i < count; i++) {
      const index = queue[i],
        x = index % width,
        y = Math.floor(index / width)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      if (x) visit(index - 1)
      if (x < width - 1) visit(index + 1)
      visit(index - width)
      visit(index + width)
    }
    const w = right - left + 1,
      h = bottom - top + 1
    if (w < 48 || w > width * 0.95 || w / h < 1.25 || w / h > 2.6 || count < w * h * 0.48) continue
    if (!best || count > best.count) best = { left, top, w, h, count }
  }
  if (!best) return
  const scale = source.width / width
  return { x: best.left * scale, y: best.top * scale, w: best.w * scale, h: best.h * scale }
}

// Reduce screen moiré and shadows before reading both lines as one text block.
export function stackedPlate(source, box, trimBand) {
  const { x, y, w, h } = box
  const left = trimBand ? 0.16 : 0.02
  const canvas = document.createElement('canvas')
  canvas.height = 160
  canvas.width = Math.round(((w * (0.93 - left)) / (0.9 * h)) * canvas.height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.filter = 'grayscale(1) blur(1.3px)'
  ctx.drawImage(
    source,
    x + left * w,
    y + 0.05 * h,
    w * (0.93 - left),
    0.9 * h,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < image.data.length; i += 4) {
    const ink = image.data[i] < 174 ? 0 : 255
    image.data[i] = image.data[i + 1] = image.data[i + 2] = ink
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

export function readStacked(text) {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.replace(/[^A-Z0-9]/g, ''))
  if (lines.length !== 2 || lines.some((line) => line.length < 4)) return
  const value = lines.join('')
  // O and zero can look identical. Only repair mandatory numeric positions.
  const corrected = value
    .replace(/^(?<state>[A-Z]{2})O(?=\d)/, '$<state>0')
    .replace(/[0-9O]{4}$/, (digits) => digits.replaceAll('O', '0'))
  return registration(corrected).number
}
