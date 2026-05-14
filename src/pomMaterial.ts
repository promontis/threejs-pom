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
  const mappedUv = height
    ? parallaxOcclusionMapping(textureNode(height))(
        scaledUv,
        normalize(parallaxDirection as any),
        depthUniform,
        repeatUniform,
      )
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

function parallaxOcclusionMapping(heightMap: ReturnType<typeof textureNode>) {
  return Fn((args: [any, any, any, any]) => {
    const [startUv, viewDirTs, depthScale, repeat] = args;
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
      .or(currentPos.x.greaterThan(repeat))
      .or(currentPos.y.lessThan(0))
      .or(currentPos.y.greaterThan(repeat))
      .discard();

    return currentPos.xy;
  });
}
