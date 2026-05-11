import type {
  MaterialDefinition,
  MaterialMapUrls,
  PolyHavenAsset,
  TextureResolution,
} from './polyhaven';

const PBRPX_API_BASE = '/pbrpx-api';
const PBRPX_ASSET_BASE = 'https://asset.pbrpx.com';
const PBRPX_TEXTURE_CATEGORY_ID = 995;
const PBRPX_ID_PREFIX = 'pbrpx:';

type PbrpxApiResponse<T> = {
  errno: number;
  errmsg: string;
  data: T;
};

type PbrpxListResponse = {
  pageSize: number;
  totalPages: number;
  data: PbrpxListItem[];
};

type PbrpxListItem = {
  id: number;
  url_name: string;
  img_url: string;
  create_time?: string;
  et?: string;
};

type PbrpxAssetDetail = PbrpxListItem & {
  resolutions?: string;
  ename?: string;
  description?: string;
  zips?: string;
  download_count?: string;
  expiration_time?: string | null;
  is_remenber?: boolean;
};

export type PbrpxTextureAsset = PolyHavenAsset & {
  source: 'pbrpx';
  pbrpxId: number;
  pbrpxUrlName: string;
};

type PickedPbrpxFile = {
  name: string;
  proxiedUrl: string;
};

const PBRPX_RESOLUTION_FALLBACKS: Record<TextureResolution, number[]> = {
  '1k': [1, 2, 4, 8, 16],
  '2k': [2, 1, 4, 8, 16],
  '4k': [4, 2, 1, 8, 16],
  '8k': [8, 4, 2, 1, 16],
  '16k': [16, 8, 4, 2, 1],
};

const PBRPX_MAP_MATCHERS = {
  albedo: ['albedo', 'diffuse', 'basecolor', 'base_color'],
  normal: ['normal', 'nor_gl', 'normalgl'],
  roughness: ['roughness', 'rough'],
  ao: ['ao', 'ambientocclusion', 'ambient_occlusion'],
  height: ['displacement', 'height', 'bump'],
  metalness: ['metalness', 'metallic', 'metal'],
};

const TEXTURE_FORMAT_PREFERENCE = ['jpg', 'png', 'webp'];
const HEIGHT_FORMAT_PREFERENCE = ['png', 'jpg', 'webp'];

export function isPbrpxAssetId(id: string) {
  return id.startsWith(PBRPX_ID_PREFIX);
}

export function getPbrpxNumericId(id: string) {
  return Number(id.slice(PBRPX_ID_PREFIX.length));
}

export async function getPbrpxTextureAssets(signal?: AbortSignal): Promise<PbrpxTextureAsset[]> {
  const firstPage = await fetchPbrpxJson<PbrpxListResponse>(
    `/home/api_product/getPmsg?page_number=1&category=${PBRPX_TEXTURE_CATEGORY_ID}`,
    { signal },
  );
  const pageCount = Math.max(1, firstPage.totalPages || 1);
  const remainingPages = Array.from({ length: pageCount - 1 }, (_, index) => index + 2);
  const remainingResults = await Promise.all(
    remainingPages.map((page) =>
      fetchPbrpxJson<PbrpxListResponse>(
        `/home/api_product/getPmsg?page_number=${page}&category=${PBRPX_TEXTURE_CATEGORY_ID}`,
        { signal },
      ),
    ),
  );

  return [firstPage, ...remainingResults]
    .flatMap((page) => page.data)
    .map(createPbrpxTextureAsset);
}

