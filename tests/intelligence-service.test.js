import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  IntelligenceService,
  roundCoordinate,
  sanitizeHttpsUrl,
  buildSafeMapsUrl,
  createDebounce
} from '../www/js/services/IntelligenceService.js';
import { SupabaseRepository } from '../www/js/repositories/SupabaseRepository.js';
import { LocalStorageRepository } from '../www/js/repositories/StorageRepository.js';

describe('IntelligenceService — Privacidade, Sanitização e Debounce', () => {
  it('arredonda coordenadas para 2 casas decimais (~1,1 km, LGPD) e rejeita inválidas', () => {
    assert.equal(roundCoordinate(-23.55052), -23.55);
    assert.equal(roundCoordinate(-46.633308), -46.63);
    assert.throws(() => roundCoordinate('abc'), /inválida/i);
  });

  it('sanitiza URLs permitindo exclusivamente protocolo https://', () => {
    assert.equal(sanitizeHttpsUrl('https://produto.mercadolivre.com.br/MLB-123'), 'https://produto.mercadolivre.com.br/MLB-123');
    assert.equal(sanitizeHttpsUrl('http://inseguro.com'), null);
    assert.equal(sanitizeHttpsUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeHttpsUrl('data:text/html,<h1>x</h1>'), null);

    const safeMaps = buildSafeMapsUrl({ lat: -23.55, lng: -46.63, mapsUrl: 'javascript:alert(1)' });
    assert.ok(safeMaps.startsWith('https://www.google.com/maps/search/?api=1&query='));
  });

  it('executa debounce agrupando chamadas rápidas em uma única execução', async () => {
    let count = 0;
    const debounced = createDebounce((val) => {
      count += 1;
      return val * 2;
    }, 25);

    debounced(1);
    debounced(2);
    const result = await debounced(5);
    assert.equal(result, 10);
    assert.equal(count, 1);
  });
});

