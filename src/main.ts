import './style.css';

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
  normalMap,
  normalize,
  parallaxDirection,
  texture as textureNode,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TEXTURE_ROOT = '/textures/stonework';

type StoneworkTextures = {
  albedo: THREE.Texture;
  normal: THREE.Texture;
  roughness: THREE.Texture;
  metallic: THREE.Texture;
  height: THREE.Texture;
  ao: THREE.Texture;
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
  controls.maxDistance = 22;
  controls.update();

  const resize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  };

  window.addEventListener('resize', resize);
  resize();

  await renderer.init();

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}

function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#aaffff');
  scene.fog = new THREE.Fog('#aaffff', 20, 50);

  return scene;
}

function createCamera() {
  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(10, 10, 0);
  camera.lookAt(0, 0, 0);

  return camera;
}

function createRenderer() {
  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    alpha: false,
  });

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  return renderer;
}

async function loadStoneworkTextures(): Promise<StoneworkTextures> {
  const loader = new THREE.TextureLoader();

  const [albedo, normal, roughness, metallic, height, ao] = await Promise.all([
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_albedo.png`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_normal.png`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_roughness.png`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_metallic.png`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_height.png`),
    loader.loadAsync(`${TEXTURE_ROOT}/stonework_ao.png`),
  ]);

  albedo.colorSpace = THREE.SRGBColorSpace;

  for (const texture of [normal, roughness, metallic, height, ao]) {
    texture.colorSpace = THREE.NoColorSpace;
  }

  for (const texture of [albedo, normal, roughness, metallic, height, ao]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }

  return { albedo, normal, roughness, metallic, height, ao };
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
  material.metalnessNode = textureNode(textures.metallic, mappedUv).r;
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
    const depthLayers = float(32);
    const layerDepth = float(1).div(depthLayers);
    const safeViewZ = max(abs(viewDirTs.z), 0.2);
    const uvDelta = viewDirTs.xy.mul(depthScale).div(safeViewZ.mul(depthLayers));
    const posDelta = vec3(uvDelta, layerDepth);
    const currentPos = vec3(startUv, 1).toVar();
    const prevPos = vec3(startUv, 1).toVar();
    const sampleHeight = (sampleUv: any) => (heightMap.sample(sampleUv) as any).grad(ddxUv, ddyUv).r;

    Loop(32, () => {
      const heightSample = sampleHeight(currentPos.xy);

      If(currentPos.z.lessThanEqual(heightSample), () => {
        Break();
      });

      prevPos.assign(currentPos);
      currentPos.subAssign(posDelta);
    });

    Loop(5, () => {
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
