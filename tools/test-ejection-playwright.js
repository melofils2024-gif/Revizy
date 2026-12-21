/**
 * test-ejection-playwright.js — parcours réel d'auto-éjection.
 *
 * Un vrai Chromium (piloté par Playwright) ouvre /administration contre un
 * serveur local. Deux scénarios :
 *   1. navigateur automatisé (navigator.webdriver) → la page appelle
 *      POST /v1/admin/eject AVEC le jeton de session ; le serveur doit
 *      répondre 200 et révoquer les validations admin du compte ;
 *   2. navigateur normal (webdriver neutralisé) → aucune éjection, la page
 *      reste ouverte.
 *
 * Supabase est simulé en local : le jeton de session est un JWT de test
 * reconnu par ce faux Supabase, ce qui permet de vérifier la révocation
 * réelle dans la table admin_login_approvals.
 *
 * Lancer : NODE_PATH=/tmp/revisy-pw/node_modules node tools/test-ejection-playwright.js
 */
const http = require('http');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');

const RACINE = path.resolve(__dirname, '..');
const PORT = Number(process.env.TEST_PORT || 5000);
const BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const UA_CHROME = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let ok = 0;
let ko = 0;
function test(nom, condition, detail) {
  if (condition) { ok++; console.log(`OK    | ${nom}`); }
  else { ko++; console.log(`KO    | ${nom}${detail ? ' → ' + detail : ''}`); }
}

function jetonTest(sub, email, aal) {
  const entete = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const charge = Buffer.from(JSON.stringify({
    sub, email, aal, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600
  })).toString('base64url');
  return `${entete}.${charge}.signature-de-test`;
}

const ADMIN = { id: '22222222-2222-4222-8222-222222222222', email: 'melofils2024@gmail.com', user_metadata: {} };
const TOKEN = jetonTest(ADMIN.id, ADMIN.email, 'aal2');

// Table d'approbation : deux validations accordées (2/2) + une refusée.
const APPROBATIONS = [
  {
    id: 'appro-1', user_id: ADMIN.id, email: ADMIN.email, status: 'approved',
    created_at: new Date(Date.now() - 60000).toISOString(),
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    details: { requestId: 'demande-1', approver: 'melofils2024@gmail.com' }
  },
  {
    id: 'appro-2', user_id: ADMIN.id, email: ADMIN.email, status: 'approved',
    created_at: new Date(Date.now() - 50000).toISOString(),
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    details: { requestId: 'demande-1', approver: 'dareitmahougnon@gmail.com' }
  },
  {
    id: 'appro-3', user_id: ADMIN.id, email: ADMIN.email, status: 'denied',
    created_at: new Date(Date.now() - 90000).toISOString(),
    expires_at: new Date(Date.now() + 3600000).toISOString(),
    details: { requestId: 'demande-0', approver: 'dareitmahougnon@gmail.com' }
  }
];

const TABLES = {
  profiles: [{ id: ADMIN.id, role: 'admin', email: ADMIN.email }],
  subscriptions: [],
  unlocked_chapters: [],
  unlocked_epreuves: [],
  admin_login_approvals: APPROBATIONS,
  admin_journal: [],
  security_events: []
};

function filtrer(lignes, searchParams) {
  let out = lignes.slice();
  for (const [col, valeur] of searchParams.entries()) {
    if (['select', 'order', 'limit'].includes(col)) continue;
    const [op, val] = String(valeur).split('.');
    if (op === 'eq') out = out.filter(l => String(l[col]) === String(val));
    else if (op === 'gt') out = out.filter(l => String(l[col]) > String(val));
    else if (op === 'is' && val === 'null') out = out.filter(l => l[col] === null || l[col] === undefined);
    else if (op === 'in') {
      const liste = String(val).replace(/^\(|\)$/g, '').split(',').map(s => s.replace(/"/g, ''));
      out = out.filter(l => liste.includes(String(l[col])));
    }
  }
  const limite = Number(searchParams.get('limit'));
  if (limite > 0) out = out.slice(0, limite);
  return out;
}

function fauxSupabase() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const json = (code, data) => {
      const corps = JSON.stringify(data);
      res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(corps) });
      res.end(corps);
    };
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();

    if (url.pathname === '/auth/v1/user') {
      if (token === TOKEN || token === 'jeton-service-de-test') json(200, ADMIN);
      else json(401, { message: 'invalid token' });
      return;
    }

    const m = url.pathname.match(/^\/rest\/v1\/([a-z_]+)/);
    if (!m) { json(404, { message: 'not found' }); return; }
    const table = m[1];
    if (!TABLES[table]) TABLES[table] = [];

    if (req.method === 'POST' || req.method === 'PATCH') {
      let brut = '';
      for await (const morceau of req) brut += morceau;
      let corps = {};
      try { corps = brut ? JSON.parse(brut) : {}; } catch (_) {}
      const lignes = Array.isArray(corps) ? corps : [corps];
      if (req.method === 'POST') {
        const ajouts = lignes.map((l, i) => Object.assign({}, l, { id: l.id || `id-${table}-${Date.now()}-${i}` }));
        TABLES[table].push(...ajouts);
        json(201, ajouts);
        return;
      }
      const cibles = filtrer(TABLES[table], url.searchParams);
      cibles.forEach(l => Object.assign(l, lignes[0] || {}));
      json(200, cibles);
      return;
    }

    json(200, filtrer(TABLES[table], url.searchParams));
  });
}

