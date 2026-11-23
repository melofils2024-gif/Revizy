import io, sys

path = 'server.js'
with open(path, 'r', encoding='utf-8') as f:
    src = f.read()

old = r'''// Liste des pages indexables : pages landing (programme officiel de
// chaque pays actif) + chapitres publiés en base. Mise en cache 10 min
// pour ne pas interroger Supabase à chaque requête.'''

if old not in src:
    print('anchor not found')
    sys.exit(1)

new = r'''// ── Administration : données complètes (apprenants, contenus, progression) ──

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

async function chargerDonneesAdminCompletes() {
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

''' + old

src = src.replace(old, new)

route_old = r'''  // ── Administration des épreuves ───────────────────────────────────
  if (req.method === 'GET' && requestPath === '/v1/auth/me') {
    return handleAuthMe(req, res);
  }'''

route_new = r'''  // ── Administration des épreuves ───────────────────────────────────
  if (req.method === 'GET' && requestPath === '/v1/auth/me') {
    return handleAuthMe(req, res);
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
  }'''

if route_old not in src:
    print('route anchor not found')
    sys.exit(1)
src = src.replace(route_old, route_new)

with open(path, 'w', encoding='utf-8', newline='') as f:
    f.write(src)

print('server.js updated')
