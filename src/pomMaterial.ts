import * as THREE from 'three/webgpu';
import {
  Break,
  Fn,
  If,
  Loop,
  abs,
  dFdx,
  dFdy,
  float,
  max,
  mix,
  normalMap,
  normalize,
  parallaxDirection,
  saturate,
  texture as textureNode,
  uniform,
  uv,
  vec3,
} from 'three/tsl';

const COLOR_TEXTURE_ANISOTROPY = 8;
const DATA_TEXTURE_ANISOTROPY = 4;
const PARALLAX_MIN_LAYERS = 24;
const PARALLAX_MAX_LAYERS = 40;
const PARALLAX_REFINEMENT_STEPS = 5;

export type LoadedTextureSet = {
  albedo: THREE.Texture;
  normal?: THREE.Texture;
  roughness?: THREE.Texture;
  ao?: THREE.Texture;
  height?: THREE.Texture;
  metalness?: THREE.Texture;
};

export type MaterialMapUrls = {
  albedo: string;
  normal?: string;
  roughness?: string;
  ao?: string;
  height?: string;
  metalness?: string;
};

export type SurfaceMaterialOptions = {
  pomEnabled: boolean;
  pomScale: number;
  tiling: number;
};

export function configureSurfaceTextures(textures: LoadedTextureSet) {
  textures.albedo.colorSpace = THREE.SRGBColorSpace;

  for (const texture of [textures.normal, textures.roughness, textures.ao, textures.height, textures.metalness]) {
    if (texture) {
      texture.colorSpace = THREE.NoColorSpace;
    }
  }

  for (const texture of Object.values(textures)) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = texture === textures.albedo || texture === textures.normal
      ? COLOR_TEXTURE_ANISOTROPY
      : DATA_TEXTURE_ANISOTROPY;
    texture.needsUpdate = true;
  }
}

export function createSurfaceMaterial(textures: LoadedTextureSet, options: SurfaceMaterialOptions) {
  const uvScale = uniform(options.tiling);
  const scaledUv = uv().mul(uvScale);
  const usePom = options.pomEnabled && Boolean(textures.height);
  const mappedUv = usePom && textures.height
    ? parallaxOcclusionMapping(textureNode(textures.height))(
        scaledUv,
        normalize(parallaxDirection as any),
        uniform(options.pomScale),
      )
    : scaledUv;

  const material = new THREE.MeshStandardNodeMaterial({
    metalness: textures.metalness ? 1 : 0,
    roughness: textures.roughness ? 0.7 : 0.82,
  });

  material.colorNode = textureNode(textures.albedo, mappedUv).rgb;

  if (textures.normal) {
    material.normalNode = normalMap(textureNode(textures.normal, mappedUv));
  }

  if (textures.roughness) {
    material.roughnessNode = textureNode(textures.roughness, mappedUv).r;
  }

  if (textures.ao) {
    material.aoNode = textureNode(textures.ao, mappedUv).r;
  }

  if (textures.metalness) {
    material.metalnessNode = textureNode(textures.metalness, mappedUv).r;
  }

  return material;
}

export function getOrderedTextureEntries(mapUrls: MaterialMapUrls) {
  return Object.entries(mapUrls).filter((entry): entry is [keyof MaterialMapUrls, string] => Boolean(entry[1]));
}

function parallaxOcclusionMapping(heightMap: ReturnType<typeof textureNode>) {
  return Fn((args: [any, any, any]) => {
    const [startUv, viewDirTs, depthScale] = args;
    const ddxUv = dFdx(startUv);
    const ddyUv = dFdy(startUv);
    const safeViewZ = max(abs(viewDirTs.z), 0.2);
    const angleFactor = saturate(float(1).sub(safeViewZ).div(0.8));
    const depthLayers = mix(float(PARALLAX_MIN_LAYERS), float(PARALLAX_MAX_LAYERS), angleFactor);
    const layerDepth = float(1).div(depthLayers);
    const uvDelta = viewDirTs.xy.mul(depthScale).div(safeViewZ.mul(depthLayers));
    const posDelta = vec3(uvDelta, layerDepth);
    const currentPos = vec3(startUv, 1).toVar();
    const prevPos = vec3(startUv, 1).toVar();
    const sampleHeight = (sampleUv: any) => (heightMap.sample(sampleUv) as any).grad(ddxUv, ddyUv).r;

    Loop(PARALLAX_MAX_LAYERS, () => {
      const heightSample = sampleHeight(currentPos.xy);

      If(currentPos.z.lessThanEqual(heightSample), () => {
        Break();
      });

      prevPos.assign(currentPos);
      currentPos.subAssign(posDelta);
    });

    Loop(PARALLAX_REFINEMENT_STEPS, () => {
      const midPos = currentPos.add(prevPos).mul(0.5).toVar();
      const heightSample = sampleHeight(midPos.xy);

      If(midPos.z.lessThanEqual(heightSample), () => {
        currentPos.assign(midPos);
      }).Else(() => {
        prevPos.assign(midPos);
      });
    });

    currentPos.x
      .lessThan(0)
      .or(currentPos.x.greaterThan(1))
      .or(currentPos.y.lessThan(0))
      .or(currentPos.y.greaterThan(1))
      .discard();

    return currentPos.xy;
  });
}
