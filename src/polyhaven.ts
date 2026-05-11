export const POLYHAVEN_API_BASE =
  import.meta.env.VITE_POLYHAVEN_API_BASE?.replace(/\/$/, '') ?? '/polyhaven-api';

export const LOCAL_STONEWORK_ID = 'local-stonework';

export type TextureResolution = '1k' | '2k' | '4k' | '8k' | '16k';

export type SortMode = 'pom' | 'popular' | 'newest' | 'name';

export type PolyHavenAsset = {
  id: string;
  type: number;
  name: string;
  tags?: string[];
  categories?: string[];
  date_published?: number;
  download_count?: number;
  dimensions?: number[];
  max_resolution?: number[];
  description?: string;
  thumbnail_url?: string;
  authors?: Record<string, string>;
  files_hash?: string;
};

export type PolyHavenAssetsResponse = Record<string, Omit<PolyHavenAsset, 'id'>>;

export type PolyHavenCategoriesResponse = Record<string, number>;

export type PolyHavenFile = {
  url: string;
  size?: number;
  md5?: string;
};

export type PolyHavenMapTree = Record<string, Record<string, PolyHavenFile>>;

export type PolyHavenTextureFiles = Record<string, PolyHavenMapTree>;

export type MaterialMapUrls = {
  albedo: string;
  normal?: string;
  roughness?: string;
  ao?: string;
  height?: string;
  metalness?: string;
};

export type MaterialSource = 'local' | 'polyhaven' | 'pbrpx';

export type MaterialDefinition = {
  id: string;
  name: string;
  source: MaterialSource;
  sourceUrl?: string;
  previewUrl?: string;
  categories: string[];
  tags: string[];
  dimensions?: number[];
  maxResolution?: number[];
  mapUrls: MaterialMapUrls;
  loadedResolution: string;
  pomCapable: boolean;
  warnings: string[];
};

const POM_CATEGORY_HINTS = new Set([
  'asphalt',
  'bark',
  'brick',
  'concrete',
  'dirty',
  'floor',
  'ground',
  'man made',
  'natural',
  'outdoor',
  'paving',
  'plaster',
  'plaster-concrete',
  'road',
  'rock',
  'sand',
  'sandstone',
  'terrain',
  'tiles',
  'wall',
  'wood',
]);

const POM_TAG_HINTS = new Set([
  'bumpy',
  'chipped',
  'coarse',
  'cracked',
  'damaged',
  'gritty',
  'moss',
  'rough',
  'stones',
  'uneven',
  'weathered',
  'worn',
]);

const RESOLUTION_FALLBACKS: Record<TextureResolution, string[]> = {
  '1k': ['1k', '2k', '4k', '8k', '16k'],
  '2k': ['2k', '1k', '4k', '8k', '16k'],
  '4k': ['4k', '2k', '1k', '8k', '16k'],
  '8k': ['8k', '4k', '2k', '1k', '16k'],
  '16k': ['16k', '8k', '4k', '2k', '1k'],
};

const COLOR_FORMATS = ['jpg', 'png', 'webp'];
const DATA_FORMATS = ['jpg', 'png', 'webp'];
const HEIGHT_FORMATS = ['png', 'jpg', 'webp'];

const MAP_KEY_CANDIDATES = {
  albedo: ['Diffuse', 'diffuse', 'Base Color', 'BaseColor', 'Color', 'albedo'],
  normal: ['nor_gl', 'NormalGL', 'Normal', 'normal', 'nor_dx'],
  roughness: ['Rough', 'rough', 'Roughness', 'roughness'],
  ao: ['AO', 'ao', 'Ambient Occlusion', 'ambient_occlusion'],
  height: ['Displacement', 'displacement', 'Height', 'height', 'Bump', 'bump'],
  metalness: ['Metal', 'metal', 'Metalness', 'metalness'],
};

export const LOCAL_STONEWORK_MATERIAL: MaterialDefinition = {
  id: LOCAL_STONEWORK_ID,
  name: 'Stonework',
  source: 'local',
  categories: ['demo', 'stone', 'wall'],
  tags: ['parallax', 'height', 'normal'],
  mapUrls: {
    albedo: '/textures/stonework/stonework_albedo.webp',
    normal: '/textures/stonework/stonework_normal.webp',
    roughness: '/textures/stonework/stonework_roughness.webp',
    ao: '/textures/stonework/stonework_ao.webp',
    height: '/textures/stonework/stonework_height.webp',
  },
  loadedResolution: 'local',
  pomCapable: true,
  warnings: [],
};

export async function getTextureAssets(signal?: AbortSignal): Promise<PolyHavenAsset[]> {
  const data = await fetchJson<PolyHavenAssetsResponse>('/assets?type=textures', signal);

  return Object.entries(data).map(([id, asset]) => ({
    id,
    ...asset,
  }));
}

export async function getTextureCategories(signal?: AbortSignal): Promise<PolyHavenCategoriesResponse> {
  return fetchJson<PolyHavenCategoriesResponse>('/categories/textures', signal);
}

export async function getTextureInfo(id: string, signal?: AbortSignal): Promise<PolyHavenAsset> {
  const data = await fetchJson<Omit<PolyHavenAsset, 'id'>>(`/info/${encodeURIComponent(id)}`, signal);

  return {
    id,
    ...data,
  };
}

export async function getTextureFiles(id: string, signal?: AbortSignal): Promise<PolyHavenTextureFiles> {
  return fetchJson<PolyHavenTextureFiles>(`/files/${encodeURIComponent(id)}`, signal);
}

