// Head pets: the hearts that float up while the avatar is being petted. A fixed pool of sprites that share one texture: a heart
// is taken from the pool, floats up, fades and goes back, so nothing is made while it runs and no more than HEARTS are ever alive.
import * as THREE from 'three'

export const HEARTS = 30
const LIFE = 1.3 // seconds a heart lives
const EVERY = 0.1 // seconds between two hearts
const COLORS = [0xff7eb6, 0xff7eb6, 0xe0334f] // two pink for every red

// a white heart with an ink outline and a hard shadow; each sprite tints it
function heartTexture(ink) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')
  const heart = new Path2D('M0 40 C-66 0 -42 -50 0 -20 C42 -50 66 0 0 40Z')
  ctx.translate(60, 62)
  ctx.lineJoin = 'round'
  ctx.lineWidth = 12
  ctx.fillStyle = ctx.strokeStyle = ink
  ctx.translate(7, 7) // the shadow
  ctx.fill(heart)
  ctx.stroke(heart)
  ctx.translate(-7, -7)
  ctx.stroke(heart)
  ctx.fillStyle = '#fff'
  ctx.fill(heart)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// height: how tall the avatar is, so the hearts fit any model. -> { group, alive, update(dt, on, from), dispose }
export function createHearts(height, ink) {
  const texture = heartTexture(ink)
  const group = new THREE.Group()
  const hearts = Array.from({ length: HEARTS }, (_, i) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: COLORS[i % COLORS.length], transparent: true, depthTest: false }))
    sprite.visible = false
    group.add(sprite)
    return { sprite, age: 0, sway: 0, size: 0 }
  })
  let next = 0
  let wait = 0
  let alive = 0

  return {
    group,
    get alive() { return alive },
    // on: being petted right now, from: where the head is (a Vector3). Call once per frame.
    update(dt, on, from) {
      wait -= dt
      if (on && wait <= 0) {
        wait = EVERY
        const heart = hearts[next]
        next = (next + 1) % HEARTS
        heart.age = 0
        heart.sway = Math.random() * 6.28
        heart.size = height * (0.05 + Math.random() * 0.035)
        heart.sprite.position.set(from.x + (Math.random() - 0.5) * height * 0.24, from.y + height * (0.1 + Math.random() * 0.05), from.z)
        heart.sprite.visible = true
      }
      alive = 0
      for (const heart of hearts) {
        const { sprite } = heart
        if (!sprite.visible) continue
        heart.age += dt
        const life = heart.age / LIFE
        if (life >= 1) { sprite.visible = false; continue }
        alive++
        sprite.position.y += dt * height * 0.17
        sprite.position.x += Math.cos(heart.age * 5 + heart.sway) * dt * height * 0.03
        sprite.scale.setScalar(heart.size * Math.min(1, life * 8)) // pops in
        sprite.material.opacity = Math.min(1, (1 - life) * 2.5) // fades out over the last part of its life
        sprite.material.rotation = Math.sin(heart.age * 5 + heart.sway) * 0.25
      }
    },
    dispose() {
      texture.dispose()
      for (const heart of hearts) heart.sprite.material.dispose()
    },
  }
}
