(function () {
  const cfg = window.Revisy_CONFIG || {};
  const API_BASE_URL = cfg.API_BASE_URL || ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? 'http://localhost:5000/v1' : 'https://revisy.onrender.com/v1');
  const supabase = (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase)
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DEMO = new URLSearchParams(location.search).get('demo') === '1' || new URLSearchParams(location.search).get('apercu') === '1';

  // ── Auto-éjection d'un navigateur piloté (agent IA, Playwright, Puppeteer…) ──
  // Un humain a un navigateur "normal". Un agent automatisé se trahit par
  // navigator.webdriver, un User-Agent headless ou des capacités absentes
  // (langues, greffons, fenêtre réelle). On prévient le serveur, qui révoque
  // les validations admin et bloque l'adresse, puis on quitte la page.
  function signauxAutomatisation() {
    const signaux = [];
    try {
      if (navigator.webdriver === true) signaux.push('navigator.webdriver');
      const ua = String(navigator.userAgent || '');
      if (!ua || /headless|puppeteer|playwright|selenium|phantom|jsdom|webdriver/i.test(ua)) signaux.push('user-agent automatisé');
      if (!navigator.languages || navigator.languages.length === 0) signaux.push('langues absentes');
      if (navigator.plugins && navigator.plugins.length === 0) signaux.push('aucun greffon navigateur');
      if (window.outerWidth === 0 && window.outerHeight === 0) signaux.push('fenêtre sans dimensions');
    } catch (_) {}
    return signaux;
  }

  async function ejecterSiAutomatisation() {
    const signaux = signauxAutomatisation();
    const grave = signaux.some(s => s === 'navigator.webdriver' || s === 'user-agent automatisé');
    // `navigator.webdriver` n'est vrai que sous pilotage (Playwright,
    // Puppeteer, Selenium…) et un User-Agent headless n'existe chez aucun
    // humain : l'un OU l'autre suffit. Exiger un second signal laissait
    // passer un Chromium piloté dont les greffons et les langues sont
    // normaux (constaté avec Playwright). Les signaux faibles (greffons,
    // dimensions) ne déclenchent jamais seuls.
    if (!grave) return false;
    try {
      // Le serveur ne revoque que ce qu'il peut identifier : sans le jeton de
      // session, la requete serait refusee (401) et les validations admin
      // resteraient valides. On joint donc le jeton, comme les autres appels.
      const session = await withTimeout(getSession(), 2500, null);
      const headers = { 'Content-Type': 'application/json' };
      if (session && session !== '__timeout__' && session.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }
      await fetchWithTimeout(`${API_BASE_URL}/admin/eject`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ signaux })
      }, 5000);
    } catch (_) {}
    try { if (supabase) await supabase.auth.signOut(); } catch (_) {}
    try { sessionStorage.clear(); } catch (_) {}
    location.replace('/');
    return true;
  }

  function withTimeout(promise, ms, fallbackValue = '__timeout__') {
    let t;
    const timeout = new Promise(resolve => { t = setTimeout(() => resolve(fallbackValue), ms); });
    return Promise.race([Promise.resolve(promise).catch(() => fallbackValue), timeout]).finally(() => clearTimeout(t));
  }

  async function fetchWithTimeout(url, opts = {}, ms = 8000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      return await fetch(url, Object.assign({}, opts, { signal: ctrl.signal }));
    } finally {
      clearTimeout(t);
    }
  }

  function viewFromPath() {
    const p = location.pathname.replace(/\/+$/, '');
    const parts = p.split('/').filter(Boolean);
    if (parts[0] !== 'administration') return 'tableau-de-bord';
    if (parts[1] === 'connexion') return 'connexion';
    return parts[1] || 'tableau-de-bord';
  }

  const viewMeta = {
    'tableau-de-bord': ['Vue générale', 'Briefing de la plateforme'],
    'formations': ['Formations', 'Catalogue et vision globale des formations'],
    'chapitres': ['Chapitres', 'Structure des chapitres et contenus'],
    'apprenants': ['Apprenants', 'Vue globale des apprenants'],
    'progression': ['Progression', 'Synthèse de progression'],
    'statistiques': ['Statistiques', 'Indicateurs agrégés'],
    'visiteurs': ['Visiteurs', 'Toutes les visites, même sans inscription'],
    'activite': ['Activité', 'Événements et activité récente'],
    'securite': ['Sécurité', 'Contrôles, accès et événements'],
    'parametres': ['Paramètres', 'Configuration et informations'],
    'connexion': ['Connexion', 'Accès administration']
  };

  function setView(view) {
    if (view === 'connexion') view = 'tableau-de-bord';
    $$('.nav-item[data-view]').forEach(a => a.classList.toggle('active', a.dataset.view === view));
    $$('.admin-view').forEach(sec => sec.style.display = sec.dataset.view === view ? '' : 'none');
    const m = viewMeta[view] || viewMeta['tableau-de-bord'];
    $('#adminPageTitle').textContent = m[0];
    $('#adminPageSubtitle').textContent = m[1];
    document.title = `${m[0]} — Administration | Revisy`;
  }

  function navigate(view, push = true) {
    const url = `/administration/${view}`;
    if (push) history.pushState({ view }, '', url);
    setView(view);
    chargerVue(view).catch(() => {});
  }

  async function getSession() {
    if (!supabase) return null;
    try {
      const res = await withTimeout(supabase.auth.getSession(), 3500, null);
      if (!res || res === '__timeout__') return null;
      const data = res.data;
      return data && data.session ? data.session : null;
    } catch (_) { return null; }
  }

  async function api(path, opts = {}) {
    try {
      const session = await getSession();
      const headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
      if (session) headers.Authorization = `Bearer ${session.access_token}`;
      const res = await fetchWithTimeout(`${API_BASE_URL}${path}`, Object.assign({}, opts, { headers }), 10000);
      let data = null;
      try { data = await res.json(); } catch (_) {}
      if (res.status === 403 && data && data.code === 'ADMIN_APPROVAL_REQUIRED') {
        const ap = data.approval || {};
        const emailSent = !!ap.emailSent;
        const requis = Number(ap.confirmationsRequises) || 2;
        const recues = Number(ap.confirmationsRecues) || 0;
        const expiresAt = ap.expiresAt ? new Date(ap.expiresAt).toLocaleString('fr-FR') : '—';
        showGate(
          'Validation propriétaire requise',
          'L’accès admin est bloqué en attente de validation par le propriétaire.',
          `<div class="ds-stack" style="width:100%;max-width:420px;gap:10px;">
            <div class="alert ${emailSent ? 'alert-warning' : 'alert-danger'}">${emailSent ? 'Un email de confirmation a été envoyé. L’accès s’ouvrira après approbation.' : 'L’email de confirmation n’a pas pu être envoyé. Accès suspendu par précaution.'}</div>
            <div class="ds-muted" style="font-size:.9rem;">Confirmations : <strong>${recues}/${requis}</strong><br>Expiration: <strong>${esc(expiresAt)}</strong></div>
            <button class="btn btn-primary" id="approvalRetryBtn">Vérifier l’approbation</button>
            <button class="btn btn-ghost" id="approvalSignOutBtn">Se déconnecter</button>
          </div>`,
          'Après validation, cliquez sur “Vérifier l’approbation”.'
        );
        const rb = document.getElementById('approvalRetryBtn'); if (rb) rb.onclick = () => { if (typeof verifyAndEnter === 'function') verifyAndEnter(); else location.reload(); };
        const so = document.getElementById('approvalSignOutBtn'); if (so) so.onclick = async () => { try { await supabase.auth.signOut(); } catch (_) {} location.replace('/connexion'); };
      }
      return { ok: res.ok, status: res.status, data };
    } catch (_) {
      return { ok: false, status: 0, data: null };
    }
  }

  function showGate(title, message, actionsHtml = '', details = '') {
    $('#adminGate').style.display = '';
    $('#adminLayout').style.display = 'none';
    $('#gateTitle').textContent = title;
    $('#gateMessage').textContent = message;
    $('#gateActions').innerHTML = actionsHtml;
    $('#gateDetails').textContent = details || '';
  }

  function showAdminLogin(infoMessage = '', details = '') {
    // Connexion unifiée : redirection vers la page Connexion/Inscription.
    try {
      if (infoMessage) sessionStorage.setItem('auth_notice', String(infoMessage));
      else sessionStorage.removeItem('auth_notice');
    } catch (_) {}
    const next = encodeURIComponent(location.pathname + location.search || '/administration/tableau-de-bord');
    location.replace('/connexion?next=' + next);
  }

  function statCard(label, value, meta) {
    return `<div class="card stat-card"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div><div class="stat-meta">${esc(meta || '')}</div></div>`;
  }

  function fmtDate(v) {
    if (!v) return '—';
    try { const d = new Date(v); if (!isNaN(d.getTime())) return d.toLocaleString('fr-FR'); } catch (_) {}
    return String(v);
  }

  function nd(v, fallback = '—') { return (v === null || v === undefined || v === '') ? fallback : String(v); }

  function badge(text, cls) { return `<span class="badge ${cls || 'badge-neutral'}">${esc(text)}</span>`; }

  function detailsBlock(title, innerHtml) {
    return `<details style="margin-top:8px;"><summary style="cursor:pointer;font-weight:600;color:#334155;">${esc(title)}</summary><div style="margin-top:8px;">${innerHtml}</div></details>`;
  }

  function tableWrap(headers, rowsHtml, emptyText) {
    if (!rowsHtml) return `<div class="ds-muted">${esc(emptyText || 'Aucune donnée disponible.')}</div>`;
    return `<div class="table-wrap"><table class="table"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
  }

  // ── Demo data ──
  function getDemoData() {
    const apprenants = [
      { id:'a1', nom:'Amina K.', email:'amina@example.com', niveau:'bac', classe:'Terminale', serie:'D', pays:'BJ', created_at:'2026-09-10', chapitresDebloques:6, epreuvesAchetees:2, telechargements:4, consultationsEpreuves:7, chapitresDebloquesDetails:[{titre:'Fonctions et limites',matiere:'Mathématiques',niveau:'bac',debloque_le:'2026-10-02'},{titre:'Suites numériques',matiere:'Mathématiques',niveau:'bac',debloque_le:'2026-10-10'}], epreuvesAcheteesDetails:[{titre:'BAC 2024 Maths',niveau:'bac',date:'2026-10-12'}], telechargementsDetails:[{epreuve:{titre:'BAC 2024 Maths',matiere:'Mathématiques'},date:'2026-10-12'}], progression:[{cours:'Mathématiques',niveau:'bac',classe:'Terminale',serie:'D',chapitresDebloques:3,chapitresTotalConnus:5,progressionAcces:60,chapitres:[{titre:'Fonctions et limites',debloque_le:'2026-10-02'},{titre:'Suites numériques',debloque_le:'2026-10-10'},{titre:'Probabilités',debloque_le:'2026-10-20'}]},{cours:'Physique-Chimie',niveau:'bac',classe:'Terminale',serie:'D',chapitresDebloques:2,chapitresTotalConnus:4,progressionAcces:50,chapitres:[{titre:'Électricité',debloque_le:'2026-10-05'}]}], noteProgression:'Progression calculée sur les chapitres débloqués/accessibles.' },
      { id:'a2', nom:'Yao D.', email:'yao@example.com', niveau:'brevet', classe:'3ème', serie:'', pays:'BJ', created_at:'2026-09-15', chapitresDebloques:3, epreuvesAchetees:1, telechargements:2, consultationsEpreuves:3, chapitresDebloquesDetails:[{titre:'Calcul littéral',matiere:'Mathématiques',niveau:'brevet',debloque_le:'2026-10-03'}], epreuvesAcheteesDetails:[], telechargementsDetails:[{epreuve:{titre:'BEPC 2023 Français',matiere:'Français'},date:'2026-10-14'}], progression:[{cours:'Mathématiques',niveau:'brevet',classe:'3ème',serie:'',chapitresDebloques:2,chapitresTotalConnus:4,progressionAcces:50,chapitres:[{titre:'Calcul littéral',debloque_le:'2026-10-03'}]},{cours:'Français',niveau:'brevet',classe:'3ème',serie:'',chapitresDebloques:1,chapitresTotalConnus:3,progressionAcces:33,chapitres:[{titre:'Lecture',debloque_le:'2026-10-07'}]}], noteProgression:'Progression calculée sur les chapitres débloqués/accessibles.' },
      { id:'a3', nom:'Koffi M.', email:'koffi@example.com', niveau:'bac', classe:'Terminale', serie:'C', pays:'TG', created_at:'2026-10-01', chapitresDebloques:1, epreuvesAchetees:0, telechargements:1, consultationsEpreuves:2, chapitresDebloquesDetails:[{titre:'Nombres complexes',matiere:'Mathématiques',niveau:'bac',debloque_le:'2026-10-18'}], epreuvesAcheteesDetails:[], telechargementsDetails:[], progression:[{cours:'Mathématiques',niveau:'bac',classe:'Terminale',serie:'C',chapitresDebloques:1,chapitresTotalConnus:6,progressionAcces:17,chapitres:[{titre:'Nombres complexes',debloque_le:'2026-10-18'}]}], noteProgression:'Progression calculée sur les chapitres débloqués/accessibles.' },
    ];
    return {
      dashboard: { compteurs: { apprenantsTotal: 248, chapitresDisponibles: 86, chapitresTotal: 92, coursActifs: 12, epreuvesTotal: 34, epreuvesPubliees: 28, chapitresDebloquesTotal: 512, epreuvesAcheteesTotal: 74, telechargementsTotal: 190, consultationsTotal: 420 } },
      apprenants: { apprenants, progressionParApprenant: apprenants.map(a => ({ apprenant: a, cours: a.progression, noteProgression: a.noteProgression })), compteurs: { apprenantsTotal: 248, chapitresDisponibles: 86 } },
      chapitres: {
        compteurs: { chapitresTotal: 92, chapitresPublies: 86, matieresCours: 12, debloquesTotal: 512 },
        matieresParClasseSerie: [
          { pays: { code:'BJ', nom:'Bénin' }, niveaux: [
            { niveau:'brevet', classe:'3ème', serie:null, libelle:'3ème (Brevet)', matieres:[{nom:'Mathématiques',chapitresTotal:8},{nom:'Français',chapitresTotal:6},{nom:'Physique-Chimie-Technologie',chapitresTotal:7}] },
            { niveau:'bac', classe:'Terminale', serie:'D', libelle:'Terminale — série D', matieres:[{nom:'Mathématiques',chapitresTotal:10},{nom:'Physique-Chimie',chapitresTotal:9},{nom:'SVT',chapitresTotal:8}] },
          ] }
        ],
        chapitres: [
          { id:'c1', titre:'Fonctions et limites', matiere:'Mathématiques', niveau:'bac', classe:'Terminale', serie:'D', publie:true, nbDebloques:34, debloquesPar:[{nom:'Amina K.', email:'amina@example.com', niveau:'bac', classe:'Terminale', serie:'D', debloque_le:'2026-10-02'}] },
          { id:'c2', titre:'Suites numériques', matiere:'Mathématiques', niveau:'bac', classe:'Terminale', serie:'D', publie:true, nbDebloques:28, debloquesPar:[{nom:'Amina K.', email:'amina@example.com', niveau:'bac', classe:'Terminale', serie:'D', debloque_le:'2026-10-10'}] },
          { id:'c3', titre:'Calcul littéral', matiere:'Mathématiques', niveau:'brevet', classe:'3ème', serie:'', publie:true, nbDebloques:41, debloquesPar:[{nom:'Yao D.', email:'yao@example.com', niveau:'brevet', classe:'3ème', serie:'', debloque_le:'2026-10-03'}] },
        ],
        cours: [ { matiere:'Mathématiques', niveau:'bac', classe:'Terminale', serie:'D', chapitres:10, debloquesTotal:120 }, { matiere:'Français', niveau:'brevet', classe:'3ème', serie:'', chapitres:6, debloquesTotal:80 } ]
      },
      activite: {
        achats: [{ eleve:{nom:'Amina K.', email:'amina@example.com'}, epreuve:{titre:'BAC 2024 Maths', matiere:'Mathématiques'}, prix:500, date:'2026-10-12' }],
        actions: [
          { eleve:{nom:'Amina K.', email:'amina@example.com'}, epreuve:{titre:'BAC 2024 Maths', matiere:'Mathématiques'}, action:'telechargement', date:'2026-10-12' },
          { eleve:{nom:'Yao D.', email:'yao@example.com'}, epreuve:{titre:'BEPC 2023 Français', matiere:'Français'}, action:'telechargement', date:'2026-10-14' },
          { eleve:{nom:'Amina K.', email:'amina@example.com'}, epreuve:{titre:'BAC 2024 Maths', matiere:'Mathématiques'}, action:'consultation', date:'2026-10-13' },
        ],
        stats: [
          { epreuve:{titre:'BAC 2024 Maths', matiere:'Mathématiques'}, achats:12, telechargements:18, consultations:30, revenu:6000 },
          { epreuve:{titre:'BEPC 2023 Français', matiere:'Français'}, achats:8, telechargements:14, consultations:22, revenu:3200 },
        ]
      },
      admins: { admins:[{reference:'admin1@revisy.app', autorise:true, officiel:true, emailVerifie:true},{reference:'admin2@revisy.app', autorise:true, officiel:true, emailVerifie:true}], lectureComplete:true },
      securite: { evenements:[{type:'connexion_admin', niveau:'info', created_at:'2026-11-20 08:12', message:'Connexion administrateur réussie.'}] },
      visites: {
        disponible: true,
        fenetre: 1284,
        total: 1284,
        visiteursUniques: 731,
        aujourdHui: 58,
        hier: 71,
        uniquesAujourdHui: 44,
        uniquesHier: 52,
        connectes: 212,
        anonymes: 1072,
        jours: Array.from({ length: 14 }, (_, i) => {
          const d = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10);
          const visites = [46,52,61,58,73,66,88,74,69,81,77,64,71,58][i];
          return { date: d, visites, uniques: Math.round(visites * 0.78) };
        }),
        pages: [
          { path: '/', visites: 612 },
          { path: '/connexion', visites: 188 },
          { path: '/espace-client/tableau-de-bord', visites: 96 },
          { path: '/contact', visites: 74 },
          { path: '/politique-de-confidentialite', visites: 41 },
        ],
        sources: [
          { source: 'Accès direct', visites: 742 },
          { source: 'www.google.com', visites: 214 },
          { source: 'www.facebook.com', visites: 121 },
          { source: 'wa.me', visites: 87 },
        ],
        appareils: [{ nom: 'mobile', visites: 918 }, { nom: 'ordinateur', visites: 322 }, { nom: 'tablette', visites: 44 }],
        navigateurs: [{ nom: 'Chrome', visites: 902 }, { nom: 'Firefox', visites: 164 }, { nom: 'Safari', visites: 121 }, { nom: 'Edge', visites: 58 }],
        recentes: Array.from({ length: 12 }, (_, i) => ({
          date: new Date(Date.now() - i * 7 * 60000).toISOString(),
          path: i % 3 === 0 ? '/connexion' : '/',
          device: i % 4 === 0 ? 'ordinateur' : 'mobile',
          browser: 'Chrome',
          referrer: i % 2 ? 'www.google.com' : '',
          connecte: i % 5 === 0
        }))
      },
      epreuves: { epreuves:[{id:'e1',titre:'BAC 2024 Maths',matiere:'Mathématiques',niveau:'bac',published:true},{id:'e2',titre:'BEPC 2023 Français',matiere:'Français',niveau:'brevet',published:true}] }
    };
  }

  // ── Données : chargement à la demande, écran par écran ─────────────
  // Avant, l'ouverture du panneau lançait les 8 endpoints d'un coup (dont
  // plusieurs lectures complètes de la base). Chaque vue ne charge plus que
  // ce qu'elle affiche, et le résultat reste en mémoire pour la session.
  const donneesAdmin = {};      // réponses valides conservées pour la session
  const chargementsAdmin = {};  // requêtes en cours, pour ne pas les dupliquer
  const echecsAdmin = {};       // clés dont la dernière tentative a échoué

  const FOURNISSEURS_ADMIN = {
    dashboard: () => api('/admin/dashboard'),
    apprenants: () => api('/admin/apprenants'),
    chapitres: () => api('/admin/chapitres'),
    activite: () => api('/admin/epreuves/activite'),
    admins: () => api('/admin/admins'),
    securite: () => api('/admin/securite'),
    epreuves: () => api('/admin/epreuves'),
    visites: () => api('/admin/visites')
  };

  const CLES_PAR_VUE = {
    'tableau-de-bord': ['dashboard', 'chapitres', 'activite'],
    'formations': ['chapitres'],
    'chapitres': ['chapitres'],
    'apprenants': ['apprenants'],
    'progression': ['apprenants'],
    'statistiques': ['apprenants', 'chapitres', 'epreuves'],
    'activite': ['activite'],
    'securite': ['admins', 'securite'],
    'visiteurs': ['visites'],
    'parametres': []
  };

  // Une seule requête à la fois par clé : un appel concurrent réutilise la
  // requête en cours au lieu d'en lancer une seconde.
  function chargerCleAdmin(cle) {
    if (chargementsAdmin[cle]) return chargementsAdmin[cle];
    const delai = (cle === 'apprenants' || cle === 'chapitres') ? 15000 : 12000;
    chargementsAdmin[cle] = withTimeout(FOURNISSEURS_ADMIN[cle](), delai, null)
      .then(r => {
        // Seule une réponse valide est mémorisée. Un échec (réseau, délai
        // dépassé, réponse non-OK) n'efface pas les données déjà affichées ;
        // il marque la clé « à recharger » pour la prochaine ouverture.
        if (r && r.ok && r.data) {
          donneesAdmin[cle] = r.data;
          delete echecsAdmin[cle];
        } else {
          echecsAdmin[cle] = true;
        }
      })
      .finally(() => { delete chargementsAdmin[cle]; });
    return chargementsAdmin[cle];
  }

  function chargerDonneesAdmin(cles, force = false) {
    const aCharger = (cles || []).filter(cle =>
      FOURNISSEURS_ADMIN[cle] && (force || echecsAdmin[cle] || !(cle in donneesAdmin))
    );
    return Promise.all(aCharger.map(chargerCleAdmin));
  }

  // Un rafraîchissement manuel qui échoue laisse la vue telle quelle : on le
  // signale, sinon le bouton « Actualiser » semble n'avoir rien fait.
  function signalerRafraichissement(echoue) {
    const al = $('#adminAlert');
    if (!al || DEMO) return;
    if (echoue) {
      al.className = 'alert alert-warning';
      al.textContent = 'Actualisation impossible (réseau ou délai dépassé). Les données affichées sont celles du dernier chargement réussi.';
      al.style.display = '';
    } else {
      al.style.display = 'none';
    }
  }

  async function chargerVue(vue, force = false) {
    if (DEMO) { renderAll(getDemoData()); return; }
    const cles = CLES_PAR_VUE[vue] || [];
    if (cles.length) await chargerDonneesAdmin(cles, force);
    signalerRafraichissement(force && cles.some(cle => echecsAdmin[cle]));
    renderAll(donneesAdmin);
  }

  // ── Rendering ──

  function renderOverview(data) {
    const c = (data.dashboard && data.dashboard.compteurs) || (data.apprenants && data.apprenants.compteurs) || {};
    const epreuvesList = (data.epreuves && (data.epreuves.epreuves || data.epreuves)) || [];
    const epreuvesArr = Array.isArray(epreuvesList) ? epreuvesList : [];
    const cards = [
      statCard('Apprenants inscrits', nd(c.apprenantsTotal, '0'), 'Total comptes apprenants'),
      statCard('Chapitres disponibles', nd(c.chapitresDisponibles ?? c.chapitresTotal, '—'), c.chapitresTotal ? `${c.chapitresPublies ?? ''} publiés / ${c.chapitresTotal} total` : 'Catalogue chapitres'),
      statCard('Cours / matières', nd(c.coursActifs ?? (data.chapitres && data.chapitres.compteurs && data.chapitres.compteurs.matieresCours), '—'), 'Groupes matière/niveau/série'),
      statCard('Épreuves (catalogue)', nd(c.epreuvesTotal ?? epreuvesArr.length, '0'), `${nd(c.epreuvesPubliees, epreuvesArr.filter(e=>e&&e.published).length)} publiée(s)`),
      statCard('Déblocages chapitres', nd(c.chapitresDebloquesTotal, '0'), 'Total déblocages enregistrés'),
      statCard('Achats épreuves', nd(c.epreuvesAcheteesTotal, '0'), 'Déblocages de corrigés/épreuves'),
      statCard('Téléchargements épreuves', nd(c.telechargementsTotal, '0'), 'Actions de téléchargement'),
      statCard('Consultations épreuves', nd(c.consultationsTotal, '0'), 'Consultations enregistrées'),
    ];
    const statsEl = $('#overviewStats');
    if (statsEl) statsEl.innerHTML = cards.join('');

    const coursRows = ((data.chapitres && data.chapitres.cours) || []).slice(0, 12);
    const coursesBody = $('#overviewCoursesBody');
    if (coursesBody) {
      coursesBody.innerHTML = coursRows.length ? coursRows.map(c0 => `<tr><td><strong>${esc(c0.matiere || '—')}</strong></td><td>${esc([c0.classe || (c0.niveau==='brevet'?'3ème':'Terminale'), c0.serie ? 'série '+c0.serie : ''].filter(Boolean).join(' · '))}</td><td>${badge('Actif', 'badge-success')}</td><td>${esc(String(c0.chapitres || 0))} chapitre(s), ${esc(String(c0.debloquesTotal || 0))} déblocage(s)</td></tr>`).join('') : '<tr><td colspan="4" class="ds-muted">Aucune donnée de formation disponible.</td></tr>';
    }

    const acts = (data.activite && (data.activite.actions || [])) || [];
    const activityEl = $('#overviewActivity');
    if (activityEl) {
      const recent = acts.slice(0, 8);
      activityEl.innerHTML = recent.length ? `<div class="event-list">${recent.map(a => `<div class="event-item"><div><strong>${esc(a.action || 'Activité')}</strong> — ${esc((a.epreuve && a.epreuve.titre) || '')}</div><div class="meta">${esc((a.eleve && (a.eleve.nom || a.eleve.email)) || '')} · ${esc(fmtDate(a.date))}</div></div>`).join('')}</div>` : '<div class="ds-muted">Aucune activité récente disponible.</div>';
    }

    const synthesisEl = $('#overviewSynthesis');
    if (synthesisEl) {
      synthesisEl.innerHTML = `<div class="kv-list">
        <div class="kv"><span class="k">Apprenants inscrits</span><span class="v">${esc(nd(c.apprenantsTotal, '0'))}</span></div>
        <div class="kv"><span class="k">Chapitres (publiés / total)</span><span class="v">${esc(nd(c.chapitresDisponibles ?? c.chapitresTotal, '—'))}${c.chapitresTotal ? ' / ' + c.chapitresTotal : ''}</span></div>
        <div class="kv"><span class="k">Cours / matières</span><span class="v">${esc(nd(c.coursActifs ?? '—'))}</span></div>
        <div class="kv"><span class="k">Déblocages chapitres</span><span class="v">${esc(nd(c.chapitresDebloquesTotal, '0'))}</span></div>
        <div class="kv"><span class="k">Épreuves achetées</span><span class="v">${esc(nd(c.epreuvesAcheteesTotal, '0'))}</span></div>
        <div class="kv"><span class="k">Téléchargements / consultations</span><span class="v">${esc(nd(c.telechargementsTotal, '0'))} / ${esc(nd(c.consultationsTotal, '0'))}</span></div>
      </div>`;
    }

    const alertsEl = $('#overviewAlerts');
    if (alertsEl) {
      const alerts = [];
      if (data.apprenants && data.apprenants.progressionGlobale && data.apprenants.progressionGlobale.note) alerts.push({ level: 'info', text: data.apprenants.progressionGlobale.note });
      if (!alerts.length) alerts.push({ level: 'success', text: 'Données de supervision chargées depuis les endpoints disponibles.' });
      alertsEl.innerHTML = alerts.map(a => `<div class="alert alert-${a.level}" style="margin-bottom:8px;">${esc(a.text)}</div>`).join('');
    }

    const st = $('#statistiquesContent');
    if (st) st.innerHTML = `<div class="stat-grid" style="margin-bottom:12px;">${cards.join('')}</div><div class="alert alert-info">Indicateurs calculés sur les données disponibles (apprenants, chapitres, déblocages, épreuves, téléchargements/consultations). Les données non stockées ou inaccessibles sont indiquées comme « Non disponible ».</div>`;
  }

  function renderFormations(data) {
    const body = $('#formationsBody');
    if (!body) return;
    const cours = (data.chapitres && data.chapitres.cours) || [];
    if (!cours.length) { body.innerHTML = '<tr><td colspan="7" class="ds-muted">Aucune formation/cours disponible dans les données actuelles.</td></tr>'; return; }
    body.innerHTML = cours.map(c => `<tr>
      <td><strong>${esc(c.matiere || '—')}</strong></td>
      <td>${esc([c.classe || (c.niveau==='brevet'?'3ème':'Terminale'), c.serie ? 'Série '+c.serie : '', c.niveau || ''].filter(Boolean).join(' · '))}</td>
      <td>${esc(String(c.chapitres || 0))}</td>
      <td>— <span class="ds-muted" style="font-size:.8rem">(non agrégé par cours)</span></td>
      <td>— <span class="ds-muted" style="font-size:.8rem">(voir Progression)</span></td>
      <td>${badge('Disponible', 'badge-success')}</td>
      <td class="ds-muted">—</td>
    </tr>`).join('');
  }

  function renderChapitres(data) {
    const el = $('#chapitresContent');
    if (!el) return;
    const d = data.chapitres || {};
    const matieres = d.matieresParClasseSerie || [];
    const chapitres = d.chapitres || [];
    const cours = d.cours || [];

    let html = '';

    // Matières selon classe/série
    html += `<div class="section"><h3 style="margin:0 0 10px;font-size:1.05rem;">Matières selon la classe / série</h3>`;
    if (!matieres.length) {
      html += `<div class="ds-muted">Structure des matières par classe/série non disponible (curriculum non exposé ou données absentes).</div>`;
    } else {
      matieres.forEach(p => {
        html += `<div class="card" style="margin-bottom:12px;"><div class="card-header"><h4 class="card-title">${esc(p.pays && p.pays.nom ? p.pays.nom : 'Programme')}</h4></div><div class="card-body">`;
        (p.niveaux || []).forEach(nv => {
          const rows = (nv.matieres || []).map(m => `<tr><td><strong>${esc(m.nom || '—')}</strong></td><td>${esc(nv.libelle || nv.classe || '')}</td><td>${m.chapitresTotal != null ? esc(String(m.chapitresTotal)) : '<span class="ds-muted">Non disponible</span>'}</td></tr>`).join('');
          html += `<div style="margin-bottom:14px;"><div style="font-weight:700;margin-bottom:6px;">${esc(nv.libelle || '')}</div>${tableWrap(['Matière', 'Classe / Série', 'Chapitres (catalogue)'], rows, 'Aucune matière')}</div>`;
        });
        html += `</div></div>`;
      });
    }
    html += `</div>`;

    // Chapitres (débloqués par qui?)
    html += `<div class="section" style="margin-top:18px;"><h3 style="margin:0 0 10px;font-size:1.05rem;">Chapitres — débloqués par qui ?</h3>`;
    if (!chapitres.length) {
      html += `<div class="ds-muted">Aucun chapitre disponible dans le catalogue ou accès aux données indisponible.</div>`;
    } else {
      const rows = chapitres.map(ch => {
        const who = (ch.debloquesPar || []);
        const whoHtml = who.length ? `<div class="ds-stack" style="gap:4px;">${who.slice(0,10).map(u => `<div style="font-size:.85rem;">• <strong>${esc(u.nom || u.email || u.user_id)}</strong> ${u.email ? `<span class="ds-muted">(${esc(u.email)})</span>` : ''} — ${esc(fmtDate(u.debloque_le))}</div>`).join('')}${who.length>10?`<div class="ds-muted" style="font-size:.85rem;">… +${who.length-10} autre(s)</div>`:''}</div>` : '<span class="ds-muted">Aucun déblocage</span>';
        return `<tr>
          <td><strong>${esc(ch.titre || '—')}</strong><div class="ds-muted" style="font-size:.8rem;">${esc(ch.slug || '')}</div></td>
          <td>${esc(ch.matiere || '—')}</td>
          <td>${esc([ch.classe || (ch.niveau==='brevet'?'3ème':(ch.niveau==='bac'?'Terminale':'')), ch.serie ? 'série '+ch.serie : ''].filter(Boolean).join(' · ') || ch.niveau || '—')}</td>
          <td>${ch.publie ? badge('Publié','badge-success') : badge('Non publié','badge-neutral')}</td>
          <td>${esc(String(ch.nbDebloques || 0))}</td>
          <td>${whoHtml}</td>
        </tr>`;
      }).join('');
      html += `<div class="ds-muted" style="margin-bottom:8px;">Total : ${chapitres.length} chapitre(s), ${(d.compteurs && d.compteurs.debloquesTotal) || 0} déblocage(s).</div>`;
      html += tableWrap(['Chapitre', 'Matière', 'Classe / Série', 'Statut', 'Nb déblocages', 'Débloqué par (qui, quand)'], rows, 'Aucun chapitre');
    }
    html += `</div>`;

    // Résumé cours
    if (cours.length) {
      const rows = cours.map(c => `<tr><td><strong>${esc(c.matiere || '—')}</strong></td><td>${esc([c.classe || (c.niveau==='brevet'?'3ème':(c.niveau==='bac'?'Terminale':'')), c.serie ? 'série '+c.serie : ''].filter(Boolean).join(' · ') || c.niveau || '—')}</td><td>${esc(String(c.chapitres || 0))}</td><td>${esc(String(c.debloquesTotal || 0))}</td></tr>`).join('');
      html += `<div class="section" style="margin-top:18px;"><h3 style="margin:0 0 10px;font-size:1.05rem;">Résumé par matière / cours</h3>${tableWrap(['Matière', 'Classe / Série', 'Chapitres', 'Déblocages total'], rows, '')}</div>`;
    }

    el.innerHTML = html || '<div class="ds-muted">Aucune donnée de chapitres disponible.</div>';
  }

  function renderApprenants(data) {
    const el = $('#apprenantsContent');
    if (!el) return;
    const d = data.apprenants || {};
    const list = d.apprenants || [];
    const c = d.compteurs || {};
    let html = `<div class="stat-grid" style="margin-bottom:12px;">
      ${statCard('Apprenants inscrits', nd(c.apprenantsTotal ?? list.length, '0'), 'Total')}
      ${statCard('Avec chapitres débloqués', String(list.filter(a => (a.chapitresDebloques||0) > 0).length), 'Apprenants actifs (accès)')}
      ${statCard('Chapitres débloqués (total)', nd(c.chapitresDebloquesTotal ?? (d.compteurs && d.compteurs.chapitresDebloquesTotal), list.reduce((s,a)=>s+(a.chapitresDebloques||0),0)), 'Tous apprenants')}
      ${statCard('Téléchargements épreuves', nd(c.telechargementsTotal, list.reduce((s,a)=>s+(a.telechargements||0),0)), 'Total')}
    </div>`;

    if (!list.length) {
      html += `<div class="ds-muted">Aucun apprenant inscrit trouvé ou données inaccessibles.</div>`;
      el.innerHTML = html; return;
    }

    const rows = list.map((a, i) => {
      const progSummary = (a.progression || []).length ? (a.progression || []).map(p => `<div style="font-size:.85rem;">• <strong>${esc(p.cours)}</strong> (${esc([p.classe, p.serie ? 'série '+p.serie : ''].filter(Boolean).join(' · ') || p.niveau || '')}) : ${esc(String(p.chapitresDebloques))}${p.chapitresTotalConnus!=null ? ' / '+esc(String(p.chapitresTotalConnus))+' chapitres' : ''}${p.progressionAcces!=null ? ' ('+esc(String(p.progressionAcces))+'% accès)' : ''}</div>`).join('') : '<div class="ds-muted" style="font-size:.85rem;">Aucune progression (déblocage) enregistrée.</div>';
      const chDetails = (a.chapitresDebloquesDetails || []).length ? `<ul style="margin:6px 0 0 18px;font-size:.85rem;">${(a.chapitresDebloquesDetails||[]).slice(0,20).map(ch => `<li>${esc(ch.titre || ch.chapter_id)} ${ch.matiere ? '— '+esc(ch.matiere) : ''} <span class="ds-muted">(${esc(fmtDate(ch.debloque_le))})</span></li>`).join('')}${(a.chapitresDebloquesDetails||[]).length>20?'<li class="ds-muted">…</li>':''}</ul>` : '<div class="ds-muted" style="font-size:.85rem;">Aucun chapitre débloqué.</div>';
      const epDl = (a.telechargementsDetails || []).length ? `<ul style="margin:6px 0 0 18px;font-size:.85rem;">${(a.telechargementsDetails||[]).slice(0,20).map(t => `<li>${esc((t.epreuve&&t.epreuve.titre)||t.epreuve_id||'Épreuve')} ${t.epreuve&&t.epreuve.matiere ? '— '+esc(t.epreuve.matiere):''} <span class="ds-muted">(${esc(fmtDate(t.date))})</span></li>`).join('')}${(a.telechargementsDetails||[]).length>20?'<li class="ds-muted">…</li>':''}</ul>` : '<div class="ds-muted" style="font-size:.85rem;">Aucun téléchargement enregistré.</div>';
      const detail = `<div class="card" style="margin:8px 0;"><div class="card-body">
        <div class="kv-list" style="margin-bottom:10px;">
          <div class="kv"><span class="k">Inscription</span><span class="v">${esc(fmtDate(a.created_at))}</span></div>
          <div class="kv"><span class="k">Pays</span><span class="v">${esc(nd(a.pays))}</span></div>
          <div class="kv"><span class="k">Points</span><span class="v">${esc(nd(a.points))}</span></div>
          <div class="kv"><span class="k">Épreuves achetées</span><span class="v">${esc(String(a.epreuvesAchetees||0))}</span></div>
          <div class="kv"><span class="k">Consultations épreuves</span><span class="v">${esc(String(a.consultationsEpreuves||0))}</span></div>
        </div>
        <div style="margin-bottom:10px;"><strong>Progression dans chaque cours</strong><div style="margin-top:6px;">${progSummary}</div><div class="ds-muted" style="font-size:.8rem;margin-top:4px;">${esc(a.noteProgression || '')}</div></div>
        <div style="margin-bottom:10px;"><strong>Chapitres débloqués</strong>${chDetails}</div>
        <div><strong>Épreuves téléchargées</strong>${epDl}</div>
      </div></div>`;
      return `<tr>
        <td><strong>${esc(a.nom || '—')}</strong>${detailsBlock('Détails & progression', detail)}</td>
        <td>${esc(a.email || '—')}</td>
        <td>${esc([a.niveau, a.classe, a.serie ? 'série '+a.serie : ''].filter(Boolean).join(' · ') || '—')}</td>
        <td>${esc(fmtDate(a.created_at))}</td>
        <td>${esc(String(a.chapitresDebloques || 0))}</td>
        <td>${esc(String(a.epreuvesAchetees || 0))}</td>
        <td>${esc(String(a.telechargements || 0))}</td>
      </tr>`;
    }).join('');

    html += tableWrap(['Apprenant', 'Email', 'Niveau / Classe / Série', 'Inscription', 'Chapitres débloqués', 'Épreuves achetées', 'Téléchargements'], rows, 'Aucun apprenant');
    html += `<div class="ds-muted" style="margin-top:10px;font-size:.85rem;">Les informations affichées sont celles nécessaires à l’administration (identité de compte, scolarité, accès/contenus, activité). Aucune donnée inventée.</div>`;
    el.innerHTML = html;
  }

  function renderProgression(data) {
    const el = $('#progressionContent');
    if (!el) return;
    const d = data.apprenants || {};
    const prog = d.progressionParApprenant || [];
    const apprenants = d.apprenants || [];

    let html = `<div class="alert alert-info" style="margin-bottom:12px;">Progression par apprenant et par cours, calculée à partir des données disponibles (chapitres débloqués / accès). ${esc((d.progressionGlobale && d.progressionGlobale.note) || 'Aucun suivi de complétion détaillé par chapitre n’est enregistré si non exposé par le schéma actuel.')}</div>`;

    if (!prog.length && !apprenants.length) {
      html += '<div class="ds-muted">Données de progression indisponibles (aucun apprenant ou accès aux données impossible).</div>';
      el.innerHTML = html; return;
    }

    const source = prog.length ? prog : apprenants.map(a => ({ apprenant: a, cours: a.progression || [], noteProgression: a.noteProgression }));
    const rows = source.map(p => {
      const a = p.apprenant || {};
      const cours = p.cours || [];
      const coursHtml = cours.length ? cours.map(c => {
        const pct = c.progressionAcces != null ? c.progressionAcces : null;
        const bar = pct != null ? `<div class="progress" style="height:8px;margin-top:4px;max-width:260px;"><div class="progress-bar" style="width:${Math.max(0,Math.min(100,pct))}%"></div></div>` : '';
        const totalTxt = c.chapitresTotalConnus != null ? ` / ${esc(String(c.chapitresTotalConnus))} chapitres connus` : ' (total chapitres: non disponible)';
        return `<div style="padding:8px 0;border-bottom:1px solid #eef2f7;">
          <div style="font-weight:600;">${esc(c.cours || 'Cours')}</div>
          <div class="ds-muted" style="font-size:.85rem;">${esc([c.classe, c.serie ? 'série '+c.serie : '', c.niveau].filter(Boolean).join(' · '))}</div>
          <div style="font-size:.9rem;margin-top:2px;">Chapitres débloqués : <strong>${esc(String(c.chapitresDebloques || 0))}</strong>${totalTxt}${pct!=null ? ` — ${esc(String(pct))}% d’accès` : ''}</div>
          ${bar}
        </div>`;
      }).join('') : '<div class="ds-muted">Aucun cours/chapitre débloqué enregistré pour cet apprenant.</div>';
      return `<tr>
        <td><strong>${esc(a.nom || '—')}</strong><div class="ds-muted" style="font-size:.85rem;">${esc(a.email || '')}</div></td>
        <td>${esc([a.niveau, a.classe, a.serie ? 'série '+a.serie : ''].filter(Boolean).join(' · ') || '—')}</td>
        <td>${coursHtml}</td>
      </tr>`;
    }).join('');

    html += tableWrap(['Apprenant', 'Niveau / Classe / Série', 'Progression dans chaque cours (accès/déblocage)'], rows, 'Aucune donnée');
    el.innerHTML = html;
  }

  function renderActivite(data) {
    const el = $('#activiteContent');
    if (!el) return;
    const d = data.activite || {};
    const actions = d.actions || [];
    const achats = d.achats || [];
    const stats = d.stats || [];
    const signalements = d.signalements || [];

    let html = '';

    // Épreuves: téléchargées/consultées par qui
    html += `<div class="section"><h3 style="margin:0 0 10px;font-size:1.05rem;">Épreuves — téléchargées / consultées (par qui)</h3>`;
    if (!actions.length) {
      html += `<div class="ds-muted">Aucune activité d’épreuve enregistrée (téléchargements/consultations) ou données indisponibles.</div>`;
    } else {
      const rows = actions.map(a => `<tr>
        <td><strong>${esc((a.epreuve && a.epreuve.titre) || a.epreuve_id || '—')}</strong><div class="ds-muted" style="font-size:.8rem;">${esc((a.epreuve && a.epreuve.matiere) || '')}</div></td>
        <td>${badge(a.action === 'telechargement' ? 'Téléchargement' : (a.action === 'consultation' ? 'Consultation' : (a.action || 'Action')), a.action === 'telechargement' ? 'badge-info' : 'badge-neutral')}</td>
        <td>${esc((a.eleve && (a.eleve.nom || a.eleve.email)) || '—')}<div class="ds-muted" style="font-size:.8rem;">${esc((a.eleve && a.eleve.email) || '')}</div></td>
        <td>${esc([a.eleve && a.eleve.classe, a.eleve && a.eleve.niveau].filter(Boolean).join(' · ')) || '—'}</td>
        <td>${esc(fmtDate(a.date))}</td>
      </tr>`).join('');
      html += tableWrap(['Épreuve', 'Action', 'Apprenant', 'Classe / Niveau', 'Date'], rows, 'Aucune activité');
    }
    html += `</div>`;

    // Stats par épreuve
    if (stats.length) {
      const rows = stats.map(s => `<tr>
        <td><strong>${esc((s.epreuve && s.epreuve.titre) || '—')}</strong><div class="ds-muted" style="font-size:.8rem;">${esc((s.epreuve && s.epreuve.matiere) || '')}</div></td>
        <td>${esc(String(s.achats || 0))}</td>
        <td>${esc(String(s.telechargements || 0))}</td>
        <td>${esc(String(s.consultations || 0))}</td>
        <td>${esc(String(s.signalements || 0))}</td>
        <td>${esc(String(s.revenu || 0))}</td>
      </tr>`).join('');
      html += `<div class="section" style="margin-top:18px;"><h3 style="margin:0 0 10px;font-size:1.05rem;">Statistiques par épreuve</h3>${tableWrap(['Épreuve', 'Achats', 'Téléchargements', 'Consultations', 'Signalements', 'Revenu'], rows, '')}</div>`;
    }

    // Achats
    if (achats.length) {
      const rows = achats.slice(0, 100).map(a => `<tr>
        <td>${esc((a.eleve && (a.eleve.nom || a.eleve.email)) || '—')}</td>
        <td>${esc((a.epreuve && a.epreuve.titre) || '—')}</td>
        <td>${esc(String(a.prix || 0))}</td>
        <td>${esc(fmtDate(a.date))}</td>
      </tr>`).join('');
      html += `<div class="section" style="margin-top:18px;"><h3 style="margin:0 0 10px;font-size:1.05rem;">Achats / déblocages d’épreuves</h3>${tableWrap(['Apprenant', 'Épreuve', 'Prix', 'Date'], rows, '')}</div>`;
    }

    if (signalements.length) {
      const rows = signalements.map(s => `<tr><td>${esc((s.epreuve && s.epreuve.titre) || '—')}</td><td>${esc((s.eleve && (s.eleve.nom || s.eleve.email)) || '—')}</td><td>${esc(s.message || '')}</td><td>${badge(s.statut || 'nouveau','badge-warning')}</td><td>${esc(fmtDate(s.date))}</td></tr>`).join('');
      html += `<div class="section" style="margin-top:18px;"><h3 style="margin:0 0 10px;font-size:1.05rem;">Signalements</h3>${tableWrap(['Épreuve','Apprenant','Message','Statut','Date'], rows, '')}</div>`;
    }

    el.innerHTML = html || '<div class="ds-muted">Aucune donnée d’activité disponible.</div>';
  }

  function renderSecurite(admins, securite) {
    const adminsEl = $('#securityAdmins');
    const eventsEl = $('#securityEvents');
    const postureEl = $('#securityPosture');
    if (adminsEl) {
      if (!admins) adminsEl.innerHTML = '<div class="ds-muted">Audit des comptes admin indisponible.</div>';
      else {
        const list = Array.isArray(admins.admins) ? admins.admins : [];
        adminsEl.innerHTML = `${admins.message ? `<div class="alert alert-warning" style="margin-bottom:10px;">${esc(admins.message)}</div>` : ''}
          <div class="event-list">${list.map(a => `<div class="event-item"><div><strong>${esc(a.reference || a.emailAuth || a.emailProfil || a.id)}</strong> <span class="badge ${a.autorise ? 'badge-success' : 'badge-danger'}">${a.autorise ? 'Autorisé' : 'Non autorisé'}</span></div><div class="meta">Officiel: ${a.officiel ? 'oui' : 'non'} · Email vérifié: ${a.emailVerifie ? 'oui' : 'non'}</div></div>`).join('') || '<div class="ds-muted">Aucun compte admin retourné.</div>'}</div>`;
      }
    }
    if (eventsEl) {
      if (!securite) eventsEl.innerHTML = '<div class="ds-muted">Journaux/événements de sécurité indisponibles.</div>';
      else {
        const ev = Array.isArray(securite.evenements) ? securite.evenements : (Array.isArray(securite.events) ? securite.events : []);
        eventsEl.innerHTML = ev.length ? `<div class="event-list">${ev.slice(0, 30).map(e => `<div class="event-item"><div><strong>${esc(e.type || e.action || 'Événement')}</strong> <span class="badge badge-neutral">${esc(e.niveau || e.severity || '')}</span></div><div class="meta">${esc(e.created_at || e.date || '')} ${esc(e.ip ? `· IP: ${e.ip}` : '')}</div><div style="font-size:.85rem;margin-top:4px;">${esc(e.message || e.detail || '')}</div></div>`).join('')}</div>` : '<div class="ds-muted">Aucun événement remonté.</div>';
      }
    }
    if (postureEl) {
      postureEl.innerHTML = `<div class="kv-list">
        <div class="kv"><span class="k">Accès à cet espace</span><span class="v"><span class="badge badge-success">Réservé aux administrateurs autorisés</span></span></div>
        <div class="kv"><span class="k">Vérification à la connexion</span><span class="v"><span class="badge badge-success">Activée</span></span></div>
        <div class="kv"><span class="k">Comptes administrateurs</span><span class="v"><span class="badge badge-warning">2 comptes autorisés maximum</span></span></div>
        <div class="kv"><span class="k">Journal des connexions</span><span class="v"><span class="badge badge-success">Actif</span></span></div>
      </div>`;
    }
  }

  function renderVisiteurs(visites) {
    const statsEl = $('#visitorsStats');
    const pagesEl = $('#visitorsPages');
    const sourcesEl = $('#visitorsSources');
    const daysEl = $('#visitorsDays');
    const devicesEl = $('#visitorsDevices');
    const recentEl = $('#visitorsRecent');
    if (!statsEl) return;

    if (!visites) {
      statsEl.innerHTML = '<div class="ds-muted">Données de visites indisponibles pour le moment.</div>';
      [pagesEl, sourcesEl, daysEl, devicesEl, recentEl].forEach(el => { if (el) el.innerHTML = ''; });
      return;
    }
    if (visites.disponible === false) {
      statsEl.innerHTML = `<div class="alert alert-warning">${esc(visites.message || 'La collecte des visites n’est pas encore activée.')}</div>`;
      [pagesEl, sourcesEl, daysEl, devicesEl, recentEl].forEach(el => { if (el) el.innerHTML = ''; });
      return;
    }

    const total = Number(visites.total) || 0;
    const uniques = Number(visites.visiteursUniques) || 0;
    const anonymes = Number(visites.anonymes) || 0;
    const connectes = Number(visites.connectes) || 0;
    statsEl.innerHTML = [
      statCard('Visiteurs uniques', String(uniques), `sur ${total} visite(s) enregistrée(s)`),
      statCard('Visites aujourd’hui', String(visites.aujourdHui || 0), `${visites.uniquesAujourdHui || 0} visiteur(s) unique(s)`),
      statCard('Hier', String(visites.hier || 0), `${visites.uniquesHier || 0} visiteur(s) unique(s)`),
      statCard('Sans compte', String(anonymes), 'Visiteurs non inscrits'),
      statCard('Connectés', String(connectes), 'Visites avec une session ouverte')
    ].join('');

    // Pages : le classement le plus utile pour comprendre ce qui attire.
    if (pagesEl) {
      const pages = Array.isArray(visites.pages) ? visites.pages : [];
      if (!pages.length) pagesEl.innerHTML = '<div class="ds-muted">Aucune page enregistrée pour l’instant.</div>';
      else {
        const max = Math.max.apply(null, pages.map(p => Number(p.visites) || 0)) || 1;
        const rows = pages.map(p => {
          const n = Number(p.visites) || 0;
          const pct = Math.max(3, Math.round(n / max * 100));
          return `<tr><td><strong>${esc(p.path || '/')}</strong><div style="height:6px;border-radius:999px;background:#e2e8f0;margin-top:6px;max-width:260px;"><div style="height:100%;border-radius:999px;background:linear-gradient(90deg,#6366f1,#f472b6);width:${pct}%"></div></div></td><td style="white-space:nowrap;">${esc(String(n))}</td></tr>`;
        }).join('');
        pagesEl.innerHTML = tableWrap(['Page', 'Visites'], rows, 'Aucune page');
      }
    }

    // Provenance : d'où viennent les visiteurs (moteur, réseau social, direct).
    if (sourcesEl) {
      const sources = Array.isArray(visites.sources) ? visites.sources : [];
      sourcesEl.innerHTML = sources.length
        ? `<div class="kv-list">${sources.map(s => `<div class="kv"><span class="k">${esc(s.source || 'Accès direct')}</span><span class="v">${esc(String(s.visites || 0))}</span></div>`).join('')}</div>`
        : '<div class="ds-muted">Aucune provenance enregistrée.</div>';
    }

    // 14 jours : la tendance, en barres simples.
    if (daysEl) {
      const jours = Array.isArray(visites.jours) ? visites.jours : [];
      const max = Math.max.apply(null, jours.map(j => Number(j.visites) || 0)) || 1;
      daysEl.innerHTML = jours.length ? `<div class="ds-stack" style="gap:6px;">${jours.map(j => {
        const n = Number(j.visites) || 0;
        const pct = Math.max(2, Math.round(n / max * 100));
        const label = j.date ? new Date(j.date + 'T12:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) : '';
        return `<div style="display:grid;grid-template-columns:52px 1fr 40px;align-items:center;gap:8px;font-size:.85rem;"><span class="ds-muted">${esc(label)}</span><span style="height:8px;border-radius:999px;background:#e2e8f0;overflow:hidden;"><span style="display:block;height:100%;width:${pct}%;background:linear-gradient(90deg,#fbbf24,#f472b6);"></span></span><strong style="text-align:right;">${esc(String(n))}</strong></div>`;
      }).join('')}</div>` : '<div class="ds-muted">Aucune donnée sur la période.</div>';
    }

    // Appareils et navigateurs : adapte le site au bon écran.
    if (devicesEl) {
      const appareils = Array.isArray(visites.appareils) ? visites.appareils : [];
      const navigateurs = Array.isArray(visites.navigateurs) ? visites.navigateurs : [];
      const totalAppareils = appareils.reduce((s, a) => s + (Number(a.visites) || 0), 0) || 1;
      devicesEl.innerHTML = `<div class="kv-list" style="margin-bottom:12px;">${appareils.map(a => `<div class="kv"><span class="k">${esc(a.nom || '—')}</span><span class="v">${esc(String(a.visites || 0))} <span class="ds-muted" style="font-size:.8rem;">(${Math.round((Number(a.visites) || 0) / totalAppareils * 100)}%)</span></span></div>`).join('') || '<div class="ds-muted">Aucun appareil enregistré.</div>'}</div>
        <div class="ds-muted" style="font-size:.8rem;margin-bottom:6px;">Navigateurs</div>
        <div class="kv-list">${navigateurs.map(n => `<div class="kv"><span class="k">${esc(n.nom || '—')}</span><span class="v">${esc(String(n.visites || 0))}</span></div>`).join('') || '<div class="ds-muted">Aucun navigateur enregistré.</div>'}</div>`;
    }

    if (recentEl) {
      const recentes = Array.isArray(visites.recentes) ? visites.recentes : [];
      if (!recentes.length) recentEl.innerHTML = '<div class="ds-muted">Aucune visite enregistrée pour l’instant.</div>';
      else {
        const rows = recentes.map(v => `<tr>
          <td>${esc(fmtDate(v.date))}</td>
          <td><strong>${esc(v.path || '/')}</strong></td>
          <td>${esc(v.device || '—')}</td>
          <td>${esc(v.browser || '—')}</td>
          <td>${esc(v.referrer || 'Accès direct')}</td>
          <td>${v.connecte ? badge('Connecté', 'badge-success') : badge('Sans compte', 'badge-neutral')}</td>
        </tr>`).join('');
        recentEl.innerHTML = tableWrap(['Date', 'Page', 'Appareil', 'Navigateur', 'Origine', 'Statut'], rows, 'Aucune visite');
      }
    }
  }

  function renderAll(data) {
    renderOverview(data);
    renderFormations(data);
    renderChapitres(data);
    renderApprenants(data);
    renderProgression(data);
    renderActivite(data);
    renderSecurite(data.admins, data.securite);
    renderVisiteurs(data.visites);
  }

  async function loadOverview() {
    if (DEMO) { renderAll(getDemoData()); return; }
    const statsEl = $('#overviewStats');
    if (statsEl) statsEl.innerHTML = statCard('Chargement', '…', 'Récupération des données de supervision');
    await chargerVue(viewFromPath());
  }

  // ── MFA & Auth (preserved) ──

  function showMfaUi(title, bodyHtml, details = '') {
    showGate(title, 'Vérification de sécurité requise.', bodyHtml, details);
  }

  async function handleAdminMfa(me) {
    try {
      const { data: factorsData, error: lfErr } = await supabase.auth.mfa.listFactors();
      if (lfErr) throw lfErr;
      const totp = (factorsData && factorsData.totp) ? factorsData.totp : [];
      const verified = totp.filter(f => f.status === 'verified');
      const unverified = totp.filter(f => f.status !== 'verified');

      if (verified.length > 0) {
        const factor = verified[0];
        const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({ factorId: factor.id });
        if (chErr) throw chErr;
        showMfaUi('Validation de la connexion',
          `<div class="ds-stack" style="width:100%;max-width:360px;text-align:left;gap:10px;">
            <div class="alert alert-info">Saisissez le code à 6 chiffres généré par votre application d’authentification.</div>
            <div class="field"><label for="mfaCode">Code de vérification</label><input class="input" id="mfaCode" inputmode="numeric" autocomplete="one-time-code" placeholder="000000" maxlength="8"></div>
            <div id="mfaErr" class="alert alert-danger" style="display:none;"></div>
            <button class="btn btn-primary" id="mfaVerifyBtn" type="button">Valider</button>
            <button class="btn btn-secondary" id="mfaSignOutBtn" type="button">Se déconnecter</button>
          </div>`,
          'Saisissez le code à 6 chiffres de votre application d’authentification pour continuer.');
        $('#mfaSignOutBtn').onclick = async () => { try { await supabase.auth.signOut(); } catch (_) {} showAdminLogin(); };
        $('#mfaVerifyBtn').onclick = async () => {
          const code = ($('#mfaCode').value || '').trim();
          const err = $('#mfaErr'); err.style.display = 'none';
          if (!code) { err.style.display=''; err.textContent='Code requis.'; return; }
          $('#mfaVerifyBtn').disabled = true;
          try {
            const { error: vErr } = await supabase.auth.mfa.verify({ factorId: factor.id, challengeId: ch.id, code });
            if (vErr) throw vErr;
            await verifyAndEnter();
          } catch (e) {
            err.style.display=''; err.textContent = 'Code invalide ou expiré. Réessayez.';
            $('#mfaVerifyBtn').disabled = false;
          }
        };
        return;
      }

      for (const f of unverified) { try { await supabase.auth.mfa.unenroll({ factorId: f.id }); } catch (_) {} }
      const { data: en, error: enErr } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Revisy Administration' });
      if (enErr) throw enErr;
      const factorId = en && (en.id || (en.totp && en.totp.id));
      const totpInfo = en && en.totp ? en.totp : {};
      const qrSvg = totpInfo.qr_code || '';
      const secret = totpInfo.secret || '';
      const uri = totpInfo.uri || '';
      showMfaUi('Activer la vérification en deux étapes',
        `<div class="ds-stack" style="width:100%;max-width:420px;text-align:left;gap:10px;">
          <div class="alert alert-info">Scannez ce QR code avec votre application d’authentification (Google Authenticator, Authy, etc.), puis saisissez le code généré.</div>
          ${qrSvg ? `<div style="display:flex;justify-content:center;">${qrSvg.startsWith('<') ? qrSvg : `<img alt="QR code" src="${esc(qrSvg)}" style="max-width:220px;">`}</div>` : ''}
          ${secret ? `<div class="field"><label>Clé secrète (si besoin)</label><input class="input" readonly value="${esc(secret)}"></div>` : ''}
          <div class="field"><label for="mfaEnrollCode">Code de vérification</label><input class="input" id="mfaEnrollCode" inputmode="numeric" autocomplete="one-time-code" placeholder="000000" maxlength="8"></div>
          <div id="mfaErr" class="alert alert-danger" style="display:none;"></div>
          <button class="btn btn-primary" id="mfaEnrollBtn" type="button">Activer et valider</button>
          <button class="btn btn-secondary" id="mfaSignOutBtn" type="button">Se déconnecter</button>
        </div>`,
        'Cette activation protège votre compte administrateur.');
      $('#mfaSignOutBtn').onclick = async () => { try { await supabase.auth.signOut(); } catch (_) {} showAdminLogin(); };
      $('#mfaEnrollBtn').onclick = async () => {
        const code = ($('#mfaEnrollCode').value || '').trim();
        const err = $('#mfaErr'); err.style.display = 'none';
        if (!code) { err.style.display=''; err.textContent='Code requis.'; return; }
        $('#mfaEnrollBtn').disabled = true;
        try {
          const { data: ch, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
          if (chErr) throw chErr;
          const { error: vErr } = await supabase.auth.mfa.verify({ factorId, challengeId: ch.id, code });
          if (vErr) throw vErr;
          await verifyAndEnter();
        } catch (e) {
          err.style.display=''; err.textContent = 'Activation impossible ou code invalide. Vérifiez l’horloge de votre appareil et réessayez.';
          $('#mfaEnrollBtn').disabled = false;
        }
      };
    } catch (e) {
      showGate('Vérification indisponible', 'La vérification de sécurité n’a pas pu être préparée pour cette session.',
        `<div class="ds-stack" style="width:100%;max-width:360px;gap:10px;">
          <div class="alert alert-danger">${esc(e && e.message ? e.message : 'Erreur de vérification.')}</div>
          <button class="btn btn-secondary" id="retryAdmin">Réessayer</button>
          <button class="btn btn-ghost" id="mfaSignOutBtn">Se déconnecter</button>
        </div>`,
        'Réessayez dans un instant. Si le problème persiste, reconnectez-vous.');
      const r = $('#retryAdmin'); if (r) r.onclick = () => verifyAndEnter();
      const so = $('#mfaSignOutBtn'); if (so) so.onclick = async () => { try { await supabase.auth.signOut(); } catch (_) {} showAdminLogin(); };
    }
  }

  async function verifyAndEnter() {
    showGate('Vérification en cours', 'Contrôle de votre session et de vos autorisations…');
    const session = await withTimeout(getSession(), 3500, null);
    if (!session || session === '__timeout__') { showAdminLogin(); return; }

    const meRes = await withTimeout(api('/auth/me'), 7000, { ok: false, status: 0, data: null });
    const me = (meRes && meRes.data) ? meRes.data : {};
    if (!meRes || meRes.status === 0) {
      showAdminLogin('Vérification indisponible ou trop lente. Veuillez réessayer.');
      return;
    }
    if (!meRes.ok || !me.authenticated) {
      try { await supabase.auth.signOut(); } catch (_) {}
      showAdminLogin('Session invalide ou expirée. Veuillez vous reconnecter.');
      return;
    }
    if (!me.isAdmin || me.role !== 'admin') {
      try { await supabase.auth.signOut(); } catch (_) {}
      try { sessionStorage.setItem('auth_notice', 'Cet espace est réservé aux administrateurs autorisés.'); } catch (_) {}
      location.replace('/connexion');
      return;
    }
    if (me.mfa && (me.mfa.exige || me.mfa.requis) && !me.mfa.valide) {
      await handleAdminMfa(me);
      return;
    }

    if (me.approval && me.approval.required && !me.approval.approved) {
      const emailSent = !!me.approval.emailSent;
      const requis = Number(me.approval.confirmationsRequises) || 2;
      const recues = Number(me.approval.confirmationsRecues) || 0;
      const expiresAt = me.approval.expiresAt ? new Date(me.approval.expiresAt).toLocaleString('fr-FR') : '—';
      showGate(
        'Validation propriétaire requise',
        'Pour des raisons de sécurité, cette tentative de connexion admin doit être approuvée par le propriétaire.',
        `<div class="ds-stack" style="width:100%;max-width:420px;gap:10px;">
          <div class="alert ${emailSent ? 'alert-warning' : 'alert-danger'}">
            ${emailSent
              ? 'Un email de confirmation a été envoyé aux destinataires autorisés. L’accès admin restera bloqué tant que la demande n’est pas approuvée.'
              : 'La demande d’approbation a été créée, mais l’email n’a pas pu être envoyé. Accès suspendu par précaution.'}
          </div>
          <div class="ds-muted" style="font-size:.9rem;">Compte: <strong>${esc(me.email || 'admin')}</strong><br>Confirmations : <strong>${recues}/${requis}</strong><br>Expiration: <strong>${esc(expiresAt)}</strong></div>
          <button class="btn btn-primary" id="approvalRetryBtn">Vérifier l’approbation</button>
          <button class="btn btn-ghost" id="approvalSignOutBtn">Se déconnecter</button>
        </div>`,
        'Après approbation du lien reçu par email, cliquez sur “Vérifier l’approbation”.'
      );
      const rb = $('#approvalRetryBtn'); if (rb) rb.onclick = () => verifyAndEnter();
      const so = $('#approvalSignOutBtn'); if (so) so.onclick = async () => { try { await supabase.auth.signOut(); } catch (_) {} showAdminLogin(); };
      return;
    }

    $('#adminGate').style.display = 'none';
    $('#adminLayout').style.display = 'flex';
    const sidebar = $('#adminSidebar');
    const email = me.email || session.user.email || 'Administrateur';
    $('#adminIdentity').textContent = email;
    $('#adminAvatar').textContent = (email.trim()[0] || 'A').toUpperCase();

    if (!window.__adminNavBound) {
      window.__adminNavBound = true;
      $$('.nav-item[data-view]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); navigate(a.dataset.view, true); if (sidebar) sidebar.classList.remove('open'); }));
      $$('[data-nav]').forEach(a => a.addEventListener('click', (e) => { const v = a.getAttribute('data-nav'); if (v) { e.preventDefault(); navigate(v, true); } }));
      window.addEventListener('popstate', () => { setView(viewFromPath()); chargerVue(viewFromPath()).catch(() => {}); });
      $('#adminLogoutBtn').addEventListener('click', async () => { try { await supabase.auth.signOut(); } catch (_) {} try { sessionStorage.setItem('auth_notice', 'Vous avez été déconnecté.'); } catch(_) {} location.replace('/connexion'); });
      const rb = $('#refreshOverviewBtn'); if (rb) rb.addEventListener('click', () => chargerVue('tableau-de-bord', true).catch(() => {}));
      const rv = $('#refreshVisitorsBtn'); if (rv) rv.addEventListener('click', () => chargerVue('visiteurs', true).catch(() => {}));
    }

    setView(viewFromPath());
    await loadOverview();
  }

  async function init() {
    if (await ejecterSiAutomatisation()) return;
    const menuBtn = $('#adminMenuBtn');
    const sidebar = $('#adminSidebar');
    if (menuBtn) menuBtn.addEventListener('click', () => sidebar.classList.toggle('open'));

    if (DEMO) {
      $('#adminGate').style.display = 'none';
      $('#adminLayout').style.display = 'flex';
      $('#adminIdentity').textContent = 'admin@revisy.app (aperçu)';
      $('#adminAvatar').textContent = 'A';
      const al = $('#adminAlert'); al.style.display = ''; al.className = 'alert alert-info'; al.textContent = 'Mode aperçu : données illustratives affichées pour présenter l’interface (aucune donnée réelle ni action sensible).';
      if (!window.__adminNavBound) {
        window.__adminNavBound = true;
        $$('.nav-item[data-view]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); navigate(a.dataset.view, true); if (sidebar) sidebar.classList.remove('open'); }));
        $$('[data-nav]').forEach(a => a.addEventListener('click', (e) => { const v = a.getAttribute('data-nav'); if (v) { e.preventDefault(); navigate(v, true); } }));
        window.addEventListener('popstate', () => { setView(viewFromPath()); chargerVue(viewFromPath()).catch(() => {}); });
        $('#adminLogoutBtn').addEventListener('click', () => { location.href = '/administration?demo=1'; });
        const rb = $('#refreshOverviewBtn'); if (rb) rb.addEventListener('click', () => loadOverview().catch(() => {}));
        const rv = $('#refreshVisitorsBtn'); if (rv) rv.addEventListener('click', () => loadOverview().catch(() => {}));
      }
      setView(viewFromPath());
      await loadOverview();
      return;
    }

    showGate('Vérification en cours', 'Contrôle de votre session et de vos autorisations…');
    if (!supabase) { showAdminLogin('Service d’authentification indisponible.'); return; }

    const session = await withTimeout(getSession(), 3500, null);
    if (!session || session === '__timeout__') { showAdminLogin(); return; }
    await verifyAndEnter();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
