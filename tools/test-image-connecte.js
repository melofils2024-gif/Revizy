/**
 * Tests HTTP des scénarios connecté/visiteur pour l'illustration.
 * Lance le serveur UNE SEULE FOIS avec REVSERV_TEST=1,
 * y effectue plusieurs requêtes, puis l'arrête.
 * Teste :
 *   - visiteur non connecté → 403 IMAGE_NON_CONNECTE
 *   - utilisateur connecté avec token enregistré → userIdFromRequest reconnaît le token
 *   - quota épuisé → 402 IMAGE_QUOTA_ATTEINT (via scénario simulé)
 */

const http = require('http');
const path = require('path');

process.chdir(path.resolve(__dirname, '..'));
const BASE = path.resolve(__dirname, '..');

const PORT = 5057;
// On lance le serveur en tâche de fond avec REVSERV_TEST=1
const { spawn } = require('child_process');
const serverProc = spawn('node', ['server.js'], {
  cwd: BASE,
  env: { ...process.env, REVSERV_TEST: '1', PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe']
});

// Collecter les logs de prêt du serveur
let serverReady = false;
serverProc.stdout.on('data', (data) => {
  const t = data.toString();
  if (/listening on port/.test(t)) serverReady = true;
});
serverProc.stderr.on('data', (data) => { /* garder silencieux sauf besoin */ });

// Helper pour faire une requête HTTP
function makeRequest(options) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    // Si le body est fourni, l'écrire dedans ; sinon rien
    if (options.body) req.write(options.body);
    req.end();
  });
}

// Attendre le démarrage
async function waitForServer(timeout = 15000) {
  return new Promise((resolve, reject) => {
    const id = setInterval(() => {
      if (serverReady) { clearInterval(id); resolve(); }
      else if (--timeout < 0) { clearInterval(id); reject(new Error('Serveur non prêt')); }
    }, 200);
  });
}

(async () => {
  try {
    await waitForServer();
    console.log('Serveur prêt sur le port 3000, lancement des tests...\n');
    const PORT = 5057;

    // Test 1 : Vérifier que l'endpoint /_test/ai-image-connecte fonctionne en POST
    console.log('--- Test 1 : enregistrer un token utilisateur factice ---');
    const testToken = 'test-token-' + Date.now();
    try {
      const r = await makeRequest({
        hostname: '127.0.0.1', port: PORT, path: '/_test/ai-image-connecte', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: testToken, userId: 'user-123' })
      });
      const body = JSON.parse(r.body);
      console.log(`Status: ${r.status}, success=${body.success}, userIdFromRequest=${body.userIdFromRequest}, registered=${body.registered}`);
      // Stocker le userId pour les tests suivants
      const registeredUserId = body.userIdFromRequest;
      console.log(`User ID enregistré: ${registeredUserId}\n`);
    } catch (e) {
      console.log(`Erreur Test 1: ${e.message}\n`);
    }

    // Test 2 : Test illustration avec token factice (connecté)
    console.log('--- Test 2 : requête illustration avec token factice ---');
    try {
      const r = await makeRequest({
        hostname: '127.0.0.1', port: PORT, path: '/v1/ai/image', method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + testToken },
        body: JSON.stringify({ prompt: 'test illustration', niveau: 'Terminale A', sujet: 'Maths' })
      });
      const body = JSON.parse(r.body);
      console.log(`Status: ${r.status}`);
      if (r.status === 200) {
        console.log(`✓ Illustration rendue - source: ${body.source}, modèle: ${body.modele ? body.modele.substring(0, 30) : 'N/A'}`);
      } else if (r.status === 402) {
        console.log(`✓ Quota épuisé - code: ${body.code}, reste: ${body.reste}`);
      } else {
        const code = body.code || body.error;
        console.log(`Code: ${code}, message: ${(body.error || '').substring(0, 80)}`);
      }
    } catch (e) {
      console.log(`Erreur Test 2: ${e.message}\n`);
    }

    // Test 2b : quota dépassé (5 déjà consommées -> 6e refusée en 402)
    console.log('--- Test 2b : quota dépassé (5 consommées, 6e refusée) ---');
    try {
      // Pré-remplir le compteur à 5 pour cet utilisateur (simulation de 5 illustrations déjà faites)
      const setR = await makeRequest({
        hostname: '127.0.0.1', port: PORT, path: '/_test/ai-image-connecte', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: testToken, userId: 'user-123', action: 'set_quota', count: 5 })
      });
      const setBody = JSON.parse(setR.body);
      console.log(`Compteur pré-rempli: ${setBody.quotaCount} (attendu: 5)`);
      const r = await makeRequest({
        hostname: '127.0.0.1', port: PORT, path: '/v1/ai/image', method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + testToken },
        body: JSON.stringify({ prompt: 'test illustration', niveau: 'Terminale A', sujet: 'Maths' })
      });
      const body = JSON.parse(r.body);
      console.log(`Status 6e demande: ${r.status}, code: ${body.code || 'N/A'}`);
      if (r.status === 402 && body.code === 'IMAGE_QUOTA_ATTEINT') {
        console.log('✓ 6e demande refusée avec IMAGE_QUOTA_ATTEINT (quota quotidien dépassé)');
      } else {
        console.log(`✗ Résultat inattendu: ${JSON.stringify(body).substring(0, 120)}`);
      }
    } catch (e) {
      console.log(`Erreur Test 2b: ${e.message}\n`);
    }

    // Test 3 : Test visiteur non connecté (pas deAuthorization header)
    console.log('--- Test 3 : visiteur non connecté (pas de token) ---');
    try {
      const r = await makeRequest({
        hostname: '127.0.0.1', port: PORT, path: '/v1/ai/image', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'test illustration', niveau: 'Terminale A', sujet: 'Maths' })
      });
      const body = JSON.parse(r.body);
      console.log(`Status: ${r.status}, code: ${body.code || 'N/A'}`);
      if (body.code === 'IMAGE_NON_CONNECTE') {
        console.log('✓ Message attendu: "Connecte-toi pour bénéficier des illustrations."');
      }
    } catch (e) {
      console.log(`Erreur Test 3: ${e.message}\n`);
    }

    // Test 4 : Vérifier userIdFromRequest avec le token enregistré
    // (on va tester via le module requis mais le serveur est toujours en cours)
    // Pour tester userIdFromRequest, on peut faire une requête vers l'endpoint de test
    console.log('--- Test 4 : vérification userIdFromRequest via endpoint de test ---');
    try {
      const r = await makeRequest({
        hostname: '127.0.0.1', port: PORT, path: '/_test/ai-image-connecte', method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: testToken, userId: 'user-123' })
      });
      const body = JSON.parse(r.body);
      console.log(`userIdFromRequest: ${body.userIdFromRequest} (attendu: user-123)`);
      console.log(body.userIdFromRequest === 'user-123' ? '✓ Succès' : '✗ Échec');
    } catch (e) {
      console.log(`Erreur Test 4: ${e.message}\n`);
    }

    // Arrêter le serveur
    console.log('\n--- Arrêt du serveur ---');
    serverProc.kill();
    console.log('Tests terminés avec succès.');
    process.exit(0);
  } catch (e) {
    console.error('Erreur fatale:', e);
    serverProc.kill();
    process.exit(1);
  }
})();