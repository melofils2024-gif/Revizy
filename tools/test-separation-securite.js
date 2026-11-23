#!/usr/bin/env node
/**
 * Tests de séparation et de contrôle d'accès (sans comptes réels).
 * Vérifie les refus attendus côté serveur et l'absence d'exposition admin côté client.
 * Usage: BASE_URL=http://127.0.0.1:5058 node tools/test-separation-securite.js
 */
const http = require('http');
const https = require('https');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5058';
const u = new URL(BASE);
const lib = u.protocol === 'https:' ? https : http;

function req(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const opts = {
      method, hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path, headers
    };
    const r = lib.request(opts, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    r.on('error', reject);
    if (body) r.write(body);
    r.end();
  });
}

const results = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}${detail ? ' :: ' + detail : ''}`);
}
function expect(name, cond, detail) { record(name, !!cond, cond ? '' : detail); }

async function main() {
  // 1. Routes publiques/client dédiées
  let r = await req('GET', '/connexion');
  expect('GET /connexion -> 200', r.status === 200, `status=${r.status}`);
  expect('/connexion sans lien admin', !/\/administration\/connexion/.test(r.body), 'lien admin trouvé');
  r = await req('GET', '/inscription');
  expect('GET /inscription -> 200', r.status === 200, `status=${r.status}`);
  r = await req('GET', '/espace-client/tableau-de-bord');
  expect('GET /espace-client -> 200', r.status === 200, `status=${r.status}`);
  expect('/espace-client noindex', /noindex/i.test(r.headers['x-robots-tag'] || ''), `x-robots-tag=${r.headers['x-robots-tag']}`);

  // 2. Shell admin sans fuite de données (gate côté client, APIs protégées)
  r = await req('GET', '/administration/tableau-de-bord');
  expect('GET /administration -> 200 (shell)', r.status === 200, `status=${r.status}`);
  expect('/administration no-store', /no-store/i.test(r.headers['cache-control'] || ''), `cache=${r.headers['cache-control']}`);
  expect('/administration noindex', /noindex/i.test(r.headers['x-robots-tag'] || ''), `x-robots-tag=${r.headers['x-robots-tag']}`);

  // 3. Panneau admin legacy non accessible sans auth
  r = await req('GET', '/admin-panel');
  expect('GET /admin-panel sans auth -> refus (404/401/403)', [401,403,404].includes(r.status), `status=${r.status}`);

  // 4. APIs admin refusées sans authentification
  for (const p of ['/v1/admin/epreuves','/v1/admin/admins','/v1/admin/securite','/v1/admin/epreuves/activite']) {
    r = await req('GET', p);
    expect(`GET ${p} sans auth -> 401`, r.status === 401, `status=${r.status} body=${r.body.slice(0,120)}`);
  }
  r = await req('POST', '/v1/admin/epreuves', { headers: {'Content-Type':'application/json'}, body: '{}' });
  expect('POST /v1/admin/epreuves sans auth -> 401', r.status === 401, `status=${r.status}`);
  r = await req('POST', '/v1/admin/admins/retrograder', { headers: {'Content-Type':'application/json'}, body: '{}' });
  expect('POST /v1/admin/admins/retrograder sans auth -> 401', r.status === 401, `status=${r.status}`);

  // 5. APIs admin refusées avec jeton invalide
  const bad = { 'Authorization': 'Bearer invalid.token.value', 'Content-Type': 'application/json' };
  r = await req('GET', '/v1/admin/epreuves', { headers: bad });
  expect('GET /v1/admin/epreuves jeton invalide -> 401/403', [401,403].includes(r.status), `status=${r.status}`);
  r = await req('GET', '/v1/auth/me', { headers: bad });
  expect('GET /v1/auth/me jeton invalide -> 401', r.status === 401, `status=${r.status}`);

  // 6. Tentative de payload rôle admin côté client (endpoint public auth) - aucune élévation via API serveur
  // (inscription/promotion admin non exposée; on vérifie absence d'endpoint)
  r = await req('POST', '/v1/admin/promote', { headers: {'Content-Type':'application/json'}, body: JSON.stringify({role:'admin'}) });
  expect('POST /v1/admin/promote inexistant -> 401/404', [401,403,404].includes(r.status), `status=${r.status}`);

  // 7. Interface publique sans sélecteur admin
  r = await req('GET', '/');
  expect('Accueil sans sélecteur authPortal admin', !/authPortal"\s*value="admin"|value="admin"[^>]*authPortal/.test(r.body) && !/name="authPortal" value="admin"/.test(r.body), 'sélecteur admin détecté');
  expect('Accueil sans bouton/lien /administration dans navigation publique', !/href="\/administration\//.test(r.body), 'lien administration trouvé');

  // 8. robots/indexation
  r = await req('GET', '/robots.txt');
  expect('robots.txt exclut /administration', /Disallow:\s*\/administration/.test(r.body), r.body.slice(0,200));
  expect('robots.txt exclut /espace-client', /Disallow:\s*\/espace-client/.test(r.body), r.body.slice(0,200));
  expect('robots.txt exclut /v1/admin', /Disallow:\s*\/v1\/admin/.test(r.body), r.body.slice(0,200));

  // 9. API inconnue
  r = await req('GET', '/v1/route/inconnue');
  expect('GET /v1/route/inconnue -> 404 JSON', r.status === 404, `status=${r.status}`);

  const passed = results.filter(x => x.ok).length;
  const failed = results.filter(x => !x.ok).length;
  console.log(`\nRésumé: ${passed} PASS, ${failed} FAIL, ${results.length} tests`);
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error('Erreur test:', e); process.exit(2); });
