import { LocalStorageRepository } from './repositories/StorageRepository.js';
import { SupabaseRepository, loadSupabaseConfig } from './repositories/SupabaseRepository.js';
import { WhatsAppAdapter } from './adapters/WhatsAppAdapter.js';
import { PdfAdapter } from './adapters/PdfAdapter.js';
import { ChecklistUI } from './ui/ChecklistUI.js';

/**
 * Registra o Service Worker para suporte offline (PWA) quando suportado.
 */
async function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  const isSupportedProtocol = window.location.protocol === 'https:'
    || window.location.hostname === 'localhost'
    || window.location.hostname === '127.0.0.1';

  if (!isSupportedProtocol) return;

  try {
    await navigator.serviceWorker.register('./sw.js');
  } catch (error) {
    console.warn('Não foi possível registrar o Service Worker:', error);
  }
}

/**
 * Extrai o token de convite (?invite=TOKEN) da URL atual, se presente.
 * @returns {string | null}
 */
function readInviteTokenFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('invite');
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Ponto de composição da aplicação (Composition Root).
 */
async function bootstrap() {
  try {
    const supabaseConfig = await loadSupabaseConfig();
    const fallbackRepository = new LocalStorageRepository();
    const repository = new SupabaseRepository({
      config: supabaseConfig,
      fallbackRepository
    });

    // Processa eventual retorno do Google OAuth (?code=... ou #access_token=...)
    const oauthResult = await repository.handleOAuthCallback();
    const inviteToken = readInviteTokenFromUrl() || repository.consumePendingInviteToken();
    const sessionExpiredReason = repository.consumeSessionExpiredReason();

    const whatsappAdapter = new WhatsAppAdapter();
    const pdfAdapter = new PdfAdapter();

    const ui = new ChecklistUI({
      repository,
      whatsappAdapter,
      pdfAdapter
    });

    await ui.init({
      inviteToken,
      oauthResult,
      sessionExpiredReason
    });

    registerServiceWorker();
  } catch (error) {
    console.error('Erro crítico ao inicializar o Mercado Checklist:', error);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
