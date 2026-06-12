# @promontis/threejs-pom

[![npm version](https://img.shields.io/npm/v/@promontis/threejs-pom.svg?color=blue)](https://www.npmjs.com/package/@promontis/threejs-pom)
[![npm downloads](https://img.shields.io/npm/dm/@promontis/threejs-pom.svg)](https://www.npmjs.com/package/@promontis/threejs-pom)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@promontis/threejs-pom?label=minzipped)](https://bundlephobia.com/package/@promontis/threejs-pom)
[![license](https://img.shields.io/npm/l/@promontis/threejs-pom.svg)](./LICENSE)
[![demo](https://img.shields.io/badge/demo-github%20pages-7c3aed)](https://promontis.github.io/threejs-pom/)

A [Three.js](https://threejs.org/) **WebGPU TSL surface material** with built-in
**parallax occlusion mapping (POM)**. Drop in your standard PBR maps (albedo,
normal, roughness, AO, height, metalness) and get a node material with a real
ray-marched height field — not just a normal map fake — running entirely on the
GPU.

> [!NOTE]
> POM uses the `parallaxDirection` TSL node and runs on the WebGPU renderer. It
> requires a browser with WebGPU enabled and a Three.js build that includes the
> `three/webgpu` and `three/tsl` entry points.

## Try it

**Live demo:** <https://promontis.github.io/threejs-pom/>

The demo lets you browse Poly Haven and PBRPX textures, swap PBR maps live, and
play with depth, tiling, and lighting. POM is automatically disabled for assets
without a displacement map.

## Install

```bash
npm install @promontis/threejs-pom three
```

`three` is a peer dependency — bring your own version (>=0.180.0).

## Quick start

```ts
import * as THREE from 'three/webgpu';
import { createPomMaterial } from '@promontis/threejs-pom';

const loader = new THREE.TextureLoader();

const material = createPomMaterial({
  albedo:    loader.load('/textures/brick_albedo.jpg'),
  normal:    loader.load('/textures/brick_normal.jpg'),
  roughness: loader.load('/textures/brick_roughness.jpg'),
  height:    loader.load('/textures/brick_height.png'),
  // ao, metalness are also supported and optional
  depth:  0.025, // parallax depth in UV units (default 0.025)
  repeat: 1,     // UV tiling multiplier (default 1)
});

const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
mesh.rotation.x = -Math.PI / 2;
scene.add(mesh);

// Tweak live without rebuilding the material:
material.pom.depth.value  = 0.05;
material.pom.repeat.value = 2;
```

> [!TIP]
> The renderer must be a `THREE.WebGPURenderer`. POM relies on the TSL
> `parallaxDirection` node, which is only available on the WebGPU pipeline.

## API

### `createPomMaterial(options): PomMaterial`

Returns a `THREE.MeshStandardNodeMaterial` wired up for PBR with optional
parallax occlusion mapping. Texture color space, wrapping, and anisotropy are
configured for you — pass raw `THREE.Texture` instances straight from your
loader.

```ts
type PomMaterialOptions = {
  albedo:     THREE.Texture;
  normal?:    THREE.Texture;
  roughness?: THREE.Texture;
  ao?:        THREE.Texture;
  height?:    THREE.Texture;
  metalness?: THREE.Texture;

  /** Parallax depth in UV units. Default 0.025. Useful range: 0.005 – 0.1. */
  depth?:  number;
  /** UV repeat multiplier (tiling). Default 1. */
  repeat?: number;
};
```

POM is enabled automatically when `height` is supplied, and skipped otherwise.

### `parallaxOcclusionUv(sampleHeight, options?)`

The raw POM march as a composable TSL function, for cases where the built-in
material is too rigid — layered terrains that blend several height maps,
custom tangent frames, or a distance fade on the parallax depth.

```ts
import { texture, cameraPosition, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { parallaxOcclusionUv } from '@promontis/threejs-pom';

// Example: ground in world XZ space with a blended height field and a
// distance fade, inside your own node material.
const heightA = texture(forestDisplacement);
const heightB = texture(mossDisplacement);

const marchUv = parallaxOcclusionUv(
  (uv, ddx, ddy) =>
    heightA.sample(uv).grad(ddx, ddy).r
      .mix(heightB.sample(uv).grad(ddx, ddy).r, layerBlend),
  { minLayers: 8, maxLayers: 8, refinementSteps: 3, edgeBehavior: 'none' },
);

const viewDir = cameraPosition.sub(positionWorld).normalize();
const viewTs = vec3(viewDir.x, viewDir.z, viewDir.y.abs()); // world-XZ tangent frame
const fade = smoothstep(55, 18, positionWorld.sub(cameraPosition).length());
const groundUv = marchUv(worldUv, viewTs, fade.mul(0.06));
```

- `sampleHeight(uv, ddx, ddy)` — your height field. The gradients of the
  unmarched UV are passed in so you can pin mip selection with
  `texture.sample(uv).grad(ddx, ddy)`; the march loop is divergent and
  hardware-derived gradients there cause mip shimmer.
- `options.minLayers` / `maxLayers` (24 / 40) — march resolution; the layer
  count scales with grazing angle between the two. Set them equal for a fixed
  count.
- `options.refinementSteps` (5) — binary refinement after the linear march.
- `options.edgeBehavior` (`'discard'`) — `'discard'` for single-tile surfaces
  (silhouettes reveal occlusion at edges), `'none'` for repeating surfaces
  where neighbouring tiles continue the height field.
- `options.minViewZ` (0.2) — grazing-angle clamp on the tangent-space view Z.

The returned `Fn` takes `(startUv, viewDirTs, depthScale)` and returns the
displaced UV; sample all your maps with it. `createPomMaterial` is built on
this same function.

The returned material has a `.pom` field with live uniforms — assign to
`.value` to tweak at runtime without rebuilding the shader graph:

```ts
material.pom.depth.value  = 0.04;
material.pom.repeat.value = 4;
```

## How the POM works

The shader is implemented entirely in [TSL](https://github.com/mrdoob/three.js/wiki/Three.js-Shading-Language):

1. The view direction is transformed into tangent space using the built-in
   `parallaxDirection` node.
2. A `Loop` (24–40 layers depending on grazing angle) ray-marches into the
   height field until it intersects the surface.
3. A 5-step refinement loop bisects the last segment for sub-layer precision.
4. UVs that escape the `[0, 1]` range after marching are `discard`-ed, so the
   silhouette correctly reveals occlusion at the geometry edges.

See [`src/pomMaterial.ts`](./src/pomMaterial.ts) for the full implementation —
it is intentionally short and self-contained (~150 LOC).

## React Three Fiber example

```tsx
import { Canvas, useLoader } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three/webgpu';
import { createPomMaterial } from '@promontis/threejs-pom';

function Surface({ urls, depth, repeat }) {
  const [albedo, normal, roughness, height] = useLoader(THREE.TextureLoader, [
    urls.albedo,
    urls.normal,
    urls.roughness,
    urls.height,
  ]);

  // Recreate only when the texture set changes; depth and repeat live as uniforms.
  const material = useMemo(
    () => createPomMaterial({ albedo, normal, roughness, height, depth, repeat }),
    [albedo, normal, roughness, height],
  );

  useEffect(() => { material.pom.depth.value = depth; },  [material, depth]);
  useEffect(() => { material.pom.repeat.value = repeat; }, [material, repeat]);

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[10, 10]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}
```

## Browser support

`@promontis/threejs-pom` runs on the WebGPU renderer. Today that means:

| Browser            | Status |
|--------------------|--------|
| Chrome / Edge ≥113 | ✅      |
| Safari TP / 17.4+  | ✅      |
| Firefox            | Behind `dom.webgpu.enabled` |

Chrome can hide `navigator.gpu` on `http://0.0.0.0`, LAN URLs, embedded
previews, or when hardware acceleration is disabled. Use `http://localhost`
for development.

## Contributing

PRs welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for the project layout
and dev setup. The repo is split into two folders:

- `src/` — the published library (`@promontis/threejs-pom`)
- `demo/` — the WebGPU viewer deployed to GitHub Pages

## License

MIT © [Promontis](https://promontis.nl). See [LICENSE](./LICENSE) for the full
text and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for upstream
acknowledgements.
