#!/usr/bin/env node
/**
 * Validation/import helper for country curriculum JSON files.
 * Default mode is validation/dry-run. No secrets are hardcoded.
 *
 * Usage:
 *   node tools/import-programmes.js --dir data/programmes/afrique --validate
 *   node tools/import-programmes.js --dir data/programmes/afrique --country CI --validate
 *   SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node tools/import-programmes.js --dir data/programmes/afrique --country CI --import
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
function getArg(name, def = null) {
  const i = args.indexOf(name);
  if (i === -1) return def;
  return args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
}
const dir = path.resolve(getArg('--dir', 'data/programmes/afrique'));
const onlyCountry = String(getArg('--country', '') || '').toUpperCase();
const doImport = args.includes('--import');
const doValidate = args.includes('--validate') || !doImport;

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function listJsonFiles(d) {
  return fs.readdirSync(d).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => path.join(d, f));
}

function validateCountry(doc, file) {
  const errors = [];
  const warn = [];
  if (!isObj(doc)) return { errors: ['JSON racine doit être un objet'], warn, stats: {} };
  for (const k of ['pays', 'nom', 'niveaux']) if (!doc[k]) errors.push(`champ manquant: ${k}`);
  if (doc.pays && String(doc.pays).toUpperCase() !== String(doc.pays)) warn.push('pays devrait être en majuscules');
  if (!doc.source_officielle) warn.push('source_officielle vide');
  if (!doc.url_source) warn.push('url_source vide');
  if (!doc.annee_programme) warn.push('annee_programme vide');
  if (doc.verifie !== true) warn.push('verifie != true (ne pas publier sans vérification)');
  const stats = { matieres: 0, sequences: 0, series: 0 };
  const niveaux = isObj(doc.niveaux) ? doc.niveaux : {};
  for (const [niv, nval] of Object.entries(niveaux)) {
    if (!isObj(nval)) { errors.push(`niveaux.${niv} doit être un objet`); continue; }
    if (isObj(nval.matieres)) {
      for (const [mat, mval] of Object.entries(nval.matieres)) {
        stats.matieres++;
        const seq = isObj(mval) && Array.isArray(mval.sequences) ? mval.sequences : [];
        if (!seq.length) warn.push(`${niv}.matieres.${mat}: sequences vides`);
        stats.sequences += seq.length;
      }
    }
    if (isObj(nval.series)) {
      for (const [serie, sval] of Object.entries(nval.series)) {
        stats.series++;
        const mats = isObj(sval) && isObj(sval.matieres) ? sval.matieres : {};
        for (const [mat, mval] of Object.entries(mats)) {
          stats.matieres++;
          const seq = isObj(mval) && Array.isArray(mval.sequences) ? mval.sequences : [];
          if (!seq.length) warn.push(`${niv}.series.${serie}.matieres.${mat}: sequences vides`);
          stats.sequences += seq.length;
        }
      }
    }
  }
  return { errors, warn, stats };
}

async function importCountry(doc) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL et SUPABASE_SERVICE_KEY requis pour --import');
  // IMPORTANT: vérifier la signature RPC réelle en base avant import.
  // Ce script fait un import "best effort" via upsert_curriculum_sequences
  // (p_niveau,p_serie,p_subject,p_sequences,p_source). Si votre RPC attend p_pays,
  // adaptez la charge utile avant usage en production.
  const endpoint = `${url.replace(/\/$/, '')}/rest/v1/rpc/upsert_curriculum_sequences`;
  const niveaux = isObj(doc.niveaux) ? doc.niveaux : {};
  let ok = 0, fail = 0;
  for (const [niv, nval] of Object.entries(niveaux)) {
    const matieres = isObj(nval.matieres) ? nval.matieres : {};
    for (const [mat, mval] of Object.entries(matieres)) {
      const seq = Array.isArray(mval.sequences) ? mval.sequences.filter(Boolean) : [];
      if (!seq.length) continue;
      const body = { p_niveau: niv, p_serie: null, p_subject: mat, p_sequences: seq, p_source: 'import' };
      const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
      if (res.ok) ok++; else { fail++; console.error('IMPORT_FAIL', doc.pays, niv, mat, res.status, await res.text()); }
    }
    const series = isObj(nval.series) ? nval.series : {};
    for (const [serie, sval] of Object.entries(series)) {
      const mats = isObj(sval.matieres) ? sval.matieres : {};
      for (const [mat, mval] of Object.entries(mats)) {
        const seq = Array.isArray(mval.sequences) ? mval.sequences.filter(Boolean) : [];
        if (!seq.length) continue;
        const body = { p_niveau: niv, p_serie: serie, p_subject: mat, p_sequences: seq, p_source: 'import' };
        const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
        if (res.ok) ok++; else { fail++; console.error('IMPORT_FAIL', doc.pays, niv, serie, mat, res.status, await res.text()); }
      }
    }
  }
  return { ok, fail };
}

(async () => {
  if (!fs.existsSync(dir)) { console.error('Dossier introuvable:', dir); process.exit(2); }
  const files = listJsonFiles(dir).filter(f => !onlyCountry || path.basename(f, '.json').toUpperCase() === onlyCountry);
  let totalErrors = 0; let totalWarn = 0;
  for (const file of files) {
    const doc = readJson(file);
    const { errors, warn, stats } = validateCountry(doc, file);
    totalErrors += errors.length; totalWarn += warn.length;
    const label = `${doc.pays || path.basename(file)} - ${doc.nom || ''}`.trim();
    console.log(`\n== ${label} ==`);
    console.log(`  file: ${path.relative(process.cwd(), file)}`);
    console.log(`  stats: matieres=${stats.matieres} series=${stats.series} sequences=${stats.sequences}`);
    for (const e of errors) console.log(`  ERROR: ${e}`);
    for (const w of warn.slice(0, 8)) console.log(`  WARN: ${w}`);
    if (warn.length > 8) console.log(`  WARN: ... +${warn.length - 8} autres`);
    if (doImport && errors.length === 0) {
      const r = await importCountry(doc);
      console.log(`  import: ok=${r.ok} fail=${r.fail}`);
      if (r.fail) totalErrors += r.fail;
    }
  }
  console.log(`\nRésumé: ${files.length} fichier(s), ${totalErrors} erreur(s), ${totalWarn} avertissement(s), mode=${doImport ? 'import' : 'validate/dry-run'}`);
  if (totalErrors) process.exit(1);
})().catch(e => { console.error(e); process.exit(2); });
