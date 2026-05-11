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
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TEXTURE_ROOT = '/textures/stonework';
const MAX_PIXEL_RATIO = 2;
const COLOR_TEXTURE_ANISOTROPY = 8;
const DATA_TEXTURE_ANISOTROPY = 4;
const PARALLAX_MIN_LAYERS = 24;
const PARALLAX_MAX_LAYERS = 40;
const PARALLAX_REFINEMENT_STEPS = 5;

type StoneworkTextures = {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
  height: THREE.Texture;
  ao: THREE.Texture;
};

type FrameManagedRenderer = {
  _animation?: { stop(): void };
  _nodes?: { nodeFrame?: { update(): void; frameId: number } };
  info: { autoReset?: boolean; reset(): void; frame: number };
};

const app = document.querySelector<HTMLDivElement>('#app');

if (!app) {
  throw new Error('App mount #app was not found.');
}

void main(app);

async function main(mount: HTMLDivElement) {
  const scene = createScene();
  const camera = createCamera();
  const renderer = createRenderer();
  const textures = await loadStoneworkTextures();

  mount.appendChild(renderer.domElement);

  scene.add(createParallaxPlane(textures));
  scene.add(createAmbientLight());
  scene.add(createDirectionalLight());

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0, 0);
  controls.enableDamping = true;
  controls.minDistance = 4;
  controls.maxDistance = 55;
  controls.update();

  let rendererReady = false;
  let frameRequested = false;

  const requestRender = () => {
    if (!rendererReady || frameRequested) {
      return;
    }

    frameRequested = true;
    requestAnimationFrame(renderFrame);
  };

  const renderFrame = () => {
    frameRequested = false;

    const controlsChanged = controls.update();
    updateRendererFrame(renderer);
    renderer.render(scene, camera);

    if (controlsChanged) {
      requestRender();
    }
  };

  controls.addEventListener('change', requestRender);

  const resize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    renderer.setSize(width, height);
    requestRender();
  };

  window.addEventListener('resize', resize);
  resize();

  await renderer.init();
  stopInternalRendererLoop(renderer);
  rendererReady = true;
  requestRender();
}

function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#aaffff');
  scene.fog = new THREE.Fog('#aaffff', 45, 110);

  return scene;
}

function createCamera() {
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 150);
  camera.position.set(10, 10, 0);
  camera.lookAt(0, 0, 0);

  return camera;
}

function createRenderer() {
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  return renderer;
}

function stopInternalRendererLoop(renderer: THREE.WebGPURenderer) {
  // WebGPURenderer starts an internal RAF even when the app does not animate.
  (renderer as unknown as FrameManagedRenderer)._animation?.stop();
}

function updateRendererFrame(renderer: THREE.WebGPURenderer) {
  const frameManagedRenderer = renderer as unknown as FrameManagedRenderer;
  const nodeFrame = frameManagedRenderer._nodes?.nodeFrame;

  if (frameManagedRenderer.info.autoReset === true) {
    frameManagedRenderer.info.reset();
  }

  if (nodeFrame) {
    nodeFrame.update();
    frameManagedRenderer.info.frame = nodeFrame.frameId;
  }
}

async function loadStoneworkTextures(): Promise<StoneworkTextures> {
  const loader = new THREE.TextureLoader();

  const [albedo, normal, roughness, height, ao] = await Promise.all([
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_albedo.webp`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_normal.webp`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_roughness.webp`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_height.webp`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_ao.webp`),
  ]);

  albedo.colorSpace = THREE.SRGBColorSpace;

  for (const texture of [normal, roughness, height, ao]) {
    texture.colorSpace = THREE.NoColorSpace;
  }

  for (const texture of [albedo, normal, roughness, height, ao]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }

  albedo.anisotropy = COLOR_TEXTURE_ANISOTROPY;
  normal.anisotropy = COLOR_TEXTURE_ANISOTROPY;
  roughness.anisotropy = DATA_TEXTURE_ANISOTROPY;
  height.anisotropy = DATA_TEXTURE_ANISOTROPY;
  ao.anisotropy = DATA_TEXTURE_ANISOTROPY;

  return { albedo, normal, roughness, height, ao };
}

function createParallaxPlane(textures: StoneworkTextures) {
  const uvScale = uniform(1);
  const parallaxScale = uniform(0.1);
  const scaledUv = uv().mul(uvScale);
  const heightMap = textureNode(textures.height);
  const mappedUv = parallaxOcclusionMapping(heightMap)(scaledUv, normalize(parallaxDirection as any), parallaxScale);

  const material = new THREE.MeshStandardNodeMaterial({
    metalness: 0,
    roughness: 0.5,
  });

  material.colorNode = textureNode(textures.albedo, mappedUv).rgb;
  material.normalNode = normalMap(textureNode(textures.normal, mappedUv));
  material.roughnessNode = textureNode(textures.roughness, mappedUv).r;
  material.aoNode = textureNode(textures.ao, mappedUv).r;

  const geometry = new THREE.PlaneGeometry(10, 10, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  return new THREE.Mesh(geometry, material);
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

function createAmbientLight() {
  return new THREE.AmbientLight('#aaffff', 0.5);
}

function createDirectionalLight() {
  const light = new THREE.DirectionalLight('#ffffff', 5);
  light.position.set(0, 1, 1);

  return light;
}
