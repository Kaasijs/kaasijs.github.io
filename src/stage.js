// Puts the avatar on stage inside a host element: lit, outlined, framed from CSS variables, following the cursor.
import * as THREE from 'three'
import whileVisible from './whileVisible.js'

const FOV = 24
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2))
const REACH = [0.37, 0.22] // metres of room left and right of the body, so the raised arm is never cut off
const OUTLINE = 6 // px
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

// Returns a function that stops everything again.
export function startStage(host, { scene: model, animations, faces }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.autoClear = false // the outline passes and the model are drawn into one frame, cleared by hand
  host.appendChild(renderer.domElement)

  // stand the model on the ground, centred
  const box = new THREE.Box3().setFromObject(model)
  const height = box.max.y - box.min.y
  model.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, 0)
  const pivot = new THREE.Group().add(model)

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
  const blink = faces[0]?.morphTargetDictionary?.Blink

  // Outline: the model is stamped in flat ink, shifted a few pixels in eight directions,
  // then drawn normally on top. That leaves a clean silhouette of even thickness.
  const shift = { value: new THREE.Vector2() }
  const stamp = new THREE.MeshBasicMaterial({ color: getComputedStyle(document.documentElement).getPropertyValue('--outline').trim() })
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
    floor.visible = false // the floor shadow is not part of the silhouette
    for (const [dx, dy] of DIRECTIONS) {
      shift.value.set((dx * OUTLINE * 2) / size.w, (dy * OUTLINE * 2) / size.h)
      renderer.render(scene, camera)
    }
    scene.overrideMaterial = null
    floor.visible = floorShown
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
  const pointer = { x: 0, y: 0, inside: false }
  const aim = { x: 0, y: 0 } // -1..1, from the head to the cursor
  const look = { yaw: 0, pitch: 0 } // neck and head
  const gaze = { yaw: 0, pitch: 0 } // eyes: quicker and a little wider than the head
  const onMove = (e) => { Object.assign(pointer, { x: e.clientX, y: e.clientY, inside: true }) }
  const onLeave = () => { pointer.inside = false }
  const theming = new MutationObserver(() => { applyTheme(); draw() }) // the theme toggle relights the model live
  theming.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  addEventListener('pointermove', onMove)
  document.documentElement.addEventListener('pointerleave', onLeave)
  const [neck, head, eyeL, eyeR] = ['Neck', 'Head', 'Eye.L', 'Eye.R'].map((name) => model.getObjectByName(name.replace('.', '')) ?? model.getObjectByName(name))
  if (!head) console.warn('[stage] no "Head" bone: the head will not follow the cursor')
  const rad = THREE.MathUtils.degToRad
  const MAX = { yaw: rad(35), pitch: rad(20) }
  const EYE = { yaw: rad(22), pitch: rad(14) }

  const turns = [[neck, 0.4, look], [head, 0.6, look], [eyeL, 1, gaze], [eyeR, 1, gaze]]
    .filter(([bone]) => bone)
    .map(([bone, share, angles]) => ({ bone, share, angles, q: new THREE.Quaternion(), euler: new THREE.Euler(0, 0, 0, 'YXZ') }))
  const headAt = new THREE.Vector3()

  const stop = whileVisible(host, (dt, elapsed) => {
    for (const { bone, q } of turns) bone.quaternion.multiply(q.invert()) // take last frame's turn off, in case no clip rewrites this bone
    mixer.update(dt)

    // where the head is on screen, in pixels, so the aim is measured from it
    if (head && pointer.inside) {
      const box = host.getBoundingClientRect()
      head.getWorldPosition(headAt).project(camera)
      const reach = Math.min(innerWidth, 900) * 0.4 // this far from the head counts as looking all the way round
      aim.x = THREE.MathUtils.clamp((pointer.x - (box.left + ((headAt.x + 1) / 2) * box.width)) / reach, -1, 1)
      aim.y = THREE.MathUtils.clamp((pointer.y - (box.top + ((1 - headAt.y) / 2) * box.height)) / reach, -1, 1)
    } else aim.x = aim.y = 0 // cursor left the window: back to centre

    look.yaw += (aim.x * MAX.yaw - look.yaw) * 0.08
    look.pitch += (aim.y * MAX.pitch - look.pitch) * 0.08
    gaze.yaw += (aim.x * EYE.yaw - gaze.yaw) * 0.2
    gaze.pitch += (aim.y * EYE.pitch - gaze.pitch) * 0.2
    for (const { bone, share, angles, q, euler } of turns) bone.quaternion.multiply(q.setFromEuler(euler.set(angles.pitch * share, angles.yaw * share, 0)))
    if (blink !== undefined) for (const face of faces) face.morphTargetInfluences[blink] = Math.max(0, 1 - Math.abs((elapsed % 4) - 0.1) / 0.1) // blink every 4s
    draw()
  })

  return () => {
    stop()
    resizing.disconnect()
    theming.disconnect()
    removeEventListener('pointermove', onMove)
    document.documentElement.removeEventListener('pointerleave', onLeave)
    renderer.dispose()
  }
}
