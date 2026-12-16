/**
 * Supabase Edge Function: share-gateway
 * Gateway privilegiado responsável por criar e aceitar convites de listas
 * com tokens CSPRNG, HMAC-SHA256 (`token_hash`) e auditoria cifrada em
 * AES-256-GCM (chave derivada por lista via HKDF-SHA256 + nonce 12B + AAD).
 *
 * Secrets obrigatórios (configurar apenas via `supabase secrets set`):
 * - SUPABASE_URL
 * - SUPABASE_SERVICE_ROLE_KEY
 * - INVITE_TOKEN_PEPPER
 * - VAULT_MASTER_KEY
 * Secret opcional:
 * - APP_PUBLIC_URL (ex.: https://mercado-checklist.vercel.app)
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

type InvitableRole = 'viewer' | 'editor' | 'admin';

interface CreateInviteRequest {
  action: 'create-invite';
  listId: string;
  role: InvitableRole;
  expiresInDays?: number;
  appOrigin?: string;
}

interface AcceptInviteRequest {
  action: 'accept-invite';
  token: string;
}

type GatewayRequest = CreateInviteRequest | AcceptInviteRequest;

const INVITABLE_ROLES = new Set<string>(['viewer', 'editor', 'admin']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HKDF_SALT = new TextEncoder().encode('mercado-checklist:audit-vault:v1');
const DEFAULT_APP_URL = 'https://mercado-checklist.vercel.app';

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

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Gera token aleatório criptograficamente seguro (CSPRNG, 32 bytes em base64url).
 */
function generateCsprngToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/**
 * Calcula HMAC-SHA256(token, pepper) para armazenar apenas o hash no banco.
 */
async function computeInviteTokenHash(token: string, pepper: string): Promise<string> {
  const encoder = new TextEncoder();
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', hmacKey, encoder.encode(token));
  return toHex(new Uint8Array(signature));
}

/**
 * Cifra metadados de auditoria com AES-256-GCM usando chave derivada via HKDF-SHA256
 * por `listId`, nonce único CSPRNG de 12 bytes e AAD vinculando `listId:actorId`.
 */
async function encryptAuditMetadata(
  vaultMasterKey: string,
  listId: string,
  actorId: string,
  metadata: Record<string, unknown>
): Promise<string> {
  const encoder = new TextEncoder();

  const masterKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(vaultMasterKey),
    'HKDF',
    false,
    ['deriveKey']
  );

  const derivedAesKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: HKDF_SALT,
      info: encoder.encode(`list:${listId}`)
    },
    masterKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const nonce = new Uint8Array(12);
  crypto.getRandomValues(nonce);

  const additionalData = encoder.encode(`${listId}:${actorId}`);
  const plaintext = encoder.encode(JSON.stringify(metadata));

  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: nonce,
      additionalData,
      tagLength: 128
    },
    derivedAesKey,
    plaintext
  );

  return `v1.${toBase64Url(nonce)}.${toBase64Url(new Uint8Array(ciphertext))}`;
}

