import { ShoppingItem } from '../models/ShoppingItem.js';
import { INVITABLE_ROLES, ListPermissions } from '../models/ListPermissions.js';
import { DEFAULT_LIST_TYPE, normalizeListType } from '../models/ListStrategy.js';
import { LocalStorageRepository, StorageRepository } from './StorageRepository.js';

const SESSION_STORAGE_KEY = 'mercado_supabase_session';
const PKCE_VERIFIER_STORAGE_KEY = 'mercado_oauth_pkce_verifier';
const PENDING_INVITE_STORAGE_KEY = 'mercado_pending_invite_token';
const HEARTBEAT_INTERVAL_MS = 25000;

export const INACTIVITY_LIMIT_MS = 7 * 24 * 60 * 60 * 1000;
export const TOKEN_REFRESH_MARGIN_MS = 60 * 1000;

export class SessionExpiredError extends Error {
  /**
   * @param {string} message
   * @param {'inactivity' | 'invalid_grant' | 'unauthorized' | 'unauthenticated'} [code]
   */
  constructor(message, code = 'unauthenticated') {
    super(message);
    this.name = 'SessionExpiredError';
    this.code = code;
    this.isSessionExpired = true;
  }
}

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function createPkcePair() {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues || !crypto.subtle) {
    return null;
  }
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  const verifier = toBase64Url(randomBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = toBase64Url(new Uint8Array(digest));
  return { verifier, challenge };
}

export function sanitizeGoogleClientId(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || !trimmed.endsWith('.apps.googleusercontent.com')) {
    return '';
  }
  return trimmed;
}

/**
 * Carrega a configuração de runtime gerada por `scripts/build-env.mjs`
 * (`www/js/config/runtimeConfig.js`). Caso não esteja configurada, retorna null
 * para operar de forma transparente no fallback offline (`LocalStorageRepository`).
 * @returns {Promise<{ url: string, anonKey: string, googleClientId: string } | null>}
 */
export async function loadSupabaseConfig() {
  try {
    const mod = await import('../config/runtimeConfig.js');
    const url = typeof mod.supabaseUrl === 'string' ? mod.supabaseUrl.trim().replace(/\/+$/, '') : '';
    const anonKey = typeof mod.supabaseAnonKey === 'string' ? mod.supabaseAnonKey.trim() : '';
    const googleClientId = sanitizeGoogleClientId(mod.googleClientId);
    const configured = Boolean(mod.isConfigured && url && anonKey);

    if (configured) {
      return { url, anonKey, googleClientId };
    }
  } catch {
    // Arquivo runtimeConfig.js ainda não gerado: opera em fallback offline seguro.
  }

  return null;
}

/**
 * Repositório Supabase com Auth (JWT Bearer), PostgREST protegido por RLS,
 * convites por token (`accept_list_invite`), Realtime via WebSocket e
 * fallback automático transparente para LocalStorageRepository.
 */
export class SupabaseRepository extends StorageRepository {
  /**
   * @param {{
   *   config?: { url: string, anonKey: string } | null,
   *   fallbackRepository?: LocalStorageRepository,
   *   fetchImpl?: typeof fetch,
   *   storage?: Storage,
   *   sessionStorage?: Storage,
   *   WebSocketImpl?: typeof WebSocket,
   *   now?: () => number,
   *   onSessionExpired?: (info: { reason: string, message: string }) => void
   * }} [options]
   */
  constructor(options = {}) {
    super();
    this._config = options.config || null;
    this._fallback = options.fallbackRepository || new LocalStorageRepository();
    this._fetch = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this._storage = options.storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    this._sessionStorage = options.sessionStorage ?? (typeof window !== 'undefined' ? window.sessionStorage : null);
    this._WebSocket = options.WebSocketImpl || (typeof WebSocket === 'function' ? WebSocket : null);
    this._now = typeof options.now === 'function' ? options.now : () => Date.now();
    this._onSessionExpired = typeof options.onSessionExpired === 'function' ? options.onSessionExpired : null;

    this._session = null;
    this._refreshPromise = null;
    this._sessionExpiredReason = null;
    this._activeSocket = null;
    this._heartbeatTimer = null;
    this._listTypeCache = new Map();
    this._restoreSession();
  }

  /**
   * Registra callback acionado imediatamente quando a sessão expira ou é invalidada.
   * @param {((info: { reason: string, message: string }) => void) | null} handler
   */
  setSessionExpiredHandler(handler) {
    this._onSessionExpired = typeof handler === 'function' ? handler : null;
  }

  /**
   * Retorna e limpa eventual motivo de expiração ocorrido durante o boot (ex.: inatividade > 7 dias).
   * @returns {string | null}
   */
  consumeSessionExpiredReason() {
    const reason = this._sessionExpiredReason;
    this._sessionExpiredReason = null;
    return reason;
  }

  isCloudConfigured() {
    return Boolean(this._config && this._config.url && this._config.anonKey && this._fetch);
  }

  getGoogleClientId() {
    return sanitizeGoogleClientId(this._config?.googleClientId);
  }

  _hasPersistedSession(session = this._session) {
    return Boolean(
      session
      && (session.accessToken || session.refreshToken)
      && session.user
      && session.user.id
    );
  }

  isInactivityExpired(session = this._session) {
    if (!this._hasPersistedSession(session)) return false;
    if (typeof session.lastActivityAt !== 'number' || !Number.isFinite(session.lastActivityAt)) {
      return false;
    }
    return (this._now() - session.lastActivityAt) > INACTIVITY_LIMIT_MS;
  }

  isAuthenticated() {
    if (!this.isCloudConfigured() || !this._session || !this._session.accessToken || !this._session.user) {
      return false;
    }
    if (this.isInactivityExpired(this._session)) {
      this._invalidateSession(
        'inactivity',
        'Sua sessão expirou após 7 dias de inatividade. Faça login novamente.'
      );
      return false;
    }
    return true;
  }

  /**
   * Verifica a regra de inatividade de 7 dias ao retomar visibilidade da aba/app.
   * Nunca dispara expiração se não houver uma sessão autenticada persistida.
   * @returns {{ hadSession: boolean, expired: boolean }}
   */
  checkInactivityOnResume() {
    if (!this.isCloudConfigured() || !this._hasPersistedSession(this._session)) {
      return { hadSession: false, expired: false };
    }

    if (this.isInactivityExpired(this._session)) {
      this._invalidateSession(
        'inactivity',
        'Sua sessão expirou após 7 dias de inatividade. Faça login novamente.'
      );
      return { hadSession: true, expired: true };
    }

    this.touchActivity();
    return { hadSession: true, expired: false };
  }

  requiresAuth() {
    return this.isCloudConfigured() && !this.isAuthenticated();
  }

  getLastActivityAt() {
    return this._session && typeof this._session.lastActivityAt === 'number'
      ? this._session.lastActivityAt
      : null;
  }

