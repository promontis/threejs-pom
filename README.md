# oprit

React + Three WebGPU parallax material browser. The app can browse Poly Haven textures, inspect the
available maps for the selected texture, and only enables POM when a displacement/height map is
available. The preview includes adjustable sun/fill lighting and a shadow reference for checking
material response.

```bash
npm install
npm run dev
```

The Vite dev and preview servers proxy `/polyhaven-api` to `https://api.polyhaven.com` with a custom
User-Agent header, as requested by Poly Haven's API terms.

Texture attribution is listed in `THIRD_PARTY_NOTICES.md`.
