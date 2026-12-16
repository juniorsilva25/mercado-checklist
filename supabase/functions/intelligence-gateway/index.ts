/**
 * Supabase Edge Function: intelligence-gateway
 * Gateway autenticado, com rate limit (20 req/h) e cache PostgreSQL para:
 * 1. `nearby-places`: Google Places API (New) com fallback automático para OpenStreetMap Overpass.
 * 2. `search-product`: Consulta de referência de preços na API pública do Mercado Livre (MLB).
 * 3. `lookup-ean`: Consulta de código de barras (8-14 dígitos) na Open Food Facts API v2.
 *
 * Secrets obrigatórios: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Secret opcional: GOOGLE_PLACES_API_KEY (se ausente, usa fallback OSM Overpass)
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

type ListType = 'market' | 'bbq' | 'travel' | 'gifts';

interface NearbyRequest {
  action: 'nearby-places';
  lat: number;
  lng: number;
  listType?: ListType;
}

interface SearchProductRequest {
  action: 'search-product';
  query: string;
}

interface LookupEanRequest {
  action: 'lookup-ean';
  ean: string;
}

type IntelligenceRequest = NearbyRequest | SearchProductRequest | LookupEanRequest;

interface NormalizedPlace {
  id: string;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  openNow: boolean | null;
  mapsUrl: string;
}

const RATE_LIMIT_PER_HOUR = 20;
const EXTERNAL_TIMEOUT_MS = 4000;
const TTL_NEARBY_MS = 24 * 60 * 60 * 1000; // 24h
const TTL_PRODUCT_MS = 12 * 60 * 60 * 1000; // 12h
const VALID_LIST_TYPES = new Set<string>(['market', 'bbq', 'travel', 'gifts']);
const EAN_REGEX = /^\d{8,14}$/;
const GOOGLE_FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.currentOpeningHours';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
};

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

/**
 * Sanitiza URLs permitindo exclusivamente protocolo `https:`.
 */
function sanitizeHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildMapsUrl(lat: number | null, lng: number | null, fallbackQuery: string): string {
  const query = Number.isFinite(lat) && Number.isFinite(lng)
    ? `${lat},${lng}`
    : fallbackQuery.trim();
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Arredonda coordenadas para 2 casas decimais (~1,1 km) por privacidade (LGPD) e reuso de cache.
 */
function roundCoordinateLgpd(value: number): number {
  return Math.round(value * 100) / 100;
}

function getCurrentHourBucketIso(): string {
  const now = new Date();
  now.setUTCMinutes(0, 0, 0);
  return now.toISOString();
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = EXTERNAL_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

function mapListTypeToGoogleTypes(listType: ListType): string[] {
  if (listType === 'bbq') return ['butcher_shop', 'supermarket'];
  if (listType === 'travel' || listType === 'gifts') return ['department_store', 'shopping_mall'];
  return ['supermarket'];
}

function mapListTypeToOverpassFilter(listType: ListType): string {
  if (listType === 'bbq') return 'shop~"butcher|supermarket"';
  if (listType === 'travel' || listType === 'gifts') return 'shop~"department_store|mall|gift"';
  return 'shop~"supermarket|grocery"';
}

async function queryGooglePlaces(
  lat: number,
  lng: number,
  listType: ListType,
  apiKey: string
): Promise<NormalizedPlace[]> {
  const response = await fetchWithTimeout(
    'https://places.googleapis.com/v1/places:searchNearby',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': GOOGLE_FIELD_MASK
      },
      body: JSON.stringify({
        includedTypes: mapListTypeToGoogleTypes(listType),
        maxResultCount: 8,
        languageCode: 'pt-BR',
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: 3000.0
          }
        }
      })
    },
    EXTERNAL_TIMEOUT_MS
  );

  if (!response.ok) {
    throw new Error(`Google Places retornou HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawPlaces = Array.isArray(data?.places) ? data.places : [];

  return rawPlaces.map((place: Record<string, unknown>, idx: number): NormalizedPlace => {
    const displayName = (place.displayName as { text?: string } | undefined)?.text || 'Estabelecimento';
    const address = typeof place.formattedAddress === 'string' ? place.formattedAddress : '';
    const loc = place.location as { latitude?: number; longitude?: number } | undefined;
    const pLat = typeof loc?.latitude === 'number' ? loc.latitude : null;
    const pLng = typeof loc?.longitude === 'number' ? loc.longitude : null;
    const hours = place.currentOpeningHours as { openNow?: boolean } | undefined;

    return {
      id: typeof place.id === 'string' ? place.id : `gplace_${idx}`,
      name: displayName,
      address,
      lat: pLat,
      lng: pLng,
      openNow: typeof hours?.openNow === 'boolean' ? hours.openNow : null,
      mapsUrl: buildMapsUrl(pLat, pLng, `${displayName} ${address}`)
    };
  });
}

async function queryOverpassFallback(
  lat: number,
  lng: number,
  listType: ListType
): Promise<NormalizedPlace[]> {
  const filter = mapListTypeToOverpassFilter(listType);
  const query = `[out:json][timeout:4];(node[${filter}](around:3000,${lat},${lng});way[${filter}](around:3000,${lat},${lng}););out center 8;`;

  const response = await fetchWithTimeout(
    'https://overpass-api.de/api/interpreter',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'User-Agent': 'MercadoChecklist/2.6 (PWA)'
      },
      body: `data=${encodeURIComponent(query)}`
    },
    EXTERNAL_TIMEOUT_MS
  );

  if (!response.ok) {
    throw new Error(`Overpass API retornou HTTP ${response.status}`);
  }

  const data = await response.json();
  const elements = Array.isArray(data?.elements) ? data.elements : [];

  return elements
    .map((el: Record<string, unknown>, idx: number): NormalizedPlace | null => {
      const tags = (el.tags || {}) as Record<string, string>;
      const name = (tags.name || tags.brand || '').trim();
      if (!name) return null;

      const street = tags['addr:street'] || '';
      const num = tags['addr:housenumber'] || '';
      const suburb = tags['addr:suburb'] || tags['addr:city'] || '';
      const address = [street && num ? `${street}, ${num}` : street, suburb].filter(Boolean).join(' — ');

      const center = el.center as { lat?: number; lon?: number } | undefined;
      const pLat = typeof el.lat === 'number' ? el.lat : (typeof center?.lat === 'number' ? center.lat : null);
      const pLng = typeof el.lon === 'number' ? el.lon : (typeof center?.lon === 'number' ? center.lon : null);

      return {
        id: `osm_${String(el.id ?? idx)}`,
        name,
        address: address || 'Endereço aproximado via OpenStreetMap',
        lat: pLat,
        lng: pLng,
        openNow: null,
        mapsUrl: buildMapsUrl(pLat, pLng, `${name} ${address}`)
      };
    })
    .filter((p: NormalizedPlace | null): p is NormalizedPlace => p !== null);
}

async function queryMercadoLivre(query: string) {
  const url = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(query)}&limit=5`;
  const response = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: { Accept: 'application/json' }
    },
    EXTERNAL_TIMEOUT_MS
  );

  if (!response.ok) {
    throw new Error(`Mercado Livre retornou HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawResults = Array.isArray(data?.results) ? data.results : [];

  const items = rawResults
    .map((entry: Record<string, unknown>) => {
      const title = typeof entry.title === 'string' ? entry.title.trim() : '';
      const price = Number(entry.price);
      const currency = typeof entry.currency_id === 'string' ? entry.currency_id : 'BRL';
      const permalink = sanitizeHttpsUrl(entry.permalink);

      if (!title || !Number.isFinite(price) || price <= 0) return null;

      return {
        title,
        price: Math.round(price * 100) / 100,
        currency,
        permalink
      };
    })
    .filter(Boolean);

  const prices = items.map((i: { price: number }) => i.price);
  const priceRange = prices.length > 0
    ? {
      min: Math.min(...prices),
      max: Math.max(...prices),
      avg: Math.round((prices.reduce((acc: number, v: number) => acc + v, 0) / prices.length) * 100) / 100
    }
    : null;

  return { query, items, priceRange };
}

function mapOffUnit(rawUnit: unknown): string {
  const normalized = typeof rawUnit === 'string' ? rawUnit.trim().toLowerCase() : '';
  if (normalized === 'kg' || normalized === 'kilogram') return 'KG';
  if (normalized === 'g' || normalized === 'gr' || normalized === 'gram') return 'Gr';
  if (normalized === 'ml' || normalized === 'milliliter') return 'ML';
  if (normalized === 'l' || normalized === 'liter' || normalized === 'litre') return 'L';
  return 'UN';
}

async function queryOpenFoodFacts(ean: string) {
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(ean)}.json?fields=product_name,product_name_pt,brands,quantity,product_quantity,product_quantity_unit`;
  const response = await fetchWithTimeout(
    url,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MercadoChecklist/2.6 (PWA)'
      }
    },
    EXTERNAL_TIMEOUT_MS
  );

  if (!response.ok) {
    throw new Error(`Open Food Facts retornou HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!data || data.status !== 1 || !data.product) {
    return { found: false, ean, product: null };
  }

  const prod = data.product as Record<string, unknown>;
  const name = String(prod.product_name_pt || prod.product_name || '').trim();
  const brand = String(prod.brands || '').split(',')[0].trim();
  const quantityLabel = String(prod.quantity || '').trim();
  const suggestedUnit = mapOffUnit(prod.product_quantity_unit);
  const parsedQty = Number(prod.product_quantity);
  const suggestedQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

  return {
    found: Boolean(name),
    ean,
    product: name
      ? {
        name: brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${name} (${brand})` : name,
        brand,
        quantityLabel,
        suggestedQty,
        suggestedUnit
      }
      : null
  };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Método não permitido. Utilize POST.' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '';
    const googlePlacesKey = Deno.env.get('GOOGLE_PLACES_API_KEY')?.trim() || '';

    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('Secrets obrigatórios SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY ausentes.');
    }

    const authHeader = req.headers.get('Authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch || !bearerMatch[1]) {
      return jsonResponse({ error: 'Token Bearer JWT ausente ou inválido.' }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    const { data: userData, error: userErr } = await adminClient.auth.getUser(bearerMatch[1].trim());
    if (userErr || !userData?.user) {
      return jsonResponse({ error: 'Autenticação obrigatória para recursos de inteligência.' }, 401);
    }

    const userId = userData.user.id;
    const hourBucket = getCurrentHourBucketIso();

    // Rate limit: 20 req/hora por usuário
    const { data: reqCount, error: rlErr } = await adminClient.rpc(
      'increment_intelligence_rate_limit_service',
      {
        p_user_id: userId,
        p_window_bucket: hourBucket
      }
    );

    if (!rlErr && typeof reqCount === 'number' && reqCount > RATE_LIMIT_PER_HOUR) {
      return jsonResponse(
        { error: 'Limite de 20 consultas por hora atingido. Tente novamente na próxima hora.' },
        429
      );
    }

    const body = (await req.json()) as Partial<IntelligenceRequest>;
    if (!body || typeof body !== 'object' || !body.action) {
      return jsonResponse({ error: 'Parâmetro "action" obrigatório.' }, 400);
    }

    const readCache = async (cacheKey: string) => {
      const { data } = await adminClient
        .from('intelligence_cache')
        .select('provider, payload, expires_at')
        .eq('cache_key', cacheKey)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();
      return data;
    };

    const writeCache = async (cacheKey: string, provider: string, payload: Record<string, unknown>, ttlMs: number) => {
      await adminClient.from('intelligence_cache').upsert(
        {
          cache_key: cacheKey,
          provider,
          payload,
          expires_at: new Date(Date.now() + ttlMs).toISOString()
        },
        { onConflict: 'cache_key' }
      );
    };

    // -------------------------------------------------------------------------
    // AÇÃO 1: Estabelecimentos próximos (Google Places New -> Fallback Overpass)
    // -------------------------------------------------------------------------
    if (body.action === 'nearby-places') {
      const rawLat = Number(body.lat);
      const rawLng = Number(body.lng);
      if (!Number.isFinite(rawLat) || rawLat < -90 || rawLat > 90 || !Number.isFinite(rawLng) || rawLng < -180 || rawLng > 180) {
        return jsonResponse({ error: 'Coordenadas geográficas inválidas.' }, 400);
      }

      const listType = (typeof body.listType === 'string' && VALID_LIST_TYPES.has(body.listType)
        ? body.listType
        : 'market') as ListType;

      // Arredondamento LGPD (~1,1 km)
      const lat = roundCoordinateLgpd(rawLat);
      const lng = roundCoordinateLgpd(rawLng);
      const cacheKey = `nearby:${listType}:${lat.toFixed(2)},${lng.toFixed(2)}`;

      const cached = await readCache(cacheKey);
      if (cached) {
        return jsonResponse({
          cached: true,
          provider: cached.provider,
          ...(cached.payload as Record<string, unknown>)
        });
      }

      let provider = 'google_places';
      let places: NormalizedPlace[] = [];

      if (googlePlacesKey) {
        try {
          places = await queryGooglePlaces(lat, lng, listType, googlePlacesKey);
        } catch (error) {
          console.warn('[intelligence-gateway] Google Places falhou, acionando fallback OSM Overpass:', error);
          provider = 'osm_overpass';
          places = await queryOverpassFallback(lat, lng, listType);
        }
      } else {
        provider = 'osm_overpass';
        places = await queryOverpassFallback(lat, lng, listType);
      }

      const payload = { listType, lat, lng, places };
      await writeCache(cacheKey, provider, payload, TTL_NEARBY_MS);
      return jsonResponse({ cached: false, provider, ...payload });
    }

    // -------------------------------------------------------------------------
    // AÇÃO 2: Busca de referência / ofertas no Mercado Livre (MLB)
    // -------------------------------------------------------------------------
    if (body.action === 'search-product') {
      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (query.length < 2 || query.length > 100) {
        return jsonResponse({ error: 'Informe entre 2 e 100 caracteres para buscar o produto.' }, 400);
      }

      const cacheKey = `ml:${query.toLowerCase()}`;
      const cached = await readCache(cacheKey);
      if (cached) {
        return jsonResponse({
          cached: true,
          provider: cached.provider,
          ...(cached.payload as Record<string, unknown>)
        });
      }

      const payload = await queryMercadoLivre(query);
      await writeCache(cacheKey, 'mercado_livre', payload, TTL_PRODUCT_MS);
      return jsonResponse({ cached: false, provider: 'mercado_livre', ...payload });
    }

    // -------------------------------------------------------------------------
    // AÇÃO 3: Consulta de Código de Barras EAN (Open Food Facts v2)
    // -------------------------------------------------------------------------
    if (body.action === 'lookup-ean') {
      const ean = typeof body.ean === 'string' ? body.ean.trim() : '';
      if (!EAN_REGEX.test(ean)) {
        return jsonResponse({ error: 'Código de barras EAN inválido. Informe entre 8 e 14 dígitos numéricos.' }, 400);
      }

      const cacheKey = `ean:${ean}`;
      const cached = await readCache(cacheKey);
      if (cached) {
        return jsonResponse({
          cached: true,
          provider: cached.provider,
          ...(cached.payload as Record<string, unknown>)
        });
      }

      const payload = await queryOpenFoodFacts(ean);
      await writeCache(cacheKey, 'open_food_facts', payload, TTL_PRODUCT_MS);
      return jsonResponse({ cached: false, provider: 'open_food_facts', ...payload });
    }

    return jsonResponse({ error: `Ação desconhecida: "${String(body.action)}".` }, 400);
  } catch (error) {
    console.error('[intelligence-gateway] Erro interno:', error);
    return jsonResponse({ error: 'Não foi possível consultar o serviço de inteligência agora.' }, 500);
  }
});