  /**
   * Atualiza o timestamp `lastActivityAt` da sessão ativa após validar a regra de 7 dias.
   * @returns {boolean} false se não houver sessão válida ou se tiver expirado por inatividade
   */
  touchActivity() {
    if (!this._session || !this._session.accessToken || !this._session.user) {
      return false;
    }
    if (this.isInactivityExpired(this._session)) {
      this._invalidateSession(
        'inactivity',
        'Sua sessão expirou após 7 dias de inatividade. Faça login novamente.'
      );
      return false;
    }
    this._saveSession({
      ...this._session,
      lastActivityAt: this._now()
    });
    return true;
  }

  getCurrentUser() {
    if (!this.isAuthenticated()) return null;
    const u = this._session.user;
    const meta = u.user_metadata || {};
    return {
      id: u.id,
      email: u.email || '',
      fullName: meta.full_name || meta.name || (u.email ? u.email.split('@')[0] : 'Usuário')
    };
  }

  /**
   * Garante isolamento estrito entre modo Nuvem e modo Local:
   * Quando o Supabase está configurado (`isCloudConfigured() === true`), NUNCA faz fallback
   * silencioso para LocalStorageRepository — exige sessão válida ou lança SessionExpiredError.
   * @returns {boolean} true se deve operar na nuvem, false apenas quando modo local não configurado
   */
  _useCloud() {
    if (this.isCloudConfigured()) {
      if (!this.isAuthenticated()) {
        throw new SessionExpiredError(
          'Sua sessão expirou ou você não está conectado. Faça login para continuar.',
          'unauthenticated'
        );
      }
      return true;
    }
    return false;
  }