export async function createPbrpxMaterialDefinition(
  id: string,
  preferredResolution: TextureResolution,
  signal?: AbortSignal,
): Promise<MaterialDefinition> {
  const assetId = getPbrpxNumericId(id);
  const [details] = await fetchPbrpxJson<PbrpxAssetDetail[]>(
    '/home/api_product/getasset',
    {
      body: JSON.stringify({ asset: assetId }),
      method: 'POST',
      signal,
    },
  );

  if (!details) {
    throw new Error(`PBRPX asset ${assetId} is niet gevonden.`);
  }

  const availableResolutions = getAvailablePbrpxResolutions(details.resolutions);
  const resolution = pickPbrpxResolution(preferredResolution, availableResolutions);

  if (details.is_remenber === false) {
    throw new Error(`${formatPbrpxName(details)} is niet beschikbaar zonder PBRPX-login.`);
  }

  const maps = await pickPbrpxMaps(details, resolution, signal);
  const warnings: string[] = [];

  if (!maps.albedo) {
    throw new Error(`${formatPbrpxName(details)} heeft geen bruikbare albedo-map.`);
  }

  if (!maps.height) {
    warnings.push('Geen displacement-map gevonden, POM staat uit voor deze texture.');
  }

  if (!maps.normal) {
    warnings.push('Geen normal-map gevonden.');
  }

  if (!maps.roughness) {
    warnings.push('Geen roughness-map gevonden.');
  }

  const mapUrls: MaterialMapUrls = {
    albedo: maps.albedo.proxiedUrl,
    normal: maps.normal?.proxiedUrl,
    roughness: maps.roughness?.proxiedUrl,
    ao: maps.ao?.proxiedUrl,
    height: maps.height?.proxiedUrl,
    metalness: maps.metalness?.proxiedUrl,
  };

  return {
    id,
    name: formatPbrpxName(details),
    source: 'pbrpx',
    sourceUrl: `https://library.pbrpx.com/asset?asset=${assetId}`,
    previewUrl: getPbrpxPreviewUrl(details.img_url),
    categories: inferPbrpxCategories(details.url_name),
    tags: inferPbrpxTags(details.url_name),
    dimensions: parsePbrpxDimensions(details.description),
    maxResolution: resolutionToPixels(Math.max(...availableResolutions)),
    mapUrls,
    loadedResolution: `${resolution}k`,
    pomCapable: Boolean(maps.height),
    warnings,
  };
}

export function countPbrpxCategories(assets: PbrpxTextureAsset[]) {
  return assets.reduce<Record<string, number>>((counts, asset) => {
    for (const category of asset.categories ?? []) {
      counts[category] = (counts[category] ?? 0) + 1;
    }

    return counts;
  }, {});
}

function createPbrpxTextureAsset(asset: PbrpxListItem): PbrpxTextureAsset {
  const categories = inferPbrpxCategories(asset.url_name);

  return {
    id: `${PBRPX_ID_PREFIX}${asset.id}`,
    pbrpxId: asset.id,
    pbrpxUrlName: asset.url_name,
    source: 'pbrpx',
    type: 0,
    name: formatPbrpxName(asset),
    tags: inferPbrpxTags(asset.url_name),
    categories,
    date_published: asset.create_time ? Math.floor(Date.parse(`${asset.create_time}Z`) / 1000) : undefined,
    thumbnail_url: getPbrpxPreviewUrl(asset.img_url),
  };
}

async function pickPbrpxMaps(details: PbrpxAssetDetail, resolution: number, signal?: AbortSignal) {
  const [albedo, normal, roughness, ao, height, metalness] = await Promise.all([
    pickPbrpxMap(details, resolution, PBRPX_MAP_MATCHERS.albedo, TEXTURE_FORMAT_PREFERENCE, signal),
    pickPbrpxMap(details, resolution, PBRPX_MAP_MATCHERS.normal, TEXTURE_FORMAT_PREFERENCE, signal),
    pickPbrpxMap(details, resolution, PBRPX_MAP_MATCHERS.roughness, TEXTURE_FORMAT_PREFERENCE, signal),
    pickPbrpxMap(details, resolution, PBRPX_MAP_MATCHERS.ao, TEXTURE_FORMAT_PREFERENCE, signal),
    pickPbrpxMap(details, resolution, PBRPX_MAP_MATCHERS.height, HEIGHT_FORMAT_PREFERENCE, signal),
    pickPbrpxMap(details, resolution, PBRPX_MAP_MATCHERS.metalness, TEXTURE_FORMAT_PREFERENCE, signal),
  ]);

  return { albedo, normal, roughness, ao, height, metalness };
}

