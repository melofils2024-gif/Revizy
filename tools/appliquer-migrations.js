#!/usr/bin/env node
/**
 * tools/appliquer-migrations.js — applique migrations/MIGRATION_03 → 16.
 *
 * Un appel psql PAR FICHIER, avec -v ON_ERROR_STOP=1 : dès qu'une instruction
 * échoue, psql s'arrête et le script s'arrête aussi (les morceaux sont
 * idempotents : on peut relancer après correction sans rien casser).
 * Chaque fichier a son journal (sortie psql complète) dans
 * migrations/journaux/<horodatage>/.
 *
 * La chaîne de connexion vient de SUPABASE_DB_URL (jamais du dépôt) :
 *   Supabase → Project Settings → Database → Connection string → URI
 *   (ajouter ?sslmode=require ; mot de passe base, pas la clé anon).
 *
 * Usage :
 *   node tools/appliquer-migrations.js
 *   node tools/appliquer-migrations.js --liste        # fichiers + objets, sans connexion
 *   node tools/appliquer-migrations.js --verifier     # contrôle seul, aucune écriture
 *   node tools/appliquer-migrations.js --a-partir-de 10
 *   node tools/appliquer-migrations.js --sans-verification
 *
 * Variables :
 *   SUPABASE_DB_URL          obligatoire (sauf --liste)
 *   PGCONNECT_TIMEOUT        secondes avant abandon de la connexion (défaut 15)
 *   MIGRATIONS_TIMEOUT_MS    délai maximum par fichier (défaut 600 000)
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const RACINE = path.resolve(__dirname, '..');
const DOSSIER_MIGRATIONS = path.join(RACINE, 'migrations');
const DOSSIER_JOURNAUX = path.join(DOSSIER_MIGRATIONS, 'journaux');
const PREMIERE = 3;
const DERNIERE = 16;

// ── Objets de la base utilisés par server.js (tables et RPC) ────────────────
// `migration` indique le fichier qui crée l'objet : c'est ce qui permet de
// dire si la séquence 03→16 suffit, ou si un objet vient d'ailleurs.
const OBJETS = [
  // socle créé par 01/02, que la séquence 03→16 étend (colonnes, RLS, RPC).
  { type: 'table', nom: 'profiles', migration: '01/02' },
  { type: 'table', nom: 'chapters', migration: '01/02' },
  { type: 'table', nom: 'subjects', migration: '01/02' },
  { type: 'table', nom: 'niveaux', migration: '01/02' },
  { type: 'table', nom: 'transactions', migration: '01/02' },
  { type: 'table', nom: 'unlocked_chapters', migration: '01/02' },
  // créés par la séquence
  { type: 'table', nom: 'curriculum_sequences', migration: '06' },
  { type: 'table', nom: 'quiz_banks', migration: '08' },
  { type: 'table', nom: 'payment_receipts', migration: '09' },
  { type: 'table', nom: 'subscriptions', migration: '12' },
  { type: 'table', nom: 'chapter_mappings', migration: '13' },
  { type: 'table', nom: 'admin_journal', migration: '14' },
  { type: 'table', nom: 'epreuves', migration: '15' },
  { type: 'table', nom: 'epreuve_corrections', migration: '15' },
  { type: 'table', nom: 'epreuve_contenus', migration: '15' },
  { type: 'table', nom: 'unlocked_epreuves', migration: '15' },
  { type: 'table', nom: 'epreuves_activites', migration: '15' },
  { type: 'table', nom: 'epreuves_signalements', migration: '15' },
  { type: 'table', nom: 'securite_evenements', migration: '16' },
  { type: 'table', nom: 'blocage_acces', migration: '16' },
  // hors séquence : la double validation admin vient de MIGRATION_20
  { type: 'table', nom: 'admin_login_approvals', migration: '20' },
  // RPC
  { type: 'fonction', nom: 'get_curriculum_topics', migration: '03' },
  { type: 'fonction', nom: 'get_curriculum_chapters', migration: '05' },
  { type: 'fonction', nom: 'get_curriculum_sequences', migration: '06' },
  { type: 'fonction', nom: 'upsert_curriculum_sequences', migration: '06' },
  { type: 'fonction', nom: 'get_quiz_bank', migration: '08' },
  { type: 'fonction', nom: 'upsert_quiz_bank', migration: '08' },
  { type: 'fonction', nom: 'get_chapters_for_student', migration: '13' },
  { type: 'fonction', nom: 'est_bloque', migration: '16' }
];

// ── Arguments ───────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const option = (nom) => args.includes('--' + nom);
const valeurOption = (nom) => {
  const i = args.indexOf('--' + nom);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
};

const LISTE = option('liste');
const VERIFIER_SEULEMENT = option('verifier');
const SANS_VERIFICATION = option('sans-verification');
const A_PARTIR_DE = Number(valeurOption('a-partir-de') || PREMIERE);

// ── .env (même convention que tools/verifier-migration.js) ─────────────────
function chargerEnv() {
  const env = {};
  try {
    fs.readFileSync(path.join(RACINE, '.env'), 'utf8').split(/\r?\n/).forEach((ligne) => {
      const i = ligne.indexOf('=');
      if (i > 0) env[ligne.slice(0, i).trim()] = ligne.slice(i + 1).trim();
    });
  } catch (_) { /* pas de .env : variables d'environnement seules */ }
  return env;
}

