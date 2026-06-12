import * as THREE from 'three/webgpu';
import {
  normalMap,
  normalize,
  parallaxDirection,
  texture as textureNode,
  uniform,
  uv,
} from 'three/tsl';
import { parallaxOcclusionUv } from './parallaxOcclusionUv';

const COLOR_TEXTURE_ANISOTROPY = 8;
const DATA_TEXTURE_ANISOTROPY = 4;

const DEFAULT_DEPTH = 0.025;
const DEFAULT_REPEAT = 1;

export type PomTextures = {
  albedo: THREE.Texture;
  normal?: THREE.Texture;
  roughness?: THREE.Texture;
  ao?: THREE.Texture;
  height?: THREE.Texture;
  metalness?: THREE.Texture;
};

export type PomMaterialOptions = PomTextures & {
  /** Depth of the parallax effect in UV units. Ignored when no `height` texture is supplied. Default 0.025. */
  depth?: number;
  /** UV repeat multiplier (tiling). Default 1. */
  repeat?: number;
};

export type LiveUniform<TValue> = { value: TValue };

export type PomUniforms = {
  depth: LiveUniform<number>;
  repeat: LiveUniform<number>;
};

export type PomMaterial = THREE.MeshStandardNodeMaterial & {
  /** Live uniforms; mutate `.value` to tweak at runtime without recreating the material. */
  pom: PomUniforms;
};

export function createPomMaterial(options: PomMaterialOptions): PomMaterial {
  const {
    albedo,
    normal,
    roughness,
    ao,
    height,
    metalness,
    depth = DEFAULT_DEPTH,
    repeat = DEFAULT_REPEAT,
  } = options;

  configureTextures({ albedo, normal, roughness, ao, height, metalness });

  const depthUniform = uniform(depth);
  const repeatUniform = uniform(repeat);

  const scaledUv = uv().mul(repeatUniform);
  const heightMap = height ? textureNode(height) : null;
  const mappedUv = heightMap
    ? parallaxOcclusionUv((sampleUv, ddx, ddy) =>
        (heightMap.sample(sampleUv) as any).grad(ddx, ddy).r,
      )(scaledUv, normalize(parallaxDirection as any), depthUniform)
    : scaledUv;

  const material = new THREE.MeshStandardNodeMaterial({
    metalness: metalness ? 1 : 0,
    roughness: roughness ? 0.7 : 0.82,
  }) as PomMaterial;

  material.colorNode = textureNode(albedo, mappedUv).rgb;

  if (normal) {
    material.normalNode = normalMap(textureNode(normal, mappedUv));
  }

  if (roughness) {
    material.roughnessNode = textureNode(roughness, mappedUv).r;
  }

  if (ao) {
    material.aoNode = textureNode(ao, mappedUv).r;
  }

  if (metalness) {
    material.metalnessNode = textureNode(metalness, mappedUv).r;
  }

  material.pom = { depth: depthUniform, repeat: repeatUniform };
  return material;
}

function configureTextures(textures: PomTextures) {
  textures.albedo.colorSpace = THREE.SRGBColorSpace;

  for (const texture of [textures.normal, textures.roughness, textures.ao, textures.height, textures.metalness]) {
    if (texture) {
      texture.colorSpace = THREE.NoColorSpace;
    }
  }

  for (const texture of Object.values(textures)) {
    if (!texture) continue;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = texture === textures.albedo || texture === textures.normal
      ? COLOR_TEXTURE_ANISOTROPY
      : DATA_TEXTURE_ANISOTROPY;
    texture.needsUpdate = true;
  }
}

