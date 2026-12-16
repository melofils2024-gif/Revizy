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

  const CLE_PROFIL_ELEVE = 'revisy_profil_eleve';
  const THEME_KEY = 'revisy.theme';
  const PAYS_LIST = [
    ['BJ','Bénin'],['TG','Togo'],['CI',"Côte d'Ivoire"],['SN','Sénégal'],['CM','Cameroun'],['BF','Burkina Faso'],
    ['NE','Niger'],['ML','Mali'],['GN','Guinée'],['GA','Gabon'],['CG','Congo'],['CD','RD Congo'],['TD','Tchad'],
    ['CF','Centrafrique'],['MG','Madagascar'],['KM','Comores'],['FR','France'],['BE','Belgique'],['CH','Suisse'],
    ['CA','Canada'],['MA','Maroc'],['TN','Tunisie'],['DZ','Algérie'],['OTHER','Autre']
  ];

  function withTimeout(promise, ms, fallbackValue = '__timeout__') {
    let t;
    const timeout = new Promise(resolve => { t = setTimeout(() => resolve(fallbackValue), ms); });
    return Promise.race([Promise.resolve(promise).catch(() => fallbackValue), timeout]).finally(() => clearTimeout(t));
  }

  async function fetchWithTimeout(url, opts = {}, ms = 10000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try { return await fetch(url, Object.assign({}, opts, { signal: ctrl.signal })); }
    finally { clearTimeout(t); }
  }

  function lireProfilLocal() {
    try { const raw = localStorage.getItem(CLE_PROFIL_ELEVE); if (!raw) return null; const d = JSON.parse(raw); return d && typeof d === 'object' ? d : null; } catch (_) { return null; }
  }
  function ecrireProfilLocal(classe, serie, niveau, pays) {
    try { localStorage.setItem(CLE_PROFIL_ELEVE, JSON.stringify({ classe: classe || '', serie: (serie || '').toUpperCase(), niveau: niveau || '', pays: pays || '', ts: Date.now() })); } catch (_) {}
  }

  function themeEstSombre() { return document.body.classList.contains('theme-dark') || document.documentElement.classList.contains('theme-dark'); }
  function appliquerTheme(sombre) {
    document.body.classList.toggle('theme-dark', !!sombre);
    document.documentElement.classList.toggle('theme-dark', !!sombre);
    document.documentElement.style.colorScheme = sombre ? 'dark' : 'light';
    try { localStorage.setItem(THEME_KEY, sombre ? 'dark' : 'light'); } catch (_) {}
    const btn = $('#themeToggleBtn');
    if (btn) btn.textContent = sombre ? 'Désactiver' : 'Activer';
  }
  function initTheme() {
    let sombre = false;
    try { sombre = localStorage.getItem(THEME_KEY) === 'dark'; } catch (_) {}
    appliquerTheme(sombre);
  }

  function viewFromPath() {
    const p = location.pathname.replace(/\/+$/, '');
    const parts = p.split('/').filter(Boolean);
    if (parts[0] !== 'espace-client') return 'tableau-de-bord';
    return parts[1] || 'tableau-de-bord';
  }

  function setView(view) {
    const allowed = new Set(['tableau-de-bord', 'formations', 'progression', 'epreuves', 'profil', 'parametres', 'qcm', 'classement', 'deblocage']);
    if (!allowed.has(view)) view = 'tableau-de-bord';
    $$('.nav-item[data-view]').forEach(a => a.classList.toggle('active', a.dataset.view === view));
    $$('.view-section').forEach(sec => sec.style.display = sec.dataset.view === view ? '' : 'none');
    const titles = {
      'tableau-de-bord': ['Tableau de bord', 'Votre parcours de formation'],
      'formations': ['Mes cours', 'Tous vos cours selon votre classe et série'],
      'progression': ['Progression', 'État d’avancement par chapitre'],
      'epreuves': ['Épreuves', 'Sujets et corrigés avec tous les paramètres'],
      'profil': ['Profil', 'Informations de votre compte'],
      'parametres': ['Paramètres', 'Profil scolaire, affichage et préférences'],
      'qcm': ['QCM & Quiz', 'Exercices adaptés à votre classe et série'],
      'classement': ['Classement', 'Classement des apprenants'],
      'deblocage': ['Débloquer (MoMo)', 'Abonnements, chapitres et paramètres de paiement']
    };
    const t = titles[view] || titles['tableau-de-bord'];
    if ($('#pageTitle')) $('#pageTitle').textContent = t[0];
    if ($('#pageSubtitle')) $('#pageSubtitle').textContent = t[1];
    document.title = `${t[0]} — Espace Client | Revisy`;
  }

  function navigate(view, push = true) {
    const url = `/espace-client/${view === 'tableau-de-bord' ? 'tableau-de-bord' : view}`;
    if (push) history.pushState({ view }, '', url);
    setView(view);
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

  async function authHeaders() {
    const session = await getSession();
    return session ? { Authorization: `Bearer ${session.access_token}` } : {};
  }

  async function fetchJson(path, opts = {}, timeoutMs = 12000) {
    try {
      const headers = Object.assign({ 'Content-Type': 'application/json' }, await authHeaders(), opts.headers || {});
      const res = await fetchWithTimeout(`${API_BASE_URL}${path}`, Object.assign({}, opts, { headers }), timeoutMs);
      let data = null;
      try { data = await res.json(); } catch (_) {}
      return { ok: res.ok, status: res.status, data };
    } catch (_) { return { ok: false, status: 0, data: null }; }
  }

  async function loadProfile(session, meDejaCharge) {
    const user = session.user;
    let profile = null;
    // Profil Supabase et /auth/me sont indépendants : on les demande en
    // parallèle. Et si /auth/me a déjà été appelé par init(), on le réutilise
    // au lieu de refaire un aller-retour réseau.
    const [res, meReponse] = await Promise.all([
      withTimeout(
        supabase.from('profiles').select('id,email,name,role,niveau,classe,serie,pays,points').eq('id', user.id).maybeSingle(),
        5000, null
      ),
      meDejaCharge ? Promise.resolve(null) : withTimeout(fetchJson('/auth/me'), 5000, null)
    ]);
    if (res && res !== '__timeout__' && res.data) profile = res.data;
    const me = meDejaCharge || (meReponse && meReponse.data ? meReponse.data : null);
    if (me) profile = Object.assign({}, profile || {}, me);
    // merge local params fallback
    const local = lireProfilLocal();
    if (local) {
      if (!profile.classe && local.classe) profile.classe = local.classe;
      if (!profile.serie && local.serie) profile.serie = local.serie;
      if (!profile.pays && local.pays) profile.pays = local.pays;
      if (!profile.niveau && local.niveau) profile.niveau = local.niveau;
    }
    if (!profile.niveau) profile.niveau = profile.classe === '3ème' ? 'brevet' : 'bac';
    return { user, profile: profile || {} };
  }

  function normalizeExercise(raw, idx) {
    if (!raw || typeof raw !== 'object') return null;
    const type = raw.type === 'vf' ? 'vf' : 'qcm';
    let options = Array.isArray(raw.options) ? raw.options.map(x => String(x)) : [];
    if (type === 'vf' && options.length < 2) options = ['Vrai', 'Faux'];
    if (!options.length) return null;
    let correctIndex = -1;
    if (typeof raw.correctIndex === 'number') correctIndex = raw.correctIndex;
    else if (raw.correctOption != null) {
      const co = String(raw.correctOption).toLowerCase().trim();
      if (type === 'vf') correctIndex = (co === 'faux' || co === 'false' || co === 'b' || co === '1') ? 1 : 0;
      else if (/^[a-d]$/.test(co)) correctIndex = co.charCodeAt(0) - 97;
      else if (/^\d+$/.test(co)) correctIndex = parseInt(co, 10);
    }
    if (correctIndex < 0 || correctIndex >= options.length) correctIndex = 0;
    const question = raw.question || raw.enonce || raw.exercice_question || '';
    if (!question) return null;
    return {
      consigne: raw.consigne || raw.exercice_consigne || `Question ${idx + 1}`,
      question, type, options, correctIndex,
      explication: raw.explication || raw.exercice_explication || ''
    };
  }

  function collectChapterExercises(c) {
    const out = [];
    if (Array.isArray(c.exercices)) c.exercices.forEach((e, i) => { const n = normalizeExercise(e, i); if (n) out.push(n); });
    if (!out.length && c.exercice_question) {
      let opts = c.exercice_options;
      if (typeof opts === 'string') { try { opts = JSON.parse(opts); } catch (_) { opts = null; } }
      const single = normalizeExercise({ consigne: c.exercice_consigne, question: c.exercice_question, type: c.exercice_type, options: opts, correctOption: c.exercice_correct_option, explication: c.exercice_explication }, 0);
      if (single) out.push(single);
    }
    return out;
  }

  function normalizeChapters(rows) {
    const arr = Array.isArray(rows) ? rows : (rows && Array.isArray(rows.chapters) ? rows.chapters : []);
    return arr.map(c => {
      const obj = {
        id: c.id || c.chapter_id || '', slug: c.slug || '',
        title: c.title || c.nom || c.chapter_title || 'Chapitre',
        subject: c.subject || c.matiere || c.subject_name || 'Cours',
        niveau: c.niveau || c.niveau_code || c.level || '',
        classe: c.classe || '', serie: c.serie || c.serie_code || '',
        isFree: !!(c.isFree || c.is_free || c.gratuit),
        locked: !!(c.locked || c.verrouille),
        price: c.price || c.prix || 0, description: c.description || c.resume || '', exercices: []
      };
      obj.exercices = collectChapterExercises(Object.assign({}, c, obj));
      return obj;
    });
  }

  async function loadFormations(profile) {
    const params = new URLSearchParams();
    const niveau = profile.niveau || (profile.classe === '3ème' ? 'brevet' : 'bac') || 'bac';
    params.set('niveau', niveau);
    if (profile.pays) params.set('pays', profile.pays);
    if (profile.classe) params.set('classe', profile.classe);
    if (profile.serie) params.set('serie', profile.serie);
    let chapters = [];
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/chapters/student?${params.toString()}`, { headers: await authHeaders() }, 12000);
      const data = await res.json().catch(() => null);
      chapters = normalizeChapters(data);
    } catch (_) {}
    if (!chapters.length) {
      try {
        const res = await fetchWithTimeout(`${API_BASE_URL}/chapters/student?niveau=${encodeURIComponent(niveau)}`, { headers: await authHeaders() }, 12000);
        const data = await res.json().catch(() => null);
        chapters = normalizeChapters(data);
      } catch (_) {}
    }
    return chapters;
  }

  function groupBySubject(chapters) {
    const map = new Map();
    chapters.forEach(ch => {
      const key = ch.subject || 'Cours';
      if (!map.has(key)) map.set(key, { subject: key, niveau: ch.niveau || '', chapters: [] });
      map.get(key).chapters.push(ch);
    });
    return Array.from(map.values());
  }

  function chapterState(ch) {
    if (ch.locked) return { label: 'Verrouillé', cls: 'badge-warning' };
    if (ch.isFree) return { label: 'Gratuit', cls: 'badge-success' };
    return { label: 'Accessible', cls: 'badge-neutral' };
  }
  function badgeSpan(text, cls) { return `<span class="badge ${cls || 'badge-neutral'}">${esc(text)}</span>`; }

  function renderDashboardCours(groups, profile) {
    const el = $('#dashboardCoursList'); if (!el) return;
    if (!groups.length) { el.innerHTML = '<div class="card"><div class="card-body"><div class="empty-state"><div class="empty-title">Aucun cours trouvé</div><div>Les cours correspondant à votre classe/série apparaîtront ici dès qu’ils seront disponibles.</div></div></div></div>'; return; }
    const ctxLine = [profile.classe || (profile.niveau === 'brevet' ? '3ème' : 'Terminale'), profile.serie ? `Série ${profile.serie}` : '', profile.pays].filter(Boolean).join(' · ');
    el.innerHTML = groups.map(g => {
      const total = g.chapters.length; const accessible = g.chapters.filter(c => !c.locked).length; const pct = total ? Math.round((accessible / total) * 100) : 0;
      const chHtml = g.chapters.map(ch => { const st = chapterState(ch); const exCount = (ch.exercices || []).length; return `<div class="progress-item" style="align-items:flex-start;"><div style="flex:1;min-width:0;"><div style="font-weight:700;">${esc(ch.title)}</div><div class="meta">${esc([ch.niveau, ch.classe, ch.serie ? 'Série '+ch.serie : ''].filter(Boolean).join(' · ') || 'Chapitre')}</div></div><div class="ds-row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end;">${exCount ? `<span class="badge badge-info">${exCount} exo${exCount>1?'s':''}</span>` : ''}<span class="badge ${st.cls}">${st.label}</span></div></div>`; }).join('');
      return `<div class="card"><div class="card-header" style="align-items:flex-start;"><div><h3 class="card-title" style="margin:0;">${esc(g.subject)}</h3><div class="ds-muted" style="font-size:.9rem;margin-top:4px;">${esc(ctxLine || g.niveau || 'Votre programme')} · ${total} chapitre(s) · ${accessible} accessible(s)</div></div><span class="badge ${accessible===total ? 'badge-success' : (accessible>0?'badge-info':'badge-warning')}">${pct}% accès</span></div><div class="card-body"><div class="progress" style="margin-bottom:12px;"><div class="progress-bar" style="width:${pct}%"></div></div><div class="ds-stack" style="gap:8px;">${chHtml}</div></div></div>`;
    }).join('');
  }

  function renderFormationsLists(groups) {
    const render = (targetId) => {
      const el = $(targetId); if (!el) return;
      if (!groups.length) { el.innerHTML = '<div class="card"><div class="card-body"><div class="empty-state"><div class="empty-title">Aucun cours disponible</div><div>Les cours accessibles apparaîtront ici selon votre profil et vos paramètres (classe/série/pays).</div></div></div></div>'; return; }
      el.innerHTML = groups.map((g, i) => { const total = g.chapters.length; const unlocked = g.chapters.filter(c => !c.locked).length; const pct = total ? Math.round((unlocked / total) * 100) : 0; const stateLabel = unlocked === total ? 'Accessible' : (unlocked > 0 ? 'En cours d’accès' : 'Verrouillé'); const stateCls = unlocked === total ? 'badge-success' : (unlocked > 0 ? 'badge-info' : 'badge-warning'); return `<article class="card formation-card"><div class="card-body"><div class="cover ${i % 2 ? 'alt' : ''}">📘</div><h3 class="formation-title">${esc(g.subject)}</h3><p class="formation-desc">${esc(g.niveau ? `Niveau : ${g.niveau}` : 'Cours')} — ${total} chapitre(s).</p><div class="formation-meta"><span class="badge ${stateCls}">${stateLabel}</span><span class="badge badge-neutral">${total} chapitre(s)</span></div><div style="margin:10px 0 6px;font-size:.85rem;" class="ds-muted">Progression d’accès : ${pct}%</div><div class="progress"><div class="progress-bar" style="width:${pct}%"></div></div></div></article>`; }).join('');
    };
    render('#formationsPreview'); render('#formationsList');
  }

  function renderProgress(chapters) {
    const el = $('#progressList'); if (!el) return;
    if (!chapters.length) { el.innerHTML = '<div class="empty-state"><div class="empty-title">Aucune progression à afficher</div><div>Les chapitres apparaîtront ici lorsque des données seront disponibles.</div></div>'; return; }
    el.innerHTML = chapters.map(ch => { const st = chapterState(ch); return `<div class="progress-item"><div><div style="font-weight:700;">${esc(ch.title)}</div><div class="meta">${esc([ch.subject, ch.niveau, ch.classe, ch.serie].filter(Boolean).join(' · ') || 'Chapitre')}</div></div><div class="ds-row" style="justify-content:flex-end;"><span class="badge ${st.cls}">${st.label}</span></div></div>`; }).join('');
  }

  function renderDeblocage(chapters, profile) {
    const listEl = $('#deblocageChaptersList');
    const sel = $('#payChapSelect');
    const locked = (chapters || []).filter(c => c.locked);
    if (sel) {
      if (!locked.length) {
        sel.innerHTML = '<option value="">Aucun chapitre verrouillé (ou tout accessible)</option>';
      } else {
        sel.innerHTML = '<option value="">Sélectionne un chapitre à débloquer…</option>' + locked.map(ch => {
          const price = ch.price || (ch.niveau === 'brevet' ? 100 : 150);
          const label = `${ch.subject ? ch.subject + ' — ' : ''}${ch.title} (${price} FCFA)`;
          return `<option value="${esc(ch.id || ch.slug || '')}">${esc(label)}</option>`;
        }).join('');
      }
    }
    if (listEl) {
      if (!chapters || !chapters.length) {
        listEl.innerHTML = '<div class="ds-muted">Aucun chapitre disponible pour ces paramètres.</div>';
      } else {
        listEl.innerHTML = chapters.map(ch => {
          const st = chapterState(ch);
          const price = ch.price ? `${ch.price} FCFA` : (ch.locked ? (ch.niveau === 'brevet' ? '100 FCFA (indic.)' : '150 FCFA (indic.)') : '');
          return `<div class="progress-item"><div><div style="font-weight:700;">${esc(ch.title)}</div><div class="meta">${esc([ch.subject, ch.niveau, ch.classe, ch.serie ? 'Série '+ch.serie : ''].filter(Boolean).join(' · ') || 'Chapitre')}</div></div><div class="ds-row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end;">${price ? `<span class="badge badge-neutral">${esc(price)}</span>` : ''}<span class="badge ${st.cls}">${st.label}</span></div></div>`;
        }).join('');
      }
    }
    const subFormule = $('#paySubFormule');
    if (subFormule && profile && profile.niveau) subFormule.value = profile.niveau === 'brevet' ? 'brevet' : 'bac';
  }

  function renderProfile(profile, user) {
    const el = $('#profileInfo'); if (!el) return;
    const fields = [
      ['Nom', profile.name || (user && (user.user_metadata?.name || user.user_metadata?.full_name)) || '—'],
      ['Email', profile.email || (user && user.email) || '—'],
      ['Rôle', 'Apprenant'],
      ['Pays', profile.pays || '—'],
      ['Niveau', profile.niveau || '—'],
      ['Classe', profile.classe || '—'],
      ['Série', profile.serie || '—'],
      ['Points', (profile.points != null && profile.points !== '') ? String(profile.points) : '—']
    ];
    el.innerHTML = fields.map(([k, v]) => `<div class="profile-field"><div class="label">${esc(k)}</div><div class="value">${esc(v)}</div></div>`).join('');
  }

  // ── Epreuves (avec tous les paramètres) ──
  // Les options des menus ne dépendent pas du filtre courant : elles
  // viennent de tout le catalogue, plus les matières du programme.
  const TAILLE_PAGE_EPREUVES = 24;
  const CLASSES_EPREUVES = ['3e', 'Tle'];
  const SERIES_EPREUVES = ['A', 'B', 'C', 'D', 'G'];

  let facettesEpreuves = null;
  let promesseFacettesEpreuves = null;
  function chargerFacettesEpreuves() {
    if (facettesEpreuves) return Promise.resolve(facettesEpreuves);
    if (promesseFacettesEpreuves) return promesseFacettesEpreuves;
    promesseFacettesEpreuves = (async () => {
      let resultat = { matieres: [], annees: [], classes: [], series: [] };
      try {
        const res = await fetchWithTimeout(`${API_BASE_URL}/epreuves?page=1&limite=1`, { headers: await authHeaders() }, 12000);
        const data = await res.json().catch(() => null);
        if (data && data.success) {
          resultat = {
            matieres: Array.isArray(data.matieres) ? data.matieres : [],
            annees: Array.isArray(data.annees) ? data.annees : [],
            classes: Array.isArray(data.classes) ? data.classes : [],
            series: Array.isArray(data.series) ? data.series : []
          };
          facettesEpreuves = resultat;
        }
      } catch (_) {}
      promesseFacettesEpreuves = null;
      return resultat;
    })();
    return promesseFacettesEpreuves;
  }

  // Uniquement les matières réellement présentes dans le catalogue :
  // chaque option du menu renvoie au moins une épreuve.
  function listeMatieresEpreuves() {
    const liste = ((facettesEpreuves && facettesEpreuves.matieres) || [])
      .map(m => String(m || '').trim()).filter(Boolean);
    return Array.from(new Set(liste)).sort((a, b) => a.localeCompare(b, 'fr'));
  }

  function listeAnneesEpreuves() {
    const annees = [];
    const actuelle = new Date().getFullYear();
    for (let an = actuelle; an >= 2000; an--) annees.push(String(an));
    return annees;
  }

  function listeClassesEpreuves() {
    const liste = new Set(CLASSES_EPREUVES);
    ((facettesEpreuves && facettesEpreuves.classes) || []).forEach(c => { if (c) liste.add(String(c)); });
    return Array.from(liste);
  }

  function listeSeriesEpreuves() {
    const liste = new Set(SERIES_EPREUVES);
    ((facettesEpreuves && facettesEpreuves.series) || []).forEach(x => { if (x) liste.add(String(x)); });
    return Array.from(liste);
  }

  function fillSelectOptions(selectIdOrEl, values, placeholder) {
    const sel = typeof selectIdOrEl === 'string' ? $(selectIdOrEl.startsWith('#') ? selectIdOrEl : `#${selectIdOrEl}`) : selectIdOrEl;
    if (!sel) return;
    const current = sel.value;
    const vals = (values || []).filter(v => v !== null && v !== undefined && v !== '');
    sel.innerHTML = [`<option value="">${esc(placeholder)}</option>`].concat(vals.map(v => `<option value="${esc(String(v))}">${esc(String(v))}</option>`)).join('');
    if (current && vals.map(String).includes(String(current))) sel.value = current;
  }

  async function loadEpreuves(profile, overrides = {}, page = 1, limite = TAILLE_PAGE_EPREUVES) {
    const params = new URLSearchParams();
    // Pas de filtre implicite du profil : par défaut on parcourt tout le
    // catalogue, et la recherche (q) porte sur toutes ses épreuves côté serveur.
    const pays = overrides.pays ?? '';
    const niveau = overrides.niveau ?? '';
    const classe = overrides.classe ?? '';
    const serie = overrides.serie ?? '';
    const matiere = overrides.matiere ?? '';
    const type = overrides.type ?? '';
    const annee = overrides.annee ?? '';
    const q = String(overrides.q ?? '').trim();
    if (pays) params.set('pays', pays);
    if (niveau) params.set('niveau', niveau);
    if (classe) params.set('classe', classe);
    if (serie) params.set('serie', serie);
    if (matiere) params.set('matiere', matiere);
    if (type) params.set('type', type);
    if (annee) params.set('annee', annee);
    if (q) params.set('q', q);
    params.set('page', String(Math.max(1, Number(page) || 1)));
    params.set('limite', String(limite));
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/epreuves?${params.toString()}`, { headers: await authHeaders() }, 12000);
      const data = await res.json().catch(() => null);
      if (data && data.success) return data;
    } catch (_) {}
    try {
      const p2 = new URLSearchParams(); if (q) p2.set('q', q);
      p2.set('page', String(Math.max(1, Number(page) || 1))); p2.set('limite', String(limite));
      const res = await fetchWithTimeout(`${API_BASE_URL}/epreuves?${p2.toString()}`, { headers: await authHeaders() }, 12000);
      const data = await res.json().catch(() => null);
      if (data && data.success) return data;
    } catch (_) {}
    return { success: false, epreuves: [], matieres: [], annees: [], series: [], classes: [] };
  }

  // Télécharge une épreuve type (document original) avec le jeton de session.
  // Le serveur exige un élève connecté : un simple lien <a href> n'envoie
  // pas l'en-tête Authorization et reçoit 401.
  async function telechargerFichierType(nomFichier) {
    const nom = String(nomFichier || '');
    if (!nom) return;
    try {
      const res = await fetchWithTimeout(`${API_BASE_URL}/epreuves-types/${encodeURIComponent(nom)}`, { headers: await authHeaders() }, 20000);
      if (res.status === 401) { alert('Connexion requise pour télécharger cette épreuve.'); return; }
      if (!res.ok) { alert('Téléchargement impossible : ' + nom); return; }
      const blob = await res.blob();
      if (!blob.size) { alert('Fichier vide ou indisponible'); return; }
      const url = URL.createObjectURL(blob);
      const lien = document.createElement('a');
      lien.href = url;
      lien.download = nom;
      lien.style.display = 'none';
      document.body.appendChild(lien);
      lien.click();
      setTimeout(() => { try { lien.remove(); URL.revokeObjectURL(url); } catch (_) {} }, 30000);
    } catch (_) {
      alert('Téléchargement impossible : ' + nom);
    }
  }

  function renderEpreuvesList(targetId, epreuves, metaId, total) {
    const el = $(targetId); if (!el) return;
    const list = Array.isArray(epreuves) ? epreuves : [];
    const totalAffiche = Number.isFinite(Number(total)) && Number(total) >= 0 ? Number(total) : list.length;
    if (metaId && $(metaId)) $(metaId).textContent = `${totalAffiche} épreuve(s)`;
    if (!list.length) { el.innerHTML = '<div class="ds-muted">Aucune épreuve trouvée pour ces paramètres. Utilisez « Réinitialiser » pour effacer les filtres.</div>'; return; }
    el.innerHTML = list.map(e => {
      const isCorrige = e.type === 'corrige';
      const accessible = e.accessible === true || e.is_free === true || e.gratuit === true || (e.locked === false && e.locked !== undefined);
      const locked = isCorrige && !accessible;
      const typeBadge = isCorrige ? badgeSpan('Corrigé', 'badge-info') : badgeSpan('Sujet', 'badge-success');
      const lockBadge = locked ? badgeSpan('Accès requis', 'badge-warning') : (accessible ? badgeSpan('Accessible', 'badge-success') : '');
      const meta = [e.matiere, e.pays, e.niveau, e.classe, e.serie ? 'Série '+e.serie : '', e.annee].filter(Boolean).join(' · ');
      const formats = Array.isArray(e.formats) ? e.formats : [];
      const formatDirect = e.telechargementDirect || String(e.id || '').startsWith('type:')
        ? (formats.find(f => f && (f.format === 'pdf' || /\.pdf$/i.test(f.nom || ''))) || formats[0] || null)
        : null;
      let action = '';
      if (formatDirect && formatDirect.nom) {
        action = `<button type="button" class="btn btn-secondary" data-dl-type="${esc(formatDirect.nom)}">Ouvrir / Télécharger</button>`;
      } else {
        const dlUrl = e.id ? `${API_BASE_URL}/epreuves/${encodeURIComponent(e.id)}/telecharger` : (e.fichier_url && /^https?:/i.test(e.fichier_url) ? e.fichier_url : '');
        action = dlUrl && !locked ? `<a class="btn btn-secondary" href="${esc(dlUrl)}" target="_blank" rel="noopener">Ouvrir / Télécharger</a>` : (locked ? `<span class="ds-muted" style="font-size:.9rem;">Corrigé disponible après déblocage.</span>` : '');
      }
      return `<div class="card"><div class="card-body" style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start;"><div style="flex:1;min-width:220px;"><div class="ds-row" style="gap:6px;flex-wrap:wrap;margin-bottom:6px;">${typeBadge}${lockBadge}</div><div style="font-weight:700;font-size:1rem;">${esc(e.titre || 'Épreuve')}</div><div class="ds-muted" style="font-size:.9rem;margin-top:4px;">${esc(meta || '—')}</div>${e.description ? `<div style="margin-top:6px;font-size:.9rem;">${esc(e.description)}</div>` : ''}</div><div class="ds-row" style="gap:8px;align-items:center;">${action}</div></div></div>`;
    }).join('');
    el.querySelectorAll('[data-dl-type]').forEach(btn => {
      btn.onclick = () => telechargerFichierType(btn.getAttribute('data-dl-type'));
    });
  }

  async function setupEpreuvesUI(profile, data, prefix = '') {
    const p = prefix;
    const ids = {
      search: `#epSearch${p}`, pays: `#epPays${p}`, niveau: `#epNiveau${p}`, classe: `#epClasse${p}`,
      matiere: `#epMatiere${p}`, type: `#epType${p}`, annee: `#epAnnee${p}`, serie: `#epSerie${p}`,
      apply: `#epApplyBtn${p}`, reset: `#epResetBtn${p}`, more: `#epMoreBtn${p}`, meta: `#epMeta${p}`, list: p ? '#epreuvesPageList' : '#dashboardEpreuvesList'
    };
    if (!$(ids.list)) return;

    // Menus complets : toutes les matières, toutes les années (2000 à
    // aujourd'hui), toutes les classes et séries, quel que soit le filtre.
    await chargerFacettesEpreuves();
    fillSelectOptions(ids.matiere, listeMatieresEpreuves(), 'Toutes les matières');
    fillSelectOptions(ids.annee, listeAnneesEpreuves(), 'Toutes');
    fillSelectOptions(ids.serie, listeSeriesEpreuves(), 'Toutes');
    fillSelectOptions(ids.classe, listeClassesEpreuves(), 'Toutes');
    // pays options
    const paysSel = $(ids.pays);
    if (paysSel) {
      const vals = [['', 'Mon pays / Tous']].concat(PAYS_LIST.map(([c,n]) => [c, `${n} (${c})`]));
      const cur = paysSel.value;
      paysSel.innerHTML = vals.map(([v,l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
      if (cur) paysSel.value = cur;
    }

    const cacheKey = p || 'dash';
    if (!window.__epreuvesCache) window.__epreuvesCache = {};
    window.__epreuvesCache[cacheKey] = data.epreuves || [];
    const etatPage = {
      page: Math.max(1, Number(data.page) || 1),
      pages: Math.max(1, Number(data.pages) || 1),
      total: Number.isFinite(Number(data.total)) ? Number(data.total) : (data.epreuves || []).length
    };
    let filtresCourants = null;

    const majBoutonPlus = () => {
      const bouton = $(ids.more);
      if (!bouton) return;
      bouton.style.display = etatPage.page < etatPage.pages ? '' : 'none';
    };
    renderEpreuvesList(ids.list, data.epreuves || [], ids.meta, etatPage.total);
    majBoutonPlus();

    const lireFiltres = () => ({
      pays: $(ids.pays) ? $(ids.pays).value : '',
      niveau: $(ids.niveau) ? $(ids.niveau).value : '',
      classe: $(ids.classe) ? $(ids.classe).value : '',
      serie: $(ids.serie) ? $(ids.serie).value : '',
      matiere: $(ids.matiere) ? $(ids.matiere).value : '',
      type: $(ids.type) ? $(ids.type).value : '',
      annee: $(ids.annee) ? $(ids.annee).value : '',
      q: $(ids.search) ? $(ids.search).value.trim() : ''
    });

    const apply = async (pageDemandee = 1, overridesFournis = null) => {
      const overrides = overridesFournis || lireFiltres();
      if (pageDemandee <= 1) filtresCourants = overrides;
      if ($(ids.list)) $(ids.list).innerHTML = '<div class="ds-muted">Chargement des épreuves…</div>';
      const fresh = await loadEpreuves(profile, overrides, pageDemandee, TAILLE_PAGE_EPREUVES);
      const nouvelles = Array.isArray(fresh.epreuves) ? fresh.epreuves : [];
      if (pageDemandee <= 1) {
        window.__epreuvesCache[cacheKey] = nouvelles.slice();
      } else {
        if (!window.__epreuvesCache[cacheKey]) window.__epreuvesCache[cacheKey] = [];
        const connus = new Set(window.__epreuvesCache[cacheKey].map(e => e.id));
        nouvelles.forEach(e => { if (!connus.has(e.id)) { connus.add(e.id); window.__epreuvesCache[cacheKey].push(e); } });
      }
      etatPage.page = Math.max(1, Number(fresh.page) || pageDemandee);
      etatPage.pages = Math.max(1, Number(fresh.pages) || 1);
      etatPage.total = Number.isFinite(Number(fresh.total)) ? Number(fresh.total) : window.__epreuvesCache[cacheKey].length;
      renderEpreuvesList(ids.list, window.__epreuvesCache[cacheKey], ids.meta, etatPage.total);
      majBoutonPlus();
    };
    const reset = async () => {
      if ($(ids.search)) $(ids.search).value = '';
      ['pays','matiere','type','annee','niveau','classe','serie'].forEach(k => { if ($(ids[k])) $(ids[k]).value = ''; });
      await apply(1);
    };
    if ($(ids.apply)) $(ids.apply).onclick = () => apply(1);
    if ($(ids.more)) $(ids.more).onclick = () => apply(etatPage.page + 1, filtresCourants || undefined);
    if ($(ids.reset)) $(ids.reset).onclick = reset;
    if ($(ids.search)) {
      // Recherche serveur sur tout le catalogue (pas seulement la page affichée).
      let minuteurRecherche = null;
      $(ids.search).oninput = () => {
        if (minuteurRecherche) clearTimeout(minuteurRecherche);
        minuteurRecherche = setTimeout(() => { minuteurRecherche = null; apply(1); }, 350);
      };
      $(ids.search).onkeydown = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (minuteurRecherche) clearTimeout(minuteurRecherche); apply(1); }
      };
    }
  }

  // ── Exercices dashboard ──
  function renderExerciseCard(ex, idx, groupKey) {
    const qid = `ex_${groupKey}_${idx}`;
    const optsHtml = ex.options.map((opt, oi) => `<label style="display:flex;gap:8px;align-items:flex-start;padding:6px 8px;border:1px solid var(--ds-border,#e5e7eb);border-radius:8px;cursor:pointer;"><input type="radio" name="${qid}" value="${oi}" style="margin-top:3px;"><span>${esc(opt)}</span></label>`).join('');
    return `<div class="exercise-item" data-correct="${ex.correctIndex}" data-exp="${esc(ex.explication || '')}" style="padding:10px 0;border-bottom:1px solid #eef2f7;">
      <div style="font-weight:600;margin-bottom:4px;">${esc(ex.consigne || ('Question ' + (idx+1)))} ${ex.type === 'vf' ? badgeSpan('Vrai/Faux','badge-neutral') : badgeSpan('QCM','badge-info')}</div>
      <div style="margin-bottom:8px;">${esc(ex.question)}</div>
      <div class="ds-stack" style="gap:6px;margin-bottom:8px;">${optsHtml}</div>
      <div class="ds-row" style="gap:8px;flex-wrap:wrap;"><button class="btn btn-secondary ex-check-btn" type="button">Vérifier</button><span class="ex-feedback ds-muted" style="font-size:.9rem;"></span></div>
      <div class="ex-exp ds-muted" style="display:none;margin-top:6px;font-size:.9rem;"></div>
    </div>`;
  }
  function bindExerciseChecks(container) {
    $$('.ex-check-btn', container).forEach(btn => {
      btn.onclick = () => {
        const item = btn.closest('.exercise-item'); if (!item) return;
        const correct = parseInt(item.getAttribute('data-correct') || '0', 10);
        const exp = item.getAttribute('data-exp') || '';
        const chosen = item.querySelector('input[type="radio"]:checked');
        const fb = item.querySelector('.ex-feedback'); const expEl = item.querySelector('.ex-exp');
        if (!chosen) { if (fb) { fb.textContent = 'Choisissez une réponse.'; fb.style.color = '#b45309'; } return; }
        const ok = parseInt(chosen.value, 10) === correct;
        if (fb) { fb.textContent = ok ? 'Bonne réponse.' : 'Réponse incorrecte.'; fb.style.color = ok ? '#15803d' : '#b91c1c'; }
        if (expEl) { expEl.style.display = exp ? '' : 'none'; expEl.textContent = exp ? `Explication : ${exp}` : ''; }
      };
    });
  }

  function renderDashboardExercices(groups, profile) {
    const el = $('#dashboardExercicesList'); if (!el) return;
    if (!groups.length) { el.innerHTML = '<div class="card"><div class="card-body"><div class="empty-state"><div class="empty-title">Aucun exercice disponible</div><div>Les exercices apparaîtront ici en lien avec vos cours.</div></div></div></div>'; return; }
    el.innerHTML = groups.map((g, gi) => {
      const allEx = []; g.chapters.forEach(ch => (ch.exercices || []).forEach(ex => allEx.push({ ex, chapter: ch })));
      const initial = allEx.slice(0, 10); const rest = Math.max(0, allEx.length - initial.length);
      const listHtml = initial.length ? initial.map((item, idx) => `<div><div class="ds-muted" style="font-size:.8rem;margin-bottom:2px;">Chapitre : ${esc(item.chapter.title)}</div>${renderExerciseCard(item.ex, idx, `${gi}_${idx}`)}</div>`).join('') : `<div class="ds-muted">Aucun exercice préchargé pour ce cours. Chargez des exercices concrets par chapitre ci-dessous.</div>`;
      const chapterBtns = g.chapters.slice(0, 10).map((ch, ci) => `<button class="btn btn-secondary load-ex-btn" data-gi="${gi}" data-ci="${ci}" type="button">Exercices : ${esc(ch.title.length>26?ch.title.slice(0,26)+'…':ch.title)}</button>`).join('');
      return `<div class="card"><div class="card-header"><div><h3 class="card-title" style="margin:0;">${esc(g.subject)}</h3><div class="ds-muted" style="font-size:.9rem;margin-top:4px;">QCM, Vrai/Faux et exercices pratiques (${allEx.length} préchargé(s)).</div></div></div><div class="card-body"><div class="ex-list ds-stack" style="gap:4px;">${listHtml}${rest ? `<div class="ds-muted" style="font-size:.9rem;">+ ${rest} autre(s) exercice(s) dans les chapitres.</div>` : ''}</div><div style="margin-top:12px;"><div class="ds-muted" style="font-size:.9rem;margin-bottom:8px;">Charger plus d’exercices par chapitre :</div><div class="ds-row" style="gap:8px;flex-wrap:wrap;">${chapterBtns || '<span class="ds-muted">Aucun chapitre.</span>'}</div><div class="ex-load-status ds-muted" style="margin-top:8px;font-size:.9rem;"></div></div></div></div>`;
    }).join('');
    bindExerciseChecks(el);
    $$('.load-ex-btn', el).forEach(btn => {
      btn.onclick = async () => {
        const gi = parseInt(btn.getAttribute('data-gi'), 10); const ci = parseInt(btn.getAttribute('data-ci'), 10);
        const g = groups[gi]; if (!g) return; const ch = g.chapters[ci]; if (!ch) return;
        const card = btn.closest('.card'); const status = card ? card.querySelector('.ex-load-status') : null; const listEl = card ? card.querySelector('.ex-list') : null;
        btn.disabled = true; if (status) status.textContent = 'Chargement des exercices…';
        try {
          const body = { chapterId: ch.id || ch.slug || '', chapterTitle: ch.title, subjectName: g.subject, niveau: ch.niveau || profile.niveau || 'bac', serie: ch.serie || profile.serie || '', count: 10 };
          const r = await fetchJson('/ai/chapter-exercises', { method: 'POST', body: JSON.stringify(body) });
          const exercices = r && r.data && Array.isArray(r.data.exercices) ? r.data.exercices.map((e,i)=>normalizeExercise(e,i)).filter(Boolean) : [];
          if (exercices.length && listEl) {
            listEl.insertAdjacentHTML('beforeend', exercices.map((ex, idx) => `<div><div class="ds-muted" style="font-size:.8rem;margin-bottom:2px;">Chapitre : ${esc(ch.title)}</div>${renderExerciseCard(ex, 200+idx, `${gi}_${ci}_${idx}`)}</div>`).join(''));
            bindExerciseChecks(listEl);
            if (status) status.textContent = `${exercices.length} exercice(s) ajouté(s).`;
          } else {
            const reason = (r && r.data && (r.data.raison || r.data.error)) || (r && r.status === 401 ? 'Connexion requise pour charger de nouveaux exercices.' : 'Aucun exercice supplémentaire disponible pour le moment.');
            if (status) status.textContent = String(reason);
          }
        } catch (_) { if (status) status.textContent = 'Impossible de charger les exercices pour le moment.'; }
        finally { btn.disabled = false; }
      };
    });
  }

  // ── Quiz bank (QCM & Quiz view) ──
  function populateQuizSubjects(profile, chapters) {
    const sel = $('#quizSubject'); if (!sel) return;
    const fromCh = Array.from(new Set((chapters || []).map(c => c.subject).filter(Boolean)));
    const base = ['Mathématiques','Physique-Chimie','SVT','Histoire-Géographie','Français & Littérature','Anglais'];
    const classe = profile.classe || '';
    const serie = (profile.serie || '').toUpperCase();
    if (!classe || classe === '3ème' || (classe === 'Terminale' && (serie === 'A' || serie === 'B'))) { base.push('Espagnol','Allemand'); }
    if (classe && classe !== '3ème') { if (classe === 'Terminale') base.push('Philosophie'); if (serie === 'B' || serie === 'G') base.push('Économie'); if (serie === 'G') base.push('Comptabilité'); }
    const all = Array.from(new Set(base.concat(fromCh))).filter(Boolean);
    const prev = sel.value;
    sel.innerHTML = all.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if (prev && all.includes(prev)) sel.value = prev;
  }

  function renderQuizList(questions) {
    const el = $('#quizList'); if (!el) return;
    if (!questions || !questions.length) { el.innerHTML = '<div class="ds-muted">Aucun exercice à afficher.</div>'; return; }
    el.innerHTML = questions.map((q, idx) => renderExerciseCard(q, idx, `qb_${idx}`)).join('');
    bindExerciseChecks(el);
  }

  async function loadQuizBank(profile, force = false) {
    const status = $('#quizStatus'); const subject = ($('#quizSubject') && $('#quizSubject').value) || 'Mathématiques';
    const count = parseInt((($('#quizCount') && $('#quizCount').value) || '20'), 10) || 20;
    const classe = profile.classe || ''; const serie = profile.serie || ''; const niveau = profile.niveau || (classe === '3ème' ? 'brevet' : 'bac'); const pays = profile.pays || '';
    if (!classe) { if (status) status.textContent = '⚠️ Renseignez d’abord votre classe/série dans Paramètres pour des exercices adaptés.'; return; }
    if (status) status.textContent = 'Préparation de vos exercices…';
    const btn = $('#quizLoadBtn'); const btn2 = $('#quizRefreshBtn'); if (btn) btn.disabled = true; if (btn2) btn2.disabled = true;
    try {
      const body = { subjectName: subject, niveau, classe, serie, count, force, pays };
      // La banque est générée par lots de 100 (jusqu'à 5 appels au modèle pour
      // 500 questions) : le délai client doit couvrir toute la génération.
      const r = await fetchJson('/ai/quiz-bank', { method: 'POST', body: JSON.stringify(body) }, 600000);
      const questions = r && r.data && Array.isArray(r.data.questions) ? r.data.questions.map((e,i)=>normalizeExercise(e,i)).filter(Boolean) : [];
      if (questions.length) {
        renderQuizList(questions);
        if (status) status.textContent = `${questions.length} question(s) pour ${subject} — ${classe}${serie ? ' série '+serie : ''}${r.data && r.data.cached ? ' (banque existante).' : '.'}`;
      } else {
        renderQuizList([]);
        const msg = (r && r.data && (r.data.error || r.data.code === 'AUTH_REQUIRED' && 'Connectez-vous pour préparer une nouvelle série d’exercices.')) || 'Préparation impossible pour le moment. Réessayez plus tard.';
        if (status) status.textContent = String(msg);
      }
    } catch (_) {
      renderQuizList([]);
      if (status) status.textContent = 'Impossible de préparer les exercices pour le moment.';
    } finally { if (btn) btn.disabled = false; if (btn2) btn2.disabled = false; }
  }

  // ── Leaderboard ──
  async function loadLeaderboard() {
    const el = $('#leaderboardContent'); if (!el) return;
    el.innerHTML = '<div class="ds-muted">Chargement du classement…</div>';
    if (DEMO) {
      const demo = [ {name:'Amina K.', xp:420}, {name:'Yao D.', xp:380}, {name:'Koffi M.', xp:350}, {name:'Sara L.', xp:310}, {name:'Moussa B.', xp:290} ];
      el.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Rang</th><th>Apprenant</th><th>Points (XP)</th></tr></thead><tbody>${demo.map((r,i)=>`<tr><td>${i+1}</td><td><strong>${esc(r.name)}</strong></td><td>${r.xp} XP</td></tr>`).join('')}</tbody></table></div><div class="ds-muted" style="margin-top:8px;font-size:.85rem;">Aperçu illustratif.</div>`;
      return;
    }
    try {
      if (!supabase) { el.innerHTML = '<div class="ds-muted">Classement indisponible (service non configuré).</div>'; return; }
      let data = null, error = null;
      try { const res = await supabase.rpc('get_leaderboard', { p_limit: 20 }); data = res.data; error = res.error; } catch (e) { error = e; }
      if (error || !Array.isArray(data)) {
        // fallback: try profiles ordered by points
        try { const r = await supabase.from('profiles').select('name,points,role').eq('role','client').order('points', { ascending: false, nullsFirst: false }).limit(20); if (!r.error && Array.isArray(r.data)) data = r.data; } catch (_) {}
      }
      const rows = (Array.isArray(data) ? data : []).map((r, i) => ({ rank: i+1, name: r.name || r.nom || 'Apprenant', xp: r.points ?? r.xp ?? r.total_points ?? 0 })).filter(r => r.xp != null);
      if (!rows.length) { el.innerHTML = '<div class="ds-muted">Le classement apparaîtra dès que des points seront enregistrés.</div>'; return; }
      el.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr><th>Rang</th><th>Apprenant</th><th>Points (XP)</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r.rank}</td><td><strong>${esc(r.name)}</strong></td><td>${esc(String(r.xp))} XP</td></tr>`).join('')}</tbody></table></div>`;
    } catch (_) {
      el.innerHTML = '<div class="ds-muted">Classement indisponible pour le moment.</div>';
    }
  }

  // ── Settings (profil params) ──
  function setupSettings(profile) {
    const paysSel = $('#setPays');
    if (paysSel) {
      paysSel.innerHTML = PAYS_LIST.map(([c,n]) => `<option value="${esc(c)}">${esc(n)} (${esc(c)})</option>`).join('');
      if (profile.pays) paysSel.value = profile.pays; else paysSel.value = 'BJ';
    }
    if ($('#setClasse')) $('#setClasse').value = profile.classe || (profile.niveau === 'brevet' ? '3ème' : 'Terminale');
    if ($('#setSerie')) $('#setSerie').value = profile.serie || 'C';
    const toggleSerie = () => { const cl = $('#setClasse') ? $('#setClasse').value : ''; if ($('#setSerieWrap')) $('#setSerieWrap').style.display = (cl === '3ème') ? 'none' : ''; };
    if ($('#setClasse')) $('#setClasse').onchange = toggleSerie;
    toggleSerie();

    const msgEl = $('#settingsProfileMsg');
    const showSetMsg = (text, type='info') => { if (!msgEl) return; msgEl.style.display = text ? '' : 'none'; msgEl.className = `alert alert-${type}`; msgEl.textContent = text || ''; };

    if ($('#saveProfileParamsBtn')) $('#saveProfileParamsBtn').onclick = async () => {
      const pays = $('#setPays') ? $('#setPays').value : (profile.pays || 'BJ');
      const classe = $('#setClasse') ? $('#setClasse').value : 'Terminale';
      const serie = classe === '3ème' ? '' : (($('#setSerie') && $('#setSerie').value) || 'C');
      const niveau = classe === '3ème' ? 'brevet' : 'bac';
      const btn = $('#saveProfileParamsBtn'); btn.disabled = true; btn.textContent = 'Enregistrement…'; showSetMsg('', 'info');
      let saved = 'local';
      try {
        const session = await getSession();
        if (session && supabase) {
          let { error } = await supabase.from('profiles').update({ classe, serie: serie || null, niveau, pays }).eq('id', session.user.id);
          if (error && /column|schema|pays|classe|serie/i.test(String(error.message || error))) {
            const r2 = await supabase.from('profiles').update({ niveau }).eq('id', session.user.id);
            if (!r2.error) { saved = 'local'; } else { error = r2.error; }
          } else if (!error) { saved = 'base'; }
          if (error && saved !== 'local') throw error;
        }
      } catch (_) { saved = 'local'; }
      ecrireProfilLocal(classe, serie, niveau, pays);
      // update in-memory profile and refresh dependent UI
      profile.pays = pays; profile.classe = classe; profile.serie = serie; profile.niveau = niveau;
      if ($('#welcomeMeta')) $('#welcomeMeta').textContent = [profile.classe || profile.niveau, profile.serie ? `Série ${profile.serie}` : '', profile.pays].filter(Boolean).join(' · ') || 'Espace personnel d’apprentissage';
      renderProfile(profile, window.__currentUser || {});
      if (saved === 'base') showSetMsg('Paramètres enregistrés et synchronisés avec votre compte.', 'success');
      else showSetMsg('Paramètres enregistrés sur cet appareil (synchronisation compte indisponible ou partielle).', 'info');
      // reload courses/epreuves/exercises with new params
      try { await reloadLearningData(profile); } catch (_) {}
      btn.disabled = false; btn.textContent = 'Enregistrer mes paramètres';
    };

    if ($('#themeToggleBtn')) $('#themeToggleBtn').onclick = () => appliquerTheme(!themeEstSombre());
    if ($('#refreshLeaderboardBtn')) $('#refreshLeaderboardBtn').onclick = () => loadLeaderboard();
  }

  async function reloadLearningData(profile) {
    const [chapters, epreuvesData] = await Promise.all([
      withTimeout(loadFormations(profile), 12000, []),
      withTimeout(loadEpreuves(profile), 12000, { success:false, epreuves:[], matieres:[], annees:[], series:[], classes:[] })
    ]);
    const safeChapters = Array.isArray(chapters) ? chapters : [];
    const groups = groupBySubject(safeChapters);
    const totalCh = safeChapters.length; const accessible = safeChapters.filter(c => !c.locked).length; const pct = totalCh ? Math.round((accessible / totalCh) * 100) : 0;
    if ($('#statFollowed')) $('#statFollowed').textContent = String(groups.length);
    if ($('#statCompleted')) $('#statCompleted').textContent = String(accessible);
    if ($('#statCompletedMeta')) $('#statCompletedMeta').textContent = totalCh ? `Sur ${totalCh} chapitres au total` : 'Donnée non disponible';
    if ($('#statProgress')) $('#statProgress').textContent = totalCh ? `${pct}%` : '—';
    if ($('#statLastScore')) $('#statLastScore').textContent = '—';
    renderDashboardCours(groups, profile);
    renderFormationsLists(groups);
    renderProgress(safeChapters);
    renderDeblocage(safeChapters, profile);
    setupEpreuvesUI(profile, epreuvesData || {}, '');
    setupEpreuvesUI(profile, epreuvesData || {}, 'Page');
    renderDashboardExercices(groups, profile);
    populateQuizSubjects(profile, safeChapters);
    window.__groups = groups; window.__chapters = safeChapters;
  }

  function applyDemo() {
    const user = { id: 'demo', email: 'apprenant@demo.revisy', user_metadata: { name: 'Amina K.' } };
    const profile = { name: 'Amina K.', email: 'apprenant@demo.revisy', role: 'client', niveau: 'bac', classe: 'Terminale', serie: 'D', pays: 'BJ', points: 420 };
    window.__currentUser = user;
    const mkEx = (q, opts, ci, type='qcm', exp='') => ({ consigne: type==='vf'?'Vrai/Faux':'QCM', question:q, type, options:opts, correctIndex:ci, explication:exp });
    const chapters = [
      { id:'m1', slug:'math-fonctions', title:'Fonctions et limites', subject:'Mathématiques', niveau:'bac', classe:'Terminale', serie:'D', isFree:true, locked:false, exercices:[mkEx('La limite de (1/x) quand x→+∞ est :',['0','1','+∞','-∞'],0,'qcm','1/x tend vers 0.'), mkEx('Une fonction continue sur [a,b] admet un maximum.',['Vrai','Faux'],0,'vf','Théorème des valeurs extrêmes.')]},
      { id:'m2', slug:'math-suites', title:'Suites numériques', subject:'Mathématiques', niveau:'bac', classe:'Terminale', serie:'D', isFree:false, locked:false, exercices:[mkEx('Une suite arithmétique de raison r vérifie :',['u_{n+1}=u_n+r','u_{n+1}=u_n*r','u_{n+1}=r-u_n','u_{n+1}=u_n/r'],0,'qcm','Définition.'), mkEx('Toute suite croissante majorée converge.',['Vrai','Faux'],0,'vf','Théorème de convergence monotone.')]},
      { id:'m3', slug:'math-proba', title:'Probabilités', subject:'Mathématiques', niveau:'bac', classe:'Terminale', serie:'D', isFree:false, locked:true, exercices:[]},
      { id:'p1', slug:'pc-elec', title:'Électricité — circuits', subject:'Physique-Chimie', niveau:'bac', classe:'Terminale', serie:'D', isFree:true, locked:false, exercices:[mkEx('La loi d’Ohm s’écrit :',['U = R×I','U = R/I','U = I/R','U = R+I'],0,'qcm','Relation U,R,I.'), mkEx('En série, l’intensité est la même en tout point.',['Vrai','Faux'],0,'vf','Conservation de la charge.')]},
      { id:'p2', slug:'pc-meca', title:'Mécanique', subject:'Physique-Chimie', niveau:'bac', classe:'Terminale', serie:'D', isFree:false, locked:true, exercices:[]},
      { id:'s1', slug:'svt-gen', title:'Génétique', subject:'SVT', niveau:'bac', classe:'Terminale', serie:'D', isFree:true, locked:false, exercices:[mkEx("L’ADN est le support de l’information génétique.",['Vrai','Faux'],0,'vf','L’ADN porte les gènes.'), mkEx('La mitose produit :',['2 cellules identiques','4 cellules différentes','1 cellule','2 cellules haploïdes'],0,'qcm','La mitose conserve le caryotype.')]},
      { id:'f1', slug:'fr-lecture', title:'Lecture et compréhension', subject:'Français', niveau:'bac', classe:'Terminale', serie:'D', isFree:true, locked:false, exercices:[mkEx('Un texte argumentatif vise à :',['Convaincre ou persuader','Raconter une histoire','Décrire un lieu','Donner des ordres'],0,'qcm','Fonction argumentative.')]},
      { id:'h1', slug:'hg-monde', title:'Le monde contemporain', subject:'Histoire-Géographie', niveau:'bac', classe:'Terminale', serie:'D', isFree:false, locked:false, exercices:[mkEx('La mondialisation désigne :',['L’interdépendance croissante des espaces','La fermeture des frontières','La fin des échanges','Un phénomène uniquement culturel'],0,'qcm','Définition.')]},
    ];
    const groups = groupBySubject(chapters);
    window.__groups = groups; window.__chapters = chapters;
    if ($('#userNameShort')) $('#userNameShort').textContent = 'Amina';
    if ($('#userAvatar')) $('#userAvatar').textContent = 'A';
    if ($('#welcomeTitle')) $('#welcomeTitle').textContent = 'Ravi de vous revoir, Amina 👋';
    if ($('#welcomeMeta')) $('#welcomeMeta').textContent = 'Terminale · Série D · Bénin (BJ)';
    if ($('#statFollowed')) $('#statFollowed').textContent = String(groups.length);
    const accessible = chapters.filter(c => !c.locked).length;
    if ($('#statCompleted')) $('#statCompleted').textContent = String(accessible);
    if ($('#statCompletedMeta')) $('#statCompletedMeta').textContent = `Sur ${chapters.length} chapitres au total`;
    if ($('#statProgress')) $('#statProgress').textContent = chapters.length ? `${Math.round(accessible/chapters.length*100)}%` : '—';
    if ($('#statLastScore')) $('#statLastScore').textContent = '—';
    if ($('#statPoints')) $('#statPoints').textContent = '420';

    renderDashboardCours(groups, profile);
    renderFormationsLists(groups);
    renderProgress(chapters);
    renderDeblocage(chapters, profile);
    renderProfile(profile, user);

    const epreuvesDemo = [
      { id:'e1', titre:'BAC 2024 — Mathématiques (Sujet)', matiere:'Mathématiques', pays:'BJ', niveau:'bac', classe:'Terminale', serie:'D', annee:2024, type:'sujet', accessible:true },
      { id:'e2', titre:'BAC 2024 — Mathématiques (Corrigé)', matiere:'Mathématiques', pays:'BJ', niveau:'bac', classe:'Terminale', serie:'D', annee:2024, type:'corrige', accessible:false },
      { id:'e3', titre:'BAC 2023 — Physique-Chimie (Sujet)', matiere:'Physique-Chimie', pays:'BJ', niveau:'bac', classe:'Terminale', serie:'D', annee:2023, type:'sujet', accessible:true },
      { id:'e4', titre:'BAC 2023 — SVT (Sujet)', matiere:'SVT', pays:'BJ', niveau:'bac', classe:'Terminale', serie:'D', annee:2023, type:'sujet', accessible:true },
      { id:'e5', titre:'BAC 2022 — Français (Sujet)', matiere:'Français', pays:'BJ', niveau:'bac', classe:'Terminale', serie:'D', annee:2022, type:'sujet', accessible:true },
      { id:'e6', titre:'BAC 2022 — Histoire-Géographie (Sujet)', matiere:'Histoire-Géographie', pays:'BJ', niveau:'bac', classe:'Terminale', serie:'D', annee:2022, type:'sujet', accessible:true },
    ];
    const epData = { success:true, epreuves: epreuvesDemo, matieres:['Mathématiques','Physique-Chimie','SVT','Français','Histoire-Géographie'], annees:[2024,2023,2022], series:['D'], classes:['Terminale'] };
    setupEpreuvesUI(profile, epData, ''); setupEpreuvesUI(profile, epData, 'Page');
    renderDashboardExercices(groups, profile);
    populateQuizSubjects(profile, chapters);
    setupSettings(profile);
    // demo quiz data
    const demoQuiz = [
      mkEx('La dérivée de x² est :', ['2x', 'x', 'x²', '2'], 0, 'qcm', 'd/dx(x²)=2x.'),
      mkEx('La somme des angles d’un triangle vaut 180°.', ['Vrai','Faux'], 0, 'vf', 'Propriété fondamentale.'),
      mkEx('Une suite géométrique de raison q vérifie u_{n+1} =', ['q·u_n', 'u_n+q', 'u_n/q', 'q-u_n'], 0, 'qcm', 'Définition.')
    ];
    renderQuizList(demoQuiz);
    if ($('#quizStatus')) $('#quizStatus').textContent = 'Aperçu : 3 question(s) exemples. Connectez-vous et choisissez une matière pour préparer vos exercices.';

    const alert = document.createElement('div');
    alert.className = 'alert alert-info demo-client-alert'; alert.style.marginBottom = '12px';
    alert.textContent = 'Mode aperçu : données illustratives affichées pour présenter l’interface (aucune donnée réelle).';
    const content = $('#clientContent'); if (content && !content.querySelector('.demo-client-alert')) content.insertBefore(alert, content.firstChild);
  }

  async function init() {
    initTheme();
    const loading = $('#loadingState'); const gate = $('#authGate');
    const menuBtn = $('#clientMenuBtn'); const sidebar = $('#clientSidebar');
    if (menuBtn) menuBtn.addEventListener('click', () => sidebar.classList.toggle('open'));

    if (DEMO) {
      if (loading) loading.style.display = 'none'; if (gate) gate.style.display = 'none';
      applyDemo();
      navigate(viewFromPath(), false);
      bindNav();
      return;
    }

    if (!supabase) { if (loading) loading.innerHTML = '<div class="card-body">Configuration d’authentification indisponible. <a href="/connexion">Se connecter</a></div>'; return; }

    const session = await withTimeout(getSession(), 3500, null);
    if (!session || session === '__timeout__') {
      if (loading) loading.style.display = 'none'; if (gate) { gate.style.display = ''; const link = $('#goAuthLink'); if (link) link.href = '/connexion'; }
      return;
    }

    let me = null;
    try { me = (await withTimeout(fetchJson('/auth/me'), 5000, null))?.data; } catch (_) {}
    if (me && me.isAdmin) { location.replace('/administration/tableau-de-bord'); return; }

    const { user, profile } = await loadProfile(session, me);
    // Verrou client : rôle élevé hors des 2 admins officiels → blocage auto.
    if (window.RevisyGardeRoles && window.RevisyGardeRoles.bloquerRole(profile, user, supabase)) return;
    window.__currentUser = user; window.__profile = profile;
    const displayName = profile.name || user.user_metadata?.name || user.email || 'Apprenant';
    if ($('#userNameShort')) $('#userNameShort').textContent = displayName.split(' ')[0] || 'Compte';
    if ($('#userAvatar')) $('#userAvatar').textContent = (displayName.trim()[0] || '?').toUpperCase();
    if ($('#welcomeTitle')) $('#welcomeTitle').textContent = `Ravi de vous revoir, ${displayName.split(' ')[0] || 'apprenant'} 👋`;
    if ($('#welcomeMeta')) $('#welcomeMeta').textContent = [profile.classe || profile.niveau, profile.serie ? `Série ${profile.serie}` : '', profile.pays].filter(Boolean).join(' · ') || 'Espace personnel d’apprentissage';
    if ($('#statPoints')) $('#statPoints').textContent = (profile.points != null && profile.points !== '') ? String(profile.points) : '—';

    await reloadLearningData(profile);
    setupSettings(profile);
    populateQuizSubjects(profile, window.__chapters || []);
    if ($('#quizLoadBtn')) $('#quizLoadBtn').onclick = () => loadQuizBank(profile, false);
    if ($('#quizRefreshBtn')) $('#quizRefreshBtn').onclick = () => loadQuizBank(profile, true);

    // lazy-load leaderboard when view opened first time
    let lbLoaded = false;
    const origNavigate = navigate;
    // hook into view switching by listening to clicks/popstate? easier: after navigate calls setView, check
    const maybeLoadLb = () => { const v = viewFromPath(); if (v === 'classement' && !lbLoaded) { lbLoaded = true; loadLeaderboard(); } };
    window.addEventListener('popstate', maybeLoadLb);

    if (loading) loading.style.display = 'none';
    navigate(viewFromPath(), false);
    bindNav(maybeLoadLb);
    maybeLoadLb();
  }

  function bindNav(maybeLoadLb) {
    const sidebar = $('#clientSidebar');
    $$('.nav-item[data-view]').forEach(a => a.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(a.dataset.view, true);
      if (sidebar) sidebar.classList.remove('open');
      if (maybeLoadLb) maybeLoadLb();
    }));
    window.addEventListener('popstate', () => { navigate(viewFromPath(), false); if (maybeLoadLb) maybeLoadLb(); });
    const logoutBtn = $('#clientLogoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', async () => {
      try { await supabase.auth.signOut(); } catch (_) {}
      location.href = '/connexion';
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