const envFichier = chargerEnv();
const URL_DB = String(process.env.SUPABASE_DB_URL || envFichier.SUPABASE_DB_URL || '').trim();
const DELAI_FICHIER = Number(process.env.MIGRATIONS_TIMEOUT_MS || 600000);
const DELAI_CONNEXION = String(process.env.PGCONNECT_TIMEOUT || '15');

// ── Fichiers ────────────────────────────────────────────────────────────────
function fichiersMigrations() {
  let noms = [];
  try {
    noms = fs.readdirSync(DOSSIER_MIGRATIONS);
  } catch (e) {
    console.error(`Dossier introuvable : ${DOSSIER_MIGRATIONS}`);
    process.exit(1);
  }
  const trouves = [];
  for (let n = PREMIERE; n <= DERNIERE; n += 1) {
    const prefixe = `MIGRATION_${String(n).padStart(2, '0')}_`;
    const fichiers = noms.filter((f) => f.startsWith(prefixe) && f.endsWith('.sql')).sort();
    if (fichiers.length !== 1) {
      console.error(`MIGRATION_${String(n).padStart(2, '0')} : ${fichiers.length} fichier(s) trouvé(s) pour ce numéro (attendu : 1).`);
      process.exit(1);
    }
    trouves.push({ numero: n, nom: fichiers[0], chemin: path.join(DOSSIER_MIGRATIONS, fichiers[0]) });
  }
  return trouves;
}

function horodatage() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function ecrireJournal(dossier, fichier, texte) {
  fs.writeFileSync(path.join(dossier, fichier), texte, 'utf8');
}

function psql(argumentSql, avecFichier) {
  const base = [
    URL_DB,
    '-X',                    // ne pas lire ~/.psqlrc
    '-q',
    '-v', 'ON_ERROR_STOP=1',
    '-P', 'pager=off',
    '-v', 'VERBOSITY=verbose'
  ];
  if (avecFichier) base.push('-f', argumentSql);
  else base.push('-c', argumentSql);
  return spawnSync('psql', base, {
    cwd: RACINE,
    encoding: 'utf8',
    timeout: DELAI_FICHIER,
    env: Object.assign({}, process.env, {
      PGCLIENTENCODING: 'UTF8',
      PGCONNECT_TIMEOUT: DELAI_CONNEXION,
      PGOPTIONS: process.env.PGOPTIONS || ''
    }),
    maxBuffer: 64 * 1024 * 1024
  });
}

