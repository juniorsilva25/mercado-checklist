#!/usr/bin/env node
/**
 * Gera `www/js/config/runtimeConfig.js` de forma determinística a partir do
 * arquivo `.env` local ou das variáveis de ambiente do CI/Vercel (`process.env`).
 *
 * Somente variáveis explicitamente permitidas (públicas) são exportadas para o
 * bundle frontend: SUPABASE_URL, SUPABASE_ANON_KEY e GOOGLE_CLIENT_ID (opcional).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
const OUTPUT_PATH = path.join(ROOT_DIR, 'www', 'js', 'config', 'runtimeConfig.js');

/**
 * Faz o parse seguro de um arquivo .env simples (KEY=VALUE).
 * @param {string} content
 * @returns {Record<string, string>}
 */
function parseDotEnv(content) {
  const parsed = {};
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    parsed[key] = value.trim();
  }

  return parsed;
}

function loadLocalDotEnv() {
  if (!fs.existsSync(ENV_PATH)) {
    return {};
  }

  try {
    const raw = fs.readFileSync(ENV_PATH, 'utf8');
    return parseDotEnv(raw);
  } catch (error) {
    console.error('[build:env] Erro ao ler .env local:', error);
    return {};
  }
}

function main() {
  try {
    const dotEnv = loadLocalDotEnv();

    // Variáveis de ambiente do sistema (Vercel/CI) têm precedência sobre .env local
    const rawUrl = (process.env.SUPABASE_URL ?? dotEnv.SUPABASE_URL ?? '').trim();
    const rawAnonKey = (process.env.SUPABASE_ANON_KEY ?? dotEnv.SUPABASE_ANON_KEY ?? '').trim();
    const rawGoogleClientId = (process.env.GOOGLE_CLIENT_ID ?? dotEnv.GOOGLE_CLIENT_ID ?? '').trim();

    const supabaseUrl = rawUrl.replace(/\/+$/, '');
    const supabaseAnonKey = rawAnonKey;
    const googleClientId = rawGoogleClientId;
    const isConfigured = Boolean(supabaseUrl && supabaseAnonKey);

    const fileContent = [
      '// Arquivo gerado automaticamente por scripts/build-env.mjs — NÃO EDITE MANUALMENTE.',
      '// Este arquivo é listado no .gitignore e contém apenas configurações públicas de runtime.',
      '',
      `export const supabaseUrl = ${JSON.stringify(supabaseUrl)};`,
      `export const supabaseAnonKey = ${JSON.stringify(supabaseAnonKey)};`,
      `export const googleClientId = ${JSON.stringify(googleClientId)};`,
      `export const isConfigured = ${JSON.stringify(isConfigured)};`,
      '',
      'export const RUNTIME_CONFIG = Object.freeze({',
      '  supabaseUrl,',
      '  supabaseAnonKey,',
      '  googleClientId,',
      '  isConfigured',
      '});',
      ''
    ].join('\n');

    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, fileContent, 'utf8');

    const modeLabel = isConfigured ? 'Supabase configurado' : 'Modo Local/Offline (sem credenciais)';
    console.log(`[build:env] Gerado www/js/config/runtimeConfig.js (${modeLabel}).`);
  } catch (error) {
    console.error('[build:env] Falha crítica ao gerar runtimeConfig.js:', error);
    process.exit(1);
  }
}

main();
