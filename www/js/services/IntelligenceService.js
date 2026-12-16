/**
 * Serviço de Inteligência do cliente (Radar "Perto de Mim", Busca de Referência
 * de Preços e Consulta EAN) com cache em memória da sessão, debounce,
 * arredondamento LGPD de coordenadas (~1,1 km) e fallback amigável offline.
 */

const EAN_REGEX = /^\d{8,14}$/;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos em memória da sessão

/**
 * Arredonda coordenada geográfica para 2 casas decimais (~1,1 km, privacidade LGPD).
 * @param {number} value
 * @returns {number}
 */
export function roundCoordinate(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    throw new Error('Coordenada geográfica inválida.');
  }
  return Math.round(numeric * 100) / 100;
}

/**
 * Garante URL segura exclusivamente com protocolo `https:`.
 * @param {unknown} rawUrl
 * @returns {string | null}
 */
export function sanitizeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Monta link seguro para abrir o estabelecimento no Google Maps.
 * @param {{ lat?: number | null, lng?: number | null, name?: string, address?: string, mapsUrl?: string }} place
 * @returns {string}
 */
export function buildSafeMapsUrl(place) {
  const existing = sanitizeHttpsUrl(place?.mapsUrl);
  if (existing && existing.startsWith('https://www.google.com/maps/')) {
    return existing;
  }

  const query = Number.isFinite(place?.lat) && Number.isFinite(place?.lng)
    ? `${place.lat},${place.lng}`
    : `${place?.name || ''} ${place?.address || ''}`.trim() || 'Supermercado';

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Cria versão com debounce para consultas de busca em tempo real.
 * @template {(...args: any[]) => any} T
 * @param {T} fn
 * @param {number} [delayMs]
 */
export function createDebounce(fn, delayMs = 350) {
  let timerId = null;
  return (...args) => {
    if (timerId !== null) clearTimeout(timerId);
    return new Promise((resolve, reject) => {
      timerId = setTimeout(async () => {
        timerId = null;
        try {
          resolve(await fn(...args));
        } catch (error) {
          reject(error);
        }
      }, delayMs);
    });
  };
}

export class IntelligenceService {
  /**
   * @param {{
   *   repository: import('../repositories/SupabaseRepository.js').SupabaseRepository,
   *   geolocation?: Geolocation | null,
   *   isOnline?: () => boolean,
   *   cacheTtlMs?: number
   * }} options
   */
  constructor({ repository, geolocation, isOnline, cacheTtlMs = DEFAULT_CACHE_TTL_MS }) {
    this._repo = repository;
    this._geo = geolocation !== undefined
      ? geolocation
      : (typeof navigator !== 'undefined' ? navigator.geolocation : null);
    this._isOnline = typeof isOnline === 'function'
      ? isOnline
      : () => (typeof navigator === 'undefined' || navigator.onLine !== false);
    this._cacheTtlMs = cacheTtlMs;
    this._sessionCache = new Map();
  }

  _getCached(key) {
    const entry = this._sessionCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this._sessionCache.delete(key);
      return null;
    }
    return entry.value;
  }

  _setCached(key, value) {
    this._sessionCache.set(key, {
      value,
      expiresAt: Date.now() + this._cacheTtlMs
    });
  }

  _checkAvailability() {
    if (!this._isOnline()) {
      return {
        available: false,
        reason: 'Você está offline. Conecte-se à internet para consultar estabelecimentos ou preços online.'
      };
    }

    if (!this._repo || !this._repo.isAuthenticated()) {
      return {
        available: false,
        reason: 'Entre na sua conta Supabase para usar a busca online e o radar "Perto de mim".'
      };
    }

    return { available: true, reason: null };
  }

  /**
   * Executa uma chamada isolada a `navigator.geolocation.getCurrentPosition`.
   * @param {PositionOptions} geoOptions
   * @returns {Promise<{ lat: number, lng: number }>}
   */
  _requestPosition(geoOptions) {
    return new Promise((resolve, reject) => {
      this._geo.getCurrentPosition(
        (position) => {
          try {
            resolve({
              lat: roundCoordinate(position.coords.latitude),
              lng: roundCoordinate(position.coords.longitude)
            });
          } catch (error) {
            reject(error);
          }
        },
        (error) => reject(error),
        geoOptions
      );
    });
  }

  /**
   * Obtém a localização do navegador já arredondada para 2 casas decimais (~1,1 km, LGPD).
   * Tenta primeiro com alta precisão (`enableHighAccuracy: true`); em caso de
   * posição indisponível (`code === 2`) ou timeout (`code === 3`), faz fallback
   * automático para `enableHighAccuracy: false` e `maximumAge: 60000` (Wi-Fi/IP).
   * @returns {Promise<{ lat: number, lng: number }>}
   */
  async getCurrentCoordinates() {
    if (!this._geo || typeof this._geo.getCurrentPosition !== 'function') {
      throw new Error('Geolocalização não suportada neste dispositivo/navegador.');
    }

    try {
      return await this._requestPosition({
        enableHighAccuracy: true,
        timeout: 6000,
        maximumAge: 0
      });
    } catch (firstError) {
      if (firstError && (firstError.code === 2 || firstError.code === 3)) {
        try {
          return await this._requestPosition({
            enableHighAccuracy: false,
            timeout: 10000,
            maximumAge: 60000
          });
        } catch (fallbackError) {
          const message = fallbackError && fallbackError.code === 1
            ? 'Permissão de localização negada. Ative o GPS nas configurações do navegador.'
            : 'Não foi possível obter sua localização agora.';
          throw new Error(message);
        }
      }

      const message = firstError && firstError.code === 1
        ? 'Permissão de localização negada. Ative o GPS nas configurações do navegador.'
        : 'Não foi possível obter sua localização agora.';
      throw new Error(message);
    }
  }

  /**
   * Consulta estabelecimentos próximos conforme o tipo da lista (`market`, `bbq`, `travel`, `gifts`).
   * @param {{ listType?: string, coords?: { lat: number, lng: number } }} [params]
   */
  async findNearbyPlaces({ listType = 'market', coords } = {}) {
    const status = this._checkAvailability();
    if (!status.available) {
      return { ok: false, offlineOrUnauth: true, message: status.reason, places: [] };
    }

    try {
      const point = coords
        ? { lat: roundCoordinate(coords.lat), lng: roundCoordinate(coords.lng) }
        : await this.getCurrentCoordinates();

      const cacheKey = `nearby:${listType}:${point.lat.toFixed(2)},${point.lng.toFixed(2)}`;
      const cached = this._getCached(cacheKey);
      if (cached) {
        return { ...cached, fromSessionCache: true };
      }

      const data = await this._repo.invokeIntelligence('nearby-places', {
        lat: point.lat,
        lng: point.lng,
        listType
      });

      const places = (Array.isArray(data?.places) ? data.places : []).map((place) => ({
        ...place,
        mapsUrl: buildSafeMapsUrl(place)
      }));

      const result = {
        ok: true,
        provider: data?.provider || 'unknown',
        cached: Boolean(data?.cached),
        lat: point.lat,
        lng: point.lng,
        places
      };

      this._setCached(cacheKey, result);
      return result;
    } catch (error) {
      console.error('Erro em IntelligenceService.findNearbyPlaces:', error);
      return {
        ok: false,
        message: error.message || 'Erro ao buscar estabelecimentos próximos.',
        places: []
      };
    }
  }

  /**
   * Busca referências de preço/ofertas no Mercado Livre (MLB).
   * @param {string} rawQuery
   */
  async searchProductReference(rawQuery) {
    const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
    if (query.length < 2) {
      return { ok: false, message: 'Digite pelo menos 2 caracteres para buscar referência.', items: [] };
    }

    const status = this._checkAvailability();
    if (!status.available) {
      return { ok: false, offlineOrUnauth: true, message: status.reason, items: [] };
    }

    const cacheKey = `search:${query.toLowerCase()}`;
    const cached = this._getCached(cacheKey);
    if (cached) {
      return { ...cached, fromSessionCache: true };
    }

    try {
      const data = await this._repo.invokeIntelligence('search-product', { query });
      const items = (Array.isArray(data?.items) ? data.items : []).map((entry) => ({
        title: String(entry.title || ''),
        price: Number(entry.price) || 0,
        currency: entry.currency || 'BRL',
        permalink: sanitizeHttpsUrl(entry.permalink)
      }));

      const result = {
        ok: true,
        provider: data?.provider || 'mercado_livre',
        query,
        items,
        priceRange: data?.priceRange || null
      };

      this._setCached(cacheKey, result);
      return result;
    } catch (error) {
      console.error('Erro em IntelligenceService.searchProductReference:', error);
      return {
        ok: false,
        message: error.message || 'Não foi possível buscar preços de referência.',
        items: []
      };
    }
  }

  /**
   * Consulta código de barras numérico (8–14 dígitos) via Open Food Facts v2.
   * @param {string} rawEan
   */
  async lookupEan(rawEan) {
    const ean = typeof rawEan === 'string' ? rawEan.replace(/\s+/g, '') : '';
    if (!EAN_REGEX.test(ean)) {
      return { ok: false, message: 'Código de barras EAN inválido (use de 8 a 14 dígitos numéricos).', product: null };
    }

    const status = this._checkAvailability();
    if (!status.available) {
      return { ok: false, offlineOrUnauth: true, message: status.reason, product: null };
    }

    const cacheKey = `ean:${ean}`;
    const cached = this._getCached(cacheKey);
    if (cached) {
      return { ...cached, fromSessionCache: true };
    }

    try {
      const data = await this._repo.invokeIntelligence('lookup-ean', { ean });
      const result = {
        ok: true,
        found: Boolean(data?.found && data?.product),
        ean,
        provider: data?.provider || 'open_food_facts',
        product: data?.product || null
      };

      this._setCached(cacheKey, result);
      return result;
    } catch (error) {
      console.error('Erro em IntelligenceService.lookupEan:', error);
      return {
        ok: false,
        message: error.message || 'Erro ao consultar código de barras EAN.',
        product: null
      };
    }
  }

  /**
   * Detecta automaticamente se o input é código EAN (8–14 dígitos) ou termo de busca.
   * @param {string} rawInput
   */
  async smartLookup(rawInput) {
    const clean = typeof rawInput === 'string' ? rawInput.trim() : '';
    if (EAN_REGEX.test(clean.replace(/\s+/g, ''))) {
      const res = await this.lookupEan(clean);
      return { mode: 'ean', ...res };
    }
    const res = await this.searchProductReference(clean);
    return { mode: 'search', ...res };
  }
}
