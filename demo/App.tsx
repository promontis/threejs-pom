import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from '@headlessui/react';
import { Canvas, extend, useLoader, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import {
  Check,
  ChevronDown,
  ExternalLink,
  Filter,
  ImageIcon,
  Layers3,
  Loader2,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import React, { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three/webgpu';
import {
  type MaterialDefinition,
  type PolyHavenAsset,
  type PolyHavenCategoriesResponse,
  type SortMode,
  type TextureResolution,
  createMaterialDefinition,
  formatAssetResolution,
  formatDimensions,
  getTextureAssets,
  getTextureCategories,
  getTextureFiles,
  getTextureInfo,
  pomCandidateScore,
  textureSearchScore,
} from './polyhaven';
import {
  createPomMaterial,
  type PomTextures,
} from '../src/pomMaterial';
import type { MaterialMapUrls } from './polyhaven';
import {
  countPbrpxCategories,
  createPbrpxMaterialDefinition,
  getPbrpxTextureAssets,
  isPbrpxAssetId,
} from './pbrpx';

extend(THREE as any);

const DEFAULT_POLYHAVEN_SELECTION = 'rock_embedded_concrete_wall';

const SORT_OPTIONS: Array<{ value: SortMode; label: string }> = [
  { value: 'pom', label: 'POM score' },
  { value: 'popular', label: 'Popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'name', label: 'Name' },
];

const RESOLUTION_OPTIONS: Array<{ value: TextureResolution; label: string }> = [
  { value: '1k', label: '1K' },
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' },
  { value: '8k', label: '8K' },
  { value: '16k', label: '16K' },
];

type AssetState = {
  assets: PolyHavenAsset[];
  categories: PolyHavenCategoriesResponse;
  loading: boolean;
  error?: string;
};

type MaterialState = {
  material: MaterialDefinition | null;
  loading: boolean;
  error?: string;
};

type WebGpuSupport =
  | { state: 'checking' }
  | { state: 'available' }
  | { state: 'unavailable'; title: string; detail: string; actionHref?: string; actionLabel?: string };

type NavigatorWithGpu = Navigator & {
  gpu?: {
    requestAdapter?: (options?: { powerPreference?: 'low-power' | 'high-performance' }) => Promise<unknown>;
  };
};

type LightingSettings = {
  sunAzimuth: number;
  sunElevation: number;
  sunIntensity: number;
  fillIntensity: number;
  shadowsEnabled: boolean;
};

const DEFAULT_LIGHTING: LightingSettings = {
  sunAzimuth: 138,
  sunElevation: 30,
  sunIntensity: 5.2,
  fillIntensity: 0.48,
  shadowsEnabled: true,
};

type PomProfile = {
  defaultScale: number;
  maxScale: number;
};

export function App() {
  const [assetState, setAssetState] = useState<AssetState>({
    assets: [],
    categories: {},
    loading: true,
  });
  const [selectedId, setSelectedId] = useState(DEFAULT_POLYHAVEN_SELECTION);
  const [materialState, setMaterialState] = useState<MaterialState>({
    material: null,
    loading: true,
  });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [sortMode, setSortMode] = useState<SortMode>('pom');
  const [resolution, setResolution] = useState<TextureResolution>('4k');
  const [pomEnabled, setPomEnabled] = useState(true);
  const [pomScale, setPomScale] = useState(0.025);
  const [tiling, setTiling] = useState(1);
  const [lighting, setLighting] = useState<LightingSettings>(DEFAULT_LIGHTING);

  useEffect(() => {
    const controller = new AbortController();

    setAssetState((current) => ({ ...current, loading: true, error: undefined }));

    Promise.all([
      getTextureAssets(controller.signal),
      getTextureCategories(controller.signal),
      getPbrpxTextureAssets(controller.signal).catch(() => [] as Awaited<ReturnType<typeof getPbrpxTextureAssets>>),
    ])
      .then(([polyhavenAssets, categories, pbrpxAssets]) => {
        if (!controller.signal.aborted) {
          const mergedCategories = mergeCategoryCounts(categories, countPbrpxCategories(pbrpxAssets));
          const assets = [...polyhavenAssets, ...pbrpxAssets];

          mergedCategories.all = assets.length;
          setAssetState({
            assets,
            categories: mergedCategories,
            loading: false,
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setAssetState({
            assets: [],
            categories: {},
            loading: false,
            error: getErrorMessage(error),
          });
        }
      });

    return () => controller.abort();
  }, []);

  const assetById = useMemo(() => {
    return new Map(assetState.assets.map((asset) => [asset.id, asset]));
  }, [assetState.assets]);

  useEffect(() => {
    const controller = new AbortController();

    setMaterialState((current) => ({
      ...current,
      loading: true,
      error: undefined,
    }));

    const materialRequest = isPbrpxAssetId(selectedId)
      ? createPbrpxMaterialDefinition(selectedId, resolution, controller.signal)
      : Promise.all([
          assetById.get(selectedId)
            ? Promise.resolve(assetById.get(selectedId)!)
            : getTextureInfo(selectedId, controller.signal),
          getTextureFiles(selectedId, controller.signal),
        ]).then(([asset, files]) => createMaterialDefinition(asset, files, resolution));

    materialRequest
      .then((material) => {
        if (!controller.signal.aborted) {
          setMaterialState({
            material,
            loading: false,
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMaterialState((current) => ({
            ...current,
            loading: false,
            error: getErrorMessage(error),
          }));
        }
      });

    return () => controller.abort();
  }, [assetById, resolution, selectedId]);

  const pomProfile = useMemo(() => getPomProfile(materialState.material), [materialState.material]);
  const safePomScale = Math.min(pomScale, pomProfile.maxScale);

  useEffect(() => {
    if (!materialState.material) {
      return;
    }
    setPomEnabled(materialState.material.pomCapable);
    setPomScale(pomProfile.defaultScale);
  }, [materialState.material?.id, materialState.material?.pomCapable, pomProfile.defaultScale]);

  const categoryOptions = useMemo(() => {
    const entries = Object.entries(assetState.categories)
      .filter(([name]) => name !== 'all')
      .sort(([, countA], [, countB]) => countB - countA);

    return [
      { value: 'all', label: `All textures (${assetState.categories.all ?? assetState.assets.length})` },
      ...entries.map(([value, count]) => ({
        value,
        label: `${value} (${count})`,
      })),
    ];
  }, [assetState.assets.length, assetState.categories]);

  const filteredAssets = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return assetState.assets
      .map((asset) => ({
        asset,
        queryScore: textureSearchScore(asset, normalizedQuery),
        pomScore: pomCandidateScore(asset),
      }))
      .filter(({ asset, queryScore }) => {
        if (category !== 'all' && !asset.categories?.includes(category)) {
          return false;
        }

        return normalizedQuery ? queryScore > 0 : true;
      })
      .sort((left, right) => {
        if (normalizedQuery && left.queryScore !== right.queryScore) {
          return right.queryScore - left.queryScore;
        }

        switch (sortMode) {
          case 'popular':
            return (right.asset.download_count ?? 0) - (left.asset.download_count ?? 0);
          case 'newest':
            return (right.asset.date_published ?? 0) - (left.asset.date_published ?? 0);
          case 'name':
            return left.asset.name.localeCompare(right.asset.name);
          case 'pom':
          default:
            return right.pomScore - left.pomScore || (right.asset.download_count ?? 0) - (left.asset.download_count ?? 0);
        }
      })
      .map(({ asset }) => asset);
  }, [assetState.assets, category, query, sortMode]);

  const visibleAssets = filteredAssets.slice(0, 180);

  return (
    <main className="h-screen overflow-hidden bg-stone-100 text-slate-950">
      <div className="grid h-full grid-rows-[48vh_52vh] lg:grid-rows-none lg:grid-cols-[minmax(360px,430px)_1fr]">
        <aside className="flex min-h-0 flex-col border-b border-slate-200 bg-white lg:h-screen lg:border-b-0 lg:border-r">
          <header className="space-y-4 border-b border-slate-200 px-4 py-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Poly Haven</p>
                <h1 className="mt-1 text-2xl font-semibold tracking-normal">Texture Browser</h1>
              </div>
              <a
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
                href="https://polyhaven.com/textures"
                rel="noreferrer"
                target="_blank"
                title="Open Poly Haven textures"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="h-10 w-full rounded-md border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-cyan-500 focus:bg-white focus:ring-2 focus:ring-cyan-100"
                name="texture-search"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by name, tag, or category"
                type="search"
                value={query}
              />
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              <SelectControl
                icon={<Filter className="h-4 w-4" />}
                label="Category"
                onChange={setCategory}
                options={categoryOptions}
                value={category}
              />
              <SelectControl
                icon={<SlidersHorizontal className="h-4 w-4" />}
                label="Sort"
                onChange={setSortMode}
                options={SORT_OPTIONS}
                value={sortMode}
              />
              <SelectControl
                icon={<ImageIcon className="h-4 w-4" />}
                label="Resolution"
                onChange={setResolution}
                options={RESOLUTION_OPTIONS}
                value={resolution}
              />
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {assetState.error ? (
              <Notice tone="error" title="Poly Haven failed to load">
                {assetState.error}
              </Notice>
            ) : null}

            <div className="mb-3 flex items-center justify-between gap-3 text-xs text-slate-500">
              <span>{assetState.loading ? 'Fetching textures' : `${filteredAssets.length} results`}</span>
              {assetState.loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              {visibleAssets.map((asset) => (
                <TextureCard
                  asset={asset}
                  key={asset.id}
                  onSelect={() => setSelectedId(asset.id)}
                  selected={selectedId === asset.id}
                />
              ))}
            </div>
          </div>
        </aside>

        <section className="relative min-h-0 bg-[#dbe8e5] lg:h-screen">
          {materialState.material ? (
            <>
              <PreviewErrorBoundary>
                <PreviewCanvas
                  material={materialState.material}
                  lighting={lighting}
                  pomEnabled={pomEnabled && materialState.material.pomCapable}
                  pomScale={safePomScale}
                  tiling={tiling}
                />
              </PreviewErrorBoundary>

              <MaterialHud
                material={materialState.material}
                materialState={materialState}
                lighting={lighting}
                onLightingChange={setLighting}
                onPomEnabledChange={setPomEnabled}
                onPomScaleChange={setPomScale}
                onTilingChange={setTiling}
                pomEnabled={pomEnabled && materialState.material.pomCapable}
                pomProfile={pomProfile}
                pomScale={safePomScale}
                tiling={tiling}
              />
            </>
          ) : (
            <div className="flex h-full min-h-[52vh] items-center justify-center text-sm text-slate-600 lg:min-h-screen">
              <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white/85 px-4 py-3">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {materialState.error ?? 'Loading first texture...'}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function PreviewCanvas({
  material,
  lighting,
  pomEnabled,
  pomScale,
  tiling,
}: {
  material: MaterialDefinition;
  lighting: LightingSettings;
  pomEnabled: boolean;
  pomScale: number;
  tiling: number;
}) {
  const [webGpuSupport, setWebGpuSupport] = useState<WebGpuSupport>({ state: 'checking' });

  useEffect(() => {
    let cancelled = false;

    checkWebGpuSupport().then((support) => {
      if (!cancelled) {
        setWebGpuSupport(support);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  if (webGpuSupport.state === 'checking') {
    return (
      <div className="flex h-full min-h-[52vh] items-center justify-center p-6 text-center lg:min-h-screen">
        <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white/85 px-4 py-3 text-sm text-slate-700">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Checking WebGPU...
        </div>
      </div>
    );
  }

  if (webGpuSupport.state === 'unavailable') {
    return (
      <div className="flex h-full min-h-[52vh] items-center justify-center p-6 text-center lg:min-h-screen">
        <div className="max-w-md rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">{webGpuSupport.title}</p>
          <p className="mt-1 text-xs">{webGpuSupport.detail}</p>
          {webGpuSupport.actionHref && webGpuSupport.actionLabel ? (
            <a
              className="mt-3 inline-flex rounded border border-amber-400 px-3 py-1.5 text-xs font-semibold hover:bg-amber-100"
              href={webGpuSupport.actionHref}
            >
              {webGpuSupport.actionLabel}
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <Canvas
      camera={{ position: [8, 7, 8], fov: 40, near: 0.1, far: 150 }}
      dpr={[1, 2]}
      frameloop="demand"
      gl={createWebGpuRenderer}
      onCreated={({ camera }) => {
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld();
      }}
      shadows={lighting.shadowsEnabled ? 'soft' : false}
    >
      <color attach="background" args={['#dbe8e5']} />
      <fog attach="fog" args={['#dbe8e5', 36, 100]} />
      <SceneLighting lighting={lighting} />
      <CameraFocus />
      <WebGpuRendererSizeSync />

      <Suspense fallback={<TextureLoading />}>
        <ParallaxSurface
          lighting={lighting}
          material={material}
          pomEnabled={pomEnabled}
          pomScale={pomScale}
          tiling={tiling}
        />
      </Suspense>

      <OrbitControls
        enableDamping
        makeDefault
        maxDistance={55}
        minDistance={4}
        target={[0, 0, 0]}
      />
    </Canvas>
  );
}

function SceneLighting({ lighting }: { lighting: LightingSettings }) {
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const sunPosition = useMemo<[number, number, number]>(() => {
    const azimuth = THREE.MathUtils.degToRad(lighting.sunAzimuth);
    const elevation = THREE.MathUtils.degToRad(lighting.sunElevation);
    const radius = 13;
    const horizontalRadius = Math.cos(elevation) * radius;

    return [
      Math.sin(azimuth) * horizontalRadius,
      Math.sin(elevation) * radius,
      Math.cos(azimuth) * horizontalRadius,
    ];
  }, [lighting.sunAzimuth, lighting.sunElevation]);

  useLayoutEffect(() => {
    const sun = sunRef.current;

    if (!sun) {
      return;
    }

    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 40;
    sun.shadow.camera.left = -7;
    sun.shadow.camera.right = 7;
    sun.shadow.camera.top = 7;
    sun.shadow.camera.bottom = -7;
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00018;
    sun.shadow.normalBias = 0.035;
  }, []);

  useLayoutEffect(() => {
    if (sunRef.current) {
      sunRef.current.shadow.needsUpdate = true;
    }
  }, [lighting.shadowsEnabled, lighting.sunAzimuth, lighting.sunElevation]);

  return (
    <>
      <hemisphereLight
        color="#f6fbff"
        groundColor="#867766"
        intensity={lighting.fillIntensity}
      />
      <directionalLight
        castShadow={lighting.shadowsEnabled}
        color="#fff5df"
        intensity={lighting.sunIntensity}
        position={sunPosition}
        ref={sunRef}
      />
      <directionalLight color="#b9e6ff" intensity={0.38} position={[-7, 4, -6]} />
    </>
  );
}

function CameraFocus() {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);

  useLayoutEffect(() => {
    const rect = gl.domElement.getBoundingClientRect();
    const width = size.width || rect.width || window.innerWidth;
    const height = size.height || rect.height || window.innerHeight;

    if ('aspect' in camera && height > 0) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }

    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  }, [camera, gl, size.height, size.width]);

  return null;
}

function WebGpuRendererSizeSync() {
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);
  const dpr = useThree((state) => state.viewport.dpr);

  useLayoutEffect(() => {
    gl.setPixelRatio(dpr);
    gl.setSize(size.width, size.height, false);
  }, [dpr, gl, size.height, size.width]);

  return null;
}

function ParallaxSurface({
  lighting,
  material,
  pomEnabled,
  pomScale,
  tiling,
}: {
  lighting: LightingSettings;
  material: MaterialDefinition;
  pomEnabled: boolean;
  pomScale: number;
  tiling: number;
}) {
  const invalidate = useThree((state) => state.invalidate);
  const textureEntries = useMemo(() => orderedTextureEntries(material.mapUrls), [material.mapUrls]);
  const textureUrls = useMemo(() => textureEntries.map(([, url]) => url), [textureEntries]);
  const loadedTextures = useLoader(THREE.TextureLoader, textureUrls) as THREE.Texture[];

  const textureSet = useMemo(() => {
    return Object.fromEntries(
      textureEntries.map(([key], index) => [key, loadedTextures[index]]),
    ) as PomTextures;
  }, [loadedTextures, textureEntries]);

  // Material is only recreated when the texture set or POM-on/off changes; depth and
  // repeat are live uniforms (see effects below) so slider drags don't recompile.
  const surfaceMaterial = useMemo(() => {
    return createPomMaterial({
      ...textureSet,
      height: pomEnabled ? textureSet.height : undefined,
      depth: pomScale,
      repeat: tiling,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pomEnabled, textureSet]);

  useEffect(() => {
    surfaceMaterial.pom.depth.value = pomScale;
    invalidate();
  }, [invalidate, pomScale, surfaceMaterial]);

  useEffect(() => {
    surfaceMaterial.pom.repeat.value = tiling;
    invalidate();
  }, [invalidate, surfaceMaterial, tiling]);

  const geometry = useMemo(() => {
    const planeGeometry = new THREE.PlaneGeometry(10, 10, 1, 1);
    planeGeometry.rotateX(-Math.PI / 2);
    planeGeometry.setAttribute('uv2', planeGeometry.attributes.uv.clone());

    return planeGeometry;
  }, []);

  const backing = useMemo(() => {
    const backingGeometry = new THREE.CircleGeometry(7.6, 80);
    const backingMaterial = new THREE.MeshBasicMaterial({
      color: '#c8d4cf',
      transparent: true,
      opacity: 0.42,
    });
    const backingMesh = new THREE.Mesh(backingGeometry, backingMaterial);

    backingMesh.position.set(0, -0.04, 0);
    backingMesh.rotation.x = -Math.PI / 2;

    return backingMesh;
  }, []);

  const edgeShadowCaster = useMemo(() => {
    const group = new THREE.Group();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshStandardMaterial({
      color: '#58615d',
      metalness: 0,
      roughness: 0.86,
    });
    const makeBar = (position: [number, number, number], scale: [number, number, number]) => {
      const mesh = new THREE.Mesh(geometry, material);

      mesh.position.set(...position);
      mesh.scale.set(...scale);
      mesh.castShadow = true;
      mesh.receiveShadow = false;

      return mesh;
    };

    group.add(
      makeBar([0, 0.18, -4.72], [8.6, 0.08, 0.12]),
      makeBar([-4.24, 0.45, -4.72], [0.1, 0.62, 0.1]),
      makeBar([4.24, 0.45, -4.72], [0.1, 0.62, 0.1]),
    );

    return { geometry, group, material };
  }, []);

  const surfaceMesh = useMemo(() => {
    const mesh = new THREE.Mesh(geometry, surfaceMaterial);

    return mesh;
  }, [geometry, surfaceMaterial]);

  const root = useMemo(() => new THREE.Group(), []);

  useLayoutEffect(() => {
    root.clear();
    surfaceMesh.receiveShadow = lighting.shadowsEnabled;
    edgeShadowCaster.group.visible = lighting.shadowsEnabled;
    edgeShadowCaster.group.traverse((object) => {
      if ('castShadow' in object) {
        object.castShadow = lighting.shadowsEnabled;
      }
    });

    root.add(surfaceMesh, backing, edgeShadowCaster.group);

    return () => {
      root.remove(surfaceMesh, backing, edgeShadowCaster.group);
    };
  }, [backing, edgeShadowCaster, lighting.shadowsEnabled, root, surfaceMesh]);

  useEffect(() => () => surfaceMaterial.dispose(), [surfaceMaterial]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(
    () => () => {
      backing.geometry.dispose();

      if (Array.isArray(backing.material)) {
        backing.material.forEach((material) => material.dispose());
      } else {
        backing.material.dispose();
      }
    },
    [backing],
  );
  useEffect(
    () => () => {
      edgeShadowCaster.geometry.dispose();
      edgeShadowCaster.material.dispose();
    },
    [edgeShadowCaster],
  );

  return <primitive object={root} />;
}

function TextureLoading() {
  return (
    <Html center>
      <div className="rounded-md border border-white/60 bg-white/90 px-3 py-2 text-xs font-medium text-slate-700 shadow-sm">
        Loading texture
      </div>
    </Html>
  );
}

function MaterialHud({
  material,
  materialState,
  lighting,
  pomEnabled,
  pomProfile,
  pomScale,
  tiling,
  onLightingChange,
  onPomEnabledChange,
  onPomScaleChange,
  onTilingChange,
}: {
  material: MaterialDefinition;
  materialState: MaterialState;
  lighting: LightingSettings;
  pomEnabled: boolean;
  pomProfile: PomProfile;
  pomScale: number;
  tiling: number;
  onLightingChange: React.Dispatch<React.SetStateAction<LightingSettings>>;
  onPomEnabledChange: (value: boolean) => void;
  onPomScaleChange: (value: number) => void;
  onTilingChange: (value: number) => void;
}) {
  const availableMaps = [
    ['Color', Boolean(material.mapUrls.albedo)],
    ['Normal', Boolean(material.mapUrls.normal)],
    ['Rough', Boolean(material.mapUrls.roughness)],
    ['AO', Boolean(material.mapUrls.ao)],
    ['Height', Boolean(material.mapUrls.height)],
    ['Metal', Boolean(material.mapUrls.metalness)],
  ] as const;
  const setLightingValue = <TKey extends keyof LightingSettings>(key: TKey, value: LightingSettings[TKey]) => {
    onLightingChange((current) => ({ ...current, [key]: value }));
  };

  return (
    <div className="pointer-events-none absolute inset-x-3 top-3 sm:inset-x-auto sm:left-4 sm:top-4 sm:w-[360px]">
      <div className="pointer-events-auto flex max-h-[calc(52vh-1.5rem)] flex-col gap-3 overflow-y-auto overscroll-contain pb-3 pr-1 lg:max-h-[calc(100vh-2rem)]">
      <section className="pointer-events-auto rounded-md border border-white/70 bg-white/88 p-4 shadow-xl shadow-slate-900/10 backdrop-blur">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold uppercase text-slate-600">
                <Layers3 className="h-3 w-3" />
                {getMaterialSourceLabel(material)}
              </span>
              <span
                className={[
                  'inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold uppercase',
                  material.pomCapable ? 'bg-cyan-50 text-cyan-800 ring-1 ring-cyan-200' : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
                ].join(' ')}
              >
                <Sparkles className="h-3 w-3" />
                {material.pomCapable ? 'POM ready' : 'POM off'}
              </span>
            </div>
            <h2 className="mt-2 truncate text-lg font-semibold tracking-normal">{material.name}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {material.loadedResolution.toUpperCase()} loaded · max {formatAssetResolution(material)} · {formatDimensions(material.dimensions)}
            </p>
          </div>
          {material.sourceUrl ? (
            <a
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition hover:border-slate-300 hover:bg-slate-50"
              href={material.sourceUrl}
              rel="noreferrer"
              target="_blank"
              title="Open asset"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {availableMaps.map(([label, enabled]) => (
            <span
              className={[
                'rounded border px-2 py-1 text-[11px] font-medium',
                enabled ? 'border-slate-200 bg-white text-slate-700' : 'border-slate-200 bg-slate-50 text-slate-400 line-through',
              ].join(' ')}
              key={label}
            >
              {label}
            </span>
          ))}
        </div>

        {materialState.loading ? (
          <div className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Fetching maps
          </div>
        ) : null}

        {materialState.error ? (
          <Notice tone="error" title="Texture failed to load">
            {materialState.error}
          </Notice>
        ) : null}

        {material.warnings.length ? (
          <div className="mt-3 space-y-1 text-xs text-amber-800">
            {material.warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}
      </section>

      <section className="pointer-events-auto rounded-md border border-white/70 bg-white/88 p-4 shadow-xl shadow-slate-900/10 backdrop-blur">
        <label className="flex items-center justify-between gap-4 text-sm font-medium text-slate-800">
          <span>Parallax occlusion</span>
          <input
            checked={pomEnabled}
            className="h-4 w-4 accent-cyan-600 disabled:opacity-40"
            disabled={!material.pomCapable}
            name="pom-enabled"
            onChange={(event) => onPomEnabledChange(event.target.checked)}
            type="checkbox"
          />
        </label>

        <SliderControl
          disabled={!pomEnabled}
          label="Depth"
          max={pomProfile.maxScale}
          min={0.002}
          onChange={onPomScaleChange}
          step={0.001}
          value={pomScale}
        />
        <SliderControl
          label="Tiling"
          max={8}
          min={0.5}
          onChange={onTilingChange}
          step={0.5}
          value={tiling}
        />
      </section>

      <section className="pointer-events-auto rounded-md border border-white/70 bg-white/88 p-4 shadow-xl shadow-slate-900/10 backdrop-blur">
        <div className="flex items-center justify-between gap-4 text-sm font-medium text-slate-800">
          <span className="inline-flex items-center gap-2">
            <Sun className="h-4 w-4 text-amber-600" />
            Lighting
          </span>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
            <span>Shadows</span>
            <input
              checked={lighting.shadowsEnabled}
              className="h-4 w-4 accent-cyan-600"
              name="shadows-enabled"
              onChange={(event) => setLightingValue('shadowsEnabled', event.target.checked)}
              type="checkbox"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-x-4">
          <SliderControl
            displayValue={`${Math.round(lighting.sunAzimuth)}deg`}
            label="Sun angle"
            max={360}
            min={0}
            onChange={(value) => setLightingValue('sunAzimuth', value)}
            step={1}
            value={lighting.sunAzimuth}
          />
          <SliderControl
            displayValue={`${Math.round(lighting.sunElevation)}deg`}
            label="Elevation"
            max={70}
            min={8}
            onChange={(value) => setLightingValue('sunElevation', value)}
            step={1}
            value={lighting.sunElevation}
          />
          <SliderControl
            label="Sun"
            max={8}
            min={1}
            onChange={(value) => setLightingValue('sunIntensity', value)}
            step={0.1}
            value={lighting.sunIntensity}
          />
          <SliderControl
            label="Fill"
            max={1.2}
            min={0.15}
            onChange={(value) => setLightingValue('fillIntensity', value)}
            step={0.01}
            value={lighting.fillIntensity}
          />
        </div>
      </section>
      </div>
    </div>
  );
}

function SelectControl<TValue extends string>({
  icon,
  label,
  value,
  options,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: TValue;
  options: Array<{ value: TValue; label: string }>;
  onChange: (value: TValue) => void;
}) {
  const activeLabel = options.find((option) => option.value === value)?.label ?? value;

  return (
    <Listbox value={value} onChange={onChange}>
      <div className="relative">
        <ListboxButton className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-slate-200 bg-white px-3 text-left text-sm outline-none transition hover:border-slate-300 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100">
          <span className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-slate-400">{icon}</span>
            <span className="min-w-0 truncate">
              <span className="sr-only">{label}: </span>
              {activeLabel}
            </span>
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        </ListboxButton>
        <ListboxOptions className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-slate-200 bg-white p-1 text-sm shadow-xl shadow-slate-900/10 focus:outline-none">
          {options.map((option) => (
            <ListboxOption
              className={({ focus }) =>
                [
                  'flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-2',
                  focus ? 'bg-cyan-50 text-cyan-950' : 'text-slate-700',
                ].join(' ')
              }
              key={option.value}
              value={option.value}
            >
              {({ selected }) => (
                <>
                  <span className="min-w-0 truncate">{option.label}</span>
                  {selected ? <Check className="h-4 w-4 shrink-0 text-cyan-700" /> : null}
                </>
              )}
            </ListboxOption>
          ))}
        </ListboxOptions>
      </div>
    </Listbox>
  );
}

function TextureCard({
  asset,
  selected,
  onSelect,
}: {
  asset: PolyHavenAsset;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      className={[
        'group overflow-hidden rounded-md border bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-400 hover:shadow-md',
        selected ? 'border-cyan-500 ring-2 ring-cyan-100' : 'border-slate-200',
      ].join(' ')}
      onClick={onSelect}
      type="button"
    >
      <div className="aspect-square overflow-hidden bg-slate-100">
        {asset.thumbnail_url ? (
          <img
            alt=""
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
            loading="lazy"
            src={asset.thumbnail_url}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-slate-400">
            <ImageIcon className="h-6 w-6" />
          </div>
        )}
      </div>
      <div className="space-y-1 p-2">
        <p className="line-clamp-2 min-h-9 text-sm font-semibold leading-tight text-slate-900">{asset.name}</p>
        <p className="truncate text-[11px] text-slate-500">
          {formatAssetResolution(asset)} · {asset.categories?.slice(0, 2).join(', ') || 'texture'}
        </p>
      </div>
    </button>
  );
}

function SliderControl({
  label,
  value,
  min,
  max,
  step,
  displayValue,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const inputName = `slider-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  return (
    <label className="mt-4 block text-sm font-medium text-slate-800">
      <span className="flex items-center justify-between">
        <span>{label}</span>
        <span className="font-mono text-xs text-slate-500">{displayValue ?? formatSliderValue(value, step)}</span>
      </span>
      <input
        className="mt-2 w-full accent-cyan-600 disabled:opacity-40"
        disabled={disabled}
        max={max}
        min={min}
        name={inputName}
        onChange={(event) => onChange(Number(event.target.value))}
        step={step}
        type="range"
        value={value}
      />
    </label>
  );
}

function Notice({
  title,
  tone,
  children,
}: {
  title: string;
  tone: 'error';
  children: React.ReactNode;
}) {
  const classes = tone === 'error'
    ? 'border-rose-200 bg-rose-50 text-rose-900'
    : 'border-slate-200 bg-slate-50 text-slate-800';

  return (
    <div className={`my-3 rounded-md border px-3 py-2 text-sm ${classes}`}>
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-xs">{children}</p>
    </div>
  );
}

class PreviewErrorBoundary extends React.Component<{ children: React.ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full min-h-[52vh] items-center justify-center p-6 text-center lg:min-h-screen">
          <div className="max-w-md rounded-md border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
            <p className="font-semibold">3D preview could not start</p>
            <p className="mt-1 text-xs">{this.state.error.message}</p>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

async function checkWebGpuSupport(): Promise<WebGpuSupport> {
  if (!window.isSecureContext) {
    const localhostHref = getLocalhostHref();

    return {
      state: 'unavailable',
      title: 'WebGPU is blocked on this origin',
      detail: `You are currently on ${window.location.origin}. Chrome only exposes WebGPU on a secure origin; open the same dev server via localhost or use HTTPS.`,
      actionHref: localhostHref,
      actionLabel: 'Open via localhost',
    };
  }

  const gpu = (navigator as NavigatorWithGpu).gpu;

  if (!gpu?.requestAdapter) {
    return {
      state: 'unavailable',
      title: 'WebGPU is not available in this browser context',
      detail: 'A current Chrome version is not enough if hardware acceleration, the GPU driver, or browser policy disables WebGPU. Open the app directly in Chrome and check chrome://gpu.',
    };
  }

  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });

    if (!adapter) {
      return {
        state: 'unavailable',
        title: 'No suitable WebGPU adapter found',
        detail: 'Chrome supports WebGPU, but could not open a GPU adapter. Check hardware acceleration and chrome://gpu, or try the localhost URL directly in Chrome.',
      };
    }
  } catch (error) {
    return {
      state: 'unavailable',
      title: 'WebGPU adapter could not start',
      detail: getWebGpuErrorDetail(error),
    };
  }

  return { state: 'available' };
}

function getLocalhostHref() {
  const url = new URL(window.location.href);
  url.protocol = 'http:';
  url.hostname = 'localhost';
  return url.toString();
}

function getWebGpuErrorDetail(error: unknown) {
  if (error instanceof Error && error.message) {
    return `Chrome found WebGPU, but the adapter check failed: ${error.message}`;
  }

  return 'Chrome found WebGPU, but the adapter check failed. Check hardware acceleration and chrome://gpu.';
}

async function createWebGpuRenderer(props: any) {
  const renderer = new THREE.WebGPURenderer({
    ...props,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  await renderer.init();

  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const parent = props.canvas.parentElement;
  const width = parent?.clientWidth || props.canvas.clientWidth || window.innerWidth;
  const height = parent?.clientHeight || props.canvas.clientHeight || window.innerHeight;

  renderer.setSize(width, height, false);

  return renderer as any;
}

function getPomProfile(material: MaterialDefinition | null): PomProfile {
  if (!material || !material.pomCapable) {
    return {
      defaultScale: 0.02,
      maxScale: 0.02,
    };
  }

  const shortestDimensionMm = getShortestDimensionMm(material.dimensions);
  const categorySet = new Set(material.categories.map((category) => category.toLowerCase()));
  const hasCategory = (...categories: string[]) => categories.some((category) => categorySet.has(category));
  let targetDepthMm = 18;

  if (hasCategory('asphalt', 'concrete', 'floor', 'plaster', 'plaster-concrete', 'road', 'tiles')) {
    targetDepthMm = 14;
  }

  if (hasCategory('brick', 'wall', 'sandstone')) {
    targetDepthMm = 22;
  }

  if (hasCategory('wood')) {
    targetDepthMm = 10;
  }

  if (hasCategory('ground', 'natural', 'rock', 'sand', 'terrain')) {
    targetDepthMm = shortestDimensionMm && shortestDimensionMm > 10000 ? 500 : 28;
  }

  const defaultScale = shortestDimensionMm
    ? clamp(targetDepthMm / shortestDimensionMm, 0.006, 0.032)
    : 0.022;
  const maxScale = clamp(defaultScale * 2.25, defaultScale + 0.008, 0.075);

  return {
    defaultScale: roundToStep(defaultScale, 0.001),
    maxScale: roundToStep(maxScale, 0.001),
  };
}

function getShortestDimensionMm(dimensions?: number[]) {
  const validDimensions = dimensions?.filter((dimension) => Number.isFinite(dimension) && dimension > 0);

  if (!validDimensions?.length) {
    return undefined;
  }

  return Math.min(...validDimensions);
}

function formatSliderValue(value: number, step: number) {
  if (step < 0.01) {
    return value.toFixed(3);
  }

  if (step < 0.1) {
    return value.toFixed(2);
  }

  return value.toFixed(1);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function orderedTextureEntries(mapUrls: MaterialMapUrls) {
  return Object.entries(mapUrls).filter((entry): entry is [keyof MaterialMapUrls, string] => Boolean(entry[1]));
}

function roundToStep(value: number, step: number) {
  return Math.round(value / step) * step;
}

function getMaterialSourceLabel(material: MaterialDefinition) {
  switch (material.source) {
    case 'polyhaven':
      return 'Poly Haven';
    case 'pbrpx':
      return 'PBRPX';
    default:
      return 'Texture';
  }
}

function mergeCategoryCounts(...categoryMaps: PolyHavenCategoriesResponse[]) {
  return categoryMaps.reduce<PolyHavenCategoriesResponse>((merged, categoryMap) => {
    for (const [category, count] of Object.entries(categoryMap)) {
      merged[category] = (merged[category] ?? 0) + count;
    }

    return merged;
  }, {});
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}
