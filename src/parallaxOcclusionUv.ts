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
  saturate,
  vec3,
} from 'three/tsl';

const DEFAULT_MIN_LAYERS = 24;
const DEFAULT_MAX_LAYERS = 40;
const DEFAULT_REFINEMENT_STEPS = 5;
const DEFAULT_MIN_VIEW_Z = 0.2;

// TSL node graphs do not compose well with strict generic typing, so the
// public surface is typed loosely on purpose (same convention as pomMaterial).
/* eslint-disable @typescript-eslint/no-explicit-any */
type Node = any;

/**
 * Samples the height field at `uv`. The screen-space gradients of the
 * *unmarched* start UV are passed along so implementations can pin mip
 * selection with `texture.sample(uv).grad(ddx, ddy)` — sampling inside the
 * march loop is divergent, and letting the hardware derive gradients there
 * produces mip shimmer.
 *
 * Because this is just a function, the height field can be anything: a single
 * texture, a blend of several maps, a `select` between layers, or a purely
 * procedural field.
 */
export type HeightSampler = (uv: Node, ddx: Node, ddy: Node) => Node;

export type ParallaxOcclusionUvOptions = {
  /** Layer count at straight-on viewing angles. Default 24. */
  minLayers?: number;
  /** Layer count at grazing angles (also the loop bound). Default 40. */
  maxLayers?: number;
  /** Binary-refinement steps after the linear march. Default 5. */
  refinementSteps?: number;
  /**
   * What to do when the marched UV escapes the `[0, 1]` tile:
   * - `'discard'` (default): discard the fragment, so silhouettes correctly
   *   reveal occlusion at geometry edges. Right for a single-tile surface.
   * - `'none'`: keep the UV as-is. Right for repeating surfaces (terrain,
   *   tiled floors) where neighbouring tiles continue the height field.
   */
  edgeBehavior?: 'discard' | 'none';
  /**
   * Lower clamp on the tangent-space view Z used in the march, to keep the
   * UV step finite at grazing angles. Default 0.2.
   */
  minViewZ?: number;
};

/**
 * The raw parallax-occlusion march as a composable TSL function, decoupled
 * from any material or tangent frame.
 *
 * `createPomMaterial` uses this internally; reach for it directly when the
 * built-in material is too rigid — e.g. a layered terrain that blends several
 * height maps, a world-space XZ tangent frame on mostly-horizontal ground, or
 * a distance fade that drives `depthScale` to zero so the march exits on its
 * first step.
 *
 * Returns a TSL `Fn` taking `(startUv, viewDirTs, depthScale)`:
 * - `startUv` — UV to march from, in the caller's tiling space.
 * - `viewDirTs` — view direction in the surface's tangent frame
 *   (`xy` along the UV axes, `z` toward the viewer). Use the built-in
 *   `parallaxDirection` node for regular UV-mapped meshes, or build your own
 *   frame (e.g. `vec3(viewDir.x, viewDir.z, abs(viewDir.y))` for ground in
 *   world XZ space).
 * - `depthScale` — parallax depth in UV units; may be a uniform or any node,
 *   so it can be faded with distance.
 *
 * It returns the displaced UV; sample all your maps with it.
 */
export function parallaxOcclusionUv(
  sampleHeight: HeightSampler,
  options: ParallaxOcclusionUvOptions = {},
) {
  const {
    minLayers = DEFAULT_MIN_LAYERS,
    maxLayers = DEFAULT_MAX_LAYERS,
    refinementSteps = DEFAULT_REFINEMENT_STEPS,
    edgeBehavior = 'discard',
    minViewZ = DEFAULT_MIN_VIEW_Z,
  } = options;

  return Fn((args: [Node, Node, Node]) => {
    const [startUv, viewDirTs, depthScale] = args;
    const ddxUv = dFdx(startUv);
    const ddyUv = dFdy(startUv);
    const safeViewZ = max(abs(viewDirTs.z), minViewZ);
    const angleFactor = saturate(float(1).sub(safeViewZ).div(0.8));
    const depthLayers =
      minLayers === maxLayers
        ? float(maxLayers)
        : mix(float(minLayers), float(maxLayers), angleFactor);
    const layerDepth = float(1).div(depthLayers);
    const uvDelta = viewDirTs.xy.mul(depthScale).div(safeViewZ.mul(depthLayers));
    const posDelta = vec3(uvDelta, layerDepth);
    const currentPos = vec3(startUv, 1).toVar();
    const prevPos = vec3(startUv, 1).toVar();

    Loop(maxLayers, () => {
      const heightSample = sampleHeight(currentPos.xy, ddxUv, ddyUv);

      If(currentPos.z.lessThanEqual(heightSample), () => {
        Break();
      });

      prevPos.assign(currentPos);
      currentPos.subAssign(posDelta);
    });

    Loop(refinementSteps, () => {
      const midPos = currentPos.add(prevPos).mul(0.5).toVar();
      const heightSample = sampleHeight(midPos.xy, ddxUv, ddyUv);

      If(midPos.z.lessThanEqual(heightSample), () => {
        currentPos.assign(midPos);
      }).Else(() => {
        prevPos.assign(midPos);
      });
    });

    if (edgeBehavior === 'discard') {
      currentPos.x
        .lessThan(0)
        .or(currentPos.x.greaterThan(1))
        .or(currentPos.y.lessThan(0))
        .or(currentPos.y.greaterThan(1))
        .discard();
    }

    return currentPos.xy;
  });
}