function portLibre() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function attendreHealth(limiteMs = 15000) {
  const debut = Date.now();
  return new Promise((resolve, reject) => {
    const essai = () => {
      fetch(`${BASE}/health`)
        .then(r => (r.ok ? resolve(true) : Promise.reject(new Error(`HTTP ${r.status}`))))
        .catch(() => {
          if (Date.now() - debut > limiteMs) reject(new Error('serveur non prêt'));
          else setTimeout(essai, 300);
        });
    };
    essai();
  });
}

// Faux client Supabase injecté à la place du CDN : la page admin reçoit une
// session admin déjà ouverte, sans dépendre du réseau ni de Supabase réel.
function stubSupabase() {
  return `(function () {
    var session = { access_token: ${JSON.stringify(TOKEN)}, user: { id: ${JSON.stringify(ADMIN.id)}, email: ${JSON.stringify(ADMIN.email)} } };
    window.supabase = {
      createClient: function () {
        return {
          auth: {
            getSession: function () { return Promise.resolve({ data: { session: session }, error: null }); },
            getUser: function () { return Promise.resolve({ data: { user: session.user }, error: null }); },
            signOut: function () { return Promise.resolve({ error: null }); },
            onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; },
            signInWithPassword: function () { return Promise.resolve({ data: { session: session }, error: null }); },
            mfa: { getAuthenticatorAssuranceLevel: function () { return Promise.resolve({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }); } }
          },
          from: function () { return { select: function () { return { eq: function () { return Promise.resolve({ data: [], error: null }); } }; } }; }
        };
      }
    };
  })();`;
}