async function pickPbrpxMap(
  details: PbrpxAssetDetail,
  resolution: number,
  mapNames: string[],
  formats: string[],
  signal?: AbortSignal,
): Promise<PickedPbrpxFile | undefined> {
  for (const mapName of mapNames) {
    for (const format of formats) {
      const name = `${details.url_name}_${mapName}.${format}`;
      const proxiedUrl = getPbrpxTextureMapUrl(details, resolution, mapName, format);

      if (await pbrpxAssetExists(proxiedUrl, signal)) {
        return { name, proxiedUrl };
      }
    }
  }

  return undefined;
}

function pickPbrpxResolution(preferredResolution: TextureResolution, availableResolutions: number[]) {
  const available = new Set(availableResolutions);

  for (const resolution of PBRPX_RESOLUTION_FALLBACKS[preferredResolution]) {
    if (available.has(resolution)) {
      return resolution;
    }
  }

  return availableResolutions[0] ?? 4;
}

function getAvailablePbrpxResolutions(resolutions?: string) {
  const parsed = resolutions
    ?.split(',')
    .map((resolution) => Number(resolution.trim().replace(/k$/i, '')))
    .filter((resolution) => Number.isFinite(resolution) && resolution > 0);

  return parsed?.length ? parsed : [4];
}

function getPbrpxPreviewUrl(imgUrl: string) {
  const paths = imgUrl.split('+').filter(Boolean);
  const previewPath = paths.find((path) => path.includes('360_360')) ?? paths[0];

  return previewPath ? `${PBRPX_ASSET_BASE}/${previewPath}` : undefined;
}

function getPbrpxTextureMapUrl(details: PbrpxAssetDetail, resolution: number, mapName: string, format: string) {
  const assetPath = details.zips ?? `Textures/${details.url_name}`;

  return `/pbrpx-assets/${assetPath}/${resolution}K/${details.url_name}_${mapName}.${format}`;
}

function formatPbrpxName(asset: Pick<PbrpxListItem, 'url_name'> & { ename?: string }) {
  return asset.ename?.trim() || asset.url_name
    .replace(/^PX_/, '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function inferPbrpxCategories(urlName: string) {
  const normalizedName = normalizePbrpxName(urlName);
  const categories = ['pbrpx', 'texture'];

  for (const category of [
    'asphalt',
    'bark',
    'brick',
    'concrete',
    'debris',
    'floor',
    'gravel',
    'ground',
    'marble',
    'metal',
    'moss',
    'pavement',
    'rock',
    'sand',
    'sidewalk',
    'soil',
    'stone',
    'tiles',
    'wall',
    'wood',
  ]) {
    if (normalizedName.includes(category)) {
      categories.push(category);
    }
  }

  return categories;
}

function inferPbrpxTags(urlName: string) {
  return [
    'pbrpx',
    ...urlName
      .replace(/^PX_/, '')
      .split(/[_\s-]+/)
      .map((part) => part.toLowerCase())
      .filter((part) => part && !/^\d+$/.test(part)),
  ];
}

function parsePbrpxDimensions(description?: string) {
  const match = description?.match(/(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)\s*(cm|mm|m)/i);

  if (!match) {
    return undefined;
  }

  const unitScale = match[3].toLowerCase() === 'm'
    ? 1000
    : match[3].toLowerCase() === 'cm'
      ? 10
      : 1;

  return [Number(match[1]) * unitScale, Number(match[2]) * unitScale];
}

function resolutionToPixels(resolution: number) {
  return [resolution * 1024, resolution * 1024];
}

async function fetchPbrpxJson<T>(path: string, init: RequestInit = {}) {
  const response = await fetch(`${PBRPX_API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`PBRPX API gaf ${response.status} terug voor ${path}.`);
  }

  const payload = await response.json() as PbrpxApiResponse<T>;

  if (payload.errno !== 0) {
    throw new Error(payload.errmsg || `PBRPX API gaf errno ${payload.errno} terug voor ${path}.`);
  }

  return payload.data;
}

async function pbrpxAssetExists(url: string, signal?: AbortSignal) {
  const response = await fetch(url, {
    method: 'HEAD',
    signal,
  });

  return response.ok;
}

function normalizePbrpxName(value: string) {
  return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
}
