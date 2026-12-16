# 🛒 Mercado Checklist 2.1

Aplicação híbrida (**Web PWA + Android via Capacitor 8**) para gerenciamento colaborativo de listas de supermercado, com **Menu Lateral Vertical (Drawer)**, **múltiplas listas**, **compartilhamento com controle de acesso por papéis (RBAC)**, **backend Supabase com hardening enterprise (Schema `private`, `FORCE RLS`, Least-Privilege Grants e Edge Function com criptografia em camadas)** e **fallback offline transparente** via `LocalStorageRepository`.

🔗 **Demo ao vivo:** [https://mercado-checklist.vercel.app](https://mercado-checklist.vercel.app)

---

## 🎯 Problema Resolvido

Montar uma lista de compras no papel ou em notas genéricas dificulta controlar quanto já está no carrinho, acompanhar o orçamento em família e compartilhar a mesma lista com níveis de permissão diferentes sem abrir brechas de segurança nem perder o funcionamento offline dentro do supermercado.

O **Mercado Checklist** resolve esse fluxo oferecendo:
- **Múltiplas Listas + Colaboração em Tempo Real:** alterne entre listas próprias (*Minhas Listas*) e listas compartilhadas (*Compartilhadas Comigo*) com sincronização ao vivo via Supabase Realtime;
- **Controle de Acesso Granular (RBAC + `FORCE RLS`):** compartilhe links de convite (`?invite=TOKEN`) com papéis **Somente leitura (`viewer`)**, **Editor de lista (`editor`)** ou **Administração compartilhada (`admin`)**;
- **Acompanhamento Financeiro Fixo:** separação em tempo real entre **No Carrinho**, **Restante** e **Total Estimado**, com barra de progresso para o **Orçamento Máximo**;
- **Offline-First (PWA):** funciona sem conta e sem internet usando `LocalStorageRepository` + Service Worker (`sw.js`).

---

## ✨ Funcionalidades Principais

- **Menu Lateral Vertical (Drawer Hambúrguer `☰`):** perfil do usuário (avatar, nome/e-mail ou *Visitante — Modo Local*), `Checklist Atual`, `Minhas Listas`, `Compartilhadas Comigo`, `Compartilhar & Permissões`, `Orçamento Mensal`, alternância de **Tema Claro/Escuro** e atalhos de exportação (**WhatsApp** / **PDF**).
- **CRUD Completo com Validação:** criação, edição em modal acessível, marcação de status no carrinho e remoção com modal de confirmação (zero `alert()`/`confirm()` nativos).
- **Resumo Financeiro Fixo (`sticky`) + Orçamento:** valores formatados em BRL (`Intl.NumberFormat`), preço opcional (`R$ 0,00`) para listas pré-compra e barra visual de orçamento (verde `< 80%`, âmbar `80–100%`, vermelho `> 100%`).
- **Categorias, Filtros e Busca:** 7 categorias com badges coloridas, ordenação automática por status/categoria/nome, filtros (`Todos`, `Pendentes`, `Carrinho`), filtro por categoria e busca instantânea sem acentos.
- **Exportação WhatsApp & PDF A4 Paginado:** compartilhamento via `https://wa.me/?text=...` (com fallback `navigator.clipboard.writeText`) e geração offline de PDF A4 paginado via `jsPDF` empacotado localmente (`www/vendor/jspdf.umd.min.js`).

---

## 🔐 Arquitetura de Segurança Enterprise

### 1. Controle de Acesso Baseado em Papéis (RBAC + `FORCE RLS`)
As permissões são aplicadas na camada de domínio (`ListPermissions.js`) e impostas no banco PostgreSQL com **`FORCE ROW LEVEL SECURITY`**:

| Papel | Rótulo na UI | Visualizar | Adicionar / Editar / Marcar / Remover Itens | Configurações, Orçamento e Limpar Tudo | Convidar e Gerenciar Membros | Excluir Lista |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| `viewer` | **Somente leitura** | ✅ | ❌ *(banner somente leitura)* | ❌ | ❌ | ❌ |
| `editor` | **Editor** | ✅ | ✅ | ❌ | ❌ | ❌ |
| `admin` | **Admin** | ✅ | ✅ | ✅ | ✅ *(exceto owner)* | ❌ |
| `owner` | **Proprietário** | ✅ | ✅ | ✅ | ✅ | ✅ |

### 2. Blindagem PostgreSQL (`002_enterprise_hardening_rls_crypto.sql`)
- **Schema `private` isolado:** todas as funções auxiliares `SECURITY DEFINER` (`private.is_list_owner`, `private.is_list_member`, `private.has_list_role`, `private.consume_list_invite`) operam com `SET search_path = ''`, fora da superfície exposta pelo PostgREST.
- **Least-Privilege Grants:** `REVOKE ALL` para `anon` e `authenticated`, concedendo apenas os privilégios mínimos por tabela. Escrita direta do frontend em `public.list_invites` e `public.list_audit_logs` é **proibida** no banco.
- **`FORCE ROW LEVEL SECURITY`:** ativado em todas as 6 tabelas de `public`.

### 3. Edge Function Privilegiada & Criptografia em Camadas (`share-gateway`)
Toda criação e aceite de convite passa pela Edge Function [`supabase/functions/share-gateway/index.ts`](./supabase/functions/share-gateway/index.ts):
- **Autenticação JWT no Servidor:** valida o Bearer Token com `supabase.auth.getUser(jwt)` antes de autorizar qualquer operação.
- **Token CSPRNG + HMAC-SHA256:** tokens de convite têm 32 bytes de entropia CSPRNG (`crypto.getRandomValues`, codificados em `base64url`) e **nunca** são armazenados em claro; o banco guarda apenas `token_hash = HMAC-SHA256(token, INVITE_TOKEN_PEPPER)`.
- **Auditoria Cifrada (`AES-256-GCM` + `HKDF-SHA256` + `AAD`):** cada evento em `public.list_audit_logs` tem `encrypted_metadata` cifrado com chave derivada por `list_id` via **HKDF-SHA256** a partir de `VAULT_MASTER_KEY`, nonce único CSPRNG de 12 bytes e `AAD = "${listId}:${actorId}"`.

### 4. Blindagem Frontend (Anti-XSS, CSP e `.env` Determinístico)
- **Zero `innerHTML`:** toda a UI e ícones SVG são construídos via DOM API (`document.createElement`, `document.createElementNS`, `textContent`).
- **Content Security Policy (CSP):** tag `<meta http-equiv="Content-Security-Policy">` estrita em `www/index.html` bloqueando scripts inline (`script-src 'self'`), plugins (`object-src 'none'`) e restringindo conexões externas apenas a `*.supabase.co`.
- **Variáveis de Ambiente via `.env`:** `scripts/build-env.mjs` injeta apenas `SUPABASE_URL` e `SUPABASE_ANON_KEY` em `www/js/config/runtimeConfig.js` (git-ignorado). Segredos privilegiados nunca tocam o frontend.

---

## 🏗️ Arquitetura de Software (POO + SOLID)

```text
┌────────────────────────────────────────────────────────────────┐
│                     Camada de Apresentação                     │
│  www/index.html + styles.css + DrawerMenu.js + ChecklistUI.js  │
└───────────────────────────────┬────────────────────────────────┘
                                │ Injeção de Dependência (app.js)
         ┌──────────────────────┼──────────────────────┐
         ▼                      ▼                      ▼
┌─────────────────┐    ┌──────────────────┐   ┌──────────────────┐
│     Domínio     │    │    Repository    │   │     Adapters     │
│ ShoppingItem    │    │ StorageRepo      │   │ ExportAdapter    │
│ ShoppingList    │    │ LocalStorageRepo │   │ WhatsAppAdapter  │
│ ListPermissions │    │ SupabaseRepo     │   │ PdfAdapter       │
└─────────────────┘    └────────┬─────────┘   └──────────────────┘
                                │ Fallback offline transparente
                       ┌────────▼──────────────────────┐
                       │ Supabase Cloud                │
                       │ Auth + FORCE RLS + Realtime   │
                       │ Edge Function (share-gateway) │
                       └───────────────────────────────┘
```

---

## 📁 Estrutura de Pastas

```text
Mercado Checklist-2.0/
├── scripts/
│   └── build-env.mjs                       # Gera runtimeConfig.js a partir de .env / process.env
├── supabase/
│   ├── migrations/
│   │   ├── 001_shared_lists_rbac.sql       # Schema base, trigger de onboarding e RLS inicial
│   │   └── 002_enterprise_hardening_rls_crypto.sql # Schema private, FORCE RLS, token_hash e audit logs
│   └── functions/
│       └── share-gateway/
│           └── index.ts                    # Edge Function Deno (HMAC-SHA256 + HKDF + AES-256-GCM)
├── android/                                # Projeto nativo Android (Capacitor 8)
├── www/                                    # Aplicação Web / PWA (raiz estática)
│   ├── index.html                          # CSP estrito, Header Drawer e modais acessíveis
│   ├── manifest.webmanifest                # Manifesto PWA
│   ├── sw.js                               # Service Worker (pré-cache offline v2.2.0)
│   ├── css/styles.css                      # Design system responsivo (Claro/Escuro + Drawer)
│   ├── icons/icon.svg                      # Ícone vetorial PWA / favicon
│   ├── vendor/jspdf.umd.min.js             # Bundle local do jsPDF (gerado por prepare:vendor)
│   └── js/
│       ├── app.js                          # Composition Root + ?invite=TOKEN + SW
│       ├── config/runtimeConfig.js         # Gerado por build:env (ignorado no Git)
│       ├── utils/formatters.js             # Formatação BRL, quantidades, datas e busca
│       ├── models/
│       │   ├── ShoppingItem.js             # Entidade validada de item
│       │   ├── ShoppingList.js             # Agregado de coleção, filtros e totais
│       │   └── ListPermissions.js          # Regras de autorização RBAC
│       ├── repositories/
│       │   ├── StorageRepository.js        # Contrato Repository + LocalStorageRepository multi-lista
│       │   └── SupabaseRepository.js       # Auth JWT, PostgREST, Edge Function, Realtime e Fallback
│       ├── adapters/
│       │   ├── ExportAdapter.js            # Contrato base de exportação
│       │   ├── WhatsAppAdapter.js          # Exportação WhatsApp + fallback Clipboard
│       │   └── PdfAdapter.js               # Exportação PDF A4 paginado via jsPDF
│       └── ui/
│           ├── DrawerMenu.js               # Menu Lateral Vertical acessível
│           └── ChecklistUI.js              # Controlador de interface com RBAC
├── .env.example                            # Template de variáveis públicas do frontend
├── capacitor.config.json
├── package.json
├── package-lock.json
├── LICENSE
└── README.md
```

---

## 🚀 Como Executar Localmente (Modo Offline / Local)

### Pré-requisitos
- **Node.js** `>= 22.0.0` (exigido pelo `@capacitor/cli@8.3.0`)
- Para build nativo Android: **Android Studio** e **JDK 21**

```bash
# 1. Instalar dependências (executa build:env + prepare:vendor automaticamente)
npm install

# 2. Subir servidor estático local (executa build:env + serve www)
npm run dev

# 3. Gerar runtimeConfig.js e vendor para produção/CI (Vercel)
npm run build

# 4. Sincronizar assets com o projeto Android (Capacitor)
npm run cap:sync

# 5. Abrir projeto Android no Android Studio
npm run cap:android
```

---

## ☁️ Deploy do Backend Supabase e Edge Function (`share-gateway`)

Sem variáveis configuradas no `.env`, a aplicação opera automaticamente no **Modo Local** com múltiplas listas. Para habilitar contas, convites blindados e Realtime:

### 1. Aplicar as Migrations SQL
No **SQL Editor** do Supabase (ou via `supabase db push`), execute em ordem:
1. [`supabase/migrations/001_shared_lists_rbac.sql`](./supabase/migrations/001_shared_lists_rbac.sql)
2. [`supabase/migrations/002_enterprise_hardening_rls_crypto.sql`](./supabase/migrations/002_enterprise_hardening_rls_crypto.sql)

### 2. Configurar Secrets Server-Side e Publicar a Edge Function
> ⚠️ **Nunca** coloque `SUPABASE_SERVICE_ROLE_KEY`, `INVITE_TOKEN_PEPPER` ou `VAULT_MASTER_KEY` no `.env` do frontend.

```bash
# Gere dois segredos aleatórios de 32+ bytes (ex.: openssl rand -hex 32)
supabase secrets set \
  INVITE_TOKEN_PEPPER="<seu-pepper-csprng-hex-64-chars>" \
  VAULT_MASTER_KEY="<sua-chave-mestra-csprng-hex-64-chars>" \
  APP_PUBLIC_URL="https://mercado-checklist.vercel.app"

# Faça o deploy da Edge Function share-gateway
supabase functions deploy share-gateway
```
*(Nota: `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` já são injetados automaticamente pelo runtime do Supabase Edge Functions.)*

### 3. Configurar o `.env` do Frontend (Local ou Vercel)
```bash
cp .env.example .env
# Preencha apenas SUPABASE_URL e SUPABASE_ANON_KEY no .env
npm run build:env
```
Na **Vercel**, basta configurar `SUPABASE_URL` e `SUPABASE_ANON_KEY` em **Settings → Environment Variables** e definir o Build Command como `npm run build` com Output Directory `www`.

---

## 📄 Licença

Este projeto está licenciado sob a licença **MIT** — consulte o arquivo [LICENSE](./LICENSE) para mais detalhes.
