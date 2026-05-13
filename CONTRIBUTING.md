# Contributing to @promontis/threejs-pom

Thanks for considering a contribution! This document describes how to set up
the project, where to make changes, and how we handle pull requests.

## Project layout

```
.
├── src/        # The published library. Do not import demo code from here.
│   ├── index.ts
│   └── pomMaterial.ts
├── demo/       # The Vite + React WebGPU viewer published to GitHub Pages.
│   ├── App.tsx
│   ├── main.tsx
│   ├── polyhaven.ts
│   ├── pbrpx.ts
│   ├── styles.css
│   └── index.html
└── ...
```

`src/` is what ships to npm. `demo/` is the interactive viewer used to develop
and showcase the material — it imports `src/pomMaterial` directly via a
relative path so you can iterate without rebuilding the package.

## Local development

Requirements:

- Node.js 20 or newer
- A browser with [WebGPU](https://caniuse.com/webgpu) enabled (recent Chrome,
  Edge, or Safari Technology Preview)

```bash
npm install
npm run dev
```

Open the printed `http://localhost:5173` URL (not the LAN address — Chrome
hides `navigator.gpu` on `0.0.0.0`).

## Building

- `npm run build:lib` — builds the library to `dist/` and emits `.d.ts` files.
- `npm run build:demo` — builds the demo viewer to `dist-demo/`.
- `npm run build` — both.

## Pull requests

1. Fork the repo and create a feature branch.
2. Keep changes focused. Library changes (`src/`) should not depend on the demo.
3. Run `npm run build` before opening a PR.
4. Describe the WebGPU/TSL context in the PR description; screenshots or short
   recordings of the demo are very welcome.

## Reporting issues

Please include:

- Browser + version + OS
- Whether WebGPU is reported as available (`navigator.gpu` exists)
- A minimal reproduction or a link to the Poly Haven asset that triggers it

## License

By contributing you agree that your contribution is licensed under the MIT
license, the same terms as the rest of the project.
