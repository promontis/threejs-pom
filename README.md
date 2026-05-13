# @promontis/pom

[![npm version](https://img.shields.io/npm/v/@promontis/pom.svg?color=blue)](https://www.npmjs.com/package/@promontis/pom)
[![npm downloads](https://img.shields.io/npm/dm/@promontis/pom.svg)](https://www.npmjs.com/package/@promontis/pom)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@promontis/pom?label=minzipped)](https://bundlephobia.com/package/@promontis/pom)
[![license](https://img.shields.io/npm/l/@promontis/pom.svg)](./LICENSE)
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
npm install @promontis/pom three
```

`three` is a peer dependency — bring your own version (>=0.180.0).

## Quick start

```ts
import * as THREE from 'three/webgpu';
import {
  configureSurfaceTextures,
  createSurfaceMaterial,
  type LoadedTextureSet,
} from '@promontis/pom';

const loader = new THREE.TextureLoader();
const textures: LoadedTextureSet = {
  albedo:    loader.load('/textures/brick_albedo.jpg'),
  normal:    loader.load('/textures/brick_normal.jpg'),
  roughness: loader.load('/textures/brick_roughness.jpg'),
  height:    loader.load('/textures/brick_height.png'),
  // ao, metalness are also supported and optional
};

// Set color space, wrapping, and anisotropy on the texture set.
configureSurfaceTextures(textures);

const material = createSurfaceMaterial(textures, {
  pomEnabled: true,
  pomScale:   0.025, // depth of the parallax effect in UV units
  tiling:     1,
});

const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
mesh.rotation.x = -Math.PI / 2;
scene.add(mesh);
```

> [!TIP]
> The renderer must be a `THREE.WebGPURenderer`. POM relies on the TSL
> `parallaxDirection` node, which is only available on the WebGPU pipeline.

## API

### `createSurfaceMaterial(textures, options): MeshStandardNodeMaterial`

Returns a `THREE.MeshStandardNodeMaterial` wired up for PBR with optional
parallax occlusion mapping.

```ts
type SurfaceMaterialOptions = {
  pomEnabled: boolean;
  pomScale:   number; // displacement scale (0.005 – 0.1 is a useful range)
  tiling:     number; // UV multiplier
};
```

POM is automatically skipped when `textures.height` is not provided.

### `configureSurfaceTextures(textures)`

Sets sensible defaults on a texture set:

- `albedo` is treated as sRGB; all data maps are linear.
- All maps wrap (`RepeatWrapping`).
- Color maps get anisotropy 8; data maps get 4.

Call this once per texture set, before passing it to `createSurfaceMaterial`.

### `getOrderedTextureEntries(mapUrls)`

Helper for loaders: returns the `[key, url]` entries of a `MaterialMapUrls`
object in a stable order, filtering out empty slots. Useful when feeding a
batch loader like `useLoader(THREE.TextureLoader, urls)`.

### Types

```ts
type LoadedTextureSet = {
  albedo: THREE.Texture;
  normal?: THREE.Texture;
  roughness?: THREE.Texture;
  ao?: THREE.Texture;
  height?: THREE.Texture;
  metalness?: THREE.Texture;
};

type MaterialMapUrls = {
  albedo: string;
  normal?: string;
  roughness?: string;
  ao?: string;
  height?: string;
  metalness?: string;
};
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
import * as THREE from 'three/webgpu';
import { configureSurfaceTextures, createSurfaceMaterial } from '@promontis/pom';

function Surface({ urls, options }) {
  const [albedo, normal, roughness, height] = useLoader(THREE.TextureLoader, [
    urls.albedo,
    urls.normal,
    urls.roughness,
    urls.height,
  ]);
  const textures = { albedo, normal, roughness, height };

  configureSurfaceTextures(textures);
  const material = createSurfaceMaterial(textures, options);

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[10, 10]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}
```

## Browser support

`@promontis/pom` runs on the WebGPU renderer. Today that means:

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

- `src/` — the published library (`@promontis/pom`)
- `demo/` — the WebGPU viewer deployed to GitHub Pages

## License

MIT © [Promontis](https://promontis.nl). See [LICENSE](./LICENSE) for the full
text and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for upstream
acknowledgements.
