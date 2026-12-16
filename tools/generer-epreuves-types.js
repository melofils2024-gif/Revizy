/**
 * tools/generer-epreuves-types.js
 *
 * Fabrique les épreuves types Revisy (PDF + Word) et leur catalogue.
 *
 * Les documents sont ÉCRITS PAR NOUS (document original) : on peut donc les
 * héberger et les distribuer. Rien n'est téléchargé depuis un site tiers.
 *
 * Usage : node tools/generer-epreuves-types.js
 * Sortie : epreuves/types/*.pdf, epreuves/types/*.docx, epreuves/types/catalogue.json
 */

const fs = require('fs');
const path = require('path');
const { rendreBlocsPdf } = require('./lib/pdf-mini.js');
const { creerDocx } = require('./lib/docx-mini.js');
const { DOCUMENTS } = require('./epreuves-types/index.js');

const ROOT = path.resolve(__dirname, '..');
const SORTIE = path.join(ROOT, 'epreuves', 'types');

function main() {
  fs.mkdirSync(SORTIE, { recursive: true });

  const catalogue = [];

  // Catalogue compact : les grands blocs répétés (sources, source, programme)
  // sont stockés une seule fois dans des registres, et chaque document n'en
  // garde qu'une référence courte (« g0 », « s1 », « p2 »). Sans cela, le
  // catalogue dépasserait 500 Mo avec plus de 130 000 documents.
  const sourcesGroupes = [];
  const indexGroupeSources = new Map();
  const sourcesUniques = [];
  const indexSource = new Map();
  const programmes = [];
  const indexProgramme = new Map();
  const refGroupeSources = (groupe) => {
    const cle = JSON.stringify(groupe);
    if (!indexGroupeSources.has(cle)) {
      indexGroupeSources.set(cle, sourcesGroupes.length);
      sourcesGroupes.push(groupe);
    }
    return 'g' + indexGroupeSources.get(cle);
  };
  const refSource = (source) => {
    const cle = JSON.stringify(source);
    if (!indexSource.has(cle)) {
      indexSource.set(cle, sourcesUniques.length);
      sourcesUniques.push(source);
    }
    return 's' + indexSource.get(cle);
  };
  const refProgramme = (programme) => {
    if (!programme) return null;
    const cle = JSON.stringify(programme);
    if (!indexProgramme.has(cle)) {
      indexProgramme.set(cle, programmes.length);
      programmes.push(programme);
    }
    return 'p' + indexProgramme.get(cle);
  };

  for (const document of DOCUMENTS) {
    const base = path.join(SORTIE, document.fichier);

    const pdf = rendreBlocsPdf(document.blocs, {
      titre: document.titre,
      sujet: `${document.matiere} — ${document.examen} ${document.classe || ''}`.trim()
    });
    fs.writeFileSync(base + '.pdf', pdf);

    const docx = creerDocx({ titre: document.titre, blocs: document.blocs });
    fs.writeFileSync(base + '.docx', docx);

    catalogue.push({
      id: document.id,
      fichier: document.fichier,
      titre: document.titre,
      description: document.description || '',
      examen: document.examen,
      niveau: document.niveau,
      classe: document.classe || null,
      serie: document.serie || null,
      annee: document.annee,
      matiere: document.matiere,
      type: document.type,
      // Nature : absente pour la session nationale (documents historiques).
      ...(document.nature ? { nature: document.nature } : {}),
      source: refSource({ nom: document.sourceNom, url: document.sourceUrl, licence: document.licence }),
      sources: refGroupeSources(Array.isArray(document.sources) ? document.sources : []),
      programme: refProgramme(document.programme || null),
      formats: [
        { format: 'pdf', nom: document.fichier + '.pdf', octets: pdf.length },
        { format: 'docx', nom: document.fichier + '.docx', octets: docx.length }
      ]
    });

    console.log(`✓ ${document.fichier}.pdf (${pdf.length} o) + .docx (${docx.length} o)`);
  }

  fs.writeFileSync(
    path.join(SORTIE, 'catalogue.json'),
    // Minifié : le catalogue pèse plusieurs dizaines de Mo, l'indentation
    // n'apportait rien et multipliait le poids par deux.
    JSON.stringify({
      genereLe: new Date().toISOString().slice(0, 10),
      sourcesGroupes,
      sourcesUniques,
      programmes,
      documents: catalogue
    }),
    'utf8'
  );
  console.log(`\n${catalogue.length} document(s) — catalogue : epreuves/types/catalogue.json`);
}

main();
