import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three'

/** Every texture is drawn here with the canvas, so the game ships no image files. */

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  const context = element.getContext('2d')
  if (!context) throw new Error('2D canvas is not available')
  return [element, context]
}

function finish(element: HTMLCanvasElement, repeat = false): Texture {
  const texture = new CanvasTexture(element)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  if (repeat) texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

/** The Arc mark: a bright open arc with a dot, drawn small so it reads on signs from a distance. */
export function drawArcMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color = '#ffffff'): void {
  const gradient = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius)
  gradient.addColorStop(0, '#2cf5a6')
  gradient.addColorStop(1, '#22d3ee')
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineWidth = radius * 0.28
  ctx.strokeStyle = gradient
  ctx.beginPath()
  ctx.arc(cx, cy, radius, Math.PI * 0.85, Math.PI * 2.15)
  ctx.stroke()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(cx + radius * 0.02, cy + radius * 0.12, radius * 0.16, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Asphalt with lane markings. `lanes` of 0 gives plain asphalt with only edge lines (used where the road changes width). */
export function roadTexture(lanes: number): Texture {
  const [el, ctx] = canvas(512, 512)
  ctx.fillStyle = '#2b2e35'
  ctx.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 2600; i += 1) {
    ctx.fillStyle = `rgba(${130 + Math.random() * 60},${130 + Math.random() * 60},${140 + Math.random() * 60},${Math.random() * 0.1})`
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2)
  }
  // The darker tyre grooves in the middle of each lane.
  const count = Math.max(1, lanes)
  for (let lane = 0; lane < count; lane += 1) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)'
    ctx.fillRect(((lane + 0.5) / count) * 512 - 70 / count, 0, 140 / count, 512)
  }
  ctx.fillStyle = '#f4f4f0'
  ctx.fillRect(14, 0, 8, 512)
  ctx.fillRect(490, 0, 8, 512)
  for (let lane = 1; lane < lanes; lane += 1) {
    const x = (lane / lanes) * 512
    for (let y = 0; y < 512; y += 256) ctx.fillRect(x - 3, y, 6, 112)
  }
  return finish(el, true)
}

export function speedSign(limit: number): Texture {
  const [el, ctx] = canvas(128, 128)
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(64, 64, 62, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#d62828'
  ctx.lineWidth = 12
  ctx.beginPath()
  ctx.arc(64, 64, 54, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#111'
  ctx.font = '800 56px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(limit), 64, 68)
  return finish(el)
}

export function chevronSign(): Texture {
  const [el, ctx] = canvas(128, 128)
  ctx.fillStyle = '#f5b800'
  ctx.fillRect(0, 0, 128, 128)
  ctx.fillStyle = '#111'
  ctx.fillRect(0, 0, 128, 8)
  ctx.fillRect(0, 120, 128, 8)
  ctx.lineWidth = 16
  ctx.lineCap = 'square'
  ctx.strokeStyle = '#111'
  ctx.beginPath()
  ctx.moveTo(40, 22)
  ctx.lineTo(88, 64)
  ctx.lineTo(40, 106)
  ctx.stroke()
  return finish(el)
}

export type BillboardKind = 'mark' | 'built' | 'title' | 'neon'

/** Roadside billboards and gantry panels that carry the Arc branding. */
export function billboardTexture(kind: BillboardKind): Texture {
  const [el, ctx] = canvas(1024, 384)
  const background = ctx.createLinearGradient(0, 0, 1024, 384)
  if (kind === 'neon') {
    background.addColorStop(0, '#06141f')
    background.addColorStop(1, '#0b2a33')
  } else {
    background.addColorStop(0, '#0b1f2a')
    background.addColorStop(1, '#0f3a3a')
  }
  ctx.fillStyle = background
  ctx.fillRect(0, 0, 1024, 384)
  ctx.strokeStyle = 'rgba(44,245,166,0.8)'
  ctx.lineWidth = 10
  ctx.strokeRect(14, 14, 996, 356)
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#ffffff'
  if (kind === 'mark') {
    drawArcMark(ctx, 300, 192, 120)
    ctx.font = '800 170px system-ui, sans-serif'
    ctx.fillText('ARC', 470, 200)
  } else if (kind === 'built') {
    drawArcMark(ctx, 150, 192, 80)
    ctx.font = '700 90px system-ui, sans-serif'
    ctx.fillText('Built on Arc', 270, 200)
  } else if (kind === 'title') {
    ctx.font = '800 112px system-ui, sans-serif'
    ctx.fillText('ARC STREET', 90, 140)
    ctx.fillStyle = '#2cf5a6'
    ctx.fillText('RACING', 90, 266)
    drawArcMark(ctx, 850, 192, 90)
  } else {
    drawArcMark(ctx, 512, 130, 70)
    ctx.textAlign = 'center'
    ctx.font = '800 120px system-ui, sans-serif'
    ctx.shadowColor = '#2cf5a6'
    ctx.shadowBlur = 30
    ctx.fillText('ARC', 512, 290)
  }
  return finish(el)
}

export function gateTexture(label: string, tone: string): Texture {
  const [el, ctx] = canvas(1024, 192)
  ctx.fillStyle = tone
  ctx.fillRect(0, 0, 1024, 192)
  ctx.fillStyle = 'rgba(0,0,0,0.25)'
  for (let x = 0; x < 1024; x += 128) ctx.fillRect(x, 0, 64, 192)
  ctx.fillStyle = '#ffffff'
  ctx.font = '800 110px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, 512, 100)
  drawArcMark(ctx, 90, 96, 46)
  drawArcMark(ctx, 934, 96, 46)
  return finish(el)
}

export function checkeredTexture(): Texture {
  const [el, ctx] = canvas(256, 64)
  for (let x = 0; x < 16; x += 1) for (let y = 0; y < 4; y += 1) {
    ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#111111'
    ctx.fillRect(x * 16, y * 16, 16, 16)
  }
  return finish(el, true)
}

/** Lit windows for buildings. */
export function windowTexture(): Texture {
  const [el, ctx] = canvas(128, 256)
  ctx.fillStyle = '#1a2233'
  ctx.fillRect(0, 0, 128, 256)
  for (let y = 8; y < 248; y += 16) for (let x = 8; x < 120; x += 16) {
    const lit = Math.random() < 0.55
    ctx.fillStyle = lit ? (Math.random() < 0.7 ? '#ffe9a8' : '#9fd8ff') : '#27324a'
    ctx.fillRect(x, y, 9, 9)
  }
  return finish(el, true)
}

export function softDot(): Texture {
  const [el, ctx] = canvas(64, 64)
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.45)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  return finish(el)
}