function resolveAppBaseUrl(requestedOrigin: string | undefined, envPublicUrl: string | undefined): string {
  const configured = (envPublicUrl || '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  if (requestedOrigin) {
    try {
      const parsed = new URL(requestedOrigin);
      const isSafe = parsed.protocol === 'https:'
        || (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
      if (isSafe) {
        return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
      }
    } catch {
      // Fallback para URL padrão
    }
  }

  return DEFAULT_APP_URL;
}

function loadServerSecrets() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '';
  const inviteTokenPepper = Deno.env.get('INVITE_TOKEN_PEPPER')?.trim() || '';
  const vaultMasterKey = Deno.env.get('VAULT_MASTER_KEY')?.trim() || '';
  const appPublicUrl = Deno.env.get('APP_PUBLIC_URL')?.trim() || '';

  if (!supabaseUrl || !serviceRoleKey || !inviteTokenPepper || !vaultMasterKey) {
    throw new Error('Secrets obrigatórios da Edge Function ausentes no ambiente.');
  }

  return {
    supabaseUrl,
    serviceRoleKey,
    inviteTokenPepper,
    vaultMasterKey,
    appPublicUrl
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
    const secrets = loadServerSecrets();

    const authHeader = req.headers.get('Authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch || !bearerMatch[1]) {
      return jsonResponse({ error: 'Token Bearer JWT ausente ou inválido.' }, 401);
    }
    const jwt = bearerMatch[1].trim();

    const adminClient = createClient(secrets.supabaseUrl, secrets.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });

    // Valida assinatura e identidade do chamador exclusivamente no servidor Auth
    const { data: userData, error: userError } = await adminClient.auth.getUser(jwt);
    if (userError || !userData?.user) {
      return jsonResponse({ error: 'Sessão inválida ou expirada.' }, 401);
    }

    const actorId = userData.user.id;
    const body = (await req.json()) as Partial<GatewayRequest>;

    if (!body || typeof body !== 'object' || !body.action) {
      return jsonResponse({ error: 'Parâmetro "action" obrigatório.' }, 400);
    }

    // -------------------------------------------------------------------------
    // AÇÃO 1: Criar convite (somente owner ou admin da lista)
    // -------------------------------------------------------------------------
    if (body.action === 'create-invite') {
      const listId = typeof body.listId === 'string' ? body.listId.trim() : '';
      const role = typeof body.role === 'string' ? body.role.trim() : '';

      if (!UUID_REGEX.test(listId)) {
        return jsonResponse({ error: 'Identificador de lista inválido.' }, 400);
      }
      if (!INVITABLE_ROLES.has(role)) {
        return jsonResponse({ error: 'Nível de acesso inválido. Use viewer, editor ou admin.' }, 400);
      }

      // Verifica autorização do chamador (owner ou admin)
      const { data: listRow, error: listErr } = await adminClient
        .from('shopping_lists')
        .select('id, owner_id, name')
        .eq('id', listId)
        .maybeSingle();

      if (listErr || !listRow) {
        return jsonResponse({ error: 'Lista não encontrada.' }, 404);
      }

      let isAuthorized = listRow.owner_id === actorId;
      if (!isAuthorized) {
        const { data: memberRow } = await adminClient
          .from('list_members')
          .select('role')
          .eq('list_id', listId)
          .eq('user_id', actorId)
          .maybeSingle();

        isAuthorized = memberRow?.role === 'admin';
      }

      if (!isAuthorized) {
        return jsonResponse({ error: 'Apenas proprietários e administradores podem criar convites.' }, 403);
      }

      const rawDays = Number(body.expiresInDays ?? 7);
      const validDays = Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 30 ? Math.floor(rawDays) : 7;
      const expiresAt = new Date(Date.now() + validDays * 24 * 60 * 60 * 1000).toISOString();

      // Token CSPRNG entregue uma única vez; apenas o HMAC-SHA256 é salvo no banco
      const plainToken = generateCsprngToken(32);
      const tokenHash = await computeInviteTokenHash(plainToken, secrets.inviteTokenPepper);

      const { data: insertedInvite, error: inviteErr } = await adminClient
        .from('list_invites')
        .insert({
          list_id: listId,
          created_by: actorId,
          token_hash: tokenHash,
          role,
          expires_at: expiresAt
        })
        .select('id, role, expires_at')
        .single();

      if (inviteErr || !insertedInvite) {
        console.error('[share-gateway] Falha ao gravar list_invites:', inviteErr);
        return jsonResponse({ error: 'Não foi possível criar o convite.' }, 500);
      }

      const encryptedMetadata = await encryptAuditMetadata(
        secrets.vaultMasterKey,
        listId,
        actorId,
        {
          event: 'invite.created',
          inviteId: insertedInvite.id,
          role: insertedInvite.role,
          expiresAt: insertedInvite.expires_at,
          timestamp: new Date().toISOString()
        }
      );

      const { error: auditErr } = await adminClient
        .from('list_audit_logs')
        .insert({
          list_id: listId,
          actor_id: actorId,
          action: 'invite.created',
          encrypted_metadata: encryptedMetadata
        });

      if (auditErr) {
        console.error('[share-gateway] Erro ao gravar auditoria (invite.created):', auditErr);
      }

      const appBase = resolveAppBaseUrl(body.appOrigin, secrets.appPublicUrl);
      const inviteUrl = `${appBase}/?invite=${encodeURIComponent(plainToken)}`;

      return jsonResponse(
        {
          inviteId: insertedInvite.id,
          role: insertedInvite.role,
          expiresAt: insertedInvite.expires_at,
          inviteUrl
        },
        201
      );
    }

    // -------------------------------------------------------------------------
    // AÇÃO 2: Aceitar convite via HMAC-SHA256 + private.consume_list_invite
    // -------------------------------------------------------------------------
    if (body.action === 'accept-invite') {
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      if (!token || token.length < 16) {
        return jsonResponse({ error: 'Token de convite inválido.' }, 400);
      }

      const tokenHash = await computeInviteTokenHash(token, secrets.inviteTokenPepper);

      const { data: consumed, error: consumeErr } = await adminClient.rpc(
        'consume_list_invite_service',
        {
          p_token_hash: tokenHash,
          p_user_id: actorId
        }
      );

      if (consumeErr || !consumed) {
        return jsonResponse(
          { error: consumeErr?.message || 'Convite inválido, expirado ou esgotado.' },
          400
        );
      }

      const listId = String(consumed.list_id);
      const listName = String(consumed.list_name || 'Lista Compartilhada');
      const role = String(consumed.role || 'viewer');
      const inviteId = consumed.invite_id ? String(consumed.invite_id) : null;

      const encryptedMetadata = await encryptAuditMetadata(
        secrets.vaultMasterKey,
        listId,
        actorId,
        {
          event: 'invite.accepted',
          inviteId,
          role,
          acceptedAt: new Date().toISOString()
        }
      );

      const { error: auditErr } = await adminClient
        .from('list_audit_logs')
        .insert({
          list_id: listId,
          actor_id: actorId,
          action: 'invite.accepted',
          encrypted_metadata: encryptedMetadata
        });

      if (auditErr) {
        console.error('[share-gateway] Erro ao gravar auditoria (invite.accepted):', auditErr);
      }

      return jsonResponse({
        listId,
        listName,
        role
      });
    }

    return jsonResponse({ error: `Ação desconhecida: "${String(body.action)}".` }, 400);
  } catch (error) {
    console.error('[share-gateway] Erro interno:', error);
    return jsonResponse({ error: 'Erro interno ao processar operação de compartilhamento.' }, 500);
  }
});
