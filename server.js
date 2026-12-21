const http = require('http');
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

loadLocalEnv();

const payments = require('./server_payments.js');
const seo = require('./server_seo.js');
// Banque d'épreuves (sujets gratuits / corrigés payants).
const epreuves = require('./server_epreuves.js');
// Génération automatique d'épreuves types (le modèle rédige, la base stocke).
const epreuvesIA = require('./server_epreuves_ia.js');
// Garde-fou : détection de piratage, blocage d'IP, alertes.
const securite = require('./server_securite.js');
// Délai maximal sur les appels sortants (base, paiement) : une dépendance
// lente ne doit pas figer le serveur.
const { fetchDelai } = require('./http.js');
// Rendu PDF partagé (épreuves types versionnées et contenus générés).
const { rendreBlocsPdf } = require('./tools/lib/pdf-mini.js');
// Pilotage du quota IA (non extensible) + cache durable sur disque.
const { BudgetQuota, CacheDisque } = require('./ai_quota.js');
// Contextes nationaux (Bénin aujourd'hui, extension régionale/internationale).
// Toute donnée propre à un pays est centralisée dans contexts.js.
const { CONTEXTS, DEFAULT_CODE, LANGUES, getContext, getContextBySlug, listContexts, resolveContext, traduire, traduireMatiere, contexteAvecProgramme } = require('./contexts.js');

/**
 * Instruction de langue pour les prompts IA.
 * La langue découle du pays choisi par l'apprenant (jamais de l'IP) :
 * cours, exercices et réponses du tuteur sont produits dans cette langue.
 */
function instructionLangue(ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const code = context.langue || 'fr';
  const langue = LANGUES[code] || LANGUES.fr;
  return `Langue de rédaction obligatoire : ${langue.nom} (${code}). ${langue.instructionIA} `
    + `Les titres et intitulés de chapitres restent ceux du programme officiel (${context.textes.programmeOfficiel}).`;
}

/**
 * Étiquettes des options de QCM dans la langue du pays.
 * Sans cela, le modèle risque de réintroduire du français dans un cours
 * en anglais, en arabe ou en chinois.
 */
const QCM_LABELS = {
  fr: { incorrect: 'Proposition incorrecte', correct: 'Proposition correcte', consigne: 'QCM — Application directe du cours', exemple: 'Exemple résolu', qcm: 'QCM de compréhension', vf: 'Vrai/Faux', enonce: 'Énoncé de la question', explication: 'Pourquoi cette réponse est correcte' },
  en: { incorrect: 'Incorrect statement', correct: 'Correct statement', consigne: 'QCM — Direct application of the lesson', exemple: 'Worked example', qcm: 'comprehension MCQ', vf: 'True/False', enonce: 'Statement of the question', explication: 'Why this answer is correct' },
  ar: { incorrect: 'عبارة خاطئة', correct: 'عبارة صحيحة', consigne: 'اختيار من متعدد — تطبيق مباشر للدرس', exemple: 'مثال محلول', qcm: 'اختيار من متعدد للفهم', vf: 'صواب/خطأ', enonce: 'نص السؤال', explication: 'سبب صحة هذه الإجابة' },
  pt: { incorrect: 'Afirmação incorreta', correct: 'Afirmação correta', consigne: 'QCM — Aplicação direta da aula', exemple: 'Exemplo resolvido', qcm: 'QCM de compreensão', vf: 'Verdadeiro/Falso', enonce: 'Enunciado da questão', explication: 'Por que esta resposta está correta' },
  es: { incorrect: 'Proposición incorrecta', correct: 'Proposición correcta', consigne: 'Cuestionario — Aplicación directa de la lección', exemple: 'Ejemplo resuelto', qcm: 'Cuestionario de comprensión', vf: 'Verdadero/Falso', enonce: 'Enunciado de la pregunta', explication: 'Por qué esta respuesta es correcta' },
  it: { incorrect: 'Proposizione errata', correct: 'Proposizione corretta', consigne: 'Quiz — Applicazione diretta della lezione', exemple: 'Esempio risolto', qcm: 'Quiz di comprensione', vf: 'Vero/Falso', enonce: 'Testo della domanda', explication: 'Perché questa risposta è corretta' },
  ru: { incorrect: 'Неверное утверждение', correct: 'Верное утверждение', consigne: 'Тест — Прямое применение урока', exemple: 'Разобранный пример', qcm: 'Тест на понимание', vf: 'Верно/Неверно', enonce: 'Условие вопроса', explication: 'Почему этот ответ верный' },
  zh: { incorrect: '错误陈述', correct: '正确陈述', consigne: '选择题 — 课堂内容的直接应用', exemple: '例题详解', qcm: '理解选择题', vf: '正确/错误', enonce: '题目内容', explication: '为什么这个答案正确' }
};

/** Étiquettes QCM + formulation « écris uniquement dans… » pour la langue du pays. */
function libellesEcriture(ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const code = context.langue || 'fr';
  const labels = QCM_LABELS[code] || QCM_LABELS.fr;
  const langueNom = (LANGUES[code] || LANGUES.fr).nom;
  const redaction = code === 'fr'
    ? 'le français'
    : `la langue de ${context.nom} (${langueNom})`;
  return { labels, redaction };
}

// ── Validation et sanitization des inputs ─────────────────────────
function sanitizeString(input, maxLength = 1000) {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (trimmed.length > maxLength) return trimmed.substring(0, maxLength);
  // Supprimer les caractères de contrôle sauf newline/tab
  return trimmed.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function validateEmail(email) {
  if (typeof email !== 'string') return false;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
}

function validateNiveau(niveau) {
  const valid = ['bac', 'brevet'];
  return valid.includes(niveau);
}

function validateSerie(serie) {
  if (!serie) return true; // null est valide (pas de série)
  const valid = ['A', 'B', 'C', 'D', 'G'];
  return valid.includes(serie.toUpperCase());
}

function validateClasse(classe) {
  if (!classe) return true; // null est valide
  const valid = ['3ème', '2nde', '1ère', 'Terminale'];
  return valid.includes(classe);
}

function validatePaysCode(code) {
  if (!code) return true; // null est valide
  if (typeof code !== 'string') return false;
  return /^[A-Z]{2}$/.test(code.toUpperCase());
}

function validateUuid(uuid) {
  if (!uuid) return false;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

function validateInteger(input, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const num = parseInt(input, 10);
  if (isNaN(num)) return false;
  return num >= min && num <= max;
}

function validatePhoneNumber(phone) {
  if (!phone) return true; // null est valide (optionnel)
  if (typeof phone !== 'string') return false;
  // Format international : +229 + 8 à 15 chiffres
  const phoneRegex = /^\+?[1-9]\d{7,14}$/;
  return phoneRegex.test(phone.replace(/[\s-]/g, ''));
}

function validateTransactionId(id) {
  if (!id) return false;
  if (typeof id !== 'string') return false;
  // ID transaction FedaPay : UUID ou chaîne alphanumérique
  const txRegex = /^[a-zA-Z0-9\-_]{8,64}$/;
  return txRegex.test(id);
}

// ── Rate limiting pour prévenir les abus ─────────────────────────
const rateLimitStore = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX_REQUESTS = 60; // 60 requêtes par minute par IP

function getClientIp(req) {
  if (!req) return 'unknown';
  // req.ip est calculé par Express avec la confiance accordée au proxy
  // (app.set('trust proxy', 1)) : c'est la seule valeur non falsifiable.
  // Ne jamais lire cf-connecting-ip ni le premier X-Forwarded-For : ces
  // en-têtes viennent du client et permettraient de contourner toutes les
  // limites de débit (admin, IA, paiements) en changeant de valeur.
  if (typeof req.ip === 'string' && req.ip.trim()) {
    return req.ip.trim().replace(/^::ffff:/, '');
  }
  const forwarded = req.headers && req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    // Le dernier maillon est celui ajouté par le proxy le plus proche.
    const parts = forwarded.split(',').map(s => s.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1].replace(/^::ffff:/, '');
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function isRateLimited(req) {
  const ip = getClientIp(req);
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  // Nettoyer les anciennes entrées
  const requests = rateLimitStore.get(ip) || [];
  const validRequests = requests.filter(timestamp => timestamp > windowStart);

  if (validRequests.length >= RATE_LIMIT_MAX_REQUESTS) {
    return true; // Rate limit atteint
  }

  // Ajouter la requête actuelle
  validRequests.push(now);
  rateLimitStore.set(ip, validRequests);

  // Nettoyer périodiquement le store
  if (rateLimitStore.size > 1000) {
    const cutoff = Date.now() - RATE_LIMIT_WINDOW_MS;
    for (const [key, timestamps] of rateLimitStore.entries()) {
      const valid = timestamps.filter(t => t > cutoff);
      if (valid.length === 0) {
        rateLimitStore.delete(key);
      } else {
        rateLimitStore.set(key, valid);
      }
    }
  }

  return false;
}

// Rate limiting plus strict pour les endpoints sensibles (IA, paiements, auth)
const SENSITIVE_RATE_LIMIT = {
  '/v1/ai/chat': { max: 10, window: 60 * 1000 },
  // Une image coûte beaucoup plus cher qu'une réponse : plafond plus serré.
  '/v1/ai/image': { max: 4, window: 60 * 1000 },
  '/v1/ai/generate-course': { max: 5, window: 60 * 1000 },
  '/v1/ai/program-outline': { max: 5, window: 60 * 1000 },
  '/v1/ai/quiz-bank': { max: 5, window: 60 * 1000 },
  '/v1/ai/chapter-exercises': { max: 10, window: 60 * 1000 },
  '/v1/payments/create-transaction': { max: 3, window: 60 * 1000 },
  '/v1/payments/verify': { max: 10, window: 60 * 1000 },
  '/v1/auth/me': { max: 60, window: 60 * 1000 },
  '/v1/auth/admin-verification/send': { max: 5, window: 60 * 1000 },
  '/v1/auth/admin-verification/verify': { max: 10, window: 60 * 1000 },
  '/v1/admin/approval': { max: 20, window: 60 * 1000 },
  '/v1/admin/approval/decision': { max: 20, window: 60 * 1000 },
  '/webhook/fedapay': { max: 10, window: 60 * 1000 }
};

const sensitiveRateLimitStore = new Map();

function isSensitiveRateLimited(req, endpoint) {
  const config = SENSITIVE_RATE_LIMIT[endpoint];
  if (!config) return false;

  const ip = getClientIp(req);
  const key = `${ip}:${endpoint}`;
  const now = Date.now();
  const windowStart = now - config.window;

  const requests = sensitiveRateLimitStore.get(key) || [];
  const validRequests = requests.filter(timestamp => timestamp > windowStart);

  if (validRequests.length >= config.max) {
    return true;
  }

  validRequests.push(now);
  sensitiveRateLimitStore.set(key, validRequests);

  // Nettoyage périodique pour éviter une croissance mémoire non bornée
  if (sensitiveRateLimitStore.size > 1000) {
    const cutoff = now - 5 * 60 * 1000;
    for (const [k, timestamps] of sensitiveRateLimitStore.entries()) {
      const valid = timestamps.filter(t => t > cutoff);
      if (valid.length === 0) sensitiveRateLimitStore.delete(k);
      else sensitiveRateLimitStore.set(k, valid);
    }
  }

  return false;
}

// Rate limiting de l'espace administrateur : fenêtre stricte par IP.
// Un back-office n'a pas besoin d'un débit élevé ; une rafale est un
// signal d'alerte (test automatisé, balayage, tentative d'abus).
const ADMIN_RATE_LIMIT_MAX = 20;
const ADMIN_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const adminRateLimitStore = new Map();

function isAdminRateLimited(req) {
  const ip = getClientIp(req);
  const now = Date.now();
  const windowStart = now - ADMIN_RATE_LIMIT_WINDOW_MS;

  const requests = adminRateLimitStore.get(ip) || [];
  const validRequests = requests.filter(timestamp => timestamp > windowStart);

  if (validRequests.length >= ADMIN_RATE_LIMIT_MAX) {
    return true;
  }

  validRequests.push(now);
  adminRateLimitStore.set(ip, validRequests);

  if (adminRateLimitStore.size > 500) {
    const cutoff = now - ADMIN_RATE_LIMIT_WINDOW_MS;
    for (const [key, timestamps] of adminRateLimitStore.entries()) {
      const valid = timestamps.filter(t => t > cutoff);
      if (valid.length === 0) adminRateLimitStore.delete(key);
      else adminRateLimitStore.set(key, valid);
    }
  }

  return false;
}

// ── Supabase REST client (léger, sans SDK) ──────────────────────────
const DEFAULT_SUPABASE_URL = 'https://wvbpiqchgwyeqyzuxtpp.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_VWHn1X2kqZmlBRdcm-7GHw_0NFLwV3D';

const SUPABASE_URL     = process.env.SUPABASE_URL     || DEFAULT_SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY
                          || process.env.SUPABASE_ANON_KEY
                          || DEFAULT_SUPABASE_ANON_KEY;

/**
 * Quelle clé sert aux appels serveur ? (aucun secret renvoyé)
 * « service » = SUPABASE_SERVICE_KEY, « repli » = clé publique uniquement
 * (variable SUPABASE_ANON_KEY, ou à défaut la clé publique par défaut du
 * dépôt : la lecture fonctionne sans aucune variable sur l'hébergeur),
 * « absente » = rien du tout : la base n'est même pas interrogée.
 */
function etatCleSupabase() {
  if (!SUPABASE_URL) return { etat: 'absente', variable: 'SUPABASE_URL' };
  if (process.env.SUPABASE_SERVICE_KEY) return { etat: 'service', variable: 'SUPABASE_SERVICE_KEY' };
  if (process.env.SUPABASE_ANON_KEY) return { etat: 'repli', variable: 'SUPABASE_ANON_KEY' };
  return { etat: 'repli', variable: 'SUPABASE_ANON_KEY', defaut: true };
}

/**
 * Bloc `configuration` renvoyé avec les erreurs : il dit avec quelle clé la
 * base a été interrogée, pour ne pas confondre « clé service absente » (le
 * serveur lit avec la clé publique, droits réduits) et « migration absente ».
 * Aucun secret : seulement le nom de la clé effectivement utilisée.
 */
function blocConfigurationSupabase(cle) {
  const service = cle.etat === 'service';
  const bloc = {
    cleUtilisee: service ? 'service' : (cle.etat === 'repli' ? 'publique' : 'aucune'),
    cleService: service
  };
  if (cle.defaut) bloc.source = 'clé publique par défaut du dépôt';
  if (cle.etat === 'repli') {
    bloc.note = cle.defaut
      ? 'SUPABASE_SERVICE_KEY absente : la base est interrogée avec la clé publique par défaut '
        + 'du dépôt (RLS appliquée). La lecture fonctionne ; les écritures serveur exigent la clé service.'
      : 'SUPABASE_SERVICE_KEY absente : la base est interrogée avec la clé publique '
        + '(droits RLS réduits). Renseigner la clé service sur l’hébergeur ; ce n’est pas un problème de migration.';
  }
  return bloc;
}

/**
 * Appel REST Supabase minimal (GET/POST/PATCH PostgREST ou RPC).
 * @param {string} endpoint   ex: "/rest/v1/rpc/get_curriculum_topics"
 * @param {object} body       payload JSON pour les RPC POST
 * @param {string} method     méthode HTTP (GET par défaut, POST si body)
 * @param {object} diagnostic objet rempli en cas d'échec ({statut, code, message}) :
 *                            permet à l'appelant de distinguer une RPC absente
 *                            (PGRST202) d'une base injoignable. Optionnel :
 *                            sans lui, le comportement reste identique.
 * @returns {Promise<any>}    données parsées ou null en cas d'erreur
 */
async function supabaseFetch(endpoint, body = null, method = null, diagnostic = null) {
  const noterEchec = (info) => {
    if (diagnostic && typeof diagnostic === 'object') Object.assign(diagnostic, info);
  };
  if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
    noterEchec({ statut: 0, code: 'CONFIGURATION_ABSENTE', message: 'Aucune clé Supabase côté serveur' });
    return null;
  }
  try {
    const url = SUPABASE_URL.replace(/\/$/, '') + endpoint;
    const options = {
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        'apikey':        SUPABASE_SERVICE_KEY,
        'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
        'Content-Type':  'application/json',
        'Accept':        'application/json'
      }
    };
    if (body) options.body = JSON.stringify(body);
    const res = await fetchDelai(url, options);
    if (!res.ok) {
      // PostgREST explique l'échec en JSON : PGRST202 = fonction absente
      // (migration non appliquée), PGRST205 = table absente, 401/403 = clé
      // insuffisante. On remonte ce diagnostic à l'appelant.
      const detail = await res.json().catch(() => null);
      noterEchec({
        statut: res.status,
        code: (detail && detail.code) || null,
        message: (detail && detail.message) || null
      });
      return null;
    }
    if (res.status === 204) return { ok: true };
    const text = await res.text();
    return text ? JSON.parse(text) : { ok: true };
  } catch (e) {
    noterEchec({ statut: 0, code: 'RESEAU', message: e.message });
    console.warn('supabaseFetch error:', e.message);
    return null;
  }
}

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
// Modèle principal : gemini-3.5-flash-lite.
// Mesuré sur le projet réel (tools/benchmark-models.js + tests directs) :
//   - quota gratuit : ~1 500 requêtes/JOUR pour la famille Flash-Lite,
//     contre 20 req/jour pour chaque Flash "standard" (3.5 / 3.6 / 3.7 / 3.8)
//     → les Flash standards saturent en quelques dizaines de requêtes ;
//   - vitesse : 2,8 s pour une réponse de chat, 12,5 s pour 30 questions ;
//   - qualité : correcte en français (philosophie, littérature) et en maths.
// Chaîne de secours maintenue : sans elle, une saturation de Google (503
// "high demand" ou 429 quota) met tout le site hors service.
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const GEMINI_FALLBACK_MODELS = String(
  process.env.GEMINI_FALLBACK_MODELS
    || 'gemini-flash-lite-latest,gemini-3.1-flash-lite,gemini-3.6-flash,gemini-3.7-flash,gemini-3.8-flash,gemini-3.5-flash,gemini-flash-latest'
)
  .split(',')
  .map(name => name.trim())
  .filter(Boolean);
// Modèle d'illustration : c'est lui qui dessine les schémas demandés par
// l'élève. Les modèles d'image ont leur propre quota, souvent nul sur l'offre
// gratuite ; quand aucun ne répond, on bascule sur un schéma SVG produit par
// le modèle de texte (voir callGeminiImage / handleAiImage).
const GEMINI_MODEL_IMAGE = process.env.GEMINI_MODEL_IMAGE || 'gemini-3.1-flash-image';
const GEMINI_IMAGE_FALLBACK_MODELS = String(
  process.env.GEMINI_IMAGE_FALLBACK_MODELS
    || 'gemini-3.1-flash-lite-image,gemini-2.5-flash-image,gemini-3-pro-image'
)
  .split(',')
  .map(name => name.trim())
  .filter(Boolean);
// Modèle de texte chargé de dessiner un schéma SVG quand aucune image n'est
// disponible (quota d'image épuisé ou absent de l'offre gratuite).
const GEMINI_MODEL_SCHEMA = process.env.GEMINI_MODEL_SCHEMA || GEMINI_MODEL;
const courseCache = new Map();
// Cache mémoire : le cache disque (plus bas) est le vrai filet de sécurité.
// 12 h ici évitent de régénérer un cours déjà payé en quota après 30 min.
const COURSE_CACHE_TTL_MS = Number(process.env.AI_CACHE_MEMOIRE_MINUTES || 720) * 60 * 1000;
const COURSE_CACHE_MAX = 500;

function courseCacheGet(key) {
  const entry = courseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > COURSE_CACHE_TTL_MS) {
    courseCache.delete(key);
    return null;
  }
  return entry.value;
}

function courseCacheSet(key, value) {
  if (courseCache.size >= COURSE_CACHE_MAX) {
    courseCache.delete(courseCache.keys().next().value);
  }
  courseCache.set(key, { at: Date.now(), value });
}

/**
 * Purge les caches mémoire + disque d'un pays / niveau donné.
 * Utilisé après une régénération de contenu (nouvel abonnement) : l'ancien
 * contenu généré ne doit plus être servi, le nouveau doit être recalculé.
 */
function purgerCacheContenu(ctx, niveau) {
  const contexte = ctx || CONTEXTS[DEFAULT_CODE];
  const code = String(contexte.code || '').toUpperCase();
  const prefixes = [
    `${code}:${niveau}:`,
    `cours:${code}:${niveau}:`,
    `ex:${code}:${niveau}:`,
    `exos:ex:${code}:${niveau}:`
  ];
  for (const key of Array.from(courseCache.keys())) {
    if (prefixes.some(p => key.startsWith(p))) courseCache.delete(key);
  }
  try {
    for (const cle of cacheDisque.lister()) {
      if (prefixes.some(p => String(cle).startsWith(p))) cacheDisque.supprimer(cle);
    }
  } catch (_) { /* cache indisponible : le cache mémoire suffit */ }
}

// ── Quota IA : le plafond gratuit n'est pas extensible ───────────────
// Google accorde ~20 requêtes/JOUR et par modèle sur les modèles flash
// standard, et ~1 500/JOUR sur les modèles flash-lite (mesuré). On ne peut
// pas augmenter ces plafonds : on les applique donc nous-mêmes, en dessous
// du réel, et on garantit que le site reste utilisable même quand ils sont
// atteints (cache durable + repli local — jamais une erreur 502).
const AI_BUDGET_QUOTIDIEN = Number(process.env.AI_BUDGET_QUOTIDIEN) || 200;
// Modèles flash standard (quota Google ~20/j) : on reste bien en dessous.
const AI_BUDGET_PAR_MODELE = Number(process.env.AI_BUDGET_PAR_MODELE) || 15;
// Modèles flash-lite (quota Google ~1 500/j) : la marge est plus large.
const AI_BUDGET_PAR_MODELE_LITE = Number(process.env.AI_BUDGET_PAR_MODELE_LITE) || 150;
// Le diagnostic IA consomme lui aussi du quota : budget séparé et réduit.
const AI_BUDGET_SANTE = Number(process.env.AI_BUDGET_SANTE) || 12;
const AI_BUDGET_SANTE_PAR_MODELE = Number(process.env.AI_BUDGET_SANTE_PAR_MODELE) || 3;
// Illustrations : chaque image coûte cher et les modèles d'image ont un quota
// très serré. On plafonne séparément, sur une fenêtre courte.
const AI_BUDGET_IMAGES = Number(process.env.AI_BUDGET_IMAGES) || 6;
const AI_BUDGET_IMAGES_PAR_MODELE = Number(process.env.AI_BUDGET_IMAGES_PAR_MODELE) || 2;

const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const IMAGE_PROVIDER = String(process.env.IMAGE_PROVIDER || 'auto').toLowerCase();

const AI_BUDGET_IMAGES_CLOUDFLARE = Number(process.env.AI_BUDGET_IMAGES_CLOUDFLARE) || 6;
const AI_BUDGET_IMAGES_CLOUDFLARE_PAR_MODELE = Number(process.env.AI_BUDGET_IMAGES_CLOUDFLARE_PAR_MODELE) || 2;

// Un budget par clé API : chaque clé a son propre quota Google.
const budgetsIA = new Map();
function budgetPourCle(cle) {
  if (!budgetsIA.has(cle)) {
    budgetsIA.set(cle, new BudgetQuota({
      budgetTotal: AI_BUDGET_QUOTIDIEN,
      budgetParModele: AI_BUDGET_PAR_MODELE,
      budgetParModeleLite: AI_BUDGET_PAR_MODELE_LITE
    }));
  }
  return budgetsIA.get(cle);
}
const budgetIASante = new BudgetQuota({
  budgetTotal: AI_BUDGET_SANTE,
  budgetParModele: AI_BUDGET_SANTE_PAR_MODELE,
  budgetParModeleLite: AI_BUDGET_SANTE_PAR_MODELE
});
const budgetIAImages = new BudgetQuota({
  budgetTotal: AI_BUDGET_IMAGES,
  budgetParModele: AI_BUDGET_IMAGES_PAR_MODELE,
  budgetParModeleLite: AI_BUDGET_IMAGES_PAR_MODELE + 1,
  fenetreMs: 10 * 60 * 1000
});

const budgetImagesCloudflare = new BudgetQuota({
  budgetTotal: AI_BUDGET_IMAGES_CLOUDFLARE,
  budgetParModele: AI_BUDGET_IMAGES_CLOUDFLARE_PAR_MODELE,
  budgetParModeleLite: 0,
  fenetreMs: 10 * 60 * 1000
});

// ── Contre-compteur quotidien par utilisateur connecté (illustrations) ──
// Chaque utilisateur connecté peut demander 5 illustrations/noté par jour,
// remis à zéro à 00:00 UTC. Les abonnés payants ne sont pas soumis à ce
// contre-compteur (leur droit à l'illustration est illimité).
const ILLUSTRATIONS_QUOTIDIENNES_GRATUITES = 5;
const ILLUSTRATIONS_RESET_UTC_MS = 0; // 00:00:00 UTC = 0 ms depuis l'époch

/** Jour (UTC) d'une horloge donnée : 1970-01-01 = 0. */
function jourUtcMs(timestamp) {
  return Math.floor(timestamp / 86_400_000) * 86_400_000;
}

// Compteur : userId → { jour: ms-since-epoch, valeur: int }
const compteurIllustrationJour = new Map();

/** Reste d'illustrations gratuites pour l'utilisateur aujourd'hui (UTC). */
function illustrationsRestantes(userId) {
  if (!userId) return 0;
  const cle = String(userId);
  const maintenant = Date.now();
  const jour = jourUtcMs(maintenant);
  const entrée = compteurIllustrationJour.get(cle);
  if (!entrée || entrée.jour !== jour) {
    compteurIllustrationJour.set(cle, { jour, valeur: 0 });
    return ILLUSTRATIONS_QUOTIDIENNES_GRATUITES;
  }
  return Math.max(0, ILLUSTRATIONS_QUOTIDIENNES_GRATUITES - entrée.valeur);
}

/** Consomme une illustration pour aujourd'hui (appelé seulement si autorisé). */
function consommerIllustrationJour(userId) {
  if (!userId) return;
  const cle = String(userId);
  const maintenant = Date.now();
  const jour = jourUtcMs(maintenant);
  const entrée = compteurIllustrationJour.get(cle);
  if (!entrée || entrée.jour !== jour) {
    compteurIllustrationJour.set(cle, { jour, valeur: 1 });
    return;
  }
  entrée.valeur = Math.min(ILLUSTRATIONS_QUOTIDIENNES_GRATUITES, entrée.valeur + 1);
}

// Cache TTL court pour éviter de re-questionner la base à chaque illustration.
const ILLUSTRATION_ENTITLEMENT_TTL_MS = 30_000;
const illustrationEntitlementCache = new Map();

// Codes de vérification par email
// Un code à 6 chiffres est envoyé à l'adresse de l'administrateur.
// Le code (et la session vérifiée) est valable 15 minutes, en mémoire.
const VERIFICATION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const VERIFICATION_RENVOI_MIN_MS = 30 * 1000; // 30 s entre deux envois
const VERIFICATION_MAX_TENTATIVES = 5; // codes faux avant annulation du code
const verificationCodes = new Map(); // email -> { code, sentAt, expiresAt, verified, verifiedAt, tentatives }

function nettoyerCodesVerification() {
  const maintenant = Date.now();
  for (const [email, codeInfo] of verificationCodes) {
    const encoreValide = codeInfo.verified
      ? maintenant - codeInfo.verifiedAt <= VERIFICATION_TTL_MS
      : maintenant < codeInfo.expiresAt;
    if (!encoreValide) verificationCodes.delete(email);
  }
}

// Nettoyage toutes les 5 minutes
setInterval(nettoyerCodesVerification, 5 * 60 * 1000);

/** Vrai si l'administrateur a validé un code email récemment (session vérifiée). */
function verificationEmailValide(email) {
  const cle = String(email || '').trim().toLowerCase();
  const codeInfo = verificationCodes.get(cle);
  if (!codeInfo || !codeInfo.verified) return false;
  return Date.now() - codeInfo.verifiedAt <= VERIFICATION_TTL_MS;
}

/** Génère un code à 6 chiffres, le stocke et l'envoie par email à l'administrateur. */
async function envoyerCodeVerification(email) {
  const cle = String(email || '').trim().toLowerCase();
  if (!cle) return { ok: false, raison: 'email_absent' };
  const maintenant = Date.now();
  const existant = verificationCodes.get(cle);
  if (existant && !existant.verified && maintenant - (existant.sentAt || 0) < VERIFICATION_RENVOI_MIN_MS) {
    return {
      ok: false,
      raison: 'trop_rapide',
      attenteSecondes: Math.ceil((VERIFICATION_RENVOI_MIN_MS - (maintenant - existant.sentAt)) / 1000)
    };
  }
  // Générateur cryptographique : Math.random() est prédictible.
  const code = String(crypto.randomInt(100000, 1000000));
  verificationCodes.set(cle, {
    code,
    sentAt: maintenant,
    expiresAt: maintenant + VERIFICATION_TTL_MS,
    verified: false,
    verifiedAt: 0,
    tentatives: 0
  });
  const envoi = await sendVerificationCodeEmail({ to: cle, code })
    .catch((e) => ({ ok: false, error: (e && e.message) || 'erreur_envoi' }));
  if (!envoi || !envoi.ok) {
    // Ne laisse pas un code actif si l'email n'est pas parti.
    const actuel = verificationCodes.get(cle);
    if (actuel && actuel.code === code && !actuel.verified) verificationCodes.delete(cle);
    return { ok: false, raison: 'envoi_impossible', error: envoi && envoi.error };
  }
  return { ok: true };
}

/** Valide le code saisi. En cas de succès, marque la session admin comme vérifiée. */
function verifierCodeCode(email, codeSaisi) {
  const cle = String(email || '').trim().toLowerCase();
  const codeInfo = verificationCodes.get(cle);
  if (!codeInfo) return { ok: false, raison: 'code_introuve' };
  if (codeInfo.verified) return { ok: false, raison: 'deja_verifie' };
  if (Date.now() > codeInfo.expiresAt) {
    verificationCodes.delete(cle);
    return { ok: false, raison: 'code_expire' };
  }
  const saisi = String(codeSaisi || '').trim();
  if (!/^\d{6}$/.test(saisi)) return { ok: false, raison: 'code_invalide' };
  // Comparaison en temps constant (empreintes de taille fixe).
  const empreinte = (v) => crypto.createHash('sha256').update(String(v)).digest();
  if (!crypto.timingSafeEqual(empreinte(codeInfo.code), empreinte(saisi))) {
    const tentatives = Number(codeInfo.tentatives || 0) + 1;
    if (tentatives >= VERIFICATION_MAX_TENTATIVES) {
      // Trop de codes faux : le code est annulé, il faut en demander un autre.
      verificationCodes.delete(cle);
      return { ok: false, raison: 'trop_de_tentatives' };
    }
    codeInfo.tentatives = tentatives;
    return { ok: false, raison: 'code_invalide' };
  }
  verificationCodes.set(cle, {
    verified: true,
    verifiedAt: Date.now(),
    sentAt: codeInfo.sentAt,
    expiresAt: Date.now() + VERIFICATION_TTL_MS
  });
  return { ok: true };
}

/** Vrai si la requête vient d'un administrateur autorisé (vérification email à la place de MFA). */
async function estAdminConnecte(req) {
  const ent = await getEntitlements(req);
  return Boolean(ent && ent.isAdmin);
}

/** Vrai si l'utilisateur est connecté et (abonné payant OU admin OU sous le quota gratuit). */
async function illustrationAutorisee(req, userId) {
  if (!userId) return false;
  // Les administrateurs ont des illustrations illimitées et gratuites.
  if (await estAdminConnecte(req)) return true;
  const uid = String(userId);
  const cached = illustrationEntitlementCache.get(uid);
  if (cached && Date.now() - cached.at < ILLUSTRATION_ENTITLEMENT_TTL_MS) return cached.valeur;

  const estAbonné = await estAbonnePayant(userId);
  if (estAbonné) {
    illustrationEntitlementCache.set(uid, { at: Date.now(), valeur: true });
    return true;
  }
  // Utilisateur gratuit : ne pas mettre en cache le "oui" (le compteur change à chaque illustration).
  const reste = illustrationsRestantes(uid);
  return reste > 0;
}

/** Vrai si l'identité a un abonnement mensuel actif (à brancher sur la base). */
async function estAbonnePayant(userId) {
  // Abaque de démarrage : sans table d'abonnés en place, personne n'est abonné.
  // À remplacer par la lecture côté base quand la table d'abonnés existe.
  return false;
}

// ── Quotas et journaux d'illustration ──

async function logImage(req, quoted, detail) {
  const ts = new Date().toISOString().slice(11, 23);
  const uid = await userIdFromRequest(req);
  console.info(`[image ${ts}] ${quoted} — utilisateur=${uid || 'non-connecte'} — ${detail}`);
}

async function warnQuota(req, metric, detail, phase) {
  const ts = new Date().toISOString().slice(11, 23);
  const uid = await userIdFromRequest(req);
  console.warn(`[image ${ts}] [quota ${metric}] ${detail} — utilisateur=${uid || 'non-connecte'} — phase=${phase}`);
}

/** Identité de la requête, pour les journaux d'illustration (non produites en clair). */
async function userIdFromRequest(req) {
  try {
    const token = getBearerToken(req);
    if (!token) return null;
    if (process.env.REVSERV_TEST === '1') {
      const entry = illustrationTestTokens.get(token);
      if (entry) return entry.id;
    }
    const user = await payments.getUserFromToken(token);
    return user && user.id ? String(user.id) : null;
  } catch (_) {
    return null;
  }
}

// Cache durable sur disque : survit au redémarrage de l'instance, là où
// le cache mémoire est perdu à chaque redémarrage du plan gratuit Render.
const cacheDisque = new CacheDisque(process.env.AI_CACHE_DIR || path.join(__dirname, 'cache'), {
  ttlMs: (Number(process.env.AI_CACHE_TTL_JOURS) || 30) * 24 * 60 * 60 * 1000,
  maxFichiers: Number(process.env.AI_CACHE_MAX_FICHIERS) || 400
});

// Clés API disponibles : la seconde est utile en secours (quota ou clé révoquée).
const GEMINI_API_KEYS = [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2]
  .filter(key => key && key !== 'cle_api_gemini_reelle');

// Tokens réservés au test : ils sont les seuls à faire renvoyer un userId
// sans session Supabase réelle. N'existent que quand REVSERV_TEST=1.
const illustrationTestTokens = new Map();
function registerIllustrationTestUser(token, user) {
  if (process.env.REVSERV_TEST !== '1') throw new Error('Illustration test helpers: REVSERV_TEST=1 requis');
  illustrationTestTokens.set(String(token), { id: String(user.id), email: String(user.email || ''), name: String(user.name || '') });
}
function clearIllustrationTestUsers() {
  illustrationTestTokens.clear();
}

// ── Tuteurs IA : un généraliste, deux spécialistes ───────────────────
// Le chatbot ne répond plus avec une consigne unique : chaque tuteur a sa
// méthode pédagogique et son modèle de tête. Un modèle saturé (quota gratuit)
// fait basculer callGemini sur la chaîne de secours, donc un tuteur reste
// utile même quand son modèle dédié est épuisé.
const TUTEURS_IA = {
  sciences: {
    id: 'sciences',
    nom: 'Tuteur Sciences',
    matieres: 'Maths · Physique-Chimie · SVT',
    // Modèle rapide et large en quota ; GEMINI_MODEL_SCIENCES permet de
    // passer sur un Flash standard si le quota le permet (20 req/jour).
    modele: process.env.GEMINI_MODEL_SCIENCES || 'gemini-3.5-flash-lite',
    consigne: [
      'Tu es le tuteur SCIENCES de Revisy (mathématiques, physique-chimie, SVT, technologie).',
      'Méthode imposée : rappelle la propriété ou la formule du cours utilisée, pose les données avec leurs unités, écris la formule littérale avant tout calcul, puis le calcul détaillé, et termine par le résultat avec son unité et un contrôle de vraisemblance.',
      'Numérote les étapes, décris les schémas en texte et signale les erreurs classiques de l’élève.',
      'Si la question relève des lettres, des langues ou des sciences humaines, réponds brièvement et invite à utiliser le Tuteur Lettres.'
    ].join(' ')
  },
  general: {
    id: 'general',
    nom: 'Tuteur Revisy',
    matieres: 'Toutes matières',
    // Tuteur polyvalent : c'est lui qui prend les questions qui ne relèvent
    // ni des sciences ni des lettres (méthode de travail, orientation,
    // culture générale, question administrative sur le site).
    modele: process.env.GEMINI_MODEL_GENERAL || GEMINI_MODEL,
    consigne: [
      'Tu es le tuteur GÉNÉRALISTE de Revisy : tu réponds clairement et efficacement à tout type de question d’un apprenant, quelle que soit la matière ou la nature de la demande.',
      'Méthode imposée : reformule la question en une phrase, donne la réponse directe en premier, puis l’explication courte (3 à 6 points numérotés, du plus important au plus fin), un exemple concret adapté au pays de l’élève, et une phrase de conclusion actionnable (ce qu’il doit retenir ou faire ensuite).',
      'Sois précis et sourcé quand un fait est daté, chiffré ou réglementaire ; si l’information peut avoir changé, dis-le. N’invente jamais une donnée.',
      'Si la question demande un calcul détaillé, une dissertation ou un commentaire de texte, réponds à l’essentiel puis invite à utiliser le Tuteur Sciences ou le Tuteur Lettres.'
    ].join(' ')
  },
  lettres: {
    id: 'lettres',
    nom: 'Tuteur Lettres',
    matieres: 'Français · Philosophie · Histoire',
    modele: process.env.GEMINI_MODEL_LETTRES || 'gemini-3.1-flash-lite',
    consigne: [
      'Tu es le tuteur LETTRES et SCIENCES HUMAINES de Revisy (français, philosophie, histoire-géographie, anglais, économie, comptabilité).',
      'Méthode imposée : selon la demande, propose une problématique et un plan (introduction, deux ou trois parties, conclusion), des arguments illustrés par des exemples ou des citations exactes, et la méthode de l’exercice (dissertation, commentaire, étude de document, sujet d’invention).',
      'En histoire, date les faits et distingue causes, acteurs et conséquences. En langue, donne la règle, un exemple correct et le piège à éviter.',
      'Si la question relève des sciences exactes, réponds brièvement et invite à utiliser le Tuteur Sciences.'
    ].join(' ')
  }
};

const MOTS_TUTEUR_SCIENCES = ['math', 'maths', 'physique', 'chimie', 'svt', 'biologie', 'geometrie', 'thales', 'pythagore', 'derivee', 'integrale', 'fonction', 'equation', 'vecteur', 'probabilite', 'statistique', 'mecanique', 'electricite', 'atome', 'molecule', 'cellule', 'genetique', 'photosynthese', 'energie', 'force', 'masse', 'vitesse', 'technologie'];
const MOTS_TUTEUR_LETTRES = ['francais', 'litterature', 'philosophie', 'philo', 'dissertation', 'commentaire', 'poeme', 'poesie', 'roman', 'theatre', 'argumentation', 'histoire', 'geographie', 'colonisation', 'revolution', 'anglais', 'english', 'economie', 'comptabilite', 'droit', 'auteur', 'citation'];

function normaliserPourTuteur(texte) {
  return ' ' + String(texte || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ') + ' ';
}

/** Choisit le tuteur le plus pertinent d'après la question (généraliste si aucun mot-clé). */
function tuteurDetecte(prompt, niveau) {
  const texte = normaliserPourTuteur(prompt) + normaliserPourTuteur(niveau);
  const compte = mots => mots.reduce((n, mot) => n + (texte.includes(mot) ? 1 : 0), 0);
  const sciences = compte(MOTS_TUTEUR_SCIENCES);
  const lettres = compte(MOTS_TUTEUR_LETTRES);
  // Aucun mot-clé reconnu : le tuteur généraliste répond, plutôt que de
  // forcer une spécialité au hasard.
  if (!sciences && !lettres) return TUTEURS_IA.general;
  return lettres > sciences ? TUTEURS_IA.lettres : TUTEURS_IA.sciences;
}

function tuteurDemande(valeur, prompt, niveau) {
  return TUTEURS_IA[String(valeur || '').toLowerCase()] || tuteurDetecte(prompt, niveau);
}

// Quand Google signale une clé invalide, onarrête de marteler l'API pendant un moment
// et on répond tout de suite avec un message clair au lieu d'une fausse "panne".
let aiKeyBlockedUntil = 0;
const AI_KEY_BLOCK_MS = 10 * 60 * 1000;

function isAiKeyBlocked() {
  return Date.now() < aiKeyBlockedUntil;
}

function isInvalidKeyError(status, data) {
  if (![400, 401, 403].includes(status)) return false;
  const message = String((data && data.error && data.error.message) || '').toLowerCase();
  // 400 = clé refusée, 401 = clé tronquée ou absente ("invalid authentication credentials"),
  // 403 = clé sans accès à l'API. 403 "high demand" n'existe pas : Gemini renvoie 503 pour ça.
  return message.includes('api key')
    || message.includes('authentication')
    || message.includes('credential')
    || message.includes('permission')
    || message.includes('unauthorized')
    || message.includes('api has not been used');
}

// Appelle Gemini avec timeout par appel, retry court et bascule sur le modèle de secours.
// Retourne { ok, status, data, model, invalidKey }.
const GEMINI_TIMEOUT_CHAT_MS = Number(process.env.GEMINI_TIMEOUT_CHAT_MS) || 25000;
const GEMINI_TIMEOUT_COURSE_MS = Number(process.env.GEMINI_TIMEOUT_COURSE_MS) || 110000;

async function callGemini(requestBody, timeoutMs = GEMINI_TIMEOUT_CHAT_MS, totalBudgetMs = timeoutMs * 2, options = {}) {
  // Le modèle du tuteur demandé passe en premier, puis le modèle principal et
  // la chaîne de secours (dédupliqués).
  const plans = Array.from(new Set([options.model, GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS].filter(Boolean)))
    .map(model => ({ model, attempts: 1 }));

  let lastStatus = 0;
  let lastData = null;
  let invalidKey = false;
  let invalidKeyCount = 0;
  // Budget global : sans lui, une saturation totale de Google enchainerait
  // 5 modèles à 110 s chacun (jusqu'à 9 minutes d'attente côté élève).
  const startedAt = Date.now();
  // Quota : on ne sort jamais plus de requêtes que le budget du jour.
  const budget = options.budget || null;
  let budgetCourant = budget;
  let requetesTentees = 0;
  let quotaBloque = false;

  for (const apiKey of GEMINI_API_KEYS) {
    invalidKey = false;
    const budgetCle = budgetCourant || budgetPourCle(apiKey);
    budgetCourant = budgetCle;
    for (let p = 0; p < plans.length && !invalidKey; p++) {
      if (Date.now() - startedAt > totalBudgetMs) {
        console.error(`Gemini: budget de ${Math.round(totalBudgetMs / 1000)} s épuisé, abandon`);
        return { ok: false, status: lastStatus, data: lastData || { error: { code: 0, message: 'Service IA indisponible (trop lent)' } }, invalidKey };
      }
      const { model, attempts } = plans[p];

      // Quota épuisé pour ce modèle : on ne tente même pas l'appel HTTP.
      const autorisation = budgetCle.autorise(model);
      if (!autorisation.ok) {
        quotaBloque = true;
        console.warn(`Gemini: ${autorisation.raison} — modèle ${model} ignoré (plus d'appel envoyé)`);
        continue;
      }
      requetesTentees++;

    for (let attempt = 0; attempt < attempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
            signal: controller.signal
          }
        );

        const data = await response.json();
        if (response.ok && data.candidates && data.candidates[0]) {
          return { ok: true, status: response.status, data, model };
        }

        lastStatus = response.status;
        lastData = data;
        // Clé refusée par Google : inutile d'essayer les autres modèles
        if (isInvalidKeyError(response.status, data)) {
          invalidKey = true;
          invalidKeyCount++;
          if (invalidKeyCount >= GEMINI_API_KEYS.length) {
            aiKeyBlockedUntil = Date.now() + AI_KEY_BLOCK_MS;
            console.error(`Gemini: toutes les clés API refusées (${response.status}) — accès IA suspendu ${AI_KEY_BLOCK_MS / 60000} min`);
          } else {
            console.error(`Gemini: clé API refusée (${response.status}) — bascule sur la clé de secours`);
          }
          break;
        }
        // 4xx autre que 429 = requête invalide : inutile de réessayer
        const errorCode = data && data.error ? data.error.code : 0;
        if (response.status >= 400 && response.status < 500 && errorCode !== 429) {
          break;
        }
        // 429 = quota par minute atteint : on patiente avant le nouvel essai
        if (errorCode === 429 || response.status === 429) {
          const retryAfter = Number(response.headers.get('retry-after')) || 5;
          await new Promise(resolve => setTimeout(resolve, Math.min(retryAfter, 10) * 1000));
        }
      } catch (error) {
        lastStatus = 0;
        lastData = { error: { code: 0, message: error.message } };
        console.error(`Gemini ${model} : ${error.message}`);
      } finally {
        clearTimeout(timer);
      }

      if (attempt < attempts - 1) {
        await new Promise(resolve => setTimeout(resolve, 800));
      }
    }
      if (!invalidKey && p < plans.length - 1) {
        console.error(`Gemini: modèle ${model} indisponible, bascule sur le suivant`);
      }
    }
  }

  // Quota atteint avant tout appel : on le dit explicitement pour que
  // l'appelant bascule sur le cache durable ou le contenu local.
  if (quotaBloque && !requetesTentees) {
    return {
      ok: false,
      status: 429,
      data: { error: { code: 429, message: 'Quota IA épuisé pour aujourd\'hui' } },
      invalidKey: false,
      quotaExhausted: true,
      retryDansSecondes: budgetCourant.retryDansSecondes()
    };
  }

  return {
    ok: false,
    status: lastStatus,
    data: lastData,
    invalidKey: invalidKeyCount > 0 && invalidKeyCount >= GEMINI_API_KEYS.length
  };
}

/**
 * Demande une image pédagogique au modèle d'illustration.
 *
 * Les modèles d'image ne partagent pas le quota du chat : budget et chaîne de
 * modèles séparés (GEMINI_MODEL_IMAGE puis GEMINI_IMAGE_FALLBACK_MODELS).
 * Aucun repli sur un modèle de texte ici : l'appelant décide (schéma SVG).
 *
 * @returns {Promise<{ok:boolean, image?:{mimeType:string,data:string}, text?:string, model?:string, status?:number, invalidKey?:boolean, quotaExhausted?:boolean}>}
 */
async function callGeminiImage(requestBody, timeoutMs = 60000) {
  const plans = Array.from(new Set([GEMINI_MODEL_IMAGE, ...GEMINI_IMAGE_FALLBACK_MODELS].filter(Boolean)));
  let lastStatus = 0;
  let lastData = null;
  let invalidKeyCount = 0;
  let quotaBloque = true;
  let tentatives = 0;

  for (const apiKey of GEMINI_API_KEYS) {
    let cleRefusee = false;
    for (const model of plans) {
      const autorisation = budgetIAImages.autorise(model);
      if (!autorisation.ok) {
        console.warn(`Gemini image: ${autorisation.raison} — modèle ${model} ignoré`);
        continue;
      }
      quotaBloque = false;
      tentatives++;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
            signal: controller.signal
          }
        );
        const data = await response.json();
        if (response.ok && data.candidates && data.candidates[0]) {
          const parts = data.candidates[0].content?.parts || [];
          const imagePart = parts.find(p => p && p.inlineData && /^image\//.test(String(p.inlineData.mimeType || '')));
          const texte = parts.filter(p => p && p.text && !p.thought).map(p => p.text).join(' ').trim();
          if (imagePart) {
            return {
              ok: true,
              image: { mimeType: imagePart.inlineData.mimeType, data: imagePart.inlineData.data },
              text: texte,
              model
            };
          }
          // Réponse texte seule : ce modèle ne produit pas d'image ici.
          lastStatus = response.status;
          lastData = data;
          continue;
        }

        lastStatus = response.status;
        lastData = data;
        if (isInvalidKeyError(response.status, data)) {
          cleRefusee = true;
          invalidKeyCount++;
          break;
        }
      } catch (error) {
        lastStatus = 0;
        lastData = { error: { code: 0, message: error.message } };
        console.error(`Gemini image ${model} : ${error.message}`);
      } finally {
        clearTimeout(timer);
      }
    }
    if (cleRefusee) {
      if (invalidKeyCount >= GEMINI_API_KEYS.length) {
        aiKeyBlockedUntil = Date.now() + AI_KEY_BLOCK_MS;
        console.error(`Gemini image: toutes les clés API refusées (${lastStatus}) — accès IA suspendu ${AI_KEY_BLOCK_MS / 60000} min`);
      }
      continue;
    }
  }

  return {
    ok: false,
    status: lastStatus,
    data: lastData,
    invalidKey: invalidKeyCount > 0 && invalidKeyCount >= GEMINI_API_KEYS.length,
    quotaExhausted: quotaBloque && !tentatives
  };
}

/**
 * Isole un SVG valide dans une réponse de modèle (souvent entourée de ```).
 * Le SVG est ensuite affiché dans une <img> : les scripts y sont inertes,
 * mais on retire tout de même scripts, cadres et références externes.
 */
function extraireSvg(texte) {
  const source = String(texte || '');
  const debut = source.indexOf('<svg');
  const fin = source.lastIndexOf('</svg>');
  if (debut < 0 || fin < debut) return '';
  return source
    .slice(debut, fin + 6)
    .replace(/<\s*(script|foreignObject|iframe|object|embed|use)[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed|image|use)\b[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|xlink:href)\s*=\s*("[^"]*"|'[^']*')/gi, '');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function loadLocalEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    value = value.replace(/\s+[;#].*$/, '').trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readRawBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let ended = false;
    req.on('data', chunk => {
      if (ended) return;
      size += chunk.length;
      if (size > maxBytes) {
        ended = true;
        const err = new Error('Payload trop volumineux');
        err.statusCode = 413;
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        // Drainer la requête pour permettre l'envoi d'une réponse 413 propre.
        try { req.resume(); } catch (_) {}
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!ended) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', (e) => { if (!ended) reject(e); });
  });
}

function parseJsonBody(raw) {
  if (!raw) return {};
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const err = new SyntaxError('Corps JSON invalide');
    err.statusCode = 400;
    err.code = 'INVALID_JSON';
    throw err;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new SyntaxError('Le corps de la requête doit être un objet JSON');
    err.statusCode = 400;
    err.code = 'INVALID_JSON_BODY';
    throw err;
  }
  return parsed;
}

async function readJsonBody(req, maxBytes) {
  return parseJsonBody(await readRawBody(req, maxBytes || 64 * 1024));
}

function cleanText(value, max = 80) {
  return String(value || '').replace(/[<>]/g, '').trim().slice(0, max);
}

function slugify(value) {
  return cleanText(value, 120)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'cours';
}

function cleanQuizOption(value) {
  return cleanText(value, 220)
    .replace(/\s*\((?:correct|bonne réponse|réponse correcte)\)\s*/gi, '')
    .replace(/\s*-\s*(?:correct|bonne réponse|réponse correcte)\s*$/gi, '')
    // Artefacts de réponse du modèle (« FileResource », « Thought »…)
    .replace(/^(?:FileResource|Thought|None|null|undefined|NaN)$/i, '')
    .trim();
}

/**
 * Neutralise les séquences d'échappement invalides d'un JSON généré par IA.
 * Le modèle glisse parfois du LaTeX brut dans les chaînes
 * ( \underbrace{...}, \(, \%, \text{...} ) : « \u » suivi de lettres
 * est un échappement Unicode invalide et fait échouer le parsing.
 * On retire la barre oblique, on garde le caractère.
 */
function assainirEscapesJson(texte) {
  const src = String(texte || '');
  const out = [];
  let inString = false;
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    if (!inString) {
      if (ch === '"') inString = true;
      out.push(ch);
      i++;
      continue;
    }

    if (ch === '"') { inString = false; out.push(ch); i++; continue; }

    if (ch === '\\') {
      const next = src[i + 1];
      if (next === undefined) { i++; continue; }
      if (next === 'u') {
        const hex = src.slice(i + 2, i + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) {
          out.push('\\u' + hex);
          i += 6;
        } else {
          out.push('u');
          i += 2;
        }
        continue;
      }
      if ('"\\/bfnrt'.indexOf(next) !== -1) {
        out.push('\\' + next);
        i += 2;
        continue;
      }
      out.push(next);
      i += 2;
      continue;
    }

    // Caractère de contrôle brut dans une chaîne : invalide en JSON
    if (ch.charCodeAt(0) < 0x20) { out.push(' '); i++; continue; }

    out.push(ch);
    i++;
  }

  return out.join('');
}

function repairJson(text) {
  // Répare les JSON tronqués ou malformés par le modèle (virgules en fin, guillemets non fermés)
  const cleaned = assainirEscapesJson(String(text || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim());

  const start = cleaned.indexOf('{');
  const raw = start !== -1 ? cleaned.slice(start) : cleaned;

  let candidate = raw.replace(/\}\s*\.\.\.\s*$/, '}');
  // Combles les virgules manquantes entre deux objets/chaînes d'un tableau
  candidate = candidate.replace(/\}\s*\{/g, '},{').replace(/\}\s*"/g, '},"');
  // Supprime les virgules orphelines avant un accolades/crochets fermants
  candidate = candidate.replace(/,\s*([}\]])/g, '$1');
  // Referme les structures restées ouvertes
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < candidate.length; i++) {
    const ch = candidate[i];
    if (escaped) { escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{' || ch === '[') stack.push(ch);
    else if (ch === '}' || ch === ']') stack.pop();
  }
  if (inString) candidate += '"';
  for (let i = stack.length - 1; i >= 0; i--) {
    candidate += stack[i] === '{' ? '}' : ']';
  }
  return candidate;
}

function extractJson(text) {
  const cleaned = assainirEscapesJson(String(text || '').trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim());
  try {
    return JSON.parse(cleaned);
  } catch (error) {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch (innerError) {
        return JSON.parse(repairJson(cleaned));
      }
    }
    return JSON.parse(repairJson(cleaned));
  }
}

/**
 * Analyse la structure du programme saisie par l'admin.
 * Format accepté (libre) :
 *   SA 1 : Titre de la partie
 *     1. Premier chapitre
 *     2. Deuxième chapitre
 *   SA 2 : Autre partie
 *     1. Chapitre
 * Un simple titre par ligne est aussi accepté : les chapitres sont alors
 * regroupés par deux en situations d'apprentissage numérotées automatiquement.
 * Retourne [{ sa, num, titre, chapitres: [] }]
 */
function parseProgramParts(text) {
  const parts = [];
  const lines = String(text || '').split(/\r?\n/);
  let current = null;
  let sawExplicitSa = false;

  const pushPart = part => {
    part.chapitres = part.chapitres.filter(Boolean);
    if (part.titre || part.chapitres.length) parts.push(part);
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    const saMatch = line.match(/^(?:sa\s*|situation\s*d['’]?\s*apprentissage\s*)(\d+)\s*[:.\-–—]\s*(.*)$/i);
    if (saMatch) {
      if (current) pushPart(current);
      const num = parseInt(saMatch[1], 10);
      current = { sa: `SA ${num}`, num, titre: saMatch[2].trim(), chapitres: [] };
      sawExplicitSa = true;
      continue;
    }

    const numMatch = line.match(/^(\d+)\s*[).\-–—]\s*(.+)$/);
    const bulletMatch = line.match(/^[-*•]\s*(.+)$/);
    const chapterTitle = numMatch ? numMatch[2].trim() : (bulletMatch ? bulletMatch[1].trim() : line);

    if (!current) {
      current = { sa: '', num: 0, titre: '', chapitres: [] };
    }
    current.chapitres.push(chapterTitle);
  }
  if (current) pushPart(current);

  // Aucune SA explicite : on regroupe les chapitres par deux en SA numérotées
  if (!sawExplicitSa && parts.length) {
    const regrouped = [];
    let buffer = [];
    let saNum = 1;
    const flush = () => {
      if (!buffer.length) return;
      regrouped.push({
        sa: `SA ${saNum}`,
        num: saNum,
        titre: '',
        chapitres: buffer.slice()
      });
      buffer = [];
      saNum++;
    };
    for (const part of parts) {
      for (const chapitre of part.chapitres) {
        buffer.push(chapitre);
        if (buffer.length === 2) flush();
      }
    }
    flush();
    return regrouped;
  }

  // Numérotation SA continue même si l'admin a sauté des numéros
  let autoNum = 0;
  for (const part of parts) {
    autoNum++;
    if (!part.num) part.num = autoNum;
    part.sa = part.sa || `SA ${part.num}`;
  }
  return parts;
}

/**
 * Transforme une structure de programme en liste de titres de chapitres,
 * en conservant l'ordre et la numérotation SA / chapitre.
 */
function programPartsToChapters(parts) {
  const chapters = [];
  let num = 0;
  for (const part of parts) {
    const saLabel = part.sa || `SA ${part.num}`;
    for (const titre of part.chapitres || []) {
      num++;
      chapters.push({ num, sa: saLabel, titre });
    }
  }
  return chapters;
}

function normalizeChapters(chapitres, niveau, subjectName, serie = null) {
  const basePrice = niveau === 'brevet' ? 100 : 150;
  const FREE_CHAPTER_COUNT = 3; // les 3 premiers chapitres sont gratuits
  return (Array.isArray(chapitres) ? chapitres : []).map((chapter, index) => {
    const title = cleanText(chapter.title || `Chapitre ${index + 1} — ${subjectName}`, 180);
    // Reprend la situation d'apprentissage du titre ("SA 2 : ...") ou du champ dédié
    const saFromTitle = title.match(/^(SA\s*\d+)\s*[:.\-–—]/i);
    const sa = cleanText(chapter.sa || (saFromTitle ? saFromTitle[1] : ''), 20).toUpperCase();
    const exercice = chapter.exercice || {};
    const type = exercice.type === 'vf' ? 'vf' : 'qcm';
    const options = Array.isArray(exercice.options) && exercice.options.length >= 2
      ? exercice.options.slice(0, 4).map(cleanQuizOption)
      : [
          'a) Je ne sais pas',
          'b) Je sais appliquer la méthode',
          'c) Je récite sans comprendre',
          'd) Je saute les exercices'
        ];

    const isFree = index < FREE_CHAPTER_COUNT;
    return {
      id: `${niveau}_${slugify(subjectName)}_gemini_${index + 1}_${slugify(title)}`,
      num: index + 1,
      sa: sa || null,
      title,
      // Niveau et matière : le front en a besoin pour filtrer (tableaux de bord,
      // recherche, génération des exercices du chapitre).
      niveau,
      subject: subjectName,
      // Le Brevet (3ème) est commun : pas de série.
      serie: niveau === 'brevet' ? null : (serie || null),
      isFree,
      price: isFree ? 0 : basePrice,
      cours: cleanText(chapter.cours, 6000) || `Cours de ${subjectName} à compléter.`,
      exemple: {
        titre: cleanText(chapter.exemple && chapter.exemple.titre || 'Exemple guidé', 120),
        enonce: cleanText(chapter.exemple && chapter.exemple.enonce || 'Énoncé type examen.', 1000),
        solution: cleanText(chapter.exemple && chapter.exemple.solution || 'Correction détaillée.', 1800)
      },
      exercice: {
        consigne: cleanText(exercice.consigne || 'Exercice d’application', 160),
        question: cleanText(exercice.question || 'Quelle réponse est correcte ?', 1000),
        type,
        options,
        correctOption: cleanText(exercice.correctOption || (type === 'vf' ? 'vrai' : 'b'), 10).toLowerCase(),
        explication: cleanText(exercice.explication || 'Explication de la réponse.', 1200)
      }
    };
  });
}

function timingSafeCompare(a, b) {
  const left = Buffer.from(String(a || ''), 'utf8');
  const right = Buffer.from(String(b || ''), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function getFedapaySignature(req) {
  const headerNames = ['x-fedapay-signature', 'fedapay-signature', 'x-signature', 'signature'];
  for (const name of headerNames) {
    const value = req.headers[name];
    if (value) return String(value);
  }
  return '';
}

const IS_PRODUCTION = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);
const WEBHOOK_TOLERANCE_S = 300;

function verifyFedapaySignature(req, rawBody) {
  const secret = process.env.FEDAPAY_WEBHOOK_SECRET;
  if (!secret) {
    return IS_PRODUCTION
      ? { ok: false, reason: 'secret-not-configured' }
      : { ok: true, reason: 'secret-not-configured-dev' };
  }

  const received = getFedapaySignature(req);
  if (!received) return { ok: false, reason: 'missing-signature' };

  // Format FedaPay : "t=<timestamp>,s=<hmac sha256 de `${t}.${corps}`>"
  const parts = Object.fromEntries(
    received.split(',').map(part => part.trim().split('=')).filter(pair => pair.length === 2)
  );
  if (parts.t && parts.s) {
    const timestamp = Number(parts.t);
    if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > WEBHOOK_TOLERANCE_S) {
      return { ok: false, reason: 'timestamp-out-of-tolerance' };
    }
    const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
    return { ok: timingSafeCompare(parts.s, expected), reason: 'checked' };
  }

  const hmac = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const candidates = [received, received.replace(/^sha256=/i, '')];
  const v1 = received.match(/v1=([a-f0-9]+)/i);
  if (v1) candidates.push(v1[1]);

  return { ok: candidates.some(candidate => timingSafeCompare(candidate, hmac)), reason: 'checked' };
}

function extractFedapayPayment(payload) {
  const entity = payload.entity || payload.data || payload.transaction || payload;
  const customer = entity.customer || payload.customer || {};
  const status = String(entity.status || entity.transaction_status || payload.status || payload.name || '').toLowerCase();
  const approved = status.includes('approved') || status.includes('completed') || status.includes('success') || status.includes('transaction.approved');

  return {
    approved,
    event: payload.name || payload.event || payload.type || status || 'fedapay.webhook',
    id: entity.id || entity.transaction_id || '',
    reference: entity.reference || entity.id || entity.transaction_id || payload.id || '',
    amount: entity.amount || entity.amount_transferred || entity.total || 0,
    currency: entity.currency || process.env.FEDAPAY_CURRENCY || 'XOF',
    description: entity.description || entity.reason || payload.description || 'Paiement Revisy',
    customerName: [customer.firstname, customer.lastname, customer.name].filter(Boolean).join(' ') || customer.full_name || '',
    customerEmail: customer.email || entity.email || '',
    customerPhone: customer.phone_number || customer.phone || entity.phone || ''
  };
}

function buildPaymentAlert(payment) {
  return [
    'Paiement Revisy reçu',
    `Montant: ${payment.amount} ${payment.currency}`,
    `Référence: ${payment.reference || 'N/A'}`,
    `Client: ${payment.customerName || payment.customerEmail || payment.customerPhone || 'N/A'}`,
    `Description: ${payment.description}`
  ].join('\n');
}

async function sendOwnerAlerts(payment) {
  const message = buildPaymentAlert(payment);

  if (process.env.OWNER_ALERT_WEBHOOK_URL) {
    await fetchDelai(process.env.OWNER_ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: message, payment })
    });
  }

  if (process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY) {
    const url = new URL('https://api.callmebot.com/whatsapp.php');
    url.searchParams.set('phone', process.env.CALLMEBOT_PHONE);
    url.searchParams.set('apikey', process.env.CALLMEBOT_APIKEY);
    url.searchParams.set('text', message);
    await fetchDelai(url);
  }
}

async function handleFedapayWebhook(req, res) {
  let rawBody;
  let payload;
  try {
    rawBody = await readRawBody(req, 128 * 1024);
    payload = parseJsonBody(rawBody);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'Webhook JSON invalide' });
    return;
  }

  const signature = verifyFedapaySignature(req, rawBody);
  if (!signature.ok) {
    if (signature.reason === 'secret-not-configured') {
      console.error('Webhook FedaPay refusé : FEDAPAY_WEBHOOK_SECRET non configurée');
    }
    sendJson(res, 401, { success: false, error: 'Signature webhook invalide' });
    return;
  }

  const payment = extractFedapayPayment(payload);
  if (payment.approved) {
    try {
      await sendOwnerAlerts(payment);
    } catch (error) {
      console.error('Alerte paiement non envoyée:', error.message);
    }
    await unlockFromWebhook(payment.id);
  }

  sendJson(res, 200, { success: true, received: true });
}

/**
 * Déblocage par webhook : couvre l'élève qui ferme l'onglet après avoir payé.
 * Seules les transactions créées par le serveur portent user_id / kind / niveau.
 */
async function unlockFromWebhook(transactionId) {
  if (!transactionId) return;
  try {
    const check = await payments.verifyTransaction(String(transactionId));
    const meta = (check && check.metadata) || {};
    if (!check.ok || !meta.user_id || !meta.kind) return;
    const kind = ['subscription', 'epreuve'].includes(meta.kind) ? meta.kind : 'chapter';
    const niveau = ['bac', 'brevet'].includes(meta.niveau) ? meta.niveau : 'bac';
    const result = await applyVerifiedPayment({
      user: { id: String(meta.user_id), email: '' },
      transactionId: String(transactionId),
      kind,
      niveau,
      // Pour une épreuve, l'identifiant transporté est celui de l'épreuve.
      chapterId: kind === 'chapter'
        ? cleanText(meta.chapter_id, 160)
        : (kind === 'epreuve' ? cleanText(meta.epreuve_id, 160) : ''),
      title: '',
      subject: '',
      phone: '',
      ctx: null
    });
    if (result.status !== 200) {
      console.warn('Webhook : déblocage non appliqué', transactionId, result.payload.error);
    }
  } catch (error) {
    console.error('Webhook : déblocage impossible', error.message);
  }
}

/**
 * URL de retour après paiement.
 *
 * Elle DOIT appartenir au site : une valeur mal configurée (ou une
 * variable d'environnement compromise) enverrait l'élève vers une page
 * tierce après qu'il a payé. Une URL extérieure est donc ignorée, et le
 * retour se fait sur l'adresse du site.
 */
function urlRetourPaiement() {
  const propres = [
    process.env.APP_BASE_URL_FRONT,
    process.env.APP_BASE_URL,
    SITE_URL
  ].filter(Boolean);

  const estPropre = url => propres.some(p => {
    try { return new URL(p).host.toLowerCase() === new URL(url).host.toLowerCase(); }
    catch (_) { return false; }
  });

  const candidats = [process.env.FEDAPAY_CALLBACK_URL, ...propres];
  for (const candidat of candidats) {
    if (!candidat) continue;
    try {
      const url = new URL(candidat);
      if (url.protocol !== 'https:') {
        console.warn('[PAYMENT] URL de retour ignorée (pas en HTTPS) :', candidat);
        continue;
      }
      if (!estPropre(url.href)) {
        console.warn('[PAYMENT] URL de retour ignorée (hors site) :', url.host);
        continue;
      }
      return `${url.origin}/`;
    } catch (_) { /* URL invalide : on passe à la suivante */ }
  }
  return '';
}

/**
 * Création d'une transaction FedaPay côté serveur.
 * Le montant est calculé par le serveur : le navigateur ne peut pas l'imposer.
 */
async function handleCreateTransaction(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const token = getBearerToken(req);
  const user = await payments.getUserFromToken(token);
  if (!user) {
    sendJson(res, 401, { success: false, error: 'Connexion requise pour payer' });
    return;
  }

  // Validation de l'email
  if (!validateEmail(user.email)) {
    sendJson(res, 400, { success: false, error: 'Email invalide' });
    return;
  }

  const kind = ['subscription', 'epreuve'].includes(body.kind) ? body.kind : 'chapter';
  const niveau = sanitizeString(body.niveau || 'bac', 10).toLowerCase();
  if (!validateNiveau(niveau)) {
    sendJson(res, 400, { success: false, error: 'Niveau invalide' });
    return;
  }

  const chapterId = kind === 'chapter' ? sanitizeString(body.chapterId, 160) : '';
  if (kind === 'chapter' && !chapterId) {
    sendJson(res, 400, { success: false, error: 'Chapitre manquant' });
    return;
  }
  // Pour une épreuve, l'identifiant de l'épreuve remplace celui du chapitre.
  const epreuveId = kind === 'epreuve' ? sanitizeString(body.epreuveId || body.chapterId, 160) : '';
  if (kind === 'epreuve' && !validateUuid(epreuveId)) {
    sendJson(res, 400, { success: false, error: 'Épreuve invalide' });
    return;
  }

  // Validation du numéro de téléphone
  const phone = sanitizeString(body.phone || '', 20);
  if (phone && !validatePhoneNumber(phone)) {
    sendJson(res, 400, { success: false, error: 'Numéro de téléphone invalide' });
    return;
  }

  const ctx = contextFromRequest(req, body);
  const expected = await payments.resolveExpectedAmount(
    kind,
    niveau,
    kind === 'epreuve' ? epreuveId : chapterId,
    body.amount,
    sanitizeString(body.title, 180),
    ctx
  );
  if (!expected.amount || expected.amount <= 0) {
    sendJson(res, 400, { success: false, error: 'Montant invalide' });
    return;
  }

  const description = kind === 'subscription'
    ? `Revisy - Abonnement mensuel ${niveau === 'brevet' ? 'Brevet' : 'BAC'}`
    : (kind === 'epreuve'
      ? `Revisy - Corrigé ${sanitizeString(body.title, 90) || epreuveId}`
      : `Revisy - Cours ${chapterId}`);

  const fullName = sanitizeString(user.name || '', 100);
  const callbackUrl = urlRetourPaiement();
  const created = await payments.createTransaction({
    amount: expected.amount,
    description,
    callbackUrl: callbackUrl,
    customer: {
      email: user.email,
      firstname: fullName.split(' ')[0] || 'Eleve',
      lastname: fullName.split(' ').slice(1).join(' ') || 'Revisy',
      phone: phone,
      country: 'bj'
    },
    metadata: {
      kind,
      niveau,
      chapter_id: chapterId,
      epreuve_id: kind === 'epreuve' ? epreuveId : '',
      user_id: user.id
    }
  });

  if (!created.ok) {
    console.error('[PAYMENT] Create transaction failed:', user.id, kind, niveau, chapterId, created.status, created.error);
    sendJson(res, 502, { success: false, error: 'Initialisation du paiement impossible' });
    return;
  }

  console.log('[PAYMENT] Transaction created:', user.id, kind, niveau, chapterId, created.id, expected.amount);

  sendJson(res, 200, {
    success: true,
    amount: expected.amount,
    transactionId: created.id,
    paymentUrl: created.url,
    kind,
    niveau,
    chapterId,
    epreuveId: kind === 'epreuve' ? epreuveId : ''
  });
}

/**
 * Vérification d'un paiement et déblocage côté serveur.
 * C'est le seul chemin qui autorise l'accès à un cours payant.
 */
async function handleVerifyPayment(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const token = getBearerToken(req);
  const user = await payments.getUserFromToken(token);
  if (!user) {
    sendJson(res, 401, { success: false, error: 'Connexion requise' });
    return;
  }

  const transactionId = sanitizeString(body.transactionId, 120);
  const kind = ['subscription', 'epreuve'].includes(body.kind) ? body.kind : 'chapter';
  const niveau = sanitizeString(body.niveau || 'bac', 10).toLowerCase();
  const chapterId = kind === 'chapter' ? sanitizeString(body.chapterId, 160) : '';
  const epreuveId = kind === 'epreuve' ? sanitizeString(body.epreuveId || body.chapterId, 160) : '';

  if (!transactionId || !validateTransactionId(transactionId)) {
    sendJson(res, 400, { success: false, error: 'Référence de transaction invalide' });
    return;
  }
  if (!validateNiveau(niveau)) {
    sendJson(res, 400, { success: false, error: 'Niveau invalide' });
    return;
  }
  if (kind === 'chapter' && !chapterId) {
    sendJson(res, 400, { success: false, error: 'Chapitre manquant' });
    return;
  }
  if (kind === 'epreuve' && !validateUuid(epreuveId)) {
    sendJson(res, 400, { success: false, error: 'Épreuve invalide' });
    return;
  }

  const result = await applyVerifiedPayment({
    user,
    transactionId,
    kind,
    niveau,
    // Pour une épreuve, l'identifiant transporté est celui de l'épreuve.
    chapterId: kind === 'epreuve' ? epreuveId : chapterId,
    title: sanitizeString(body.title, 180),
    subject: sanitizeString(body.subject, 80),
    phone: sanitizeString(body.phone || '', 20),
    ctx: contextFromRequest(req, body)
  });
  sendJson(res, result.status, result.payload);
}

/**
 * Contrôle la transaction auprès de FedaPay puis applique le déblocage.
 * Partagé par la vérification navigateur et le webhook.
 * @returns {Promise<{status: number, payload: object}>}
 */
async function applyVerifiedPayment({ user, transactionId, kind, niveau, chapterId, title, subject, phone, ctx }) {
  const fail = (status, error) => ({ status, payload: { success: false, error } });
  
  console.log('[PAYMENT] Verifying payment:', user.id, transactionId, kind, niveau, chapterId);
  
  const check = await payments.verifyTransaction(transactionId);
  if (!check.ok) {
    console.warn('[PAYMENT] Payment not verified:', transactionId, check.reason);
    return fail(402, `Paiement non validé (${check.reason || 'statut inconnu'})`);
  }

  // Le montant de référence est le prix OFFICIEL (base), jamais le montant
  // payé : sans cela le contrôle « montant insuffisant » ne servirait à rien.
  const expected = await payments.resolveOfficialAmount(kind, niveau, chapterId, title, ctx);
  if (check.amount < expected.amount) {
    console.warn('[PAYMENT] Insufficient amount:', transactionId, check.amount, '<', expected.amount);
    return fail(402, `Montant insuffisant (${check.amount} sur ${expected.amount} requis)`);
  }
  if (check.amount > expected.amount * 1.02) {
    // Surpaiement : on l'accepte (l'argent belongs à l'élève) mais on le note.
    console.warn('[PAYMENT] Overpayment:', transactionId, check.amount, '>', expected.amount);
  }
  if (check.currency && expected.currency && check.currency !== expected.currency) {
    console.warn('[PAYMENT] Currency mismatch:', transactionId, check.currency, '!=', expected.currency);
    return fail(402, 'Devise non conforme');
  }

  // La transaction doit appartenir à l'élève qui la présente et viser cet achat.
  const meta = check.metadata || {};
  let lieeAuCompte = false;
  if (meta.user_id) {
    if (String(meta.user_id) !== String(user.id)) {
      console.warn('[PAYMENT] User ID mismatch:', transactionId, meta.user_id, '!=', user.id);
      return fail(403, 'Cette transaction appartient à un autre compte');
    }
    lieeAuCompte = true;
  }
  if (meta.kind && meta.kind !== kind) {
    console.warn('[PAYMENT] Kind mismatch:', transactionId, meta.kind, '!=', kind);
    return fail(403, 'Transaction non destinée à cet achat');
  }
  if (kind === 'chapter' && meta.chapter_id && String(meta.chapter_id) !== chapterId) {
    console.warn('[PAYMENT] Chapter ID mismatch:', transactionId, meta.chapter_id, '!=', chapterId);
    return fail(403, 'Transaction liée à un autre chapitre');
  }
  if (kind === 'epreuve' && meta.epreuve_id && String(meta.epreuve_id) !== chapterId) {
    console.warn('[PAYMENT] Epreuve ID mismatch:', transactionId, meta.epreuve_id, '!=', chapterId);
    return fail(403, 'Transaction liée à une autre épreuve');
  }
  if (!meta.user_id && check.customerEmail && user.email) {
    if (String(check.customerEmail).toLowerCase() !== String(user.email).toLowerCase()) {
      console.warn('[PAYMENT] Email mismatch:', transactionId, check.customerEmail, '!=', user.email);
      return fail(403, 'Cette transaction a été payée depuis un autre compte');
    }
    lieeAuCompte = true;
  }
  if (!lieeAuCompte) {
    // Aucune liaison entre la transaction et le compte : elle n'a pas été
    // créée par ce serveur pour cet élève. On refuse (au lieu de faire
    // confiance) — sinon un identifiant de transaction partagé suffirait
    // à débloquer un contenu payant.
    console.warn('[PAYMENT] Transaction sans lien avec le compte:', transactionId);
    return fail(403, 'Paiement non rattaché à votre compte');
  }

  const successPayload = {
    success: true,
    unlocked: kind === 'chapter' ? chapterId : (kind === 'epreuve' ? `epreuve_${chapterId}` : `subscription_${niveau}`),
    amount: check.amount,
    kind,
    niveau
  };

  // Réservation atomique du reçu avant tout déblocage.
  const claim = await payments.claimReceipt({
    transaction_id: transactionId,
    user_id: user.id,
    kind,
    niveau,
    chapter_id: chapterId,
    amount: check.amount,
    reference: String(check.reference || transactionId)
  });
  if (!claim.ok) {
    if (claim.conflict) {
      console.warn('[PAYMENT] Transaction already used:', transactionId);
      const rows = await payments.supabaseRestGet(
        `/rest/v1/payment_receipts?transaction_id=eq.${encodeURIComponent(transactionId)}&select=user_id,kind,chapter_id&limit=1`
      );
      const existing = Array.isArray(rows) && rows[0];
      // Même élève, même achat : déjà appliqué, on confirme sans rien réécrire.
      if (existing && existing.user_id === user.id && existing.kind === kind
          && (kind !== 'chapter' || existing.chapter_id === chapterId)) {
        console.log('[PAYMENT] Transaction already applied to same user:', transactionId);
        return { status: 200, payload: { ...successPayload, alreadyApplied: true } };
      }
      return fail(409, 'Cette transaction a déjà été utilisée');
    }
    console.error('[PAYMENT] Receipt registration failed:', claim.error);
    return fail(500, 'Enregistrement du paiement impossible');
  }

  // Écriture serveur : c'est le seul endroit où le déblocage est autorisé
  let write;
  if (kind === 'subscription') {
    // L'abonnement est enregistré en base : l'admin le voit, et l'élève
    // retrouve son accès illimité sur tous ses appareils.
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    write = await payments.supabaseRestWrite('/rest/v1/subscriptions', 'POST', {
      user_id: user.id,
      niveau,
      plan_name: niveau === 'brevet' ? 'Pass Brevet' : 'Pass BAC',
      amount: check.amount,
      currency: check.currency || payments.FEDAPAY_CURRENCY,
      provider: 'FedaPay (MoMo)',
      transaction_id: transactionId,
      starts_at: new Date().toISOString(),
      expires_at: expiresAt
    });
    if (write.ok) {
      console.log('[PAYMENT] Subscription created:', user.id, niveau);
      // La trace « abonnement » reste aussi dans l'historique des paiements.
      await payments.supabaseRestWrite('/rest/v1/transactions', 'POST', {
        user_id: user.id,
        chapter_id: `subscription_${niveau}`,
        chapter_title: `Abonnement mensuel ${niveau === 'brevet' ? 'Brevet' : 'BAC'}`,
        amount: check.amount,
        provider: 'FedaPay (MoMo)',
        phone
      });
      // Nouvelle régénération du contenu pédagogique pour le pass souscrit :
      // cours + épreuves (banque d'exercices) + exercices de chapitres, générés
      // via l'IA à partir du programme officiel. Fire-and-forget : ne bloque
      // jamais la réponse de paiement.
      if (kind === 'subscription') {
        declarerGenerationAbonnement({ userId: user.id, niveau, ctx });
      }
    } else {
      console.error('[PAYMENT] Subscription write failed:', write.error);
    }
  } else if (kind === 'epreuve') {
    // Épreuve payante : le déblocage est écrit côté serveur, jamais par
    // l'élève lui-même.
    write = await payments.supabaseRestWrite(
      '/rest/v1/unlocked_epreuves?on_conflict=user_id,epreuve_id',
      'POST',
      {
        user_id: user.id,
        epreuve_id: chapterId,
        title: title || chapterId,
        niveau,
        price: check.amount,
        provider: 'FedaPay (MoMo)'
      },
      { prefer: 'resolution=ignore-duplicates,return=minimal' }
    );
  } else {
    // Un rachat d'un chapitre déjà débloqué ne doit pas échouer sur unique(user_id, chapter_id).
    write = await payments.supabaseRestWrite(
      '/rest/v1/unlocked_chapters?on_conflict=user_id,chapter_id',
      'POST',
      {
        user_id: user.id,
        chapter_id: chapterId,
        title: title || chapterId,
        niveau,
        subject,
        price: check.amount,
        provider: 'FedaPay (MoMo)'
      },
      { prefer: 'resolution=ignore-duplicates,return=minimal' }
    );
  }

  if (!write.ok) {
    console.error('[PAYMENT] Unlock write failed:', write.error);
    await payments.releaseReceipt(transactionId);
    return fail(500, 'Enregistrement du déblocage impossible');
  }

  console.log('[PAYMENT] Unlock successful:', user.id, kind, chapterId);
  forgetEntitlements(user.id);
  invaliderCacheAdmin();

  return { status: 200, payload: successPayload };
}

function getBearerToken(req) {
  const header = req.headers['authorization'] || req.headers['Authorization'] || '';
  const match = String(header).match(/Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

/**
 * Décode les métadonnées d'un JWT (sans vérifier la signature : le jeton a
 * déjà été validé par Supabase).
 *
 * Ce qu'on y lit :
 *   - « aal » : le niveau d'authentification de la session Supabase
 *       (aal1 = mot de passe seul, aal2 = second facteur Supabase).
 *     Il n'est pas utilisé pour protéger l'espace admin : celui-ci exige un
 *     code de vérification envoyé par email.
 *   - « amr » : la liste des méthodes d'authentification utilisées.
 */
function claimsToken(token) {
  try {
    const parties = String(token || '').split('.');
    if (parties.length < 2) return {};
    const brut = parties[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(Buffer.from(brut, 'base64').toString('utf8'));
    return claims && typeof claims === 'object' ? claims : {};
  } catch (_) {
    return {};
  }
}

// ── Vérification email de l'espace administrateur ─────────────────────
//
// Mot de passe + code à 6 chiffres envoyé par email à l'adresse de
// l'administrateur. Le code est valable 15 minutes. Sans code validé,
// aucun accès admin.

// Les deux administrateurs officiels du projet. Cette liste sert de valeur
// par défaut quand ADMIN_EMAILS n'est pas définie dans l'environnement.
const ADMIN_EMAILS_OFFICIELS = ['melofils2024@gmail.com', 'dareitmahougnon@gmail.com'];

// Liste stricte des administrateurs autorisés (2 maximum). C'est elle qui
// fait foi pour l'autorisation. La comparaison porte sur l'adresse vérifiée
// par Supabase Auth (GET /auth/v1/user), JAMAIS sur la colonne
// « profiles.email » : cette colonne est modifiable par l'élève lui-même et
// ne peut donc pas servir de preuve d'identité.
//
// ADMIN_EMAILS="" (liste vide) = aucun administrateur autorisé : c'est le
// comportement fail-closed, le back-office reste fermé à tout le monde.
// Variable absente = la liste par défaut (les deux admins officiels).
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS === undefined
  ? ADMIN_EMAILS_OFFICIELS.join(',')
  : process.env.ADMIN_EMAILS)
  .split(',')
  .map(s => s.trim().toLowerCase())
  .filter(Boolean)
  .slice(0, 2);

if (!ADMIN_EMAILS.length) {
  console.warn('[ADMIN] ADMIN_EMAILS est vide : aucun administrateur ne peut se connecter.');
}

/** L'adresse (vérifiée par Supabase Auth) fait-elle partie de la liste ADMIN_EMAILS ? */
function emailAdminAutorise(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) return false;
  // Sécurité haute : seule la liste ADMIN_EMAILS autorise. Une liste vide
  // refuse tout le monde, même les comptes officiels.
  return ADMIN_EMAILS.includes(e);
}

function mfaExige() {
  // La vérification par code email est toujours exigée.
  return true;
}

/**
 * La session admin a-t-elle validé un code de vérification email ?
 *  - Code à 6 chiffres validé (moins de 15 minutes) : OK.
 *  - Toute autre situation : REFUS.
 *
 * Aucun accès admin n'est accordé sur le mot de passe seul.
 */
function mfaSatisfait(entitlements) {
  // L'admin doit avoir validé un code à 6 chiffres envoyé à son adresse.
  if (!entitlements || !entitlements.isAdmin) return { ok: true, raison: 'non_admin' };
  if (verificationEmailValide(entitlements.email)) return { ok: true, raison: 'code_email_valide' };
  return { ok: false, raison: 'code_email_requis' };
}

/** La session admin est-elle vérifiée par code email ? */
function sessionDoubleAuthentifiee(entitlements) {
  return Boolean(entitlements && entitlements.isAdmin && verificationEmailValide(entitlements.email));
}

// ── Droits d'accès aux cours payants (vérifiés côté serveur) ──────────
const ENTITLEMENT_TTL_MS = 60 * 1000;
const entitlementCache = new Map();

async function getEntitlements(req) {
  const token = getBearerToken(req);
  if (!token || token === 'null' || token === 'undefined') return null;
  const cached = entitlementCache.get(token);
  if (cached && Date.now() - cached.at < ENTITLEMENT_TTL_MS) return cached.value;

  const user = await payments.getUserFromToken(token);
  let value = null;
  if (user) {
    const uid = encodeURIComponent(user.id);
    const now = encodeURIComponent(new Date().toISOString());
    const claims = claimsToken(token);
    // Niveau d'authentification de la session Supabase (informatif).
    const aal = String(claims.aal || 'aal1');
    const [profile, subs, unlocks, epreuvesAchetees] = await Promise.all([
      payments.userRestGet(token, `/rest/v1/profiles?id=eq.${uid}&select=role&limit=1`),
      payments.userRestGet(token, `/rest/v1/subscriptions?user_id=eq.${uid}&expires_at=gt.${now}&select=niveau`),
      payments.userRestGet(token, `/rest/v1/unlocked_chapters?user_id=eq.${uid}&select=chapter_id`),
      payments.userRestGet(token, `/rest/v1/unlocked_epreuves?user_id=eq.${uid}&select=epreuve_id`)
    ]);
    // L'adresse d'identité vient de Supabase Auth (GET /auth/v1/user), pas de
    // la colonne « profiles.email » : cette dernière est modifiable par
    // l'élève et ne vaudrait donc aucune preuve.
    const emailAuth = String(user.email || claims.email || '').trim().toLowerCase();
    const paysAppelant = String((contextFromRequest(req) || {}).code || '').toUpperCase();
    value = {
      userId: user.id,
      email: emailAuth,
      pays: paysAppelant,
      isAdmin: (() => {
        const autorise = emailAdminAutorise(emailAuth);
        const officiel = ADMIN_EMAILS_OFFICIELS.includes(emailAuth);
        const hasAdminRole = Array.isArray(profile) && Boolean(profile[0]) && profile[0].role === 'admin';
        // Seuls les comptes de la liste ADMIN_EMAILS sont autorisés. Un rôle
        // « admin » en base ne suffit pas (runtime deny).
        if (hasAdminRole && !autorise) {
          try {
            securite.declencher('admin_non_autorise', 'critique',
              `Tentative/présence admin non autorisée refusée pour ${emailAuth || user.id}`,
              getClientIp(req),
              String(req.url || '').split('?')[0],
              { restWrite: payments.supabaseRestWrite, identifiant: String(user.id || ''), details: { email: emailAuth, userId: user.id } }
            );
          } catch (_) { /* ne jamais bloquer la requête */ }
          console.warn('[SECURITE] Rôle admin refusé (hors liste ADMIN_EMAILS):', emailAuth, user.id);
          // Rétrogradation défensive côté serveur (service role) : un imposteur
          // ne doit pas conserver role=admin en base. Les deux comptes
          // officiels ne sont jamais rétrogradés (liste restreinte ou vide).
          if (!officiel) {
            payments.supabaseRestWrite(`/rest/v1/profiles?id=eq.${uid}`, 'PATCH', { role: 'client' })
              .catch((e) => console.warn('[SECURITE] Rétrogradation imposteur échouée:', emailAuth, e && e.message));
          }
        }
        if (autorise && !hasAdminRole) {
          // Auto-correction défensive pour les admins autorisés uniquement.
          payments.supabaseRestWrite(`/rest/v1/profiles?id=eq.${uid}`, 'PATCH', { role: 'admin' }).catch(() => {});
        }
        return autorise;
      })(),
      aal,
      mfaOk: verificationEmailValide(emailAuth),
      niveaux: new Set((Array.isArray(subs) ? subs : []).map(row => String(row.niveau))),
      chapters: new Set((Array.isArray(unlocks) ? unlocks : []).map(row => String(row.chapter_id))),
      epreuves: new Set((Array.isArray(epreuvesAchetees) ? epreuvesAchetees : []).map(row => String(row.epreuve_id)))
    };
  }
  if (entitlementCache.size > 1000) entitlementCache.clear();
  entitlementCache.set(token, { at: Date.now(), value });
  return value;
}

function forgetEntitlements(userId) {
  for (const [token, entry] of entitlementCache) {
    if (entry.value && entry.value.userId === userId) entitlementCache.delete(token);
  }
}

function canReadChapter(ent, chapter, niveau) {
  if (chapter.isFree) return true;
  if (!ent) return false;
  return ent.isAdmin
    || ent.niveaux.has(niveau)
    || ent.niveaux.has('all')
    || ent.chapters.has(String(chapter.id));
}

// Retire le contenu des chapitres payants que l'élève n'a pas débloqués.
function protectChapters(chapitres, niveau, ent) {
  return chapitres.map(chapter => {
    if (canReadChapter(ent, chapter, niveau)) return chapter;
    return {
      id: chapter.id,
      num: chapter.num,
      sa: chapter.sa,
      title: chapter.title,
      niveau: chapter.niveau,
      subject: chapter.subject,
      serie: chapter.serie,
      isFree: false,
      price: chapter.price,
      locked: true,
      cours: '',
      exemple: { titre: (chapter.exemple && chapter.exemple.titre) || '', enonce: '', solution: '' }
    };
  });
}

// Le curriculum par pays vit dans contexts.js (BENIN_CURRICULUM -> CONTEXTS.BJ.curriculum).

// ── Curriculum topics ─────────────────────────────────────────────
// Priorité : Supabase → fallback hardcodé

/**
 * Récupère les topics depuis Supabase via la RPC get_curriculum_topics.
 * Gère le fallback sans série et les variantes de noms pour garantir
 * la connexion avec la base de données.
 * Retourne un tableau de strings, ou null si indisponible.
 */
async function getCurriculumTopicsFromSupabase(subjectName, niveau, serie, ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  // 1. Essai avec série exacte et nom exact
  let rows = await supabaseFetch('/rest/v1/rpc/get_curriculum_topics', {
    p_niveau:  niveau,
    p_serie:   serie  || null,
    p_subject: subjectName,
    p_pays:    context.code
  });

  // 2. Si aucun résultat et qu'une série était spécifiée, relancer sans filtre de série (p_serie = null)
  if ((!Array.isArray(rows) || rows.length === 0) && serie) {
    rows = await supabaseFetch('/rest/v1/rpc/get_curriculum_topics', {
      p_niveau:  niveau,
      p_serie:   null,
      p_subject: subjectName,
      p_pays:    context.code
    });
  }

  // 3. Si toujours aucun résultat, tenter avec des variantes de nom usuelles
  if (!Array.isArray(rows) || rows.length === 0) {
    const candidates = [];
    if (subjectName.includes('&')) candidates.push(subjectName.split('&')[0].trim());
    if (subjectName.includes('/')) candidates.push(subjectName.replace(/\s*\/\s*/g, '/'));
    if (subjectName === 'Français') candidates.push('Français & Littérature');
    if (subjectName === 'Lecture/Dictée') candidates.push('Lecture / Dictée');

    for (const altSubj of candidates) {
      rows = await supabaseFetch('/rest/v1/rpc/get_curriculum_topics', {
        p_niveau:  niveau,
        p_serie:   null,
        p_subject: altSubj,
        p_pays:    context.code
      });
      if (Array.isArray(rows) && rows.length > 0) break;
    }
  }

  if (!Array.isArray(rows) || rows.length === 0) return null;

  // Trouver la ligne avec des topics valides
  for (const row of rows) {
    if (Array.isArray(row.topics) && row.topics.length > 0) {
      console.log(`[Database Connected] ${row.topics.length} topics récupérés depuis Supabase pour ${subjectName} (${niveau})`);
      return row.topics;
    }
  }

  return null;
}

/** Compare deux libellés sans tenir compte des accents ni de la casse. */
function libellesEquivalents(a, b) {
  const norm = (v) => String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return norm(a) === norm(b);
}

/**
 * Fallback synchrone sur le curriculum du contexte.
 * Un pays qui n'a pas de programme embarqué renvoie [] : on ne sert JAMAIS
 * le programme d'un autre pays, c'est l'IA qui construit celui du pays.
 */
function getCurriculumTopicsLocal(subjectName, niveau, serie, ctx) {
  const curriculum = (ctx && ctx.curriculum) || null;
  if (!curriculum) return [];
  const level = curriculum[niveau];
  if (!level) return [];
  // « Mathématiques » et « Mathematiques » doivent tomber sur la même matière
  const cle = Object.keys(level).find(k => libellesEquivalents(k, subjectName));
  const subject = cle ? level[cle] : level[subjectName];
  if (!subject) return [];
  if (Array.isArray(subject)) return subject;
  return subject[serie] || subject['C'] || subject['D'] || Object.values(subject)[0] || [];
}

/**
 * Cours de repli, construit SANS l'IA.
 *
 * Sert de filet de sécurité quand le quota IA est atteint (ou qu'aucune clé
 * n'est disponible) : l'élève reçoit un cours structuré dans la langue de
 * son pays, construit à partir du programme officiel connu — jamais à partir
 * du programme d'un autre pays. Le contenu détaillé est réinjecté plus tard
 * par l'IA, quand le quota se libère.
 */
function construireCoursLocal(subjectName, niveau, serie, ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const code = context.code || DEFAULT_CODE;
  const matiere = traduireMatiere(code, subjectName) || subjectName;
  const pays = context.nom || code;
  const topics = getCurriculumTopicsLocal(subjectName, niveau, serie, context);

  const titres = topics.length
    ? topics.slice(0, 12).map(t => cleanText(t, 180)).filter(Boolean)
    : [traduire(code, 'cours.introTitre')];

  return titres.map((titre, index) => {
    const numero = index + 1;
    const contenu = index === 0
      ? traduire(code, 'cours.intro', { matiere, pays })
      : traduire(code, 'cours.chapitre', { titre, pays });
    return {
      id: slugChapitre(context, niveau, serie, subjectName, numero, titre),
      num: numero,
      title: titre,
      sa: `SA ${numero}`,
      isFree: true,
      price: 0,
      cours: contenu,
      exemple: {
        titre: traduire(code, 'cours.exempleTitre'),
        enonce: traduire(code, 'cours.exempleEnonce'),
        solution: traduire(code, 'cours.exempleSolution')
      },
      exercice: {
        consigne: traduire(code, 'exercices.titre'),
        question: traduire(code, 'cours.exempleEnonce'),
        type: 'resolution',
        solution: traduire(code, 'cours.exempleSolution')
      }
    };
  });
}

/**
 * Programme saisi par l'admin (table curriculum_sequences) : source de référence.
 */
async function getAdminProgram(subjectName, niveau, serie, ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const rows = await supabaseFetch('/rest/v1/rpc/get_curriculum_sequences', {
    p_niveau: niveau,
    p_serie: serie || null,
    p_subject: subjectName,
    p_pays: context.code
  });

  if (!Array.isArray(rows) || rows.length === 0) return null;
  for (const row of rows) {
    // Structure détaillée (SA + chapitres) si l'admin l'a enregistrée
    if (Array.isArray(row.parts) && row.parts.length > 0) {
      const parts = row.parts
        .filter(part => part && typeof part === 'object')
        .map(part => ({
          sa: cleanText(part.sa, 20) || `SA ${part.num || 1}`,
          num: Number(part.num) || 1,
          titre: cleanText(part.titre, 180),
          chapitres: Array.isArray(part.chapitres)
            ? part.chapitres.map(c => cleanText(c, 180)).filter(Boolean)
            : []
        }))
        .filter(part => part.titre || part.chapitres.length);
      if (parts.length) {
        console.log(`[Programme admin] ${parts.length} SA utilisées pour ${subjectName} (${niveau}${row.serie_code ? ' ' + row.serie_code : ''})`);
        return { parts, sequences: row.sequences || [] };
      }
    }
    if (Array.isArray(row.sequences) && row.sequences.length > 0) {
      console.log(`[Programme admin] ${row.sequences.length} séquences utilisées pour ${subjectName} (${niveau}${row.serie_code ? ' ' + row.serie_code : ''}, source ${row.source})`);
      return { parts: parseProgramParts(row.sequences.join('\n')), sequences: row.sequences };
    }
  }
  return null;
}

async function getCurriculumTopics(subjectName, niveau, serie, ctx) {
  const admin = await getAdminProgram(subjectName, niveau, serie, ctx);
  if (admin) {
    const chapters = programPartsToChapters(admin.parts);
    if (chapters.length) return chapters.map(c => c.titre);
  }
  const remote = await getCurriculumTopicsFromSupabase(subjectName, niveau, serie, ctx);
  if (remote) return remote;
  return getCurriculumTopicsLocal(subjectName, niveau, serie, ctx);
}

async function buildCoursePrompt({ subjectName, niveau, serie, sequences, parts, ctx }) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const textes = context.textes;
  const niveauLabel = niveau === 'bac' ? `Terminale BAC série ${serie}` : 'classe de 3ème Brevet';

  // 1. Structure imposée par l'admin (SA + chapitres), sinon programme enregistré
  let adminParts = Array.isArray(parts) && parts.length
    ? parts
    : (Array.isArray(sequences) && sequences.length ? parseProgramParts(sequences.join('\n')) : null);
  if (!adminParts || !adminParts.length) {
    const stored = await getAdminProgram(subjectName, niveau, serie, context);
    if (stored && Array.isArray(stored.parts) && programPartsToChapters(stored.parts).length) {
      adminParts = stored.parts;
    }
  }

  if (adminParts && adminParts.length) {
    const chapters = programPartsToChapters(adminParts);
    const structure = adminParts
      .map(part => {
        const titres = (part.chapitres || []).map(t => `   - ${t}`).join('\n');
        return ` ${part.sa || `SA ${part.num}`}${part.titre ? ` : ${part.titre}` : ''}${titres ? `\n${titres}` : ''}`;
      })
      .join('\n');
    const priceRef = context.prix.chapitre[niveau] || 150;
    return buildCoursePromptTemplate({
      subjectName, niveauLabel, priceRef, ctx: context,
      introBlock: `\nStructure IMPOSÉE du programme (respecte l'ordre, les SA et les titres de chapitres) :\n${structure}\n\nGénère exactement ${chapters.length} chapitres, un par chapitre listé ci-dessus, dans cet ordre.`,
      chapCount: chapters.length,
      extraConstraints: [
        'Le titre de chaque chapitre est exactement "<numéro SA> : <titre du chapitre>" (exemple : "SA 2 : Les vecteurs").',
        'Le contenu de chaque chapitre porte uniquement sur la partie du programme à laquelle il est rattaché.'
      ]
    });  }

  // 2. Programme officiel existant (séquences simples)
  const topics = await getCurriculumTopics(subjectName, niveau, serie, context);
  const chapCount = topics.length > 0 ? topics.length : 5;
  const examen = (context.libelleExamen && (niveau === 'bac' ? context.libelleExamen.bac : context.libelleExamen.brevet)) || '';
  const topicsBlock = topics.length > 0
    ? `\nLe programme officiel ${textes.programmeOfficiel} pour cette matière couvre ces chapitres principaux :\n${topics.map((t, i) => `${i + 1}. ${t}`).join('\n')}\nGénère exactement ${chapCount} chapitres en suivant strictement cet ordre et ce programme.`
    : `\nAucun programme n'est encore enregistré pour ${context.nom} : construis le cours sur le PROGRAMME OFFICIEL DE ${context.nom} (${textes.programmeOfficiel}${examen ? `, examen ${examen}` : ''}) pour cette matière.\nRéparties les notions en ${chapCount} chapitres qui suivent strictement ce programme national, dans l'ordre du programme.`;
  const priceRef = context.prix.chapitre[niveau] || 150;

  return buildCoursePromptTemplate({
    subjectName, niveauLabel, priceRef, ctx: context, introBlock: topicsBlock, chapCount
  });
}

/**
 * Gabarit commun de génération d'un cours (structure imposée ou programme simple).
 */
function buildCoursePromptTemplate({ subjectName, niveauLabel, priceRef, introBlock, chapCount, extraConstraints = [], ctx }) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const textes = context.textes;
  const { labels, redaction } = libellesEcriture(context);
  return `Tu es un professeur expert du ${textes.systemeEducatif} (${textes.programmeOfficiel}). Génère un contenu de révision complet pour ${subjectName}, niveau ${niveauLabel}.${introBlock}

${instructionLangue(context)}

Réponds uniquement en JSON valide, sans markdown, sous cette forme exacte :
{
  "chapitres": [
    {
      "title": "SA 1 : Titre exact du chapitre selon le programme",
      "price": ${priceRef},
      "cours": "Cours complet et explicite : définitions précises, toutes les notions clés, formules, démonstrations importantes, méthodes de résolution, exemples numériques ou littéraires concrets, pièges fréquents à l'examen ${textes.examens}.",
      "exemple": {
        "titre": "${labels.exemple} — type ${textes.examens}",
        "enonce": "Énoncé réaliste tel qu'il apparaît aux examens ${context.nom}",
        "solution": "Solution détaillée pas-à-pas avec justifications"
      },
      "exercice": {
        "consigne": "${labels.consigne}",
        "question": "Question précise sur une notion du chapitre",
        "type": "qcm",
        "options": ["a) ${labels.incorrect}", "b) ${labels.correct}", "c) ${labels.incorrect}", "d) ${labels.incorrect}"],
        "correctOption": "b",
        "explication": "Explication claire pourquoi cette réponse est correcte"
      }
    }
  ]
}

Contraintes impératives :
- Génère exactement ${chapCount} chapitres couvrant les notions les plus importantes du programme.
- Chaque cours doit être suffisamment complet pour qu'un élève puisse réviser sans autre document.
- Inclure toutes les définitions, formules, propriétés et méthodes nécessaires à l'examen.
- Les 3 premiers chapitres sont gratuits (mais leur contenu doit être aussi complet que les autres).
- Les prix sont ${priceRef} FCFA par chapitre payant (chapitres 4 et suivants).
- Les exercices doivent être variés et différents d'un chapitre à l'autre.
- Ne mets jamais "Correct", "Bonne réponse" ou tout indice dans les options visibles.
- La bonne réponse est indiquée uniquement dans correctOption.${extraConstraints.length ? '\n' + extraConstraints.map(c => '\n- ' + c).join('') : ''}
- Rédige l'intégralité du contenu en ${redaction} : titres, cours, exemples, questions, options et explications. Ne mélange jamais les langues.`;
}

/**
 * Contexte (pays) d'une requête.
 * Ordre : paramètre explicite (corps / query / en-tête) → sous-domaine →
 * préfixe d'URL (/senegal/cours/...) → contexte par défaut (Bénin).
 */
function contextFromRequest(req, body) {
  let explicit = '';
  if (body && (body.pays || body.country)) explicit = body.pays || body.country;
  const paysHeader = req.headers['x-revisy-pays'] || req.headers['x-revizy-pays'];
  if (!explicit && paysHeader) explicit = paysHeader;
  const fullUrl = req.url || '/';
  if (!explicit) {
    const m = fullUrl.match(/[?&]pays=([A-Za-z]{2})/);
    if (m) explicit = m[1];
  }
  const q = fullUrl.indexOf('?');
  const pathname = q >= 0 ? fullUrl.slice(0, q) : fullUrl;
  return resolveContext({ code: explicit, host: req.headers.host, path: pathname });
}

// ── Liste blanche pédagogique (matières / classe / série) ────────────
// Les routes IA coûtent du quota : elles ne doivent accepter que les
// combinaisons réellement proposées par le site, jamais une matière
// inventée qui ferait générer n'importe quoi.
const CLASSES_AUTORISEES = new Set(['', '3ème', '3e', '2nde', '1ère', 'Terminale', 'Tle']);

function nomsMatieres(liste) {
  return (Array.isArray(liste) ? liste : [])
    .map(item => (typeof item === 'string' ? item : (item && item.name)))
    .filter(Boolean);
}

function matieresAutorisees(ctx, niveau) {
  // Le site affiche le programme du pays, ou celui du Bénin quand le
  // programme national n'est pas encore publié (contexteAvecProgramme).
  const programme = (ctx && ctx.matieres) || {};
  const aUnProgramme =
    (Array.isArray(programme.brevet) && programme.brevet.length > 0) ||
    (programme.bac && Object.keys(programme.bac).length > 0);
  const source = aUnProgramme ? programme : (contexteAvecProgramme(DEFAULT_CODE) || {}).matieres || {};
  const noms = niveau === 'brevet'
    ? nomsMatieres(source.brevet)
    : Object.keys(source.bac || {}).reduce((acc, serie) => acc.concat(nomsMatieres(source.bac[serie])), []);
  // Libellés utilisés par les sélecteurs du site (quiz, épreuves).
  return new Set(noms.concat([
    'Mathématiques', 'Physique-Chimie', 'SVT', 'Philosophie',
    'Français & Littérature', 'Français', 'Histoire-Géographie',
    'Anglais', 'Espagnol', 'Allemand', 'Économie', 'Comptabilité', 'Lecture / Dictée',
    'Physique-Chimie-Technologie'
  ]));
}

function matiereAutorisee(ctx, niveau, subjectName) {
  return matieresAutorisees(ctx, niveau).has(subjectName);
}

function serieAutorisee(niveau, serie) {
  if (niveau === 'brevet') return serie === '';
  // Le site propose les séries A à G ; la liste officielle peut évoluer.
  return serie === '' || /^[A-G]$/.test(serie);
}

function classeAutorisee(classe) {
  return CLASSES_AUTORISEES.has(classe);
}

/**
 * Valide les paramètres pédagogiques d'une requête IA.
 * Renvoie un message d'erreur, ou null si tout est conforme.
 */
function parametresInvalides(ctx, niveau, subjectName, serie = '', classe = '') {
  if (!ctx || !subjectName || !['bac', 'brevet'].includes(niveau)) return 'Paramètres invalides';
  if (!matiereAutorisee(ctx, niveau, subjectName)) return 'Matière non reconnue';
  if (!serieAutorisee(niveau, serie)) return 'Série non reconnue';
  if (!classeAutorisee(classe)) return 'Classe non reconnue';
  return null;
}

/**
 * Recherche automatique du programme officiel d'une matière.
 * L'admin clique sur "Rechercher" : l'IA propose les parties clés / séquences,
 * que l'admin peut corriger avant de les enregistrer.
 */
function localProgramSequences(subjectName, niveau, serie, ctx) {
  // Le programme local n'existe que pour les pays dont le curriculum est
  // embarqué (Bénin). Pour les autres pays, c'est l'IA qui construit le
  // programme : on ne doit JAMAIS servir le programme d'un autre pays.
  if (!ctx || !ctx.curriculum) return [];
  const topics = getCurriculumTopicsLocal(subjectName, niveau, serie || 'C', ctx);
  return (Array.isArray(topics) ? topics : [])
    .map((item, i) => cleanText(item, 180))
    .filter(Boolean)
    .map((title, i) => (/^partie\s*\d+/i.test(title) || /^sa\s*\d+/i.test(title) ? title : `Partie ${i + 1} : ${title}`));
}

async function handleProgramOutline(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const subjectName = cleanText(body.subjectName, 80);
  const niveau = cleanText(body.niveau, 10).toLowerCase();
  const serie = cleanText(body.serie || '', 2).toUpperCase();
  const ctx = contextFromRequest(req, body);
  // Par défaut : réponse locale instantanée. useAi=true (admin seulement) pour l'enrichissement Gemini.
  let useAi = body.useAi === true;
  if (useAi) {
    const ent = await getEntitlements(req).catch(() => null);
    if (!ent || !ent.isAdmin) useAi = false;
  }

  if (!subjectName || !['bac', 'brevet'].includes(niveau)) {
    sendJson(res, 400, { success: false, error: 'Paramètres invalides' });
    return;
  }

  const niveauLabel = niveau === 'bac'
    ? `classe de Terminale de ${ctx.nom} (examen ${ctx.libelleExamen.bac})${serie ? `, série ${serie}` : ''}`
    : `classe de 3ème (${ctx.libelleExamen.brevet}) de ${ctx.nom}`;

  const respondLocal = (reason) => {
    const local = localProgramSequences(subjectName, niveau, serie, ctx);
    if (!local.length) {
      sendJson(res, 502, {
        success: false,
        code: 'NO_PROGRAM',
        error: reason
          || `Aucun programme local pour « ${subjectName} » (${ctx.nom}). Utilise l'IA : elle construit le programme officiel du pays.`
      });
      return;
    }
    const parts = parseProgramParts(local.join('\n'));
    sendJson(res, 200, {
      success: true,
      sequences: local,
      parts,
      structureText: partsToText(parts),
      source: 'local',
      note: reason || 'Programme local (référentiel Revisy) — corrige si besoin puis enregistre.'
    });
  };

  // Chemin rapide (défaut) : pas d'appel Gemini
  if (!useAi) {
    respondLocal();
    return;
  }

  if (!GEMINI_API_KEYS.length || isAiKeyBlocked()) {
    respondLocal('IA indisponible — programme local proposé.');
    return;
  }

  try {
    const prompt = `Tu es l'inspecteur pédagogique du ${ctx.textes.systemeEducatif} (${ctx.textes.programmeOfficiel}).
Donne la structure du programme officiel de ${subjectName} en ${niveauLabel} : les situations d'apprentissage (SA) et, pour chacune, les chapitres du programme.

${instructionLangue(ctx)}

Réponds uniquement en JSON valide, sans markdown, sous cette forme exacte :
{"parts": [
  {"sa": "SA 1", "titre": "Titre de la partie du programme", "chapitres": ["Premier chapitre", "Deuxième chapitre"]},
  {"sa": "SA 2", "titre": "Autre partie", "chapitres": ["Chapitre unique"]}
]}

Règles :
- 4 à 10 SA, dans l'ordre du programme officiel.
- 1 à 4 chapitres par SA, dans l'ordre officiel.
- Titres courts et précis, conformes au ${ctx.textes.vocabulaire}.
- Les chapitres doivent vraiment appartenir à leur SA.
- Le programme doit correspondre à l'examen ${niveau === 'bac' ? ctx.libelleExamen.bac : ctx.libelleExamen.brevet} de ${ctx.nom}, pas à celui d'un autre pays.
- Pas de doublon, pas de numéro de page, pas de commentaire.`;

    const result = await callGemini({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 8192, responseMimeType: 'application/json' }
    }, 60000);

    if (!result.ok) {
      console.error('Gemini program-outline error', result.status, JSON.stringify(result.data).slice(0, 400));
      respondLocal('IA saturée — programme local proposé.');
      return;
    }

    const text = result.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    let parts = [];
    try {
      parts = extractJson(text).parts;
    } catch (parseErr) {
      console.warn('program-outline JSON parse', parseErr.message);
    }
    const cleaned = (Array.isArray(parts) ? parts : [])
      .map((part, index) => ({
        sa: cleanText(part.sa, 20) || `SA ${index + 1}`,
        num: index + 1,
        titre: cleanText(part.titre, 180),
        chapitres: (Array.isArray(part.chapitres) ? part.chapitres : [])
          .map(c => cleanText(c, 180)).filter(Boolean)
      }))
      .filter(part => part.titre || part.chapitres.length);

    if (!cleaned.length) {
      respondLocal('Réponse IA vide — programme local proposé.');
      return;
    }

    const sequences = cleaned.flatMap(part => part.chapitres.length ? part.chapitres : [part.titre]);
    sendJson(res, 200, {
      success: true,
      sequences,
      parts: cleaned,
      structureText: partsToText(cleaned),
      source: 'ia'
    });
  } catch (error) {
    console.error('Erreur recherche programme:', error.message);
    respondLocal('Erreur IA — programme local proposé.');
  }
}

/**
 * Rend une structure de programme au format texte exploitable dans le textarea admin.
 *   SA 1 : Titre
 *     1. Chapitre
 */
function partsToText(parts) {
  return (Array.isArray(parts) ? parts : [])
    .map(part => {
      const sa = part.sa || `SA ${part.num || 1}`;
      const titre = part.titre ? `: ${part.titre}` : '';
      const chapters = (part.chapitres || [])
        .map((c, i) => `  ${i + 1}. ${c}`)
        .join('\n');
      return `${sa}${titre}${chapters ? '\n' + chapters : ''}`;
    })
    .join('\n');
}

/**
 * Banque d'exercices personnalisée pour une (classe, série, matière).
 * Réutilise une banque déjà générée, sinon la crée avec l'IA à partir du
 * programme officiel (séquences de l'admin en priorité) et la mémorise.
 */
/**
 * Génère (ou complète) une banque d'exercices d'entraînement via l'IA.
 * Partagé par /v1/ai/quiz-bank et par la régénération d'abonnement :
 * le contenu doit rester strictement le même.
 *
 * Retourne { ok, questions, demande, raison, retryDansSecondes }.
 */
async function genererQuestionsAvecIA({ subjectName, classeLabel, programmeBlock, count, options = {}, ctx }) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  // Jusqu'à 500 questions par banque. Un seul appel ne peut pas les produire
  // (limite de tokens en sortie) : on génère par lots de 100, la taille déjà
  // éprouvée, et on complète jusqu'à la quantité demandée. Chaque lot garde
  // donc son propre budget de tokens (32 768) et le modèle ne tronque pas
  // silencieusement la fin du JSON. 500 questions = 5 appels au modèle.
  const wanted = Math.min(Math.max(parseInt(count, 10) || 100, 5), 500);
  const TAILLE_LOT = 100;
  // Durée totale bornée : chaque lot peut consommer jusqu'à 2 × le délai d'un
  // appel (220 s par défaut), soit ~18 min pour 5 lots. On plafonne la banque
  // entière à 8 min pour rester sous l'attente du navigateur (10 min, voir
  // js/espace-client.js) : une génération anormalement lente renvoie la banque
  // partielle déjà obtenue au lieu de laisser le client abandonner.
  const BUDGET_TOTAL_MS = Number(process.env.AI_QUIZ_BANK_BUDGET_MS) || 480000;
  const finGeneration = Date.now() + BUDGET_TOTAL_MS;

  if (!GEMINI_API_KEYS.length) {
    return { ok: false, questions: [], demande: wanted, raison: 'ia_absente', retryDansSecondes: null };
  }
  if (isAiKeyBlocked()) {
    return { ok: false, questions: [], demande: wanted, raison: 'cle_refusee', retryDansSecondes: null };
  }

  let questions = [];
  const dejaVues = new Set();

  while (questions.length < wanted) {
    const restant = finGeneration - Date.now();
    if (restant <= 0) {
      console.warn(`Budget de ${Math.round(BUDGET_TOTAL_MS / 1000)} s épuisé — banque partielle de ${questions.length} question(s) renvoyée`);
      break;
    }
    const lot = Math.min(TAILLE_LOT, wanted - questions.length);
    const prompt = buildQuizBankPrompt(subjectName, classeLabel, programmeBlock, lot, questions.length ? {
      supplement: true,
      dejaVues: Array.from(dejaVues).slice(-40)
    } : options, context);

    const result = await callGemini({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: questions.length ? 0.6 : 0.4,
        maxOutputTokens: 32768,
        responseMimeType: 'application/json'
      }
    }, GEMINI_TIMEOUT_COURSE_MS, Math.min(GEMINI_TIMEOUT_COURSE_MS * 2, restant));

    if (!result.ok) {
      if (!questions.length) {
        // 429 = quota/limite atteint côté Google (même quand notre propre
        // budget ne s'est pas encore déclenché) : c'est bien AI_QUOTA, pas
        // une simple indisponibilité passagère.
        const quotaExhausted = Boolean(result.quotaExhausted) || result.status === 429;
        return {
          ok: false,
          questions: [],
          demande: wanted,
          raison: result.invalidKey ? 'cle_refusee' : (quotaExhausted ? 'quota' : 'ai_busy'),
          retryDansSecondes: result.retryDansSecondes || null
        };
      }
      // Un lot déjà obtenu reste exploitable : on ne jette pas la banque
      // partielle parce que le complément a échoué.
      console.warn('Complément banque d’exercices indisponible:', result.status);
      break;
    }

    const text = result.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = extractJson(text);
    const nouvelles = normalizeQuestions(parsed.questions, context)
      .filter(q => q.question && !dejaVues.has(q.question.toLowerCase().trim()));

    if (!nouvelles.length) {
      if (!questions.length) {
        return { ok: false, questions: [], demande: wanted, raison: 'aucune-question', retryDansSecondes: null };
      }
      break;
    }

    for (const q of nouvelles) {
      dejaVues.add(q.question.toLowerCase().trim());
      if (questions.length < wanted) questions.push(q);
    }
  }

  return { ok: true, questions, demande: wanted, raison: null, retryDansSecondes: null };
}

async function handleQuizBank(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const subjectName = cleanText(body.subjectName, 80);
  const niveau = cleanText(body.niveau, 10).toLowerCase();
  const classe = cleanText(body.classe || '', 20);
  const serie = cleanText(body.serie || '', 2).toUpperCase();
  const wanted = Math.min(Math.max(parseInt(body.count, 10) || 100, 5), 500);
  const ctx = contextFromRequest(req, body);

  const erreurParametres = parametresInvalides(ctx, niveau, subjectName, serie, classe);
  if (erreurParametres) {
    sendJson(res, 400, { success: false, error: erreurParametres });
    return;
  }

  const ent = await getEntitlements(req);

  // Régénérer une banque partagée consomme le quota IA : réservé à l'admin.
  let force = false;
  if (body.force === true) {
    force = Boolean(ent && ent.isAdmin);
  }

  // 1. Banque déjà disponible en base (partagée entre tous les élèves)
  let existing = [];
  if (!force) {
    const rows = await supabaseFetch('/rest/v1/rpc/get_quiz_bank', {
      p_niveau: niveau,
      p_classe: classe || null,
      p_serie: serie || null,
      p_subject: subjectName,
      p_pays: ctx.code
    });
    const row = Array.isArray(rows) && rows.length ? rows[0] : null;
    existing = row && Array.isArray(row.questions) ? row.questions : [];
    // L'IA livre souvent un peu moins que demandé : une banque à 80 % suffit
    if (existing.length > 0 && existing.length >= Math.ceil(wanted * 0.8)) {
      sendJson(res, 200, { success: true, questions: existing.slice(0, wanted), cached: true, classe, serie, niveau });
      return;
    }
  }
  const sendExisting = () => {
    if (!existing.length) return false;
    sendJson(res, 200, { success: true, questions: existing.slice(0, wanted), cached: true, classe, serie, niveau });
    return true;
  };

  if (!GEMINI_API_KEYS.length) {
    if (sendExisting()) return;
    sendJson(res, 503, { success: false, code: 'AI_NOT_CONFIGURED', error: 'GEMINI_API_KEY non configurée' });
    return;
  }
  if (isAiKeyBlocked()) {
    if (sendExisting()) return;
    sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
    return;
  }

  // Créer une nouvelle banque consomme le quota partagé : compte requis.
  // (Une banque déjà en base reste accessible à tous, connecté ou non.)
  if (!ent) {
    if (sendExisting()) return;
    sendJson(res, 401, { success: false, code: 'AUTH_REQUIRED', error: 'Connecte-toi pour préparer une nouvelle série d’exercices.' });
    return;
  }

  try {
    const classeLabel = classe ? (niveau === 'brevet' ? `${classe} (niveau ${ctx.libelleExamen.brevet})` : `${classe}, série ${serie || 'C'}`) : (niveau === 'brevet' ? `${ctx.classes.brevet} (${ctx.libelleExamen.brevet})` : `${ctx.classes.bac}, série ${serie || 'C'}`);
    // Le programme enregistré ne couvre que les classes d'examen (3ème, Terminale) :
    // pour 2nde/1ère on laisse l'IA s'appuyer sur le programme de la classe.
    const isExamClass = !classe || classe === ctx.classes.brevet || classe === ctx.classes.bac;
    const sequences = isExamClass ? await getCurriculumTopics(subjectName, niveau, serie, ctx) : [];
    const programmeBlock = sequences.length
      ? `\nProgramme officiel à respecter strictement (parties clés) :\n${sequences.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`
      : '';

    const gen = await genererQuestionsAvecIA({ subjectName, classeLabel, programmeBlock, count: wanted, options: {}, ctx });

    if (!gen.ok) {
      if (sendExisting()) return;
      // genererQuestionsAvecIA renvoie « raison » (et non « rationale ») :
      // sans ce nom exact, les codes AI_KEY_INVALID et AI_QUOTA ne
      // remontaient jamais en 503 (tout tombait en AI_BUSY / 502).
      const quotaExhausted = Boolean(gen.raison === 'quota');
      sendJson(res, (gen.raison === 'cle_refusee' || quotaExhausted) ? 503 : 502, {
        success: false,
        code: gen.raison === 'cle_refusee' ? 'AI_KEY_INVALID' : (quotaExhausted ? 'AI_QUOTA' : 'AI_BUSY'),
        quotaExhausted,
        retryDansSecondes: gen.retryDansSecondes || null,
        error: gen.raison === 'cle_refusee'
          ? 'Service IA indisponible (clé API refusée par Google)'
          : (quotaExhausted
            ? 'Quotidien IA atteint : exercices locaux utilisés'
            : 'Préparation des exercices impossible pour le moment')
      });
      return;
    }

    const questions = gen.questions;

    if (!questions.length) {
      if (sendExisting()) return;
      sendJson(res, 502, { success: false, error: 'Aucune question exploitable n’a été renvoyée' });
      return;
    }

    // On plafonne à la quantité demandée (le modèle peut en livrer plus).
    const questionsFinales = questions.slice(0, wanted);

    await supabaseFetch('/rest/v1/rpc/upsert_quiz_bank', {
      p_niveau: niveau,
      p_classe: classe || null,
      p_serie: serie || null,
      p_subject: subjectName,
      p_questions: questionsFinales,
      p_pays: ctx.code
    });

    sendJson(res, 200, { success: true, questions: questionsFinales, cached: false, demande: wanted, classe, serie, niveau });
  } catch (error) {
    console.error('Erreur banque d’exercices:', error.message);
    sendJson(res, 502, { success: false, error: 'Préparation des exercices impossible' });
  }
}

/**
 * Prompt de génération d'une banque d'exercices.
 * @param {string} subjectName
 * @param {string} classeLabel
 * @param {string} programmeBlock  programme officiel à respecter
 * @param {number} count           nombre de questions demandé
 * @param {object} options         { supplement: true, dejaVues: string[] }
 */
function buildQuizBankPrompt(subjectName, classeLabel, programmeBlock, count, options = {}, ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const textes = context.textes;
  const supplement = options.supplement
    ? `\nIMPORTANT : ce sont des questions ADDITIONNELLES. N'écris AUCUNE des questions déjà listées ci-dessous.\nQuestions déjà proposées (à ne pas répéter) :\n${(options.dejaVues || []).map((q, i) => `${i + 1}. ${q}`).join('\n')}\n`
    : '';

  return `Tu es professeur d'examens du ${textes.systemeEducatif} (${textes.programmeOfficiel}).
Prépare une banque de ${count} questions d'entraînement pour la matière ${subjectName}, niveau : ${classeLabel}.${programmeBlock}
Les questions doivent porter UNIQUEMENT sur le programme de cette classe, avec le niveau de difficulté réel des ${textes.examens}.${supplement}

${instructionLangue(context)}

Réponds uniquement en JSON valide, sans markdown :
{"questions": [
  {
    "chapitre": "Partie du programme concernée",
    "question": "Énoncé de la question",
    "type": "qcm" ou "vf",
    "options": ["a) ...", "b) ...", "c) ...", "d) ..."],
    "correctOption": "a",
    "explication": "Pourquoi cette réponse est correcte"
  }
]}

Contraintes :
- Exactement ${count} questions, sans doublon.
- Vrai/Faux : "options" contient uniquement ${JSON.stringify(optionsVraiFaux(context))}.
- Jamais d'indice dans les options (pas de "Correct" ni "Bonne réponse").
- Chaque question est liée à une partie du programme (champ "chapitre").`;
}

// ── Exercices d'un chapitre (50 QCM / Vrai-Faux) ───────────────────
// Générés une fois par l'IA puis conservés en base : ils sont partagés
// par tous les élèves du pays, donc une seule génération suffit.

const EXERCICES_PAR_CHAPITRE = 100;

/** Normalise les exercices d'un chapitre (même format que le front). */
/**
 * Nettoie les options d'un QCM et renvoie l'index de la bonne réponse
 * APRÈS nettoyage (une option parasite supprimée ne doit pas décaler
 * la bonne réponse).
 */
function nettoyerOptionsQcm(options, indexAttendu) {
  const source = Array.isArray(options) ? options : [];
  const kept = source
    .map((o, i) => ({ i, text: cleanQuizOption(cleanText(o, 220).replace(/^[a-dA-D]\s*[).:-]\s*/, '')) }))
    .filter(o => o.text);
  const optionsFinal = kept.map(o => o.text);
  let correctIndex = kept.findIndex(o => o.i === indexAttendu);
  if (correctIndex < 0 && optionsFinal.length) {
    correctIndex = Math.min(Math.max(indexAttendu, 0), optionsFinal.length - 1);
  }
  return { options: optionsFinal, correctIndex };
}

function normalizeChapterExercises(list, ctx) {
  const vfOptions = optionsVraiFaux(ctx);
  return (Array.isArray(list) ? list : [])
    .filter(item => item && typeof item === 'object')
    .map((item, index) => {
      const type = item.type === 'vf' ? 'vf' : 'qcm';
      const raw = cleanText(item.correctOption || '', 10).toLowerCase();
      let options;
      let correctIndex;
      if (type === 'vf') {
        options = vfOptions;
        correctIndex = estReponseFausse(raw) ? 1 : 0;
      } else {
        const attendu = /^[a-d]/.test(raw) ? raw.charCodeAt(0) - 97 : parseInt(raw, 10);
        const nettoye = nettoyerOptionsQcm(item.options, Number.isInteger(attendu) ? attendu : 0);
        options = nettoye.options;
        correctIndex = nettoye.correctIndex;
      }
      return {
        consigne: cleanText(item.consigne || `Question ${index + 1}`, 120),
        question: cleanText(item.question, 500),
        type,
        options,
        correctIndex,
        // Valeur attendue par le front (lettre pour un QCM, vrai/faux
        // pour un Vrai-Faux) : l'ordre des options reste [vrai, faux].
        correctOption: type === 'vf'
          ? (correctIndex === 1 ? 'faux' : 'vrai')
          : (Number.isInteger(correctIndex) ? String.fromCharCode(97 + correctIndex) : ''),
        explication: cleanText(item.explication || '', 600)
      };
    })
    .filter(ex => ex.question && ex.options.length >= 2
      && Number.isInteger(ex.correctIndex) && ex.correctIndex >= 0 && ex.correctIndex < ex.options.length);
}

/** Prompt de génération des exercices d'un chapitre. */
function buildChapterExercisesPrompt(chapterTitle, subjectName, niveau, serie, cours, count, ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const textes = context.textes;
  const niveauLabel = niveau === 'bac'
    ? `Terminale (${context.libelleExamen.bac}), série ${serie || 'C'}`
    : `${context.classes.brevet} (${context.libelleExamen.brevet})`;
  const resume = String(cours || '').slice(0, 6000);
  const { labels, redaction } = libellesEcriture(context);

  return `Tu es professeur d'examens du ${textes.systemeEducatif} (${textes.programmeOfficiel}).
Prépare ${count} exercices (QCM et Vrai/Faux) sur le chapitre « ${chapterTitle} » de la matière ${subjectName}, niveau ${niveauLabel}.

${resume ? `COURS DE RÉFÉRENCE (respecte-le strictement pour les notions, formules et exemples) :\n${resume}\n` : ''}

${instructionLangue(context)}

Réponds uniquement en JSON valide, sans markdown :
{"exercices": [
  {
    "consigne": "Question 1 — ${labels.qcm}",
    "question": "${labels.enonce}",
    "type": "qcm" ou "vf",
    "options": ["a) ...", "b) ...", "c) ...", "d) ..."],
    "correctOption": "a",
    "explication": "${labels.explication}"
  }
]}

Contraintes :
- Exactement ${count} exercices, numérotés dans "consigne" (Question 1, Question 2, …).
- Pour un Vrai/Faux, la consigne indique « ${labels.vf} » et "options" contient uniquement ${JSON.stringify(optionsVraiFaux(context))}.
- Les exercices doivent porter UNIQUEMENT sur ce chapitre, avec le niveau réel des ${textes.examens}.
- Jamais d'indice dans les options (pas de "Correct" ni "Bonne réponse").
- Chaque "explication" doit justifier la réponse en 1 à 3 phrases.
- Rédige l'intégralité des exercices en ${redaction} : consignes, énoncés, options et explications.`;
}

/** Normalise les exercices stockés en base (anciens et nouveaux formats). */
function normaliserExercicesChapitre(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const list = raw
    .filter(ex => ex && typeof ex === 'object')
    .map((ex, i) => ({
      consigne: cleanText(ex.consigne || `Question ${i + 1}`, 120),
      question: cleanText(ex.question, 500),
      type: ex.type === 'vf' ? 'vf' : 'qcm',
      options: Array.isArray(ex.options) ? ex.options.map(o => cleanText(o, 200)).filter(Boolean) : [],
      correctIndex: Number.isInteger(ex.correctIndex) ? ex.correctIndex : parseInt(ex.correctOption, 10),
      explication: cleanText(ex.explication || '', 600)
    }))
    .filter(ex => ex.question && ex.options.length >= 2
      && Number.isInteger(ex.correctIndex) && ex.correctIndex >= 0 && ex.correctIndex < ex.options.length)
    .map(ex => ({
      ...ex,
      correctOption: ex.type === 'vf'
        ? (ex.correctIndex === 1 ? 'faux' : 'vrai')
        : String.fromCharCode(97 + ex.correctIndex)
    }));
  return list.length ? list : null;
}

/**
 * Retrouve le chapitre réel par la RPC get_curriculum_chapters.
 * Elle applique elle-même les droits (gratuit, abonnement, déblocage,
 * admin) et masque le contenu payant : le serveur ne fait jamais confiance
 * au cours ni au verrou envoyés par le navigateur.
 */
async function findChapterRow(req, chapterId, chapterTitle, subjectName, niveau, serie, ctx) {
  const params = new URLSearchParams({ p_niveau: niveau, p_pays: ctx.code });
  if (serie) params.set('p_serie', serie);
  if (subjectName) params.set('p_subject', subjectName);
  const endpoint = `/rest/v1/rpc/get_curriculum_chapters?${params.toString()}`;

  const token = getBearerToken(req);
  const rows = token
    ? await payments.userRestGet(token, endpoint)
    : await supabaseFetch(endpoint);
  if (!Array.isArray(rows) || !rows.length) return null;

  const cibleSlug = chapterId ? String(chapterId) : '';
  const cibleTitre = chapterTitle ? String(chapterTitle) : '';
  return rows.find(r => cibleSlug && String(r.slug) === cibleSlug)
    || rows.find(r => cibleTitre && String(r.title) === cibleTitre)
    || null;
}

/** Lit les exercices déjà enregistrés pour un chapitre. */
async function readChapterExercises(req, chapterId, chapterTitle, subjectName, niveau, serie, ctx) {
  const row = await findChapterRow(req, chapterId, chapterTitle, subjectName, niveau, serie, ctx);
  return row ? normaliserExercicesChapitre(row.exercices) : null;
}

/** Enregistre les exercices d'un chapitre existant (clé service_role). */
async function saveChapterExercises(chapterId, exercices) {
  if (!chapterId || !exercices || !exercices.length) return false;
  const res = await payments.supabaseRestWrite(
    `/rest/v1/chapters?id=eq.${encodeURIComponent(chapterId)}`,
    'PATCH',
    { exercices }
  );
  return res.ok;
}

/**
 * POST /v1/ai/chapter-exercises
 * Retourne 50 QCM / Vrai-Faux pour un chapitre, générés par l'IA une
 * première fois puis conservés en base (partagés par tous les élèves).
 */
/**
 * Génère les exercices d'un chapitre via l'IA (QCM / Vrai-Faux), avec passe
 * de complément si l'IA n'a pas livré assez. Partagé par
 * /v1/ai/chapter-exercises et par la régénération d'abonnement : le contenu
 * doit rester strictement le même.
 *
 * Retourne { ok, exercices, raison, retryDansSecondes }.
 */
async function genererExercicesChapitreAvecIA({ chapterTitle, subjectName, niveau, serie, cours, count, ctx }) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  const wanted = Math.min(Math.max(parseInt(count, 10) || EXERCICES_PAR_CHAPITRE, 5), 100);

  if (!GEMINI_API_KEYS.length) {
    return { ok: false, exercices: [], raison: 'ia_absente', retryDansSecondes: null };
  }
  if (isAiKeyBlocked()) {
    return { ok: false, exercices: [], raison: 'cle_refusee', retryDansSecondes: null };
  }

  const prompt = buildChapterExercisesPrompt(chapterTitle, subjectName, niveau, serie, cours, wanted, context);
  const result = await callGemini({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.5, maxOutputTokens: 32768, responseMimeType: 'application/json' }
  }, GEMINI_TIMEOUT_COURSE_MS, 180000);

  if (!result.ok) {
    return {
      ok: false,
      exercices: [],
      raison: result.quotaExhausted ? 'quota' : 'generation-echoue',
      retryDansSecondes: result.retryDansSecondes || null
    };
  }

  let exercices = [];
  try {
    const parsed = extractJson(result.data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
    exercices = normalizeChapterExercises(parsed.exercices, context);
  } catch (e) {
    console.warn('Exercices du chapitre : JSON inexploitable', e.message);
  }
  if (!exercices.length) {
    return { ok: false, exercices: [], raison: 'aucun-exercice', retryDansSecondes: null };
  }

  // 2b. Complément si l'IA n'a pas livré assez d'exercices en un seul appel
  const seuilComplement = Math.ceil(wanted * 0.8);
  if (exercices.length < seuilComplement) {
    const missing = wanted - exercices.length;
    try {
      const dejaVues = new Set(exercices.map(e => (e.question || '').toLowerCase().trim()).filter(Boolean));
      const complementPrompt = buildChapterExercisesPrompt(chapterTitle, subjectName, niveau, serie, cours, missing, context) + `

IMPORTANT : ce sont des exercices ADDITIONNELS (questions ${exercices.length + 1} à ${wanted}).`
        + ` N'écris AUCUNE des questions déjà proposées ci-dessous.
`
        + `Questions déjà proposées (à ne pas répéter) :
`
        + Array.from(dejaVues).slice(0, 40).map((q, i) => `${i + 1}. ${q}`).join('\n') + '\n';
      const res2 = await callGemini({
        contents: [{ parts: [{ text: complementPrompt }] }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 32768, responseMimeType: 'application/json' }
      }, GEMINI_TIMEOUT_COURSE_MS, 90000);

      if (res2.ok) {
        const parsed2 = extractJson(res2.data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
        const extra = normalizeChapterExercises(parsed2.exercices, context)
          .filter(e => e.question && !dejaVues.has(e.question.toLowerCase().trim()));
        if (extra.length) {
          exercices = exercices.concat(extra).slice(0, wanted);
        }
      }
    } catch (e) {
      console.warn('Complément exercices du chapitre:', e.message);
    }
  }

  exercices = exercices.slice(0, wanted);

  return { ok: true, exercices, raison: null, retryDansSecondes: null };
}

async function handleChapterExercises(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const subjectName = cleanText(body.subjectName, 80);
  const niveau = cleanText(body.niveau, 10).toLowerCase();
  const serie = cleanText(body.serie || '', 2).toUpperCase();
  const chapterTitle = cleanText(body.chapterTitle, 180);
  const chapterId = cleanText(body.chapterId || '', 160);
  const ctx = contextFromRequest(req, body);
  const wanted = Math.min(Math.max(parseInt(body.count, 10) || EXERCICES_PAR_CHAPITRE, 5), 100);

  if (!chapterTitle) {
    sendJson(res, 400, { success: false, error: 'Paramètres invalides' });
    return;
  }
  const erreurParametres = parametresInvalides(ctx, niveau, subjectName, serie);
  if (erreurParametres) {
    sendJson(res, 400, { success: false, error: erreurParametres });
    return;
  }

  // Le chapitre doit exister en base : on refuse de générer des exercices
  // pour un titre inventé, et on ne fait jamais confiance au cours envoyé
  // par le navigateur (un élève pourrait le remplacer par du texte arbitraire).
  const chapitre = await findChapterRow(req, chapterId, chapterTitle, subjectName, niveau, serie, ctx);
  if (!chapitre) {
    sendJson(res, 404, {
      success: false,
      code: 'CHAPTER_NOT_FOUND',
      error: 'Chapitre introuvable — utilise les exercices locaux.'
    });
    return;
  }
  // get_curriculum_chapters calcule « locked » avec l'abonnement, le
  // déblocage et le rôle admin : impossible de le contourner depuis le client.
  if (chapitre.locked === true) {
    sendJson(res, 403, { success: false, code: 'CHAPTER_LOCKED', error: 'Ce chapitre est payant.' });
    return;
  }

  // Contenu de référence : celui de la base (vide si le cours n'a pas de texte).
  const cours = cleanText(chapitre.cours || '', 20000);
  const titreChapitre = chapitre.title || chapterTitle;

  // 1. Exercices déjà calculés : on les renvoie (aucun appel IA)
  const cacheKey = `ex:${ctx.code}:${niveau}:${serie}:${subjectName}:${chapterId || chapterTitle}`.toLowerCase();
  const cachedMemoire = courseCacheGet(cacheKey);
  if (cachedMemoire && cachedMemoire.length >= Math.ceil(wanted * 0.8)) {
    sendJson(res, 200, { success: true, exercices: cachedMemoire.slice(0, wanted), cached: true });
    return;
  }
  const cached = normaliserExercicesChapitre(chapitre.exercices);
  if (cached && cached.length >= Math.ceil(wanted * 0.8)) {
    courseCacheSet(cacheKey, cached);
    sendJson(res, 200, { success: true, exercices: cached.slice(0, wanted), cached: true });
    return;
  }
  const sendCached = () => {
    if (!cached || !cached.length) return false;
    sendJson(res, 200, { success: true, exercices: cached.slice(0, wanted), cached: true });
    return true;
  };

  // Repli sans IA : pas d'erreur HTTP — le front conserve sa banque
  // locale d'exercices (déjà affichée) et l'indique à l'élève.
  const sendLocal = (raison, retryDansSecondes) => {
    sendJson(res, 200, {
      success: true,
      exercices: [],
      local: true,
      quotaExhausted: raison === 'quota',
      raison,
      retryDansSecondes
    });
  };

  // 1b. Cache durable (disque) : les 50 exercices d'un chapitre restent
  //     disponibles après un redémarrage, sans consommer de quota.
  const cleDisque = `exos:${cacheKey}`;
  const depuisDisque = cacheDisque.get(cleDisque);
  if (depuisDisque && depuisDisque.length >= Math.ceil(wanted * 0.8)) {
    courseCacheSet(cacheKey, depuisDisque);
    sendJson(res, 200, { success: true, exercices: depuisDisque.slice(0, wanted), cached: true, source: 'cache' });
    return;
  }

  if (!GEMINI_API_KEYS.length || isAiKeyBlocked()) {
    if (sendCached()) return;
    sendLocal('ia-absente');
    return;
  }

  // 2. Génération par l'IA
  const gen = await genererExercicesChapitreAvecIA({ chapterTitle: titreChapitre, subjectName, niveau, serie, cours, count: wanted, ctx });

  if (!gen.ok) {
    if (sendCached()) return;
    // genererExercicesChapitreAvecIA renvoie « raison » : avec « rationale »
    // le repli tombait toujours sur « generation-failed », même quand le
    // quota était épuisé.
    sendLocal(gen.raison === 'quota' ? 'quota' : (gen.raison === 'aucun-exercice' ? 'aucun-exercice' : 'generation-failed'), gen.retryDansSecondes);
    return;
  }

  let exercices = gen.exercices;

  // Plafonnement à la quantité demandée
  exercices = exercices.slice(0, wanted);

  // 3. Conservation en base, uniquement sur le chapitre existant
  //    (silencieux si la clé service_role manque).
  try {
    await saveChapterExercises(chapitre.id, exercices);
  } catch (e) {
    console.warn('Enregistrement des exercices du chapitre:', e.message);
  }

  // 4. Mémoire : évite de régénérer le même chapitre pour d'autres élèves
  //    tant que la clé service_role n'est pas configurée.
  courseCacheSet(cacheKey, exercices);
  // Cache durable : la banque d'exercices survit au redémarrage.
  cacheDisque.set(cleDisque, exercices);

  sendJson(res, 200, { success: true, exercices, cached: false, demande: wanted });
}

// ── Régénération pédagogique après abonnement mensuel ────────────────
// Après chaque abonnement mensuel validé, on déclenche la régénération du
// contenu pédagogique pour chaque classe du niveau souscrit : cours complet,
// banque d'exercices (épreuves) et exercices de chapitres. Tout est généré
// via l'IA à partir du programme officiel enregistré (jamais inventé) et
// devient le nouveau cycle de contenu du pass.

/**
 * Sujets (matières / séries) couverts par un niveau (brevet / bac) dans un
 * contexte donné. Pilote la régénération d'abonnement : un abonné « Pass
 * Brevet » est servi pour les matières du brevet, un « Pass BAC » pour les
 * matières de chaque série du bac.
 */
function sujetsDuNiveau(contexte, niveau) {
  const matieresNiveau = (contexte && contexte.matieres) || {};
  const sujets = [];
  if (niveau === 'brevet') {
    const liste = Array.isArray(matiereNiveau.brevet) ? matiereNiveau.brevet : [];
    for (const m of liste) {
      if (m && m.name) sujets.push({ subjectName: m.name, serie: null });
    }
  } else if (niveau === 'bac') {
    const bacMap = matiereNiveau.bac;
    const seriesKeys = Array.isArray(bacMap) ? [null] : (Object.keys(bacMap) || []);
    for (const serie of seriesKeys) {
      const liste = serie && bacMap[serie] ? bacMap[serie] : [];
      const items = Array.isArray(liste) ? liste : (liste ? [liste] : []);
      for (const m of items) {
        if (m && m.name) sujets.push({ subjectName: m.name, serie });
      }
    }
  }
  return sujets;
}

/**
 * Régénère le contenu pédagogique (cours + exercices + banque d'exercices)
 * pour un niveau donné dans un contexte donné. Appelé après un abonnement
 * mensuel validé. Toute erreur est tolérée : la régénération ne doit jamais
 * remettre en cause le paiement déjà validé.
 */
async function declencherGenerationAbonnement({ userId, niveau, ctx }) {
  const contexte = ctx || CONTEXTS[DEFAULT_CODE];

  // Purge des caches (mémoire + disque) : l'ancien contenu généré ne doit
  // plus être servi, le nouveau sera recalculé.
  purgerCacheContenu(contexte, niveau);

  const sujets = sujetsDuNiveau(contexte, niveau);
  if (!sujets.length) {
    console.warn(`[GEN-ABO] Aucun sujet programmé pour ${contexte.code} / ${niveau}`);
    return;
  }

  for (const sujet of sujets) {
    try {
      const sequences = await getCurriculumTopics(sujet.subjectName, niveau, sujet.serie, contexte);
      const genCours = await genererChapitresAvecIA({ subjectName: sujet.subjectName, niveau, serie: sujet.serie, sequences, parts: [], ctx: contexte });
      if (!genCours.ok || !genCours.chapitres || !genCours.chapitres.length) continue;

      const saved = await saveCourseChapters(sujet.subjectName, niveau, sujet.serie, contexte, genCours.chapitres);
      if (saved) console.log(`[GEN-ABO] Cours régénéré : ${contexte.code} / ${niveau} / série ${sujet.serie || '-'} / ${sujet.subjectName} (${genCours.chapitres.length} chapitres)`);

      for (const chapitre of genCours.chapitres) {
        const genExo = await genererExercicesChapitreAvecIA({
          chapterTitle: chapitre.title,
          subjectName: sujet.subjectName,
          niveau,
          serie: sujet.serie,
          cours: chapitre.cours,
          count: EXERCICES_PAR_CHAPITRE,
          ctx: contexte
        });
        if (genExo.ok && Array.isArray(genExo.exercices) && genExo.exercices.length) {
          const savedExo = await saveChapterExercises(chapitre.id, genExo.exercices);
          if (savedExo) console.log(`[GEN-ABO] Exercices régénérés : ${contexte.code} / ${niveau} / ${sujet.subjectName} / ${chapitre.title}`);
        }
      }

      const classeQuiz = niveau === 'brevet' ? contexte.classes.brevet : contexte.classes.bac;
      const serieQuiz = niveau === 'brevet' ? null : (sujet.serie || 'C');
      const classeLabelQuiz = niveau === 'brevet'
        ? `${contexte.classes.brevet} (${contexte.libelleExamen.brevet})`
        : `${contexte.classes.bac}, série ${serieQuiz || 'C'}`;
      const isExamClass = !classeQuiz || classeQuiz === contexte.classes.brevet || classeQuiz === contexte.classes.bac;
      const sequencesQuiz = isExamClass ? await getCurriculumTopics(sujet.subjectName, niveau, serieQuiz, contexte) : [];
      const programmeBlockQuiz = sequencesQuiz.length
        ? `\nProgramme officiel à respecter strictement (parties clés) :\n${sequencesQuiz.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n`
        : '';
      const genQuestions = await genererQuestionsAvecIA({ subjectName: sujet.subjectName, classeLabel: classeLabelQuiz, programmeBlock: programmeBlockQuiz, count: 100, options: {}, ctx: contexte });
      if (genQuestions.ok) {
        await supabaseFetch('/rest/v1/rpc/upsert_quiz_bank', {
          p_niveau: niveau,
          p_classe: classeQuiz,
          p_serie: serieQuiz,
          p_subject: sujet.subjectName,
          p_questions: genQuestions.questions,
          p_pays: contexte.code
        });
      }
    } catch (e) {
      console.warn(`[GEN-ABO] Régénération impossible pour ${contexte.code} / ${niveau} / ${sujet.subjectName}:`, e && e.message);
    }
  }
}

/**
 * Déclenche (fire-and-forget) la régénération du contenu pédagogique après
 * un abonnement mensuel validé : cours + épreuves (banque d'exercices) +
 * exercices de chapitres pour chaque classe du niveau souscrit.
 */
function declarerGenerationAbonnement({ userId, niveau, ctx }) {
  const lancer = () => declencherGenerationAbonnement({ userId, niveau, ctx })
    .catch((e) => console.warn('[GEN-ABO] Régénération abonnement impossible :', e && e.message));
  if (typeof setImmediate === 'function') {
    setImmediate(lancer);
  } else {
    lancer();
  }
}

/**
 * Libellés Vrai / Faux dans la langue du pays de l'apprenant.
 * L'ordre est toujours [vrai, faux] : l'index de la bonne réponse
 * reste stable quelle que soit la langue.
 */
function optionsVraiFaux(ctx) {
  const context = ctx || CONTEXTS[DEFAULT_CODE];
  switch (context.langue) {
    case 'en': return ['True', 'False'];
    case 'ar': return ['صح', 'خطأ'];
    case 'pt': return ['Verdadeiro', 'Falso'];
    case 'es': return ['Verdadero', 'Falso'];
    case 'it': return ['Vero', 'Falso'];
    case 'ru': return ['Верно', 'Неверно'];
    case 'zh': return ['正确', '错误'];
    default: return ['Vrai', 'Faux'];
  }
}

/** La réponse désigne-t-elle l'option « faux » ? */
function estReponseFausse(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return false;
  if (/^f/.test(v)) return true;                       // faux, false, falso
  if (/^(неверно|خطأ|错误)/.test(v)) return true;
  if (/^(b|1)$/.test(v)) return true;                  // « b) Faux » / index 1
  return false;
}

function normalizeQuestions(list, ctx) {
  return (Array.isArray(list) ? list : [])
    .filter(item => item && typeof item === 'object')
    .map(item => {
      const type = item.type === 'vf' ? 'vf' : 'qcm';
      const raw = cleanText(item.correctOption || '', 10).toLowerCase();
      let options;
      let correctIndex;
      if (type === 'vf') {
        options = optionsVraiFaux(ctx);
        correctIndex = estReponseFausse(raw) ? 1 : 0;
      } else {
        const attendu = /^[a-d]/.test(raw) ? raw.charCodeAt(0) - 97 : parseInt(raw, 10);
        const nettoye = nettoyerOptionsQcm(item.options, Number.isInteger(attendu) ? attendu : 0);
        options = nettoye.options;
        correctIndex = nettoye.correctIndex;
      }
      return {
        chapitre: cleanText(item.chapitre || '', 120),
        question: cleanText(item.question, 500),
        type,
        options,
        correctIndex,
        explication: cleanText(item.explication || '', 600)
      };
    })
    .filter(q => q.question && q.options.length >= 2
      && Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < q.options.length);
}

/**
 * Slug stable et unique d'un chapitre (par pays / niveau / série / matière).
 * Le même chapitre généré par l'IA retrouve toujours sa ligne en base.
 */
function slugChapitre(ctx, niveau, serie, subjectName, num, titre) {
  const base = slugify(titre) || 'chapitre';
  const mat = slugify(subjectName) || 'matiere';
  return [ctx.code.toLowerCase(), niveau, (serie || 'c').toLowerCase(), mat, String(num).padStart(3, '0'), base]
    .join('_')
    .slice(0, 180);
}

/** Slug canonique d'une matière (identique en base et côté API). */
function slugMatiere(subjectName) {
  return slugify(subjectName) || 'matiere';
}

/**
 * Lit les chapitres déjà enregistrés en base pour ce pays / niveau / série /
 * matière. C'est la source de vérité en ligne : le cours est partagé par
 * tous les élèves et n'est jamais régénéré.
 */
async function readCourseChapters(subjectName, niveau, serie, ctx) {
  const subjects = await payments.supabaseRestGet(
    `/rest/v1/subjects?code=eq.${encodeURIComponent(slugMatiere(subjectName))}`
    + `&niveau_code=eq.${encodeURIComponent(niveau)}`
    + `&serie_code=eq.${encodeURIComponent(serie || 'C')}`
    + `&pays=eq.${encodeURIComponent(ctx.code)}`
    + `&select=id&limit=1`
  );
  if (!Array.isArray(subjects) || !subjects.length) return null;
  const subjectId = subjects[0].id;

  const rows = await payments.supabaseRestGet(
    `/rest/v1/chapters?subject_id=eq.${encodeURIComponent(subjectId)}`
    + `&select=slug,num,title,sa_label,cours,exemple_titre,exemple_enonce,exemple_solution,is_free,price`
    + `&order=num.asc`
  );
  if (!Array.isArray(rows) || !rows.length) return null;

  return rows.map((row, index) => {
    const isFree = row.is_free !== false && index < 3;
    return {
      id: row.slug,
      num: Number(row.num) || (index + 1),
      sa: row.sa_label || null,
      title: cleanText(row.title, 180),
      niveau,
      subject: subjectName,
      // Le Brevet (3ème) est commun : pas de série.
      serie: niveau === 'brevet' ? null : (serie || null),
      isFree,
      price: isFree ? 0 : (Number(row.price) || (niveau === 'brevet' ? 100 : 150)),
      cours: cleanText(row.cours, 6000),
      exemple: {
        titre: cleanText(row.exemple_titre, 120) || 'Exemple guidé',
        enonce: cleanText(row.exemple_enonce, 1000) || 'Énoncé type examen.',
        solution: cleanText(row.exemple_solution, 1800) || 'Correction détaillée.'
      },
      exemple_source: 'base'
    };
  });
}

/**
 * Enregistre les chapitres générés par l'IA : ils deviennent le cours
 * officiel du pays (même contenu pour tous les élèves, plus de régénération).
 */
async function saveCourseChapters(subjectName, niveau, serie, ctx, chapitres) {
  if (!Array.isArray(chapitres) || !chapitres.length) return false;

  // 1. La matière (avec son pays) : créée une fois
  const code = slugMatiere(subjectName);
  const existing = await payments.supabaseRestGet(
    `/rest/v1/subjects?code=eq.${encodeURIComponent(code)}`
    + `&niveau_code=eq.${encodeURIComponent(niveau)}`
    + `&serie_code=eq.${encodeURIComponent(serie || 'C')}`
    + `&pays=eq.${encodeURIComponent(ctx.code)}`
    + `&select=id&limit=1`
  );

  let subjectId = (Array.isArray(existing) && existing.length) ? existing[0].id : null;
  if (!subjectId) {
    const created = await payments.supabaseRestWrite('/rest/v1/subjects', 'POST', {
      code,
      name: subjectName,
      icon: '📘',
      niveau_code: niveau,
      serie_code: serie || 'C',
      display_order: 0,
      published: true,
      pays: ctx.code
    });
    if (!created.ok) {
      // Colonne `pays` absente (migration non appliquée) ou clé service
      // manquante : le cours reste utilisable, il ne sera pas partagé.
      console.warn('Matière non enregistrée (colonne pays / clé service ?):', created.error);
      return false;
    }
    const refetch = await payments.supabaseRestGet(
      `/rest/v1/subjects?code=eq.${encodeURIComponent(code)}`
      + `&niveau_code=eq.${encodeURIComponent(niveau)}`
      + `&serie_code=eq.${encodeURIComponent(serie || 'C')}`
      + `&pays=eq.${encodeURIComponent(ctx.code)}`
      + `&select=id&limit=1`
    );
    subjectId = (Array.isArray(refetch) && refetch.length) ? refetch[0].id : null;
    if (!subjectId) return false;
  }

  // 2. Les chapitres
  for (let i = 0; i < chapitres.length; i++) {
    const ch = chapitres[i];
    const num = Number(ch.num) || (i + 1);
    const slug = slugChapitre(ctx, niveau, serie, subjectName, num, ch.title);
    const ex = ch.exemple || {};
    const body = {
      slug,
      subject_id: subjectId,
      num,
      title: cleanText(ch.title, 180),
      sa_label: cleanText(ch.sa || '', 20) || null,
      is_free: ch.isFree !== false,
      price: Number(ch.price) || 0,
      cours: cleanText(ch.cours, 6000),
      exemple_titre: cleanText(ex.titre, 120),
      exemple_enonce: cleanText(ex.enonce, 1000),
      exemple_solution: cleanText(ex.solution, 1800),
      published: true,
      pays: ctx.code
    };
    const write = await payments.supabaseRestWrite(
      '/rest/v1/chapters?on_conflict=subject_id,num',
      'POST',
      body,
      { prefer: 'resolution=merge-duplicates,return=minimal' }
    );
    if (!write.ok) {
      console.warn('Chapitre non enregistré:', write.error);
      return false;
    }
  }
  return true;
}

/**
 * Génère les chapitres d'un cours avec l'IA (1 à 2 tentatives).
 * Partagé par /v1/ai/generate-course et par la régénération d'abonnement :
 * le contenu doit rester strictement le même.
 *
 * Retourne { ok, chapitres, lastError, raison, retryDansSecondes }.
 *   raison : 'ia_absente' | 'cle_refusee' | 'quota' | 'generation-echoue' | null
 */
async function genererChapitresAvecIA({ subjectName, niveau, serie, sequences, parts, ctx }) {
  if (!GEMINI_API_KEYS.length) {
    return { ok: false, chapitres: [], lastError: null, raison: 'ia_absente', retryDansSecondes: null };
  }
  if (isAiKeyBlocked()) {
    return { ok: false, chapitres: [], lastError: null, raison: 'cle_refusee', retryDansSecondes: null };
  }

  const coursePrompt = await buildCoursePrompt({ subjectName, niveau, serie, sequences, parts, ctx });

  let chapitres = [];
  let lastError = null;

  // 2 tentatives : la 2e avec une température plus basse pour limiter les JSON malformés
  for (let attempt = 0; attempt < 2 && !chapitres.length; attempt++) {
    const result = await callGemini({
      contents: [{ parts: [{ text: coursePrompt }] }],
      generationConfig: {
        temperature: attempt === 0 ? 0.35 : 0.1,
        maxOutputTokens: 16384,
        responseMimeType: 'application/json'
      }
    }, GEMINI_TIMEOUT_COURSE_MS);

    if (!result.ok) {
      lastError = `Gemini ${result.status}: ${JSON.stringify(result.data).slice(0, 300)}`;
      console.error('Gemini generate-course error', lastError);
      if (result.quotaExhausted) {
        // Quota épuisé : repli local géré par l'appelant.
        return { ok: false, chapitres: [], lastError, raison: 'quota', retryDansSecondes: result.retryDansSecondes || null };
      }
      if (result.invalidKey) {
        // Clé refusée : repli local géré par l'appelant.
        return { ok: false, chapitres: [], lastError, raison: 'cle_refusee', retryDansSecondes: result.retryDansSecondes || null };
      }
      break; // callGemini a déjà réessayé, inutile de recommencer ici
    }

    const geminiPayload = result.data;
    const text = geminiPayload.candidates && geminiPayload.candidates[0]
      && geminiPayload.candidates[0].content
      && geminiPayload.candidates[0].content.parts
      && geminiPayload.candidates[0].content.parts[0]
      && geminiPayload.candidates[0].content.parts[0].text;

    try {
      const parsed = extractJson(text);
      chapitres = normalizeChapters(parsed.chapitres, niveau, subjectName, serie);
    } catch (parseError) {
      lastError = `JSON inexploitable: ${parseError.message}`;
      console.error('Gemini generate-course', lastError);
    }
  }

  if (!chapitres.length) {
    return { ok: false, chapitres: [], lastError, raison: 'generation-echoue', retryDansSecondes: null };
  }

  // Identifiants stables (ceux de la base) : un déblocage reste valable
  // quand le cours est ensuite relu depuis la base.
  const avecIds = chapitres.map(ch => ({
    ...ch,
    id: slugChapitre(ctx, niveau, serie, subjectName, ch.num, ch.title)
  }));

  return { ok: true, chapitres: avecIds, lastError: null, raison: null, retryDansSecondes: null };
}

async function handleGenerateCourse(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const subjectName = cleanText(body.subjectName, 80);
  const niveau = cleanText(body.niveau, 10).toLowerCase();
  const serie = cleanText(body.serie || 'C', 2).toUpperCase();
  // Séquences imposées par l'admin pour cette matière (prioritaires sur le programme stocké)
  const requestedSequences = Array.isArray(body.sequences)
    ? body.sequences.map(item => cleanText(item, 180)).filter(Boolean).slice(0, 40)
    : [];
  // Structure détaillée (SA + chapitres) imposée par l'admin
  const requestedParts = Array.isArray(body.parts)
    ? body.parts
        .filter(part => part && typeof part === 'object')
        .slice(0, 40)
        .map(part => ({
          sa: cleanText(part.sa, 20),
          num: Number(part.num) || 0,
          titre: cleanText(part.titre, 180),
          chapitres: Array.isArray(part.chapitres)
            ? part.chapitres.map(c => cleanText(c, 180)).filter(Boolean).slice(0, 40)
            : []
        }))
        .filter(part => part.titre || part.chapitres.length)
    : [];

  if (!subjectName || !['bac', 'brevet'].includes(niveau)) {
    sendJson(res, 400, { success: false, error: 'Paramètres invalides' });
    return;
  }

  const ctx = contextFromRequest(req, body);
  const erreurParametres = parametresInvalides(ctx, niveau, subjectName, serie);
  if (erreurParametres) {
    sendJson(res, 400, { success: false, error: erreurParametres });
    return;
  }
  const ent = await getEntitlements(req);
  // Seul l'admin peut imposer une structure : pour les élèves, le cours
  // suit toujours le programme officiel enregistré (et reste partagé).
  const isAdmin = Boolean(ent && ent.isAdmin);
  const sequences = isAdmin ? requestedSequences : [];
  const parts = isAdmin ? requestedParts : [];
  const isCustom = sequences.length > 0 || parts.length > 0;
  const send = (chapitres, extra) => sendJson(res, 200, {
    success: true,
    chapitres: protectChapters(chapitres, niveau, ent),
    ...extra
  });

  const cacheKey = `${ctx.code}:${niveau}:${serie}:${subjectName}:${sequences.join('|')}:${JSON.stringify(parts)}`.toLowerCase();
  const cachedChapters = courseCacheGet(cacheKey);
  if (cachedChapters) {
    send(cachedChapters, { cached: true });
    return;
  }

  // 1. La base d'abord : le cours officiel du pays, partagé par tous les
  //    élèves, jamais régénéré.
  if (!isCustom) {
    const fromDb = await readCourseChapters(subjectName, niveau, serie, ctx);
    if (fromDb && fromDb.length) {
      courseCacheSet(cacheKey, fromDb);
      send(fromDb, { cached: true, source: 'base' });
      return;
    }
  }

  // 1b. Cache durable (disque) : un cours déjà généré reste disponible
  //     après un redémarrage de l'instance — et ne coûte aucun quota.
  const cleDisque = `cours:${cacheKey}`;
  const depuisDisque = cacheDisque.get(cleDisque);
  if (depuisDisque && depuisDisque.length) {
    courseCacheSet(cacheKey, depuisDisque);
    send(depuisDisque, { cached: true, source: 'cache' });
    return;
  }

  // Repli sans IA : on rend un cours local (programme du pays) plutôt
  // qu'une erreur 502. Le site reste utilisable, le contenu détaillé
  // arrive plus tard, quand le quota se libère.
  const repliLocal = (raison, retryDansSecondes) => {
    const local = construireCoursLocal(subjectName, niveau, serie, ctx);
    if (!local.length) return false;
    courseCacheSet(cacheKey, local);
    send(local, { cached: false, source: 'local', quotaExhausted: raison === 'quota', raison, retryDansSecondes });
    return true;
  };

  // Générer un cours consomme le quota partagé : compte requis.
  // Les cours déjà en base (ci-dessus) restent lisibles sans connexion.
  if (!ent) {
    if (repliLocal('connexion-requise')) return;
    sendJson(res, 401, { success: false, code: 'AUTH_REQUIRED', error: 'Connecte-toi pour générer ce cours.' });
    return;
  }

  if (!GEMINI_API_KEYS.length) {
    if (repliLocal('ia-absente')) return;
    sendJson(res, 503, { success: false, code: 'AI_NOT_CONFIGURED', error: 'GEMINI_API_KEY non configurée' });
    return;
  }
  if (isAiKeyBlocked()) {
    if (repliLocal('cle-refusee')) return;
    sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
    return;
  }

  try {
    const gen = await genererChapitresAvecIA({ subjectName, niveau, serie, sequences, parts, ctx });

    if (!gen.ok) {
      // genererChapitresAvecIA renvoie « raison » : avec « rationale », un
      // quota épuisé ou une clé refusée n'étaient jamais reconnus (cours
      // générique au lieu du repli local, et aucun 503 AI_KEY_INVALID).
      if (gen.raison === 'quota') {
        // Quota épuisé : repli local immédiat, aucune erreur pour l'élève.
        console.warn('Quota IA épuisé — cours local renvoyé (repli sans IA)');
        if (repliLocal('quota', gen.retryDansSecondes)) return;
      }
      if (gen.raison === 'cle_refusee') {
        if (repliLocal('cle-refusee')) return;
        sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
        return;
      }
      // Repli local : mieux vaut un cours structuré qu'une page d'erreur.
      if (repliLocal('generation-failed')) return;
      sendJson(res, 502, { success: false, error: 'Réponse Gemini vide ou invalide', detail: gen.lastError });
      return;
    }

    const chapitres = gen.chapitres;

    courseCacheSet(cacheKey, chapitres);
    // Cache durable : le cours survit au redémarrage de l'instance et ne
    //sera plus régénéré (donc plus de quota dépensé) au prochain élève.
    cacheDisque.set(cleDisque, chapitres);

    // Enregistrement en base : le cours devient celui du pays (une seule
    // génération, même contenu pour tous les élèves du pays).
    try {
      const saved = await saveCourseChapters(subjectName, niveau, serie, ctx, chapitres);
      if (saved) console.log(`[Cours] ${chapitres.length} chapitre(s) enregistrés pour ${ctx.code} / ${subjectName}`);
    } catch (e) {
      console.warn('Enregistrement du cours impossible:', e.message);
    }

    send(chapitres, { cached: false, source: 'ia' });
  } catch (error) {
    console.error('Erreur Gemini:', error.message);
    if (repliLocal('erreur')) return;
    sendJson(res, 502, { success: false, error: 'Génération impossible' });
  }
}

// Limite anti-abus : le quota Gemini est partagé par tous les élèves.
const CHAT_LIMIT = 20;
const CHAT_WINDOW_MS = 10 * 60 * 1000;
const chatHits = new Map();

function chatRateLimited(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.socket.remoteAddress || 'inconnu';
  const now = Date.now();
  const hits = (chatHits.get(ip) || []).filter(t => now - t < CHAT_WINDOW_MS);
  if (hits.length >= CHAT_LIMIT) {
    chatHits.set(ip, hits);
    return true;
  }
  hits.push(now);
  chatHits.set(ip, hits);
  if (chatHits.size > 5000) {
    for (const [key, list] of chatHits) {
      if (!list.length || now - list[list.length - 1] > CHAT_WINDOW_MS) chatHits.delete(key);
    }
  }
  return false;
}

function chatHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const turns = raw
    .slice(-6)
    .map(turn => ({
      role: turn && turn.role === 'bot' ? 'model' : 'user',
      text: String((turn && turn.text) || '').trim().slice(0, 1500)
    }))
    .filter(turn => turn.text);
  // Gemini exige une conversation qui commence par l'élève et alterne les rôles.
  while (turns.length && turns[0].role !== 'user') turns.shift();
  const alternated = [];
  for (const turn of turns) {
    const last = alternated[alternated.length - 1];
    if (last && last.role === turn.role) last.text += `\n${turn.text}`;
    else alternated.push({ ...turn });
  }
  if (alternated.length && alternated[alternated.length - 1].role === 'user') alternated.pop();
  return alternated.map(turn => ({ role: turn.role, parts: [{ text: turn.text }] }));
}

/**
 * Illustration d'une réponse : produit une image (schéma de manuel) sur la
 * question de l'élève. Trois étages :
 *   1. Cloudflare Workers AI (FLUX.1 schnell) quand IMAGE_PROVIDER vaut
 *      'cloudflare' ou 'auto' avec les variables configurées — gratuit, sans
 *        compte Google.
 *   2. le modèle d'image Gemini (GEMINI_MODEL_IMAGE puis la chaîne de repli)
 *      dessine une vraie illustration ;
 *   3. s'il n'est pas disponible (quota gratuit souvent nul), le modèle de
 *      texte dessine un schéma SVG — même usage, service jamais interrompu.
 * La réponse contient une data-URL directement affichable par le chat.
 */
async function handleAiImage(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const ctx = contextFromRequest(req, body);
  const sujet = cleanText(body.prompt || body.question, 600);
  const niveau = cleanText(body.niveau || `Terminale BAC ${ctx.nom}`, 100);

  if (!sujet) {
    sendJson(res, 400, { success: false, error: 'Sujet de l’illustration requis' });
    return;
  }
  if (!GEMINI_API_KEYS.length) {
    sendJson(res, 503, { success: false, code: 'AI_NOT_CONFIGURED', error: 'GEMINI_API_KEY non configurée' });
    return;
  }
  if (isAiKeyBlocked()) {
    sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
    return;
  }

  // Consigne commune : une image de manuel scolaire, légendée dans la langue
  // de l'élève, sans texte parasite ni logo.
  const consigneImage = [
    `Illustration pédagogique pour un élève de ${niveau} (${ctx.nom}) sur : ${sujet}.`,
    'Style : schéma de manuel scolaire, traits nets, couleurs sobres, fond blanc, composition centrée et très lisible.',
    'Toutes les légendes et annotations sont écrites en français correctement orthographié, en petit nombre et sans faute.',
    'Pas de filigrane, pas de logo, pas de cadre décoratif, pas de texte inutile.',
    instructionLangue(ctx)
  ].join('\n');

  // L'illustration est réservée aux utilisateurs connectés. Un visiteur non
  // identifié obtient toujours des réponses textuelles simples (comportement déjà
  // du chatbot), jamais d'illustration, même si le quota est disponible.
  const uid = await userIdFromRequest(req);
  if (!uid) {
    await logImage(req, 'acces', 'refusé : visiteur non connecté (illustration réservée aux membres)');
    sendJson(res, 403, {
      success: false,
      code: 'IMAGE_NON_CONNECTE',
      error: 'Connecte-toi pour bénéficier des illustrations.'
    });
    return;
  }

  // Administrateur : gratuit et illimité, le compteur quotidien n'est pas touché.
  const estAdmin = await estAdminConnecte(req);

  // Abonné payant : illustrations à volonté (sous réserve du budget global).
  // Utilisateur gratuit : plafonné à 5 illustrations par jour (reset 00:00 UTC).
  const autorisé = estAdmin || await illustrationAutorisee(req, uid);
  if (!autorisé) {
    const reste = illustrationsRestantes(uid);
    logImage(req, 'quota', `refusé : quota quotidien d'illustration dépassé (reste=${reste})`);
    sendJson(res, 402, {
      success: false,
      code: 'IMAGE_QUOTA_ATTEINT',
      quotaExhausted: true,
      reste,
      error: 'Pour avoir des réponses avec illustrations, il faut payer.'
    });
    return;
  }

  // Tier 1 — Cloudflare Workers AI (FLUX.1 schnell), gratuit.
  const appelCloudflare = IMAGE_PROVIDER === 'cloudflare'
    || (IMAGE_PROVIDER === 'auto' && CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN);
  const useCloudflare = appelCloudflare && budgetImagesCloudflare.autorise(GEMINI_MODEL_IMAGE);
  if (useCloudflare) {
    try {
      const cf = await callCloudflareImage(consigneImage);
      if (cf.ok && cf.image) {
        budgetImagesCloudflare.consommer(GEMINI_MODEL_IMAGE);
        sendJson(res, 200, {
          success: true,
          source: 'cloudflare',
          modele: cf.model || 'flux-1-schnell',
          image: `data:${cf.image.mimeType};base64,${cf.image.data}`,
          legende: cf.text || ''
        });
        if (!estAdmin) consommerIllustrationJour(uid);
        logImage(req, 'ok', 'illustration Cloudflare (FLUX.1 schnell) rendue — quota quotidien décrémenté');
        return;
      }
      if (cf.appelRejected) {
        console.warn('Illustration Cloudflare refusée (clé/token)', cf.reason);
        useCloudflare = false;
      } else {
        console.warn('Illustration Cloudflare échouée', cf.error);
      }
    } catch (err) {
      console.warn('Illustration Cloudflare inattendue', err && err.message);
      useCloudflare = false;
    }
  }

  // Tier 2 — Gemini image, puis repli SVG.
  const resultatGemini = await callGeminiImage({
    contents: [{ role: 'user', parts: [{ text: consigneImage }] }],
    generationConfig: { responseModalities: ['IMAGE'] }
  });

  if (resultatGemini.ok && resultatGemini.image) {
    budgetIAImages.consommer(GEMINI_MODEL_IMAGE);
      sendJson(res, 200, {
        success: true,
        source: 'image',
        modele: resultatGemini.model,
        image: `data:${resultatGemini.image.mimeType};base64,${resultatGemini.image.data}`,
        legende: resultatGemini.text || ''
      });
      if (!estAdmin) consommerIllustrationJour(uid);
      logImage(req, 'ok', 'illustration Gemini rendue — quota quotidien décrémenté');
      return;
    }

    const consigneSvg = [
    `Dessine un schéma explicatif pédagogique sur : ${sujet}, pour un élève de ${niveau} (${ctx.nom}).`,
    'Réponds UNIQUEMENT par le code SVG, sans commentaire, sans bloc markdown.',
    'Contraintes : racine <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400" width="640" height="400">, fond blanc, formes simples (rect, circle, line, path, polygon, text), police sans-serif, couleurs sobres.',
    'Ajoute un titre court en haut et des légendes en français correctement orthographié. Aucun script, aucune image externe, aucun lien.',
    'Le schéma doit être juste et lisible : privilégie la clarté à la décoration.'
  ].join('\n');
  const svgResult = await callGemini({
    contents: [{ role: 'user', parts: [{ text: consigneSvg }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 3000 }
  }, undefined, undefined, { model: GEMINI_MODEL_SCHEMA });

  const svgTexte = (svgResult.data && svgResult.data.candidates?.[0]?.content?.parts || [])
    .filter(part => part && part.text && !part.thought)
    .map(part => part.text)
    .join('');
  const svg = svgResult.ok ? extraireSvg(svgTexte) : '';

  if (svg) {
    sendJson(res, 200, {
      success: true,
      source: 'svg',
      modele: svgResult.model || GEMINI_MODEL_SCHEMA,
      image: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
      legende: 'Schéma généré à partir de la réponse'
    });
    if (!estAdmin) consommerIllustrationJour(uid);
    logImage(req, 'ok', 'illustration SVG (repli modèle de texte) rendue — quota quotidien décrémenté');
    return;
  }

  if (resultatGemini.invalidKey || svgResult.invalidKey) {
    sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
    return;
  }
  console.error('Illustration Gemini indisponible', resultatGemini.status, JSON.stringify(resultatGemini.data || {}).slice(0, 400));
  sendJson(res, 503, {
    success: false,
    code: 'AI_IMAGE_QUOTA',
    quotaExhausted: true,
    error: 'Illustration momentanément indisponible (quota d’images atteint) : la réponse écrite reste disponible.'
  });
}

/**
 * Illustration par Cloudflare Workers AI — FLUX.1 schnell (modèle gratuit).
 *
 * Appelé une seule fois par requête `/v1/ai/image` quand IMAGE_PROVIDER vaut
 * 'cloudflare' ou 'auto' (avec les deux variables configurées).
 *
 * Retourne toujours un résultat avec la même forme que callGeminiImage :
 *   { ok: boolean, image?: { mimeType: string, data: string }, model?: string,
 *     text?: string, error?: string }
 * Quand ça échoue sans throw, ok=false et on remonte error/appelRejected pour
 * que handleAiImage descende vers Gemini puis vers le repli SVG.
 *
 * Le contrat de `/v1/ai/image` reste inchangé : le routeur décide seul du
 * provider ; il ne reçoit que `prompt`/`question`, `niveau`, `pays` et la
 * session. Le budget Cloudflare est un BudgetQuota séparé (fenêtre 10 min,
 * total AI_BUDGET_IMAGES_CLOUDFLARE, par-modèle AI_BUDGET_IMAGES_CLOUDFLARE_PAR_MODELE).
 */
const CF_AI_BASE = 'https://api.cloudflare.com/client/v4/accounts';
const CF_AI_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const CF_IMAGE_TIMEOUT_MS = 60_000;

async function callCloudflareImage(prompt, timeoutMs = CF_IMAGE_TIMEOUT_MS) {
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) {
    return { ok: false, appelRejected: true, reason: 'CLOUDFLARE_ACCOUNT_ID ou CLOUDFLARE_API_TOKEN manquant' };
  }

  const url = `${CF_AI_BASE}/${encodeURIComponent(CLOUDFLARE_ACCOUNT_ID)}/ai/run/${encodeURIComponent(CF_AI_MODEL)}`;
  const opts = {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${CLOUDFLARE_API_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ prompt: Array.isArray(prompt) ? prompt : [prompt] }),
    signal: (timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null)
  };

  try {
    const res = await fetch(url, opts);
    if (res.status === 429) {
      return { ok: false, appelRejected: true, reason: 'Cloudflare Workers AI : rate limit (429)' };
    }
    if (!res.ok) {
      const texte = await res.text().catch(() => res.statusText);
      return { ok: false, error: `Cloudflare Workers AI : HTTP ${res.status} ${texte.slice(0, 400)}` };
    }
    const json = await res.json().catch(() => null);
    if (!json || json.error) {
      return { ok: false, error: 'Cloudflare Workers AI : réponse non JSON ou erreur ' + JSON.stringify(json).slice(0, 400) };
    }
    const resultat = json.result;
    if (!resultat || !resultat.image) {
      return { ok: false, error: 'Cloudflare Workers AI : réponse sans champ .result.image' };
    }

    // response.image est une chaîne base64 (JPEG la plupart du temps).
    const b64 = Buffer.isBuffer(resultat.image)
      ? resultat.image.toString('base64')
      : String(resultat.image);
    const mime = resultat.mimeType || 'image/jpeg';

    return {
      ok: true,
      image: { mimeType: mime, data: b64 },
      model: 'flux-1-schnell',
      text: ''
    };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, error: `Cloudflare Workers AI : dépassement du délai (${timeoutMs} ms)` };
    }
    return { ok: false, error: `Cloudflare Workers AI : ${err && err.message}` };
  }
}

async function handleChat(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const ctx = contextFromRequest(req, body);
  const prompt = cleanText(body.prompt, 1000);
  const niveau = cleanText(body.niveau || `Terminale BAC ${ctx.nom}`, 100);
  // « tuteur » impose un spécialiste ; sinon on route selon la matière.
  const tuteur = tuteurDemande(body.tuteur, prompt, niveau);

  if (!prompt) {
    sendJson(res, 400, { success: false, error: 'Prompt requis' });
    return;
  }
  if (chatRateLimited(req)) {
    sendJson(res, 429, { success: false, code: 'CHAT_RATE_LIMIT', error: 'Trop de questions en peu de temps. Patiente quelques minutes.' });
    return;
  }

  if (!GEMINI_API_KEYS.length) {
    sendJson(res, 503, { success: false, code: 'AI_NOT_CONFIGURED', error: 'GEMINI_API_KEY non configurée' });
    return;
  }
  if (isAiKeyBlocked()) {
    sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
    return;
  }

  try {
    const systemPrompt = `Tu es l'assistant et tuteur pédagogique d'excellence Revisy pour les élèves ${ctx.textes.paysLocution} (${ctx.nom}).
Tu dois respecter STRICTEMENT le ${ctx.textes.systemeEducatif} et le ${ctx.textes.programmeOfficiel} pour le niveau : ${niveau}.
Tous tes conseils, définitions, théorèmes, démarches et méthodes de rédaction doivent être rigoureusement conformes aux exigences officielles des examens nationaux ${ctx.textes.paysLocution} (${ctx.textes.credential || ctx.textes.examens}).
Règles pédagogiques à respecter :
1. Réponds de manière concise, bienveillante, progressive et limpide.
2. Détaille chaque étape de calcul ou de raisonnement, en explicitant les formules clés.
3. Fournis des exemples concrets et résolus adaptés aux réalités de l'apprenant ${ctx.textes.paysLocution} (ex: monnaie ${ctx.devise}, repères géographiques, économiques et historiques locaux).
4. Reste TOUJOURS strictement fidèle au programme scolaire officiel ${ctx.textes.paysLocution}.
5. Écris les formules en texte simple lisible (x², √, ×, ÷, ≤, π, fractions a/b), sans LaTeX ni symboles $, et sans tableaux.
6. Si la question n'a aucun rapport avec les études ou le site Revisy, ramène poliment l'élève vers ses révisions.
${instructionLangue(ctx)}

Tu endosses maintenant le rôle de ${tuteur.nom} (${tuteur.matieres}).
${tuteur.consigne}`;

    const result = await callGemini({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [
        ...chatHistory(body.history),
        { role: 'user', parts: [{ text: prompt }] }
      ],
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 1500
      }
    }, undefined, undefined, { model: tuteur.modele });

    const data = result.data;
    const replyText = (data && data.candidates?.[0]?.content?.parts || [])
      .filter(part => part && part.text && !part.thought)
      .map(part => part.text)
      .join('')
      .trim();
    // Le front affiche le tuteur qui a répondu (deux IA spécialisées).
    const identiteTuteur = { id: tuteur.id, nom: tuteur.nom, matieres: tuteur.matieres };
    const modeleUtilise = result.model || tuteur.modele;
    if (result.ok && replyText) {
      sendJson(res, 200, { success: true, reply: replyText, tuteur: identiteTuteur, modele: modeleUtilise });
    } else if (result.ok) {
      sendJson(res, 200, { success: true, reply: "Je ne peux pas répondre à cette question. Reformule-la ou pose-moi une question sur tes cours.", tuteur: identiteTuteur, modele: modeleUtilise });
    } else if (result.invalidKey) {
      sendJson(res, 503, { success: false, code: 'AI_KEY_INVALID', error: 'Service IA indisponible (clé API refusée par Google)' });
    } else if (result.quotaExhausted) {
      // Quota épuisé : le front bascule sur la fiche de secours locale.
      sendJson(res, 503, {
        success: false,
        code: 'AI_QUOTA',
        quotaExhausted: true,
        retryDansSecondes: result.retryDansSecondes || null,
        error: 'Quotidien IA atteint : fiche de révision locale servie'
      });
    } else {
      console.error('Gemini chat error', result.status, JSON.stringify(data).slice(0, 800));
      const geminiCode = data && data.error ? data.error.code : 'reseau';
      sendJson(res, 502, { success: false, code: 'AI_BUSY', error: `Chatbot indisponible (Gemini ${geminiCode})` });
    }
  } catch (error) {
    console.error('Erreur Chatbot Gemini:', error.message);
    sendJson(res, 502, { success: false, error: 'Chatbot indisponible' });
  }
}

// Seuls ces fichiers sont publics : code serveur, schémas SQL, .env, .git,
// node_modules et outils ne doivent jamais être servis.
const PUBLIC_FILES = new Set([
  '/index.html',
  '/app.js',
  '/config.js',
  '/contexts.js',
  '/style.css',
  '/css/design-system.css',
  '/css/espace-client.css',
  '/css/administration.css',
  '/js/espace-client.js',
  '/js/administration.js',
  '/site.webmanifest',
  '/favicon.ico',
  '/favicon.svg',
  '/favicon-16.png',
  '/favicon-32.png',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/sitemap.xml',
  '/robots.txt'
]);

// Pages légales et de conformité : elles sont servies sous une URL propre
// (« /cookies »), plus lisible et plus partageable qu'un fichier .html.
// Elles sont statiques et autonomes : elles fonctionnent même si app.js
// échoue au chargement.
const PAGES_LEGALES = {
  '/mentions-legales': 'mentions-legales.html',
  '/politique-de-confidentialite': 'politique-de-confidentialite.html',
  '/cookies': 'cookies.html',
  '/conditions-generales': 'conditions-generales.html',
  '/accessibilite': 'accessibilite.html',
  '/contact': 'contact.html'
};

// Dossier des illustrations du site (photo d'accueil, icônes…).
// Sans cette autorisation, /assets/* renvoyait 404 : la photo dynamique de
// l'accueil ne se chargeait jamais. La lecture reste limitée à des images
// plates (pas de sous-dossier, pas de « .. », extensions d'image only).
const ASSETS_DIR = path.join(ROOT, 'assets');
const ASSETS_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.ico', '.avif']);
// Ressources front dédiées aux nouveaux espaces (fichiers plats contrôlés).
const STATIC_DIRS = {
  '/css/': { dir: path.join(ROOT, 'css'), ext: new Set(['.css']) },
  '/js/': { dir: path.join(ROOT, 'js'), ext: new Set(['.js']) }
};

function cheminAssetPublic(publicPath) {
  if (!publicPath) return null;
  if (publicPath.startsWith('/assets/')) {
    const nom = publicPath.slice('/assets/'.length);
    if (!nom || nom.includes('..') || nom.includes('/') || nom.includes('\\')) return null;
    const extension = path.extname(nom).toLowerCase();
    if (!ASSETS_EXTENSIONS.has(extension)) return null;
    const chemin = path.join(ASSETS_DIR, nom);
    try { if (!fs.statSync(chemin).isFile()) return null; } catch (e) { return null; }
    return chemin;
  }
  for (const [prefix, cfg] of Object.entries(STATIC_DIRS)) {
    if (publicPath.startsWith(prefix)) {
      const nom = publicPath.slice(prefix.length);
      // autorise sous-dossiers simples (ex: js/pages/x.js) mais pas de traversal
      if (!nom || nom.includes('..') || nom.includes('\\')) return null;
      const extension = path.extname(nom).toLowerCase();
      if (!cfg.ext.has(extension)) return null;
      const chemin = path.join(cfg.dir, nom);
      if (!chemin.startsWith(cfg.dir + path.sep) && chemin !== cfg.dir) return null;
      try { if (!fs.statSync(chemin).isFile()) return null; } catch (e) { return null; }
      return chemin;
    }
  }
  return null;
}

// ── Visites anonymes : qui vient sur le site, même sans compte ─────
//
// Un visiteur non inscrit n'a pas d'identifiant : on lui pose un cookie
// aléatoire (aucune donnée personnelle), et on n'enregistre qu'une ligne
// par page et par demi-heure. L'adresse IP et l'identifiant visiteur sont
// hachés (SHA-256 + sel) : la table ne contient jamais d'IP en clair.
// Rien n'est collecté si le navigateur demande à ne pas être suivi (DNT/GPC).
const VISITES_TABLE = '/rest/v1/site_visits';
const VISITES_COOKIE = 'revisy_vid';
const VISITE_DEDUPE_MS = 30 * 60 * 1000;
const visiteDedupe = new Map();

function normaliserCheminVisite(chemin) {
  let p = String(chemin || '/').split('?')[0].split('#')[0];
  if (p === '/index.html') p = '/';
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1) p = p.replace(/\/+$/, '');
  return p.slice(0, 200);
}

function lireCookieVisiteur(req) {
  const brut = String(req.headers.cookie || '');
  const m = brut.match(/(?:^|;\s*)revisy_vid=([a-f0-9]{32})/i);
  return m ? m[1].toLowerCase() : '';
}

function estRequeteRobot(userAgent) {
  return /bot|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegram|discord|python-requests|python-urllib|curl\/|wget|headless|phantom|puppeteer|playwright|selenium|uptime|pingdom|monitor|preview/i
    .test(String(userAgent || ''));
}

function appareilDepuisUA(userAgent) {
  const ua = String(userAgent || '');
  if (/ipad|tablet|playbook|silk|kindle/i.test(ua)) return 'tablette';
  if (/mobi|iphone|ipod|android.*mobile|windows phone|opera mini/i.test(ua)) return 'mobile';
  return 'ordinateur';
}

function navigateurDepuisUA(userAgent) {
  const ua = String(userAgent || '');
  if (/edg\//i.test(ua)) return 'Edge';
  if (/opr\/|opera/i.test(ua)) return 'Opera';
  if (/firefox\/|fxios/i.test(ua)) return 'Firefox';
  if (/chrome\/|crios/i.test(ua)) return 'Chrome';
  if (/safari\//i.test(ua)) return 'Safari';
  return 'Autre';
}

function origineReferente(req) {
  const ref = String(req.headers.referer || '').trim();
  if (!ref) return '';
  try {
    const u = new URL(ref);
    const hote = String(req.headers.host || '').toLowerCase();
    if (u.host.toLowerCase() === hote) return ''; // navigation interne au site
    return String(u.hostname || '').slice(0, 120);
  } catch (_) { return ''; }
}

function empreinteVisite(valeur) {
  const sel = process.env.VISITS_HASH_SALT || SUPABASE_SERVICE_KEY || 'revisy-visites';
  return crypto.createHash('sha256').update(String(valeur || '') + '|' + sel).digest('hex').slice(0, 32);
}

/**
 * Enregistre une visite de page (HTML) — jamais pour l'administration, les
 * assets ou l'API. L'écriture part en tâche de fond : la page n'attend pas.
 */
function enregistrerVisite(req, chemin, entetes) {
  try {
    const cheminPropre = normaliserCheminVisite(chemin);
    if (!cheminPropre || cheminPropre.startsWith('/administration') || cheminPropre.startsWith('/admin') || cheminPropre.startsWith('/v1/')) return;
    if (String(req.headers.dnt || '') === '1' || String(req.headers['sec-gpc'] || '') === '1') return;
    const ua = String(req.headers['user-agent'] || '');
    if (!ua || estRequeteRobot(ua)) return;

    let visiteur = lireCookieVisiteur(req);
    if (!visiteur) {
      visiteur = crypto.randomBytes(16).toString('hex');
      const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
      const securise = proto === 'https' || Boolean(req.socket && req.socket.encrypted);
      entetes['Set-Cookie'] = `${VISITES_COOKIE}=${visiteur}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${securise ? '; Secure' : ''}`;
    }

    const ip = getClientIp(req);
    const cle = `${visiteur}|${cheminPropre}`;
    const maintenant = Date.now();
    const dernier = visiteDedupe.get(cle);
    if (dernier && maintenant - dernier < VISITE_DEDUPE_MS) return;
    visiteDedupe.set(cle, maintenant);
    if (visiteDedupe.size > 4000) {
      for (const [k, t] of visiteDedupe) { if (maintenant - t > VISITE_DEDUPE_MS) visiteDedupe.delete(k); }
    }

    const ligne = {
      visitor_hash: empreinteVisite(visiteur),
      ip_hash: ip ? empreinteVisite(ip) : null,
      path: cheminPropre,
      referrer: origineReferente(req) || null,
      device: appareilDepuisUA(ua),
      browser: navigateurDepuisUA(ua),
      country: String(req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || '').trim().slice(0, 2) || null,
      connecte: Boolean(req.headers.authorization)
    };
    Promise.resolve(payments.supabaseRestWrite(VISITES_TABLE, 'POST', ligne)).catch(() => {});
  } catch (_) {}
}

function serveStatic(req, res) {
  let rawPath;
  try {
    rawPath = decodeURIComponent((req.url || '/').split('?')[0]);
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Requête invalide');
    return;
  }
  const publicPath = rawPath === '/' ? '/index.html' : rawPath;
  const pageLegale = PAGES_LEGALES[publicPath];
  const cheminAsset = cheminAssetPublic(publicPath);
  const estPublic = PUBLIC_FILES.has(publicPath) || Boolean(pageLegale) || Boolean(cheminAsset);

  if (!estPublic) {
    // Un fichier attendu (avec extension) mais non public renvoie un vrai 404.
    // Les chemins cachés (.env, .git, .htaccess…) n'ont pas d'extension pour
    // path.extname : on les bloque explicitement pour ne jamais les exposer.
    // Sinon on retombe sur la SPA (routage côté client).
    if (path.extname(publicPath) || publicPath.split('/').some(seg => seg.startsWith('.'))) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — fichier introuvable');
      return;
    }
  }

  const filePath = pageLegale
    ? path.join(ROOT, pageLegale)
    : cheminAsset || (PUBLIC_FILES.has(publicPath)
      ? path.join(ROOT, publicPath)
      : path.join(ROOT, 'index.html'));
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';

  // Cache conditionnel : le site pèse ~950 Ko (app.js 719 Ko, contexts.js
  // 123 Ko, style.css 33 Ko). Sans ETag, chaque visite retélécharge tout.
  // Avec l'ETag, le navigateur renvoie « If-None-Match » et reçoit un 304
  // sans corps : la deuxième visite ne transfère plus que quelques en-têtes.
  let stats;
  try {
    stats = fs.statSync(filePath);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — fichier introuvable');
    return;
  }
  const isHtml = ext === '.html' || type.startsWith('text/html');
  const entetes = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    // « max-age=0, must-revalidate » : le navigateur garde le fichier en
    // cache mais le revérifie à chaque visite. Comme le ETag change dès que
    // le fichier change, le client ne peut jamais rester sur une version
    // périmée après un déploiement.
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Last-Modified': new Date(stats.mtimeMs).toUTCString(),
    'Vary': 'Accept-Encoding'
  };

  const siteBase = (process.env.APP_BASE_URL_FRONT || process.env.APP_BASE_URL || 'https://revisy.onrender.com').replace(/\/$/, '');

  const sendData = (data) => {
    const compressible = /^(text\/|application\/javascript|application\/json|image\/svg\+xml)/.test(type);
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    entetes['Vary'] = 'Accept-Encoding';

    if (compressible && data.length > 512) {
      if (/\bgzip\b/.test(acceptEncoding)) {
        zlib.gzip(data, { level: 6 }, (err, compressed) => {
          if (!err && compressed) {
            entetes['Content-Encoding'] = 'gzip';
            entetes['Content-Length'] = compressed.length;
            res.writeHead(200, entetes);
            res.end(compressed);
            return;
          }
          res.writeHead(200, entetes);
          res.end(data);
        });
        return;
      }
      if (/\bdeflate\b/.test(acceptEncoding)) {
        zlib.deflate(data, { level: 6 }, (err, compressed) => {
          if (!err && compressed) {
            entetes['Content-Encoding'] = 'deflate';
            entetes['Content-Length'] = compressed.length;
            res.writeHead(200, entetes);
            res.end(compressed);
            return;
          }
          res.writeHead(200, entetes);
          res.end(data);
        });
        return;
      }
    }

    res.writeHead(200, entetes);
    res.end(data);
  };

  fs.readFile(filePath, (readErr, data) => {
    if (readErr) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — fichier introuvable');
      return;
    }

    if (isHtml) {
      // Rendre les pages HTML prêtes pour un domaine personnalisé : remplace
      // l'URL par défaut par l'URL publique configurée (APP_BASE_URL_FRONT).
      const html = data.toString('utf8').replace(/https:\/\/revisy\.onrender\.com/g, siteBase);
      data = Buffer.from(html, 'utf8');
    }

    const etag = `"${data.length.toString(16)}-${crypto.createHash('sha1').update(data).digest('hex').slice(0, 16)}"`;
    entetes['ETag'] = etag;
    const ifNoneMatch = req.headers['if-none-match'];
    if (ifNoneMatch && String(ifNoneMatch).split(',').some(v => v.trim() === etag)) {
      res.writeHead(304, entetes);
      res.end();
      return;
    }

    // Une vraie consultation de page (pas une revalidation 304) = une visite.
    if (isHtml) enregistrerVisite(req, publicPath, entetes);

    sendData(data);
  });
  return;
}

/**
 * État du budget IA interne (toutes clés API confondues).
 * Le quota gratuit Google n'étant pas extensible, c'est ce plafond que le
 * serveur s'applique réellement — bien en dessous des 20 req/jour de Google.
 */
function etatQuotaIA() {
  const etats = Array.from(budgetsIA.values()).map(b => b.etat());
  const parModele = {};
  etats.forEach(e => {
    Object.keys(e.parModele).forEach(m => {
      parModele[m] = (parModele[m] || 0) + e.parModele[m];
    });
  });
  const utilise = etats.reduce((s, e) => s + e.utilise, 0);
  const budgetTotal = etats.length ? etats[0].budgetTotal : AI_BUDGET_QUOTIDIEN;
  return {
    utilise,
    budgetTotal,
    restant: Math.max(0, budgetTotal - utilise),
    budgetParModele: AI_BUDGET_PAR_MODELE,
    budgetParModeleLite: AI_BUDGET_PAR_MODELE_LITE,
    parModele,
    fenetreHeures: 24,
    sante: budgetIASante.etat()
  };
}

/**
 * Extrait le délai de réinitialisation du quota renvoyé par Google
 * ("Please retry in 9h15m32s") et le rend en secondes.
 */
function parseQuotaRetrySeconds(text) {
  const match = String(text || '').match(/Please retry in ((?:\d+(?:\.\d+)?h)?(?:\d+(?:\.\d+)?m)?(?:\d+(?:\.\d+)?s)?)/i);
  if (!match || !match[1]) return null;
  let seconds = 0;
  const h = match[1].match(/(\d+(?:\.\d+)?)h/);
  const m = match[1].match(/(\d+(?:\.\d+)?)m/);
  const s = match[1].match(/(\d+(?:\.\d+)?)s/);
  if (h) seconds += parseFloat(h[1]) * 3600;
  if (m) seconds += parseFloat(m[1]) * 60;
  if (s) seconds += parseFloat(s[1]);
  return seconds ? Math.round(seconds) : null;
}

// Diagnostic IA : teste chaque modèle de la chaîne et indique lequel répond.
// Ne renvoie aucune information sur la clé API (ni valeur, ni suffixe).
// Cache du diagnostic IA : chaque test consomme une requête Google et le
// quota gratuit est de 20 requêtes par JOUR et par modèle. On met donc le
// résultat en cache 5 minutes (bypass avec ?force=1).
let aiHealthCache = null;
let aiHealthCacheAt = 0;
const AI_HEALTH_TTL_MS = 5 * 60 * 1000;

async function handleAiHealth(req, res) {
  // Le test forcé consomme le quota IA : réservé à l'admin.
  let force = false;
  if (/[?&]force=1/.test(req.url || '')) {
    const ent = await getEntitlements(req);
    force = Boolean(ent && ent.isAdmin);
  }
  if (!force && aiHealthCache && Date.now() - aiHealthCacheAt < AI_HEALTH_TTL_MS) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(aiHealthCache));
    return;
  }

  if (!GEMINI_API_KEYS.length) {
    sendJson(res, 200, {
      success: false,
      configured: false,
      message: 'GEMINI_API_KEY absente des variables d’environnement',
      // Le site reste utilisable (repli local) : on l'annonce aussi.
      quota: { ...etatQuotaIA(), limiteParJourParModele: 20 }
    });
    return;
  }
  const apiKey = GEMINI_API_KEYS[0];

  const models = [GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS].filter(Boolean);
  const tests = [];
  // Le diagnostic consomme du quota Google : on s'arrête au premier modèle
  // qui répond et on ne teste jamais plus de 3 modèles par appel.
  const MAX_TESTS_SANTE = 3;

  for (const model of models) {
    if (tests.length >= MAX_TESTS_SANTE) break;
    if (tests.some(t => t.ok)) break; // un modèle répond : inutile de tester les autres
    const autorisation = budgetIASante.autorise(model);
    if (!autorisation.ok) {
      tests.push({
        model,
        ok: false,
        status: 0,
        ms: 0,
        code: 'budget-diagnostic',
        raison: 'Budget du diagnostic épuisé (le quota Google n\'est pas extensible)',
        teste: false
      });
      break;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    const start = Date.now();
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 32 } }),
          signal: controller.signal
        }
      );
      const data = await response.json();
      const errorMessage = String((data && data.error && data.error.message) || `HTTP ${response.status}`);
      tests.push({
        model,
        ok: response.ok,
        status: response.status,
        ms: Date.now() - start,
        code: data && data.error ? data.error.code : null,
        raison: response.ok ? null : errorMessage.slice(0, 200),
        // Délai de réinitialisation du quota (message 429 de Google)
        retryDansSecondes: response.ok ? null : parseQuotaRetrySeconds(errorMessage)
      });
    } catch (error) {
      tests.push({ model, ok: false, status: 0, ms: Date.now() - start, code: 'reseau', raison: error.message.slice(0, 120) });
    } finally {
      clearTimeout(timer);
    }
  }

  const working = tests.filter(t => t.ok);
  const rawKey = String(GEMINI_API_KEYS[0] || '').trim();
  const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_KEY);
  const hasFedapaySecret = Boolean(process.env.FEDAPAY_SECRET_KEY);

  // Diagnostic Supabase : le serveur peut-il réellement lire la base ?
  // Indispensable pour le sitemap (pages chapitre) et le prix des cours.
  // Le diagnostic porte sur la configuration EFFECTIVE : sans variable
  // d'environnement, le serveur retombe sur l'URL et la clé publique du
  // projet (constantes DEFAULT_*). La clé SERVICE, elle, n'a aucun
  // repli : sans elle, le serveur n'écrit rien.
  const hasSupabaseUrl = Boolean(process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL);
  const hasAnonKey = Boolean(process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY);
  const sourceSupabase = process.env.SUPABASE_URL ? 'variable d\'environnement' : 'valeur par défaut du dépôt';
  let supabaseLecture = 'configuration absente';
  if (hasSupabaseUrl && (hasAnonKey || hasServiceKey)) {
    const rows = await payments.supabaseRestGet('/rest/v1/chapters?select=id&limit=1');
    supabaseLecture = Array.isArray(rows) ? 'ok' : 'echec';
  }

  const payload = {
    success: working.length > 0,
    configured: true,
    // Commit déployé (fourni par Render) : indispensable pour savoir
    // quelle version tourne réellement en production.
    version: process.env.RENDER_GIT_COMMIT || process.env.APP_VERSION || 'inconnue',
    modelePrincipal: GEMINI_MODEL,
    modelesDisponibles: working.map(t => t.model),
    supabase: {
      urlConfiguree: hasSupabaseUrl,
      clePublique: hasAnonKey,
      cleService: hasServiceKey,
      source: sourceSupabase,
      lecture: supabaseLecture
    },
    quota: (() => {
      // Quota gratuit Google : 20 requêtes par JOUR et par modèle.
      const rateLimit = tests.find(t => t.status === 429);
      const retry = rateLimit ? rateLimit.retryDansSecondes : null;
      return {
        limiteParJourParModele: 20,
        epuise: Boolean(rateLimit),
        retryDansSecondes: retry,
        retryDans: retry ? `${Math.floor(retry / 3600)} h ${Math.floor((retry % 3600) / 60)} min` : null,
        // Budget réellement appliqué par le serveur (le quota n'est pas extensible)
        ...etatQuotaIA()
      };
    })(),
    paiements: {
      cleServiceSupabase: hasServiceKey,
      cleFedaPay: hasFedapaySecret,
      // Sans ce secret, FedaPay ne peut pas notifier le serveur (webhook refusé).
      // Le flux principal (retour de paiement + vérification serveur) reste actif.
      secretWebhook: Boolean(process.env.FEDAPAY_WEBHOOK_SECRET),
      debloquageSecurise: hasServiceKey && hasFedapaySecret
    },
    // Diagnostic de saisie : longueur et préfixe sans jamais renvoyer la clé.
    cle: {
      longueur: rawKey.length,
      debut: rawKey.slice(0, 6),
      contientEspace: /\s/.test(rawKey),
      commenceParNomVariable: /^GEMINI_API_KEY/i.test(rawKey),
      entreGuillemets: /^["']|["']$/.test(rawKey)
    },
    tests
  };

  aiHealthCache = payload;
  aiHealthCacheAt = Date.now();
  sendJson(res, 200, payload);
}

// Chapitres publiés d'un pays. Si la colonne « pays » n'existe pas encore
// (migration non appliquée), on retombe sur l'ensemble des chapitres.
// La colonne « cours » est protégée : on ne la demande que si la clé utilisée
// a le droit de la lire (clé service), sinon on dégrade proprement.
async function fetchPublishedChapters(ctx) {
  const base = 'slug,title,sa_label,num,price,is_free,published,pays';
  const tries = [
    `${base},cours,subjects(name,niveau_code,serie_code)`,
    `${base},subjects(name,niveau_code,serie_code)`
  ];
  for (const select of tries) {
    let rows = await payments.supabaseRestGet(
      `/rest/v1/chapters?select=${select}&published=eq.true&pays=eq.${ctx.code}&limit=500`
    );
    if (Array.isArray(rows)) return rows;
  }
  // Repli : le filtre « pays » n'est pas disponible en base.
  const select = `${base},subjects(name,niveau_code,serie_code)`;
  let rows = await payments.supabaseRestGet(
    `/rest/v1/chapters?select=${select}&published=eq.true&limit=500`
  );
  if (!Array.isArray(rows)) return [];
  // Cloisonnement : on ne garde que les chapitres du pays demandé.
  return rows.filter(r => !r.pays || r.pays === ctx.code);
}

// Un chapitre précis (avec son contenu) pour un pays donné.
async function fetchChapterDetail(slug, ctx) {
  const base = 'slug,title,sa_label,num,price,is_free,published,pays';
  const withContent = `${base},cours,subjects(name,niveau_code,serie_code)`;
  const withoutContent = `${base},subjects(name,niveau_code,serie_code)`;
  const tries = [withContent, withoutContent];
  for (const select of tries) {
    let rows = await payments.supabaseRestGet(
      `/rest/v1/chapters?slug=eq.${encodeURIComponent(slug)}&published=eq.true&pays=eq.${ctx.code}&select=${select}&limit=1`
    );
    if (Array.isArray(rows)) return rows;
  }
  let rows = await payments.supabaseRestGet(
    `/rest/v1/chapters?slug=eq.${encodeURIComponent(slug)}&published=eq.true&select=${withoutContent}&limit=1`
  );
  if (!Array.isArray(rows)) return [];
  return rows.filter(r => !r.pays || r.pays === ctx.code);
}

// ── Endpoint : Récupérer les chapitres pour un étudiant (filtré par pays, classe, série) ──
async function handleGetChaptersForStudent(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const niveau = sanitizeString(url.searchParams.get('niveau') || '', 10);
    const pays = sanitizeString(url.searchParams.get('pays') || '', 3);
    const classe = sanitizeString(url.searchParams.get('classe') || '', 20);
    const serie = sanitizeString(url.searchParams.get('serie') || '', 3);
    const subjectId = sanitizeString(url.searchParams.get('subject_id') || '', 50);

    // Validation stricte
    if (!validateNiveau(niveau)) {
      sendJson(res, 400, { success: false, error: 'niveau invalide (bac ou brevet)' });
      return;
    }
    if (pays && !validatePaysCode(pays)) {
      sendJson(res, 400, { success: false, error: 'code pays invalide' });
      return;
    }
    if (classe && !validateClasse(classe)) {
      sendJson(res, 400, { success: false, error: 'classe invalide' });
      return;
    }
    if (serie && !validateSerie(serie)) {
      sendJson(res, 400, { success: false, error: 'série invalide' });
      return;
    }
    if (subjectId && !validateUuid(subjectId)) {
      sendJson(res, 400, { success: false, error: 'subject_id invalide' });
      return;
    }

    // Distinguer « configuration incomplète » de « migration absente » : sans
    // cela, les deux cas sortaient en 500 avec le même message générique.
    const cleSupabase = etatCleSupabase();
    if (cleSupabase.etat === 'absente') {
      sendJson(res, 503, {
        success: false,
        code: 'CONFIGURATION_INCOMPLETE',
        error: 'Configuration Supabase incomplète sur le serveur',
                  variable: cleSupabase.variable,
          configuration: blocConfigurationSupabase(cleSupabase),
          detail: 'Aucune clé Supabase côté serveur : la base n’a pas été interrogée. Ce n’est pas un problème de migration.'
      });
      return;
    }

    const diagnostic = {};
    const rows = await supabaseFetch('/rest/v1/rpc/get_chapters_for_student', {
      p_niveau: niveau,
      p_pays: pays || null,
      p_classe: classe || null,
      p_serie: serie || null,
      p_subject_id: subjectId || null
    }, null, diagnostic);

    if (!Array.isArray(rows)) {
      const codePostgrest = String(diagnostic.code || '');
      const statutHttp = Number(diagnostic.statut || 0);

      // PGRST202 + 404 : la fonction n'existe pas en base → migration à passer.
      if (codePostgrest === 'PGRST202' || statutHttp === 404) {
        sendJson(res, 503, {
          success: false,
          code: 'RPC_ABSENTE',
          error: 'Migration manquante : la fonction get_chapters_for_student n’existe pas en base',
          migration: 'MIGRATION_13_schema_cours_pays_classe.sql',
          configuration: blocConfigurationSupabase(cleSupabase),
          detail: diagnostic.message || null
        });
        return;
      }

      if (codePostgrest === 'PGRST205') {
        sendJson(res, 503, {
          success: false,
          code: 'TABLE_ABSENTE',
          error: 'Migration manquante : une table utilisée par get_chapters_for_student n’existe pas en base',
          migration: 'MIGRATION_13_schema_cours_pays_classe.sql',
          configuration: blocConfigurationSupabase(cleSupabase),
          detail: diagnostic.message || null
        });
        return;
      }

      if (codePostgrest === 'CONFIGURATION_ABSENTE') {
        sendJson(res, 503, {
          success: false,
          code: 'CONFIGURATION_INCOMPLETE',
          error: 'Configuration Supabase incomplète sur le serveur',
          variable: 'SUPABASE_SERVICE_KEY',
          cleService: false,
          detail: diagnostic.message || null
        });
        return;
      }

      sendJson(res, 502, {
        success: false,
        code: statutHttp === 401 || statutHttp === 403 ? 'CLE_SERVICE_REFUSEE' : 'SUPABASE_INDISPONIBLE',
        error: 'Erreur de récupération des chapitres',
        statut: statutHttp || null,
        configuration: blocConfigurationSupabase(cleSupabase),
        detail: diagnostic.message || null
      });
      return;
    }

    sendJson(res, 200, { success: true, chapters: rows });
  } catch (error) {
    console.error('handleGetChaptersForStudent error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// Natures d'épreuve acceptées par les routes du catalogue.
const NATURES_EPREUVES = ['national', 'departemental', 'blanc'];

// ── Épreuves : la connexion est obligatoire ──────────────────────────
// Le catalogue et les fichiers d'épreuves ne sont servis qu'à un élève
// connecté : sans jeton de session valide (Authorization: Bearer …), 401 et
// rien d'autre. La vérification est côté serveur : cacher l'onglet dans le
// navigateur ne suffit pas.
async function exigerEleve(req, res) {
  const entitlements = await getEntitlements(req);
  if (!entitlements) {
    sendJson(res, 401, {
      success: false,
      code: 'NON_AUTHENTIFIE',
      error: 'Connexion requise pour accéder aux épreuves'
    });
    return null;
  }
  return entitlements;
}

// ── Épreuves types : documents originaux, servis SANS base de données ──
// Ces sujets sont écrits par nous (document original) : un élève connecté
// peut les télécharger librement. Le serveur ne sert que les fichiers listés
// dans epreuves/types/catalogue.json (liste blanche).
/**
 * GET /v1/epreuves-types?classe=3e&serie=C&matiere=…&annee=…&type=…&page=1&limite=24
 *
 * Le catalogue compte des milliers de documents : sans filtres ni pagination,
 * la réponse pesait 59 Mo. On filtre et on pagine côté serveur (24 documents
 * par défaut, 60 au maximum), avec le total et les facettes des menus.
 */
async function handleListerEpreuvesTypes(req, res) {
  try {
    if (!(await exigerEleve(req, res))) return;
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const lire = (nom, max) => sanitizeString(url.searchParams.get(nom) || '', max);
    const filtres = {
      pays: lire('pays', 3).toUpperCase(),
      niveau: lire('niveau', 10).toLowerCase(),
      classe: lire('classe', 10),
      serie: lire('serie', 10),
      matiere: lire('matiere', 60),
      type: lire('type', 10),
      nature: lire('nature', 20).toLowerCase(),
      annee: lire('annee', 4),
      q: lire('q', 80)
    };
    if (filtres.pays && !validatePaysCode(filtres.pays)) {
      sendJson(res, 400, { success: false, error: 'code pays invalide' });
      return;
    }
    if (filtres.niveau && !validateNiveau(filtres.niveau)) {
      sendJson(res, 400, { success: false, error: 'niveau invalide (bac ou brevet)' });
      return;
    }
    if (filtres.nature && !NATURES_EPREUVES.includes(filtres.nature)) {
      sendJson(res, 400, { success: false, error: 'nature invalide (national, departemental ou blanc)' });
      return;
    }

    const resultat = epreuves.listerEpreuvesTypesPagines(filtres, {
      page: url.searchParams.get('page'),
      limite: url.searchParams.get('limite')
    });

    sendJson(res, 200, {
      success: true,
      epreuves: resultat.epreuves,
      total: resultat.total,
      page: resultat.page,
      pages: resultat.pages,
      limite: resultat.limite,
      matieres: resultat.facettes.matieres,
      annees: resultat.facettes.annees,
      classes: resultat.facettes.classes,
      series: resultat.facettes.series,
      natures: resultat.facettes.natures
    });
  } catch (error) {
    console.error('handleListerEpreuvesTypes error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

async function handleTelechargerEpreuveType(req, res, nomFichier) {
  try {
    if (!(await exigerEleve(req, res))) return;
    epreuves.servirEpreuveType(req, res, nomFichier);
  } catch (error) {
    console.error('handleTelechargerEpreuveType error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// Mémoire courte du catalogue base : quand la table « epreuves » est absente
// ou vide, la requête PostgREST mettait ~10 s à échouer à CHAQUE chargement de
// l'onglet. On garde le résultat 30 s (y compris « vide ») et on borne l'appel.
const cacheCatalogueEpreuves = new Map();
const CACHE_EPREUVES_MS = 30 * 1000;
const DELAI_MAX_BASE_EPREUVES_MS = 3000;

function avecDelaiMaximum(promesse, ms, repli) {
  return Promise.race([
    promesse.catch(() => repli),
    new Promise(resolve => setTimeout(() => resolve(repli), ms))
  ]);
}

// ── Épreuves : catalogue public (sujets gratuits, corrigés payants) ──
async function handleGetEpreuves(req, res) {
  try {
    const entitlements = await exigerEleve(req, res);
    if (!entitlements) return;
    const url = new URL(req.url, `http://${req.headers.host}`);
    const filtres = {
      pays: sanitizeString(url.searchParams.get('pays') || '', 3).toUpperCase(),
      niveau: sanitizeString(url.searchParams.get('niveau') || '', 10).toLowerCase(),
      classe: sanitizeString(url.searchParams.get('classe') || '', 10),
      serie: sanitizeString(url.searchParams.get('serie') || '', 10),
      matiere: sanitizeString(url.searchParams.get('matiere') || '', 60),
      type: sanitizeString(url.searchParams.get('type') || '', 10),
      nature: sanitizeString(url.searchParams.get('nature') || '', 20).toLowerCase(),
      annee: sanitizeString(url.searchParams.get('annee') || '', 4),
      q: sanitizeString(url.searchParams.get('q') || '', 80)
    };
    if (filtres.pays && !validatePaysCode(filtres.pays)) {
      sendJson(res, 400, { success: false, error: 'code pays invalide' });
      return;
    }
    if (filtres.niveau && !validateNiveau(filtres.niveau)) {
      sendJson(res, 400, { success: false, error: 'niveau invalide (bac ou brevet)' });
      return;
    }
    if (filtres.nature && !NATURES_EPREUVES.includes(filtres.nature)) {
      sendJson(res, 400, { success: false, error: 'nature invalide (national, departemental ou blanc)' });
      return;
    }

    // Catalogue base : cache 30 s + délai maximal, sinon la requête en échec
    // (table absente) bloquait l'onglet une dizaine de secondes.
    const cleCache = JSON.stringify(filtres);
    const enCache = cacheCatalogueEpreuves.get(cleCache);
    let rows;
    if (enCache && Date.now() - enCache.moment < CACHE_EPREUVES_MS) {
      rows = enCache.rows;
    } else {
      rows = await avecDelaiMaximum(
        epreuves.listerEpreuves(filtres, { restGet: payments.supabaseRestGet }),
        DELAI_MAX_BASE_EPREUVES_MS,
        []
      );
      if (!Array.isArray(rows)) rows = [];
      cacheCatalogueEpreuves.set(cleCache, { moment: Date.now(), rows });
    }

    // Les corrections (solution rédigée) sont jointes à part : elles ne sont
    // exposées qu'aux élèves qui ont les droits.
    const corrections = await epreuves.chargerCorrections(rows.map(r => r.id), { restGet: payments.supabaseRestGet });
    const catalogue = rows.map(row => epreuves.epreuvePublique(row, entitlements, corrections[String(row.id)]));

    // Repli : si la base ne renvoie aucune épreuve (table « epreuves » pas
    // encore créée par la migration, ou campagne pas encore publiée), on sert
    // les épreuves types — des documents originaux versionnés dans le dépôt.
    // L'onglet Épreuves de l'élève n'est ainsi jamais vide.
    // La base est-elle réellement vide (table absente ou campagne pas
    // publiée) ? Un résultat vide après filtrage ne suffit pas : sinon un
    // filtre qui ne sélectionne rien (série A alors que la base n'a que la
    // série C) basculait sur tout le catalogue des épreuves types.
    let baseVide = rows.length === 0;
    if (baseVide && Object.values(filtres).some(Boolean)) {
      const cleVide = '{}';
      const videEnCache = cacheCatalogueEpreuves.get(cleVide);
      let rowsVides;
      if (videEnCache && Date.now() - videEnCache.moment < CACHE_EPREUVES_MS) {
        rowsVides = videEnCache.rows;
      } else {
        rowsVides = await avecDelaiMaximum(
          epreuves.listerEpreuves({}, { restGet: payments.supabaseRestGet }),
          DELAI_MAX_BASE_EPREUVES_MS,
          []
        );
        if (!Array.isArray(rowsVides)) rowsVides = [];
        cacheCatalogueEpreuves.set(cleVide, { moment: Date.now(), rows: rowsVides });
      }
      baseVide = rowsVides.length === 0;
    }

    let source = 'base';
    // Repli sur les épreuves types, lui aussi filtré et paginé (une page
    // suffit à l'élève, le reste arrive au clic sur « Voir plus »).
    // Le front charge ces documents par /v1/epreuves-types : il envoie
    // `repli=0` pour ne pas recevoir deux fois la même première page.
    const repli = (!baseVide || catalogue.length || url.searchParams.get('repli') === '0')
      ? null
      : epreuves.listerEpreuvesTypesPagines(filtres, {
        page: url.searchParams.get('page'),
        limite: url.searchParams.get('limite')
      });
    const surRepli = Boolean(repli && repli.total);
    if (surRepli) {
      catalogue.push(...repli.epreuves);
      source = 'epreuves-types';
    }
    const facettes = surRepli ? repli.facettes : null;

    // Les listes disponibles (pour les filtres du front).
    const matieres = facettes ? facettes.matieres : Array.from(new Set(catalogue.map(e => e.matiere))).sort();
    const annees = facettes ? facettes.annees : Array.from(new Set(catalogue.map(e => e.annee).filter(Boolean))).sort((a, b) => b - a);
    const classes = facettes ? facettes.classes : Array.from(new Set(catalogue.map(e => e.classe).filter(Boolean))).sort();
    const series = facettes ? facettes.series : Array.from(new Set(catalogue.map(e => e.serie).filter(Boolean))).sort();
    const natures = facettes ? facettes.natures : Array.from(new Set(catalogue.map(e => e.nature || 'national'))).sort();

    sendJson(res, 200, {
      success: true,
      epreuves: catalogue,
      // Pagination : total AVANT découpe, page courante et nombre de pages
      // (le catalogue de la base est servi en entier : une seule page).
      total: surRepli ? repli.total : catalogue.length,
      page: surRepli ? repli.page : 1,
      pages: surRepli ? repli.pages : 1,
      limite: surRepli ? repli.limite : catalogue.length,
      // « base » : la campagne vient de la base. « epreuves-types » : c'est le
      // repli sur les documents originaux du dépôt (la base est vide ou pas
      // encore migrée). Le front s'en sert pour ne pas montrer deux fois la
      // même liste.
      source,
      matieres,
      annees,
      classes,
      series,
      natures,
      // L'élève sait tout de suite ce qu'il a déjà débloqué.
      debloquees: entitlements && entitlements.epreuves ? Array.from(entitlements.epreuves) : []
    });
  } catch (error) {
    console.error('handleGetEpreuves error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Santé du service ────────────────────────────────────────────────────
// GET /health — contrôle rapide et public : le site répond-il ? la base
// est-elle joignable ? C'est le point d'entrée des surveillances externes
// (et des « ping » qui évitent le démarrage à froid de l'instance).
async function handleHealth(req, res) {
  const debut = Date.now();
  let base = 'inconnue';
  try {
    const url = `${(process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, '')}/rest/v1/niveaux?select=code&limit=1`;
    const r = await fetchDelai(url, {
      headers: {
        apikey: process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY,
        Authorization: `Bearer ${process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY}`
      }
    }, 5000);
    base = r.ok ? 'ok' : `HTTP ${r.status}`;
  } catch (e) {
    base = 'injoignable';
  }
  const sante = base === 'ok';
  sendJson(res, sante ? 200 : 503, {
    success: sante,
    service: 'revisy',
    version: process.env.RENDER_GIT_COMMIT || 'local',
    base,
    uptimeSecondes: Math.round(process.uptime()),
    ms: Date.now() - debut,
    horodatage: new Date().toISOString()
  });
}

// ── Génération automatique d'une épreuve (admin) ────────────────────
// Le programme vient de la base (curriculum_sequences) ; le modèle rédige
// le sujet et le corrigé ; le contenu est stocké et rendu à la volée.
// Un corrigé payant reste « non validé » tant qu'un humain ne l'a pas relu.
async function handleAdminGenererEpreuve(req, res) {
  const entitlements = await exigerAdmin(req, res);
  if (!entitlements) return;

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const pays = sanitizeString(body.pays || 'BJ', 3).toUpperCase();
  const niveau = sanitizeString(body.niveau || 'bac', 10).toLowerCase();
  const classe = sanitizeString(body.classe || '', 10);
  const serie = sanitizeString(body.serie || '', 10).toUpperCase();
  const matiere = sanitizeString(body.matiere || '', 60);
  const type = sanitizeString(body.type || 'sujet', 10) === 'corrige' ? 'corrige' : 'sujet';
  const annee = Number(body.annee) > 0 ? Math.round(Number(body.annee)) : new Date().getFullYear();

  if (!matiere) {
    sendJson(res, 400, { success: false, error: 'matière obligatoire' });
    return;
  }
  if (!validatePaysCode(pays)) {
    sendJson(res, 400, { success: false, error: 'code pays invalide' });
    return;
  }
  if (!validateNiveau(niveau)) {
    sendJson(res, 400, { success: false, error: 'niveau invalide (bac ou brevet)' });
    return;
  }

  // Programme : la base d'abord, le référentiel local en repli.
  const ctx = resolveContext({ code: pays }) || CONTEXTS[DEFAULT_CODE];
  let topics = [];
  let sourceProgramme = 'référentiel local';
  try {
    const programme = await getAdminProgram(matiere, niveau, serie || null, ctx);
    if (programme && Array.isArray(programme.sequences) && programme.sequences.length) {
      topics = programme.sequences
        .map(s => String(s).split('\n')[0].trim())
        .filter(Boolean);
      if (topics.length) sourceProgramme = 'programme en base';
    }
  } catch (e) {
    console.warn('[Génération IA] programme en base indisponible:', e.message);
  }
  if (!topics.length) {
    const curriculum = (ctx && ctx.curriculum) || {};
    const niveauCurri = curriculum[niveau] || {};
    const bloc = niveauCurri[matiere];
    if (Array.isArray(bloc)) topics = bloc.slice();
    else if (bloc && typeof bloc === 'object') {
      const cle = serie || Object.keys(bloc)[0];
      if (Array.isArray(bloc[cle])) topics = bloc[cle].slice();
    }
  }

  const resultat = await epreuvesIA.genererEpreuve({
    pays, niveau, classe, serie: serie || null, matiere, type, annee,
    bareme: Number(body.bareme) > 0 ? Number(body.bareme) : undefined,
    price: Number(body.price) > 0 ? Number(body.price) : undefined,
    topics
  }, {
    callGemini,
    extractJson,
    restWrite: payments.supabaseRestWrite,
    model: GEMINI_MODEL
  });

  if (!resultat.ok) {
    sendJson(res, 422, {
      success: false,
      error: resultat.erreurs && resultat.erreurs.length ? resultat.erreurs.join(' · ') : 'génération impossible',
      erreurs: resultat.erreurs || [],
      quota: etatQuotaIA()
    });
    return;
  }

  await journaliserAdmin(entitlements && entitlements.userId, 'epreuve_generee', resultat.slug || resultat.epreuve, {
    matiere, niveau, classe, serie: serie || null, type, annee,
    modele: resultat.modele || ''
  });

  sendJson(res, 200, {
    success: true,
    id: resultat.epreuve,
    slug: resultat.slug,
    titre: resultat.titre,
    nbExercices: resultat.nbExercices,
    modele: resultat.modele || '',
    sourceProgramme,
    // Un corrigé payant attend la relecture humaine : on le dit clairement.
    validationRequise: type === 'corrige',
    quota: etatQuotaIA()
  });
}

// ── Téléchargement d'une épreuve : le serveur vérifie les droits ─────
// Une épreuve non payée ne renvoie JAMAIS d'URL : 402 et c'est tout.
async function handleTelechargerEpreuve(req, res, epreuveId) {
  try {
    if (!(await exigerEleve(req, res))) return;
    if (!validateUuid(epreuveId)) {
      sendJson(res, 400, { success: false, error: 'identifiant d\'épreuve invalide' });
      return;
    }
    const row = await epreuves.epreuveParId(epreuveId, { restGet: payments.supabaseRestGet });
    if (!row || row.published === false) {
      sendJson(res, 404, { success: false, error: 'Épreuve introuvable' });
      return;
    }

    const entitlements = await getEntitlements(req);
    if (!epreuves.aAcces(row, entitlements)) {
      const paysEpreuve = String(row.pays || '').toUpperCase();
      const paysEleve = String((entitlements && entitlements.pays) || '').toUpperCase();
      const prixEtranger = paysEpreuve && paysEleve && paysEpreuve !== paysEleve ? 200 : (Number(row.price) || 0);
      sendJson(res, 402, {
        success: false,
        code: 'PAIEMENT_REQUIS',
        error: 'Épreuve payante : débloque-la pour la télécharger',
        price: prixEtranger,
        titre: row.titre,
        epreuveId: row.id
      });
      return;
    }

    const lien = await epreuves.resoudreLienFichier(row, {});
    if (!lien.ok) {
      sendJson(res, 503, { success: false, error: lien.error || 'Fichier momentanément indisponible' });
      return;
    }

    // Journal : l'admin doit savoir quel élève a téléchargé quoi.
    const userId = entitlements && entitlements.userId ? entitlements.userId : null;
    await epreuves.journaliser(userId, row.id, 'telechargement', {
      write: payments.supabaseRestWrite
    });

    if (lien.mode === 'local') {
      // Le fichier est servi par le serveur après contrôle des droits.
      const nomFichier = epreuves.nomFichier(row);
      epreuves.servirFichierLocal(req, res, lien.chemin, nomFichier, row.format);
      return;
    }
    if (lien.mode === 'genere') {
      // Contenu généré : le PDF est rendu à la volée depuis la base.
      // Rien n'est stocké sur disque, donc rien n'est perdu au redémarrage.
      try {
        const buffer = rendreBlocsPdf(lien.blocs, {
          titre: row.titre || 'Épreuve',
          sujet: `${row.matiere || ''} — ${row.annee || ''}`.trim()
        });
        const nomFichier = epreuves.nomFichier(row);
        res.writeHead(200, {
          'Content-Type': 'application/pdf',
          'Content-Length': buffer.length,
          'Content-Disposition': `inline; filename="${nomFichier}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=300'
        });
        res.end(buffer);
      } catch (e) {
        console.error('Rendu du contenu généré impossible:', e.message);
        sendJson(res, 503, { success: false, error: 'Document momentanément indisponible' });
      }
      return;
    }
    sendJson(res, 200, {
      success: true,
      url: lien.url,
      mode: lien.mode,
      expireDans: lien.expireDans || null,
      nom: row.fichier_nom || null
    });
  } catch (error) {
    console.error('handleTelechargerEpreuve error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Consulter le corrigé (solution rédigée, barème, difficulté) ─────
// C'est l'argumentaire de vente : l'élève voit ce qu'il va obtenir
// (barème, difficulté, validation) AVANT de payer, et la solution
// rédigée seulement APRÈS.
async function handleConsulterEpreuve(req, res, epreuveId) {
  try {
    if (!validateUuid(epreuveId)) {
      sendJson(res, 400, { success: false, error: 'identifiant d\'épreuve invalide' });
      return;
    }
    const row = await epreuves.epreuveParId(epreuveId, { restGet: payments.supabaseRestGet });
    if (!row || row.published === false) {
      sendJson(res, 404, { success: false, error: 'Épreuve introuvable' });
      return;
    }
    const entitlements = await getEntitlements(req);
    const correction = await epreuves.chargerCorrection(epreuveId, { restGet: payments.supabaseRestGet });
    const vue = epreuves.epreuvePublique(row, entitlements, correction);

    if (!vue.accessible) {
      sendJson(res, 402, {
        success: false,
        code: 'PAIEMENT_REQUIS',
        error: 'Corrigé payant : débloque-le pour le consulter',
        price: vue.price,
        titre: vue.titre,
        epreuveId: row.id,
        // Aperçu de ce qui sera acheté (jamais la solution).
        apercu: {
          bareme: vue.bareme,
          difficulte: vue.difficulte,
          validee: vue.validee,
          pages: vue.pages,
          matiere: vue.matiere,
          annee: vue.annee
        }
      });
      return;
    }

    if (vue.aSolution) {
      await epreuves.journaliser(entitlements && entitlements.userId, row.id, 'consultation', {
        write: payments.supabaseRestWrite
      });
    }

    sendJson(res, 200, { success: true, epreuve: vue });
  } catch (error) {
    console.error('handleConsulterEpreuve error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Signaler une erreur sur un corrigé ──────────────────────────────
// Le garde-fou qui garantit qu'un corrigé payé reste juste : l'élève
// signale, l'admin corrige, le circuit est tracé.
async function handleSignalerEpreuve(req, res, epreuveId) {
  try {
    if (!validateUuid(epreuveId)) {
      sendJson(res, 400, { success: false, error: 'identifiant d\'épreuve invalide' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { success: false, error: 'JSON invalide' });
      return;
    }
    const message = cleanText(body.message, 1200);
    if (message.length < 10) {
      sendJson(res, 400, { success: false, error: 'Décrivez l\'erreur en quelques mots (10 caractères minimum)' });
      return;
    }
    const row = await epreuves.epreuveParId(epreuveId, { restGet: payments.supabaseRestGet });
    if (!row) {
      sendJson(res, 404, { success: false, error: 'Épreuve introuvable' });
      return;
    }
    const token = getBearerToken(req);
    const entitlements = await getEntitlements(req);
    const userId = entitlements && entitlements.userId ? entitlements.userId : null;
    const write = await payments.userRestWrite(token, '/rest/v1/epreuves_signalements', 'POST', {
      epreuve_id: row.id,
      user_id: userId,
      message
    });
    if (!write.ok) {
      sendJson(res, 500, { success: false, error: 'Signalement impossible pour le moment' });
      return;
    }
    await epreuves.journaliser(userId, row.id, 'signalement', { write: payments.supabaseRestWrite });
    sendJson(res, 200, { success: true });
  } catch (error) {
    console.error('handleSignalerEpreuve error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : enregistrer une question dans un chapitre ────────
//
// Une question n'est acceptée que si elle est complète :
//   - un QCM exige au moins 4 options, distinctes et non vides ;
//   - un Vrai / Faux exige exactement 2 options ;
//   - la question est rattachée à un chapitre RÉEL du programme ;
//   - l'écriture se fait avec la clé service (le navigateur n'écrit rien).
const OPTIONS_QCM_MIN = 4;

function validerOptionsQuestion(type, options, correctIndex) {
  const problemes = [];
  const liste = Array.isArray(options) ? options : [];
  // Un exercice à résoudre (énoncé + solution) n'a pas d'options.
  if (type === 'resolution') return problemes;
  if (type === 'vf') {
    if (liste.length !== 2) problemes.push('Un Vrai / Faux attend exactement 2 options.');
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 1) {
      problemes.push('La bonne réponse du Vrai / Faux est invalide.');
    }
  } else {
    if (liste.length < OPTIONS_QCM_MIN) {
      problemes.push(`Un QCM exige au moins ${OPTIONS_QCM_MIN} options (${liste.length} fournie(s)).`);
    }
    const normalisees = liste.map(o => String(o).toLowerCase().trim());
    if (new Set(normalisees).size !== normalisees.length) {
      problemes.push('Les options doivent être toutes différentes.');
    }
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= liste.length) {
      problemes.push('La bonne réponse est invalide.');
    }
  }
  return problemes;
}

async function handleAdminAddExercice(req, res) {
  const entitlements = await exigerAdmin(req, res);
  if (!entitlements) return;
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { success: false, error: 'JSON invalide' });
    return;
  }

  const niveau = sanitizeString(body.niveau || 'bac', 10).toLowerCase() === 'brevet' ? 'brevet' : 'bac';
  const classe = sanitizeString(body.classe || '', 40);
  const serie = niveau === 'bac' ? (sanitizeString(body.serie || '', 10) || null) : null;
  const subject = sanitizeString(body.subject || '', 80);
  const sa = sanitizeString(body.sa || '', 60);
  const chapitre = sanitizeString(body.chapitre || '', 180);
  const question = cleanText(body.question || '', 500);
  const type = ['vf', 'resolution'].includes(body.type) ? body.type : 'qcm';
  const explication = cleanText(body.explication || '', 600);
  const solution = cleanText(body.solution || '', 4000);
  const options = (Array.isArray(body.options) ? body.options : [])
    .map(o => cleanText(o || '', 200))
    .filter(o => o !== '');
  const correctIndex = Number.isInteger(body.correctIndex) ? body.correctIndex : -1;

  if (!subject) {
    sendJson(res, 400, { success: false, error: 'Matière manquante.' });
    return;
  }
  if (!question) {
    sendJson(res, 400, { success: false, error: 'Énoncé manquant.' });
    return;
  }
  if (!chapitre) {
    sendJson(res, 400, { success: false, error: 'Chapitre manquant : choisis la SA puis le chapitre.' });
    return;
  }

  const problemes = validerOptionsQuestion(type, options, correctIndex);
  if (problemes.length) {
    sendJson(res, 400, { success: false, error: problemes[0], problemes });
    return;
  }

  // Le chapitre doit exister dans le programme officiel de la matière.
  const ctx = contextFromRequest(req, body);
  const row = await findChapterRow(req, null, chapitre, subject, niveau, serie, ctx);
  if (!row || !row.id) {
    sendJson(res, 404, {
      success: false,
      code: 'CHAPTER_NOT_FOUND',
      error: 'Chapitre introuvable dans le programme de cette matière.'
    });
    return;
  }

  // Ajout à la banque d'exercices du chapitre (écriture serveur).
  const lu = await payments.supabaseRestGet(
    `/rest/v1/chapters?id=eq.${encodeURIComponent(row.id)}&select=id,title,exercices&limit=1`
  );
  const existants = (lu && lu[0] && Array.isArray(lu[0].exercices)) ? lu[0].exercices : [];
  const lettre = String.fromCharCode(97 + correctIndex);
  const exercice = {
    consigne: sa ? `Exercice — ${sa}` : 'Exercice',
    question,
    type,
    options: type === 'resolution' ? [] : options.map((o, i) => `${String.fromCharCode(97 + i)}) ${o}`),
    correctOption: type === 'vf' ? (correctIndex === 1 ? 'faux' : 'vrai') : (type === 'resolution' ? '' : lettre),
    correctIndex: type === 'resolution' ? -1 : correctIndex,
    explication: explication || '',
    solution: type === 'resolution' ? solution : '',
    classe,
    serie: serie || null,
    sa: sa || null,
    chapitre: row.title || chapitre,
    source: 'admin',
    created_at: new Date().toISOString()
  };

  const write = await payments.supabaseRestWrite(
    `/rest/v1/chapters?id=eq.${encodeURIComponent(row.id)}`,
    'PATCH',
    { exercices: existants.concat([exercice]) }
  );
  if (!write.ok) {
    console.error('[ADMIN] Enregistrement de la question impossible :', write.error);
    sendJson(res, 500, { success: false, error: 'Enregistrement impossible' });
    return;
  }

  await journaliserAdmin(entitlements && entitlements.userId, 'exercice_cree', row.title || chapitre, {
    subject, niveau, serie, sa, type, options: options.length
  });

  sendJson(res, 200, {
    success: true,
    exercice,
    chapitre: row.title || chapitre,
    total: existants.length + 1
  });
}

// ── Administration : refuse l'accès aux non-admins ──────────────────
//
// Trois contrôles, tous côté serveur :
//   1. un jeton valide est obligatoire (401) ;
//   2. le rôle « admin » est lu en BASE (jamais dans une requête) ;
//   3. un code de vérification email à 6 chiffres doit avoir été validé.
async function exigerAdmin(req, res) {
  const entitlements = await getEntitlements(req);
  const chemin = String(req.url || '').split('?')[0];
  const ip = getClientIp(req);
  if (!entitlements) {
    try { securite.declencher('admin_auth_requise', 'moyen', `Accès admin sans authentification: ${chemin}`, ip, chemin, { restWrite: payments.supabaseRestWrite }); } catch (_) {}
    sendJson(res, 401, { success: false, code: 'NON_AUTHENTIFIE', error: 'Authentification requise' });
    return null;
  }
  if (!entitlements.isAdmin) {
    try {
      securite.declencher('admin_refuse_non_autorise', 'eleve',
        `Accès admin refusé (non autorisé): ${entitlements.email || entitlements.userId} -> ${chemin}`,
        ip, chemin,
        { restWrite: payments.supabaseRestWrite, identifiant: String(entitlements.userId || '') }
      );
    } catch (_) {}
    console.warn('[SECURITE] Accès admin refusé:', entitlements.email, chemin);
    sendJson(res, 403, { success: false, code: 'NON_ADMIN', error: 'Réservé à l\'administration' });
    return null;
  }
  // Vérification par code email : l'accès admin exige un code à 6 chiffres
  // envoyé à l'adresse de l'administrateur et validé.
  const mfa = mfaSatisfait(entitlements);
  if (!mfa.ok) {
    try {
      securite.declencher('admin_verification_email_requise', 'moyen',
        `Accès admin bloqué (code email non validé): ${entitlements.email || entitlements.userId} -> ${chemin}`,
        ip, chemin,
        { restWrite: payments.supabaseRestWrite, identifiant: String(entitlements.userId || '') }
      );
    } catch (_) {}
    sendJson(res, 403, {
      success: false,
      code: 'MFA_REQUIS',
      error: 'Vérification email requise : validez le code à 6 chiffres envoyé à votre adresse administrateur.',
      mfa: {
        raison: mfa.raison || 'code_email_requis',
        valide: false,
        requis: true
      }
    });
    return null;
  }

  // Validation propriétaire requise (email d'approbation) pour les 2 admins.
  const approval = await ensureAdminLoginApproval(entitlements, req).catch((e) => ({ ok: false, required: true, error: e && e.message }));
  if (ADMIN_LOGIN_APPROVAL_REQUIRED && !approval.ok) {
    sendJson(res, 403, {
      success: false,
      code: 'ADMIN_APPROVAL_REQUIRED',
      error: approval.emailSent === false && ADMIN_APPROVAL_FAIL_CLOSED
        ? 'Validation propriétaire requise : l’email de confirmation n’a pas pu être envoyé. Accès admin bloqué (fail-closed).'
        : 'Validation propriétaire requise : un email de confirmation a été envoyé. L’accès admin sera autorisé après validation.',
      approval: {
        required: true,
        pending: Boolean(approval.pending),
        approved: Boolean(approval.approved),
        emailSent: Boolean(approval.emailSent),
        expiresAt: approval.approval ? approval.approval.expires_at : null
      }
    });
    return null;
  }

  return entitlements;
}

/**
 * Journalise une action d'administration (qui, quoi, quand).
 * Silencieux en cas d'échec : un journal ne doit jamais bloquer une action.
 */
async function journaliserAdmin(userId, action, cible, details) {
  try {
    const write = await payments.supabaseRestWrite('/rest/v1/admin_journal', 'POST', {
      user_id: userId || null,
      action,
      cible: cible || null,
      details: details || null
    });
    return Boolean(write && write.ok);
  } catch (e) {
    console.warn('[ADMIN] journal impossible:', e.message);
    return false;
  }
}

// ── Approbation propriétaire pour connexion admin (2 admins) ─────────
const ADMIN_APPROVAL_TTL_MINUTES = Math.max(2, Math.min(60, Number(process.env.ADMIN_APPROVAL_TTL_MINUTES || 10)));
const ADMIN_APPROVAL_FAIL_CLOSED = String(process.env.ADMIN_APPROVAL_FAIL_CLOSED || 'on').toLowerCase() !== 'off';
const ADMIN_APPROVAL_OWNER_EMAILS = (process.env.ADMIN_APPROVAL_OWNER_EMAILS || ADMIN_EMAILS.join(','))
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const ADMIN_APPROVAL_EMAIL_PROVIDER = String(process.env.ADMIN_APPROVAL_EMAIL_PROVIDER || '').trim().toLowerCase(); // resend | console | ''
const RESEND_API_KEY = String(process.env.RESEND_API_KEY || '').trim();
// Intention déclarée : elle n'est appliquée que si le fournisseur est prêt.
const ADMIN_LOGIN_APPROVAL_DEMANDE = String(process.env.ADMIN_LOGIN_APPROVAL_REQUIRED || 'on').toLowerCase() !== 'off';

// Un envoi d'e-mail d'approbation ne doit jamais bloquer la connexion admin :
// au-delà de ce délai, on considère Resend injoignable et on échoue proprement
// (fail-closed, avec un message explicite).
const RESEND_TIMEOUT_MS = Math.max(2000, Math.min(30000, Number(process.env.RESEND_TIMEOUT_MS || 10000)));
const MAIL_FROM = String(process.env.MAIL_FROM || process.env.SMTP_FROM || 'Revisy <no-reply@revisy.app>').trim();
// La double validation ne peut fonctionner que si un e-mail peut réellement
// partir. Tant que le fournisseur n'est pas utilisable (RESEND_API_KEY ou
// MAIL_FROM absents), l'exiger enfermerait les 2 admins dehors : la demande
// est donc suspendue (la vérification email du code admin reste exigée).
const ADMIN_APPROVAL_FOURNISSEUR_PRET = ADMIN_APPROVAL_EMAIL_PROVIDER === 'console'
  || (ADMIN_APPROVAL_EMAIL_PROVIDER === 'resend' && Boolean(RESEND_API_KEY) && Boolean(MAIL_FROM));
const ADMIN_LOGIN_APPROVAL_REQUIRED = ADMIN_LOGIN_APPROVAL_DEMANDE && ADMIN_APPROVAL_FOURNISSEUR_PRET;
const ADMIN_APPROVAL_DEV_ECHO = String(process.env.ADMIN_APPROVAL_DEV_ECHO || '').toLowerCase() === 'on';
const adminApprovalMem = new Map(); // fallback mémoire {id -> record}

function hashApprovalToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}
function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}
function nowIso() { return new Date().toISOString(); }
function approvalExpired(rec) {
  return !rec || !rec.expires_at || new Date(rec.expires_at).getTime() <= Date.now();
}
function baseUrlFromReq(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-for-host'] || req.headers.host || 'localhost:5000').split(',')[0].trim();
  return `${proto}://${host}`;
}

async function approvalStoreWrite(record) {
  // Tentative Supabase (service role) puis fallback mémoire.
  try {
    if (payments && payments.supabaseRestWrite) {
      const r = await payments.supabaseRestWrite('/rest/v1/admin_login_approvals', 'POST', record);
      if (r && r.ok) return { ok: true, store: 'supabase', data: r.data };
    }
  } catch (e) {
    console.warn('[ADMIN_APPROVAL] écriture Supabase échouée:', e && e.message);
  }
  adminApprovalMem.set(record.id, Object.assign({}, record));
  return { ok: true, store: 'memory', data: record };
}

async function approvalStorePatch(id, patch) {
  try {
    if (payments && payments.supabaseRestWrite) {
      const r = await payments.supabaseRestWrite(`/rest/v1/admin_login_approvals?id=eq.${encodeURIComponent(id)}`, 'PATCH', patch);
      if (r && r.ok) return { ok: true, store: 'supabase' };
    }
  } catch (e) {
    console.warn('[ADMIN_APPROVAL] patch Supabase échoué:', e && e.message);
  }
  const cur = adminApprovalMem.get(id);
  if (cur) { adminApprovalMem.set(id, Object.assign({}, cur, patch)); return { ok: true, store: 'memory' }; }
  return { ok: false };
}

/**
 * Les 2 administrateurs officiels qui doivent confirmer CHACUN leur tour.
 * Sans la double liste configurée, la double validation n'a pas de sens :
 * l'appelant refuse alors l'accès (fail-closed) au lieu d'accepter un seul clic.
 */
function ownersApprobateurs() {
  const liste = (ADMIN_APPROVAL_OWNER_EMAILS.length ? ADMIN_APPROVAL_OWNER_EMAILS : ADMIN_EMAILS)
    .map(e => String(e || '').trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(liste)];
}

/** Toutes les lignes d'approbation d'un compte (Supabase + mémoire). */
async function approvalStoreListByUser(userId) {
  const parId = new Map();
  try {
    if (payments && payments.supabaseRestGet) {
      const rows = await payments.supabaseRestGet(`/rest/v1/admin_login_approvals?user_id=eq.${encodeURIComponent(userId)}&order=created_at.desc&limit=20`);
      if (Array.isArray(rows)) rows.forEach(r => parId.set(String(r.id), r));
    }
  } catch (e) {
    console.warn('[ADMIN_APPROVAL] lecture Supabase échouée:', e && e.message);
  }
  for (const rec of adminApprovalMem.values()) {
    if (String(rec.user_id) === String(userId)) parId.set(String(rec.id), Object.assign({}, rec));
  }
  return [...parId.values()].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

/** Regroupe les lignes d'approbation par demande (une demande = 1 lien par admin). */
function demandesParGroupe(lignes) {
  const groupes = new Map();
  for (const ligne of lignes || []) {
    const cle = String((ligne.details || {}).requestId || ligne.id);
    if (!groupes.has(cle)) groupes.set(cle, []);
    groupes.get(cle).push(ligne);
  }
  return groupes;
}

/**
 * État d'une demande à partir de ses votes : approuvée seulement si TOUS
 * les administrateurs officiels ont confirmé. Un seul refus annule tout.
 */
function evaluerDemande(lignes) {
  const votes = new Map();
  for (const ligne of lignes || []) {
    const qui = String((ligne.details || {}).approver || '').trim().toLowerCase();
    votes.set(qui || `legacy:${ligne.id}`, ligne);
  }
  const legacy = [...votes.entries()].find(([cle]) => cle.startsWith('legacy:'));
  if (legacy) {
    // Lien émis avant la double validation : il reste valable tel quel
    // (une seule confirmation), pour ne pas casser une demande en cours.
    const ligne = legacy[1];
    let statut = ligne.status;
    if (statut === 'pending' && approvalExpired(ligne)) statut = 'expired';
    if (statut === 'approved' && approvalExpired(ligne)) statut = 'expired';
    return { statut, requis: 1, approuves: statut === 'approved' ? 1 : 0, votes: [], expireLe: ligne.expires_at || null };
  }
  const attendus = ownersApprobateurs();
  const detail = [];
  let approuves = 0;
  let refuse = false;
  let perime = false;
  for (const email of attendus) {
    const ligne = votes.get(email);
    let statut = 'absent';
    if (ligne) {
      if (ligne.status === 'denied' || ligne.status === 'revoked') statut = 'refuse';
      else if (ligne.status === 'approved' && !approvalExpired(ligne)) statut = 'approuve';
      else if (ligne.status === 'pending' && !approvalExpired(ligne)) statut = 'en_attente';
      else statut = 'expire';
    }
    if (statut === 'approuve') approuves++;
    if (statut === 'refuse') refuse = true;
    if (statut === 'expire') perime = true;
    detail.push({ email, statut, decideLe: ligne ? ligne.decided_at || null : null });
  }
  const statut = refuse ? 'denied' : (attendus.length && approuves >= attendus.length ? 'approved' : (perime ? 'expired' : 'pending'));
  const expireLe = (lignes || []).map(l => l.expires_at).filter(Boolean).sort()[0] || null;
  return { statut, requis: attendus.length, approuves, votes: detail, expireLe };
}

async function approvalStoreFindByTokenHash(tokenHash) {
  try {
    if (payments && payments.supabaseRestGet) {
      const rows = await payments.supabaseRestGet(`/rest/v1/admin_login_approvals?token_hash=eq.${encodeURIComponent(tokenHash)}&order=created_at.desc&limit=1`);
      if (Array.isArray(rows) && rows[0]) return rows[0];
    }
  } catch (e) {
    console.warn('[ADMIN_APPROVAL] recherche token Supabase échouée:', e && e.message);
  }
  for (const rec of adminApprovalMem.values()) {
    if (rec.token_hash === tokenHash) return rec;
  }
  return null;
}

async function sendApprovalEmail({ to, approver, adminEmail, ip, userAgent, approveUrl, denyUrl, expiresAt }) {
  const subject = `[Revisy] Double validation requise — connexion admin`;
  const text = [
    `Tentative de connexion admin détectée.`,
    ``,
    `Compte admin: ${adminEmail}`,
    `Administrateur sollicité: ${approver || to}`,
    `IP: ${ip || 'inconnue'}`,
    `Appareil: ${userAgent || 'inconnu'}`,
    `Expiration: ${expiresAt}`,
    ``,
    `APPROUVER: ${approveUrl}`,
    `REFUSER: ${denyUrl}`,
    ``,
    `IMPORTANT : les 2 administrateurs officiels doivent confirmer.`,
    `Une seule approbation ne suffit pas : l'accès reste bloqué tant que le second administrateur n'a pas confirmé.`,
    ``,
    `Si vous n'êtes pas à l'origine de cette demande, refusez et vérifiez la sécurité du compte.`
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a;max-width:640px">
    <h2 style="margin:0 0 12px">Validation requise — connexion admin Revisy</h2>
    <p>Une tentative de connexion à l’espace administration a été détectée.</p>
    <table style="border-collapse:collapse;margin:12px 0"><tbody>
      <tr><td style="padding:4px 8px;color:#475569">Compte admin</td><td style="padding:4px 8px"><strong>${escapeHtml(adminEmail)}</strong></td></tr>
      <tr><td style="padding:4px 8px;color:#475569">Administrateur sollicité</td><td style="padding:4px 8px"><strong>${escapeHtml(approver || String(to || ''))}</strong></td></tr>
      <tr><td style="padding:4px 8px;color:#475569">IP</td><td style="padding:4px 8px">${escapeHtml(ip || 'inconnue')}</td></tr>
      <tr><td style="padding:4px 8px;color:#475569">Appareil</td><td style="padding:4px 8px">${escapeHtml((userAgent || 'inconnu').slice(0,180))}</td></tr>
      <tr><td style="padding:4px 8px;color:#475569">Expiration</td><td style="padding:4px 8px">${escapeHtml(expiresAt)}</td></tr>
    </tbody></table>
    <p style="margin:16px 0">
      <a href="${escapeHtml(approveUrl)}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;margin-right:8px">Approuver</a>
      <a href="${escapeHtml(denyUrl)}" style="display:inline-block;background:#dc2626;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">Refuser</a>
    </p>
    <p style="background:#fef3c7;border:1px solid #fcd34d;border-radius:8px;padding:10px 12px;color:#78350f;font-size:14px">
      <strong>Double validation :</strong> les 2 administrateurs officiels doivent confirmer. Une seule approbation ne suffit pas.
    </p>
    <p style="color:#475569;font-size:13px">Si vous n’êtes pas à l’origine de cette demande, refusez immédiatement et vérifiez la sécurité du compte.</p>
  </div>`;

  const recipients = Array.isArray(to) ? to.filter(Boolean) : [to].filter(Boolean);
  if (!recipients.length) return { ok: false, error: 'Aucun destinataire configuré' };

  if (ADMIN_APPROVAL_DEV_ECHO) {
    console.warn('[ADMIN_APPROVAL][DEV_ECHO] APPROVE:', approveUrl);
    console.warn('[ADMIN_APPROVAL][DEV_ECHO] DENY:', denyUrl);
  }

  if (ADMIN_APPROVAL_EMAIL_PROVIDER === 'console') {
    console.warn('[ADMIN_APPROVAL][CONSOLE] Destinataires:', recipients.join(', '));
    console.warn('[ADMIN_APPROVAL][CONSOLE] Sujet:', subject);
    console.warn('[ADMIN_APPROVAL][CONSOLE]', text);
    return { ok: true, provider: 'console' };
  }

  if (ADMIN_APPROVAL_EMAIL_PROVIDER === 'resend') {
    if (!RESEND_API_KEY) return { ok: false, provider: 'resend', error: 'RESEND_API_KEY manquant' };
    const control = new AbortController();
    const minuteur = setTimeout(() => control.abort(), RESEND_TIMEOUT_MS);
    let resp = null;
    let data = {};
    try {
      resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ from: MAIL_FROM, to: recipients, subject, text, html }),
        signal: control.signal
      });
      data = await resp.json().catch(() => ({}));
    } catch (e) {
      const raison = e && e.name === 'AbortError'
        ? `délai dépassé (${RESEND_TIMEOUT_MS} ms)`
        : ((e && e.message) || 'erreur réseau');
      console.warn('[ADMIN_APPROVAL] Resend injoignable :', raison);
      return { ok: false, provider: 'resend', error: `Resend injoignable : ${raison}` };
    } finally {
      clearTimeout(minuteur);
    }
    if (!resp.ok) {
      const erreur = (data && (data.message || data.error)) || `HTTP ${resp.status}`;
      // Cas typique : domaine de MAIL_FROM non vérifié dans Resend (403) ou
      // clé révoquée (401). Le statut est journalisé pour ne pas chercher à
      // l'aveugle dans le dashboard.
      console.warn('[ADMIN_APPROVAL] Resend a refusé l’envoi :', resp.status, erreur);
      return { ok: false, provider: 'resend', status: resp.status, error: erreur };
    }
    const id = (data && data.id) || null;
    console.info('[ADMIN_APPROVAL] E-mail d’approbation envoyé via Resend', id ? `(id ${id})` : '');
    return { ok: true, provider: 'resend', id };
  }

  return { ok: false, error: 'Fournisseur email non configuré : renseigner ADMIN_APPROVAL_EMAIL_PROVIDER=resend + RESEND_API_KEY + MAIL_FROM' };
}

/**
 * Validation d'une connexion admin par les 2 administrateurs officiels.
 *
 * Chaque administrateur reçoit SON propre lien nominatif : un seul clic
 * n'ouvre jamais l'accès, il faut les 2 confirmations. Un refus annule
 * la demande entière. L'accès reste refusé tant que le second admin n'a
 * pas confirmé.
 */
async function ensureAdminLoginApproval(ent, req) {
  if (!ADMIN_LOGIN_APPROVAL_REQUIRED) return { ok: true, required: false };
  if (!ent || !ent.isAdmin || !ent.userId) return { ok: true, required: false };
  if (!emailAdminAutorise(ent.email)) return { ok: false, required: true, reason: 'not_official' };

  const attendus = ownersApprobateurs();
  if (attendus.length < 2) {
    const erreur = 'Double validation impossible : 2 adresses administrateur officielles sont requises';
    if (ADMIN_APPROVAL_FAIL_CLOSED) {
      return { ok: false, required: true, pending: true, emailSent: false, error: erreur, demande: { statut: 'pending', requis: attendus.length, approuves: 0, votes: [] } };
    }
  }

  const lignes = await approvalStoreListByUser(ent.userId);
  const groupes = demandesParGroupe(lignes);

  // Demande la plus récente : c'est elle qui décide de l'accès courant.
  let derniere = null;
  for (const [id, votes] of groupes) {
    const debut = votes.map(v => String(v.created_at || '')).sort().pop() || '';
    if (!derniere || debut > derniere.debut) {
      derniere = { id, votes, evaluation: evaluerDemande(votes), debut };
    }
  }

  if (derniere) {
    if (derniere.evaluation.statut === 'approved') {
      return { ok: true, required: true, approved: true, approval: derniere.votes[0], demande: derniere.evaluation };
    }
    if (derniere.evaluation.statut === 'pending') {
      const emailSent = derniere.votes.every(v => !(v.details && v.details.emailSent === false));
      return { ok: false, required: true, pending: true, approval: derniere.votes[0], demande: derniere.evaluation, emailSent };
    }
  }

  // Nouvelle demande : on périme d'abord les anciens liens encore ouverts.
  for (const votes of groupes.values()) {
    for (const v of votes) {
      if (v.status === 'pending') {
        await approvalStorePatch(v.id, { status: 'expired', decided_at: nowIso(), decided_by: 'system_nouvelle_demande' });
      }
    }
  }

  const requestId = (crypto.randomUUID ? crypto.randomUUID() : randomToken(16));
  const expiresAt = new Date(Date.now() + ADMIN_APPROVAL_TTL_MINUTES * 60 * 1000).toISOString();
  const ip = getClientIp(req);
  const ua = String(req.headers['user-agent'] || '').slice(0, 300);
  const base = baseUrlFromReq(req);
  const adminEmail = String(ent.email || '').toLowerCase();
  const created = [];

  for (const approver of attendus) {
    const token = randomToken(32);
    const rec = {
      id: (crypto.randomUUID ? crypto.randomUUID() : randomToken(16)),
      user_id: ent.userId,
      email: adminEmail,
      ip,
      user_agent: ua,
      token_hash: hashApprovalToken(token),
      status: 'pending',
      created_at: nowIso(),
      expires_at: expiresAt,
      decided_at: null,
      decided_by: null,
      decision_ip: null,
      details: { requestedFrom: String(req.url || '').split('?')[0], requestId, approver, adminEmail, emailSent: false }
    };

    const approveUrl = `${base}/v1/admin/approval?action=approve&token=${encodeURIComponent(token)}`;
    const denyUrl = `${base}/v1/admin/approval?action=deny&token=${encodeURIComponent(token)}`;
    await approvalStoreWrite(rec);

    const mail = await sendApprovalEmail({
      to: approver, approver, adminEmail,
      ip, userAgent: ua, approveUrl, denyUrl, expiresAt
    }).catch(e => ({ ok: false, error: e && e.message }));

    rec.details.emailSent = Boolean(mail.ok);
    rec.details.emailProvider = mail.provider || ADMIN_APPROVAL_EMAIL_PROVIDER || null;
    rec.details.emailError = mail.ok ? null : String(mail.error || 'envoi impossible');
    await approvalStorePatch(rec.id, { details: rec.details });
    created.push(rec);
  }

  const demande = evaluerDemande(created);
  const echecs = created.filter(r => !r.details.emailSent);

  try {
    await journaliserAdmin(ent.userId, 'admin_login_approval_requested', adminEmail, {
      ip, expiresAt, requestId,
      destinataires: attendus,
      emailsEnvoyes: attendus.length - echecs.length,
      erreurs: echecs.map(r => ({ approver: r.details.approver, erreur: r.details.emailError }))
    });
  } catch (_) {}

  if (echecs.length) {
    try {
      securite.declencher('admin_approval_email_echec', 'critique',
        `Email de double validation admin non envoyé: ${adminEmail} - ${echecs.map(e => e.details.approver + ': ' + e.details.emailError).join(' | ')}`,
        ip, '/v1/auth/me', { restWrite: payments.supabaseRestWrite });
    } catch (_) {}
    if (ADMIN_APPROVAL_FAIL_CLOSED) {
      return { ok: false, required: true, pending: true, approval: created[0], demande, emailSent: false, error: 'Email de validation non envoyé' };
    }
  }

  return { ok: false, required: true, pending: true, approval: created[0], demande, emailSent: echecs.length === 0 };
}

/**
 * Révoque toutes les validations admin d'un compte (approuvées ou en attente).
 * Sert à l'éjection immédiate d'un accès automatisé : même si le porteur du
 * jeton a déjà obtenu les 2 confirmations, elles ne valent plus rien.
 */
async function revoquerApprobations(userId, motif) {
  if (!userId) return 0;
  let revoquees = 0;
  const lignes = await approvalStoreListByUser(userId).catch(() => []);
  for (const ligne of lignes) {
    if (ligne.status === 'approved' || ligne.status === 'pending') {
      await approvalStorePatch(ligne.id, {
        status: 'revoked',
        decided_at: nowIso(),
        decided_by: String(motif || 'system_revocation').slice(0, 80)
      }).catch(() => null);
      revoquees++;
    }
  }
  return revoquees;
}

/** L'espace d'administration côté serveur (pages + API). */
function estCheminAdministration(chemin) {
  const c = String(chemin || '');
  return c === '/admin-panel' || c === '/admin.html' ||
    c === '/administration' || c.startsWith('/administration/') ||
    c.startsWith('/v1/admin');
}

/**
 * Contrôle d'origine strict pour une requête mutante. Une page tierce ne doit
 * jamais pouvoir déclencher une action au nom de l'utilisateur : l'en-tête
 * Origin (ou, à défaut, Referer) est obligatoire et son hôte doit être celui
 * qui a servi la page, ou APP_ORIGIN. Pas d'en-tête = refus.
 */
function verifierMemeOrigine(req) {
  const brut = String(req.headers.origin || req.headers.referer || '').trim();
  if (!brut) return false;
  let url;
  try { url = new URL(brut); } catch (_) { return false; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const origine = `${url.protocol}//${url.host}`.toLowerCase();
  const hotes = new Set();
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
  const hote = String(req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (forwardedHost) hotes.add(forwardedHost);
  if (hote) hotes.add(hote);
  const protoDeclare = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase().replace(/:$/, '');
  const protocoles = new Set([protoDeclare, 'https', 'http'].filter(Boolean));
  for (const h of hotes) {
    for (const p of protocoles) {
      if (`${p}://${h}` === origine) return true;
    }
  }
  const envOrigin = String(process.env.APP_ORIGIN || '').trim().replace(/\/$/, '').toLowerCase();
  return Boolean(envOrigin) && envOrigin === origine;
}

/**
 * Éjection immédiate d'un accès administration automatisé (robot, navigateur
 * piloté, agent IA). On ne refuse pas seulement la requête : on révoque les
 * confirmations admin du compte, on bloque l'adresse et on alerte.
 * @returns {Promise<{ip: string, userId: string|null, revoquees: number}>}
 */
async function ejecterAccesAutomatise(req, motif) {
  const ip = getClientIp(req);
  const chemin = String(req.url || '').split('?')[0];
  let userId = null;
  let email = null;
  let revoquees = 0;

  try {
    const ent = await getEntitlements(req);
    if (ent && ent.userId) {
      userId = ent.userId;
      email = ent.email || null;
      revoquees = await revoquerApprobations(ent.userId, 'system_ejection_automate');
    }
  } catch (_) {}

  try {
    securite.declencher('acces_admin_automate', 'critique',
      `Accès administration depuis un automate ou un agent IA (${motif})${email ? ' — ' + email : ''}`,
      ip, chemin, { restWrite: payments.supabaseRestWrite });
  } catch (_) {}

  if (userId) {
    try {
      await journaliserAdmin(userId, 'admin_ejection_automate', email || '', { ip, motif, approbationsRevoquees: revoquees });
    } catch (_) {}
  }

  return { ip, userId, revoquees };
}

/** Toutes les lignes d'une même demande (les 2 votes du même requestId). */
async function lignesMemeDemande(rec) {
  const requestId = String((rec.details || {}).requestId || '');
  const lignes = await approvalStoreListByUser(rec.user_id);
  if (!requestId) return lignes.filter(l => String(l.id) === String(rec.id));
  return lignes.filter(l => String((l.details || {}).requestId || '') === requestId);
}

function renderApprovalPage({ title, message, ok, details }) {
  const color = ok ? '#16a34a' : '#dc2626';
  const rows = Object.entries(details || {}).map(([k,v]) => `<tr><td style="padding:4px 8px;color:#475569">${escapeHtml(k)}</td><td style="padding:4px 8px"><strong>${escapeHtml(String(v ?? ''))}</strong></td></tr>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
  <body style="font-family:Arial,sans-serif;background:#f8fafc;color:#0f172a;padding:24px"><div style="max-width:720px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
  <h1 style="margin-top:0;color:${color}">${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>
  ${rows ? `<table style="border-collapse:collapse;margin-top:12px"><tbody>${rows}</tbody></table>` : ''}
  <p style="margin-top:18px;color:#475569;font-size:13px">Revisy — sécurité administration.</p></div></body></html>`;
}

const STATUTS_VOTE = {
  approuve: 'Approuvé',
  refuse: 'Refusé',
  en_attente: 'En attente',
  absent: 'Lien non émis',
  expire: 'Expiré'
};

function tableauVotes(votes) {
  return (votes || []).map(v => `<tr>
      <td style="padding:4px 8px;color:#475569">${escapeHtml(v.email || '')}</td>
      <td style="padding:4px 8px"><strong style="color:${v.statut === 'approuve' ? '#16a34a' : (v.statut === 'refuse' ? '#dc2626' : '#475569')}">${escapeHtml(STATUTS_VOTE[v.statut] || v.statut || '')}</strong></td>
    </tr>`).join('');
}

function renderApprovalConfirmPage({ token, action, rec, progression }) {
  const isApprove = action === 'approve';
  const requis = Number(progression && progression.requis) || 1;
  const recues = Number(progression && progression.approuves) || 0;
  const approbateur = String((rec.details || {}).approver || rec.email || '');
  const title = isApprove ? 'Confirmer l’approbation admin' : 'Confirmer le refus';
  const color = isApprove ? '#16a34a' : '#dc2626';
  const btn = isApprove ? 'Approuver cette connexion' : 'Refuser cette connexion';
  const warn = isApprove
    ? 'Cette action enregistre votre confirmation. L’accès admin ne s’ouvrira qu’après la confirmation du second administrateur (MFA toujours requise).'
    : 'Cette action annule la demande pour les 2 administrateurs.';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)}</title></head>
  <body style="font-family:Arial,sans-serif;background:#f8fafc;color:#0f172a;padding:24px"><div style="max-width:720px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
  <h1 style="margin-top:0;color:${color}">${escapeHtml(title)}</h1>
  <p>${escapeHtml(warn)}</p>
  <p style="display:inline-block;background:${recues >= requis ? '#dcfce7' : '#fef3c7'};border:1px solid ${recues >= requis ? '#86efac' : '#fcd34d'};border-radius:999px;padding:4px 12px;font-weight:700;font-size:13px;margin:0 0 10px">Confirmations : ${recues}/${requis}</p>
  <table style="border-collapse:collapse;margin:12px 0"><tbody>
    <tr><td style="padding:4px 8px;color:#475569">Compte admin</td><td style="padding:4px 8px"><strong>${escapeHtml(rec.email || '')}</strong></td></tr>
    <tr><td style="padding:4px 8px;color:#475569">Administrateur sollicité</td><td style="padding:4px 8px"><strong>${escapeHtml(approbateur)}</strong></td></tr>
    <tr><td style="padding:4px 8px;color:#475569">IP demande</td><td style="padding:4px 8px">${escapeHtml(rec.ip || 'inconnue')}</td></tr>
    <tr><td style="padding:4px 8px;color:#475569">Expiration lien</td><td style="padding:4px 8px">${escapeHtml(rec.expires_at || '')}</td></tr>
  </tbody></table>
  ${progression && progression.votes && progression.votes.length ? `<table style="border-collapse:collapse;margin:0 0 12px"><tbody>${tableauVotes(progression.votes)}</tbody></table>` : ''}
  <form method="POST" action="/v1/admin/approval/decision" style="margin-top:16px">
    <input type="hidden" name="token" value="${escapeHtml(token)}">
    <input type="hidden" name="action" value="${escapeHtml(action)}">
    <button type="submit" style="background:${color};color:#fff;border:0;padding:10px 16px;border-radius:8px;font-weight:700;cursor:pointer">${escapeHtml(btn)}</button>
  </form>
  <p style="margin-top:18px;color:#475569;font-size:13px">Si vous n’êtes pas à l’origine de cette demande, refusez-la.</p>
  </div></body></html>`;
}

async function handleAdminApprovalDecision(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const method = String(req.method || 'GET').toUpperCase();

  let token = String(url.searchParams.get('token') || '').trim();
  let action = String(url.searchParams.get('action') || '').trim().toLowerCase();

  if (method === 'POST') {
    // Support form-urlencoded or JSON
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (ct.includes('application/json')) {
      const body = await readJsonBody(req, 16 * 1024).catch(() => ({}));
      token = String(body.token || token).trim();
      action = String(body.action || action).trim().toLowerCase();
    } else {
      const raw = await readRawBody(req, 16 * 1024).catch(() => '');
      const params = new URLSearchParams(raw);
      token = String(params.get('token') || token).trim();
      action = String(params.get('action') || action).trim().toLowerCase();
    }
  }

  if (!token || !['approve','deny'].includes(action)) {
    res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderApprovalPage({ title: 'Lien invalide', message: 'Le lien de validation est invalide ou incomplet.', ok: false }));
    return;
  }
  const tokenHash = hashApprovalToken(token);
  const rec = await approvalStoreFindByTokenHash(tokenHash);
  if (!rec) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderApprovalPage({ title: 'Demande introuvable', message: 'Cette demande de validation est introuvable ou déjà supprimée.', ok: false }));
    return;
  }
  if (rec.status !== 'pending') {
    const ok = rec.status === 'approved';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderApprovalPage({ title: ok ? 'Déjà approuvée' : 'Déjà traitée', message: `Cette demande a déjà le statut: ${rec.status}.`, ok, details: { Compte: rec.email, Statut: rec.status } }));
    return;
  }
  if (approvalExpired(rec)) {
    await approvalStorePatch(rec.id, { status: 'expired', decided_at: nowIso(), decided_by: 'system' });
    res.writeHead(410, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderApprovalPage({ title: 'Lien expiré', message: 'Cette demande d’approbation a expiré. L’administrateur doit se reconnecter pour générer une nouvelle demande.', ok: false, details: { Compte: rec.email } }));
    return;
  }

  // GET = page de confirmation (pas d'effet de bord, protection anti-préfetch scanner)
  if (method !== 'POST') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    const progression = evaluerDemande(await lignesMemeDemande(rec));
    res.end(renderApprovalConfirmPage({ token, action, rec, progression }));
    return;
  }

  // Anti-CSRF : le POST doit venir de l'origine qui a servi la page de confirmation.
  const origine = String(req.headers.origin || req.headers.referer || '');
  let hoteOrigine = '';
  try { hoteOrigine = new URL(origine).host.toLowerCase(); } catch (_) { hoteOrigine = ''; }
  const hoteAttendu = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  if (!hoteOrigine || !hoteAttendu || hoteOrigine !== hoteAttendu) {
    res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(renderApprovalPage({ title: 'Origine refusée', message: 'Requête refusée : origine manquante ou non autorisée. Ouvrez le lien reçu par e-mail depuis votre messagerie, sans le recopier ailleurs.', ok: false }));
    return;
  }

  const ip = getClientIp(req);
  const approbateur = String((rec.details || {}).approver || rec.email || '').toLowerCase();
  const requestId = String((rec.details || {}).requestId || '') || null;

  if (action === 'approve') {
    const approvedUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // confirmation valide 24h
    await approvalStorePatch(rec.id, { status: 'approved', decided_at: nowIso(), decided_by: `email_link:${approbateur}`, decision_ip: ip, expires_at: approvedUntil });
    const progression = evaluerDemande(await lignesMemeDemande(rec));
    const complete = progression.statut === 'approved';
    try {
      await journaliserAdmin(rec.user_id, complete ? 'admin_login_approval_approved' : 'admin_login_approval_partial', rec.email, {
        ip, approvedUntil, requestId, approver: approbateur,
        requis: progression.requis, approuves: progression.approuves, statut: progression.statut
      });
    } catch (_) {}
    try {
      securite.declencher(complete ? 'admin_approval_approved' : 'admin_approval_partial', 'info',
        `Confirmation admin ${progression.approuves}/${progression.requis} (${approbateur}): ${rec.email}`,
        ip, '/v1/admin/approval', { restWrite: payments.supabaseRestWrite });
    } catch (_) {}
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    if (complete) {
      res.end(renderApprovalPage({
        title: 'Double validation complète',
        message: 'Les 2 administrateurs officiels ont confirmé. L’accès admin de ce compte est ouvert (MFA toujours requise).',
        ok: true,
        details: { Compte: rec.email, Confirmations: `${progression.approuves}/${progression.requis}`, 'Validé depuis IP': ip, 'Valide jusqu’au': approvedUntil }
      }));
    } else {
      res.end(renderApprovalPage({
        title: `Confirmation enregistrée (${progression.approuves}/${progression.requis})`,
        message: `Votre confirmation est enregistrée. L’accès reste bloqué tant que le second administrateur n’a pas confirmé (${progression.approuves}/${progression.requis}).`,
        ok: true,
        details: { Compte: rec.email, 'Administrateur sollicité': approbateur, Confirmations: `${progression.approuves}/${progression.requis}`, 'Expiration demande': progression.expireLe || rec.expires_at || '' }
      }));
    }
    return;
  }

  await approvalStorePatch(rec.id, { status: 'denied', decided_at: nowIso(), decided_by: `email_link:${approbateur}`, decision_ip: ip });
  // Un refus annule toute la demande : les confirmations déjà données ne comptent plus.
  const autres = (await lignesMemeDemande(rec)).filter(l => String(l.id) !== String(rec.id) && l.status === 'pending');
  for (const ligne of autres) {
    await approvalStorePatch(ligne.id, { status: 'denied', decided_at: nowIso(), decided_by: 'system_refus_conjoint', decision_ip: ip });
  }
  try { await journaliserAdmin(rec.user_id, 'admin_login_approval_denied', rec.email, { ip, requestId, approver: approbateur, annules: autres.length }); } catch (_) {}
  try { securite.declencher('admin_approval_denied', 'critique', `Approbation admin refusée par ${approbateur}: ${rec.email}`, ip, '/v1/admin/approval', { restWrite: payments.supabaseRestWrite }); } catch (_) {}
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(renderApprovalPage({ title: 'Demande refusée et annulée', message: 'Le refus a annulé la demande pour les 2 administrateurs. Aucune session admin n’a été autorisée ; une nouvelle demande sera créée à la prochaine connexion.', ok: false, details: { Compte: rec.email, 'Refus par': approbateur, 'Refusé depuis IP': ip } }));
}

/** Envoie le code à 6 chiffres par email à l'administrateur (Resend ou console). */
async function sendVerificationCodeEmail({ to, code }) {
  const destinataire = String(to || '').trim().toLowerCase();
  if (!destinataire) return { ok: false, error: 'Destinataire manquant' };
  const minutes = Math.round(VERIFICATION_TTL_MS / 60000);
  const subject = '[Revisy] Code de vérification administrateur';
  const text = [
    `Bonjour,`,
    ``,
    `Votre code de vérification pour l’espace administration Revisy est : ${code}`,
    ``,
    `Ce code est valable ${minutes} minutes.`,
    `Si vous n’êtes pas à l’origine de cette connexion, ignorez cet email et vérifiez la sécurité du compte.`
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#0f172a;max-width:520px">
    <h2 style="margin:0 0 12px">Code de vérification administrateur</h2>
    <p>Votre code pour accéder à l’espace administration Revisy :</p>
    <p style="font-size:30px;font-weight:700;letter-spacing:8px;margin:16px 0;color:#1d4ed8">${escapeHtml(code)}</p>
    <p>Ce code est valable ${minutes} minutes.</p>
    <p style="color:#475569;font-size:13px">Si vous n’êtes pas à l’origine de cette connexion, ignorez cet email et vérifiez la sécurité du compte.</p>
  </div>`;

  if (ADMIN_APPROVAL_EMAIL_PROVIDER === 'console') {
    console.warn(`[ADMIN_VERIFICATION][CONSOLE] Destinataire: ${destinataire} | Code: ${code}`);
    return { ok: true, provider: 'console' };
  }

  if (ADMIN_APPROVAL_EMAIL_PROVIDER === 'resend') {
    if (!RESEND_API_KEY) return { ok: false, provider: 'resend', error: 'RESEND_API_KEY manquant' };
    const control = new AbortController();
    const minuteur = setTimeout(() => control.abort(), RESEND_TIMEOUT_MS);
    let resp = null;
    let data = {};
    try {
      resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ from: MAIL_FROM, to: [destinataire], subject, text, html }),
        signal: control.signal
      });
      data = await resp.json().catch(() => ({}));
    } catch (e) {
      const raison = e && e.name === 'AbortError'
        ? `délai dépassé (${RESEND_TIMEOUT_MS} ms)`
        : ((e && e.message) || 'erreur réseau');
      console.warn('[ADMIN_VERIFICATION] Resend injoignable :', raison);
      return { ok: false, provider: 'resend', error: `Resend injoignable : ${raison}` };
    } finally {
      clearTimeout(minuteur);
    }
    if (!resp.ok) {
      const erreur = (data && (data.message || data.error)) || `HTTP ${resp.status}`;
      console.warn('[ADMIN_VERIFICATION] Resend a refusé l’envoi :', resp.status, erreur);
      return { ok: false, provider: 'resend', status: resp.status, error: erreur };
    }
    const id = (data && data.id) || null;
    console.info('[ADMIN_VERIFICATION] Code envoyé via Resend', id ? `(id ${id})` : '');
    return { ok: true, provider: 'resend', id };
  }

  console.error('[ADMIN_VERIFICATION] Aucun fournisseur email configuré (ADMIN_APPROVAL_EMAIL_PROVIDER).');
  return { ok: false, error: 'Fournisseur email non configuré : renseigner ADMIN_APPROVAL_EMAIL_PROVIDER=resend + RESEND_API_KEY + MAIL_FROM' };
}

/** POST /v1/auth/admin-verification/send — envoie un code à 6 chiffres à l'admin connecté. */
async function handleAdminVerificationSend(req, res) {
  const ent = await getEntitlements(req);
  if (!ent) return sendJson(res, 401, { success: false, code: 'NON_AUTHENTIFIE', error: 'Authentification requise' });
  if (!ent.isAdmin) return sendJson(res, 403, { success: false, code: 'NON_ADMIN', error: 'Réservé à l\'administration' });
  const envoi = await envoyerCodeVerification(ent.email);
  if (!envoi.ok) {
    if (envoi.raison === 'trop_rapide') {
      return sendJson(res, 429, {
        success: false,
        code: 'CODE_DEJA_ENVOYE',
        error: `Un code a déjà été envoyé. Patientez ${envoi.attenteSecondes} s.`,
        attenteSecondes: envoi.attenteSecondes
      });
    }
    if (envoi.raison === 'envoi_impossible') {
      return sendJson(res, 503, {
        success: false,
        code: 'ENVOI_EMAIL_IMPOSSIBLE',
        error: 'Le code de vérification n\'a pas pu être envoyé. Réessayez plus tard.'
      });
    }
    return sendJson(res, 400, { success: false, code: 'DEMANDE_INVALIDE', error: 'Demande invalide.' });
  }
  return sendJson(res, 200, {
    success: true,
    sent: true,
    expiresInMinutes: Math.round(VERIFICATION_TTL_MS / 60000)
  });
}

/** POST /v1/auth/admin-verification/verify — valide le code saisi par l'admin connecté. */
async function handleAdminVerificationVerify(req, res) {
  const ent = await getEntitlements(req);
  if (!ent) return sendJson(res, 401, { success: false, code: 'NON_AUTHENTIFIE', error: 'Authentification requise' });
  if (!ent.isAdmin) return sendJson(res, 403, { success: false, code: 'NON_ADMIN', error: 'Réservé à l\'administration' });
  let corps;
  try {
    corps = await readJsonBody(req, 4 * 1024);
  } catch (err) {
    return sendJson(res, err && err.statusCode ? err.statusCode : 400, {
      success: false,
      code: (err && err.code) || 'INVALID_JSON',
      error: 'Corps JSON obligatoire'
    });
  }
  const code = String((corps && corps.code) || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) {
    return sendJson(res, 400, { success: false, code: 'CODE_INVALIDE', error: 'Code à 6 chiffres requis.' });
  }
  const v = verifierCodeCode(ent.email, code);
  if (!v.ok) {
    const messages = {
      code_introuve: 'Aucun code en attente. Demandez un nouveau code.',
      code_expire: 'Code expiré. Demandez un nouveau code.',
      code_invalide: 'Code invalide.',
      trop_de_tentatives: 'Trop de codes faux : demandez un nouveau code.',
      deja_verifie: 'Session déjà vérifiée.'
    };
    return sendJson(res, 400, {
      success: false,
      code: String(v.raison || 'CODE_INVALIDE').toUpperCase(),
      error: messages[v.raison] || 'Code invalide.'
    });
  }
  return sendJson(res, 200, { success: true, valide: true });
}

/**
 * GET /v1/auth/me — rôle de l'utilisateur, vérifié côté serveur.
 * Le site s'en sert avant d'ouvrir l'espace admin : même si le navigateur
 * est modifié, la décision vient de la base et du jeton, jamais du client.
 */
async function handleAuthMe(req, res) {
  const ent = await getEntitlements(req);
  if (!ent) {
    sendJson(res, 401, { success: false, authenticated: false, isAdmin: false });
    return;
  }
  const mfa = mfaSatisfait(ent);
  const aal = ent.aal || 'aal1';

  let approvalState = { required: false, approved: true };
  if (ent.isAdmin && ADMIN_LOGIN_APPROVAL_REQUIRED) {
    const ap = await ensureAdminLoginApproval(ent, req).catch((e) => ({ ok: false, required: true, pending: true, error: e && e.message }));
    approvalState = {
      required: true,
      approved: Boolean(ap.ok && ap.approved),
      pending: Boolean(ap.pending),
      emailSent: Boolean(ap.emailSent),
      expiresAt: ap.approval ? ap.approval.expires_at : null,
      failClosed: ADMIN_APPROVAL_FAIL_CLOSED,
      // Double validation : progression visible côté site (x/2 confirmations).
      confirmationsRequises: ap.demande ? Number(ap.demande.requis) || 0 : null,
      confirmationsRecues: ap.demande ? Number(ap.demande.approuves) || 0 : null,
      validations: ap.demande && Array.isArray(ap.demande.votes) ? ap.demande.votes : []
    };
  }

  sendJson(res, 200, {
    success: true,
    authenticated: true,
    isAdmin: Boolean(ent.isAdmin),
    role: ent.isAdmin ? 'admin' : 'client',
    email: ent.email || '',
    mfa: {
      exige: Boolean(ent.isAdmin) && mfaExige() && !mfa.ok,
      niveau: aal,
      valide: Boolean(mfa.ok),
      requis: Boolean(ent.isAdmin) && mfaExige() && !mfa.ok,
      raison: mfa.raison || null
    },
    approval: approvalState
  });
}

/**
 * GET /admin-panel — le back-office.
 *
 * Le balisage du back-office n'est PAS dans index.html : il est stocké à
 * part (admin.html) et n'est servi qu'à un administrateur authentifié
 * (mot de passe + code de vérification email). Un visiteur ne reçoit ni les formulaires
 * ni la structure de la page d'administration.
 */
async function handleAdminPanel(req, res) {
  const entitlements = await getEntitlements(req);
  if (!entitlements || !entitlements.isAdmin) {
    // 404 et non 403 : on ne confirme même pas que la page existe.
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — introuvable');
    return;
  }
  const mfa = mfaSatisfait(entitlements);
  if (!mfa.ok) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      success: false,
      code: 'MFA_REQUIS',
      error: 'Vérification email requise : validez le code à 6 chiffres envoyé à votre adresse administrateur.',
      mfa: {
        raison: mfa.raison || 'code_email_requis',
        valide: false,
        requis: true
      }
    }));
    return;
  }
  const approval = await ensureAdminLoginApproval(entitlements, req).catch((e) => ({ ok: false, required: true, error: e && e.message }));
  if (ADMIN_LOGIN_APPROVAL_REQUIRED && !approval.ok) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({
      success: false,
      code: 'ADMIN_APPROVAL_REQUIRED',
      error: 'Validation propriétaire requise avant accès admin.',
      approval: {
        required: true,
        pending: Boolean(approval.pending),
        approved: Boolean(approval.approved),
        emailSent: Boolean(approval.emailSent),
        expiresAt: approval.approval ? approval.approval.expires_at : null,
        confirmationsRequises: approval.demande ? Number(approval.demande.requis) || 0 : null,
        confirmationsRecues: approval.demande ? Number(approval.demande.approuves) || 0 : null,
        validations: approval.demande && Array.isArray(approval.demande.votes) ? approval.demande.votes : []
      }
    }));
    return;
  }
  const fichier = path.join(ROOT, 'admin.html');
  fs.readFile(fichier, (err, data) => {
    if (err) {
      console.error('[ADMIN] admin.html introuvable:', err.message);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — introuvable');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': data.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(data);
  });
}

/** Construit la ligne « epreuves » à partir d'un corps de requête. */
function construireEpreuve(body) {
  const type = body.type === 'corrige' ? 'corrige' : 'sujet';
  const fichierUrl = sanitizeString(body.fichier_url || body.fichier || '', 300);
  const anneeBrute = parseInt(body.annee, 10);
  const annee = Number.isFinite(anneeBrute) && anneeBrute > 1980 && anneeBrute < 2100 ? anneeBrute : null;
  // Identité canonique : pays / niveau / classe / série / année / matière / type.
  // Elle sert de clé : rééditer la même épreuve met à jour la ligne au lieu
  // d'en créer une deuxième, et deux séries ne s'écrasent jamais.
  const identite = {
    pays: (sanitizeString(body.pays || 'BJ', 3) || 'BJ').toUpperCase(),
    niveau: body.niveau === 'brevet' ? 'brevet' : 'bac',
    classe: sanitizeString(body.classe || '', 10) || null,
    serie: sanitizeString(body.serie || '', 10) || null,
    annee,
    matiere: sanitizeString(body.matiere || 'Mathématiques', 80) || 'Mathématiques',
    type
  };
  return {
    slug: sanitizeString(body.slug || '', 140) || epreuves.epreuveSlug(identite),
    pays: identite.pays,
    niveau: identite.niveau,
    classe: identite.classe,
    serie: identite.serie,
    annee,
    matiere: identite.matiere,
    type,
    titre: sanitizeString(body.titre || '', 180),
    description: sanitizeString(body.description || '', 600) || null,
    fichier_url: fichierUrl,
    fichier_nom: fichierUrl ? (fichierUrl.split(/[?#]/)[0].split('/').pop() || null) : null,
    format: (sanitizeString(body.format || '', 12) || epreuves.detecterFormat(fichierUrl)).toLowerCase(),
    source_nom: sanitizeString(body.source_nom || '', 120) || null,
    source_url: sanitizeString(body.source_url || '', 300) || null,
    licence: sanitizeString(body.licence || '', 120) || null,
    is_free: body.is_free === true || type === 'sujet',
    price: Math.max(0, Math.min(200000, parseInt(body.price, 10) || 0)),
    published: body.published !== false
  };
}

/**
 * Grille d'une campagne d'examens : une colonne par (classe, série), avec
 * les matières du programme officiel du pays.
 *
 * Elle vient du PROGRAMME, pas du catalogue publié : la grille reste donc
 * complète même quand il n'y a encore aucune épreuve en ligne — c'est
 * exactement ce qu'il faut pour voir ce qu'il reste à publier.
 */
function grilleCampagne(pays, niveau) {
  const ctx = getContext(pays);
  const programme = (ctx && ctx.matieres) ? ctx.matieres : {};
  const estBrevet = niveau === 'brevet';
  const grille = [];

  if (estBrevet) {
    const matieres = (programme.brevet || []).map(m => (m && m.name) || m).filter(Boolean);
    grille.push({ classe: '3e', serie: null, matieres });
    return grille;
  }

  const parSerie = programme.bac || {};
  Object.keys(parSerie).sort().forEach(serie => {
    const matieres = (parSerie[serie] || []).map(m => (m && m.name) || m).filter(Boolean);
    grille.push({ classe: 'Tle', serie, matieres });
  });
  return grille;
}

/** Construit la ligne « epreuve_corrections » (la solution rédigée). */
function construireCorrection(body) {
  const difficulte = ['facile', 'moyen', 'difficile'].includes(String(body.difficulte || '').toLowerCase())
    ? String(body.difficulte).toLowerCase()
    : 'moyen';
  const bareme = parseInt(body.bareme, 10);
  return {
    solution: sanitizeString(body.solution || '', 20000) || null,
    bareme: Number.isFinite(bareme) && bareme > 0 ? bareme : 0,
    difficulte,
    validee: body.validee === true
  };
}

// ── Administration : catalogue complet (avec corrections) ───────────
async function handleAdminEpreuves(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    const rows = await payments.supabaseRestGet('/rest/v1/epreuves?select=*&order=annee.desc,matiere.asc&limit=500');
    const liste = Array.isArray(rows) ? rows : [];
    const corrections = await epreuves.chargerCorrections(liste.map(r => r.id), { restGet: payments.supabaseRestGet });
    const activites = await payments.supabaseRestGet('/rest/v1/epreuves_activites?select=epreuve_id,action&limit=2000');
    const unlocks = await payments.supabaseRestGet('/rest/v1/unlocked_epreuves?select=epreuve_id&limit=2000');
    const signalements = await payments.supabaseRestGet('/rest/v1/epreuves_signalements?select=epreuve_id,statut&limit=2000');

    const compter = (liste2, id) => liste2.filter(x => String(x.epreuve_id) === String(id)).length;
    const reponses = liste.map(row => {
      const corr = corrections[String(row.id)] || {};
      return {
        id: row.id,
        slug: row.slug || '',
        pays: row.pays,
        niveau: row.niveau,
        classe: row.classe || null,
        serie: row.serie || null,
        annee: row.annee,
        matiere: row.matiere,
        type: row.type,
        titre: row.titre,
        description: row.description || '',
        fichier_url: row.fichier_url || '',
        fichier_nom: row.fichier_nom || '',
        format: row.format || epreuves.detecterFormat(row.fichier_url),
        pages: row.pages || null,
        source_nom: row.source_nom || '',
        source_url: row.source_url || '',
        licence: row.licence || '',
        is_free: Boolean(row.is_free),
        price: Number(row.price) || 0,
        published: Boolean(row.published),
        solution: corr.solution || '',
        bareme: Number(corr.bareme) || 0,
        difficulte: corr.difficulte || 'moyen',
        validee: Boolean(corr.validee),
        // Combien d'élèves ont acheté / téléchargé / signalé.
        achats: compter(Array.isArray(unlocks) ? unlocks : [], row.id),
        telechargements: compter((Array.isArray(activites) ? activites : []).filter(a => a.action === 'telechargement'), row.id),
        consultations: compter((Array.isArray(activites) ? activites : []).filter(a => a.action === 'consultation'), row.id),
        signalements: compter(Array.isArray(signalements) ? signalements : [], row.id)
      };
    });
    sendJson(res, 200, { success: true, epreuves: reponses });
  } catch (error) {
    console.error('handleAdminEpreuves error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : audit des comptes administrateurs ─────────────────
//
// « Qui a le rôle admin en base ? » C'est LA question à poser après une
// intrusion : le rôle en base et la liste blanche du serveur sont deux
// choses différentes. Un compte peut porter le rôle « admin » sans être
// autorisé à ouvrir le back-office.
//
// L'adresse retenue est celle vérifiée par Supabase Auth (GET
// /auth/v1/user), jamais la colonne « profiles.email » : c'est la même
// source que celle utilisée pour décider de l'accès.

/** Comptes Auth du projet (clé service requise). */
async function listerUtilisateursAuth() {
  const urlBase = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, '');
  const cleService = process.env.SUPABASE_SERVICE_KEY || '';
  if (!urlBase || !cleService) return { ok: false, users: [] };
  try {
    const res = await fetchDelai(`${urlBase}/auth/v1/admin/users?page=1&per_page=200`, {
      headers: { apikey: cleService, Authorization: `Bearer ${cleService}`, Accept: 'application/json' }
    });
    if (!res.ok) return { ok: false, users: [] };
    const data = await res.json().catch(() => null);
    const users = (data && Array.isArray(data.users)) ? data.users : (Array.isArray(data) ? data : []);
    return { ok: true, users };
  } catch (e) {
    return { ok: false, users: [] };
  }
}

/** GET /v1/admin/admins — audit des comptes qui portent le rôle « admin ». */
async function handleAdminComptesAdmins(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;

    const cleService = process.env.SUPABASE_SERVICE_KEY || '';
    const liste = await payments.supabaseRestGet(
      '/rest/v1/profiles?select=id,email,name,role,created_at&role=eq.admin&limit=100'
    );
    const profils = Array.isArray(liste) ? liste : [];

    if (!cleService) {
      // Sans clé service, PostgREST lit avec les droits de l'anonyme : la
      // liste est vide ou partielle. On le dit, plutôt que de laisser croire
      // qu'il n'y a aucun administrateur.
      sendJson(res, 200, {
        success: true,
        lectureComplete: false,
        admins: [],
        autorises: ADMIN_EMAILS.slice(),
        message: 'SUPABASE_SERVICE_KEY absente : le serveur ne peut pas lire la liste des administrateurs. ' +
          'Ajoute la clé service_role dans les variables d’environnement de Render.'
      });
      return;
    }

    const auth = await listerUtilisateursAuth();
    const parId = new Map();
    (auth.users || []).forEach(u => { if (u && u.id) parId.set(String(u.id), u); });

    const admins = profils.map(p => {
      const u = parId.get(String(p.id));
      // L'adresse de référence est celle de Supabase Auth : c'est elle que
      // le serveur compare à la liste blanche.
      const emailAuth = String((u && u.email) || '').trim().toLowerCase();
      const emailProfil = String(p.email || '').trim().toLowerCase();
      const reference = emailAuth || emailProfil;
      const autorise = emailAdminAutorise(reference);
      return {
        id: String(p.id),
        nom: p.name || '',
        emailAuth,
        emailProfil,
        emailVerifie: Boolean(emailAuth),
        reference,
        autorise,
        officiel: ADMIN_EMAILS_OFFICIELS.includes(reference),
        creeLe: p.created_at || null,
        // Un compte admin dont l'adresse ne fait pas partie de la liste
        // n'a aucun accès : c'est exactement ce qu'on veut signaler.
        statut: autorise ? 'autorise' : 'refuse'
      };
    }).sort((a, b) => String(a.reference).localeCompare(String(b.reference)));

    const intrus = admins.filter(a => !a.autorise);

    sendJson(res, 200, {
      success: true,
      lectureComplete: true,
      admins,
      intrus: intrus.length,
      autorises: ADMIN_EMAILS.slice(),
      // Rappel utile pour l'admin : la liste du serveur fait foi.
      message: intrus.length
        ? `${intrus.length} compte(s) portent le rôle « admin » sans être autorisés : ils sont refusés par le serveur.`
        : 'Aucun compte administrateur non autorisé.'
    });
  } catch (error) {
    console.error('handleAdminComptesAdmins error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

/** POST /v1/admin/admins/retrograder — retire le rôle « admin » d'un compte. */
async function handleAdminRetrograderAdmin(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { success: false, error: 'JSON invalide' });
      return;
    }
    const id = sanitizeString(body.id || '', 64);
    if (!id) {
      sendJson(res, 400, { success: false, error: 'Identifiant de compte manquant' });
      return;
    }

    // On ne rétrograde jamais un administrateur officiel : c'est le garde-fou
    // contre une suppression accidentelle du vrai propriétaire.
    const liste = await payments.supabaseRestGet(
      `/rest/v1/profiles?select=id,email,name,role&id=eq.${encodeURIComponent(id)}&limit=1`
    );
    const profil = Array.isArray(liste) ? liste[0] : null;
    if (!profil) {
      sendJson(res, 404, { success: false, error: 'Compte introuvable' });
      return;
    }
    if (profil.role !== 'admin') {
      sendJson(res, 400, { success: false, error: 'Ce compte n’a pas le rôle « admin »' });
      return;
    }
    const auth = await listerUtilisateursAuth();
    const u = (auth.users || []).find(x => String(x.id) === String(id));
    const email = String((u && u.email) || profil.email || '').trim().toLowerCase();
    if (ADMIN_EMAILS_OFFICIELS.includes(email)) {
      sendJson(res, 403, {
        success: false,
        error: 'Compte administrateur officiel : sa rétrogradation est refusée (garde-fou).'
      });
      return;
    }

    const write = await payments.supabaseRestWrite(
      `/rest/v1/profiles?id=eq.${encodeURIComponent(id)}`,
      'PATCH',
      { role: 'client', updated_at: new Date().toISOString() }
    );
    if (!write.ok) {
      sendJson(res, 500, { success: false, error: write.error || 'Mise à jour impossible' });
      return;
    }
    invaliderCacheAdmin();

    await journaliserAdmin(entitlements.userId, 'admin_retrograde', String(id), {
      email, nom: profil.name || '', ancien_role: 'admin', nouveau_role: 'client'
    });

    sendJson(res, 200, {
      success: true,
      id: String(id),
      email,
      message: `Le compte ${email || id} n'est plus administrateur.`
    });
  } catch (error) {
    console.error('handleAdminRetrograderAdmin error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : couverture d'une campagne d'examens ─────────────
//
// C'est LA vue de pilotage de l'actualisation : pour un pays, une année et
// un niveau, elle dit ce qui est en ligne et ce qui manque encore, colonne
// par colonne (classe + série) et matière par matière.
async function handleAdminCouvertureEpreuves(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    const url = new URL(req.url, `http://${req.headers.host}`);
    const params = url.searchParams;
    const pays = (sanitizeString(params.get('pays') || 'BJ', 3) || 'BJ').toUpperCase();
    const niveau = sanitizeString(params.get('niveau') || 'bac', 10).toLowerCase() === 'brevet' ? 'brevet' : 'bac';
    const anneeBrute = parseInt(params.get('annee'), 10);
    const annee = Number.isFinite(anneeBrute) && anneeBrute > 1980 && anneeBrute < 2100
      ? anneeBrute
      : new Date().getFullYear();

    const conditions = [
      `pays=eq.${encodeURIComponent(pays)}`,
      `niveau=eq.${encodeURIComponent(niveau)}`,
      `annee=eq.${encodeURIComponent(String(annee))}`
    ];
    const rows = await payments.supabaseRestGet(`/rest/v1/epreuves?select=*&${conditions.join('&')}&limit=2000`);
    const grille = grilleCampagne(pays, niveau);
    const couverture = epreuves.couvertureEpreuves(rows, { pays, annee, niveau, grille });
    sendJson(res, 200, { success: true, couverture });
  } catch (error) {
    console.error('handleAdminCouvertureEpreuves error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : publier (ou masquer) une campagne entière ───────
//
// Un clic pour basculer toute la campagne d'une année. Les mêmes règles de
// publication que le back-office s'appliquent : un corrigé payant sans
// correction complète et validée reste refusé, et l'admin voit la liste
// des refus avec le motif.
async function handleAdminCampagneEpreuves(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { success: false, error: 'JSON invalide' });
      return;
    }
    const pays = (sanitizeString(body.pays || 'BJ', 3) || 'BJ').toUpperCase();
    const niveau = sanitizeString(body.niveau || 'bac', 10).toLowerCase() === 'brevet' ? 'brevet' : 'bac';
    const anneeBrute = parseInt(body.annee, 10);
    const annee = Number.isFinite(anneeBrute) && anneeBrute > 1980 && anneeBrute < 2100
      ? anneeBrute
      : new Date().getFullYear();
    const classe = sanitizeString(body.classe || '', 10) || null;
    const serie = sanitizeString(body.serie || '', 10) || null;
    const published = body.published !== false;

    const conditions = [
      `pays=eq.${encodeURIComponent(pays)}`,
      `niveau=eq.${encodeURIComponent(niveau)}`,
      `annee=eq.${encodeURIComponent(String(annee))}`
    ];
    if (classe) conditions.push(`classe=eq.${encodeURIComponent(classe)}`);
    if (serie) conditions.push(`serie=eq.${encodeURIComponent(serie)}`);

    const rows = await payments.supabaseRestGet(`/rest/v1/epreuves?select=*&${conditions.join('&')}&limit=2000`);
    const liste = Array.isArray(rows) ? rows : [];
    if (!liste.length) {
      sendJson(res, 200, {
        success: true,
        publies: 0,
        refuses: [],
        message: 'Aucune épreuve dans cette campagne.'
      });
      return;
    }

    // Contrôle de publication : on ne publie que ce qui est réellement
    // publiable. Masquer, en revanche, n'a pas à être justifié.
    const corrections = await epreuves.chargerCorrections(liste.map(r => r.id), { restGet: payments.supabaseRestGet });
    const acceptes = [];
    const refuses = [];
    liste.forEach(row => {
      if (!published) {
        acceptes.push(row);
        return;
      }
      const correction = corrections[String(row.id)] || {};
      const problemes = epreuves.verifierPublication(row, correction);
      if (problemes.length) refuses.push({ id: row.id, titre: row.titre || '', problemes });
      else acceptes.push(row);
    });

    let ecrit = 0;
    if (acceptes.length) {
      const token = getBearerToken(req);
      const ids = acceptes.map(r => `"${String(r.id).replace(/"/g, '')}"`).join(',');
      const write = await payments.userRestWrite(
        token,
        `/rest/v1/epreuves?id=in.(${ids})`,
        'PATCH',
        { published, updated_at: new Date().toISOString() }
      );
      if (!write.ok) {
        sendJson(res, 500, { success: false, error: write.error || 'Mise à jour impossible' });
        return;
      }
      ecrit = acceptes.length;
    }

    sendJson(res, 200, {
      success: true,
      publies: ecrit,
      refuses,
      message: ecrit
        ? `${ecrit} épreuve(s) ${published ? 'publiée(s)' : 'masquée(s)'}.`
        : 'Aucune épreuve modifiée.'
    });
    await journaliserAdmin(entitlements && entitlements.userId, published ? 'campagne_publiee' : 'campagne_masquee',
      `${pays}/${niveau}/${annee}`, { classe, serie, publies: ecrit, refuses: refuses.length });
  } catch (error) {
    console.error('handleAdminCampagneEpreuves error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : publier une épreuve ───────────────────────────
async function handleAdminCreateEpreuve(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { success: false, error: 'JSON invalide' });
      return;
    }
    const ligne = construireEpreuve(body);
    const correction = construireCorrection(body);
    if (!ligne.titre || !ligne.fichier_url) {
      sendJson(res, 400, { success: false, error: 'Titre et fichier obligatoires' });
      return;
    }
    if (ligne.published) {
      const erreurs = epreuves.verifierPublication(ligne, correction);
      if (erreurs.length) {
        sendJson(res, 400, { success: false, error: erreurs.join(' · '), erreurs });
        return;
      }
    }
    const token = getBearerToken(req);
    const write = await payments.userRestWrite(token, '/rest/v1/epreuves', 'POST', ligne, { prefer: 'return=representation' });
    if (!write.ok) {
      sendJson(res, 500, { success: false, error: write.error || 'Publication impossible' });
      return;
    }
    const data = write.data && Array.isArray(write.data) ? write.data[0] : null;
    const id = data ? data.id : null;
    if (id && (correction.solution || correction.bareme || correction.validee)) {
      await payments.userRestWrite(token, '/rest/v1/epreuve_corrections', 'POST', {
        epreuve_id: id,
        solution: correction.solution,
        bareme: correction.bareme,
        difficulte: correction.difficulte,
        validee: correction.validee
      });
    }
    // Journal : qui publie quoi.
    await journaliserAdmin(entitlements && entitlements.userId, 'epreuve_creee', ligne.slug, {
      titre: ligne.titre, type: ligne.type, annee: ligne.annee,
      classe: ligne.classe, serie: ligne.serie, published: ligne.published
    });
    sendJson(res, 200, { success: true, id: id });
  } catch (error) {
    console.error('handleAdminCreateEpreuve error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : modifier une épreuve ───────────────────────────
async function handleAdminUpdateEpreuve(req, res, epreuveId) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    if (!validateUuid(epreuveId)) {
      sendJson(res, 400, { success: false, error: 'identifiant d\'épreuve invalide' });
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, 400, { success: false, error: 'JSON invalide' });
      return;
    }
    const row = await epreuves.epreuveParId(epreuveId, { restGet: payments.supabaseRestGet });
    if (!row) {
      sendJson(res, 404, { success: false, error: 'Épreuve introuvable' });
      return;
    }
    const existante = await epreuves.chargerCorrection(epreuveId, { restGet: payments.supabaseRestGet });
    // Fusion : ce que le corps ne mentionne pas est conservé.
    const fusion = Object.assign({}, row, body);
    const ligne = construireEpreuve(fusion);
    const correction = construireCorrection(Object.assign({}, existante || {}, body));

    if (ligne.published) {
      const erreurs = epreuves.verifierPublication(ligne, correction);
      if (erreurs.length) {
        sendJson(res, 400, { success: false, error: erreurs.join(' · '), erreurs });
        return;
      }
    }

    const token = getBearerToken(req);
    const write = await payments.userRestWrite(token, `/rest/v1/epreuves?id=eq.${encodeURIComponent(epreuveId)}`, 'PATCH', ligne);
    if (!write.ok) {
      sendJson(res, 500, { success: false, error: write.error || 'Mise à jour impossible' });
      return;
    }
    if (correction.solution || correction.bareme || correction.validee || existante) {
      const charge = {
        solution: correction.solution,
        bareme: correction.bareme,
        difficulte: correction.difficulte,
        validee: correction.validee,
        updated_at: new Date().toISOString()
      };
      if (existante) {
        await payments.userRestWrite(token, `/rest/v1/epreuve_corrections?epreuve_id=eq.${encodeURIComponent(epreuveId)}`, 'PATCH', charge);
      } else {
        await payments.userRestWrite(token, '/rest/v1/epreuve_corrections', 'POST', Object.assign({ epreuve_id: epreuveId }, charge));
      }
    }
    // Journal : qui modifie quoi (y compris un simple masquage / publication).
    await journaliserAdmin(entitlements && entitlements.userId, 'epreuve_modifiee', ligne.slug || epreuveId, {
      titre: ligne.titre, type: ligne.type, published: ligne.published,
      price: ligne.price, validee: correction.validee
    });
    sendJson(res, 200, { success: true, id: epreuveId });
  } catch (error) {
    console.error('handleAdminUpdateEpreuve error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : déposer un document d'épreuve ─────────────────
// L'admin dépose le PDF/Word directement depuis le back-office. Le
// fichier part dans le bucket privé « epreuves » (ou, à défaut de clé
// service, dans le dossier local du serveur) ; le serveur ne le sert
// qu'à l'élève qui a les droits.
const TAILLE_MAX_DOCUMENT = 15 * 1024 * 1024; // 15 Mo

async function televerserDansBucket(nom, buffer, typeMime) {
  const urlBase = process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const cle = process.env.SUPABASE_SERVICE_KEY || '';
  if (!urlBase || !cle) return false;
  const url = `${urlBase.replace(/\/$/, '')}/storage/v1/object/${epreuves.BUCKET}/${encodeURIComponent(nom)}`;
  try {
    const reponse = await fetchDelai(url, {
      method: 'POST',
      headers: {
        apikey: cle,
        Authorization: `Bearer ${cle}`,
        'Content-Type': typeMime || 'application/octet-stream',
        'x-upsert': 'true'
      },
      body: buffer
    }, 60000);
    if (!reponse.ok) {
      console.warn('[EPREUVES] téléversement bucket refusé :', reponse.status);
      return false;
    }
    return true;
  } catch (error) {
    console.warn('[EPREUVES] téléversement bucket impossible :', error.message);
    return false;
  }
}

async function handleAdminUploadEpreuve(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    let body;
    try {
      body = await readJsonBody(req, 24 * 1024 * 1024);
    } catch (error) {
      sendJson(res, 413, { success: false, error: 'Fichier trop volumineux (15 Mo maximum)' });
      return;
    }
    const nomBrut = sanitizeString(body.nom || 'document.pdf', 140);
    const extension = (nomBrut.split('.').pop() || '').toLowerCase();
    if (!epreuves.EXTENSIONS_AUTORISEES.includes(extension)) {
      sendJson(res, 400, {
        success: false,
        error: `Format non accepté (${extension || 'sans extension'}). Formats autorisés : ${epreuves.EXTENSIONS_AUTORISEES.join(', ')}`
      });
      return;
    }
    const data = String(body.data || '');
    if (!data) {
      sendJson(res, 400, { success: false, error: 'Fichier vide' });
      return;
    }
    const buffer = Buffer.from(data, 'base64');
    if (!buffer.length) {
      sendJson(res, 400, { success: false, error: 'Fichier illisible' });
      return;
    }
    if (buffer.length > TAILLE_MAX_DOCUMENT) {
      sendJson(res, 413, { success: false, error: 'Fichier trop volumineux (15 Mo maximum)' });
      return;
    }
    const nomPropre = nomBrut.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^-+/, '') || 'document.pdf';
    const typeMime = epreuves.infosFormat(extension, nomPropre).mime;

    // 1. Bucket privé (durable, recommandé)
    if (await televerserDansBucket(nomPropre, buffer, typeMime)) {
      await journaliserAdmin(entitlements && entitlements.userId, 'document_televerse', nomPropre, {
        octets: buffer.length, format: extension, stockage: 'bucket'
      });
      sendJson(res, 200, { success: true, reference: `supabase:${nomPropre}`, stockage: 'bucket', octets: buffer.length });
      return;
    }
    // 2. Repli : dossier local du serveur
    try {
      fs.mkdirSync(epreuves.dossierEpreuves(), { recursive: true });
      fs.writeFileSync(path.join(epreuves.dossierEpreuves(), nomPropre), buffer);
    } catch (error) {
      sendJson(res, 500, { success: false, error: 'Dépôt impossible : ' + error.message });
      return;
    }
    await journaliserAdmin(entitlements && entitlements.userId, 'document_televerse', nomPropre, {
      octets: buffer.length, format: extension, stockage: 'local'
    });
    sendJson(res, 200, { success: true, reference: nomPropre, stockage: 'local', octets: buffer.length });
  } catch (error) {
    console.error('handleAdminUploadEpreuve error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : l'élève a fait quoi ────────────────────────────
// Achats, téléchargements, consultations et signalements, avec le profil
// de l'élève (pays, classe, niveau) : l'admin voit l'activité réelle.
async function handleAdminActivite(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    const [unlocks, activites, signalements, epreuvesRows, profils] = await Promise.all([
      payments.supabaseRestGet('/rest/v1/unlocked_epreuves?select=*&order=created_at.desc&limit=500'),
      payments.supabaseRestGet('/rest/v1/epreuves_activites?select=*&order=created_at.desc&limit=1000'),
      payments.supabaseRestGet('/rest/v1/epreuves_signalements?select=*&order=created_at.desc&limit=300'),
      payments.supabaseRestGet('/rest/v1/epreuves?select=id,titre,matiere,type,pays,niveau,annee,classe,serie&limit=500'),
      payments.supabaseRestGet('/rest/v1/profiles?select=id,email,name,pays,classe,niveau&limit=1000')
    ]);

    const parEpreuve = new Map((Array.isArray(epreuvesRows) ? epreuvesRows : []).map(e => [String(e.id), e]));
    const parProfil = new Map((Array.isArray(profils) ? profils : []).map(p => [String(p.id), p]));

    const decrire = (userId) => {
      const p = parProfil.get(String(userId || ''));
      if (!p) return { id: userId || null, email: '', nom: '', pays: '', classe: '', niveau: '' };
      return {
        id: String(p.id),
        email: p.email || '',
        nom: p.name || '',
        pays: p.pays || '',
        classe: p.classe || '',
        niveau: p.niveau || ''
      };
    };
    const decrireEpreuve = (id) => {
      const e = parEpreuve.get(String(id || ''));
      if (!e) return { id: id || null, titre: '', matiere: '', type: '', pays: '', niveau: '', annee: null, classe: '', serie: '' };
      return {
        id: String(e.id),
        titre: e.titre || '',
        matiere: e.matiere || '',
        type: e.type || '',
        pays: e.pays || '',
        niveau: e.niveau || '',
        annee: e.annee || null,
        classe: e.classe || '',
        serie: e.serie || ''
      };
    };

    const achats = (Array.isArray(unlocks) ? unlocks : []).map(u => ({
      eleve: decrire(u.user_id),
      epreuve: decrireEpreuve(u.epreuve_id),
      prix: Number(u.price) || 0,
      date: u.created_at || null
    }));
    const actions = (Array.isArray(activites) ? activites : []).map(a => ({
      eleve: decrire(a.user_id),
      epreuve: decrireEpreuve(a.epreuve_id),
      action: a.action || '',
      date: a.created_at || null
    }));
    const rapports = (Array.isArray(signalements) ? signalements : []).map(s => ({
      eleve: decrire(s.user_id),
      epreuve: decrireEpreuve(s.epreuve_id),
      message: s.message || '',
      statut: s.statut || 'nouveau',
      date: s.created_at || null
    }));

    // Statistiques par épreuve.
    const stats = new Map();
    for (const a of achats) {
      const cle = a.epreuve.id;
      if (!cle) continue;
      const s = stats.get(cle) || { epreuve: a.epreuve, achats: 0, telechargements: 0, consultations: 0, signalements: 0, revenu: 0 };
      s.achats += 1;
      s.revenu += a.prix || 0;
      stats.set(cle, s);
    }
    for (const a of actions) {
      const cle = a.epreuve.id;
      if (!cle) continue;
      const s = stats.get(cle) || { epreuve: a.epreuve, achats: 0, telechargements: 0, consultations: 0, signalements: 0, revenu: 0 };
      if (a.action === 'telechargement') s.telechargements += 1;
      if (a.action === 'consultation') s.consultations += 1;
      stats.set(cle, s);
    }
    for (const r of rapports) {
      const cle = r.epreuve.id;
      if (!cle) continue;
      const s = stats.get(cle) || { epreuve: r.epreuve, achats: 0, telechargements: 0, consultations: 0, signalements: 0, revenu: 0 };
      s.signalements += 1;
      stats.set(cle, s);
    }

    sendJson(res, 200, {
      success: true,
      achats,
      actions,
      signalements: rapports,
      stats: Array.from(stats.values()),
      // L'admin sait tout de suite si la clé service est là : sans elle,
      // les téléchargements ne sont pas journalisés.
      journalActif: Boolean(process.env.SUPABASE_SERVICE_KEY)
    });
  } catch (error) {
    console.error('handleAdminActivite error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : alertes de sécurité ────────────────────────────────
//
// « Y a-t-il eu une tentative de piratage ? » — la question qu'on se pose
// le matin. La réponse est ici : les événements détectés par la garde, les
// adresses bloquées, et l'historique conservé en base (si la clé service
// est disponible).
async function handleAdminSecurite(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;

    const etatLocal = securite.etatSecurite();

    // Historique en base : la lecture se fait AVEC le jeton de l'administrateur,
    // sinon la politique RLS (lecture réservée aux admins) renvoie zéro ligne.
    const token = getBearerToken(req);
    let evenementsBase = [];
    let blocsBase = [];
    let journalDurable = false;
    try {
      const [ev, bl] = await Promise.all([
        payments.userRestGet(token,
          '/rest/v1/securite_evenements?select=type,gravite,ip,chemin,details,created_at&order=created_at.desc&limit=50'),
        payments.userRestGet(token,
          '/rest/v1/blocage_acces?select=type,valeur,motif,jusqu_a,created_at&order=created_at.desc&limit=50')
      ]);
      if (Array.isArray(ev)) { evenementsBase = ev; journalDurable = true; }
      if (Array.isArray(bl)) blocsBase = bl;
    } catch (e) { /* base indisponible : on renvoie la mémoire */ }

    sendJson(res, 200, {
      success: true,
      compteurs: etatLocal.compteurs,
      evenements: etatLocal.evenements,
      bloques: etatLocal.bloques,
      evenementsBase,
      blocsBase,
      // Le journal en base et la liste de blocage ne se remplissent que si
      // la clé service est présente sur le serveur.
      journalDurable,
      config: etatLocal.config
    });
  } catch (error) {
    console.error('handleAdminSecurite error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : lever un blocage ────────────────────────────────────
async function handleAdminDebloquer(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;

    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      sendJson(res, 400, { success: false, error: 'Corps JSON invalide' });
      return;
    }
    const ip = sanitizeString(body && body.ip ? body.ip : '', 64);
    if (!ip) {
      sendJson(res, 400, { success: false, error: 'Adresse IP manquante' });
      return;
    }

    securite.debloquer(ip, { restWrite: payments.supabaseRestWrite });
    await journaliserAdmin(entitlements.userId, 'deblocage_ip', ip, { ip });

    sendJson(res, 200, { success: true, ip, message: 'Blocage levé.' });
  } catch (error) {
    console.error('handleAdminDebloquer error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : données complètes (apprenants, contenus, progression) ──

function adminServiceKeyDisponible() {
  return Boolean(process.env.SUPABASE_SERVICE_KEY);
}

async function adminRestGet(endpoint) {
  try { return await payments.supabaseRestGet(endpoint); } catch (_) { return null; }
}

function normaliserTexteCle(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function classeLabelPourNiveau(niveau, serie) {
  const n = String(niveau || '').toLowerCase();
  if (n === 'brevet') return '3ème';
  if (n === 'bac') return serie ? `Terminale (série ${String(serie).toUpperCase()})` : 'Terminale';
  return niveau || '—';
}

function construireMatieresParClasseSerie(contextes, chapitresDb) {
  const ctxList = Array.isArray(contextes) ? contextes : [];
  const chapitres = Array.isArray(chapitresDb) ? chapitresDb : [];
  const resultat = [];
  for (const ctx of ctxList) {
    if (!ctx) continue;
    const matieres = ctx.matieres || {};
    const pays = { code: ctx.code || '', nom: ctx.nom || '', slug: ctx.slug || '' };
    const niveaux = [];

    const brevetMat = Array.isArray(matieres.brevet) ? matieres.brevet : [];
    if (brevetMat.length) {
      const matList = brevetMat.map(m => {
        const name = (m && (m.name || m.nom || m)) || '';
        const chapters = chapitres.filter(c => {
          const niv = String(c.niveau_code || c.niveau || '').toLowerCase();
          const sub = c.subject_name || (c.subjects && c.subjects.name) || c.matiere || '';
          const paysOk = !ctx.code || !c.pays && !(c.subjects && c.subjects.pays) || String(c.pays || (c.subjects && c.subjects.pays) || '').toUpperCase() === String(ctx.code).toUpperCase();
          return niv === 'brevet' && normaliserTexteCle(sub) === normaliserTexteCle(name) && paysOk;
        });
        return { nom: name, icone: (m && m.icon) || '', niveau: 'brevet', classe: '3ème', serie: null, chapitresTotal: chapters.length || null };
      });
      niveaux.push({ niveau: 'brevet', classe: '3ème', serie: null, libelle: '3ème (Brevet)', matieres: matList });
    }

    const bac = matieres.bac && typeof matieres.bac === 'object' ? matieres.bac : {};
    const series = Object.keys(bac).sort();
    for (const serie of series) {
      const arr = Array.isArray(bac[serie]) ? bac[serie] : [];
      if (!arr.length) continue;
      const matList = arr.map(m => {
        const name = (m && (m.name || m.nom || m)) || '';
        const chapters = chapitres.filter(c => {
          const niv = String(c.niveau_code || c.niveau || '').toLowerCase();
          const sSerie = String(c.serie_code || c.serie || '').toUpperCase();
          const sub = c.subject_name || (c.subjects && c.subjects.name) || c.matiere || '';
          const paysOk = !ctx.code || !c.pays && !(c.subjects && c.subjects.pays) || String(c.pays || (c.subjects && c.subjects.pays) || '').toUpperCase() === String(ctx.code).toUpperCase();
          return niv === 'bac' && sSerie === String(serie).toUpperCase() && normaliserTexteCle(sub) === normaliserTexteCle(name) && paysOk;
        });
        return { nom: name, icone: (m && m.icon) || '', niveau: 'bac', classe: 'Terminale', serie, chapitresTotal: chapters.length || null };
      });
      niveaux.push({ niveau: 'bac', classe: 'Terminale', serie, libelle: `Terminale — série ${serie}`, matieres: matList });
    }

    if (niveaux.length) resultat.push({ pays, niveaux });
  }
  return resultat;
}

// Cache court partagé : le tableau de bord, les apprenants et les chapitres
// lisent exactement les mêmes tables. Sans ce cache, une seule ouverture du
// panneau déclenchait 3 × 8 requêtes Supabase simultanées (jusqu'à 10 000
// lignes chacune). Un seul chargement est maintenant partagé, y compris
// entre requêtes concurrentes, pendant 20 secondes.
const ADMIN_DATA_TTL_MS = 20 * 1000;
let adminDonneesCache = { at: 0, value: null };
let adminDonneesEnCours = null;

function invaliderCacheAdmin() {
  adminDonneesCache = { at: 0, value: null };
}

async function chargerDonneesAdminCompletes() {
  const maintenant = Date.now();
  if (adminDonneesCache.value && maintenant - adminDonneesCache.at < ADMIN_DATA_TTL_MS) {
    return adminDonneesCache.value;
  }
  if (adminDonneesEnCours) return adminDonneesEnCours;
  adminDonneesEnCours = chargerDonneesAdminBrutes();
  try {
    const valeur = await adminDonneesEnCours;
    adminDonneesCache = { at: Date.now(), value: valeur };
    return valeur;
  } finally {
    adminDonneesEnCours = null;
  }
}

async function chargerDonneesAdminBrutes() {
  const serviceOk = adminServiceKeyDisponible();
  const [profiles, unlockedCh, unlockedEp, activites, epreuvesRows, subjectsRows, chaptersRows, admins] = await Promise.all([
    adminRestGet('/rest/v1/profiles?select=id,email,name,role,niveau,classe,serie,pays,points,created_at&order=created_at.desc&limit=5000'),
    adminRestGet('/rest/v1/unlocked_chapters?select=id,user_id,chapter_id,title,niveau,subject,price,provider,unlocked_at&order=unlocked_at.desc&limit=10000'),
    adminRestGet('/rest/v1/unlocked_epreuves?select=user_id,epreuve_id,title,niveau,price,provider,created_at&order=created_at.desc&limit=5000'),
    adminRestGet('/rest/v1/epreuves_activites?select=id,user_id,epreuve_id,action,created_at&order=created_at.desc&limit=5000'),
    adminRestGet('/rest/v1/epreuves?select=id,slug,pays,niveau,classe,serie,annee,matiere,type,titre,format,is_free,price,published,created_at&order=created_at.desc&limit=1000'),
    adminRestGet('/rest/v1/subjects?select=id,code,name,icon,niveau_code,serie_code,display_order,published,pays&limit=2000'),
    adminRestGet('/rest/v1/chapters?select=id,slug,subject_id,num,title,sa_label,classe,is_free,price,published,pays,subjects(id,code,name,icon,niveau_code,serie_code,pays)&order=num.asc&limit=5000'),
    adminRestGet('/rest/v1/profiles?select=id,email,name,role,created_at&role=eq.admin&limit=100')
  ]);

  const profilsAll = Array.isArray(profiles) ? profiles : [];
  const apprenants = profilsAll.filter(p => String(p.role || 'client').toLowerCase() !== 'admin');
  const unlocksCh = Array.isArray(unlockedCh) ? unlockedCh : [];
  const unlocksEp = Array.isArray(unlockedEp) ? unlockedEp : [];
  const acts = Array.isArray(activites) ? activites : [];
  const epreuves = Array.isArray(epreuvesRows) ? epreuvesRows : [];
  const subjects = Array.isArray(subjectsRows) ? subjectsRows : [];
  const chapters = Array.isArray(chaptersRows) ? chaptersRows : [];

  return { serviceOk, apprenants, profilsAll, unlocksCh, unlocksEp, acts, epreuves, subjects, chapters, admins: Array.isArray(admins) ? admins : [] };
}

function indexPar(list, keyFn) {
  const m = new Map();
  for (const item of (list || [])) {
    const k = keyFn(item);
    if (k == null) continue;
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(item);
  }
  return m;
}

function resumeEleve(eleve) {
  return {
    id: String(eleve.id || ''),
    nom: eleve.name || '',
    email: eleve.email || '',
    niveau: eleve.niveau || '',
    classe: eleve.classe || '',
    serie: eleve.serie || '',
    pays: eleve.pays || '',
    created_at: eleve.created_at || null
  };
}

function construireProgressionApprenants(donnees) {
  const { apprenants, unlocksCh, chapters } = donnees;
  const unlocksByUser = indexPar(unlocksCh, u => String(u.user_id || ''));
  const chaptersBySubjectName = indexPar(chapters, c => normaliserTexteCle(c.subject_name || (c.subjects && c.subjects.name) || '') + '|' + normaliserTexteCle(c.niveau_code || (c.subjects && c.subjects.niveau_code) || c.niveau || '') + '|' + normaliserTexteCle(c.serie_code || (c.subjects && c.subjects.serie_code) || ''));

  return apprenants.map(a => {
    const uid = String(a.id || '');
    const mesUnlocks = unlocksByUser.get(uid) || [];
    const coursMap = new Map();
    for (const u of mesUnlocks) {
      const key = normaliserTexteCle(u.subject || '') || 'cours';
      if (!coursMap.has(key)) coursMap.set(key, { matiere: u.subject || 'Cours', niveau: u.niveau || a.niveau || '', chapitresDebloques: [] });
      coursMap.get(key).chapitresDebloques.push({
        chapter_id: u.chapter_id || '',
        titre: u.title || '',
        debloque_le: u.unlocked_at || null,
        provider: u.provider || ''
      });
    }

    const cours = Array.from(coursMap.values()).map(c => {
      let totalConnus = null;
      const lookupKey = normaliserTexteCle(c.matiere) + '|' + normaliserTexteCle(c.niveau || a.niveau || '') + '|' + normaliserTexteCle(a.serie || '');
      const dbChaps = chaptersBySubjectName.get(lookupKey) || chaptersBySubjectName.get(normaliserTexteCle(c.matiere) + '|' + normaliserTexteCle(c.niveau || a.niveau || '') + '|') || null;
      if (dbChaps && dbChaps.length) totalConnus = dbChaps.length;
      const debloques = c.chapitresDebloques.length;
      const pctAcces = (totalConnus && totalConnus > 0) ? Math.round((debloques / totalConnus) * 100) : null;
      return {
        cours: c.matiere,
        niveau: c.niveau || a.niveau || '',
        classe: a.classe || '',
        serie: a.serie || '',
        chapitresDebloques: debloques,
        chapitresTotalConnus: totalConnus,
        progressionAcces: pctAcces,
        chapitres: c.chapitresDebloques
      };
    });

    return {
      apprenant: resumeEleve(a),
      totalChapitresDebloques: mesUnlocks.length,
      cours,
      progressionDisponible: cours.length > 0 || mesUnlocks.length > 0,
      noteProgression: 'Progression calculée sur les chapitres débloqués/accessibles. La complétion détaillée par chapitre/cours n’est pas enregistrée si non exposée par le système.'
    };
  });
}

async function handleAdminApprenants(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    const donnees = await chargerDonneesAdminCompletes();
    const { apprenants, unlocksCh, unlocksEp, acts, epreuves, chapters } = donnees;
    const unlocksByUser = indexPar(unlocksCh, u => String(u.user_id || ''));
    const unlocksEpByUser = indexPar(unlocksEp, u => String(u.user_id || ''));
    const actsByUser = indexPar(acts, a => String(a.user_id || ''));
    const epMap = new Map((epreuves || []).map(e => [String(e.id), e]));

    const progressionParApprenant = construireProgressionApprenants(donnees);
    const progByUser = new Map(progressionParApprenant.map(p => [String(p.apprenant.id), p]));

    const liste = apprenants.map(a => {
      const uid = String(a.id || '');
      const mesUnlocks = unlocksByUser.get(uid) || [];
      const mesUnlocksEp = unlocksEpByUser.get(uid) || [];
      const mesActs = actsByUser.get(uid) || [];
      const telechargements = mesActs.filter(x => x.action === 'telechargement').map(x => ({
        epreuve_id: x.epreuve_id,
        epreuve: (() => { const e = epMap.get(String(x.epreuve_id)); return e ? { id: e.id, titre: e.titre, matiere: e.matiere, type: e.type, niveau: e.niveau, annee: e.annee } : { id: x.epreuve_id }; })(),
        date: x.created_at || null
      }));
      const consultations = mesActs.filter(x => x.action === 'consultation').length;
      const prog = progByUser.get(uid);
      return {
        ...resumeEleve(a),
        points: a.points ?? null,
        chapitresDebloques: mesUnlocks.length,
        chapitresDebloquesDetails: mesUnlocks.map(u => ({ chapter_id: u.chapter_id, titre: u.title || '', matiere: u.subject || '', niveau: u.niveau || '', debloque_le: u.unlocked_at || null })),
        epreuvesAchetees: mesUnlocksEp.length,
        epreuvesAcheteesDetails: mesUnlocksEp.map(u => ({ epreuve_id: u.epreuve_id, titre: u.title || '', niveau: u.niveau || '', date: u.created_at || null })),
        telechargements: telechargements.length,
        telechargementsDetails: telechargements,
        consultationsEpreuves: consultations,
        progression: prog ? prog.cours : [],
        noteProgression: prog ? prog.noteProgression : 'Données de progression indisponibles.'
      };
    });

    const chapitresDisponibles = Array.isArray(chapters) ? chapters.filter(c => c && c.published !== false).length : null;
    sendJson(res, 200, {
      success: true,
      serviceKey: donnees.serviceOk,
      total: liste.length,
      apprenants: liste,
      progressionParApprenant: progressionParApprenant,
      compteurs: {
        apprenantsTotal: liste.length,
        chapitresDisponibles: chapitresDisponibles,
        chapitresDebloquesTotal: (unlocksCh || []).length,
        epreuvesTotal: (epreuves || []).length,
        epreuvesAcheteesTotal: (unlocksEp || []).length,
        telechargementsTotal: (acts || []).filter(a => a.action === 'telechargement').length,
        consultationsTotal: (acts || []).filter(a => a.action === 'consultation').length
      },
      progressionGlobale: {
        disponible: progressionParApprenant.length > 0,
        note: 'Aucun suivi de complétion par chapitre/cours n’est enregistré en base dans le schéma actuel ; la progression affichée est basée sur les accès/déblocages lorsque disponibles.'
      }
    });
  } catch (error) {
    console.error('handleAdminApprenants error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

async function handleAdminChapitres(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    const donnees = await chargerDonneesAdminCompletes();
    const { apprenants, unlocksCh, chapters, subjects } = donnees;
    const userMap = new Map((apprenants || []).map(a => [String(a.id), a]));
    const unlocksByChapter = indexPar(unlocksCh, u => String(u.chapter_id || ''));

    const chapitres = (chapters || []).map(c => {
      const sid = String(c.subject_id || (c.subjects && c.subjects.id) || '');
      const sub = subjects.find(s => String(s.id) === sid) || c.subjects || null;
      const cid = String(c.id || '');
      const cslug = String(c.slug || '');
      const deb = []
        .concat(unlocksByChapter.get(cid) || [])
        .concat(cslug ? (unlocksByChapter.get(cslug) || []) : []);
      const seen = new Set();
      const debloquesPar = deb.filter(u => {
        const k = String(u.user_id || '') + '|' + String(u.unlocked_at || '');
        if (seen.has(k)) return false; seen.add(k); return true;
      }).map(u => {
        const el = userMap.get(String(u.user_id || '')) || null;
        return {
          user_id: String(u.user_id || ''),
          nom: el ? (el.name || '') : '',
          email: el ? (el.email || '') : '',
          niveau: el ? (el.niveau || '') : '',
          classe: el ? (el.classe || '') : '',
          serie: el ? (el.serie || '') : '',
          debloque_le: u.unlocked_at || null,
          provider: u.provider || ''
        };
      });
      return {
        id: cid,
        slug: c.slug || '',
        titre: c.title || '',
        numero: c.num ?? null,
        matiere: (sub && sub.name) || c.subject_name || '',
        matiere_code: (sub && sub.code) || '',
        niveau: (sub && sub.niveau_code) || c.niveau_code || c.niveau || '',
        serie: (sub && sub.serie_code) || c.serie_code || c.serie || '',
        classe: c.classe || '',
        pays: c.pays || (sub && sub.pays) || '',
        gratuit: Boolean(c.is_free),
        publie: c.published !== false,
        prix: c.price ?? 0,
        debloquesPar,
        nbDebloques: debloquesPar.length
      };
    });

    let contextes = [];
    try { contextes = typeof listContexts === 'function' ? listContexts() : Object.values(CONTEXTS || {}); } catch (_) { try { contextes = Object.values(CONTEXTS || {}); } catch (_) {} }
    const matieresParClasseSerie = construireMatieresParClasseSerie(contextes, chapitres);

    const parCours = new Map();
    for (const ch of chapitres) {
      const key = `${ch.niveau}|${ch.serie || ''}|${ch.classe || ''}|${ch.matiere}`;
      if (!parCours.has(key)) parCours.set(key, { matiere: ch.matiere, niveau: ch.niveau, classe: ch.classe, serie: ch.serie, pays: ch.pays, chapitres: 0, debloquesTotal: 0 });
      const g = parCours.get(key);
      g.chapitres += 1;
      g.debloquesTotal += ch.nbDebloques || 0;
    }

    sendJson(res, 200, {
      success: true,
      serviceKey: donnees.serviceOk,
      compteurs: {
        chapitresTotal: chapitres.length,
        chapitresPublies: chapitres.filter(c => c.publie).length,
        matieresCours: parCours.size,
        debloquesTotal: (unlocksCh || []).length
      },
      matieresParClasseSerie,
      chapitres,
      cours: Array.from(parCours.values()).sort((a,b) => String(a.matiere).localeCompare(String(b.matiere), 'fr'))
    });
  } catch (error) {
    console.error('handleAdminChapitres error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// ── Administration : les visites du site (même sans inscription) ────
async function handleAdminVisites(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;

    const lignes = await payments.supabaseRestGet(
      '/rest/v1/site_visits?select=visitor_hash,path,referrer,device,browser,country,connecte,created_at&order=created_at.desc&limit=5000'
    );
    if (lignes === null) {
      sendJson(res, 200, {
        success: true,
        disponible: false,
        message: 'La collecte des visites n’est pas encore active : appliquez la migration MIGRATION_22_site_visits.sql dans Supabase, puis rechargez cette page.'
      });
      return;
    }

    const arr = Array.isArray(lignes) ? lignes : [];
    const cleJour = (valeur) => {
      const d = valeur ? new Date(valeur) : null;
      if (!d || isNaN(d.getTime())) return '';
      return d.toISOString().slice(0, 10);
    };
    const aujourdHui = cleJour(new Date().toISOString());
    const hier = cleJour(new Date(Date.now() - 86400000).toISOString());

    const uniques = new Set();
    const uniquesJour = new Set();
    const uniquesHier = new Set();
    const pages = new Map();
    const sources = new Map();
    const appareils = new Map();
    const navigateurs = new Map();
    const jours = new Map();
    for (let i = 13; i >= 0; i--) {
      const date = cleJour(new Date(Date.now() - i * 86400000).toISOString());
      jours.set(date, { date, visites: 0, uniques: new Set() });
    }

    let visitesAujourdHui = 0;
    let visitesHier = 0;
    let connectes = 0;

    const compter = (map, cle) => {
      const k = String(cle || '').slice(0, 160);
      map.set(k, (map.get(k) || 0) + 1);
    };

    arr.forEach(v => {
      const date = cleJour(v && v.created_at);
      const visiteur = String((v && v.visitor_hash) || '');
      if (visiteur) uniques.add(visiteur);
      if (date === aujourdHui) {
        visitesAujourdHui++;
        if (visiteur) uniquesJour.add(visiteur);
      }
      if (date === hier) {
        visitesHier++;
        if (visiteur) uniquesHier.add(visiteur);
      }
      if (v && v.connecte) connectes++;
      compter(pages, (v && v.path) || '/');
      compter(sources, (v && v.referrer) || 'Accès direct');
      compter(appareils, (v && v.device) || 'ordinateur');
      compter(navigateurs, (v && v.browser) || 'Autre');
      const j = jours.get(date);
      if (j) {
        j.visites++;
        if (visiteur) j.uniques.add(visiteur);
      }
    });

    const classer = (map) => Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([nom, visites]) => ({ nom, visites }));

    sendJson(res, 200, {
      success: true,
      disponible: true,
      fenetre: arr.length,
      total: arr.length,
      visiteursUniques: uniques.size,
      aujourdHui: visitesAujourdHui,
      hier: visitesHier,
      uniquesAujourdHui: uniquesJour.size,
      uniquesHier: uniquesHier.size,
      connectes,
      anonymes: Math.max(0, arr.length - connectes),
      jours: Array.from(jours.values()).map(j => ({ date: j.date, visites: j.visites, uniques: j.uniques.size })),
      pages: classer(pages).slice(0, 12).map(p => ({ path: p.nom, visites: p.visites })),
      sources: classer(sources).slice(0, 10).map(s => ({ source: s.nom, visites: s.visites })),
      appareils: classer(appareils).map(a => ({ nom: a.nom, visites: a.visites })),
      navigateurs: classer(navigateurs).slice(0, 6).map(n => ({ nom: n.nom, visites: n.visites })),
      recentes: arr.slice(0, 60).map(v => ({
        date: (v && v.created_at) || null,
        path: (v && v.path) || '/',
        device: (v && v.device) || 'ordinateur',
        browser: (v && v.browser) || 'Autre',
        referrer: (v && v.referrer) || '',
        connecte: Boolean(v && v.connecte)
      }))
    });
  } catch (error) {
    console.error('handleAdminVisites error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

async function handleAdminDashboard(req, res) {
  try {
    const entitlements = await exigerAdmin(req, res);
    if (!entitlements) return;
    const donnees = await chargerDonneesAdminCompletes();
    const { apprenants, unlocksCh, unlocksEp, acts, epreuves, chapters } = donnees;
    const epreuvesList = epreuves || [];
    const published = epreuvesList.filter(e => e && e.published).length;
    const chapitresPublies = (chapters || []).filter(c => c && c.published !== false).length;
    const coursSet = new Set((chapters || []).map(c => `${(c.subjects && c.subjects.niveau_code) || c.niveau_code || ''}|${(c.subjects && c.subjects.serie_code) || c.serie_code || ''}|${(c.subjects && c.subjects.name) || c.subject_name || ''}`).filter(x => x !== '||'));
    sendJson(res, 200, {
      success: true,
      serviceKey: donnees.serviceOk,
      compteurs: {
        apprenantsTotal: apprenants.length,
        chapitresDisponibles: chapitresPublies || (chapters || []).length,
        chapitresTotal: (chapters || []).length,
        coursActifs: coursSet.size,
        epreuvesTotal: epreuvesList.length,
        epreuvesPubliees: published,
        chapitresDebloquesTotal: (unlocksCh || []).length,
        epreuvesAcheteesTotal: (unlocksEp || []).length,
        telechargementsTotal: (acts || []).filter(a => a.action === 'telechargement').length,
        consultationsTotal: (acts || []).filter(a => a.action === 'consultation').length
      }
    });
  } catch (error) {
    console.error('handleAdminDashboard error:', error);
    sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
  }
}

// Liste des pages indexables : pages landing (programme officiel de
// chaque pays actif) + chapitres publiés en base. Mise en cache 10 min
// pour ne pas interroger Supabase à chaque requête.
let seoPagesCache = null;
let seoPagesCacheAt = 0;
async function collectSeoPages(force = false) {
  const now = Date.now();
  if (!force && seoPagesCache && now - seoPagesCacheAt < 10 * 60 * 1000) {
    return seoPagesCache;
  }

  const pages = [];
  for (const ctx of Object.values(CONTEXTS)) {
    if (!ctx.actif) continue;
    const landing = seo.buildLandingPages(ctx.curriculum, ctx);
    const landingSlugs = new Set(landing.map(p => p.slug));
    const chapters = seo.buildChapterPages(await fetchPublishedChapters(ctx), ctx)
      .filter(c => !landingSlugs.has(c.slug));
    pages.push(...landing, ...chapters);
  }
  seoPagesCache = pages;
  seoPagesCacheAt = now;
  return seoPagesCache;
}

// Page d'accueil d'un pays : index des matières par niveau et série.
function renderCountryHome(ctx) {
  const textes = ctx.textes;
  const matieres = ctx.matieres || {};
  const seriesBac = Object.keys(matieres.bac || {});
  const listBac = seriesBac.map(s => {
    const items = (matieres.bac[s] || []).map(m =>
      `<li><a href="/${ctx.slug}/cours/${seo.slugify(`${m.name}-terminale-serie-${s}`)}.html">${escapeHtml(m.name)}</a></li>`
    ).join('');
    return `<h2>Terminale — série ${s}</h2><ul style="line-height:1.9;">${items}</ul>`;
  }).join('');
  const listBrevet = (matieres.brevet || []).map(m =>
    `<li><a href="/${ctx.slug}/cours/${seo.slugify(`${m.name}-3eme-brevet`)}.html">${escapeHtml(m.name)}</a></li>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="${ctx.langue || 'fr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Cours ${textes.slogan} | ${SITE_NAME}</title>
<meta name="description" content="Tous les cours du programme officiel ${textes.slogan} : ${ctx.nom}. Fiches, QCM corrigés et tuteur IA 24h/24.">
<link rel="canonical" href="${SITE_URL}/${ctx.slug}/">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Revisy">
<meta property="og:title" content="Cours ${escapeHtml(textes.slogan)} | Revisy">
<meta property="og:description" content="Tous les cours du programme officiel ${escapeHtml(textes.slogan)} : ${escapeHtml(ctx.nom)}.">
<meta property="og:url" content="${SITE_URL}/${ctx.slug}/">
<meta property="og:image" content="${SITE_URL}/icon-512.png">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header style="max-width:900px;margin:0 auto;padding:20px 18px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
  <a href="/" style="font-weight:800;font-size:1.2rem;color:#0f172a;text-decoration:none;">📖 Revisy</a>
  <a href="/?pays=${ctx.code}" style="background:#2563eb;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:700;">Commencer gratuitement</a>
</header>
<main style="max-width:900px;margin:0 auto;padding:10px 18px 60px;">
  <p style="color:#64748b;font-size:0.9rem;margin:0 0 6px;"><a href="/" style="color:#2563eb;">Accueil</a> › ${escapeHtml(ctx.nom)}</p>
  <h1 style="font-size:2rem;color:#0f172a;margin:6px 0 12px;line-height:1.2;">Cours du programme officiel ${escapeHtml(ctx.nom)}</h1>
  <p style="font-size:1.05rem;color:#334155;max-width:760px;">
    ${escapeHtml(ctx.nomLong)} — ${escapeHtml(textes.slogan)}. Cours clairs, fiches synthétiques, QCM corrigés et tuteur IA 24h/24.
  </p>
  <h2 style="color:#0f172a;margin-top:34px;">${escapeHtml(ctx.libelleExamen.brevet)} — ${escapeHtml(ctx.classes.brevet)}</h2>
  <ul style="line-height:1.9;color:#334155;padding-left:22px;">${listBrevet}</ul>
  ${listBac}
</main>
<footer style="border-top:1px solid #e2e8f0;padding:22px 18px;text-align:center;color:#64748b;font-size:0.85rem;">
  © ${new Date().getFullYear()} Revisy — ${escapeHtml(textes.slogan)}
</footer>
</body>
</html>`;
}

// echappement HTML local (le module SEO expose le sien, mais on reste autonome)
function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const SITE_URL = (process.env.APP_BASE_URL_FRONT || process.env.APP_BASE_URL || 'https://revisy.onrender.com').replace(/\/$/, '');
const SITE_NAME = 'Revisy';

async function route(req, res) {
  const requestPath = (req.url || '/').split('?')[0];

  // ── Garde-fou sécurité : adresse bloquée ? ─────────────────────
  // Une IP bloquée (aspiration de contenu, force brute sur l'espace
  // admin, balayage de fichiers internes) est refusée immédiatement.
  const verdict = securite.verifierAcces(req, { ipResolver: getClientIp });
  if (!verdict.autorise) {
    // Redirection silencieuse : le pirate repart sur l'accueil sans savoir
    // qu'il a été reconnu. L'API garde son refus JSON (securite.redirigerIntrus
    // écarte /v1).
    if (securite.redirigerIntrus(req, res, requestPath)) return;
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: false,
      code: 'ACCES_BLOQUE',
      error: 'Accès temporairement bloqué. Si vous pensez que c\'est une erreur, contactez le support.'
    }));
    return;
  }

  // ── Page admin : jamais téléchargeable en direct ───────────────
  // admin.html n'est servi que par /admin-panel (admin vérifié par code
  // email). Une demande directe répond 404, sans redirection, pour ne pas
  // confirmer l'existence du fichier ni laisser croire qu'il est public.
  if (requestPath === '/admin.html') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — introuvable');
    return;
  }

  // ── Honeypot & Fichiers internes sensibles : blocage immédiat ──
  if (securite.detecterFichierInterdit(requestPath)) {
    securite.declencher('fichier_interdit', 'critique',
      `Tentative d'accès à une ressource interdite ou scanner malveillant : ${requestPath}`,
      getClientIp(req), requestPath, { restWrite: payments.supabaseRestWrite });
    // Même traitement que pour une adresse bloquée : on renvoie le scanner
    // vers l'accueil au lieu de lui confirmer que la ressource existe.
    if (securite.redirigerIntrus(req, res, requestPath)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — introuvable');
    return;
  }

  // ── Auto-éjection : aucun automate n'entre dans l'administration ──
  // Que le pirate pilote son navigateur à la main ou par une IA, la requête
  // est reconnue comme non humaine : validations révoquées, adresse bloquée,
  // alerte envoyée, accès refusé.
  if (requestPath !== '/v1/admin/eject' && estCheminAdministration(requestPath)
      && requestPath !== '/v1/admin/approval' && requestPath !== '/v1/admin/approval/decision') {
    const automatisation = securite.detecterAutomate(req);
    if (automatisation.automate) {
      await ejecterAccesAutomatise(req, automatisation.raisons.join(', '));
      if (securite.redirigerIntrus(req, res, requestPath)) return;
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        success: false,
        code: 'ADMIN_AUTOMATE_EJECTE',
        error: 'Accès administration refusé : client automatisé détecté. Validations révoquées.'
      }));
      return;
    }
  }

  // ── Rate limiting global ───────────────────────────────────────
  if (isRateLimited(req)) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'Trop de requêtes. Attendez un moment.' }));
    return;
  }

  // ── Rate limiting renforcé sur l'espace administrateur ───────────
  // Le back-office n'a rien à faire en rafale : on le limite fort.
  if (requestPath.startsWith('/v1/admin') || requestPath === '/admin-panel') {
    if (isAdminRateLimited(req)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes sur l\'administration.' }));
      return;
    }
  }

  // ── Protection CSRF/Origin pour requêtes mutantes API ─────────────
  // Défense en profondeur : les endpoints sensibles utilisent déjà Bearer + authZ,
  // mais on rejette les origines navigateur manifestement non autorisées.
  const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  if (MUTATING.has(req.method) && (requestPath.startsWith('/v1/') || requestPath.startsWith('/webhook/'))) {
    const origin = String(req.headers.origin || '').trim();
    if (origin) {
      const host = String(req.headers.host || '').split(',')[0].trim().toLowerCase();
      const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim().toLowerCase();
      const allowed = new Set([`${proto}://${host}`, `https://${host}`, `http://${host}`]);
      const envOrigin = String(process.env.APP_ORIGIN || '').trim();
      if (envOrigin) allowed.add(envOrigin.replace(/\/$/, ''));
      // localhost dev
      allowed.add('http://localhost:3000'); allowed.add('http://127.0.0.1:3000');
      allowed.add('http://localhost:5000'); allowed.add('http://127.0.0.1:5000');
      const okOrigin = allowed.has(origin.replace(/\/$/, ''));
      // Webhooks externes (ex: FedaPay) n'ont pas d'origin navigateur fiable; ils sont vérifiés par signature.
      const isWebhook = requestPath.startsWith('/webhook/');
      if (!okOrigin && !isWebhook) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Origine non autorisée' }));
        return;
      }
    }
  }

  // ── La page d'administration : servie aux admins uniquement ──────
  if (requestPath === '/admin-panel' && req.method === 'GET') {
    return handleAdminPanel(req, res);
  }

  // ── Endpoint : Récupérer les chapitres filtrés par pays, classe, série ──
  if (req.method === 'GET' && requestPath === '/v1/chapters/student') {
    return handleGetChaptersForStudent(req, res);
  }

  // ── Épreuves (sujets gratuits / corrigés payants) ─────────────────
  if (req.method === 'GET' && requestPath === '/v1/epreuves') {
    return handleGetEpreuves(req, res);
  }

  // ── Santé du service (public, léger) ───────────────────────────
  if (req.method === 'GET' && requestPath === '/health') {
    return handleHealth(req, res);
  }

  // ── Épreuves types (documents originaux, sans base de données) ─────
  // Elles sont déjà dans le dépôt : l'élève peut les télécharger même si
  // le catalogue des sujets officiels n'est pas encore en base.
  if (req.method === 'GET' && requestPath === '/v1/epreuves-types') {
    return handleListerEpreuvesTypes(req, res);
  }
  const fichierEpreuveType = requestPath.match(/^\/v1\/epreuves-types\/([^/]+)$/);
  if (req.method === 'GET' && fichierEpreuveType) {
    return handleTelechargerEpreuveType(req, res, decodeURIComponent(fichierEpreuveType[1]));
  }

  const telechargerEpreuve = requestPath.match(/^\/v1\/epreuves\/([^/]+)\/telecharger$/);
  if (req.method === 'GET' && telechargerEpreuve) {
    return handleTelechargerEpreuve(req, res, decodeURIComponent(telechargerEpreuve[1]));
  }

  // Consulter le corrigé (solution rédigée, barème, difficulté).
  const consulterEpreuve = requestPath.match(/^\/v1\/epreuves\/([^/]+)$/);
  if (req.method === 'GET' && consulterEpreuve) {
    return handleConsulterEpreuve(req, res, decodeURIComponent(consulterEpreuve[1]));
  }

  // Signaler une erreur sur un corrigé.
  const signalerEpreuve = requestPath.match(/^\/v1\/epreuves\/([^/]+)\/signaler$/);
  if (req.method === 'POST' && signalerEpreuve) {
    return handleSignalerEpreuve(req, res, decodeURIComponent(signalerEpreuve[1]));
  }

  // Middleware Express — mêmes contrôles que handleTelechargerEpreuve (JWT + unlock).
  // À utiliser si vous migrez plus tard vers Express.
  // Exemple : router.get('/v1/epreuves/:id/download-solution', requireSolutionAccess, handler)
  const downloadSolution = requestPath.match(/^\/v1\/epreuves\/([^/]+)\/download-solution$/);
  if (req.method === 'GET' && downloadSolution) {
    return handleTelechargerEpreuve(req, res, decodeURIComponent(downloadSolution[1]));
  }

  // ── Administration des épreuves ───────────────────────────────────
  if (req.method === 'GET' && requestPath === '/v1/auth/me') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes. Attendez un moment.' }));
      return;
    }
    return handleAuthMe(req, res);
  }

  // ── Vérification admin par code email ──────────────────────────────
  if (req.method === 'POST' && requestPath === '/v1/auth/admin-verification/send') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, code: 'TROP_DE_REQUETES', error: 'Trop de requêtes. Attendez un moment.' }));
      return;
    }
    return handleAdminVerificationSend(req, res);
  }
  if (req.method === 'POST' && requestPath === '/v1/auth/admin-verification/verify') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, code: 'TROP_DE_REQUETES', error: 'Trop de requêtes. Attendez un moment.' }));
      return;
    }
    return handleAdminVerificationVerify(req, res);
  }

  // ── Approbation propriétaire connexion admin (lien email) ─────────
  if ((requestPath === '/v1/admin/approval' || requestPath === '/v1/admin/approval/decision') && (req.method === 'GET' || req.method === 'POST')) {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderApprovalPage({ title: 'Trop de tentatives', message: 'Trop de tentatives de validation. Patientez une minute puis réessayez.', ok: false }));
      return;
    }
    return handleAdminApprovalDecision(req, res);
  }

  // ── Auto-éjection signalée par le navigateur (navigateur piloté) ──────
  // Le serveur ne peut pas toujours voir l'automatisation (un Chromium
  // piloté se présente comme un vrai navigateur) : la page admin prévient
  // ici, et le serveur révoque les validations et bloque l'adresse.
  if (requestPath === '/v1/admin/eject') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { success: false, error: 'Méthode non autorisée' });
      return;
    }
    // Anti-CSRF strict : une page tierce ne doit pas pouvoir révoquer les
    // validations admin d'un visiteur. Origine obligatoire et identique au
    // site, et corps JSON explicite (pas de POST « vide » déclenché à distance).
    if (!verifierMemeOrigine(req)) {
      sendJson(res, 403, { success: false, code: 'ORIGINE_REFUSEE', error: 'Origine manquante ou non autorisée' });
      return;
    }
    const typeContenu = String(req.headers['content-type'] || '').toLowerCase();
    if (!typeContenu.startsWith('application/json')) {
      sendJson(res, 415, { success: false, code: 'CONTENT_TYPE_INVALIDE', error: 'Corps JSON obligatoire' });
      return;
    }
    let corps;
    try {
      corps = await readJsonBody(req, 8 * 1024);
    } catch (err) {
      sendJson(res, err && err.statusCode ? err.statusCode : 400, {
        success: false,
        code: (err && err.code) || 'INVALID_JSON',
        error: 'Corps JSON obligatoire'
      });
      return;
    }
    const signaux = Array.isArray(corps.signaux)
      ? corps.signaux.filter(s => typeof s === 'string').slice(0, 8).map(s => cleanText(s, 60)).filter(Boolean)
      : [];
    if (signaux.length === 0) {
      sendJson(res, 400, { success: false, code: 'CORPS_VIDE', error: 'Corps JSON obligatoire : signaux d’automatisation attendus' });
      return;
    }
    const resultat = await ejecterAccesAutomatise(req, `signal navigateur (${signaux.join(', ')})`);
    if (!resultat.userId) {
      sendJson(res, 401, { success: false, authenticated: false });
      return;
    }
    sendJson(res, 200, { success: true, ejected: true, approbationsRevoquees: resultat.revoquees });
    return;
  }

  // ── Administration : supervision (apprenants, contenus, progression) ──
  if (req.method === 'GET' && requestPath === '/v1/admin/dashboard') {
    return handleAdminDashboard(req, res);
  }
  if (req.method === 'GET' && requestPath === '/v1/admin/apprenants') {
    return handleAdminApprenants(req, res);
  }
  if (req.method === 'GET' && requestPath === '/v1/admin/chapitres') {
    return handleAdminChapitres(req, res);
  }
  if (req.method === 'GET' && requestPath === '/v1/admin/visites') {
    return handleAdminVisites(req, res);
  }

  if (requestPath === '/v1/admin/epreuves') {
    if (req.method === 'GET') return handleAdminEpreuves(req, res);
    if (req.method === 'POST') return handleAdminCreateEpreuve(req, res);
  }

  if (requestPath === '/v1/admin/epreuves/activite' && req.method === 'GET') {
    return handleAdminActivite(req, res);
  }

  // Actualisation d'une campagne : ces deux routes doivent être testées
  // AVANT la route générique « /v1/admin/epreuves/:id » (le slug
  // « couverture » serait pris pour un identifiant).
  if (requestPath === '/v1/admin/epreuves/couverture' && req.method === 'GET') {
    return handleAdminCouvertureEpreuves(req, res);
  }
  if (requestPath === '/v1/admin/admins' && req.method === 'GET') {
    return handleAdminComptesAdmins(req, res);
  }
  // ── Alertes de sécurité (piratage, blocage, journal) ───────────
  if (requestPath === '/v1/admin/securite' && req.method === 'GET') {
    return handleAdminSecurite(req, res);
  }
  if (requestPath === '/v1/admin/securite/debloquer' && req.method === 'POST') {
    return handleAdminDebloquer(req, res);
  }
  if (requestPath === '/v1/admin/admins/retrograder' && req.method === 'POST') {
    return handleAdminRetrograderAdmin(req, res);
  }
  if (requestPath === '/v1/admin/epreuves/campagne' && req.method === 'POST') {
    return handleAdminCampagneEpreuves(req, res);
  }
  if (requestPath === '/v1/admin/epreuves/generer' && req.method === 'POST') {
    return handleAdminGenererEpreuve(req, res);
  }

  if (requestPath === '/v1/admin/exercices' && req.method === 'POST') {
    return handleAdminAddExercice(req, res);
  }

  if (requestPath === '/v1/admin/epreuves/televerser' && req.method === 'POST') {
    return handleAdminUploadEpreuve(req, res);
  }

  const modifierEpreuve = requestPath.match(/^\/v1\/admin\/epreuves\/([^/]+)$/);
  if (req.method === 'PATCH' && modifierEpreuve) {
    return handleAdminUpdateEpreuve(req, res, decodeURIComponent(modifierEpreuve[1]));
  }

  if (req.method === 'POST' && requestPath === '/v1/ai/generate-course') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes de génération de cours. Attendez un moment.' }));
      return;
    }
    return handleGenerateCourse(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/ai/chat') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes de chat IA. Attendez un moment.' }));
      return;
    }
    return handleChat(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/ai/image') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, code: 'CHAT_RATE_LIMIT', error: 'Trop d’illustrations en peu de temps. Patiente un moment.' }));
      return;
    }
    return handleAiImage(req, res);
  }

  if (req.method === 'POST' && requestPath === '/_test/ai-image-connecte') {
    if (process.env.REVSERV_TEST !== '1') {
      sendJson(res, 404, { success: false, error: 'Endpoint de test non disponible' });
      return;
    }
    try {
      const body = await readJsonBody(req);
      const { token, userId, action, count } = body || {};
      if (!token || !userId) {
        sendJson(res, 400, { success: false, error: 'Token et userId requis' });
        return;
      }
      registerIllustrationTestUser(token, { id: userId, email: '', name: '' });
      // Action de test : pré-remplir le compteur quotidien pour simuler le quota.
      if (action === 'set_quota') {
        const n = Math.max(0, Number(count) || 0);
        compteurIllustrationJour.set(String(userId), { jour: jourUtcMs(Date.now()), count: n });
      }
      if (action === 'clear_quota') {
        compteurIllustrationJour.delete(String(userId));
      }
      const reqTest = { url: '/v1/ai/image', method: 'POST', headers: { authorization: 'Bearer ' + token } };
      const uidFromRequest = await userIdFromRequest(reqTest);
      const quota = compteurIllustrationJour.get(String(userId));
      sendJson(res, 200, {
        success: true,
        userId,
        userIdFromRequest: uidFromRequest,
        registered: illustrationTestTokens.has(token),
        quotaCount: quota ? quota.count : 0
      });
    } catch (err) {
      sendJson(res, 500, { success: false, error: err && err.message });
    }
    return;
  }

  if (requestPath === '/v1/ai/health') {
    return handleAiHealth(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/ai/program-outline') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes de programme. Attendez un moment.' }));
      return;
    }
    return handleProgramOutline(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/ai/quiz-bank') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes de banque d\'exercices. Attendez un moment.' }));
      return;
    }
    return handleQuizBank(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/ai/chapter-exercises') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de requêtes d\'exercices. Attendez un moment.' }));
      return;
    }
    return handleChapterExercises(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/payments/create-transaction') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de tentatives de paiement. Attendez un moment.' }));
      return;
    }
    return handleCreateTransaction(req, res);
  }

  if (req.method === 'POST' && requestPath === '/v1/payments/verify') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de vérifications de paiement. Attendez un moment.' }));
      return;
    }
    return handleVerifyPayment(req, res);
  }

  // ── SEO : pages landing, sitemap, robots ──────────────────────────
  if (requestPath === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
    res.end(seo.buildRobots());
    return;
  }

  if (requestPath === '/sitemap.xml') {
    const pages = await collectSeoPages();
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.end(seo.buildSitemap(pages));
    return;
  }

  // Alias historique : /cours/<slug>.html -> /<pays>/cours/<slug>.html
  if (requestPath.startsWith('/cours/') && requestPath.endsWith('.html')) {
    const slug = requestPath.slice('/cours/'.length, -'.html'.length);
    const def = CONTEXTS[DEFAULT_CODE];
    res.writeHead(301, { 'Location': `/${def.slug}/cours/${slug}.html`, 'Cache-Control': 'public, max-age=3600' });
    res.end();
    return;
  }

  // Page d'accueil d'un pays : /<pays>/
  const countryHome = requestPath.match(/^\/([a-z][a-z0-9-]{1,15})\/?$/i);
  if (countryHome) {
    const ctx = getContextBySlug(countryHome[1]);
    if (ctx) {
      if (!ctx.actif) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Bientôt disponible</title></head><body><h1>${escapeHtml(ctx.nom)} — bientôt disponible</h1><p><a href="/">Retour à l'accueil</a></p></body></html>`);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      res.end(renderCountryHome(ctx));
      return;
    }
  }

  // Page d'un pays : /<pays>/cours/<slug>.html
  const countryCourse = requestPath.match(/^\/([a-z][a-z0-9-]{1,15})\/cours\/([^/]+)\.html$/i);
  if (countryCourse) {
    const ctx = getContextBySlug(countryCourse[1]);
    let slug;
    try {
      slug = decodeURIComponent(countryCourse[2]);
    } catch (_) {
      slug = '';
    }
    if (!ctx || !ctx.actif) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Page introuvable</title></head><body><h1>404</h1><p><a href="/">Retour à l\'accueil</a></p></body></html>');
      return;
    }
    const pages = await collectSeoPages();
    let page = pages.find(p => p.slug === slug && p.country === ctx.code);
    // Page chapitre : on recharge le cours complet (contenu réel = SEO)
    if (page && page.kind === 'chapter' && !page.content) {
      const row = await fetchChapterDetail(page.dbSlug, ctx);
      const full = seo.buildChapterPages(Array.isArray(row) ? row : [], ctx);
      if (full.length) page = full[0];
    }
    // Filet : slug de chapitre absent du cache
    if (!page) {
      const row = await fetchChapterDetail(slug, ctx);
      const chapterPages = seo.buildChapterPages(Array.isArray(row) ? row : [], ctx);
      if (chapterPages.length) page = chapterPages[0];
    }
    if (page) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      res.end(seo.renderLandingPage(page, pages));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Page introuvable</title></head><body><h1>404</h1><p><a href="/">Retour à l\'accueil</a></p></body></html>');
    return;
  }

  if (req.method === 'POST' && requestPath === '/webhook/fedapay') {
    if (isSensitiveRateLimited(req, requestPath)) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Trop de webhooks. Attendez un moment.' }));
      return;
    }
    return handleFedapayWebhook(req, res);
  }

  // ── Authentification client dédiée (séparation des parcours) ───────
  if (requestPath === '/connexion' || requestPath.startsWith('/connexion/') ||
      requestPath === '/inscription' || requestPath.startsWith('/inscription/')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Robots-Tag': 'noindex, nofollow'
    });
    return fs.readFile(path.join(ROOT, 'connexion.html'), (err, data) => {
      if (err) { res.writeHead(404); res.end('404'); return; }
      res.end(data);
    });
  }

  // ── Nouveaux espaces dédiés (séparation Client / Administration) ───
  // Espace client : interface d'apprentissage, sans outils/admin.
  if (requestPath === '/espace-client' || requestPath.startsWith('/espace-client/')) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Robots-Tag': 'noindex, nofollow'
    });
    return fs.readFile(path.join(ROOT, 'espace-client.html'), (err, data) => {
      if (err) { res.writeHead(404); res.end('404'); return; }
      res.end(data);
    });
  }

  // Administration : shell réservé. Toutes les données/opérations admin
  // restent protégées côté serveur (auth + rôle admin + MFA) via les API.
  // Le shell n'embarque aucune donnée sensible ; l'UI se déverrouille
  // uniquement après vérification serveur (/v1/auth/me + endpoints protégés).
  if (requestPath === '/administration' || requestPath.startsWith('/administration/')) {
    const noindex = { 'X-Robots-Tag': 'noindex, nofollow, noarchive' };
    // Connexion unifiée : rediriger vers la page de connexion/inscription.
    if (requestPath === '/administration/connexion') {
      res.writeHead(302, { 'Location': '/connexion?next=%2Fadministration%2Ftableau-de-bord', 'Cache-Control': 'no-store', ...noindex });
      res.end();
      return;
    }
    // Les autres routes admin servent le shell ; l'accès effectif aux
    // données/fonctions est contrôlé par les API protégées et la vérification.
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...noindex });
    return fs.readFile(path.join(ROOT, 'administration.html'), (err, data) => {
      if (err) { res.writeHead(404); res.end('404'); return; }
      res.end(data);
    });
  }

  // Toute route /v1/ inconnue répond en JSON : on ne renvoie pas la page
  // HTML du site à un client d'API (évite de masquer une route mal nommée
  // et de laisser croire qu'un endpoint existe).
  if (requestPath.startsWith('/v1/')) {
    sendJson(res, 404, { success: false, code: 'NOT_FOUND', error: 'Route inconnue' });
    return;
  }

  return serveStatic(req, res);
}

// ── Application Express (fondation backend professionnelle) ─────────
// Migration progressive : Express fournit le socle (middlewares, cycle
// requête/réponse, gestion centralisée des erreurs, évolutivité vers un
// routage modulaire) tout en réutilisant la logique métier/handlers
// existante sans changement de comportement.
const app = express();
app.disable('x-powered-by');
// Déploiement derrière proxy (Render, reverse proxy) : IP client et proto
// fiables pour la limitation de débit, la sécurité et les en-têtes HSTS.
app.set('trust proxy', 1);

// Middleware principal : en-têtes de sécurité, observation des réponses
// (sécurité/anti-abus) et dispatch vers le routeur applicatif existant.
app.use(async (req, res) => {
  // ── Headers de sécurité HTTP ───────────────────────────────────
  // Appliquer les headers de sécurité à toutes les réponses
  const originalWriteHead = res.writeHead;
  res.writeHead = function(statusCode, statusMessage, headers) {
    if (!headers && typeof statusMessage === 'object') {
      headers = statusMessage;
      statusMessage = undefined;
    }
    headers = headers || {};

    // Headers de sécurité
    headers['X-Content-Type-Options'] = 'nosniff';
    headers['X-Frame-Options'] = 'DENY';
    headers['Referrer-Policy'] = 'strict-origin-when-cross-origin';
    // Aucune fonction du site n'a besoin de la caméra, du micro ou de la position.
    headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()';
    // Autorise les popups de paiement FedaPay sans partager le contexte d'ouverture.
    headers['Cross-Origin-Opener-Policy'] = 'same-origin-allow-popups';
    headers['Cross-Origin-Resource-Policy'] = 'same-origin';
    headers['Origin-Agent-Cluster'] = '?1';
    headers['X-Permitted-Cross-Domain-Policies'] = 'none';

    // HSTS : uniquement derrière HTTPS (jamais en développement local).
    const host = String(req.headers.host || '').split(':')[0].toLowerCase();
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const enHttps = proto === 'https' || (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) && process.env.NODE_ENV !== 'development');
    if (enHttps) {
      headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    }

    // Aucune donnée sensible ne doit être mise en cache (proxy partagé,
    // navigateur, disk cache) : administration, authentification, paiements.
    const chemin = String(req.url || '').split('?')[0];
    if (
      chemin.startsWith('/v1/admin') ||
      chemin === '/admin-panel' ||
      chemin === '/administration' || chemin.startsWith('/administration/') ||
      chemin.startsWith('/v1/auth') ||
      chemin.startsWith('/v1/payments')
    ) {
      headers['Cache-Control'] = 'no-store, no-cache, must-revalidate';
      headers['Pragma'] = 'no-cache';
      if (chemin.startsWith('/v1/admin') || chemin === '/admin-panel' || chemin === '/administration' || chemin.startsWith('/administration/')) {
        headers['X-Robots-Tag'] = 'noindex, nofollow, noarchive';
      }
    }

    // CSP : les scripts du site sont générés avec des onclick inline, donc
    // 'unsafe-inline' reste nécessaire. En revanche, aucun script externe
    // inconnu, aucun plugin et aucun cadre externe (hors FedaPay) ne peut
    // être chargé — c'est la principale protection contre le vol de session.
    const directives = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://unpkg.com https://*.fedapay.com",
      "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://*.fedapay.com",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https://cdn.jsdelivr.net https://*.fedapay.com",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.fedapay.com https://cdn.jsdelivr.net https://unpkg.com",
      "frame-src https://*.fedapay.com",
      "media-src 'self' data: blob:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self' https://*.fedapay.com",
      "frame-ancestors 'none'"
    ];
    if (enHttps) directives.push('upgrade-insecure-requests');
    headers['Content-Security-Policy'] = directives.join('; ');

    // ── Garde-fou : on observe la réponse qui part ────────────────
    // C'est ici qu'on compte les 404 en rafale, les tentatives refusées
    // sur l'espace admin et l'aspiration de contenu. Un problème de
    // sécurité ne doit jamais empêcher une réponse de partir.
    try {
      securite.observerReponse(req, statusCode, chemin, {
        ipResolver: getClientIp,
        restWrite: payments.supabaseRestWrite
      });
    } catch (e) { /* la sécurité ne casse jamais le site */ }

    return originalWriteHead.call(this, statusCode, statusMessage, headers);
  };

  try {
    await route(req, res);
  } catch (error) {
    const status = (error && (error.statusCode || error.status)) || 0;
    const code = error && error.code;
    const isPayload = status === 413 || code === 'PAYLOAD_TOO_LARGE' || /Payload trop volumineux/i.test(String(error && error.message || ''));
    const isBadJson = (error instanceof SyntaxError && (status === 400 || code === 'INVALID_JSON' || code === 'INVALID_JSON_BODY' || /JSON/i.test(String(error.message || ''))));
    if (isPayload) {
      if (!res.headersSent) sendJson(res, 413, { success: false, error: 'Payload trop volumineux' });
      else try { res.end(); } catch (_) {}
      return;
    }
    if (isBadJson) {
      if (!res.headersSent) sendJson(res, 400, { success: false, error: 'Corps de requête JSON invalide' });
      else try { res.end(); } catch (_) {}
      return;
    }
    if (status >= 400 && status < 500) {
      if (!res.headersSent) sendJson(res, status, { success: false, error: String(error.message || 'Requête invalide') });
      else try { res.end(); } catch (_) {}
      return;
    }
    console.error('Erreur non gérée', req.method, (req.url || '').split('?')[0], error && error.stack || error);
    if (!res.headersSent) {
      sendJson(res, 500, { success: false, error: 'Erreur interne du serveur' });
    } else {
      try { res.end(); } catch (_) {}
    }
  }
});

// Serveur HTTP basé sur l'application Express (compatible exports/tests existants)
const server = http.createServer(app);

process.on('unhandledRejection', reason => {
  console.error('Promesse rejetée non gérée :', reason && reason.stack || reason);
});

async function auditerAdminsNonAutorises() {
  try {
    if (!payments || typeof payments.supabaseRestGet !== 'function' || typeof payments.supabaseRestWrite !== 'function') {
      return { ok: false, error: 'supabase_rest_indisponible' };
    }
    const rows = await payments.supabaseRestGet('/rest/v1/profiles?select=id,email,role&role=eq.admin&limit=200');
    const admins = Array.isArray(rows) ? rows : [];
    let demotes = 0;
    const suspects = [];
    for (const p of admins) {
      const email = String(p.email || '').trim().toLowerCase();
      const id = String(p.id || '').trim();
      const estAutorise = emailAdminAutorise(email) || ADMIN_EMAILS_OFFICIELS.includes(email);
      if (estAutorise) continue;
      suspects.push({ id, email });
      try { securite.declencher('admin_non_autorise_scan', 'critique', `Admin non autorisé détecté par audit: ${email || id}`, 'system', '/internal/admin-audit', { restWrite: payments.supabaseRestWrite }); } catch (_) {}
      try { await journaliserAdmin(null, 'admin_auto_retrograde_scan', id, { email, ancien_role: 'admin', nouveau_role: 'client' }); } catch (_) {}
      const wr = await payments.supabaseRestWrite(`/rest/v1/profiles?id=eq.${encodeURIComponent(id)}&role=eq.admin`, 'PATCH', { role: 'client' });
      if (wr && wr.ok) demotes += 1;
      else console.warn('[SECURITE] Audit admin: rétrogradation échouée', email || id, wr && wr.error);
    }
    if (suspects.length) {
      console.warn(`[SECURITE] Audit admins: ${suspects.length} suspect(s), ${demotes} rétrogradé(s).`);
    }
    return { ok: true, scanned: admins.length, suspects: suspects.length, demoted: demotes };
  } catch (e) {
    console.warn('[SECURITE] Audit admins échoué:', e && e.message);
    return { ok: false, error: e && e.message };
  }
}

/**
 * Diagnostic de configuration des e-mails d'approbation, journalisé une fois
 * au démarrage. Sans fournisseur, la double validation est inutilisable
 * (fail-closed) : mieux vaut le voir dans les logs Render au déploiement que
 * le découvrir en tentant de se connecter au back-office.
 */
function diagnosticEmailApprobation() {
  if (!ADMIN_LOGIN_APPROVAL_REQUIRED) {
    if (!ADMIN_LOGIN_APPROVAL_DEMANDE) {
      console.warn('[ADMIN_APPROVAL] Double validation désactivée (ADMIN_LOGIN_APPROVAL_REQUIRED=off).');
      return;
    }
    console.warn('[ADMIN_APPROVAL] Double validation DEMANDÉE mais suspendue : aucun fournisseur d’e-mail utilisable '
      + `(ADMIN_APPROVAL_EMAIL_PROVIDER=${ADMIN_APPROVAL_EMAIL_PROVIDER || 'vide'}, RESEND_API_KEY=${RESEND_API_KEY ? 'définie' : 'absente'}). `
      + 'Définir RESEND_API_KEY et MAIL_FROM pour activer la double validation par email.');
    return;
  }
  if (ADMIN_APPROVAL_EMAIL_PROVIDER === 'resend') {
    console.info(`[ADMIN_APPROVAL] E-mails d’approbation via Resend — expéditeur « ${MAIL_FROM} », destinataires : ${ownersApprobateurs().join(', ') || 'aucun'}.`);
    return;
  }
  if (ADMIN_APPROVAL_EMAIL_PROVIDER === 'console') {
    console.warn('[ADMIN_APPROVAL] Mode console : les liens d’approbation seront écrits dans les logs (à réserver au développement).');
    return;
  }
  console.error('[ADMIN_APPROVAL] Aucun fournisseur d’e-mail configuré (ADMIN_APPROVAL_EMAIL_PROVIDER) : la double validation est suspendue.');
}

// Le serveur n'est démarré que s'il est exécuté directement : les fonctions
// pures restent testables (voir tools/test-serveur.js).
if (require.main === module) {
  // Purge périodique du suivi de sécurité : les compteurs d'IP et les
  // événements expirés ne doivent pas grossir indéfiniment.
  const purgeSecurite = setInterval(() => {
    try { securite.purger(); } catch (e) { /* sans importance */ }
  }, 5 * 60 * 1000);
  purgeSecurite.unref();

  diagnosticEmailApprobation();

  // Audit périodique: rétrograder tout compte admin hors allowlist officielle.
  const auditAdmins = () => { auditerAdminsNonAutorises().catch((e) => console.warn('[SECURITE] Audit admins:', e && e.message)); };
  setTimeout(auditAdmins, 30 * 1000).unref();
  const auditAdminsInterval = setInterval(auditAdmins, 15 * 60 * 1000);
  auditAdminsInterval.unref();

  server.listen(PORT, () => {
    console.log('Revisy listening on port ' + PORT);
  });
}

module.exports = {
  normalizeChapters,
  normalizeChapterExercises,
  buildCoursePrompt,
  buildChapterExercisesPrompt,
  buildQuizBankPrompt,
  instructionLangue,
  libellesEcriture,
  optionsVraiFaux,
  contextFromRequest,
  extractJson,
  cleanText,
  slugify,
  protectChapters,
  saveCourseChapters,
  readCourseChapters,
  readChapterExercises,
  construireCoursLocal,
  etatQuotaIA,
  budgetIA: budgetPourCle,
  cacheDisque,
  envoyerEmailApprobation: sendApprovalEmail,
  app,
  server,
  // Fonctions d'illustration exposées pour les tests unitaires et le diagnostic.
  handleAiImage,
  callCloudflareImage,
  userIdFromRequest,
  illustrationsRestantes,
  consommerIllustrationJour,
  illustrationAutorisee,
  estAbonnePayant,
  logImage,
  warnQuota,
  compteurIllustrationJour,
  jourUtcMs,
  budgetImagesCloudflare,
  IMAGE_PROVIDER,
  registerIllustrationTestUser,
  clearIllustrationTestUsers
};
