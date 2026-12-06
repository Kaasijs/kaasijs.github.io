// Loads an avatar and gives every part a cel-shaded material.
// The site's own avatar is one self-contained GLB (its textures inside), the same kind of file anyone can upload for their card.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const SITE_AVATAR = '/assets/avatar/Kaasijs-web.glb'

// cel shading: light is snapped to three flat tones
const tones = new THREE.DataTexture(new Uint8Array([140, 205, 255]), 3, 1, THREE.RedFormat)
tones.needsUpdate = true
const toon = (props) => new THREE.MeshToonMaterial({ gradientMap: tones, ...props })

// Each mesh keeps its texture and colour and gets the same cel shading; the meshes with morph targets (Blink, Happy) are the faces.
async function load(src) {
  const gltf = await new GLTFLoader().loadAsync(src)
  const faces = []
  gltf.scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    mesh.frustumCulled = false
    const shade = ({ map, color, transparent, opacity, alphaTest, side, depthWrite }) => // a see-through texture (a mouth drawn on a plane) has to stay see-through
      toon({ map, color, transparent, opacity, alphaTest, side, depthWrite }) // vertex colours are left out: in most models they are masks for other software and would paint the skin black
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(shade) : shade(mesh.material)
    if (mesh.morphTargetDictionary) faces.push(mesh)
  })
  return { scene: gltf.scene, animations: gltf.animations, faces }
}

// Resolves to { scene, animations, faces }. src: the address of someone's own GLB; without it, the site's avatar.
export const loadAvatar = (src) => load(src || SITE_AVATAR)
