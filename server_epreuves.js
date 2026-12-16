/**
 * server_epreuves.js — banque d'épreuves (sujets gratuits) et de corrigés (payants).
 *
 * Tous les appels sortants (signature de stockage, lecture en base) passent
 * par fetchDelai : une Supabase injoignable ne doit pas figer la requête.
 *
 * Principe de sécurité : le fichier n'est JAMAIS exposé en direct.
 *   1. le front demande le catalogue (métadonnées publiques) ;
 *   2. l'élève clique « Télécharger » → le serveur vérifie ses droits ;
 *   3. le serveur renvoie soit un lien signé (bucket privé, 5 min),
 *      soit le fichier local, soit une redirection vers la source.
 *
 * Un corrigé non payé ne renvoie jamais d'URL : 402 et c'est tout.
 *
 * Rigueur du corrigé : la solution rédigée vit dans une table séparée
 * (epreuve_corrections). Elle n'est jointe au catalogue qu'avec les droits
 * de l'élève, et un corrigé payant ne peut pas être publié sans solution
 * rédigée, barème et validation humaine.
 */

const { fetchDelai } = require('./http.js');

const fs = require('fs');
const path = require('path');

const DOSSIER_PAR_DEFAUT = path.join(__dirname, 'epreuves');
const BUCKET = 'epreuves';
const DUREE_SIGNATURE_S = 300; // 5 minutes : assez pour télécharger, trop court pour diffuser.

// URL du projet Supabase : repli sur la valeur du dépôt quand la variable
// d'environnement n'est pas posée sur Render (comme dans server.js et
// server_payments.js). Sans ce repli, la signature des objets du bucket
// échouait sur la production (« SUPABASE_SERVICE_KEY absente » alors que
// seule l'URL manquait).
// ⚠️ La clé SERVICE, elle, n'a AUCUN repli : elle reste une variable secrète.
const DEFAULT_SUPABASE_URL = 'https://wvbpiqchgwyeqyzuxtpp.supabase.co';

// ── Formats acceptés ────────────────────────────────────────────────
// `inline` : le navigateur affiche le document (PDF, images).
// sinon    : téléchargement (Word, ZIP…) — plus logique qu'un PDF en clair.
const FORMATS = {
  pdf:  { mime: 'application/pdf', label: 'PDF', inline: true },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'Word', inline: false },
  doc:  { mime: 'application/msword', label: 'Word', inline: false },
  odt:  { mime: 'application/vnd.oasis.opendocument.text', label: 'OpenDocument', inline: false },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', label: 'Excel', inline: false },
  xls:  { mime: 'application/vnd.ms-excel', label: 'Excel', inline: false },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', label: 'PowerPoint', inline: false },
  zip:  { mime: 'application/zip', label: 'ZIP', inline: false },
  rar:  { mime: 'application/vnd.rar', label: 'RAR', inline: false },
  png:  { mime: 'image/png', label: 'PNG', inline: true },
  jpg:  { mime: 'image/jpeg', label: 'JPEG', inline: true },
  jpeg: { mime: 'image/jpeg', label: 'JPEG', inline: true },
  gif:  { mime: 'image/gif', label: 'GIF', inline: true },
  webp: { mime: 'image/webp', label: 'WEBP', inline: true },
  txt:  { mime: 'text/plain; charset=utf-8', label: 'Texte', inline: true },
  csv:  { mime: 'text/csv; charset=utf-8', label: 'CSV', inline: false }
};

/** Extensions tolérées pour un fichier déposé (sécurité : pas d'exécutable). */
const EXTENSIONS_AUTORISEES = Object.keys(FORMATS);

/** Dossier local des fichiers (surchargeable pour les tests). */
function dossierEpreuves() {
  return process.env.EPREUVES_DIR || DOSSIER_PAR_DEFAUT;
}

/** Type d'épreuve : 'sujet' (gratuit) ou 'corrige' (payant). */
function normaliserType(valeur) {
  return String(valeur || '').toLowerCase() === 'corrige' ? 'corrige' : 'sujet';
}

/**
 * Regroupe les variantes d'un même intitulé de matière.
 *
 * Le programme officiel et les documents types n'écrivent pas toujours la
 * matière de la même façon (« SVT » vs « Sciences de la Vie et de la Terre »,
 * « Physique-Chimie » vs « Physique-Chimie-Technologie »…). Sans ce
 * regroupement, choisir « SVT » dans le filtre renvoyait « 0 épreuve » alors
 * que la banque en contenait.
 */
const GROUPES_MATIERES = [
  { groupe: 'svt', alias: ['svt', 'sciences-de-la-vie-et-de-la-terre', 'sciences-de-la-vie'] },
  { groupe: 'physique-chimie', alias: ['physique-chimie', 'physique-chimie-technologie', 'pct'] },
  { groupe: 'comptabilite', alias: ['comptabilite', 'comptabilite-gestion'] },
  { groupe: 'francais', alias: ['francais', 'francais-litterature'] },
  { groupe: 'ecm', alias: ['ecm', 'education-civique-et-morale', 'education-civique'] }
];

function groupeMatiere(nom) {
  const cle = normaliserCle(nom);
  for (const entree of GROUPES_MATIERES) {
    if (entree.alias.includes(cle)) return entree.groupe;
  }
  return cle;
}