// ── Contrôle de présence des objets ────────────────────────────────────────
function requeteVerification() {
  const listeTables = OBJETS.filter((o) => o.type === 'table').map((o) => `'${o.nom}'`).join(', ');
  const listeFonctions = OBJETS.filter((o) => o.type === 'fonction').map((o) => `'${o.nom}'`).join(', ');
  return `
select 'table' as type, n as nom, (to_regclass('public.' || n) is not null) as present
from unnest(array[${listeTables}]) as n
union all
select 'fonction', n,
       exists (
         select 1 from pg_proc p
         join pg_namespace s on s.oid = p.pronamespace
         where s.nspname = 'public' and p.proname = n
       )
from unnest(array[${listeFonctions}]) as n;
`.trim();
}

function verifierObjets() {
  console.log('\n— Objets utilisés par server.js —');
  const r = psql(requeteVerification(), false);
  if (r.error || r.status !== 0) {
    console.error('Contrôle impossible :', r.error ? r.error.message : (r.stderr || '').trim());
    return { ok: false, executes: false };
  }
  const presents = new Map();
  (r.stdout || '').split(/\r?\n/).filter(Boolean).forEach((ligne) => {
    const [type, nom, present] = ligne.split('|');
    presents.set(`${type}.${nom}`, present === 't' || present === 'true');
  });

  const manquants = [];
  for (const objet of OBJETS) {
    const cle = `${objet.type}.${objet.nom}`;
    const present = presents.get(cle);
    if (present === undefined) {
      console.log(`?     | ${objet.type} ${objet.nom} (migration ${objet.migration}) — non contrôlé`);
      continue;
    }
    if (!present) {
      manquants.push(objet);
      console.log(`KO    | ${objet.type} ${objet.nom} (migration ${objet.migration})`);
    } else {
      console.log(`OK    | ${objet.type} ${objet.nom} (migration ${objet.migration})`);
    }
  }

  const horsSequence = OBJETS.filter((o) => !['01/02'].includes(o.migration) && Number(o.migration) >= PREMIERE && Number(o.migration) <= DERNIERE);
  const nonCouverts = OBJETS.filter((o) => horsSequence.indexOf(o) < 0);
  if (nonCouverts.length) {
    console.log('\nObjets utilisés par server.js mais NON créés par MIGRATION_03→16 :');
    nonCouverts.forEach((o) => {
      const source = o.migration === '20'
        ? 'créé par MIGRATION_20 (déjà appliquée)'
        : 'créé par MIGRATION_01/02 (socle, antérieur à la séquence)';
      console.log(`  - ${o.type} ${o.nom} : ${source}`);
    });
  }

  if (manquants.length) {
    console.log(`\n${manquants.length} objet(s) manquant(s) : relancer${manquants.some((o) => o.migration === '20') ? ' MIGRATION_20 le cas échéant, puis' : ''} la séquence.`);
    return { ok: false, executes: true };
  }
  console.log('\nTous les objets utilisés par server.js sont présents.');
  return { ok: true, executes: true };
}

// ── Programme ───────────────────────────────────────────────────────────────
const fichiers = fichiersMigrations();
const aAppliquer = fichiers.filter((f) => f.numero >= Math.max(PREMIERE, A_PARTIR_DE));

if (LISTE) {
  console.log('\nSéquence à appliquer :');
  aAppliquer.forEach((f) => console.log(`  ${String(f.numero).padStart(2, '0')}  migrations/${f.nom}`));
  console.log('\nObjets contrôlés ensuite : ' + OBJETS.length + ' (voir OBJETS dans ce fichier).');
  process.exit(0);
}

if (!URL_DB) {
  console.error('SUPABASE_DB_URL manquante.');
  console.error('  export SUPABASE_DB_URL="postgresql://postgres.<ref>:<mot-de-passe>@<hote>:5432/postgres?sslmode=require"');
  console.error('  (Supabase → Project Settings → Database → Connection string → URI)');
  process.exit(1);
}

