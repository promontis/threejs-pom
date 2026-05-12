# @promontis/pom

Three.js WebGPU TSL surface materials with parallax occlusion mapping (POM).
This package was formerly developed as the `oprit` demo app and is now published as `@promontis/pom`.

The library exports `createSurfaceMaterial`, `configureSurfaceTextures`, `getOrderedTextureEntries`,
and the related TypeScript types from `src/pomMaterial.ts`.

```ts
import {
  configureSurfaceTextures,
  createSurfaceMaterial,
  type LoadedTextureSet,
} from '@promontis/pom';

const textures: LoadedTextureSet = {
  albedo,
  normal,
  roughness,
  height,
};

configureSurfaceTextures(textures);

const material = createSurfaceMaterial(textures, {
  pomEnabled: true,
  pomScale: 0.025,
  tiling: 1,
});
```

## Demo Viewer

The included React + Three WebGPU viewer can browse Poly Haven textures, inspect the available maps
for the selected texture, and only enables POM when a displacement/height map is available. The
preview includes adjustable sun/fill lighting and a shadow reference for checking material response.

```bash
npm install
npm run dev
```

For WebGPU in Chrome, open the demo via the local URL, for example `http://localhost:5173`.
Chrome can hide `navigator.gpu` on `http://0.0.0.0`, LAN URLs, embedded previews, or when hardware
acceleration/GPU support is disabled.

Build the package and demo:

```bash
npm run build
```

Package output is written to `dist/`; demo output is written to `dist-demo/`.

The Vite dev and preview servers proxy `/polyhaven-api` to `https://api.polyhaven.com` with a custom
User-Agent header, as requested by Poly Haven's API terms.

Texture attribution is listed in `THIRD_PARTY_NOTICES.md`.
