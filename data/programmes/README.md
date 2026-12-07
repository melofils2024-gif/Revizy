# Programmes par pays (Afrique)

Ce dossier sert à préparer l’import des programmes scolaires pour tous les pays africains.

## Règle importante

- **Ne pas inventer** un programme officiel.
- Chaque fichier doit avoir une source officielle vérifiable (`source_officielle`, `url_source`, `annee_programme`).
- `verifie: true` uniquement après vérification humaine.

## Structure

- `afrique/_manifest.json` : liste des 53 pays africains (source: `migrations/MIGRATION_19_pays_programmes.sql`).
- `afrique/<CODE>.json` : fichier programme par pays (à compléter).

## Format attendu (JSON)

```json
{
  "pays": "CI",
  "nom": "Côte d'Ivoire",
  "source_officielle": "Ministère / Office d'examen",
  "url_source": "https://...",
  "annee_programme": "2024",
  "verifie": false,
  "niveaux": {
    "brevet": {
      "matieres": {
        "Mathématiques": {
          "sequences": ["Chapitre 1", "Chapitre 2"]
        }
      }
    },
    "bac": {
      "series": {
        "A": {
          "matieres": {
            "Philosophie": {
              "sequences": ["..."]
            }
          }
        }
      }
    }
  }
}
```

## Workflow recommandé

1. **Priorité Phase 1** : BJ, CI, TG, CM, GH, GA, NG.
2. Compléter le fichier pays avec sources officielles.
3. Valider le format : `node tools/import-programmes.js --dir data/programmes/afrique --validate`.
4. Importer en staging (Supabase) seulement après validation et sauvegarde DB.
5. Générer/relire les contenus de chapitres avant publication.

## Remarques

- Le code charge déjà les programmes via Supabase (`get_curriculum_topics/chapters/sequences`) avec fallback local `contexts.js`.
- Pour “tous les pays”, la source de vérité doit être la DB, pas un gros fichier `contexts.js`.
- Vérifier la signature RPC réelle en base avant import automatique (`upsert_curriculum_sequences`, éventuel `p_pays` selon migration).