export function createMaterialDefinition(
  asset: PolyHavenAsset,
  files: PolyHavenTextureFiles,
  preferredResolution: TextureResolution,
): MaterialDefinition {
  const albedo = pickMapFile(files, MAP_KEY_CANDIDATES.albedo, preferredResolution, COLOR_FORMATS);
  const normal = pickMapFile(files, MAP_KEY_CANDIDATES.normal, preferredResolution, DATA_FORMATS);
  const roughness = pickMapFile(files, MAP_KEY_CANDIDATES.roughness, preferredResolution, DATA_FORMATS);
  const ao = pickMapFile(files, MAP_KEY_CANDIDATES.ao, preferredResolution, DATA_FORMATS);
  const height = pickMapFile(files, MAP_KEY_CANDIDATES.height, preferredResolution, HEIGHT_FORMATS);
  const metalness = pickMapFile(files, MAP_KEY_CANDIDATES.metalness, preferredResolution, DATA_FORMATS);
  const warnings: string[] = [];

  if (!albedo) {
    throw new Error(`${asset.name} heeft geen bruikbare diffuse/albedo-map.`);
  }

  if (!height) {
    warnings.push('Geen displacement-map gevonden, POM staat uit voor deze texture.');
  }

  if (!normal) {
    warnings.push('Geen normal-map gevonden.');
  }

  if (!roughness) {
    warnings.push('Geen roughness-map gevonden.');
  }

  return {
    id: asset.id,
    name: asset.name,
    source: 'polyhaven',
    sourceUrl: `https://polyhaven.com/a/${asset.id}`,
    previewUrl: asset.thumbnail_url,
    categories: asset.categories ?? [],
    tags: asset.tags ?? [],
    dimensions: asset.dimensions,
    maxResolution: asset.max_resolution,
    mapUrls: {
      albedo: albedo.url,
      normal: normal?.url,
      roughness: roughness?.url,
      ao: ao?.url,
      height: height?.url,
      metalness: metalness?.url,
    },
    loadedResolution: albedo.resolution,
    pomCapable: Boolean(height),
    warnings,
  };
}

export function textureSearchScore(asset: PolyHavenAsset, query: string) {
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return 1;
  }

  const haystack = [asset.name, asset.description, ...(asset.categories ?? []), ...(asset.tags ?? [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (haystack.includes(normalizedQuery)) {
    return asset.name.toLowerCase().includes(normalizedQuery) ? 3 : 2;
  }

  return 0;
}

export function pomCandidateScore(asset: PolyHavenAsset) {
  const categories = asset.categories ?? [];
  const tags = asset.tags ?? [];
  const categoryScore = categories.reduce((score, category) => score + (POM_CATEGORY_HINTS.has(category) ? 3 : 0), 0);
  const tagScore = tags.reduce((score, tag) => score + (POM_TAG_HINTS.has(tag) ? 2 : 0), 0);
  const textureScaleScore = asset.dimensions?.some((dimension) => dimension >= 1000 && dimension <= 50000) ? 2 : 0;

  return categoryScore + tagScore + textureScaleScore;
}

export function formatAssetResolution(asset: PolyHavenAsset | MaterialDefinition) {
  const maxResolution = (asset as PolyHavenAsset).max_resolution ?? (asset as MaterialDefinition).maxResolution;

  if (!maxResolution?.length) {
    return 'unknown';
  }

  const largest = Math.max(...maxResolution);

  return largest >= 1024 ? `${Math.round(largest / 1024)}K` : `${largest}px`;
}

export function formatDimensions(dimensions?: number[]) {
  if (!dimensions?.length) {
    return 'unknown size';
  }

  const [width, height] = dimensions;

  if (!width || !height) {
    return 'unknown size';
  }

  const format = (value: number) => {
    if (value >= 1000) {
      return `${trimNumber(value / 1000)}m`;
    }

    return `${Math.round(value)}mm`;
  };

  return `${format(width)} x ${format(height)}`;
}

function pickMapFile(
  files: PolyHavenTextureFiles,
  mapCandidates: string[],
  preferredResolution: TextureResolution,
  formats: string[],
) {
  const mapKey = findMapKey(files, mapCandidates);

  if (!mapKey) {
    return undefined;
  }

  const mapTree = files[mapKey];
  const resolutionOrder = RESOLUTION_FALLBACKS[preferredResolution];

  for (const resolution of resolutionOrder) {
    const resolutionFiles = mapTree?.[resolution];

    if (!resolutionFiles) {
      continue;
    }

    for (const format of formats) {
      const file = resolutionFiles[format];

      if (file?.url) {
        return { ...file, mapKey, resolution, format };
      }
    }
  }

  return undefined;
}

function findMapKey(files: PolyHavenTextureFiles, candidates: string[]) {
  for (const candidate of candidates) {
    if (files[candidate]) {
      return candidate;
    }
  }

  const normalizedEntries = Object.keys(files).map((key) => [normalizeMapKey(key), key] as const);

  for (const candidate of candidates) {
    const normalizedCandidate = normalizeMapKey(candidate);
    const match = normalizedEntries.find(([normalized]) => normalized === normalizedCandidate);

    if (match) {
      return match[1];
    }
  }

  return undefined;
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${POLYHAVEN_API_BASE}${path}`, {
    headers: {
      Accept: 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Poly Haven API gaf ${response.status} terug voor ${path}.`);
  }

  return response.json() as Promise<T>;
}

function normalizeMapKey(value: string) {
  return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function trimNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
}