(async () => {
  const supabasePort = await portLibre();
  const faux = fauxSupabase();
  await new Promise(resolve => faux.listen(supabasePort, '127.0.0.1', resolve));

  const serveur = spawn(process.execPath, ['server.js'], {
    cwd: RACINE,
    env: Object.assign({}, process.env, {
      PORT: String(PORT),
      APP_BASE_URL: BASE,
      APP_BASE_URL_FRONT: BASE,
      SUPABASE_URL: `http://127.0.0.1:${supabasePort}`,
      SUPABASE_ANON_KEY: 'jeton-anon-de-test',
      SUPABASE_SERVICE_KEY: 'jeton-service-de-test',
      ADMIN_EMAILS: 'melofils2024@gmail.com,dareitmahougnon@gmail.com',
      ADMIN_LOGIN_APPROVAL_REQUIRED: 'off',
      // Vérification admin par code email : le mode console écrit le code dans les logs.
      ADMIN_APPROVAL_EMAIL_PROVIDER: 'console',
      FEDAPAY_API_URL: `http://127.0.0.1:${supabasePort}/v1`,
      FEDAPAY_SECRET_KEY: 'secret-de-test',
      GEMINI_API_KEY: ''
    }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let sortieServeur = '';
  serveur.stdout.on('data', d => { sortieServeur += d.toString(); if (process.env.TEST_VERBOSE) process.stdout.write(`[serveur] ${d}`); });
  serveur.stderr.on('data', d => { sortieServeur += d.toString(); if (process.env.TEST_VERBOSE) process.stderr.write(`[serveur] ${d}`); });

  let navigateurAutomatise;
  let navigateurNormal;
  try {
    await attendreHealth();
    console.log('Serveur local prêt sur', BASE);

    // Valider le code email admin pour que la page entre dans le back-office.
    const baseLocale = `http://localhost:${PORT}`;
    const envoi = await fetch(`${baseLocale}/v1/auth/admin-verification/send`, {
      method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: '{}'
    });
    console.log('Envoi du code email admin :', envoi.status);
    let codeEmail = null;
    for (let i = 0; i < 60 && !codeEmail; i++) {
      const m = String(sortieServeur).match(/Code: (\d{6})/g);
      if (m) codeEmail = m[m.length - 1].match(/(\d{6})/)[1];
      else await new Promise(r => setTimeout(r, 50));
    }
    if (codeEmail) {
      const verif = await fetch(`${baseLocale}/v1/auth/admin-verification/verify`, {
        method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: codeEmail })
      });
      console.log('Validation du code email admin :', verif.status);
    }

    // ── 1. Navigateur piloté par Playwright = automate ────────────────
    navigateurAutomatise = await chromium.launch({ executablePath: CHROME, headless: true });
    const ctxAuto = await navigateurAutomatise.newContext({
      locale: 'fr-FR', viewport: { width: 1280, height: 800 }, userAgent: UA_CHROME
    });
    await ctxAuto.route('**/supabase-js@2**', route => route.fulfill({
      contentType: 'application/javascript; charset=utf-8', body: stubSupabase()
    }));
    const pageAuto = await ctxAuto.newPage();
    let reponseEject = null;
    pageAuto.on('response', async r => {
      if (r.url().includes('/v1/admin/eject')) {
        reponseEject = { status: r.status(), body: await r.json().catch(() => null) };
      }
    });

    await pageAuto.goto(`${BASE}/administration`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    for (let i = 0; i < 40 && !reponseEject; i++) await pageAuto.waitForTimeout(250);

    test('la page admin détecte le navigateur piloté et appelle /v1/admin/eject', Boolean(reponseEject));
    test('l’éjection aboutit (200) au lieu de 401 : le jeton de session est joint',
      Boolean(reponseEject) && reponseEject.status === 200,
      reponseEject ? `statut ${reponseEject.status} ${JSON.stringify(reponseEject.body || {})}` : 'aucune réponse');
    // Le corps n'est pas relu ici : la page se redirige aussitôt après
    // l'appel, ce qui peut invalider le flux de la réponse. La révocation
    // est vérifiée directement dans la table juste en dessous.

    const apres = TABLES.admin_login_approvals;
    test('les 2 validations accordées sont révoquées en base',
      apres.filter(l => l.status === 'revoked').length === 2,
      JSON.stringify(apres.map(l => ({ id: l.id, status: l.status }))));
    test('une validation déjà refusée n’est pas réécrite',
      apres.find(l => l.id === 'appro-3').status === 'denied');
    test('le navigateur pilote quitte la page admin',
      !pageAuto.url().includes('/administration'), pageAuto.url());
    await ctxAuto.close();

    // ── 2. Navigateur normal : aucune éjection ───────────────────────
    navigateurNormal = await chromium.launch({
      executablePath: CHROME,
      headless: true,
      ignoreDefaultArgs: ['--enable-automation'],
      args: ['--disable-blink-features=AutomationControlled']
    });
    const ctxHumain = await navigateurNormal.newContext({
      locale: 'fr-FR', viewport: { width: 1280, height: 800 }, userAgent: UA_CHROME
    });
    await ctxHumain.route('**/supabase-js@2**', route => route.fulfill({
      contentType: 'application/javascript; charset=utf-8', body: stubSupabase()
    }));
    TABLES.admin_login_approvals.filter(l => l.status === 'revoked')
      .forEach(l => { l.status = 'approved'; });

    const pageHumain = await ctxHumain.newPage();
    let ejectionsHumain = 0;
    pageHumain.on('response', r => { if (r.url().includes('/v1/admin/eject')) ejectionsHumain++; });
    await pageHumain.goto(`${BASE}/administration`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await pageHumain.waitForTimeout(3000);

    const webdriver = await pageHumain.evaluate(() => navigator.webdriver);
    test('le navigateur normal simulé n’est pas marqué webdriver', webdriver === false, String(webdriver));
    test('aucune éjection n’est déclenchée pour un navigateur normal', ejectionsHumain === 0);
    test('la page admin reste ouverte pour un navigateur normal',
      pageHumain.url().includes('/administration'), pageHumain.url());
    await ctxHumain.close();
  } finally {
    if (navigateurAutomatise) await navigateurAutomatise.close().catch(() => {});
    if (navigateurNormal) await navigateurNormal.close().catch(() => {});
    serveur.kill('SIGTERM');
    await new Promise(resolve => faux.close(resolve));
  }

  console.log('\n====================================================');
  console.log(`${ok} test(s) réussi(s), ${ko} échec(s).`);
  process.exitCode = ko > 0 ? 1 : 0;
})().catch(err => {
  console.error('Test interrompu :', err && err.stack || err);
  process.exitCode = 1;
});