/** Texte comparable : minuscules, sans accents. */
function normaliserTexteRecherche(valeur) {
  return String(valeur == null ? '' : valeur)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Vrai si tous les mots de la recherche figurent dans le texte de l'épreuve. */
function correspondRecherche(champs, q) {
  const mots = normaliserTexteRecherche(q).trim().split(/\s+/).filter(Boolean);
  if (!mots.length) return true;
  const texte = champs.filter(Boolean).map(normaliserTexteRecherche).join(' ');
  return mots.every(mot => texte.includes(mot));
}

// ── Identité canonique d'une épreuve ──────────────────────────────────
//
// Une épreuve est identifiée par : pays / niveau / classe / série /
// année / matière / type.
//
// C'est CETTE identité qui sert de clé : recharger le même document met à
// jour la ligne existante (et n'en crée pas une deuxième), et deux séries
// différentes ne s'écrasent jamais.
//
// ⚠️ Historique : le slug ignorait la classe et la série. Sur une campagne
// complète (12 matières × 5 séries), toutes les séries se partageaient le
// même slug et le ré-import écrasait la série précédente. Idem pour le nom
// de fichier : le PDF de la série B remplaçait celui de la série A dans le
// bucket. Les deux sont corrigés ici, une fois pour toutes.

/** Nettoie une partie d'identifiant (accents, ponctuation, casse). */
function normaliserCle(valeur) {
  return String(valeur == null ? '' : valeur)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Clé canonique d'une épreuve (slug).
 * Exemple : bj-bac-tle-c-2024-mathematiques-sujet
 */
function epreuveSlug(donnees) {
  const d = donnees || {};
  const annee = Number(d.annee);
  const parties = [
    normaliserCle(d.pays || 'BJ'),
    String(d.niveau || '').toLowerCase() === 'brevet' ? 'brevet' : 'bac',
    normaliserCle(d.classe || ''),
    normaliserCle(d.serie || ''),
    Number.isFinite(annee) && annee > 0 ? String(annee) : '',
    normaliserCle(d.matiere || ''),
    normaliserType(d.type)
  ].filter(partie => partie !== '');
  return parties.join('-').slice(0, 160);
}

/**
 * Nom de fichier canonique : unique par identité d'épreuve.
 * Deux séries ne peuvent donc plus partager le même objet dans le bucket.
 */
function epreuveNomFichier(donnees, format) {
  const ext = normaliserCle(format || detecterFormat((donnees && donnees.fichier_url) || '')) || 'pdf';
  const slug = epreuveSlug(donnees);
  return `${slug || 'epreuve'}.${ext}`;
}

/**
 * Deduit le format d'un document à partir de son nom de fichier.
 * (jamais d'exécutable : un .exe n'est pas un format d'épreuve)
 */
function detecterFormat(reference) {
  const brut = String(reference || '').split(/[?#]/)[0];
  const nom = brut.slice(brut.lastIndexOf('/') + 1);
  const point = nom.lastIndexOf('.');
  if (point < 0) return 'pdf';
  const extension = nom.slice(point + 1).toLowerCase();
  return EXTENSIONS_AUTORISEES.includes(extension) ? extension : 'pdf';
}

/** Informations de format (mime, libellé, affichage dans le navigateur). */
function infosFormat(format, reference) {
  const cle = String(format || '').toLowerCase();
  if (FORMATS[cle]) return FORMATS[cle];
  return FORMATS[detecterFormat(reference)];
}

/**
 * L'élève a-t-il accès à cette épreuve ?
 * - sujet gratuit : toujours ;
 * - corrigé : débloqué à l'achat, ou couvert par l'abonnement ;
 * - admin : tout.
 */
/**
 * Prix officiel (FCFA) d'une épreuve ou d'une correction d'un AUTRE pays
 * que celui de l'élève. Une épreuve locale garde sa règle (gratuite ou
 * débloquée à l'achat) ; une épreuve étrangère coûte 200 FCFA, quel que
 * soit son type (sujet ou corrigé), sauf si l'élève l'a déjà débloquée.
 */
const CROSS_COUNTRY_PRICE = 200;

/**
 * Épreuve d'un autre pays que celui de l'élève courant.
 * @param {object} epreuve ligne « epreuves » (avec .pays)
 * @param {object} entitlements contexte de l'élève (avec .pays)
 */
function estEpreuveEtrangere(epreuve, entitlements) {
  const paysLigne = String((epreuve && epreuve.pays) || '').toUpperCase();
  const paysAppelant = String((entitlements && entitlements.pays) || '').toUpperCase();
  // Si l'un des deux est inconnu, on ne taxe pas : on applique la règle locale.
  if (!paysLigne || !paysAppelant) return false;
  return paysLigne !== paysAppelant;
}

function aAcces(epreuve, entitlements) {
  if (!epreuve) return false;
  const etrangere = estEpreuveEtrangere(epreuve, entitlements);
  if (etrangere) {
    if (!entitlements) return false;
    if (entitlements.isAdmin) return true;
    return Boolean(entitlements.epreuves && entitlements.epreuves.has(String(epreuve.id)));
  }
  if (epreuve.is_free) return true;
  if (!entitlements) return false;
  if (entitlements.isAdmin) return true;
  if (entitlements.epreuves && entitlements.epreuves.has(String(epreuve.id))) return true;
  return Boolean(entitlements.niveaux && (entitlements.niveaux.has(epreuve.niveau) || entitlements.niveaux.has('all')));
}

/**
 * Vue publique d'une épreuve (sans le chemin interne du fichier).
 * La solution n'est jointe que si l'élève a les droits.
 */
function epreuvePublique(row, entitlements, correction) {
  const etrangere = estEpreuveEtrangere(row, entitlements);
  const acces = aAcces(row, entitlements);
  const corr = correction || {};
  const format = String(row.format || '').toLowerCase() || detecterFormat(row.fichier_url);
  // La solution rédigée concerne les corrigés, et seulement ceux que
  // l'élève a le droit de lire.
  const solutionAutorisee = acces && normaliserType(row.type) === 'corrige';
  return {
    id: row.id,
    slug: row.slug || '',
    pays: row.pays,
    niveau: row.niveau,
    classe: row.classe || null,
    serie: row.serie || null,
    annee: row.annee,
    matiere: row.matiere,
    type: normaliserType(row.type),
    titre: row.titre,
    description: row.description || '',
    pages: row.pages || null,
    // Format du document (PDF, Word, ZIP…) : l'élève sait ce qu'il va obtenir.
    format,
    formatLabel: infosFormat(format, row.fichier_url).label,
    // Traçabilité obligatoire : d'où vient le document, sous quelle licence.
    source: {
      nom: row.source_nom || '',
      url: row.source_url || '',
      licence: row.licence || ''
    },
    isFree: Boolean(row.is_free) && !etrangere,
    // Une épreuve étrangère se paie toujours 200 FCFA (sauf déblocage) :
    // même si l'épreuve est « gratuite » dans son pays d'origine.
    price: etrangere ? CROSS_COUNTRY_PRICE : (Number(row.price) || 0),
    // Indice pour le front : l'élève voit que c'est une épreuve d'un autre pays.
    crossCountry: etrangere,
    accessible: acces,
    telechargeable: acces,
    // Qualité annoncée du corrigé (visible AVANT l'achat : c'est ce qui
    // justifie le prix).
    difficulte: corr.difficulte || 'moyen',
    bareme: Number(corr.bareme) || null,
    validee: Boolean(corr.validee),
    // La solution rédigée : uniquement pour celui qui a les droits.
    solution: solutionAutorisee ? (corr.solution || '') : '',
    aSolution: solutionAutorisee && Boolean(corr.solution),
    signale: Number(corr.signalements) || 0
  };
}

/**
 * Liste les épreuves (catalogue public, filtré).
 * @param {object} filtres {pays, niveau, classe, serie, annee, matiere, type}
 * @param {object} deps {restGet}
 */
async function listerEpreuves(filtres, deps) {
  const restGet = deps && deps.restGet;
  if (typeof restGet !== 'function') return [];
  const conditions = ['published=eq.true'];
  if (filtres.pays) conditions.push(`pays=eq.${encodeURIComponent(String(filtres.pays).toUpperCase())}`);
  if (filtres.niveau) conditions.push(`niveau=eq.${encodeURIComponent(String(filtres.niveau).toLowerCase())}`);
  if (filtres.matiere) conditions.push(`matiere=eq.${encodeURIComponent(String(filtres.matiere))}`);
  if (filtres.type) conditions.push(`type=eq.${encodeURIComponent(normaliserType(filtres.type))}`);
  if (filtres.annee) conditions.push(`annee=eq.${encodeURIComponent(String(filtres.annee))}`);
  // Ciblage scolaire : une épreuve de 1re série C ne doit pas être proposée
  // à un élève de 3e ni à un élève de 1re série A.
  if (filtres.classe) conditions.push(`classe=eq.${encodeURIComponent(String(filtres.classe))}`);
  if (filtres.serie) conditions.push(`serie=eq.${encodeURIComponent(String(filtres.serie))}`);

  const endpoint = `/rest/v1/epreuves?select=*&${conditions.join('&')}&order=annee.desc,niveau.asc,matiere.asc`;
  const rows = await restGet(endpoint);
  const liste = Array.isArray(rows) ? rows : [];
  if (!filtres.q) return liste;
  return liste.filter(row => correspondRecherche(
    [row.titre, row.description, row.matiere, row.annee, row.type, row.classe, row.serie, row.niveau, row.pays],
    filtres.q
  ));
}

/**
 * Matrice de couverture d'une campagne d'examens (pays / année / niveau).
 *
 * C'est l'outil de pilotage de l'actualisation : pour chaque colonne
 * (classe + série) et chaque matière du programme officiel, il dit ce qui
 * est déjà en ligne (sujet / corrigé) et ce qui manque encore.
 *
 * @param {Array} rows     lignes « epreuves » (base, filtrée ou non)
 * @param {object} options {pays, annee, niveau, grille} où grille est une
 *                         liste de {classe, serie, matieres[]}
 */
function couvertureEpreuves(rows, options) {
  const opts = options || {};
  const pays = opts.pays ? String(opts.pays).toUpperCase() : null;
  const niveau = opts.niveau ? String(opts.niveau).toLowerCase() : null;
  const annee = Number(opts.annee) || null;

  // Grille attendue : une colonne = (classe, série) + ses matières.
  // Sans grille, on retombe sur un rectangle simple.
  let grille = Array.isArray(opts.grille) ? opts.grille.filter(Boolean) : [];
  if (!grille.length) {
    const classes = (Array.isArray(opts.classes) && opts.classes.length) ? opts.classes.slice() : ['3e', 'Tle'];
    const series = (Array.isArray(opts.series) && opts.series.length) ? opts.series.slice() : [];
    const matieres = (Array.isArray(opts.matieres) && opts.matieres.length) ? opts.matieres.slice() : [];
    classes.forEach(classe => {
      // Le Brevet (3e) n'a pas de série : une seule colonne.
      const colonnes = series.length ? series : [''];
      colonnes.forEach(serie => grille.push({ classe, serie: serie || null, matieres: matieres.slice() }));
    });
  }

  // Index des documents présents, par identité canonique.
  const index = new Map();
  (Array.isArray(rows) ? rows : []).forEach(row => {
    if (!row) return;
    if (pays && String(row.pays || '').toUpperCase() !== pays) return;
    if (niveau && String(row.niveau || '').toLowerCase() !== niveau) return;
    if (annee && Number(row.annee) !== annee) return;
    const cle = epreuveSlug(row);
    const courant = index.get(cle) || { sujet: null, corrige: null };
    if (normaliserType(row.type) === 'corrige') courant.corrige = row;
    else courant.sujet = row;
    index.set(cle, courant);
  });

  const resume = row => (row ? {
    id: row.id,
    titre: row.titre || '',
    published: Boolean(row.published),
    isFree: Boolean(row.is_free),
    price: Number(row.price) || 0
  } : null);

  const lignes = [];
  const totaux = {
    cases: 0, complets: 0, partiels: 0, vides: 0,
    sujets: 0, corriges: 0, publies: 0, brouillons: 0
  };

  grille.forEach(groupe => {
    const classe = groupe.classe || null;
    const serie = groupe.serie || null;
    const matieres = Array.isArray(groupe.matieres) ? groupe.matieres : [];
    matieres.forEach(matiere => {
      const clef = epreuveSlug({
        pays: pays || 'BJ', niveau: niveau || 'bac', classe, serie,
        annee, matiere, type: 'sujet'
      });
      const trouve = index.get(clef) || { sujet: null, corrige: null };
      const sujet = resume(trouve.sujet);
      const corrige = resume(trouve.corrige);
      const nb = (sujet ? 1 : 0) + (corrige ? 1 : 0);
      let statut = 'vide';
      if (nb === 2) statut = 'complet';
      else if (nb === 1) statut = 'partiel';

      totaux.cases++;
      totaux.sujets += sujet ? 1 : 0;
      totaux.corriges += corrige ? 1 : 0;
      totaux.publies += [sujet, corrige].filter(d => d && d.published).length;
      totaux.brouillons += [sujet, corrige].filter(d => d && !d.published).length;
      if (statut === 'complet') totaux.complets++;
      else if (statut === 'partiel') totaux.partiels++;
      else totaux.vides++;

      lignes.push({ classe, serie, matiere, sujet, corrige, statut });
    });
  });

  const classes = grille.map(g => g.classe).filter(Boolean);
  const series = grille.map(g => g.serie).filter(Boolean);

  return {
    pays, annee, niveau, classes, series,
    colonnes: grille.map(g => ({ classe: g.classe || null, serie: g.serie || null, matieres: g.matieres || [] })),
    lignes,
    totaux,
    // Taux de couverture : la proportion de cases qui ont au moins un sujet.
    taux: totaux.cases ? Math.round(((totaux.cases - totaux.vides) / totaux.cases) * 100) : 0
  };
}

/** Récupère une épreuve par identifiant. */
async function epreuveParId(id, deps) {
  const restGet = deps && deps.restGet;
  if (typeof restGet !== 'function' || !id) return null;
  const rows = await restGet(`/rest/v1/epreuves?id=eq.${encodeURIComponent(String(id))}&select=*&limit=1`);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

/**
 * Charge les corrections d'un ensemble d'épreuves.
 * (table séparée : le contenu n'est pas dans le catalogue public)
 */
async function chargerCorrections(ids, deps) {
  const restGet = deps && deps.restGet;
  const carte = {};
  if (typeof restGet !== 'function' || !ids || !ids.length) return carte;
  const liste = ids.map(id => `"${String(id).replace(/"/g, '')}"`).join(',');
  const rows = await restGet(`/rest/v1/epreuve_corrections?epreuve_id=in.(${liste})&select=*`);
  if (!Array.isArray(rows)) return carte;
  for (const row of rows) {
    carte[String(row.epreuve_id)] = {
      solution: row.solution || '',
      bareme: Number(row.bareme) || 0,
      difficulte: row.difficulte || 'moyen',
      validee: Boolean(row.validee),
      valide_le: row.valide_le || null
    };
  }
  return carte;
}

/** Corrige une épreuve par identifiant (table des corrections). */
async function chargerCorrection(epreuveId, deps) {
  const restGet = deps && deps.restGet;
  if (typeof restGet !== 'function' || !epreuveId) return null;
  const rows = await restGet(`/rest/v1/epreuve_corrections?epreuve_id=eq.${encodeURIComponent(String(epreuveId))}&select=*&limit=1`);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

/**
 * Règles de publication d'une épreuve.
 * Un corrigé payant n'est publiable que si sa correction est complète :
 * solution rédigée, barème, validation. C'est la garantie de rigueur
 * que l'élève paie.
 * @returns {string[]} liste des problèmes (vide = publiable)
 */
function verifierPublication(epreuve, correction) {
  const erreurs = [];
  const corr = correction || {};
  if (!epreuve || !epreuve.titre) erreurs.push('titre obligatoire');
  if (!epreuve.fichier_url) erreurs.push('fichier obligatoire');
  if (!epreuve.source_nom || !epreuve.licence) {
    erreurs.push('source et licence obligatoires (traçabilité)');
  }
  const type = normaliserType(epreuve.type);
  if (type === 'corrige' && !epreuve.is_free) {
    if (!(Number(epreuve.price) > 0)) erreurs.push('prix du corrigé obligatoire');
    if (!corr.validee) erreurs.push('corrigé non validé : il doit être relu et validé');
    if (!corr.solution || String(corr.solution).trim().length < 80) {
      erreurs.push('solution rédigée obligatoire (80 caractères minimum)');
    }
    if (!(Number(corr.bareme) > 0)) erreurs.push('barème obligatoire');
  }
  return erreurs;
}

/**
 * Contenu généré d'une épreuve (blocs stockés en base).
 * Renvoie null si l'épreuve n'a pas de contenu généré.
 */
async function chargerContenuEpreuve(epreuveId, deps) {
  if (!epreuveId || !deps || typeof deps.restGet !== 'function') return null;
  try {
    const reponse = await deps.restGet(
      `/rest/v1/epreuve_contenus?epreuve_id=eq.${encodeURIComponent(epreuveId)}&select=blocs,modele,origine`
    );
    if (!reponse || !reponse.ok) return null;
    const lignes = Array.isArray(reponse.data) ? reponse.data : [];
    if (!lignes.length) return null;
    const ligne = lignes[0] || {};
    const blocs = Array.isArray(ligne.blocs) ? ligne.blocs : [];
    if (!blocs.length) return null;
    return { blocs, modele: ligne.modele || '', origine: ligne.origine || 'ia' };
  } catch (e) {
    return null;
  }
}

/**
 * Traduit la référence de fichier en une URL téléchargeable.
 *   http(s)://…  → source externe (redirection après contrôle des droits)
 *   supabase:…   → objet du bucket privé (URL signée par le serveur)
 *   genere:…     → document généré (rendu PDF à la volée depuis la base)
 *   nom.pdf      → fichier local du dossier « epreuves/ »
 */
async function resoudreLienFichier(epreuve, deps) {
  const reference = String((epreuve && epreuve.fichier_url) || '').trim();
  if (!reference) return { ok: false, error: 'Aucun fichier associé' };

  if (reference.startsWith('genere:')) {
    const contenu = await chargerContenuEpreuve(epreuve && epreuve.id, deps);
    if (!contenu) {
      return { ok: false, error: 'Contenu généré introuvable pour cette épreuve' };
    }
    return { ok: true, mode: 'genere', blocs: contenu.blocs };
  }

  if (/^https?:\/\//i.test(reference)) {
    return { ok: true, mode: 'externe', url: reference };
  }

  if (reference.startsWith('supabase:')) {
    const objet = reference.slice('supabase:'.length).replace(/^\/+/, '');
    const signe = await signerObjetSupabase(objet, deps);
    if (!signe.ok) return signe;
    return { ok: true, mode: 'supabase', url: signe.url, expireDans: DUREE_SIGNATURE_S };
  }

  const nom = path.basename(reference);
  const fichier = path.join(dossierEpreuves(), nom);
  if (!fs.existsSync(fichier)) {
    return { ok: false, error: `Fichier absent du serveur (${nom})` };
  }
  return { ok: true, mode: 'local', url: `/epreuves/${encodeURIComponent(nom)}`, chemin: fichier };
}

/** URL signée d'un objet du bucket privé (clé service obligatoire). */
async function signerObjetSupabase(objet, deps) {
  const urlBase = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, '');
  const cleService = process.env.SUPABASE_SERVICE_KEY || '';
  if (!urlBase || !cleService) {
    return { ok: false, error: 'SUPABASE_SERVICE_KEY absente : impossible de signer le fichier' };
  }
  const chemin = objet.split('/').map(part => encodeURIComponent(part)).join('/');
  try {
    const res = await fetchDelai(`${urlBase.replace(/\/$/, '')}/storage/v1/object/sign/${BUCKET}/${chemin}`, {
      method: 'POST',
      headers: {
        apikey: cleService,
        Authorization: `Bearer ${cleService}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ expiresIn: DUREE_SIGNATURE_S })
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return { ok: false, error: `Signature impossible (${res.status}) ${detail.slice(0, 160)}` };
    }
    const data = await res.json().catch(() => ({}));
    const signed = data && (data.signedURL || data.signedUrl || data.url);
    if (!signed) return { ok: false, error: 'URL signée absente de la réponse' };
    const base = urlBase.replace(/\/$/, '');
    return { ok: true, url: signed.startsWith('http') ? signed : `${base}${signed}` };
  } catch (error) {
    return { ok: false, error: `Signature impossible : ${error.message}` };
  }
}

/**
 * Nom de fichier servi au client (jamais de chemin de dossier).
 * Nettoyé : pas de guillemet ni de saut de ligne dans un en-tête HTTP.
 */
function nomFichier(row) {
  const brut = String((row && (row.fichier_nom || row.fichier_url)) || '')
    .split(/[?#]/)[0]
    .split('/')
    .pop() || 'epreuve.pdf';
  return brut.replace(/[\r\n"\\]/g, '').slice(0, 120) || 'epreuve.pdf';
}

/**
 * Sert un fichier local d'épreuve (mode « local »).
 * Le contrôle des droits a déjà été fait par l'appelant.
 */
function servirFichierLocal(req, res, chemin, nom, format) {
  const infos = infosFormat(format, nom);
  const type = infos.mime;
  const nomPropre = String(nom || 'epreuve.pdf').replace(/[\r\n"\\]/g, '').slice(0, 120) || 'epreuve.pdf';
  fs.readFile(chemin, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Fichier introuvable');
      return;
    }
    // PDF et images : affichage dans l'onglet. Word/ZIP : téléchargement.
    const disposition = infos.inline ? 'inline' : 'attachment';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Content-Disposition': `${disposition}; filename="${nomPropre}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300'
    });
    res.end(data);
  });
}

/**
 * Journalise une action d'élève (téléchargement, consultation, signalement).
 * Silencieux en cas d'échec : on ne casse jamais un download pour un log.
 */
async function journaliser(userId, epreuveId, action, deps) {
  const write = deps && deps.write;
  if (typeof write !== 'function' || !epreuveId) return false;
  try {
    const resultat = await write('/rest/v1/epreuves_activites', 'POST', {
      user_id: userId || null,
      epreuve_id: epreuveId,
      action
    });
    return Boolean(resultat && resultat.ok);
  } catch (e) {
    console.warn('[EPREUVES] journalisation impossible:', e.message);
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════════
// ÉPREUVES TYPES — documents originaux, servi sans base de données
// ═══════════════════════════════════════════════════════════════════
// Ces épreuves sont ÉCRITES PAR NOUS (document original) : on peut donc
// les distribuer. Elles sont stockées dans epreuves/types/ et listées par
// epreuves/types/catalogue.json (généré par tools/generer-epreuves-types.js).
//
// Sécurité : on ne sert QUE les fichiers listés dans le catalogue, avec un
// nom strict (pas de chemin, pas de « .. ») et une extension autorisée.
// Aucune donnée personnelle n'est concernée : ce sont des sujets de révision.

const DOSSIER_TYPES_PAR_DEFAUT = path.join(__dirname, 'epreuves', 'types');

/** Dossier local des épreuves types (surchargeable pour les tests). */
function dossierEpreuvesTypes() {
  return process.env.EPREUVES_TYPES_DIR || DOSSIER_TYPES_PAR_DEFAUT;
}

let cacheTypes = { moment: 0, catalogue: null };

/**
 * Catalogue des épreuves types, relu quand le fichier change.
 * Un catalogue absent ou illisible ne casse rien : on renvoie une liste vide.
 */
function catalogueEpreuvesTypes() {
  const fichier = path.join(dossierEpreuvesTypes(), 'catalogue.json');
  try {
    const stats = fs.statSync(fichier);
    if (cacheTypes.catalogue && cacheTypes.moment === stats.mtimeMs) return cacheTypes.catalogue;
    const brut = fs.readFileSync(fichier, 'utf8');
    const catalogue = JSON.parse(brut);
    const documents = Array.isArray(catalogue.documents) ? catalogue.documents : [];
    const resultat = {
      documents,
      // Registres du catalogue compact : les documents renvoient « g0 », « s0 »
      // ou « p0 » au lieu de recopier les mêmes blocs des milliers de fois.
      sourcesGroupes: Array.isArray(catalogue.sourcesGroupes) ? catalogue.sourcesGroupes : [],
      sourcesUniques: Array.isArray(catalogue.sourcesUniques) ? catalogue.sourcesUniques : [],
      programmes: Array.isArray(catalogue.programmes) ? catalogue.programmes : []
    };
    cacheTypes = { moment: stats.mtimeMs, catalogue: resultat };
    return cacheTypes.catalogue;
  } catch (e) {
    return { documents: [], sourcesGroupes: [], sourcesUniques: [], programmes: [] };
  }
}

/** Développe une référence courte (« g0 », « s1 », « p2 ») d'un catalogue compact. */
function resoudreReference(valeur, registre) {
  if (typeof valeur !== 'string') return valeur;
  const index = Number(valeur.slice(1));
  return Array.isArray(registre) && Number.isInteger(index) && index >= 0 && index < registre.length
    ? registre[index]
    : null;
}

function sourceDocument(doc, cat) {
  const valeur = resoudreReference(doc && doc.source, cat && cat.sourcesUniques);
  return valeur && typeof valeur === 'object' ? valeur : {};
}

function sourcesDocument(doc, cat) {
  const valeur = resoudreReference(doc && doc.sources, cat && cat.sourcesGroupes);
  return Array.isArray(valeur) ? valeur : [];
}

function programmeDocument(doc, cat) {
  const valeur = resoudreReference(doc && doc.programme, cat && cat.programmes);
  return valeur && typeof valeur === 'object' ? valeur : null;
}

/** Liste publique des épreuves types (métadonnées uniquement). */
function listerEpreuvesTypes() {
  const cat = catalogueEpreuvesTypes();
  return cat.documents.map(doc => ({
    id: doc.id,
    titre: doc.titre,
    description: doc.description || '',
    examen: doc.examen || '',
    niveau: doc.niveau || '',
    classe: doc.classe || null,
    serie: doc.serie || null,
    annee: doc.annee || null,
    matiere: doc.matiere || '',
    type: doc.type || 'sujet',
    // « national » par défaut : les documents historiques n'ont pas le champ.
    nature: doc.nature || 'national',
    source: sourceDocument(doc, cat),
    sources: sourcesDocument(doc, cat),
    programme: programmeDocument(doc, cat),
    formats: Array.isArray(doc.formats) ? doc.formats : []
  }));
}

/**
 * Les épreuves types, présentées comme les épreuves du catalogue élève.
 *
 * Pourquoi : les épreuves types sont des documents ORIGINAUX versionnés dans
 * le dépôt, pas des lignes de base. Tant que la migration SQL n'est pas
 * appliquée (table « epreuves » absente), la requête PostgREST échoue et
 * l'onglet Épreuves de l'élève affiche « aucune épreuve ».
 *
 * Ce repli garantit que l'onglet n'est JAMAIS vide : on sert ce qu'on a
 * déjà, et la base prendra le relais dès qu'elle sera peuplée.
 *
 * Un champ vide (pays, classe, série…) ne filtre pas : le document vaut
 * pour tous les élèves, comme dans le filtrage côté élève.
 *
 * Exception — le PAYS : le filtre de la base est strict (`pays=eq.BJ`), mais
 * une épreuve type n'a pas de pays (elle sert tout le monde). Si on appliquait
 * la règle stricte, l'onglet élève serait vide pour tout élève connecté, car
 * le front envoie toujours le pays. Le pays est donc laxiste ; les AUTRES
 * filtres restent stricts, exactement comme les requêtes PostgREST
 * (`classe=eq.3e` ne renvoie pas une épreuve de classe « Tle »).
 *
 * @param {object} filtres {pays, niveau, classe, serie, annee, matiere, type}
 */
/**
 * Filtre le catalogue des épreuves types (documents bruts, sans pagination).
 * Séparé de la pagination pour calculer les totaux et les facettes (matières,
 * années, classes, séries) sur l'ensemble filtré, pas sur la page.
 */
function filtrerEpreuvesTypes(filtres = {}) {
  const f = filtres || {};
  // Filtrage direct sur les documents du catalogue : inutile de recopier
  // 130 000 métadonnées à chaque requête.
  // Les contrôles simples passent d'abord : le groupe de matière (qui
  // normalise du texte) n'est calculé que pour les documents déjà retenus.
  const niveau = f.niveau ? String(f.niveau).toLowerCase() : null;
  const type = f.type ? normaliserType(f.type) : null;
  const nature = f.nature ? String(f.nature) : null;
  const annee = f.annee ? String(f.annee) : null;
  const classe = f.classe ? String(f.classe) : null;
  const serie = f.serie ? String(f.serie) : null;
  const pays = f.pays ? String(f.pays).toUpperCase() : null;
  const groupeRecherche = f.matiere ? groupeMatiere(f.matiere) : null;
  return catalogueEpreuvesTypes().documents.filter(doc => {
    if (pays && doc.pays && String(doc.pays).toUpperCase() !== pays) return false;
    if (niveau && doc.niveau !== niveau) return false;
    if (type && doc.type !== type) return false;
    if (nature && (doc.nature || 'national') !== nature) return false;
    if (annee && doc.annee && String(doc.annee) !== annee) return false;
    // Comme côté élève : un document sans classe (ou sans série) vaut
    // pour toutes les classes (ou toutes les séries). Un filtre strict
    // ici vidait la liste de tous les élèves d'une série donnée.
    if (classe && doc.classe && doc.classe !== classe) return false;
    if (serie && doc.serie && doc.serie !== serie) return false;
    if (groupeRecherche && doc.matiere && groupeMatiere(doc.matiere) !== groupeRecherche) return false;
    if (f.q && !correspondRecherche(
      [doc.titre, doc.description, doc.matiere, doc.examen, doc.annee, doc.type, doc.classe, doc.serie, doc.niveau],
      f.q
    )) return false;
    return true;
  });
}

/** Présente un document du catalogue comme une épreuve du catalogue élève. */
function presenterEpreuveType(doc, cat) {
  return {
    // Préfixe « type: » : le front sait qu'il s'agit d'un téléchargement
    // direct, et l'identifiant ne peut pas être confondu avec un UUID.
    id: 'type:' + doc.id,
    titre: doc.titre,
    description: doc.description || '',
    examen: doc.examen || '',
    niveau: doc.niveau || '',
    classe: doc.classe || null,
    serie: doc.serie || null,
    annee: doc.annee || null,
    matiere: doc.matiere || '',
    type: doc.type || 'sujet',
    // « national » par défaut : les documents historiques n'ont pas le champ.
    nature: doc.nature || 'national',
    source: sourceDocument(doc, cat),
    // Document original : rediffusion libre, donc gratuit et accessible.
    isFree: true,
    price: 0,
    accessible: true,
    telechargeable: true,
    // Téléchargement direct : pas de base, pas de paiement, pas de déblocage.
    telechargementDirect: true,
    formats: Array.isArray(doc.formats) ? doc.formats : []
  };
}

// Pagination : une page raisonnable par défaut, plafonnée pour qu'un client ne
// puisse pas redemander 20 000 documents d'un coup (c'était 59 Mo de JSON).
const LIMITE_TYPES_DEFAUT = 24;
const LIMITE_TYPES_MAX = 60;

/** Normalise {page, limite} reçus du client. */
function normaliserPagination(pagination = {}) {
  const limiteDemandee = Number(pagination.limite);
  const pageDemandee = Number(pagination.page);
  const limite = Number.isFinite(limiteDemandee) && limiteDemandee > 0
    ? Math.min(Math.floor(limiteDemandee), LIMITE_TYPES_MAX)
    : LIMITE_TYPES_DEFAUT;
  const page = Number.isFinite(pageDemandee) && pageDemandee > 0 ? Math.floor(pageDemandee) : 1;
  return { page, limite };
}

/** Valeurs distinctes utilisables dans les menus de filtres. */
function facettesEpreuvesTypes(liste) {
  const uniques = (valeurs) => Array.from(new Set(valeurs.filter(Boolean))).sort();
  return {
    matieres: uniques(liste.map(e => e.matiere)),
    annees: Array.from(new Set(liste.map(e => e.annee).filter(Boolean))).sort((a, b) => b - a),
    classes: uniques(liste.map(e => e.classe)),
    series: uniques(liste.map(e => e.serie)),
    // « nature » : session nationale, examen départemental ou examen blanc.
    natures: uniques(liste.map(e => e.nature || 'national'))
  };
}

/**
 * Épreuves types filtrées ET paginées : la réponse reste petite (24 documents
 * par défaut, 60 au maximum) quel que soit le nombre de documents au catalogue.
 * Seule la page demandée est mise en forme ; les facettes portent sur tout le
 * résultat filtré.
 *
 * @param {object} filtres {pays, niveau, classe, serie, matiere, annee, type}
 * @param {object} pagination {page, limite}
 * @returns {{epreuves: Array, total: number, page: number, pages: number,
 *            limite: number, facettes: object}}
 */
function listerEpreuvesTypesPagines(filtres = {}, pagination = {}) {
  const cat = catalogueEpreuvesTypes();
  const tous = filtrerEpreuvesTypes(filtres);
  const { page, limite } = normaliserPagination(pagination);
  const pages = Math.max(1, Math.ceil(tous.length / limite));
  const pageSure = Math.min(Math.max(1, page), pages);
  const debut = (pageSure - 1) * limite;
  return {
    epreuves: tous.slice(debut, debut + limite).map(doc => presenterEpreuveType(doc, cat)),
    total: tous.length,
    page: pageSure,
    pages,
    limite,
    facettes: facettesEpreuvesTypes(tous)
  };
}

/**
 * Retrouve un fichier d'épreuve type PAR SON NOM, mais uniquement s'il est
 * déclaré dans le catalogue : c'est une liste blanche, pas une lecture de
 * disque sur un nom fourni par le client.
 */
function trouverEpreuveType(nomFichier) {
  const nom = String(nomFichier || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,120}$/i.test(nom)) return null;
  if (nom.includes('..') || nom.includes('/') || nom.includes('\\')) return null;
  const extension = nom.split('.').pop().toLowerCase();
  if (!EXTENSIONS_AUTORISEES.includes(extension)) return null;
  for (const doc of catalogueEpreuvesTypes().documents) {
    for (const format of (doc.formats || [])) {
      if (format && format.nom === nom) {
        return { document: doc, format, extension };
      }
    }
  }
  return null;
}

/** Sert une épreuve type (PDF en affichage, Word en téléchargement). */
function servirEpreuveType(req, res, nomFichier) {
  const trouve = trouverEpreuveType(nomFichier);
  if (!trouve) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 — épreuve type introuvable');
    return false;
  }
  const chemin = path.join(dossierEpreuvesTypes(), trouve.format.nom);
  const infos = FORMATS[trouve.extension] || FORMATS.pdf;
  fs.readFile(chemin, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — fichier indisponible');
      return;
    }
    const nomPropre = String(trouve.format.nom).replace(/[\r\n"\\]/g, '');
    res.writeHead(200, {
      'Content-Type': infos.mime,
      'Content-Length': data.length,
      'Content-Disposition': `${infos.inline ? 'inline' : 'attachment'}; filename="${nomPropre}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(data);
  });
  return true;
}

module.exports = {
  BUCKET,
  DUREE_SIGNATURE_S,
  FORMATS,
  EXTENSIONS_AUTORISEES,
  dossierEpreuves,
  dossierEpreuvesTypes,
  catalogueEpreuvesTypes,
  listerEpreuvesTypes,
  listerEpreuvesTypesPagines,
  LIMITE_TYPES_DEFAUT,
  LIMITE_TYPES_MAX,
  trouverEpreuveType,
  servirEpreuveType,
  chargerContenuEpreuve,
  normaliserType,
  detecterFormat,
  infosFormat,
  normaliserCle,
  epreuveSlug,
  epreuveNomFichier,
  couvertureEpreuves,
  aAcces,
  epreuvePublique,
  listerEpreuves,
  epreuveParId,
  chargerCorrections,
  chargerCorrection,
  verifierPublication,
  resoudreLienFichier,
  signerObjetSupabase,
  servirFichierLocal,
  nomFichier,
  journaliser
};