const version = spawnSync('psql', ['--version'], { encoding: 'utf8' });
if (version.error) {
  console.error('psql introuvable : installer le client PostgreSQL (postgresql-client).');
  process.exit(1);
}

if (VERIFIER_SEULEMENT) {
  const etat = verifierObjets();
  if (!etat.executes) process.exit(1);
  process.exit(etat.ok ? 0 : 1);
}

const dossierJournal = path.join(DOSSIER_JOURNAUX, horodatage());
fs.mkdirSync(dossierJournal, { recursive: true });

const resume = [];
console.log(`\nBase : ${URL_DB.replace(/:\/\/([^:@/]+):[^@]*@/, '://$1:***@')}`);
console.log(`Journaux : migrations/journaux/${path.basename(dossierJournal)}/`);
console.log(`Fichiers : ${aAppliquer.length} (MIGRATION_${String(aAppliquer[0].numero).padStart(2, '0')} → ${String(aAppliquer[aAppliquer.length - 1].numero).padStart(2, '0')})\n`);

let echec = null;
for (const fichier of aAppliquer) {
  const etiquette = String(fichier.numero).padStart(2, '0');
  const debut = Date.now();
  process.stdout.write(`${etiquette}  ${fichier.nom} … `);
  const r = psql(fichier.chemin, true);
  const duree = ((Date.now() - debut) / 1000).toFixed(1);
  const sortie = [r.stdout || '', r.stderr || ''].filter(Boolean).join('\n').trim();
  const code = typeof r.status === 'number' ? r.status : -1;
  const erreurSpawn = r.error ? r.error.message : '';

  const entete = [
    `# ${fichier.nom}`,
    `# début  : ${new Date(debut).toISOString()}`,
    `# durée  : ${duree} s`,
    `# psql   : exit ${code}${erreurSpawn ? ` (${erreurSpawn})` : ''}`,
    `# commande: psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1 -f migrations/${fichier.nom}`,
    ''
  ].join('\n');
  ecrireJournal(dossierJournal, `${etiquette}_${fichier.nom.replace(/\.sql$/, '')}.log`, entete + (sortie || '(aucune sortie)') + '\n');

  if (code === 0 && !erreurSpawn) {
    console.log(`OK (${duree} s)`);
    resume.push(`${etiquette} OK    ${fichier.nom} (${duree} s)`);
  } else {
    console.log(`ÉCHEC (${duree} s)`);
    resume.push(`${etiquette} ÉCHEC ${fichier.nom} (${duree} s)`);
    echec = { fichier, code, sortie, erreurSpawn };
    break;
  }
}

ecrireJournal(dossierJournal, '_resume.log', resume.join('\n') + '\n');

if (echec) {
  console.error(`\nArrêt sur migrations/${echec.fichier.nom} (exit ${echec.code}${echec.erreurSpawn ? `, ${echec.erreurSpawn}` : ''}).`);
  const extrait = echec.sortie.split(/\r?\n/).slice(-40).join('\n');
  if (extrait.trim()) console.error('\n' + extrait + '\n');
  console.error(`Journal complet : migrations/journaux/${path.basename(dossierJournal)}/`);
  console.error('Corriger ce fichier puis relancer : les morceaux déjà passés sont idempotents.');
  process.exit(1);
}

console.log(`\n${aAppliquer.length}/${aAppliquer.length} fichier(s) appliqué(s).`);

if (!SANS_VERIFICATION) {
  const etat = verifierObjets();
  if (!etat.executes) {
    console.error('\nMigrations appliquées, mais le contrôle des objets n’a pas pu être exécuté.');
    process.exit(1);
  }
  if (!etat.ok) process.exit(1);
}

console.log('\n→ Base à jour. Tester : curl -sS "https://revisy.onrender.com/v1/chapters/student?niveau=brevet&pays=BJ&classe=3%C3%A8me"');
