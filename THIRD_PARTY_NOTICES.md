# Third-Party Notices

This project bundles or links to the following third-party software and data.

## Three.js

This library is built on top of [Three.js](https://threejs.org/) (MIT licensed)
and uses the WebGPU renderer and TSL node material APIs from `three/webgpu` and
`three/tsl`.

## Demo data sources

The demo viewer (in `demo/`) fetches material textures from external services at
runtime. None of these assets are redistributed with this package.

- **Poly Haven** — <https://polyhaven.com/textures>. Textures and metadata are
  retrieved via the [Poly Haven public API](https://github.com/Poly-Haven/Public-API).
  Poly Haven assets are released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/);
  individual asset attribution is shown in the viewer.
- **PBRPX** — <https://pbrpx.com>. The viewer can browse the public asset
  library through the PBRPX API. Refer to the PBRPX site for licensing terms of
  individual assets.

## Parallax occlusion mapping reference implementation

The TSL parallax occlusion mapping function in `src/pomMaterial.ts` is a
reimplementation inspired by the WebGPU reference shader at
<https://github.com/khudiiash/webgpu-renderer> (MIT licensed,
Copyright (c) 2025 Dmytro Khudiyash).
