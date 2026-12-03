// Puts the avatar on stage inside a host element: lit, outlined, framed from CSS variables, following the cursor, and happy to be petted.
import * as THREE from 'three'
import { createHearts } from './petting.js'
import whileVisible from './whileVisible.js'

const FOV = 24
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
const REACH = [0.37, 0.22] // metres of room left and right of the body, so the raised arm is never cut off
const OUTLINE = 6 // px
const HEAD = { up: 0.15, radius: 0.1 } // the head is a circle this far above its bone and this wide, as fractions of the avatar's height: only there does it get petted
// Head pets: the head dips down under the hand, and it eases in and out.
const PET = { lean: 0.24, ease: 0.1, tap: 0.9, stroke: 80 } // radians; seconds; seconds; px/s: the mouse must move faster than this over the head to pet it
const DIRECTIONS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)])

// A soft dark blob that sits on the ground under the feet.
function shadowTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(58, 21, 48, 0.35)')
  gradient.addColorStop(1, 'rgba(58, 21, 48, 0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

// onPet runs each time the head starts getting pets. Returns a function that stops everything again.
export function startStage(host, { scene: model, animations, faces }, onPet = () => {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.autoClear = false // the outline passes and the model are drawn into one frame, cleared by hand
  host.appendChild(renderer.domElement)

  // stand the model on the ground, centred
  const box = new THREE.Box3().setFromObject(model)
  const height = box.max.y - box.min.y
  model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, 0)
  const pivot = new THREE.Group().add(model)
  pivot.rotation.y = -THREE.MathUtils.degToRad(10) // turned 10 degrees to her right (the left of the screen)

  // lit so the brightest band shows the texture colours exactly; light mode gets a warm sun, a sky/ground fill and a floor shadow
  const sun = new THREE.DirectionalLight()
  const fill = new THREE.HemisphereLight()
  const floor = new THREE.Mesh(new THREE.CircleGeometry(height * 0.3, 32), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = height * 0.002
  const LIGHT = {
    dark: { sun: [0xffffff, 1.5, [4, 3, 3]], fill: [0xffffff, 0xf5c6d4, 1.65], floor: false },
    light: { sun: [0xfff1dc, 1.7, [3, 4, 4]], fill: [0xdff3ff, 0xf0b8c8, 1.3], floor: true },
  }
  const applyTheme = () => {
    const set = LIGHT[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light']
    sun.color.set(set.sun[0]); sun.intensity = set.sun[1]; sun.position.set(...set.sun[2])
    fill.color.set(set.fill[0]); fill.groundColor.set(set.fill[1]); fill.intensity = set.fill[2]
    floor.visible = set.floor
  }
  applyTheme()
  const scene = new THREE.Scene().add(pivot, sun, fill, floor)
  scene.matrixWorldAutoUpdate = false // updated once per frame in draw(), not once per pass
  const camera = new THREE.PerspectiveCamera(FOV, 1, height / 100, height * 20)

  // wave if there is a wave, otherwise the first clip
  const mixer = new THREE.AnimationMixer(model)
  const clip = animations.find((a) => /wave/i.test(a.name)) ?? animations[0]
  if (clip) mixer.clipAction(clip).play()
  const { Blink: blink, Happy: happy } = faces[0]?.morphTargetDictionary ?? {}

  // Outline: the model is stamped in flat ink, shifted a few pixels in eight directions,
  // then drawn normally on top. That leaves a clean silhouette of even thickness.
  const ink = getComputedStyle(document.documentElement).getPropertyValue('--outline').trim()
  const hearts = createHearts(height, ink)
  scene.add(hearts.group)
  const shift = { value: new THREE.Vector2() }
  const stamp = new THREE.MeshBasicMaterial({ color: ink })
  stamp.onBeforeCompile = (shader) => {
    shader.uniforms.shift = shift
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform vec2 shift;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.xy += shift * gl_Position.w;')
  }

  const size = { w: 1, h: 1 }
  const draw = () => {
    scene.updateMatrixWorld()
    renderer.clear()
    scene.overrideMaterial = stamp
    const floorShown = floor.visible
    floor.visible = hearts.group.visible = false // the floor shadow and the hearts are not part of the silhouette
    for (const [dx, dy] of DIRECTIONS) {
      shift.value.set((dx * OUTLINE * 2) / size.w, (dy * OUTLINE * 2) / size.h)
      renderer.render(scene, camera)
    }
    scene.overrideMaterial = null
    floor.visible = floorShown
    hearts.group.visible = true
    renderer.clearDepth()
    renderer.render(scene, camera)
  }

  // The page decides the framing through CSS variables: where the body sits across the box (--avatar-x)
  // and how much of the legs are cropped away, as a fraction of the height (--avatar-crop).
  // The camera backs off until that slice fits the height, and the arm fits the width.
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host
    Object.assign(size, { w, h })
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    const css = (name, fallback) => parseFloat(getComputedStyle(host).getPropertyValue(name)) || fallback
    const x = css('--avatar-x', 0.5)
    const low = css('--avatar-crop', 0) * height
    const high = 1.12 * height // a little room above the ears
    const distance = Math.max((high - low) / (2 * TAN), Math.max(REACH[0] / x, REACH[1] / (1 - x)) / (2 * TAN * camera.aspect))
    const wide = 2 * distance * TAN * camera.aspect
    camera.position.set(-(x - 0.5) * wide, (low + high) / 2, distance)
    camera.updateProjectionMatrix()
  }
  const resizing = new ResizeObserver(() => { resize(); draw() }) // resizing clears the canvas, so draw again right away
  resizing.observe(host)
  resize()

  // The head and eyes follow the cursor. What counts is where the cursor is relative to the head on screen (the
  // avatar stands wherever the page puts it), so the head looks straight ahead when the cursor is right on it.
  // The turn is eased so it glides, and handed to the bones after the animation has posed them.
  // A finger has no hover, so on touch it pets while the finger rests on the avatar, and a tap pets for a moment.
  const pointer = { x: 0, y: 0, inside: false, touch: false, down: false, tap: 0, moved: 0, speed: 0 } // moved: px since the last frame, speed: px/s, smoothed
  const aim = { x: 0, y: 0 } // -1..1, from the head to the cursor
  const look = { yaw: 0, pitch: 0 } // neck and head
  const gaze = { yaw: 0, pitch: 0 } // eyes: quicker and a little wider than the head
  const pet = { k: 0, on: false } // how petted it is (0..1, eased), and whether it is being petted right now
  const onMove = (e) => { if (pointer.inside) pointer.moved += Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y); pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true; pointer.touch = e.pointerType === 'touch' }
  const onDown = (e) => { onMove(e); pointer.down = true; pointer.tap = PET.tap }
  const onUp = () => { pointer.down = false }
  const onLeave = () => { pointer.inside = false }
  const theming = new MutationObserver(() => { applyTheme(); draw() }) // the theme toggle relights the model live
  theming.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  const listening = new AbortController() // window listeners, all taken off again in one go
  for (const [type, fn] of [['pointermove', onMove], ['pointerdown', onDown], ['pointerup', onUp], ['pointercancel', onUp]]) addEventListener(type, fn, { passive: true, signal: listening.signal })
  document.documentElement.addEventListener('pointerleave', onLeave, { signal: listening.signal })
  const [neck, head, eyeL, eyeR] = ['Neck', 'Head', 'Eye.L', 'Eye.R'].map((name) => model.getObjectByName(name.replace('.', '')) ?? model.getObjectByName(name))
  if (!head) console.warn('[stage] no "Head" bone: the head will not follow the cursor')
  const rad = THREE.MathUtils.degToRad
  const MAX = { yaw: rad(35), pitch: rad(20) }
  const EYE = { yaw: rad(22), pitch: rad(14) }

  const turns = [[neck, 0.4, look], [head, 0.6, look], [eyeL, 1, gaze], [eyeR, 1, gaze]]
    .filter(([bone]) => bone)
    .map(([bone, share, angles]) => ({ bone, share, angles, lean: angles === look ? share : 0, q: new THREE.Quaternion(), euler: new THREE.Euler(0, 0, 0, 'YXZ') }))
  const headAt = new THREE.Vector3()
  const headTop = new THREE.Vector3()
  const heartsFrom = new THREE.Vector3(0, height * 0.85, 0) // stays here when the model has no head bone

  const stop = whileVisible(host, (dt, elapsed) => {
    for (const { bone, q } of turns) bone.quaternion.multiply(q.invert()) // take last frame's turn off, in case no clip rewrites this bone
    mixer.update(dt * (1 - 0.5 * pet.k)) // the wave slows to half speed while petted

    // where the cursor is in the box, and where the head is on screen, in pixels, so the aim is measured from it
    let over = false
    aim.x = aim.y = 0 // cursor left the window: back to centre
    if (pointer.inside) {
      const box = host.getBoundingClientRect()
      if (head) {
        head.getWorldPosition(headAt)
        headTop.copy(headAt).y += HEAD.up * height + HEAD.radius * height
        headAt.y += HEAD.up * height
        headAt.project(camera)
        headTop.project(camera)
        const cx = box.left + ((headAt.x + 1) / 2) * box.width
        const cy = box.top + ((1 - headAt.y) / 2) * box.height
        over = Math.hypot(pointer.x - cx, pointer.y - cy) < ((headAt.y - headTop.y) * -1 * box.height) / 2 // on the head: within its radius, in pixels
        const reach = Math.min(innerWidth, 900) * 0.4 // this far from the head counts as looking all the way round
        aim.x = THREE.MathUtils.clamp((pointer.x - (box.left + ((headAt.x + 1) / 2) * box.width)) / reach, -1, 1)
        aim.y = THREE.MathUtils.clamp((pointer.y - (box.top + ((1 - headAt.y) / 2) * box.height)) / reach, -1, 1)
      }
    }

    // petted while the cursor is on the avatar, or a finger rests on it (a tap counts for a moment)
    pointer.tap = Math.max(0, pointer.tap - dt)
    if (dt > 0) pointer.speed += (pointer.moved / dt - pointer.speed) * (1 - Math.exp(-dt / 0.15))
    pointer.moved = 0
    const petting = over && (pointer.touch ? pointer.down || pointer.tap > 0 : pointer.speed > PET.stroke) // a mouse has to stroke: resting on the head does nothing
    if (petting && !pet.on) onPet()
    pet.on = petting
    pet.k += ((petting ? 1 : 0) - pet.k) * (1 - Math.exp(-dt / PET.ease)) // back to idle in about 0.4s
    const calm = 1 - 0.7 * pet.k // it stops chasing the cursor and enjoys it

    look.yaw += (aim.x * MAX.yaw * calm - look.yaw) * 0.08
    look.pitch += (aim.y * MAX.pitch * calm - look.pitch) * 0.08
    gaze.yaw += (aim.x * EYE.yaw * calm - gaze.yaw) * 0.2
    gaze.pitch += (aim.y * EYE.pitch * calm - gaze.pitch) * 0.2
    for (const { bone, share, angles, lean, q, euler } of turns) bone.quaternion.multiply(q.setFromEuler(euler.set(angles.pitch * share + PET.lean * pet.k * lean, angles.yaw * share, 0)))

    // blink every 4s; petted, the eyes close in contentment (the model's Happy shape alone only moves the mouth and brows a little)
    const blinking = Math.max(0, 1 - Math.abs((elapsed % 4) - 0.1) / 0.1, pet.k)
    for (const face of faces) {
      if (blink !== undefined) face.morphTargetInfluences[blink] = blinking
      if (happy !== undefined) face.morphTargetInfluences[happy] = pet.k
    }
    if (head) head.getWorldPosition(heartsFrom)
    hearts.update(dt, petting, heartsFrom)
    draw()
  })

  return () => {
    stop()
    resizing.disconnect()
    theming.disconnect()
    listening.abort()
    hearts.dispose()
    renderer.dispose()
  }
}