describe('IntelligenceService — Fallback Offline/Não Autenticado, Cache e Consultas', () => {
  it('retorna fallback amigável quando offline ou visitante não autenticado', async () => {
    const unauthRepo = { isAuthenticated: () => false };
    const unauthService = new IntelligenceService({ repository: unauthRepo, isOnline: () => true });

    const nearbyUnauth = await unauthService.findNearbyPlaces({ coords: { lat: -23.55, lng: -46.63 } });
    assert.equal(nearbyUnauth.ok, false);
    assert.equal(nearbyUnauth.offlineOrUnauth, true);
    assert.match(nearbyUnauth.message, /Entre na sua conta/i);

    const authRepo = { isAuthenticated: () => true };
    const offlineService = new IntelligenceService({ repository: authRepo, isOnline: () => false });
    const searchOffline = await offlineService.searchProductReference('Arroz');
    assert.equal(searchOffline.ok, false);
    assert.equal(searchOffline.offlineOrUnauth, true);
    assert.match(searchOffline.message, /offline/i);
  });

  it('valida EAN (8-14 dígitos), usa cache da sessão e arredonda coordenadas do GPS', async () => {
    const calls = [];
    const mockRepo = {
      isAuthenticated: () => true,
      async invokeIntelligence(action, payload) {
        calls.push({ action, payload });
        if (action === 'nearby-places') {
          return {
            provider: 'osm_overpass',
            cached: false,
            places: [{ id: '1', name: 'Mercado Central', address: 'Rua A', lat: -23.55, lng: -46.63 }]
          };
        }
        if (action === 'lookup-ean') {
          return {
            provider: 'open_food_facts',
            found: true,
            product: { name: 'Leite Integral (Piracanjuba)', suggestedQty: 1, suggestedUnit: 'L' }
          };
        }
        if (action === 'search-product') {
          return {
            provider: 'mercado_livre',
            items: [
              { title: 'Fone Bluetooth', price: 120, currency: 'BRL', permalink: 'https://mercadolivre.com.br/p/1' },
              { title: 'Link Inseguro', price: 99, currency: 'BRL', permalink: 'javascript:alert(1)' }
            ],
            priceRange: { min: 99, max: 120, avg: 109.5 }
          };
        }
        throw new Error('Ação desconhecida');
      }
    };

    const mockGeo = {
      getCurrentPosition(success) {
        success({ coords: { latitude: -23.55052, longitude: -46.633308 } });
      }
    };

    const service = new IntelligenceService({
      repository: mockRepo,
      geolocation: mockGeo,
      isOnline: () => true
    });

    // Nearby + cache da sessão
    const r1 = await service.findNearbyPlaces({ listType: 'bbq' });
    assert.equal(r1.ok, true);
    assert.equal(r1.lat, -23.55);
    assert.equal(r1.lng, -46.63);
    assert.equal(r1.places.length, 1);
    assert.ok(r1.places[0].mapsUrl.startsWith('https://www.google.com/maps/'));

    const r2 = await service.findNearbyPlaces({ listType: 'bbq' });
    assert.equal(r2.fromSessionCache, true);
    assert.equal(calls.filter((c) => c.action === 'nearby-places').length, 1);

    // Validação EAN + smartLookup
    const badEan = await service.lookupEan('1234');
    assert.equal(badEan.ok, false);

    const goodEan = await service.smartLookup('7891000100103');
    assert.equal(goodEan.mode, 'ean');
    assert.equal(goodEan.ok, true);
    assert.equal(goodEan.found, true);
    assert.equal(goodEan.product.suggestedUnit, 'L');

    // Search + sanitização de permalink
    const searchRes = await service.smartLookup('Fone Bluetooth');
    assert.equal(searchRes.mode, 'search');
    assert.equal(searchRes.ok, true);
    assert.equal(searchRes.items[0].permalink, 'https://mercadolivre.com.br/p/1');
    assert.equal(searchRes.items[1].permalink, null);
  });

  it('faz fallback automático de geolocalização (highAccuracy -> Wi-Fi/IP) em erro code 2/3', async () => {
    const attempts = [];
    const fallbackGeo = {
      getCurrentPosition(success, error, opts) {
        attempts.push(opts);
        if (opts.enableHighAccuracy) {
          error({ code: 3, message: 'Timeout' });
          return;
        }
        success({ coords: { latitude: -22.906847, longitude: -43.172896 } });
      }
    };

    const service = new IntelligenceService({
      repository: { isAuthenticated: () => true },
      geolocation: fallbackGeo,
      isOnline: () => true
    });

    const coords = await service.getCurrentCoordinates();
    assert.deepEqual(coords, { lat: -22.91, lng: -43.17 });
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0].enableHighAccuracy, true);
    assert.equal(attempts[1].enableHighAccuracy, false);
    assert.equal(attempts[1].maximumAge, 60000);
  });

  it('SupabaseRepository.invokeIntelligence envia JWT Bearer para /functions/v1/intelligence-gateway', async () => {
    const store = new Map();
    const mockStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k)
    };

    let captured = null;
    const mockFetch = async (url, init) => {
      if (url.includes('/auth/v1/token')) {
        return {
          ok: true,
          json: async () => ({
            access_token: 'jwt_intel_token',
            refresh_token: 'r1',
            expires_in: 3600,
            user: { id: 'u1', email: 'u@e.com', user_metadata: { full_name: 'Ana' } }
          })
        };
      }
      if (url.endsWith('/functions/v1/intelligence-gateway')) {
        captured = { url, auth: init.headers.Authorization, body: JSON.parse(init.body) };
        return { ok: true, text: async () => JSON.stringify({ found: true, product: { name: 'Café' } }) };
      }
      throw new Error('URL inesperada: ' + url);
    };

    const repo = new SupabaseRepository({
      config: { url: 'https://demo.supabase.co', anonKey: 'anon_demo' },
      fallbackRepository: new LocalStorageRepository({ storage: mockStorage }),
      fetchImpl: mockFetch,
      storage: mockStorage
    });

    await repo.signIn({ email: 'u@e.com', password: 'password123' });
    const data = await repo.invokeIntelligence('lookup-ean', { ean: '7891000100103' });
    assert.equal(data.found, true);
    assert.equal(captured.auth, 'Bearer jwt_intel_token');
    assert.equal(captured.body.action, 'lookup-ean');
    assert.equal(captured.body.ean, '7891000100103');
  });
});
