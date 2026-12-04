// Loads the avatar and gives every part a cel-shaded material.
// The exported glTF carries no materials, so each mesh is textured by name below.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const DIR = '/assets/avatar/'
// keyed by mesh name as three.js reports it (it drops the dot of the glTF's "Outfit.Belt")
const PARTS = {
  Body: { map: 'Body.webp', placeholders: true, face: true }, // the face carries the Blink morph target
  Hair: { map: 'Hair.webp' },
  Outfit: { map: 'Outfit.webp' },
  OutfitBelt: { map: 'Outfit.webp', vertexColors: true }, // its vertex colours paint the strap black and the studs white
}
// Paw pads and claws are left unpainted (grey checker) in Body.webp; they get flat colours instead.
const PLACEHOLDERS = [
  { color: 0xe0334f, test: (ny) => ny < -0.45 }, // beans: the pads face the ground
  { color: 0xffffff, test: () => true }, // nails
]

// cel shading: light is snapped to three flat tones
const tones = new THREE.DataTexture(new Uint8Array([140, 205, 255]), 3, 1, THREE.RedFormat)
tones.needsUpdate = true
const toon = (props) => new THREE.MeshToonMaterial({ gradientMap: tones, ...props })

// A person's own avatar: one self-contained GLB (its textures inside). Each mesh keeps its texture and colour and gets the same cel shading;
// the meshes with morph targets (Blink, Happy) are the faces.
async function loadOwn(src) {
  const gltf = await new GLTFLoader().loadAsync(src)
  const faces = []
  gltf.scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    mesh.frustumCulled = false
    const shade = ({ map, color, transparent, opacity, alphaTest, side, depthWrite }) => // a see-through texture (a mouth drawn on a plane) has to stay see-through
      toon({ map, color, transparent, opacity, alphaTest, side, depthWrite, vertexColors: !!mesh.geometry.attributes.color })
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(shade) : shade(mesh.material)
    if (mesh.morphTargetDictionary) faces.push(mesh)
  })
  return { scene: gltf.scene, animations: gltf.animations, faces }
}

// Resolves to { scene, animations, faces }. src: the address of someone's own GLB; without it, the site's avatar.
export async function loadAvatar(src) {
  if (src) return loadOwn(src)
  const loader = new THREE.TextureLoader()
  const files = [...new Set(Object.values(PARTS).map((part) => part.map))] // Outfit.webp is shared, load it once
  const [gltf, ...loaded] = await Promise.all([new GLTFLoader().loadAsync(DIR + 'Kaasijs.gltf'), ...files.map((file) => loader.loadAsync(DIR + file))])
  const maps = Object.fromEntries(files.map((file, i) => [file, loaded[i]]))
  for (const map of loaded) { map.flipY = false; map.colorSpace = THREE.SRGBColorSpace }

  const faces = []
  gltf.scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    const part = PARTS[mesh.name] ?? PARTS[mesh.parent.name] // a part made of several materials is a group named after the part, holding Plane, Plane_1...
    if (!part) return console.warn(`[avatar] no material for mesh "${mesh.name}"`)
    mesh.frustumCulled = false
    mesh.material = toon({ map: maps[part.map], vertexColors: !!part.vertexColors })
    if (part.placeholders) splitPlaceholders(mesh, maps[part.map])
    if (part.face) faces.push(mesh)
  })
  return { scene: gltf.scene, animations: gltf.animations, faces }
}

// Triangles that share vertices form an island. An island whose texture is grey checker is a placeholder:
// it moves to its own material group, and its normal decides which kind (beans or nails) it is.
function splitPlaceholders(mesh, map) {
  const { geometry } = mesh
  const index = geometry.index.array
  const { uv, normal } = geometry.attributes

  const root = Array.from({ length: uv.count }, (_, i) => i)
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i }
  for (let i = 0; i < index.length; i += 3) {
    root[find(index[i])] = find(index[i + 1])
    root[find(index[i + 1])] = find(index[i + 2])
  }
  const islands = new Map()
  for (let t = 0; t < index.length; t += 3) {
    const key = find(index[t])
    if (!islands.has(key)) islands.set(key, [])
    islands.get(key).push(t)
  }

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const isChecker = (t) => { // is the texture under this triangle unpainted grey?
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]]
    const x = Math.floor(((uv.getX(a) + uv.getX(b) + uv.getX(c)) / 3) * map.image.width)
    const y = Math.floor(((uv.getY(a) + uv.getY(b) + uv.getY(c)) / 3) * map.image.height)
    ctx.drawImage(map.image, x, y, 1, 1, 0, 0, 1, 1)
    const [r, g, bl] = ctx.getImageData(0, 0, 1, 1).data
    return Math.max(r, g, bl) - Math.min(r, g, bl) < 14 && r > 20 && r < 200
  }

  const groups = [[], ...PLACEHOLDERS.map(() => [])] // [painted, beans, nails]
  for (const tris of islands.values()) {
    const sample = [0, 1, 2, 3, 4].map((k) => tris[Math.floor((k * (tris.length - 1)) / 4)])
    const unpainted = sample.filter(isChecker).length > 2
    const ny = tris.reduce((sum, t) => sum + normal.getY(index[t]), 0) / tris.length
    const kind = unpainted ? PLACEHOLDERS.findIndex((p) => p.test(ny)) + 1 : 0
    groups[kind].push(...tris)
  }

  const sorted = new Uint32Array(index.length)
  geometry.clearGroups()
  let start = 0
  groups.forEach((tris, material) => {
    for (const t of tris) { sorted.set(index.subarray(t, t + 3), start); start += 3 }
    geometry.addGroup(start - tris.length * 3, tris.length * 3, material)
  })
  geometry.setIndex(new THREE.BufferAttribute(sorted, 1))
  mesh.material = [mesh.material, ...PLACEHOLDERS.map(({ color }) => toon({ color }))]
}
