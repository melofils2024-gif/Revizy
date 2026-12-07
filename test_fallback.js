// Test du générateur de chapitres de repli (generateAutoContentFallback).
// Usage : node test_fallback.js
//
// app.js est un script navigateur : il est chargé ici dans une VM avec le
// strict minimum de DOM factice nécessaire au chargement, pour exercer le VRAI
// code du site (KNOWLEDGE_BASE, contexts.js) au lieu d'eval() d'extraits qui
// oubliaient leurs dépendances (CONTEXTES, PAYS_ACTIF…). Aucun accès réseau.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
let ok = 0;
let ko = 0;

function verifier(condition, message, detail = '') {
  if (!condition) { ko++; console.log('ECHEC | ' + message + (detail ? ' -> ' + detail : '')); return; }
  ok++; console.log('OK    | ' + message + (detail ? ' -> ' + detail : ''));
}

function noop() {}

// Ce que app.js touche au chargement : window, location, localStorage et
// document. Tout le reste (querySelector, éléments, événements DOM) n'est
// atteint qu'au clic, donc inutile ici.
function creerSandbox() {
  const stockage = new Map();
  const sandbox = {};
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.console = console;
  sandbox.location = {
    hostname: 'localhost',
    protocol: 'http:',
    search: '',
    href: 'http://localhost/',
    origin: 'http://localhost'
  };
  sandbox.localStorage = {
    getItem: (cle) => (stockage.has(cle) ? stockage.get(cle) : null),
    setItem: (cle, valeur) => stockage.set(cle, String(valeur)),
    removeItem: (cle) => stockage.delete(cle)
  };
  // appliquerTheme() s'exécute au chargement : body/documentElement existent
  // déjà dans le navigateur, il leur faut juste un style et une classList.
  const elementNu = () => ({ style: {}, classList: { toggle: noop, add: noop, remove: noop } });
  sandbox.document = {
    addEventListener: noop,
    documentElement: elementNu(),
    body: elementNu(),
    getElementById: () => null
  };
  // Aucun appel réseau : une requête oubliée échoue au lieu de partir.
  sandbox.fetch = async () => { throw new Error('réseau interdit dans ce test'); };
  // Le registre des pays/langues réel, le même fichier que le site.
  sandbox.Revisy_CONTEXTS = require(path.join(ROOT, 'contexts.js'));
  // config.js est réservé au navigateur (window.Revisy_CONFIG) : sans lui,
  // app.js garde Supabase désactivé, ce qui convient à ce test hors ligne.
  sandbox.Revisy_CONFIG = {};
  return sandbox;
}

console.log('TEST : generateAutoContentFallback (repli sans IA)\n');

const sandbox = creerSandbox();
vm.createContext(sandbox);

try {
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'), sandbox, { filename: 'app.js' });
  verifier(true, 'app.js se charge avec ce DOM minimal');
} catch (e) {
  verifier(false, 'app.js se charge avec ce DOM minimal', e.message);
  process.exit(1);
}

const generer = sandbox.generateAutoContentFallback;
const getKnowledgeSubject = sandbox.getKnowledgeSubject;
verifier(typeof generer === 'function', 'generateAutoContentFallback est défini');
verifier(typeof getKnowledgeSubject === 'function', 'getKnowledgeSubject est défini');
if (typeof generer !== 'function' || typeof getKnowledgeSubject !== 'function') {
  console.log(`\n${ok} test(s) réussi(s), ${ko} échec(s).`);
  process.exit(1);
}

const cas = [
  { subject: 'Mathématiques', niveau: 'bac', serie: 'C' },
  { subject: 'SVT', niveau: 'bac', serie: 'C' },
  { subject: 'Physique-Chimie', niveau: 'bac', serie: 'C' },
  { subject: 'Français', niveau: 'bac', serie: 'A' },
  { subject: 'Mathématiques', niveau: 'brevet', serie: null }
];

for (const { subject, niveau, serie } of cas) {
  const libelle = `${subject} (${niveau}${serie ? ' série ' + serie : ''})`;
  let chapitres;
  try {
    chapitres = generer(subject, niveau, serie);
  } catch (e) {
    verifier(false, `${libelle} : le repli répond sans exception`, e.message);
    continue;
  }

  verifier(Array.isArray(chapitres) && chapitres.length > 0,
    `${libelle} : le repli renvoie une liste non vide`,
    Array.isArray(chapitres) ? chapitres.length + ' chapitres' : typeof chapitres);
  if (!Array.isArray(chapitres) || chapitres.length === 0) continue;

  verifier(chapitres.every(c => c && typeof c.id === 'string' && c.id.trim() !== ''),
    `${libelle} : chaque chapitre a un identifiant non vide`);
  verifier(new Set(chapitres.map(c => c.id)).size === chapitres.length,
    `${libelle} : identifiants uniques`);
  verifier(chapitres.every(c => String(c.title || '').trim() !== '' && String(c.cours || '').trim() !== ''),
    `${libelle} : chaque chapitre a un titre et un cours`);

  // Sans référentiel trouvé, les contrôles ci-dessus passeraient sur
  // n'importe quel squelette générique : ce test ne prouverait rien.
  const referentiel = getKnowledgeSubject(niveau, subject, serie);
  verifier(Boolean(referentiel) && Array.isArray(referentiel.chapters) && referentiel.chapters.length > 0,
    `${libelle} : référentiel KNOWLEDGE_BASE trouvé`,
    referentiel ? String((referentiel.chapters || []).length) + ' chapitres' : 'aucun');
  if (!referentiel || !Array.isArray(referentiel.chapters)) continue;

  // Le bug d'origine : seuls 2 chapitres remontaient. Chaque chapitre du
  // référentiel doit se retrouver dans la sortie (les titres générés portent
  // le préfixe « SA n : »). C'est ce qui distingue le vrai contenu embarqué
  // d'un squelette générique, qui passerait toutes les autres assertions.
  const titres = chapitres.map(c => String(c.title || ''));
  const manquants = referentiel.chapters
    .map(c => String(c.title || ''))
    .filter(attendu => !titres.some(titre => titre.includes(attendu)));
  verifier(manquants.length === 0,
    `${libelle} : les ${referentiel.chapters.length} chapitres du référentiel sont présents`,
    manquants.length ? `${manquants.length} manquant(s) : ${manquants.join(' | ')}` : `${chapitres.length} chapitres générés`);
}

// Matière hors référentiel : le repli générique doit encore répondre.
try {
  const chapitres = generer('MatièreInexistante', 'bac', 'C');
  verifier(Array.isArray(chapitres) && chapitres.length >= 1,
    'Matière hors référentiel : repli générique non vide',
    Array.isArray(chapitres) ? chapitres.length + ' chapitres' : typeof chapitres);
  verifier(Array.isArray(chapitres) && chapitres.length >= 1
    && chapitres.every(c => String(c.title || '').trim() !== '' && String(c.cours || '').trim() !== ''),
    'Matière hors référentiel : chaque chapitre a un titre et un cours');
} catch (e) {
  verifier(false, 'Matière hors référentiel : repli générique non vide', e.message);
}

console.log('\n====================================================');
console.log(`${ok} test(s) réussi(s), ${ko} échec(s).`);
process.exitCode = ko > 0 ? 1 : 0;