  _restoreSession() {
    if (!this._storage) return;
    try {
      const raw = this._storage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!this._hasPersistedSession(parsed)) {
        this._saveSession(null);
        return;
      }

      if (this.isInactivityExpired(parsed)) {
        this._saveSession(null);
        this._sessionExpiredReason = 'inactivity';
        return;
      }

      if (!parsed.accessToken) {
        this._saveSession(null);
        return;
      }

      const normalizedLastActivity = typeof parsed.lastActivityAt === 'number' && Number.isFinite(parsed.lastActivityAt)
        ? parsed.lastActivityAt
        : this._now();

      this._session = {
        ...parsed,
        lastActivityAt: normalizedLastActivity
      };

      if (typeof parsed.lastActivityAt !== 'number') {
        this._saveSession(this._session);
      }
    } catch (error) {
      console.error('Erro ao restaurar sessão Supabase:', error);
      this._session = null;
    }
  }

  _saveSession(session) {
    if (session) {
      this._session = {
        ...session,
        lastActivityAt: typeof session.lastActivityAt === 'number' ? session.lastActivityAt : this._now()
      };
    } else {
      this._session = null;
    }

    if (!this._storage) return;
    try {
      if (!this._session) {
        this._storage.removeItem(SESSION_STORAGE_KEY);
      } else {
        this._storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(this._session));
      }
    } catch (error) {
      console.error('Erro ao persistir sessão Supabase:', error);
    }
  }

  _invalidateSession(reason, message) {
    const hadSession = this._hasPersistedSession(this._session);
    this._closeRealtimeSocket();
    this._saveSession(null);

    if (!hadSession) {
      return;
    }

    this._sessionExpiredReason = reason;

    if (this._onSessionExpired) {
      try {
        this._onSessionExpired({ reason, message });
      } catch (callbackError) {
        console.warn('Erro no handler onSessionExpired:', callbackError);
      }
    }
  }

  _isSessionExpiringSoon() {
    if (!this._session || !this._session.expiresAt) return false;
    return this._now() >= (this._session.expiresAt - TOKEN_REFRESH_MARGIN_MS);
  }

  async _refreshAccessToken() {
    if (this._refreshPromise) {
      return this._refreshPromise;
    }

    const executeRefresh = async () => {
      if (!this._session || !this._session.refreshToken) {
        const msg = 'Sua sessão expirou. Faça login novamente.';
        this._invalidateSession('invalid_grant', msg);
        throw new SessionExpiredError(msg, 'invalid_grant');
      }

      if (this.isInactivityExpired(this._session)) {
        const msg = 'Sua sessão expirou após 7 dias de inatividade. Faça login novamente.';
        this._invalidateSession('inactivity', msg);
        throw new SessionExpiredError(msg, 'inactivity');
      }

      const response = await this._fetch(
        `${this._config.url}/auth/v1/token?grant_type=refresh_token`,
        {
          method: 'POST',
          headers: {
            apikey: this._config.anonKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ refresh_token: this._session.refreshToken })
        }
      );

      let data = null;
      try {
        const text = typeof response.text === 'function' ? await response.text() : '';
        if (text) {
          data = JSON.parse(text);
        } else if (typeof response.json === 'function') {
          data = await response.json();
        }
      } catch {
        data = null;
      }

      if (!response.ok || !data || !data.access_token) {
        const rawErr = `${data?.error || ''} ${data?.error_description || ''} ${data?.msg || ''}`.toLowerCase();
        const isInvalidGrant = rawErr.includes('invalid_grant')
          || rawErr.includes('refresh token')
          || response.status === 400
          || response.status === 401;
        const reason = isInvalidGrant ? 'invalid_grant' : 'unauthorized';
        const msg = 'Sua sessão expirou. Faça login novamente.';
        this._invalidateSession(reason, msg);
        throw new SessionExpiredError(msg, reason);
      }

      const now = this._now();
      this._saveSession({
        accessToken: data.access_token,
        refreshToken: data.refresh_token || this._session.refreshToken,
        expiresAt: now + (Number(data.expires_in || 3600) * 1000),
        user: data.user || this._session.user,
        lastActivityAt: now
      });

      return this._session.accessToken;
    };

    this._refreshPromise = executeRefresh().finally(() => {
      this._refreshPromise = null;
    });

    return this._refreshPromise;
  }

  async _ensureFreshToken({ forceRefresh = false } = {}) {
    if (!this.isCloudConfigured()) {
      throw new Error('Supabase não configurado neste ambiente.');
    }

    if (!this._session || !this._session.accessToken || !this._session.user) {
      throw new SessionExpiredError('Sessão não autenticada. Faça login para continuar.', 'unauthenticated');
    }

    if (this.isInactivityExpired(this._session)) {
      const msg = 'Sua sessão expirou após 7 dias de inatividade. Faça login novamente.';
      this._invalidateSession('inactivity', msg);
      throw new SessionExpiredError(msg, 'inactivity');
    }

    if (forceRefresh || this._isSessionExpiringSoon()) {
      return this._refreshAccessToken();
    }

    this.touchActivity();
    return this._session.accessToken;
  }

  async _authorizedFetch(url, buildInit, { retryOn401 = true } = {}) {
    const token = await this._ensureFreshToken();
    let response = await this._fetch(url, buildInit(token));

    if (response.status === 401 && retryOn401) {
      const refreshedToken = await this._ensureFreshToken({ forceRefresh: true });
      response = await this._fetch(url, buildInit(refreshedToken));

      if (response.status === 401) {
        const msg = 'Sua sessão expirou. Faça login novamente.';
        this._invalidateSession('unauthorized', msg);
        throw new SessionExpiredError(msg, 'unauthorized');
      }
    }

    return response;
  }

  async _rest(path, { method = 'GET', body, prefer } = {}) {
    try {
      const response = await this._authorizedFetch(
        `${this._config.url}/rest/v1/${path}`,
        (token) => {
          const headers = {
            apikey: this._config.anonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          };
          if (prefer) {
            headers.Prefer = prefer;
          }
          return {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined
          };
        }
      );

      const text = await response.text();
      const parsed = text ? JSON.parse(text) : null;

      if (!response.ok) {
        const msg = (parsed && (parsed.message || parsed.error_description || parsed.hint))
          || `Erro HTTP ${response.status} ao comunicar com o servidor.`;
        throw new Error(msg);
      }

      return parsed;
    } catch (error) {
      console.error(`Falha na requisição Supabase (${method} ${path}):`, error);
      throw error;
    }
  }

  // =========================================================================
  // Autenticação (Supabase Auth)
  // =========================================================================

  async signUp({ fullName, email, password, inviteToken = null, emailRedirectTo } = {}) {
    if (!this.isCloudConfigured()) {
      throw new Error('Supabase não configurado neste ambiente. Continue no Modo Local.');
    }

    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';

    if (!cleanEmail || !password || password.length < 6) {
      throw new Error('Informe um e-mail válido e senha com pelo menos 6 caracteres.');
    }

    const cleanInvite = typeof inviteToken === 'string' && inviteToken.trim()
      ? inviteToken.trim()
      : null;

    if (cleanInvite) {
      this.savePendingInviteToken(cleanInvite);
    }

    const baseRedirect = emailRedirectTo
      || (typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://mercadochecklist.shop/');

    const redirectUrl = new URL(baseRedirect);
    if (cleanInvite) {
      redirectUrl.searchParams.set('invite', cleanInvite);
    }

    try {
      const signUpEndpoint = new URL(`${this._config.url}/auth/v1/signup`);
      signUpEndpoint.searchParams.set('redirect_to', redirectUrl.toString());

      const response = await this._fetch(signUpEndpoint.toString(), {
        method: 'POST',
        headers: {
          apikey: this._config.anonKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: cleanEmail,
          password,
          data: { full_name: cleanName || cleanEmail.split('@')[0] }
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.msg || data.error_description || data.message || 'Erro ao criar conta.');
      }

      if (data.access_token && data.user) {
        const now = this._now();
        this._saveSession({
          accessToken: data.access_token,
          refreshToken: data.refresh_token || null,
          expiresAt: now + (Number(data.expires_in || 3600) * 1000),
          user: data.user,
          lastActivityAt: now
        });
        this._sessionExpiredReason = null;
        return { user: this.getCurrentUser(), needsEmailConfirmation: false };
      }

      return { user: null, needsEmailConfirmation: true };
    } catch (error) {
      console.error('Erro no cadastro Supabase Auth:', error);
      throw error;
    }
  }

  /**
   * Dispara o fluxo de recuperação de senha via POST /auth/v1/recover.
   * @param {{ email: string, redirectTo?: string }} params
   */
  async requestPasswordReset({ email, redirectTo } = {}) {
    if (!this.isCloudConfigured()) {
      throw new Error('Supabase não configurado neste ambiente. Continue no Modo Local.');
    }

    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Informe um endereço de e-mail válido para redefinir sua senha.');
    }

    const baseRedirect = redirectTo
      || (typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://mercadochecklist.shop/');

    const recoverEndpoint = new URL(`${this._config.url}/auth/v1/recover`);
    recoverEndpoint.searchParams.set('redirect_to', baseRedirect);

    try {
      const response = await this._fetch(recoverEndpoint.toString(), {
        method: 'POST',
        headers: {
          apikey: this._config.anonKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email: cleanEmail })
      });

      const text = await response.text();
      const data = text ? JSON.parse(text) : null;

      if (!response.ok) {
        throw new Error(
          (data && (data.msg || data.error_description || data.message))
            || 'Não foi possível enviar o e-mail de redefinição de senha.'
        );
      }

      return {
        ok: true,
        message: 'Enviamos um link de redefinição de senha para o seu e-mail. Verifique sua caixa de entrada.'
      };
    } catch (error) {
      console.error('Erro ao solicitar redefinição de senha:', error);
      throw error;
    }
  }

  /**
   * Atualiza a senha do usuário autenticado (ex.: retorno do link de recuperação),
   * disparando também a notificação de senha alterada configurada no Supabase.
   * @param {string} newPassword
   */
  async updatePassword(newPassword) {
    if (!this.isAuthenticated()) {
      throw new Error('Sessão autenticada obrigatória para alterar a senha.');
    }

    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      throw new Error('A nova senha deve ter pelo menos 6 caracteres.');
    }

    try {
      const response = await this._authorizedFetch(
        `${this._config.url}/auth/v1/user`,
        (token) => ({
          method: 'PUT',
          headers: {
            apikey: this._config.anonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ password: newPassword })
        })
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.msg || data.error_description || data.message || 'Erro ao alterar a senha.');
      }

      return { ok: true, message: 'Senha alterada com sucesso!' };
    } catch (error) {
      console.error('Erro ao atualizar senha no Supabase:', error);
      throw error;
    }
  }

  async signIn({ email, password }) {
    if (!this.isCloudConfigured()) {
      throw new Error('Supabase não configurado neste ambiente. Continue no Modo Local.');
    }

    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!cleanEmail || !password) {
      throw new Error('Informe e-mail e senha para entrar.');
    }

    try {
      const response = await this._fetch(
        `${this._config.url}/auth/v1/token?grant_type=password`,
        {
          method: 'POST',
          headers: {
            apikey: this._config.anonKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ email: cleanEmail, password })
        }
      );

      const data = await response.json();
      if (!response.ok) {
        const rawErr = `${data.error_code || ''} ${data.error || ''} ${data.error_description || ''} ${data.msg || ''}`.toLowerCase();
        if (rawErr.includes('email not confirmed') || rawErr.includes('email_not_confirmed')) {
          throw new Error('Seu e-mail ainda não foi confirmado. Verifique sua caixa de entrada antes de entrar.');
        }
        if (rawErr.includes('invalid login credentials') || rawErr.includes('invalid_credentials')) {
          throw new Error('E-mail ou senha inválidos. Ainda não possui conta? Clique em "Criar conta" abaixo.');
        }
        throw new Error(data.error_description || data.msg || 'E-mail ou senha inválidos.');
      }

      const now = this._now();
      this._saveSession({
        accessToken: data.access_token,
        refreshToken: data.refresh_token || null,
        expiresAt: now + (Number(data.expires_in || 3600) * 1000),
        user: data.user,
        lastActivityAt: now
      });
      this._sessionExpiredReason = null;

      return this.getCurrentUser();
    } catch (error) {
      console.error('Erro no login Supabase Auth:', error);
      throw error;
    }
  }

  /**
   * Salva ou lê um token de convite pendente em sessionStorage durante o fluxo OAuth.
   * @param {string | null} token
   */
  savePendingInviteToken(token) {
    if (!this._sessionStorage) return;
    try {
      const clean = typeof token === 'string' ? token.trim() : '';
      if (clean) {
        this._sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, clean);
      } else {
        this._sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      }
    } catch (error) {
      console.warn('Não foi possível salvar token de convite no sessionStorage:', error);
    }
  }

  /**
   * Recupera e remove o token de convite preservado no sessionStorage.
   * @returns {string | null}
   */
  consumePendingInviteToken() {
    if (!this._sessionStorage) return null;
    try {
      const token = this._sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
      if (token) {
        this._sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
        return token.trim() || null;
      }
    } catch (error) {
      console.warn('Não foi possível ler token de convite do sessionStorage:', error);
    }
    return null;
  }

  /**
   * Inicia o fluxo de login/cadastro com Google OAuth via Supabase GoTrue
   * (`/auth/v1/authorize?provider=google`) usando PKCE quando suportado e
   * preservando `?invite=TOKEN` tanto na `redirectTo` quanto no `sessionStorage`.
   * @param {{ inviteToken?: string | null, redirectTo?: string }} [options]
   * @returns {Promise<string>} URL de autorização gerada
   */
  async signInWithGoogle(options = {}) {
    if (!this.isCloudConfigured()) {
      throw new Error('Supabase não configurado neste ambiente. Continue no Modo Local.');
    }

    const inviteToken = typeof options.inviteToken === 'string' && options.inviteToken.trim()
      ? options.inviteToken.trim()
      : null;

    if (inviteToken) {
      this.savePendingInviteToken(inviteToken);
    }

    const baseRedirect = options.redirectTo
      || (typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://mercadochecklist.shop/');

    const redirectUrl = new URL(baseRedirect);
    if (inviteToken) {
      redirectUrl.searchParams.set('invite', inviteToken);
    }

    const authUrl = new URL(`${this._config.url}/auth/v1/authorize`);
    authUrl.searchParams.set('provider', 'google');
    authUrl.searchParams.set('redirect_to', redirectUrl.toString());

    try {
      const pkce = await createPkcePair();
      if (pkce) {
        if (this._sessionStorage) {
          this._sessionStorage.setItem(PKCE_VERIFIER_STORAGE_KEY, pkce.verifier);
        }
        if (this._storage) {
          this._storage.setItem(PKCE_VERIFIER_STORAGE_KEY, pkce.verifier);
        }
        authUrl.searchParams.set('code_challenge', pkce.challenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
      }
    } catch (error) {
      console.warn('Falha ao preparar PKCE, seguindo com fluxo OAuth padrão:', error);
    }

    const targetUrl = authUrl.toString();
    if (typeof window !== 'undefined' && window.location && typeof window.location.assign === 'function') {
      window.location.assign(targetUrl);
    }

    return targetUrl;
  }

  /**
   * Autentica diretamente com um `id_token` emitido pelo Google Identity Services (GIS),
   * sem redirecionamento externo — compatível com PWA standalone no iOS/mobile.
   * @param {string} idToken
   * @param {string} [nonce]
   */
  async signInWithGoogleIdToken(idToken, nonce) {
    if (!this.isCloudConfigured()) {
      throw new Error('Supabase não configurado neste ambiente. Continue no Modo Local.');
    }

    const cleanToken = typeof idToken === 'string' ? idToken.trim() : '';
    if (!cleanToken) {
      throw new Error('Token de identidade do Google inválido ou ausente.');
    }

    const payload = {
      provider: 'google',
      id_token: cleanToken
    };
    if (typeof nonce === 'string' && nonce.trim()) {
      payload.nonce = nonce.trim();
    }

    try {
      const response = await this._fetch(
        `${this._config.url}/auth/v1/token?grant_type=id_token`,
        {
          method: 'POST',
          headers: {
            apikey: this._config.anonKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        }
      );

      const text = typeof response.text === 'function' ? await response.text() : '';
      const data = text ? JSON.parse(text) : (typeof response.json === 'function' ? await response.json() : null);

      if (!response.ok || !data || !data.access_token || !data.user) {
        throw new Error(
          (data && (data.error_description || data.msg || data.message))
            || 'Não foi possível concluir o login com Google.'
        );
      }

      const now = this._now();
      this._saveSession({
        accessToken: data.access_token,
        refreshToken: data.refresh_token || null,
        expiresAt: now + (Number(data.expires_in || 3600) * 1000),
        user: data.user,
        lastActivityAt: now
      });
      this._sessionExpiredReason = null;

      await this._ensureUserProfile();
      return this.getCurrentUser();
    } catch (error) {
      console.error('Erro ao autenticar com Google id_token:', error);
      throw error;
    }
  }

  /**
   * Processa o retorno do redirecionamento OAuth (suporta PKCE `?code=...` e
   * Implicit Grant `#access_token=...`), limpa tokens sensíveis da URL e salva a sessão.
   * @param {{ href?: string }} [locationOverride]
   * @returns {Promise<{ handled: boolean, user?: object | null, error?: string }>}
   */
  async handleOAuthCallback(locationOverride = null) {
    if (!this.isCloudConfigured()) {
      return { handled: false };
    }

    const currentHref = locationOverride?.href
      || (typeof window !== 'undefined' && window.location ? window.location.href : '');
    if (!currentHref) return { handled: false };

    const parsedUrl = new URL(currentHref);
    const queryParams = parsedUrl.searchParams;
    const hashParams = new URLSearchParams(parsedUrl.hash.replace(/^#/, ''));
    const authType = queryParams.get('type') || hashParams.get('type') || '';
    const isPasswordRecovery = authType === 'recovery';

    const oauthError = queryParams.get('error_description')
      || hashParams.get('error_description')
      || queryParams.get('error')
      || hashParams.get('error');

    const cleanUrl = () => {
      if (locationOverride || typeof window === 'undefined' || !window.history) return;
      try {
        const cleaned = new URL(window.location.href);
        ['code', 'error', 'error_code', 'error_description', 'state', 'type'].forEach((k) => {
          cleaned.searchParams.delete(k);
        });
        cleaned.hash = '';
        window.history.replaceState({}, '', cleaned.toString());
      } catch {
        // Ignora caso replaceState não esteja disponível
      }
    };

    if (oauthError) {
      cleanUrl();
      return { handled: true, error: oauthError };
    }

    // Fluxo 1: PKCE (`?code=...`)
    const authCode = queryParams.get('code');
    if (authCode) {
      let verifier = null;
      try {
        verifier = (this._sessionStorage ? this._sessionStorage.getItem(PKCE_VERIFIER_STORAGE_KEY) : null)
          || (this._storage ? this._storage.getItem(PKCE_VERIFIER_STORAGE_KEY) : null);
        if (this._sessionStorage) {
          this._sessionStorage.removeItem(PKCE_VERIFIER_STORAGE_KEY);
        }
        if (this._storage) {
          this._storage.removeItem(PKCE_VERIFIER_STORAGE_KEY);
        }
      } catch {
        verifier = null;
      }

      if (!verifier) {
        cleanUrl();
        return { handled: true, error: 'Sessão de autenticação Google expirada. Tente novamente.' };
      }

      try {
        const response = await this._fetch(
          `${this._config.url}/auth/v1/token?grant_type=pkce`,
          {
            method: 'POST',
            headers: {
              apikey: this._config.anonKey,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              auth_code: authCode,
              code_verifier: verifier
            })
          }
        );

        const data = await response.json();
        cleanUrl();

        if (!response.ok || !data.access_token) {
          return {
            handled: true,
            error: data.error_description || data.msg || 'Não foi possível concluir o login com Google.'
          };
        }

        const now = this._now();
        this._saveSession({
          accessToken: data.access_token,
          refreshToken: data.refresh_token || null,
          expiresAt: now + (Number(data.expires_in || 3600) * 1000),
          user: data.user,
          lastActivityAt: now
        });
        this._sessionExpiredReason = null;

        if (!isPasswordRecovery) {
          await this._ensureUserProfile();
        }

        return { handled: true, user: this.getCurrentUser(), isPasswordRecovery };
      } catch (error) {
        console.error('Erro ao trocar código PKCE do Google OAuth:', error);
        cleanUrl();
        return { handled: true, error: 'Erro de rede ao finalizar login com Google.' };
      }
    }

    // Fluxo 2: Implicit Grant (`#access_token=...`)
    const accessToken = hashParams.get('access_token');
    if (accessToken) {
      const refreshToken = hashParams.get('refresh_token') || null;
      const expiresIn = Number(hashParams.get('expires_in') || 3600);

      try {
        const response = await this._fetch(`${this._config.url}/auth/v1/user`, {
          method: 'GET',
          headers: {
            apikey: this._config.anonKey,
            Authorization: `Bearer ${accessToken}`
          }
        });

        const user = await response.json();
        cleanUrl();

        if (!response.ok || !user || !user.id) {
          return { handled: true, error: 'Não foi possível validar o usuário autenticado pelo Google.' };
        }

        const now = this._now();
        this._saveSession({
          accessToken,
          refreshToken,
          expiresAt: now + (expiresIn * 1000),
          user,
          lastActivityAt: now
        });
        this._sessionExpiredReason = null;

        if (!isPasswordRecovery) {
          await this._ensureUserProfile();
        }

        return { handled: true, user: this.getCurrentUser(), isPasswordRecovery };
      } catch (error) {
        console.error('Erro ao validar token OAuth retornado no hash:', error);
        cleanUrl();
        return { handled: true, error: 'Erro de rede ao validar sua conta Google.' };
      }
    }

    return { handled: false };
  }

  /**
   * Garante de forma idempotente que o perfil do usuário exista em `public.profiles`
   * após primeiro acesso via Google OAuth (complementando o trigger `handle_new_user`).
   */
  async _ensureUserProfile() {
    const currentUser = this.getCurrentUser();
    if (!currentUser || !currentUser.id) return;
    const rawMeta = this._session?.user?.user_metadata || {};

    try {
      await this._rest('profiles?on_conflict=id', {
        method: 'POST',
        prefer: 'resolution=ignore-duplicates,return=minimal',
        body: {
          id: currentUser.id,
          email: currentUser.email,
          full_name: currentUser.fullName,
          avatar_url: rawMeta.avatar_url || rawMeta.picture || null
        }
      });
    } catch (error) {
      console.warn('Verificação idempotente de perfil OAuth:', error?.message || error);
    }
  }

  async signOut() {
    this._closeRealtimeSocket();

    if (this.isAuthenticated()) {
      try {
        await this._fetch(`${this._config.url}/auth/v1/logout`, {
          method: 'POST',
          headers: {
            apikey: this._config.anonKey,
            Authorization: `Bearer ${this._session.accessToken}`
          }
        });
      } catch (error) {
        console.warn('Falha ao encerrar sessão remota (limpando localmente):', error);
      }
    }

    this._sessionExpiredReason = null;
    this._saveSession(null);
  }

  // =========================================================================
  // Preferências locais (tema e última lista ativa)
  // =========================================================================

  loadItems() {
    return this._fallback.loadItems();
  }

  saveItems(items) {
    return this._fallback.saveItems(items);
  }

  loadSettings() {
    return this._fallback.loadSettings();
  }

  saveSettings(settings) {
    return this._fallback.saveSettings(settings);
  }

  // =========================================================================
  // CRUD de Listas, Itens, Membros e Convites (com Fallback Transparente)
  // =========================================================================

  async getLists() {
    if (!this._useCloud()) {
      return this._fallback.getLists();
    }

    const user = this.getCurrentUser();
    const [lists, memberships] = await Promise.all([
      this._rest('shopping_lists?select=id,owner_id,name,list_type,metadata,budget,created_at,updated_at&order=created_at.asc'),
      this._rest(`list_members?user_id=eq.${encodeURIComponent(user.id)}&select=list_id,role`)
    ]);

    const roleByListId = new Map();
    (memberships || []).forEach((m) => roleByListId.set(m.list_id, m.role));

    return (lists || []).map((row) => {
      const isOwner = row.owner_id === user.id;
      const role = isOwner ? 'owner' : ListPermissions.normalizeRole(roleByListId.get(row.id));
      const listType = normalizeListType(row.list_type || DEFAULT_LIST_TYPE);
      this._listTypeCache.set(row.id, listType);
      return {
        id: row.id,
        name: row.name,
        listType,
        metadata: row.metadata && typeof row.metadata === 'object' ? { ...row.metadata } : {},
        budget: row.budget !== null && row.budget !== undefined ? Number(row.budget) : null,
        role,
        isShared: !isOwner,
        ownerId: row.owner_id,
        createdAt: row.created_at,
        updatedAt: row.updated_at || row.created_at
      };
    });
  }

  async createList({ name, budget = null, listType = DEFAULT_LIST_TYPE, metadata = {} }) {
    if (!this._useCloud()) {
      return this._fallback.createList({ name, budget, listType, metadata });
    }

    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName) throw new Error('Informe um nome válido para a nova lista.');

    const normalizedType = normalizeListType(listType);
    const safeMetadata = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata : {};

    const user = this.getCurrentUser();
    const rows = await this._rest('shopping_lists', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        owner_id: user.id,
        name: cleanName,
        list_type: normalizedType,
        metadata: safeMetadata,
        budget: budget && Number(budget) > 0 ? Number(budget) : null
      }
    });

    const created = rows && rows[0];
    if (!created || !created.id) {
      throw new Error('Não foi possível confirmar a criação da lista no servidor.');
    }
    const createdType = normalizeListType(created.list_type || normalizedType);
    this._listTypeCache.set(created.id, createdType);
    return {
      id: created.id,
      name: created.name,
      listType: createdType,
      metadata: created.metadata && typeof created.metadata === 'object' ? { ...created.metadata } : {},
      budget: created.budget !== null ? Number(created.budget) : null,
      role: 'owner',
      isShared: false,
      ownerId: created.owner_id,
      createdAt: created.created_at,
      updatedAt: created.updated_at || created.created_at
    };
  }

  async updateList(listId, changes) {
    if (!this._useCloud()) {
      return this._fallback.updateList(listId, changes);
    }

    const payload = {};
    if (changes.name !== undefined) {
      const cleanName = typeof changes.name === 'string' ? changes.name.trim() : '';
      if (!cleanName) throw new Error('O nome da lista não pode ficar vazio.');
      payload.name = cleanName;
    }
    if (changes.listType !== undefined) {
      payload.list_type = normalizeListType(changes.listType);
    }
    if (changes.metadata !== undefined && changes.metadata && typeof changes.metadata === 'object') {
      payload.metadata = changes.metadata;
    }
    if (changes.budget !== undefined) {
      payload.budget = changes.budget && Number(changes.budget) > 0 ? Number(changes.budget) : null;
    }

    const rows = await this._rest(`shopping_lists?id=eq.${encodeURIComponent(listId)}`, {
      method: 'PATCH',
      prefer: 'return=representation',
      body: payload
    });

    const updated = rows && rows[0];
    if (!updated) {
      throw new Error('Não foi possível atualizar a lista no servidor. Verifique suas permissões.');
    }
    if (updated.list_type) {
      this._listTypeCache.set(updated.id, normalizeListType(updated.list_type));
    }
    return {
      id: updated.id,
      name: updated.name,
      listType: normalizeListType(updated.list_type || DEFAULT_LIST_TYPE),
      metadata: updated.metadata && typeof updated.metadata === 'object' ? { ...updated.metadata } : {},
      budget: updated.budget !== null ? Number(updated.budget) : null
    };
  }

  async deleteList(listId) {
    if (!this._useCloud()) {
      return this._fallback.deleteList(listId);
    }

    await this._rest(`shopping_lists?id=eq.${encodeURIComponent(listId)}`, {
      method: 'DELETE'
    });
    this._listTypeCache.delete(listId);
    return true;
  }

  _mapRowToItem(row, listType = DEFAULT_LIST_TYPE) {
    return ShoppingItem.fromRaw(
      {
        id: row.id,
        desc: row.description,
        qtd: Number(row.qtd),
        unit: row.unit,
        price: Number(row.price),
        category: row.category,
        done: Boolean(row.done),
        createdAt: row.created_at,
        metadata: row.metadata && typeof row.metadata === 'object' ? row.metadata : {}
      },
      listType
    );
  }

  async loadListItems(listId) {
    if (!this._useCloud()) {
      return this._fallback.loadListItems(listId);
    }

    const listType = this._listTypeCache.get(listId) || DEFAULT_LIST_TYPE;
    const rows = await this._rest(
      `shopping_items?list_id=eq.${encodeURIComponent(listId)}&select=id,description,qtd,unit,price,category,done,metadata,created_at&order=created_at.asc`
    );

    const items = (rows || []).map((row) => this._mapRowToItem(row, listType)).filter(Boolean);
    return { items, migrated: false, recoveredFromError: false };
  }

  async addListItem(listId, item) {
    if (!this._useCloud()) {
      return this._fallback.addListItem(listId, item);
    }

    const listType = this._listTypeCache.get(listId) || DEFAULT_LIST_TYPE;
    const valid = item instanceof ShoppingItem ? item : new ShoppingItem(item, listType);
    const user = this.getCurrentUser();

    const rows = await this._rest('shopping_items', {
      method: 'POST',
      prefer: 'return=representation',
      body: {
        list_id: listId,
        created_by: user.id,
        description: valid.desc,
        qtd: valid.qtd,
        unit: valid.unit,
        price: valid.price,
        category: valid.category,
        done: valid.done,
        metadata: valid.metadata || {}
      }
    });

    if (!rows || !rows[0]) {
      throw new Error('Não foi possível salvar o item no servidor. Tente novamente.');
    }

    return this._mapRowToItem(rows[0], listType);
  }

  /**
   * Insere múltiplos itens em lote em uma única requisição `POST shopping_items`.
   * @param {string} listId
   * @param {Array<ShoppingItem | Record<string, unknown>>} items
   */
  async addListItemsBatch(listId, items) {
    if (!this._useCloud()) {
      return this._fallback.addListItemsBatch(listId, items);
    }

    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Informe pelo menos um item válido para importação.');
    }

    const listType = this._listTypeCache.get(listId) || DEFAULT_LIST_TYPE;
    const validated = items.map((item) => (
      item instanceof ShoppingItem ? item : new ShoppingItem(item, listType)
    ));
    const user = this.getCurrentUser();

    const batchPayload = validated.map((valid) => ({
      list_id: listId,
      created_by: user.id,
      description: valid.desc,
      qtd: valid.qtd,
      unit: valid.unit,
      price: valid.price,
      category: valid.category,
      done: valid.done,
      metadata: valid.metadata || {}
    }));

    const rows = await this._rest('shopping_items', {
      method: 'POST',
      prefer: 'return=representation',
      body: batchPayload
    });

    if (!Array.isArray(rows) || rows.length !== batchPayload.length) {
      throw new Error('Não foi possível confirmar a importação de todos os itens no servidor.');
    }

    return rows.map((row) => this._mapRowToItem(row, listType)).filter(Boolean);
  }

  async updateListItem(listId, item) {
    if (!this._useCloud()) {
      return this._fallback.updateListItem(listId, item);
    }

    const listType = this._listTypeCache.get(listId) || DEFAULT_LIST_TYPE;
    const valid = item instanceof ShoppingItem ? item : new ShoppingItem(item, listType);
    const rows = await this._rest(
      `shopping_items?id=eq.${encodeURIComponent(valid.id)}&list_id=eq.${encodeURIComponent(listId)}`,
      {
        method: 'PATCH',
        prefer: 'return=representation',
        body: {
          description: valid.desc,
          qtd: valid.qtd,
          unit: valid.unit,
          price: valid.price,
          category: valid.category,
          done: valid.done,
          metadata: valid.metadata || {}
        }
      }
    );

    if (!rows || !rows[0]) {
      throw new Error('Não foi possível atualizar o item no servidor. Verifique sua conexão ou permissões.');
    }

    return this._mapRowToItem(rows[0], listType);
  }

  /**
   * Insere múltiplos itens em lote em uma única requisição `POST shopping_items`.
   * @param {string} listId
   * @param {Array<ShoppingItem | Record<string, unknown>>} items
   */
  async addListItemsBatch(listId, items) {
    if (!this._useCloud()) {
      return this._fallback.addListItemsBatch(listId, items);
    }

    if (!Array.isArray(items) || items.length === 0) {
      throw new Error('Informe pelo menos um item válido para importação.');
    }

    const listType = this._listTypeCache.get(listId) || DEFAULT_LIST_TYPE;
    const validated = items.map((item) => (
      item instanceof ShoppingItem ? item : new ShoppingItem(item, listType)
    ));
    const user = this.getCurrentUser();

    const batchPayload = validated.map((valid) => ({
      list_id: listId,
      created_by: user.id,
      description: valid.desc,
      qtd: valid.qtd,
      unit: valid.unit,
      price: valid.price,
      category: valid.category,
      done: valid.done,
      metadata: valid.metadata || {}
    }));

    const rows = await this._rest('shopping_items', {
      method: 'POST',
      prefer: 'return=representation',
      body: batchPayload
    });

    if (!Array.isArray(rows) || rows.length !== batchPayload.length) {
      throw new Error('Não foi possível confirmar a importação de todos os itens no servidor.');
    }

    return rows.map((row) => this._mapRowToItem(row, listType)).filter(Boolean);
  }

  async removeListItem(listId, itemId) {
    if (!this._useCloud()) {
      return this._fallback.removeListItem(listId, itemId);
    }

    await this._rest(
      `shopping_items?id=eq.${encodeURIComponent(itemId)}&list_id=eq.${encodeURIComponent(listId)}`,
      { method: 'DELETE' }
    );
    return true;
  }

  async clearDoneItems(listId) {
    if (!this._useCloud()) {
      return this._fallback.clearDoneItems(listId);
    }

    await this._rest(
      `shopping_items?list_id=eq.${encodeURIComponent(listId)}&done=eq.true`,
      { method: 'DELETE' }
    );
    return true;
  }

  async clearAllItems(listId) {
    if (!this._useCloud()) {
      return this._fallback.clearAllItems(listId);
    }

    await this._rest(
      `shopping_items?list_id=eq.${encodeURIComponent(listId)}`,
      { method: 'DELETE' }
    );
    return true;
  }

  /**
   * Carrega de forma consolidada todas as listas acessíveis e seus itens em uma única
   * consulta leve protegida por FORCE RLS (evitando padrão N+1).
   * @returns {Promise<{ lists: Array<object>, itemsByListId: Record<string, Array<object>> }>}
   */
  async getDashboardData() {
    if (!this._useCloud()) {
      return this._fallback.getDashboardData();
    }

    const [lists, itemRows] = await Promise.all([
      this.getLists(),
      this._rest(
        'shopping_items?select=id,list_id,description,qtd,unit,price,category,done,created_at,updated_at&order=created_at.asc'
      )
    ]);

    const listTypeById = new Map();
    const itemsByListId = {};
    lists.forEach((list) => {
      listTypeById.set(list.id, list.listType || DEFAULT_LIST_TYPE);
      itemsByListId[list.id] = [];
    });

    (itemRows || []).forEach((row) => {
      if (!row || !row.list_id) return;
      if (!itemsByListId[row.list_id]) {
        itemsByListId[row.list_id] = [];
      }
      const listType = listTypeById.get(row.list_id) || DEFAULT_LIST_TYPE;
      const mapped = this._mapRowToItem(row, listType);
      if (mapped) {
        itemsByListId[row.list_id].push({
          ...mapped.toJSON(),
          updatedAt: row.updated_at || row.created_at
        });
      }
    });

    return { lists, itemsByListId };
  }

  /**
   * Duplica uma lista existente e clona todos os seus itens em lote (`done: false`),
   * preservando `list_type`, `budget` e `metadata` sem alterar a lista original.
   * @param {string} sourceListId
   * @param {string} [customName]
   */
  async duplicateList(sourceListId, customName) {
    if (!this._useCloud()) {
      return this._fallback.duplicateList(sourceListId, customName);
    }

    if (!sourceListId || typeof sourceListId !== 'string') {
      throw new Error('Identificador da lista de origem inválido.');
    }

    const [sourceLists, sourceItems] = await Promise.all([
      this._rest(
        `shopping_lists?id=eq.${encodeURIComponent(sourceListId)}&select=id,owner_id,name,list_type,metadata,budget,created_at,updated_at`
      ),
      this._rest(
        `shopping_items?list_id=eq.${encodeURIComponent(sourceListId)}&select=id,description,qtd,unit,price,category,done,metadata,created_at&order=created_at.asc`
      )
    ]);

    const source = sourceLists && sourceLists[0];
    if (!source || !source.id) {
      throw new Error('Lista de origem não encontrada ou sem permissão de acesso.');
    }

    const nextName = typeof customName === 'string' && customName.trim()
      ? customName.trim()
      : `${source.name} (Cópia)`;

    const clonedMetadata = source.metadata && typeof source.metadata === 'object' && !Array.isArray(source.metadata)
      ? JSON.parse(JSON.stringify(source.metadata))
      : {};

    const createdList = await this.createList({
      name: nextName,
      listType: source.list_type || DEFAULT_LIST_TYPE,
      budget: source.budget !== null && source.budget !== undefined ? Number(source.budget) : null,
      metadata: clonedMetadata
    });

    const itemsToClone = Array.isArray(sourceItems) ? sourceItems : [];
    if (itemsToClone.length > 0) {
      const user = this.getCurrentUser();
      const batchPayload = itemsToClone.map((row) => ({
        list_id: createdList.id,
        created_by: user.id,
        description: row.description,
        qtd: Number(row.qtd),
        unit: row.unit,
        price: Number(row.price),
        category: row.category,
        done: false,
        metadata: row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? JSON.parse(JSON.stringify(row.metadata))
          : {}
      }));

      try {
        const insertedRows = await this._rest('shopping_items', {
          method: 'POST',
          prefer: 'return=representation',
          body: batchPayload
        });

        if (!Array.isArray(insertedRows) || insertedRows.length !== batchPayload.length) {
          throw new Error('Não foi possível clonar todos os itens para a lista duplicada.');
        }
      } catch (error) {
        // Limpeza best-effort da cópia vazia para evitar órfãos sem tocar na lista original
        try {
          await this.deleteList(createdList.id);
        } catch (cleanupError) {
          console.warn('Falha ao limpar lista duplicada incompleta:', cleanupError);
        }
        throw new Error(error.message || 'Erro ao duplicar os itens da lista. A lista original foi preservada.');
      }
    }

    return {
      ...createdList,
      itemCount: itemsToClone.length
    };
  }

  // =========================================================================
  // Membros e Convites RBAC
  // =========================================================================

  async getMembers(listId) {
    if (!this._useCloud()) {
      return this._fallback.getMembers(listId);
    }

    const [listRows, memberRows] = await Promise.all([
      this._rest(`shopping_lists?id=eq.${encodeURIComponent(listId)}&select=owner_id,profiles:owner_id(id,full_name,email)`),
      this._rest(`list_members?list_id=eq.${encodeURIComponent(listId)}&select=user_id,role,profiles:user_id(id,full_name,email)`)
    ]);

    const members = [];
    const listInfo = listRows && listRows[0];
    if (listInfo && listInfo.profiles) {
      members.push({
        userId: listInfo.profiles.id,
        fullName: listInfo.profiles.full_name || 'Proprietário',
        email: listInfo.profiles.email || '',
        role: 'owner',
        isOwner: true
      });
    }

    (memberRows || []).forEach((row) => {
      if (listInfo && row.user_id === listInfo.owner_id) return;
      const profile = row.profiles || {};
      members.push({
        userId: row.user_id,
        fullName: profile.full_name || 'Membro',
        email: profile.email || '',
        role: ListPermissions.normalizeRole(row.role),
        isOwner: false
      });
    });

    return members;
  }

  /**
   * Invoca a Edge Function `/functions/v1/intelligence-gateway` com JWT Bearer.
   * @param {'nearby-places' | 'search-product' | 'lookup-ean'} action
   * @param {Record<string, unknown>} [payload]
   */
  async invokeIntelligence(action, payload = {}) {
    if (!this._useCloud()) {
      throw new Error('Entre na sua conta Supabase para usar recursos de busca online e localização.');
    }

    try {
      const response = await this._authorizedFetch(
        `${this._config.url}/functions/v1/intelligence-gateway`,
        (token) => ({
          method: 'POST',
          headers: {
            apikey: this._config.anonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ action, ...payload })
        })
      );

      const text = await response.text();
      const parsed = text ? JSON.parse(text) : null;

      if (!response.ok) {
        const msg = (parsed && (parsed.error || parsed.message))
          || `Erro HTTP ${response.status} ao consultar intelligence-gateway.`;
        throw new Error(msg);
      }

      return parsed;
    } catch (error) {
      console.error(`Erro ao invocar intelligence-gateway (${action}):`, error);
      throw error;
    }
  }

  /**
   * Invoca a Edge Function privilegiada `/functions/v1/share-gateway` usando JWT Bearer.
   * @param {Record<string, unknown>} payload
   */
  async _invokeShareGateway(payload) {
    try {
      const response = await this._authorizedFetch(
        `${this._config.url}/functions/v1/share-gateway`,
        (token) => ({
          method: 'POST',
          headers: {
            apikey: this._config.anonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        })
      );

      const text = await response.text();
      const parsed = text ? JSON.parse(text) : null;

      if (!response.ok) {
        const msg = (parsed && (parsed.error || parsed.message))
          || `Erro HTTP ${response.status} ao comunicar com o gateway de convites.`;
        throw new Error(msg);
      }

      return parsed;
    } catch (error) {
      console.error('Erro na chamada à Edge Function share-gateway:', error);
      throw error;
    }
  }

  async createInvite(listId, role = 'viewer') {
    if (!INVITABLE_ROLES.includes(role)) {
      throw new Error('Nível de acesso inválido para convite.');
    }

    if (!this._useCloud()) {
      throw new Error('Conecte-se à sua conta Supabase para gerar links de convite compartilhados.');
    }

    const appOrigin = typeof window !== 'undefined' && window.location
      ? `${window.location.origin}${window.location.pathname}`.replace(/\/+$/, '')
      : undefined;

    const result = await this._invokeShareGateway({
      action: 'create-invite',
      listId,
      role,
      appOrigin
    });

    return {
      id: result.inviteId,
      role: ListPermissions.normalizeRole(result.role),
      expiresAt: result.expiresAt,
      url: result.inviteUrl
    };
  }

  async updateMemberRole(listId, userId, role) {
    if (!INVITABLE_ROLES.includes(role)) {
      throw new Error('Papel inválido.');
    }
    if (!this._useCloud()) {
      throw new Error('Entre na sua conta para gerenciar membros.');
    }

    await this._rest(
      `list_members?list_id=eq.${encodeURIComponent(listId)}&user_id=eq.${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: { role }
      }
    );
    return true;
  }

  async removeMember(listId, userId) {
    if (!this._useCloud()) {
      throw new Error('Entre na sua conta para remover membros.');
    }

    await this._rest(
      `list_members?list_id=eq.${encodeURIComponent(listId)}&user_id=eq.${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    );
    return true;
  }

  async acceptInvite(token) {
    if (!this._useCloud()) {
      throw new Error('Faça login ou crie uma conta para aceitar o convite.');
    }

    const result = await this._invokeShareGateway({
      action: 'accept-invite',
      token
    });

    return {
      listId: result.listId,
      listName: result.listName,
      role: ListPermissions.normalizeRole(result.role)
    };
  }

  // =========================================================================
  // Assinatura Realtime (WebSocket Phoenix Protocol do Supabase Realtime)
  // =========================================================================

  _closeRealtimeSocket() {
    if (this._heartbeatTimer !== null) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }

    if (this._activeSocket) {
      try {
        this._activeSocket.close();
      } catch {
        // Ignora erro ao fechar socket já encerrado
      }
      this._activeSocket = null;
    }
  }

  subscribeToList(listId, onChange) {
    this._closeRealtimeSocket();

    if (!this.isAuthenticated() || !this._WebSocket || !listId) {
      return () => {};
    }

    try {
      const wsBase = this._config.url.replace(/^http/i, 'ws');
      const wsUrl = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(this._config.anonKey)}&vsn=1.0.0`;
      const socket = new this._WebSocket(wsUrl);
      this._activeSocket = socket;

      const topic = `realtime:public:shopping_items:list_id=eq.${listId}`;
      let refCounter = 1;

      socket.addEventListener('open', () => {
        const joinPayload = {
          topic,
          event: 'phx_join',
          payload: {
            config: {
              broadcast: { self: false },
              presence: { key: '' },
              postgres_changes: [
                {
                  event: '*',
                  schema: 'public',
                  table: 'shopping_items',
                  filter: `list_id=eq.${listId}`
                }
              ]
            },
            access_token: this._session.accessToken
          },
          ref: String(refCounter++)
        };

        socket.send(JSON.stringify(joinPayload));

        this._heartbeatTimer = setInterval(() => {
          if (socket.readyState === 1) {
            socket.send(JSON.stringify({
              topic: 'phoenix',
              event: 'heartbeat',
              payload: {},
              ref: String(refCounter++)
            }));
          }
        }, HEARTBEAT_INTERVAL_MS);
      });

      socket.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.event === 'postgres_changes' && typeof onChange === 'function') {
            onChange(msg.payload);
          }
        } catch (error) {
          console.warn('Mensagem Realtime não reconhecida:', error);
        }
      });

      socket.addEventListener('error', (error) => {
        console.warn('Erro na conexão Realtime Supabase:', error);
      });

      return () => this._closeRealtimeSocket();
    } catch (error) {
      console.warn('Não foi possível iniciar Realtime Supabase:', error);
      return () => {};
    }
  }
}
