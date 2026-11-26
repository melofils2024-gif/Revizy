// ============================================================
// Revisy — contexts.js
// Registre des contextes nationaux (systèmes éducatifs, devise,
// paiements, textes).
//
// Le site est né pour le Bénin mais vise l'Afrique de l'Ouest
// puis l'international. Toute donnée propre à un pays vit ici :
// ajouter un pays = ajouter une entrée dans CONTEXTS (et son
// contenu dans la base / l'admin), sans toucher au reste du code.
//
// Ce module fonctionne des deux côtés (Node ET navigateur).
// ============================================================
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Revisy_CONTEXTS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Contenu du programme officiel (structures de chapitres) ─────
  // Curriculums des séries A/B/C/D/G du BAC et du Brevet 3ème.
  const CURRICULUM_BENIN = {
    bac: {
      'Mathématiques': {
        C: ['Suites numériques et récurrence', 'Calcul vectoriel et produit scalaire', 'Fonctions exponentielles et logarithmes', 'Primitives et intégrales', 'Équations différentielles', 'Nombres complexes', 'Probabilités et statistiques', 'Géométrie dans l\'espace'],
        D: ['Suites numériques et récurrence', 'Calcul vectoriel et produit scalaire', 'Fonctions exponentielles et logarithmes', 'Primitives et intégrales', 'Probabilités et statistiques', 'Géométrie dans l\'espace'],
        A: ['Dénombrement', 'Statistiques descriptives', 'Suites arithmétiques', 'Suites géométriques', 'Limites et continuité', 'Dérivation et étude de fonctions', 'Probabilités sur un univers fini', 'Variables aléatoires et lois de probabilité'],
        B: ['Suites arithmétiques et géométriques', 'Dénombrement', 'Limites et Continuité', 'Dérivation et Étude Complète de Fonctions', 'Fonction Logarithme Népérien', 'Fonction Exponentielle', 'Statistiques Descriptives à Deux Variables', 'Probabilités'],
        G: ['Statistiques descriptives : séries à une variable', 'Statistiques à deux variables et ajustement affine', 'Intérêts simples et escompte commercial', 'Intérêts composés et annuités', 'Fonctions numériques pour la gestion', 'Logarithmes, exponentielles et croissance', 'Dénombrement et combinaisons', 'Probabilités et variables aléatoires']
      },
      'Physique-Chimie': {
        C: ['Cinématique et dynamique du point matériel — Lois de Newton', 'Mouvements dans les champs E et B uniformes et champ de gravitation', 'Cinétique chimique : Vitesse de réaction et facteurs cinétiques', 'Équilibres acido-basiques, pH-métrie, solutions tampons et dosages', 'Systèmes oscillants mécaniques et phénomène de résonance', 'Circuits RLC et oscillations électriques libres ou forcées', 'Fonctions organiques oxygénées : Alcools, composés carbonylés et acides', 'Estérification, saponification, polymères et composés azotés', 'Propagation des ondes mécaniques et diffraction', 'Optique ondulatoire : Interférences lumineuses et dispersion', 'Noyaux atomiques, radioactivité et réactions nucléaires', 'Niveaux d\'énergie de l\'atome, spectres et effet photoélectrique'],
        D: ['Cinématique et dynamique du point matériel — Lois de Newton', 'Mouvements dans les champs E et B uniformes et champ de gravitation', 'Cinétique chimique : Vitesse de réaction et facteurs cinétiques', 'Équilibres acido-basiques, pH-métrie, solutions tampons et dosages', 'Systèmes oscillants mécaniques et phénomène de résonance', 'Circuits RLC et oscillations électriques libres ou forcées', 'Fonctions organiques oxygénées : Alcools, composés carbonylés et acides', 'Estérification, saponification, polymères et composés azotés', 'Propagation des ondes mécaniques et diffraction', 'Optique ondulatoire : Interférences lumineuses et dispersion', 'Noyaux atomiques, radioactivité et réactions nucléaires', 'Niveaux d\'énergie de l\'atome, spectres et effet photoélectrique'],
      },
      'SVT': {
        C: ['Génétique formelle : Monohybridisme et dihybridisme', 'Génétique humaine et anomalies chromosomiques', 'Biologie moléculaire : ADN, réplication et synthèse des protéines', 'Immunologie : Coopération cellulaire et réponse adaptative', 'Neurophysiologie : Message nerveux et transmission synaptique', 'Régulation hormonale de la reproduction', 'Écologie des populations et flux de matière / énergie', 'Géologie : Tectonique des plaques et phénomènes associés'],
        D: ['Génétique formelle : Monohybridisme et dihybridisme', 'Génétique humaine et anomalies chromosomiques', 'Biologie moléculaire : ADN, réplication et synthèse des protéines', 'Immunologie : Coopération cellulaire et réponse adaptative', 'Neurophysiologie : Message nerveux et transmission synaptique', 'Régulation hormonale de la reproduction', 'Écologie des populations et flux de matière / énergie', 'Géologie : Tectonique des plaques et phénomènes associés'],
        A: ['Génétique humaine de base et transmission des caractères', 'Santé et hygiène : maladies infectieuses et immunité', 'Alimentation, nutrition et équilibre physiologique', 'Écologie, environnement et développement durable'],
      },
      'Philosophie': {
        A: ['La conscience, l\'inconscient et le sujet', 'Autrui, l\'intersubjectivité et la reconnaissance', 'Le désir, le bonheur et les passions', 'La liberté et le déterminisme', 'La raison, le réel et la vérité', 'Le travail, la technique et la nature', 'L\'État, la justice et le droit', 'La philosophie africaine : Histoire, débats et enjeux'],
        C: ['La conscience et la liberté', 'La raison et le réel', 'L\'État et la justice', 'Le travail et la technique'],
        D: ['La conscience et la liberté', 'La raison et le réel', 'L\'État et la justice', 'Le travail et la technique'],
        B: ['La conscience, la liberté et le sujet', 'Le travail, la technique et la société', 'L\'État, la justice et le droit', 'La raison et la vérité'],
        G: ['La conscience, la liberté et le travail', 'L\'État, la justice et le droit', 'La technique et la nature', 'La vérité et la morale']
      },
      'Français & Littérature': {
        A: ['La dissertation littéraire et philosophique', 'Le commentaire composé littéraire', 'Les grands mouvements littéraires : Du Classicisme aux Lumières', 'Du Romantisme au Réalisme et Symbolisme', 'La Négritude et les pionniers de la littérature négro-africaine', 'Le roman et le théâtre contemporains d\'Afrique', 'Les maîtres des lettres béninoises', 'Rhétorique, stylistique et analyse du discours'],
        C: ['La dissertation littéraire et l\'argumentation', 'Le commentaire composé littéraire', 'La littérature africaine engagée et les lettres béninoises'],
        D: ['La dissertation littéraire et l\'argumentation', 'Le commentaire composé littéraire', 'La littérature africaine engagée et les lettres béninoises'],
        B: ['La dissertation littéraire', 'Le commentaire composé', 'Littérature africaine et francophone contemporaine'],
        G: ['La dissertation littéraire', 'Le commentaire de texte', 'Littérature africaine et béninoise']
      },
      'Histoire-Géographie': {
        A: ['Les relations internationales de 1945 à la fin de la Guerre froide', 'Les décolonisations en Asie et en Afrique et le Tiers-Monde', 'L\'Afrique contemporaine : De l\'indépendance aux démocraties', 'La mondialisation contemporaine : Acteurs, flux et réseaux', 'Les pôles de puissance de l\'espace mondial', 'Les pays du Sud et l\'Afrique face à la mondialisation', 'Le Bénin : Organisation spatiale et atouts géostratégiques', 'Enjeux géopolitiques contemporains et environnement'],
        C: ['Les relations internationales de 1945 à nos jours', 'La mondialisation contemporaine et ses acteurs', 'Le Bénin et l\'Afrique dans l\'espace mondial'],
        D: ['Les relations internationales de 1945 à nos jours', 'La mondialisation contemporaine et ses acteurs', 'Le Bénin et l\'Afrique dans l\'espace mondial'],
        B: ['Relations internationales et décolonisation', 'La mondialisation économique et flux mondiaux', 'L\'Afrique contemporaine et le Bénin'],
        G: ['Le monde de 1945 à 1991 : Bipolarisation, Guerre froide et crises', 'Le monde depuis 1991 : Fin de la bipolarité et nouvelles puissances', 'L\'Afrique de la décolonisation aux transitions démocratiques', 'Le Bénin contemporain : Du Dahomey au renouveau démocratique', 'La mondialisation : Acteurs, flux commerciaux et financiers', 'Les espaces économiques majeurs : Triade et émergents', 'Le Bénin : Organisation spatiale, PAC et GDIZ', 'L\'intégration régionale ouest-africaine : UEMOA et CEDEAO']
      },
      'Anglais': {
        A: ['Compréhension écrite et orale', 'Expression écrite : essay et letter writing', 'Grammaire anglaise avancée', 'Civilisation anglophone', 'Vocabulaire thématique'],
        C: ['Compréhension et expression écrite', 'Grammaire anglaise', 'Vocabulaire thématique'],
        D: ['Compréhension et expression écrite', 'Grammaire anglaise', 'Vocabulaire thématique'],
        B: ['Compréhension et expression écrite', 'Grammaire anglaise', 'Vocabulaire thématique'],
        G: ['Compréhension et expression écrite', 'Grammaire anglaise', 'Vocabulaire thématique']
      },
      // LV2 : espagnol et allemand (secondes langues étrangères enseignées
      // au Bénin depuis la 3e, et en série littéraire A / série B au lycée).
      'Espagnol': {
        A: ['Compréhension orale et écrite : documents authentiques', 'Expression écrite : essai argumenté et correspondance', 'Grammaire espagnole avancée : subordonnées et concordance des temps', 'Civilisation hispanique : histoire, société et cultures', 'Vocabulaire thématique et argumentation'],
        B: ['Compréhension et expression écrite', 'Grammaire espagnole : cohérence et argumentation', 'Vocabulaire thématique']
      },
      'Allemand': {
        A: ['Compréhension orale et écrite : documents authentiques', 'Expression écrite : essai argumenté et correspondance', 'Grammaire allemande avancée : subordonnées et construction passive', 'Civilisation germanophone : histoire, société et cultures', 'Vocabulaire thématique et argumentation'],
        B: ['Compréhension et expression écrite', 'Grammaire allemande : cohérence et argumentation', 'Vocabulaire thématique']
      },
      'Économie': {
        B: ['Introduction à l\'économie et aux systèmes économiques', 'Offre, demande et marché', 'Monnaie et financement de l\'économie', 'Commerce international', 'Développement économique et croissance', 'Économie du Bénin et de l\'UEMOA'],
        G: ['Introduction à l\'économie', 'Marché et prix', 'Monnaie et financement', 'Commerce international']
      },
      'Comptabilité': {
        G: ['Comptabilité générale : plan comptable SYSCOHADA', 'Bilan et compte de résultat', 'Opérations commerciales et TVA', 'Amortissements et provisions', 'Rapprochement bancaire', 'Comptabilité analytique de base']
      }
    },
    brevet: {
      'Mathématiques': ['Calcul littéral et équations du premier degré', 'Systèmes d\'équations', 'Fonctions linéaires et affines', 'Géométrie plane : triangles, cercles, transformations', 'Statistiques et probabilités', 'Théorème de Pythagore et trigonométrie', 'Volumes et aires'],
      'Physique-Chimie-Technologie': ['Électricité : circuit série et parallèle, loi d\'Ohm', 'Optique : lumière, réflexion, réfraction', 'Mécanique : vitesse, forces', 'Chimie : atomes, molécules, solutions', 'Technologie : systèmes techniques'],
      'SVT': ['Cellule et organisation du vivant', 'Digestion et nutrition', 'Respiration et circulation sanguine', 'Système nerveux et reproduction', 'Génétique de base', 'Immunologie simplifiée', 'Écologie et environnement'],
      'Français': ['Lecture et compréhension de texte', 'Grammaire : nature et fonction, conjugaison', 'Orthographe et vocabulaire', 'Rédaction : récit, description, lettre', 'Expression orale'],
      'Histoire-Géographie': ['Histoire du Bénin : royaumes et colonisation', 'Indépendance et histoire contemporaine du Bénin', 'Géographie du Bénin : milieux naturels, population', 'Afrique : organisations et défis', 'Mondialisation'],
      'Anglais': ['Vocabulaire du quotidien et thématique', 'Grammaire : temps, modaux, questions', 'Compréhension de textes simples', 'Expression écrite : phrases et petits textes'],
      // LV2 : espagnol et allemand, enseignés à partir de la 3e (BEPC).
      'Espagnol': ['Alphabet, sons et orthographe de l\'espagnol', 'Salutations, présentations et échanges courants', 'Grammaire de base : genres, articles et adjectifs', 'Verbes : présent, imparfait et futur proche', 'Vocabulaire et expressions du quotidien et de la vie scolaire', 'Compréhension et expression : textes simples, dialogue et rédaction courte'],
      'Allemand': ['Alphabet, sons et orthographe de l\'allemand', 'Salutations, présentations et formule de politesse', 'Grammaire de base : genre, article et déclinaison des adjectifs', 'Verbes : présent, prétérit et futur proche', 'Vocabulaire et expressions du quotidien et de la vie scolaire', 'Compréhension et expression : textes simples, dialogue et rédaction courte'],
      'Lecture / Dictée': ['Techniques de lecture à voix haute', 'Règles d\'orthographe et dictée', 'Compréhension de textes variés', 'Vocabulaire contextuel']
    }
  };

  // ── Matières par niveau et série (cartes du catalogue) ──────────
  const MATIERES_BENIN = {
    bac: {
      A: [
        { name: 'Français & Littérature', icon: '📚' },
        { name: 'Philosophie', icon: '🧠' },
        { name: 'Anglais', icon: '🔤' },
        { name: 'Espagnol', icon: '🇪🇸' },
        { name: 'Allemand', icon: '🇩🇪' },
        { name: 'Histoire-Géographie', icon: '🗺️' },
        { name: 'Mathématiques', icon: '📐' },
        { name: 'SVT', icon: '🧬' }
      ],
      B: [
        { name: 'Économie', icon: '📊' },
        { name: 'Histoire-Géographie', icon: '🗺️' },
        { name: 'Mathématiques', icon: '📐' },
        { name: 'Français & Littérature', icon: '📚' },
        { name: 'Philosophie', icon: '🧠' },
        { name: 'Anglais', icon: '🔤' },
        { name: 'Espagnol', icon: '🇪🇸' },
        { name: 'Allemand', icon: '🇩🇪' }
      ],
      C: [
        { name: 'Mathématiques', icon: '📐' },
        { name: 'Physique-Chimie', icon: '🧪' },
        { name: 'SVT', icon: '🧬' },
        { name: 'Philosophie', icon: '🧠' },
        { name: 'Français & Littérature', icon: '📚' },
        { name: 'Histoire-Géographie', icon: '🗺️' },
        { name: 'Anglais', icon: '🔤' }
      ],
      D: [
        { name: 'SVT', icon: '🧬' },
        { name: 'Mathématiques', icon: '📐' },
        { name: 'Physique-Chimie', icon: '🧪' },
        { name: 'Philosophie', icon: '🧠' },
        { name: 'Français & Littérature', icon: '📚' },
        { name: 'Histoire-Géographie', icon: '🗺️' },
        { name: 'Anglais', icon: '🔤' }
      ],
      G: [
        { name: 'Comptabilité', icon: '💼' },
        { name: 'Économie', icon: '📊' },
        { name: 'Mathématiques', icon: '📐' },
        { name: 'Français & Littérature', icon: '📚' },
        { name: 'Philosophie', icon: '🧠' },
        { name: 'Histoire-Géographie', icon: '🗺️' },
        { name: 'Anglais', icon: '🔤' }
      ]
    },
    brevet: [
      { name: 'Mathématiques', icon: '📐' },
      { name: 'Physique-Chimie-Technologie', icon: '🧪' },
      { name: 'SVT', icon: '🧬' },
      { name: 'Français', icon: '📚' },
      { name: 'Histoire-Géographie', icon: '🗺️' },
      { name: 'Anglais', icon: '🔤' },
      { name: 'Espagnol', icon: '🇪🇸' },
      { name: 'Allemand', icon: '🇩🇪' },
      { name: 'Lecture / Dictée', icon: '📝' }
    ]
  };

  // ── Registre des contextes ───────────────────────────────────────
  // Clé = code pays ISO 3166-1 alpha-2 en majuscules.
  // Clé = code pays ISO 3166-1 alpha-2 en majuscules.
    const CURRICULUM_CIV = {
    "bac": {
      "Math\u00e9matiques": {
      "A1": ["\u00c9tude de fonctions polyn\u00f4mes et de fonctions rationnelles", "Probabilit\u00e9 et variable al\u00e9atoire", "Primitives et calcul int\u00e9gral", "Fonction logarithme n\u00e9p\u00e9rien", "Fonction exponentielle n\u00e9p\u00e9rienne", "Suites num\u00e9riques", "Statistique \u00e0 deux variables"],
      "A2": ["\u00c9tude de fonctions polyn\u00f4mes et de fonctions rationnelles", "Probabilit\u00e9 et variable al\u00e9atoire", "Primitives et calcul int\u00e9gral", "Fonction logarithme n\u00e9p\u00e9rien", "Fonction exponentielle n\u00e9p\u00e9rienne", "Suites num\u00e9riques", "Statistique \u00e0 deux variables"],
      "C": ["Barycentre et lignes de niveaux", "Limites et continuit\u00e9", "Divisibilit\u00e9 dans \u2124", "D\u00e9rivabilit\u00e9 et \u00e9tude de fonctions", "G\u00e9om\u00e9trie analytique de l\u2019espace", "D\u00e9nombrement", "Probabilit\u00e9 conditionnelle et variable al\u00e9atoire", "Fonctions logarithmes", "Nombres complexes", "PPCM et PGCD de deux entiers relatifs", "Suites num\u00e9riques", "Isom\u00e9tries du plan", "Calcul int\u00e9gral", "Similitudes directes du plan", "Nombres complexes et g\u00e9om\u00e9trie du plan", "Statistique \u00e0 deux variables", "\u00c9quations diff\u00e9rentielles"],
      "D": ["Limites et continuit\u00e9", "Probabilit\u00e9 conditionnelle et variable al\u00e9atoire", "D\u00e9rivabilit\u00e9 et \u00e9tude de fonctions", "Primitives", "Fonctions logarithmes", "Fonctions exponentielles et fonctions puissances", "Nombres complexes", "Calcul int\u00e9gral", "Nombres complexes et g\u00e9om\u00e9trie du plan", "Suites num\u00e9riques", "Statistique \u00e0 deux variables", "\u00c9quations diff\u00e9rentielles"]
      },
      "Fran\u00e7ais": {
      "A1": ["\u00c9tude d\u2019une \u0153uvre int\u00e9grale", "L\u2019\u00e9nonciation", "Les outils de l\u2019argumentation", "La s\u00e9mantique", "La focalisation", "Les tonalit\u00e9s litt\u00e9raires", "Les valeurs des temps verbaux", "Questions + R\u00e9sum\u00e9 +", "Les figures de style ou de rh\u00e9torique", "Le rythme dans le texte po\u00e9tique et dans la prose", "Pr\u00e9paration \u00e0 l\u2019Oral du Baccalaur\u00e9at", "RESUME DU TEXTE ARGUMENTATIF", "LE COMMENTAIRE COMPOSE", "La Dissertation litt\u00e9raire"],
      "A2": ["\u00c9tude d\u2019une \u0153uvre int\u00e9grale", "L\u2019\u00e9nonciation", "Les outils de l\u2019argumentation", "La s\u00e9mantique", "La focalisation", "Les tonalit\u00e9s litt\u00e9raires", "Les valeurs des temps verbaux", "Questions + R\u00e9sum\u00e9 +", "Les figures de style ou de rh\u00e9torique", "Le rythme dans le texte po\u00e9tique et dans la prose", "Pr\u00e9paration \u00e0 l\u2019Oral du Baccalaur\u00e9at", "RESUME DU TEXTE ARGUMENTATIF", "LE COMMENTAIRE COMPOSE", "La Dissertation litt\u00e9raire"],
      "C": ["\u00c9tude d\u2019une \u0153uvre int\u00e9grale", "L\u2019\u00e9nonciation", "Les outils de l\u2019argumentation", "La s\u00e9mantique", "La focalisation", "Les tonalit\u00e9s litt\u00e9raires", "Les valeurs des temps verbaux", "Questions + R\u00e9sum\u00e9 +", "Les figures de style ou de rh\u00e9torique", "Le rythme dans le texte po\u00e9tique et dans la prose", "Pr\u00e9paration \u00e0 l\u2019Oral du Baccalaur\u00e9at", "RESUME DU TEXTE ARGUMENTATIF", "LE COMMENTAIRE COMPOSE", "La Dissertation litt\u00e9raire"],
      "D": ["\u00c9tude d\u2019une \u0153uvre int\u00e9grale", "L\u2019\u00e9nonciation", "Les outils de l\u2019argumentation", "La s\u00e9mantique", "La focalisation", "Les tonalit\u00e9s litt\u00e9raires", "Les valeurs des temps verbaux", "Questions + R\u00e9sum\u00e9 +", "Les figures de style ou de rh\u00e9torique", "Le rythme dans le texte po\u00e9tique et dans la prose", "Pr\u00e9paration \u00e0 l\u2019Oral du Baccalaur\u00e9at", "RESUME DU TEXTE ARGUMENTATIF", "LE COMMENTAIRE COMPOSE", "La Dissertation litt\u00e9raire"]
      },
      "Philosophie": {
      "A1": ["Les m\u00e9thodologies", "La dissertation philosophique", "Le commentaire de texte philosophique", "Les conditions de la libert\u00e9", "La connaissance de l\u2019homme", "La vie en soci\u00e9t\u00e9", "Dieu et la religion", "Les conditions du bonheur", "L\u2019histoire de l\u2019humanit\u00e9", "La valeur de la philosophie", "Progr\u00e8s et bonheur", "Les conditions d\u2019\u00e9laboration de la v\u00e9rit\u00e9", "Langage et v\u00e9rit\u00e9", "La connaissance scientifique", "Le progr\u00e8s et le bonheur"],
      "A2": ["Les m\u00e9thodologies", "La dissertation philosophique", "Le commentaire de texte philosophique", "Les conditions de la libert\u00e9", "La connaissance de l\u2019homme", "La vie en soci\u00e9t\u00e9", "Dieu et la religion", "Les conditions du bonheur", "L\u2019histoire de l\u2019humanit\u00e9", "La valeur de la philosophie", "Progr\u00e8s et bonheur", "Les conditions d\u2019\u00e9laboration de la v\u00e9rit\u00e9", "Langage et v\u00e9rit\u00e9", "La connaissance scientifique", "Le progr\u00e8s et le bonheur"],
      "C": ["Les m\u00e9thodologies", "La dissertation philosophique", "Le commentaire de texte philosophique", "Les conditions de la libert\u00e9", "La connaissance de l\u2019homme", "La vie en soci\u00e9t\u00e9", "Dieu et la religion", "Les conditions du bonheur", "La valeur de la philosophie", "Progr\u00e8s et bonheur", "Les conditions d\u2019\u00e9laboration de la connaissance", "Langage et v\u00e9rit\u00e9", "La connaissance scientifique", "Le progr\u00e8s et le bonheur", "Les conditions du progr\u00e8s", "Les conditions d\u2019\u00e9laboration de la v\u00e9rit\u00e9"],
      "D": ["Les m\u00e9thodologies", "La dissertation philosophique", "Le commentaire de texte philosophique", "Les conditions de la libert\u00e9", "La connaissance de l\u2019homme", "La vie en soci\u00e9t\u00e9", "Dieu et la religion", "Les conditions du bonheur", "La valeur de la philosophie", "Progr\u00e8s et bonheur", "Les conditions d\u2019\u00e9laboration de la connaissance", "Langage et v\u00e9rit\u00e9", "La connaissance scientifique", "Le progr\u00e8s et le bonheur", "Les conditions du progr\u00e8s", "Les conditions d\u2019\u00e9laboration de la v\u00e9rit\u00e9"]
      },
      "Histoire-G\u00e9ographie": {
      "A1": ["LES RELATIONS INTERNATIONALES DE 1945 A NOS JOURS", "L\u2019ONU", "L\u2019\u00e8re de la bipolarisation de 1947 \u00e0 1991", "De la fin de la guerre froide vers un monde multipolaire", "La mont\u00e9e des nationalismes en Afrique", "L\u2019accession de la C\u00f4te d\u2019Ivoire \u00e0 l\u2019ind\u00e9pendance", "L\u2019accession de l\u2019Alg\u00e9rie \u00e0 l\u2019ind\u00e9pendance", "L\u2019Union Africaine", "CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyance et valeurs dominantes dans le monde occidental", "Les mutations contemporaines de la civilisation n\u00e9gro-africaine", "HORAIRE", "Croyances et valeurs", "LES RELATIONS INTERNATIONALES DE 1945 A JOURS", "LES CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyances et Valeurs dans le monde occidental", "LA C\u00d4TE D\u2019IVOIRE : ETUDE ECONOMIQUE", "Les fondements du d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "Les secteurs d\u2019activit\u00e9s \u00e9conomiques de la C\u00f4te d\u2019Ivoire", "Les probl\u00e8mes de d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "LA FRANCE : UNE PUISSANCE EUROPEENNE ET MONDIALE", "Les fondements de l\u2019\u00e9conomie de la France", "La France : une \u00e9conomie domin\u00e9e par le tertiaire", "LA COREE DU SUD : UN EXEMPLE DE PAYS EMERGENT", "Les fondements du d\u00e9veloppement \u00e9conomique de la Cor\u00e9e du sud", "La Cor\u00e9e du Sud : une puissance \u00e9conomique \u00e9mergente", "REGROUPEMENT ET COOPERATION ECONOMIQUE", "La CEDEAO : une organisation r\u00e9gionale \u00e0 caract\u00e8re \u00e9conomique", "Les relations UE/ACP : un exemple de coop\u00e9ration nord-sud"],
      "A2": ["LES RELATIONS INTERNATIONALES DE 1945 A NOS JOURS", "L\u2019ONU", "L\u2019\u00e8re de la bipolarisation de 1947 \u00e0 1991", "De la fin de la guerre froide vers un monde multipolaire", "La mont\u00e9e des nationalismes en Afrique", "L\u2019accession de la C\u00f4te d\u2019Ivoire \u00e0 l\u2019ind\u00e9pendance", "L\u2019accession de l\u2019Alg\u00e9rie \u00e0 l\u2019ind\u00e9pendance", "L\u2019Union Africaine", "CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyance et valeurs dominantes dans le monde occidental", "Les mutations contemporaines de la civilisation n\u00e9gro-africaine", "HORAIRE", "Croyances et valeurs", "LES RELATIONS INTERNATIONALES DE 1945 A JOURS", "LES CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyances et Valeurs dans le monde occidental", "LA C\u00d4TE D\u2019IVOIRE : ETUDE ECONOMIQUE", "Les fondements du d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "Les secteurs d\u2019activit\u00e9s \u00e9conomiques de la C\u00f4te d\u2019Ivoire", "Les probl\u00e8mes de d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "LA FRANCE : UNE PUISSANCE EUROPEENNE ET MONDIALE", "Les fondements de l\u2019\u00e9conomie de la France", "La France : une \u00e9conomie domin\u00e9e par le tertiaire", "LA COREE DU SUD : UN EXEMPLE DE PAYS EMERGENT", "Les fondements du d\u00e9veloppement \u00e9conomique de la Cor\u00e9e du sud", "La Cor\u00e9e du Sud : une puissance \u00e9conomique \u00e9mergente", "REGROUPEMENT ET COOPERATION ECONOMIQUE", "La CEDEAO : une organisation r\u00e9gionale \u00e0 caract\u00e8re \u00e9conomique", "Les relations UE/ACP : un exemple de coop\u00e9ration nord-sud"],
      "C": ["LES RELATIONS INTERNATIONALES DE 1945 A NOS JOURS", "L\u2019ONU", "L\u2019\u00e8re de la bipolarisation de 1947 \u00e0 1991", "De la fin de la guerre froide vers un monde multipolaire", "La mont\u00e9e des nationalismes en Afrique", "L\u2019accession de la C\u00f4te d\u2019Ivoire \u00e0 l\u2019ind\u00e9pendance", "L\u2019accession de l\u2019Alg\u00e9rie \u00e0 l\u2019ind\u00e9pendance", "L\u2019Union Africaine", "CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyance et valeurs dominantes dans le monde occidental", "Les mutations contemporaines de la civilisation n\u00e9gro-africaine", "HORAIRE", "Croyances et valeurs", "LES RELATIONS INTERNATIONALES DE 1945 A JOURS", "LES CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyances et Valeurs dans le monde occidental", "LA C\u00d4TE D\u2019IVOIRE : ETUDE ECONOMIQUE", "Les fondements du d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "Les secteurs d\u2019activit\u00e9s \u00e9conomiques de la C\u00f4te d\u2019Ivoire", "Les probl\u00e8mes de d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "LA FRANCE : UNE PUISSANCE EUROPEENNE ET MONDIALE", "Les fondements de l\u2019\u00e9conomie de la France", "La France : une \u00e9conomie domin\u00e9e par le tertiaire", "LA COREE DU SUD : UN EXEMPLE DE PAYS EMERGENT", "Les fondements du d\u00e9veloppement \u00e9conomique de la Cor\u00e9e du sud", "La Cor\u00e9e du Sud : une puissance \u00e9conomique \u00e9mergente", "REGROUPEMENT ET COOPERATION ECONOMIQUE", "La CEDEAO : une organisation r\u00e9gionale \u00e0 caract\u00e8re \u00e9conomique", "Les relations UE/ACP : un exemple de coop\u00e9ration nord-sud"],
      "D": ["LES RELATIONS INTERNATIONALES DE 1945 A NOS JOURS", "L\u2019ONU", "L\u2019\u00e8re de la bipolarisation de 1947 \u00e0 1991", "De la fin de la guerre froide vers un monde multipolaire", "La mont\u00e9e des nationalismes en Afrique", "L\u2019accession de la C\u00f4te d\u2019Ivoire \u00e0 l\u2019ind\u00e9pendance", "L\u2019accession de l\u2019Alg\u00e9rie \u00e0 l\u2019ind\u00e9pendance", "L\u2019Union Africaine", "CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyance et valeurs dominantes dans le monde occidental", "Les mutations contemporaines de la civilisation n\u00e9gro-africaine", "HORAIRE", "Croyances et valeurs", "LES RELATIONS INTERNATIONALES DE 1945 A JOURS", "LES CROYANCES ET VALEURS DANS LE MONDE D\u2019AUJOURD\u2019HUI", "Croyances et Valeurs dans le monde occidental", "LA C\u00d4TE D\u2019IVOIRE : ETUDE ECONOMIQUE", "Les fondements du d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "Les secteurs d\u2019activit\u00e9s \u00e9conomiques de la C\u00f4te d\u2019Ivoire", "Les probl\u00e8mes de d\u00e9veloppement \u00e9conomique de la C\u00f4te d\u2019Ivoire", "LA FRANCE : UNE PUISSANCE EUROPEENNE ET MONDIALE", "Les fondements de l\u2019\u00e9conomie de la France", "La France : une \u00e9conomie domin\u00e9e par le tertiaire", "LA COREE DU SUD : UN EXEMPLE DE PAYS EMERGENT", "Les fondements du d\u00e9veloppement \u00e9conomique de la Cor\u00e9e du sud", "La Cor\u00e9e du Sud : une puissance \u00e9conomique \u00e9mergente", "REGROUPEMENT ET COOPERATION ECONOMIQUE", "La CEDEAO : une organisation r\u00e9gionale \u00e0 caract\u00e8re \u00e9conomique", "Les relations UE/ACP : un exemple de coop\u00e9ration nord-sud"]
      },
      "Anglais": {
      "A1": ["UNITE 1: LIFESTYLE: MOVING WITH THE TIMES", "UNITE 2: FREEDOM AND CIVIL RIGHTS", "UNITE 3: DEVELOPMENT ISSUES", "UNITE 4: WHAT THE FUTURE HOLDS", "UNITE 5: MANAGING RESOURCES", "UNITE 6: CONTEMPORARY AFRICA", "UNITE 7: INTERNATIONAL ISSUES", "UNITE 8: CULTURAL DIFFERENCES", "UNITE 9: JUSTICE", "UNITE 10: DEMOGRAPHY"],
      "A2": ["UNITE 1: LIFESTYLE: MOVING WITH THE TIMES", "UNITE 2: FREEDOM AND CIVIL RIGHTS", "UNITE 3: DEVELOPMENT ISSUES", "UNITE 4: WHAT THE FUTURE HOLDS", "UNITE 5: MANAGING RESOURCES", "UNITE 6: CONTEMPORARY AFRICA", "UNITE 7: INTERNATIONAL ISSUES", "UNITE 8: CULTURAL DIFFERENCES", "UNITE 9: JUSTICE", "UNITE 10: DEMOGRAPHY"],
      "C": ["UNITE 1: LIFESTYLE: MOVING WITH THE TIMES", "UNITE 2: FREEDOM AND CIVIL RIGHTS", "UNITE 3: DEVELOPMENT ISSUES", "UNITE 4: WHAT THE FUTURE HOLDS", "UNITE 5: MANAGING RESOURCES", "UNITE 6: CONTEMPORARY AFRICA", "UNITE 7: INTERNATIONAL ISSUES", "UNITE 8: CULTURAL DIFFERENCES", "UNITE 9: JUSTICE", "UNITE 10: DEMOGRAPHY"],
      "D": ["UNITE 1: LIFESTYLE: MOVING WITH THE TIMES", "UNITE 2: FREEDOM AND CIVIL RIGHTS", "UNITE 3: DEVELOPMENT ISSUES", "UNITE 4: WHAT THE FUTURE HOLDS", "UNITE 5: MANAGING RESOURCES", "UNITE 6: CONTEMPORARY AFRICA", "UNITE 7: INTERNATIONAL ISSUES", "UNITE 8: CULTURAL DIFFERENCES", "UNITE 9: JUSTICE", "UNITE 10: DEMOGRAPHY"]
      },
      "Espagnol": {
      "A1": ["Activit\u00e9s de compr\u00e9hension orale", "La connaissance des r\u00e9alit\u00e9s du monde hispanique", "Activit\u00e9s d\u2019expression orale", "L\u2019\u00e9change d\u2019information", "Activit\u00e9s de compr\u00e9hension \u00e9crite", "L\u2019expression d\u2019opinion", "Activit\u00e9s d\u2019expression \u00e9crite", "L\u2019expression des \u00e9tats d\u2019\u00e2me", "L\u2019expression de l\u2019ordre", "Activit\u00e9s d\u2019expression orale ou \u00e9crite", "La technique d\u2019expression orale ou \u00e9crite", "La connaissance des r\u00e9alit\u00e9s du monde", "ACTIVITES : Compr\u00e9hension orale"],
      "A2": ["Activit\u00e9s de compr\u00e9hension orale", "La connaissance des r\u00e9alit\u00e9s du monde hispanique", "Activit\u00e9s d\u2019expression orale", "L\u2019\u00e9change d\u2019information", "Activit\u00e9s de compr\u00e9hension \u00e9crite", "L\u2019expression d\u2019opinion", "Activit\u00e9s d\u2019expression \u00e9crite", "L\u2019expression des \u00e9tats d\u2019\u00e2me", "L\u2019expression de l\u2019ordre", "Activit\u00e9s d\u2019expression orale ou \u00e9crite", "La technique d\u2019expression orale ou \u00e9crite", "La connaissance des r\u00e9alit\u00e9s du monde", "ACTIVITES : Compr\u00e9hension orale"]
      },
      "Allemand": {
      "A1": ["MITMACHEN", "Le subjonctif, le passif, les pronoms", "KEIN PROBLEM", "ALLES ILLUSION"],
      "A2": ["MITMACHEN", "Le subjonctif, le passif, les pronoms", "KEIN PROBLEM", "ALLES ILLUSION"]
      },
      "Physique-Chimie": {
      "C": ["M\u00c9CANIQUE", "CIN\u00c9MATIQUE DU POINT", "MOUVEMENT DU CENTRE D\u2019INERTIE D\u2019UN SOLIDE", "INTERACTION GRAVITATIONNELLE", "MOUVEMENTS DANS LES CHAMPS \u20d7\u20d7\ud835\udc88 et\u20d7\u20d7\u20d7\ud835\udc6c UNIFORMES", "OSCILLATIONS M\u00c9CANIQUES LIBRES", "\u00c9LECTROMAGN\u00c9TISME", "CHAMP MAGN\u00c9TIQUE", "MOUVEMENT D\u2019UNE PARTICULE CHARG\u00c9E DANS UN CHAMP MAGN\u00c9TIQUE UNIFORME", "LOI DE LAPLACE", "INDUCTION \u00c9LECTROMAGN\u00c9TIQUE", "AUTO-INDUCTION", "\u00c9LECTRICIT\u00c9", "MONTAGES D\u00c9RIVATEUR ET INT\u00c9GRATEUR", "OSCILLATIONS \u00c9LECTRIQUES LIBRES DANS UN CIRCUIT LC", "CIRCUIT RLC S\u00c9RIE EN R\u00c9GIME SINUSO\u00cfDAL FORCE", "R\u00c9SONANCE D\u2019INTENSIT\u00c9 D\u2019UN CIRCUIT RLC S\u00c9RIE", "PUISSANCE EN COURANT ALTERNATIF", "LA LUMI\u00c8RE : ONDE OU PARTICULE", "MOD\u00c8LE ONDULATOIRE DE LA LUMI\u00c8RE", "MOD\u00c8LE CORPUSCULAIRE DE LA LUMI\u00c8RE", "R\u00c9ACTIONS NUCL\u00c9AIRES", "R\u00c9ACTIONS NUCL\u00c9AIRES SPONTAN\u00c9ES", "R\u00c9ACTIONS NUCL\u00c9AIRES PROVOQU\u00c9ES", "CHIMIE ORGANIQUE", "LES ALCOOLS", "COMPOSES CARBONYLES : ALD\u00c9HYDES ET C\u00c9TONES", "ACIDES CARBOXYLIQUES ET D\u00c9RIV\u00c9S", "FABRICATION D\u2019UN SAVON", "CHIMIE G\u00c9N\u00c9RALE", "SOLUTIONS AQUEUSES \u2013 NOTION DE pH", "ACIDE FORT \u2013 BASE FORTE", "ACIDE FAIBLE \u2013 BASE FAIBLE", "COUPLES ACIDE/BASE \u2013 CLASSIFICATION", "R\u00c9ACTIONS ACIDO-BASIQUES-SOLUTIONS TAMPONS", "DOSAGE ACIDO-BASIQUE"],
      "D": ["Cin\u00e9matique du point", "Mouvement du centre d\u2019inertie d\u2019un solide", "Mouvements dans les champs g et E uniformes", "Oscillations m\u00e9caniques libres", "Champ magn\u00e9tique", "Mouvement d\u2019une particule charg\u00e9e dans un champ magn\u00e9tique uniforme", "Loi de Laplace", "Auto-induction", "Montages d\u00e9rivateur et int\u00e9grateur", "Oscillations \u00e9lectriques libres dans un circuit LC", "Circuit RLC s\u00e9rie en r\u00e9gime sinuso\u00efdal forc\u00e9", "R\u00e9sonance d\u2019intensit\u00e9 d\u2019un circuit RLC s\u00e9rie", "Puissance en courant alternatif", "R\u00e9actions nucl\u00e9aires spontan\u00e9es", "Les alcools", "Acides carboxyliques et d\u00e9riv\u00e9s", "Les acides \u03b1-amin\u00e9s", "Solutions aqueuses \u2013 notion de pH", "Acide fort \u2013 base forte", "Acide faible \u2013 base faible", "Couples acide/base \u2013 classification", "R\u00e9actions acido-basiques \u2013 solutions tampons", "Dosage acido-basique"]
      },
      "SVT": {
      "C": ["LES RESSOURCES ENERGETIQUES", "LA MISE EN PLACE DES GISEMENTS PETROLIFERES EN COTE D\u2019IVOIRE", "L\u2019EXPLOITATION DES GISEMENTS PETROLIFERES", "LA GESTION DES SOLS", "L\u2019AMELIORATION DE LA FERTILITE DU SOL", "LA COMMUNICATION DANS L\u2019ORGANISME", "LA COMMUNICATION NERVEUSE", "LES DROGUES ET LE SYSTEME NERVEUX", "LA REPRODUCTION CHEZ L\u2019HOMME", "LES CYCLES SEXUELS CHEZ LA FEMME", "LA TRANSMISSION DES CARACTERES HEREDITAIRES", "LA TRANSMISSION D\u2019UN CARACTERE HEREDITAIRE CHEZ L\u2019HOMME", "LE METABOLISME ENERGETIQUE ET L\u2019ACTIVITE MUSCULAIRE", "LA PRODUCTION D\u2019ENERGIE PAR LA CELLULE", "L\u2019UTILISATION DE L\u2019ENERGIE PAR LA CELLULE MUSCULAIRE", "LA DEFENSE DE L\u2019ORGANISME ET SON DYSFONCTIONNEMENT", "LE SYSTEME DE DEFENSE DE L\u2019ORGANISME", "L\u2019INFECTION DE L\u2019ORGANISME PAR LE VIH", "La reproduction chez", "Les ressources p\u00e9trolif\u00e8res 02", "LA MISE EN PLACE DES GISEMENTS PETROLIFERES DE LA COTE D\u2019IVOIRE", "LE METABOLISME ENERGETIQUE ET ACTIVITE MUSCULAIRE"],
      "D": ["La mise en place des gisements miniers en C\u00f4te d\u2019Ivoire", "L\u2019exploitation des gisements miniers en C\u00f4te d\u2019Ivoire", "L\u2019am\u00e9lioration et la protection des sols", "Le r\u00e9flexe conditionnel", "Le fonctionnement du tissu nerveux", "Le fonctionnement du muscle stri\u00e9 squelettique", "Le fonctionnement du c\u0153ur", "Le devenir des cellules sexuelles chez les mammif\u00e8res", "Le fonctionnement des organes sexuels chez l\u2019homme", "La reproduction chez les spermaphytes"]
      }
    },
    "brevet": {
      "Math\u00e9matiques": ["Calcul litt\u00e9ral", "Racines carr\u00e9es", "Calcul num\u00e9rique", "\u00c9quations et in\u00e9quations du premier degr\u00e9 dans \u211d", "\u00c9quations et in\u00e9quations du premier degr\u00e9 dans \u211dx\u211d", "Applications affines", "Statistique", "Triangle rectangle", "Propri\u00e9t\u00e9s de Thal\u00e8s dans un triangle", "Angles inscrits", "Vecteurs", "Coordonn\u00e9es d'un vecteur", "\u00c9quations de droites", "Positions relatives d'une droite et d'un cercle", "Pyramides et c\u00f4nes", "Sections planes de solides"],
      "Physique-Chimie": ["Les lentilles", "Les d\u00e9fauts de l\u2019\u0153il et leurs corrections", "Masse et poids d\u2019un corps", "Les forces", "\u00c9quilibre d\u2019un solide soumis \u00e0 deux forces", "Travail et puissance m\u00e9caniques", "\u00c9nergie m\u00e9canique", "Puissance et \u00e9nergie \u00e9lectriques", "Le conducteur ohmique", "\u00c9lectrolyse et synth\u00e8se de l'eau", "Les alcanes"],
      "SVT": ["Les aliments et l'Homme", "La digestion des aliments", "Le sang", "La transfusion sanguine", "La circulation sanguine", "Les grossesses pr\u00e9coces et les moyens de pr\u00e9vention", "L'infection au VIH", "Les caract\u00e9ristiques d'un sol", "Les relations sols-plantes", "La d\u00e9gradation des sols", "La protection et l'am\u00e9lioration des sols"],
      "Fran\u00e7ais": ["\u0152uvre int\u00e9grale", "Le r\u00e9sum\u00e9 du texte argumentatif", "La communication", "La pronominalisation", "L\u2019adverbe et le groupe adverbial", "L\u2019infinitif et le participe", "L\u2019expression des circonstances", "Le dialogue oral", "L\u2019expos\u00e9 oral", "Le d\u00e9bat", "Le texte argumentatif", "Le texte argumentatif I", "L\u2019article de journal", "L\u2019article de journal I", "Le texte argumentatif II", "L\u2019article de journal II", "Le Groupe Nominal : la pronominalisation", "Le verbe : L\u2019infinitif et le participe", "La coordination", "L\u2019expression des circonstances dans la phrase simple / complexe", "Orthographe lexicale", "Orthographe grammaticale", "La coordination -Compte rendu", "Compte rendu"],
      "Histoire-G\u00e9ographie": ["L\u2019EVOLUTION SOCIOPOLITIQUE DE LA C\u00d4TE D\u2019IVOIRE ET DE L\u2019AFRIQUE DU XIX\u00e8me", "LE MOUVEMENT IMPERIALISTE ET LA COLONISATION EN C\u00d4TE D\u2019IVOIRE", "L\u2019ACCESSION DE LA C\u00d4TE D\u2019IVOIRE A L\u2019INDEPENDANCE", "LES CAUSES, CARACTERES ET CONSEQUENCES DE LA DEUXIEME GUERRE MONDIALE", "L\u2019ORGANISATION DES NATIONS UNIES(ONU)", "L\u2019UNION AFRICAINE (UA)", "LES CAUSES, CARACTERES ET CONSEQUENCES DE LA SECONDE GUERRE MONDIALE", "ETUDE ECONOMIQUE DE LA C\u00d4TE D\u2019IVOIRE", "LES SECTEURS D\u2019ACTIVITES ECONOMIQUES DE LA C\u00d4TE D\u2019IVOIRE", "LES PROBLEMES DE DEVELOPPEMENT ECONOMIQUE DE LA C\u00d4TE D\u2019IVOIRE", "L\u2019AFRIQUE FACE A LA MONDIALISATION", "ETUDE ECONOMIQUE DE L\u2019AFRIQUE", "LA PLACE DE L\u2019AFRIQUE DANS LA MONDIALISATION", "L\u2019AFRIQUE", "LES PROBLEMES DU DEVELOPPEMENT ECONOMIQUE DE LA C\u00d4TE D\u2019IVOIRE"],
      "Anglais": ["LA VIE A L\u2019ECOLE (Life at school)", "Souvenirs de vacances (My last holidays)", "Souvenirs d\u2019\u00e9cole (School memories)", "Le travail \u00e0 l\u2019\u00e9cole (Work at school)", "LA FEMME AU TRAVAIL (Women at work)", "La femme rurale (Rural women)", "Droits et devoirs de la femme (Women\u2019s rights and duties)", "La jeune fille \u00e0 l\u2019\u00e9cole (Girls at school)", "LES VOYAGES (Travelling)", "Les moyens de transport (Means of transport)", "A l\u2019a\u00e9roport (At the airport)", "Tourisme (Tourism)", "LA MODE (Fashion)", "V\u00eatements modernes et v\u00eatements traditionnels (Modern and traditional clothes)", "D\u00e9fil\u00e9 de mode (Fashion show)", "Produits cosm\u00e9tiques (Cosmetics)", "AU VILLAGE OU A LA VILLE ? (City or village ?)", "A la ville (City life)", "Au village (Village life)", "Exode rural (Rural exodus)", "LES DROITS HUMAINS (Human rights)", "Les droits du citoyen (My rights)", "Les devoirs du citoyen (My duties)", "La tol\u00e9rance (Tolerance)", "HYGIENE ET SANTE (Hygiene and health)", "Les maladies end\u00e9miques (Endemic diseases)", "L\u2019hygi\u00e8ne \u00e0 l\u2019\u00e9cole (Hygiene at school)", "Le VIH/SIDA (HIV/AIDS)", "LES TECHNOLOGIES DE L\u2019INFORMATION ET DE LA COMMUNICATION TICs", "L\u2019ordinateur (The computer)", "Le t\u00e9l\u00e9phone (The telephone)", "L\u2019Internet (The Internet)"],
      "EDHC": ["La promotion des Droits de l\u2019Homme et du Droit International Humanitaire.(D.I.H.)", "Les devoirs de parents et l\u2019\u00e9panouissement de l\u2019enfant", "Les instruments et les m\u00e9canismes juridiques de protection contre les violences", "Les comportements du citoyen et la d\u00e9mocratie", "Le vote et la participation du citoyen \u00e0 la vie de la Nation", "L\u2019imp\u00f4t et le d\u00e9veloppement de la nation", "La coh\u00e9sion en famille et dans la communaut\u00e9", "Le projet d\u2019entreprise et l\u2019insertion sociale", "Les alliances entre les peuples Mand\u00e9 et les peuples Gour et la coh\u00e9sion sociale", "Les comportements de l\u2019adolescent dans son milieu", "Les bienfaits du d\u00e9pistage du VIH et la gestion de la vie", "La d\u00e9gradation de l\u2019environnement et les mesures de protection", "La gestion rationnelle de l\u2019eau et la sauvegarde de la paix sociale", "L\u2019imp\u00f4t et le d\u00e9veloppement du pays", "L\u2019utilisation rationnelle des biens publics et le bien-\u00eatre de la communaut\u00e9", "Les alliances entre les peuples GOUR et les peuples Mand\u00e9 et la coh\u00e9sion sociale"],
      "Espagnol": ["Activit\u00e9s de compr\u00e9hension orale", "La d\u00e9couverte du monde hispanique", "Activit\u00e9s d\u2019expression orale", "La pr\u00e9sentation des civilit\u00e9s", "Activit\u00e9s d\u2019expression \u00e9crite", "L\u2019\u00e9change d\u2019information", "Activit\u00e9s de compr\u00e9hension \u00e9crite", "L\u2019expression d\u2019opinion", "L\u2019expression des go\u00fbts et des pr\u00e9f\u00e9rences", "L\u2019expression des sentiments", "Activit\u00e9s de compr\u00e9hension \u00e9crite/orale", "L\u2019expression de l\u2019ordre", "ACTIVITES : Activit\u00e9s d\u2019expression orale"],
      "Allemand": ["Le voyage"],
      "Arts Plastiques": ["Recherche de la beaut\u00e9", "SCARIFICATION - Le r\u00f4le socioculturel", "L\u2019importance de l\u2019eau", "REALISATION D\u2019IMAGES FIXES ET D\u2019IMAGES SEQUENTIELLES", "IMAGES SEQUENTIELLES", "RELATION TEXTE/IMAGE", "CONCEPTION D\u2019UN DEPLIANT", "BEAUTE CORPORELLE ET SCARIFICATION", "EQUIPEMENTS SOCIOCULTURELS", "GESTION ET PROTECTION DE L\u2019EAU", "PROMOTION DE L\u2019ART DE L\u2019AFRIQUE MODERNE ET DE L\u2019ARTISANAT D\u2019ART", "ARTISANAT D\u2019ART", "ART NEGRE ET CUBISME", "CREATION PLASTIQUE DE L\u2019AFRIQUE MODERNE", "ART ABSTRAIT"],
      "Education Musicale": ["MUSIQUE SACREE, MUSIQUE INITIATIQUE et la PRESERVATION DES VALEURS", "La musique des masques W\u00e8, Dan, Gouro et la pr\u00e9servation des valeurs traditionnelles", "LA MUSIQUE DES FETES DE GENERATIONS OU INITIATIQUES ET LA PRESERVATION", "LA MUSIQUE DES \u00ab KOMIANS \u00bb ET LA PRESERVATION DES VALEURS", "ETUDE DE TONALITES MINEURES, DES FIGURES DE SILENCE ET DES FORMULES", "LA TONALITE DE LA m", "LA TONALITE DE Mi m", "LA TONALITE DE RE m", "DEMI -SOUPIR \u2013 CROCHE", "QUATRE DOUBLE \u2013 CROCHE", "ETUDE DE CHANSONS", "CHANSON EN RELATION AVEC L\u2019IMP\u00d4T : R\u00f4le et importance de l\u2019imp\u00f4t", "CHANSON EN RELATION AVEC LE DIH : les mines anti personnelles", "CHANSON AU CHOIX DE L\u2019ENSEIGNANT", "Civ. Fis. R\u00f4le et importance", "Les quatre doubles croches"],
      "EPS": ["Produire des enchainements d\u2019actions vari\u00e9s, coh\u00e9rents", "R\u00e9aliser des sauts", "Ex\u00e9cuter des projections d\u2019engin le plus loin possible", "Jouer un r\u00f4le dans la pratique d\u2019un sport collectif de petit terrain", "Jouer un r\u00f4le dans la pratique d\u2019un sport collectif de grand terrain", "Produire des enchainements d\u2019actions vari\u00e9s et coh\u00e9rents pour renforcer sa coordination", "Ex\u00e9cuter des techniques de projection et de contr\u00f4le pour renforcer sa coordination motrice", "R\u00e9aliser des sauts pour renforcer ses capacit\u00e9s de d\u00e9tente", "Ex\u00e9cuter des projections d\u2019engin le plus loin possible pour renforcer sa force et sa vitesse", "Jouer un r\u00f4le dans la pratique d\u2019un sport collectif de petit terrain pour renforcer en soi", "Jouer un r\u00f4le dans la pratique d\u2019un sport collectif de grand terrain pour renforcer en soi"]
    }
    };

const CONTEXTS = {
    BJ: {
      code: 'BJ',
      slug: 'benin',
      nom: 'Bénin',
      nomLong: 'République du Bénin',
      langue: 'fr',
      actif: true,
      // Monnaie et paiement
      devise: 'FCFA',
      codeDevise: 'XOF',
      providers: ['mtn', 'moov', 'celtiis'],
      reseauxPaiement: [
        { id: 'MTN', nom: 'MTN Mobile Money (Bénin)', icon: '🟡', pill: 'mtn', placeholder: 'Ex: 97 00 00 00' },
        { id: 'MOOV', nom: 'Moov Africa Money (Bénin)', icon: '🔵', pill: 'moov', placeholder: 'Ex: 95 00 00 00' },
        { id: 'CELTIIS', nom: 'Celtiis Cash (Bénin)', icon: '🟢', pill: 'celtiis', placeholder: 'Ex: 40 00 00 00' }
      ],
      // Système éducatif
      organisme: 'MEMP / OBB',
      libelleExamen: { bac: 'BAC', brevet: 'Brevet (BEPC)' },
      classes: { bac: 'Terminale', brevet: '3ème' },
      series: ['A', 'B', 'C', 'D', 'G'],
      // Tarifs (source de vérité serveur)
      prix: {
        chapitre: { brevet: 100, bac: 150 },
        abonnement: { brevet: 2000, bac: 3000 }
      },
      // Textes utilisés dans les prompts IA et les pages SEO
      textes: {
        systemeEducatif: 'système éducatif béninois',
        programmeOfficiel: 'programme officiel du Bénin (MEMP / OBB)',
        examens: 'examens béninois (BEPC, BAC)',
        vocabulaire: 'vocabulaire scolaire béninois',
        paysLocution: 'au Bénin',
        paysTitre: 'au Bénin',
        slogan: 'Réussir le Brevet et le BAC au Bénin',
        credential: 'BEPC, BAC'
      },
      curriculum: CURRICULUM_BENIN,
      matieres: MATIERES_BENIN
    },

    TG: {
      code: 'TG',
      slug: 'togo',
      nom: 'Togo',
      nomLong: 'République Togolaise',
      langue: 'fr',
      actif: true,
      devise: 'FCFA',
      codeDevise: 'XOF',
      providers: ['togocel', 'moov'],
      reseauxPaiement: [
        { id: 'TMONEY', nom: 'T-Money (Togocel)', icon: '🔵', pill: 'togocel', placeholder: 'Ex: 90 00 00 00' },
        { id: 'FLOOZ', nom: 'Flooz (Moov Togo)', icon: '🟠', pill: 'moov', placeholder: 'Ex: 99 00 00 00' }
      ],
      organisme: 'Ministère des Enseignements Primaire, Secondaire et Technique',
      libelleExamen: { bac: 'BAC', brevet: 'BEPC' },
      classes: { bac: 'Terminale', brevet: '3ème' },
      series: ['A', 'C', 'D', 'E', 'F', 'G'],
      prix: {
        chapitre: { brevet: 100, bac: 150 },
        abonnement: { brevet: 2000, bac: 3000 }
      },
      textes: {
        systemeEducatif: 'système éducatif togolais',
        programmeOfficiel: 'programme officiel du Togo (MEPST)',
        examens: 'examens togolais (BEPC, BAC)',
        vocabulaire: 'vocabulaire scolaire togolais',
        paysLocution: 'au Togo',
        paysTitre: 'au Togo',
        slogan: 'Réussir le BEPC et le BAC au Togo',
        credential: 'BEPC, BAC'
      },
      curriculum: CURRICULUM_BENIN,
      matieres: MATIERES_BENIN
    },

    CI: {
      code: 'CI',
      slug: 'cote-divoire',
      nom: 'Côte d\'Ivoire',
      nomLong: 'République de Côte d\'Ivoire',
      langue: 'fr',
      actif: true,
      devise: 'FCFA',
      codeDevise: 'XOF',
      providers: ['wave', 'orange', 'mtn', 'moov'],
      reseauxPaiement: [
        { id: 'WAVE', nom: 'Wave Côte d\'Ivoire', icon: '🌊', pill: 'wave', placeholder: 'Ex: 07 00 00 00 00' },
        { id: 'ORANGE', nom: 'Orange Money CI', icon: '🟠', pill: 'orange', placeholder: 'Ex: 07 00 00 00 00' },
        { id: 'MTN', nom: 'MTN Mobile Money CI', icon: '🟡', pill: 'mtn', placeholder: 'Ex: 05 00 00 00 00' },
        { id: 'MOOV', nom: 'Moov Money CI', icon: '🔵', pill: 'moov', placeholder: 'Ex: 01 00 00 00 00' }
      ],
      organisme: 'Ministère de l\'Éducation Nationale et de l\'Alphabétisation (MENA)',
      libelleExamen: { bac: 'BAC', brevet: 'BEPC' },
      classes: { bac: 'Terminale', brevet: '3ème' },
      series: ['A', 'C', 'D'],
      prix: {
        chapitre: { brevet: 100, bac: 150 },
        abonnement: { brevet: 2000, bac: 3000 }
      },
      textes: {
        systemeEducatif: 'système éducatif ivoirien',
        programmeOfficiel: 'programme officiel de Côte d\'Ivoire (MENA)',
        examens: 'examens ivoiriens (BEPC, BAC)',
        vocabulaire: 'vocabulaire scolaire ivoirien',
        paysLocution: 'en Côte d\'Ivoire',
        paysTitre: 'en Côte d\'Ivoire',
        slogan: 'Réussir le BEPC et le BAC en Côte d\'Ivoire',
        credential: 'BEPC, BAC'
      },
      curriculum: CURRICULUM_CIV,
      matieres: MATIERES_BENIN
    },

    SN: {
      code: 'SN',
      slug: 'senegal',
      nom: 'Sénégal',
      nomLong: 'République du Sénégal',
      langue: 'fr',
      actif: true,
      devise: 'FCFA',
      codeDevise: 'XOF',
      providers: ['wave', 'orange', 'free'],
      reseauxPaiement: [
        { id: 'WAVE', nom: 'Wave Sénégal', icon: '🌊', pill: 'wave', placeholder: 'Ex: 76 000 00 00' },
        { id: 'ORANGE', nom: 'Orange Money Sénégal', icon: '🟠', pill: 'orange', placeholder: 'Ex: 77 000 00 00' },
        { id: 'FREE', nom: 'Free Money Sénégal', icon: '🔴', pill: 'free', placeholder: 'Ex: 78 000 00 00' }
      ],
      organisme: 'Direction de l\'Enseignement',
      libelleExamen: { bac: 'BAC', brevet: 'BFEM' },
      classes: { bac: 'Terminale', brevet: '3ème' },
      series: ['A', 'B', 'C', 'D', 'E', 'G'],
      prix: {
        chapitre: { brevet: 100, bac: 150 },
        abonnement: { brevet: 2000, bac: 3000 }
      },
      textes: {
        systemeEducatif: 'système éducatif sénégalais',
        programmeOfficiel: 'programme officiel du Sénégal',
        examens: 'examens sénégalais (BFEM, BAC)',
        vocabulaire: 'vocabulaire scolaire sénégalais',
        paysLocution: 'au Sénégal',
        paysTitre: 'au Sénégal',
        slogan: 'Réussir le BFEM et le BAC au Sénégal',
        credential: 'BFEM, BAC'
      },
      curriculum: CURRICULUM_BENIN,
      matieres: MATIERES_BENIN
    }
  };

  // ── Examens officiels par pays ─────────────────────────────────
  // L'intitulé exact de l'examen national : il est repris dans les
  // prompts IA pour que le programme généré corresponde à l'examen
  // réellement passé dans ce pays.
  const EXAMEN_PAR_PAYS = {
    BJ: { bac: 'BAC', brevet: 'BEPC' },
    SN: { bac: 'BAC', brevet: 'BFEM' },
    CI: { bac: 'BAC', brevet: 'BEPC' },
    CM: { bac: 'BAC', brevet: 'BEPC' },
    BF: { bac: 'BAC', brevet: 'BEPC' },
    ML: { bac: 'BAC', brevet: 'BEPC' },
    NE: { bac: 'BAC', brevet: 'BEPC' },
    TG: { bac: 'BAC', brevet: 'BEPC' },
    GN: { bac: 'BAC', brevet: 'BEPC' },
    CD: { bac: "Examen d'État", brevet: 'Épreuve nationale' },
    GH: { bac: 'WASSCE', brevet: 'BECE' },
    NG: { bac: 'WAEC / NECO', brevet: 'JSSCE' },
    KE: { bac: 'KCSE', brevet: 'KCPE' },
    TZ: { bac: 'ACSEE', brevet: 'CSEE' },
    UG: { bac: 'UCE', brevet: 'PLE' },
    RW: { bac: 'HECB', brevet: 'PPE' },
    ET: { bac: 'UEE', brevet: 'Grade 10 Exam' },
    ZA: { bac: 'NSC (National Senior Certificate)', brevet: 'NSC' },
    ZW: { bac: 'A Level ZIMSEC', brevet: 'O Level ZIMSEC' },
    ZM: { bac: 'School Certificate', brevet: 'Junior School Certificate' },
    MW: { bac: 'MSCE', brevet: 'JCE' },
    BW: { bac: 'BGCSE', brevet: 'CISCE' },
    NA: { bac: 'NSSCO', brevet: 'NSPO' },
    MZ: { bac: 'Exame de Certificação', brevet: 'Certificado' },
    AO: { bac: 'Exame Geral', brevet: 'Certificado' },
    CV: { bac: 'Exame Nacional', brevet: 'Certificado' },
    ST: { bac: 'Exame Geral', brevet: 'Certificado' },
    MA: { bac: 'Baccalauréat', brevet: 'BRE' },
    DZ: { bac: 'Baccalauréat', brevet: 'BEM' },
    TN: { bac: 'Baccalauréat', brevet: 'BEM' },
    EG: { bac: 'Thanaweya Amma', brevet: 'Preparatory Certificate' },
    LY: { bac: 'Baccalauréat', brevet: 'Shahada' },
    SD: { bac: 'Sudanese Secondary Certificate', brevet: 'Basic Certificate' },
    GM: { bac: 'WAEC', brevet: 'Gambia Basic Certificate Examination' },
    SL: { bac: 'WAEC', brevet: 'GCE' },
    LR: { bac: 'WAEC', brevet: 'GCE' },
    KM: { bac: 'Baccalauréat', brevet: 'BEPC' },
    MG: { bac: 'Baccalauréat', brevet: 'BEPC' },
    BI: { bac: 'Baccalauréat', brevet: 'Concours d\'entrée en 7ème' },
    DJ: { bac: 'Baccalauréat', brevet: 'BEPC' },
    BW2: { bac: 'BAC', brevet: 'BEPC' }
  };

  const EXAMEN_PAR_DEFAUT = { bac: 'BAC', brevet: 'Brevet' };

  /** Intitulés des examens officiels d'un pays. */
  function examenDe(code) {
    const c = normalizeCode(code);
    return EXAMEN_PAR_PAYS[c] || EXAMEN_PAR_DEFAUT;
  }

  // ── Noms des matières par langue ───────────────────────────────
  // La base garde les noms canoniques (ceux utilisés en base et par
  // l'API) ; l'affichage est traduit dans la langue du pays.
  const MATIERES_LANGUE = {
    fr: {
      'Mathématiques': 'Mathématiques',
      'Physique-Chimie': 'Physique-Chimie',
      'Physique-Chimie-Technologie': 'Physique-Chimie-Technologie',
      'SVT': 'SVT',
      'Philosophie': 'Philosophie',
      'Français & Littérature': 'Français & Littérature',
      'Français': 'Français',
      'Anglais': 'Anglais',
      'Espagnol': 'Espagnol',
      'Allemand': 'Allemand',
      'Histoire-Géographie': 'Histoire-Géographie',
      'Économie': 'Économie',
      'Comptabilité': 'Comptabilité',
      'Lecture / Dictée': 'Lecture / Dictée'
    },
    en: {
      'Mathématiques': 'Mathematics',
      'Physique-Chimie': 'Physics and Chemistry',
      'Physique-Chimie-Technologie': 'Physics, Chemistry and Technology',
      'SVT': 'Biology and Earth Science',
      'Philosophie': 'Philosophy',
      'Français & Littérature': 'French and Literature',
      'Français': 'French',
      'Anglais': 'English',
      'Espagnol': 'Spanish',
      'Allemand': 'German',
      'Histoire-Géographie': 'History and Geography',
      'Économie': 'Economics',
      'Comptabilité': 'Accounting',
      'Lecture / Dictée': 'Reading and Dictation'
    },
    ar: {
      'Mathématiques': 'الرياضيات',
      'Physique-Chimie': 'الفيزياء والكيمياء',
      'Physique-Chimie-Technologie': 'الفيزياء والكيمياء والتكنولوجيا',
      'SVT': 'علوم الحياة والأرض',
      'Philosophie': 'الفلسفة',
      'Français & Littérature': 'الأدب الفرنسي',
      'Français': 'اللغة الفرنسية',
      'Anglais': 'اللغة الإنجليزية',
      'Espagnol': 'اللغة الإسبانية',
      'Allemand': 'اللغة الألمانية',
      'Histoire-Géographie': 'التاريخ والجغرافيا',
      'Économie': 'الاقتصاد',
      'Comptabilité': 'المحاسبة',
      'Lecture / Dictée': 'القراءة والإملاء'
    },
    pt: {
      'Mathématiques': 'Matemática',
      'Physique-Chimie': 'Física e Química',
      'Physique-Chimie-Technologie': 'Física, Química e Tecnologia',
      'SVT': 'Biologia e Geologia',
      'Philosophie': 'Filosofia',
      'Français & Littérature': 'Francês e Literatura',
      'Français': 'Francês',
      'Anglais': 'Inglês',
      'Espagnol': 'Espanhol',
      'Allemand': 'Alemão',
      'Histoire-Géographie': 'História e Geografia',
      'Économie': 'Economia',
      'Comptabilité': 'Contabilidade',
      'Lecture / Dictée': 'Leitura e Ditado'
    },
    es: {
      'Mathématiques': 'Matemáticas',
      'Physique-Chimie': 'Física y Química',
      'Physique-Chimie-Technologie': 'Física, Química y Tecnología',
      'SVT': 'Biología y Ciencias de la Tierra',
      'Philosophie': 'Filosofía',
      'Français & Littérature': 'Francés y Literatura',
      'Français': 'Francés',
      'Anglais': 'Inglés',
      'Espagnol': 'Español',
      'Allemand': 'Alemán',
      'Histoire-Géographie': 'Historia y Geografía',
      'Économie': 'Economía',
      'Comptabilité': 'Contabilidad',
      'Lecture / Dictée': 'Lectura y Dictado'
    },
    it: {
      'Mathématiques': 'Matematica',
      'Physique-Chimie': 'Fisica e Chimica',
      'Physique-Chimie-Technologie': 'Fisica, Chimica e Tecnologia',
      'SVT': 'Biologia e Scienze della Terra',
      'Philosophie': 'Filosofia',
      'Français & Littérature': 'Francese e Letteratura',
      'Français': 'Francese',
      'Anglais': 'Inglese',
      'Espagnol': 'Spagnolo',
      'Allemand': 'Tedesco',
      'Histoire-Géographie': 'Storia e Geografia',
      'Économie': 'Economia',
      'Comptabilité': 'Contabilità',
      'Lecture / Dictée': 'Lettura e Detttatura'
    },
    ru: {
      'Mathématiques': 'Математика',
      'Physique-Chimie': 'Физика и химия',
      'Physique-Chimie-Technologie': 'Физика, химия и технология',
      'SVT': 'Биология и география',
      'Philosophie': 'Философия',
      'Français & Littérature': 'Французский язык и литература',
      'Français': 'Французский язык',
      'Anglais': 'Английский язык',
      'Espagnol': 'Испанский язык',
      'Allemand': 'Немецкий язык',
      'Histoire-Géographie': 'История и география',
      'Économie': 'Экономика',
      'Comptabilité': 'Бухгалтерский учёт',
      'Lecture / Dictée': 'Чтение и диктант'
    },
    zh: {
      'Mathématiques': '数学',
      'Physique-Chimie': '物理与化学',
      'Physique-Chimie-Technologie': '物理、化学与技术',
      'SVT': '生物与地球科学',
      'Philosophie': '哲学',
      'Français & Littérature': '法语与文学',
      'Français': '法语',
      'Anglais': '英语',
      'Espagnol': '西班牙语',
      'Allemand': '德语',
      'Histoire-Géographie': '历史与地理',
      'Économie': '经济',
      'Comptabilité': '会计',
      'Lecture / Dictée': '阅读与听写'
    }
  };

  /**
   * Nom d'affichage d'une matière dans la langue du pays.
   * Le nom canonique (base / API) n'est jamais modifié.
   */
  function traduireMatiere(code, nomCanonique) {
    const nom = String(nomCanonique || '');
    const langue = langueDe(code);
    const table = MATIERES_LANGUE[langue] || MATIERES_LANGUE.fr;
    return table[nom] || nom;
  }

  // ── Langue d'enseignement par pays ─────────────────────────────
  // Langue officielle du système éducatif : elle pilote la langue du
  // site ET la langue des cours, exercices et réponses du tuteur IA.
  const LANGUE_PAR_PAYS = {
    BJ: 'fr', SN: 'fr', CI: 'fr', BF: 'fr', ML: 'fr', NE: 'fr', TG: 'fr', GW: 'fr',
    GN: 'fr', BI: 'fr', DJ: 'fr', KM: 'fr', MG: 'fr', CM: 'fr', CF: 'fr', CG: 'fr',
    TD: 'fr', GA: 'fr', GQ: 'fr', CD: 'fr', FR: 'fr', BE: 'fr', CH: 'fr',
    GM: 'en', LR: 'en', SL: 'en', NG: 'en', GH: 'en', KE: 'en', TZ: 'en', UG: 'en',
    RW: 'en', SS: 'en', ZA: 'en', NA: 'en', BW: 'en', ZW: 'en', MW: 'en', ZM: 'en',
    MU: 'en', SC: 'en', LS: 'en', SZ: 'en', CA: 'en', US: 'en', GB: 'en', IN: 'en',
    ET: 'en', ER: 'en', SO: 'en',
    ST: 'pt', AO: 'pt', CV: 'pt', MZ: 'pt', PT: 'pt', BR: 'pt',
    MA: 'ar', DZ: 'ar', TN: 'ar', EG: 'ar', LY: 'ar', SD: 'ar',
    ES: 'es', IT: 'it', RU: 'ru', CN: 'zh'
  };

  // ── Catalogue des pays disponibles ──────────────────────────────
  // Liste des pays proposés à l'inscription (et dans la barre de
  // navigation). Les pays africains apparaissent en premier : c'est la
  // zone cible de Revisy, et leur devise est gérée nativement.
  //
  //   zone : 'afrique' | 'monde'
  //   programme : true si le programme officiel du pays est publié
  //   actif : true si le pays peut être choisi
  const PAYS_DISPONIBLES = [
    // ── Afrique de l'Ouest ──────────────────────────────────────
    { code: 'BJ', nom: 'Bénin', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: true, actif: true },
    { code: 'SN', nom: 'Sénégal', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: false, actif: true },
    { code: 'CI', nom: "Côte d'Ivoire", devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: true, actif: true },
    { code: 'BF', nom: 'Burkina Faso', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: false, actif: true },
    { code: 'ML', nom: 'Mali', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: false, actif: true },
    { code: 'NE', nom: 'Niger', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: false, actif: true },
    { code: 'TG', nom: 'Togo', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: false, actif: true },
    { code: 'GN', nom: 'Guinée', devise: 'GNF', codeDevise: 'GNF', zone: 'afrique', programme: false, actif: true },
    { code: 'GW', nom: 'Guinée-Bissau', devise: 'FCFA', codeDevise: 'XOF', zone: 'afrique', programme: false, actif: true },
    { code: 'GM', nom: 'Gambie', devise: 'GMD', codeDevise: 'GMD', zone: 'afrique', programme: false, actif: true },
    { code: 'LR', nom: 'Libéria', devise: 'LR$', codeDevise: 'LRD', zone: 'afrique', programme: false, actif: true },
    { code: 'SL', nom: 'Sierra Leone', devise: 'SLE', codeDevise: 'SLE', zone: 'afrique', programme: false, actif: true },
    { code: 'NG', nom: 'Nigéria', devise: '₦', codeDevise: 'NGN', zone: 'afrique', programme: false, actif: true },
    { code: 'GH', nom: 'Ghana', devise: 'GHS', codeDevise: 'GHS', zone: 'afrique', programme: false, actif: true },
    { code: 'CV', nom: 'Cap-Vert', devise: 'CVE', codeDevise: 'CVE', zone: 'afrique', programme: false, actif: true },

    // ── Afrique centrale ─────────────────────────────────────────
    { code: 'CM', nom: 'Cameroun', devise: 'FCFA', codeDevise: 'XAF', zone: 'afrique', programme: false, actif: true },
    { code: 'CF', nom: 'République centrafricaine', devise: 'FCFA', codeDevise: 'XAF', zone: 'afrique', programme: false, actif: true },
    { code: 'CG', nom: 'Congo', devise: 'FCFA', codeDevise: 'XAF', zone: 'afrique', programme: false, actif: true },
    { code: 'TD', nom: 'Tchad', devise: 'FCFA', codeDevise: 'XAF', zone: 'afrique', programme: false, actif: true },
    { code: 'GA', nom: 'Gabon', devise: 'FCFA', codeDevise: 'XAF', zone: 'afrique', programme: false, actif: true },
    { code: 'GQ', nom: 'Guinée équatoriale', devise: 'FCFA', codeDevise: 'XAF', zone: 'afrique', programme: false, actif: true },
    { code: 'ST', nom: 'Sao Tomé-et-Principe', devise: 'Db', codeDevise: 'STN', zone: 'afrique', programme: false, actif: true },
    { code: 'CD', nom: 'RD Congo', devise: 'CDF', codeDevise: 'CDF', zone: 'afrique', programme: false, actif: true },
    { code: 'AO', nom: 'Angola', devise: 'Kz', codeDevise: 'AOA', zone: 'afrique', programme: false, actif: true },

    // ── Afrique de l'Est ─────────────────────────────────────────
    { code: 'ET', nom: 'Éthiopie', devise: 'ETB', codeDevise: 'ETB', zone: 'afrique', programme: false, actif: true },
    { code: 'KE', nom: 'Kenya', devise: 'KSh', codeDevise: 'KES', zone: 'afrique', programme: false, actif: true },
    { code: 'TZ', nom: 'Tanzanie', devise: 'TSh', codeDevise: 'TZS', zone: 'afrique', programme: false, actif: true },
    { code: 'UG', nom: 'Ouganda', devise: 'USh', codeDevise: 'UGX', zone: 'afrique', programme: false, actif: true },
    { code: 'RW', nom: 'Rwanda', devise: 'FRw', codeDevise: 'RWF', zone: 'afrique', programme: false, actif: true },
    { code: 'BI', nom: 'Burundi', devise: 'FBu', codeDevise: 'BIF', zone: 'afrique', programme: false, actif: true },
    { code: 'SO', nom: 'Somalie', devise: 'Sh', codeDevise: 'SOS', zone: 'afrique', programme: false, actif: true },
    { code: 'DJ', nom: 'Djibouti', devise: 'Fdj', codeDevise: 'DJF', zone: 'afrique', programme: false, actif: true },
    { code: 'ER', nom: 'Érythrée', devise: 'Nfk', codeDevise: 'ERN', zone: 'afrique', programme: false, actif: true },
    { code: 'SS', nom: 'Soudan du Sud', devise: '£', codeDevise: 'SSP', zone: 'afrique', programme: false, actif: true },
    { code: 'KM', nom: 'Comores', devise: 'CF', codeDevise: 'KMF', zone: 'afrique', programme: false, actif: true },

    // ── Afrique du Nord ──────────────────────────────────────────
    { code: 'MA', nom: 'Maroc', devise: 'DH', codeDevise: 'MAD', zone: 'afrique', programme: false, actif: true },
    { code: 'DZ', nom: 'Algérie', devise: 'DA', codeDevise: 'DZD', zone: 'afrique', programme: false, actif: true },
    { code: 'TN', nom: 'Tunisie', devise: 'DT', codeDevise: 'TND', zone: 'afrique', programme: false, actif: true },
    { code: 'EG', nom: 'Égypte', devise: 'E£', codeDevise: 'EGP', zone: 'afrique', programme: false, actif: true },
    { code: 'LY', nom: 'Libye', devise: 'LD', codeDevise: 'LYD', zone: 'afrique', programme: false, actif: true },
    { code: 'SD', nom: 'Soudan', devise: 'ج.س', codeDevise: 'SDG', zone: 'afrique', programme: false, actif: true },

    // ── Afrique australe et océan Indien ─────────────────────────
    { code: 'ZA', nom: 'Afrique du Sud', devise: 'R', codeDevise: 'ZAR', zone: 'afrique', programme: false, actif: true },
    { code: 'NA', nom: 'Namibie', devise: 'N$', codeDevise: 'NAD', zone: 'afrique', programme: false, actif: true },
    { code: 'BW', nom: 'Botswana', devise: 'P', codeDevise: 'BWP', zone: 'afrique', programme: false, actif: true },
    { code: 'ZW', nom: 'Zimbabwe', devise: 'US$', codeDevise: 'ZWL', zone: 'afrique', programme: false, actif: true },
    { code: 'MZ', nom: 'Mozambique', devise: 'MT', codeDevise: 'MZN', zone: 'afrique', programme: false, actif: true },
    { code: 'MW', nom: 'Malawi', devise: 'MK', codeDevise: 'MWK', zone: 'afrique', programme: false, actif: true },
    { code: 'ZM', nom: 'Zambie', devise: 'ZK', codeDevise: 'ZMW', zone: 'afrique', programme: false, actif: true },
    { code: 'MG', nom: 'Madagascar', devise: 'Ar', codeDevise: 'MGA', zone: 'afrique', programme: false, actif: true },
    { code: 'MU', nom: 'Maurice', devise: 'Rs', codeDevise: 'MUR', zone: 'afrique', programme: false, actif: true },
    { code: 'SC', nom: 'Seychelles', devise: 'SR', codeDevise: 'SCR', zone: 'afrique', programme: false, actif: true },
    { code: 'LS', nom: 'Lesotho', devise: 'L', codeDevise: 'LSL', zone: 'afrique', programme: false, actif: true },
    { code: 'SZ', nom: 'Eswatini', devise: 'E', codeDevise: 'SZL', zone: 'afrique', programme: false, actif: true },

    // ── Reste du monde ────────────────────────────────────────────
    { code: 'FR', nom: 'France', devise: '€', codeDevise: 'EUR', zone: 'monde', programme: false, actif: true },
    { code: 'BE', nom: 'Belgique', devise: '€', codeDevise: 'EUR', zone: 'monde', programme: false, actif: true },
    { code: 'CA', nom: 'Canada', devise: '$', codeDevise: 'CAD', zone: 'monde', programme: false, actif: true },
    { code: 'CH', nom: 'Suisse', devise: 'CHF', codeDevise: 'CHF', zone: 'monde', programme: false, actif: true },
    { code: 'US', nom: 'États-Unis', devise: '$', codeDevise: 'USD', zone: 'monde', programme: false, actif: true },
    { code: 'GB', nom: 'Royaume-Uni', devise: '£', codeDevise: 'GBP', zone: 'monde', programme: false, actif: true },
    { code: 'ES', nom: 'Espagne', devise: '€', codeDevise: 'EUR', zone: 'monde', programme: false, actif: true },
    { code: 'IT', nom: 'Italie', devise: '€', codeDevise: 'EUR', zone: 'monde', programme: false, actif: true },
    { code: 'PT', nom: 'Portugal', devise: '€', codeDevise: 'EUR', zone: 'monde', programme: false, actif: true },
    { code: 'BR', nom: 'Brésil', devise: 'R$', codeDevise: 'BRL', zone: 'monde', programme: false, actif: true },
    { code: 'IN', nom: 'Inde', devise: '₹', codeDevise: 'INR', zone: 'monde', programme: false, actif: true },
    { code: 'CN', nom: 'Chine', devise: '¥', codeDevise: 'CNY', zone: 'monde', programme: false, actif: true },
    { code: 'RU', nom: 'Russie', devise: '₽', codeDevise: 'RUB', zone: 'monde', programme: false, actif: true }
  ];

  // La langue d'enseignement de chaque pays est déduite de son pays
  // (tableau LANGUE_PAR_PAYS) : elle pilote la langue du site ET celle
  // des cours, exercices et réponses du tuteur IA.
  PAYS_DISPONIBLES.forEach(p => {
    p.langue = LANGUE_PAR_PAYS[p.code] || 'fr';
  });

  // ── Langues du site ─────────────────────────────────────────────
  // Chaque pays impose sa langue d'enseignement : le site (boutons,
  // formulaires, bandeaux) ET le contenu des cours, des exercices et
  // des réponses du tuteur IA sont produits dans cette langue.
  //
  // `fr` est la langue de référence (source de vérité des libellés).
  // Une clé absente d'une langue retombe sur `en`, puis sur `fr`.
  const LANGUES = {
    fr: {
      nom: 'Français',
      dir: 'ltr',
      instructionIA: 'Rédige l\'intégralité de ta réponse en français.',
      ui: {
        'nav.signin': 'Se connecter / S\'inscrire',
        'nav.space': '👤 Mon Espace Élève',
        'nav.admin': '⚙️ Espace Admin',
        'nav.logout': 'Déconnexion',
        'hero.title': 'Révise intelligemment pour réussir tes examens.',
        'hero.title1': 'Révise intelligemment pour',
        'hero.title2': 'réussir tes examens.',
        'hero.sub': 'Fiches synthétiques, résumés de cours et QCM interactifs pour le Brevet (3ème) et le BAC.',
        'hero.guide': 'Guide Vidéo (1 min) : Comment réussir avec Revisy ?',
        'hero.search': 'Que veux-tu réviser aujourd\'hui ? (ex: Pythagore, Génétique...)',
        'hero.cta': 'Commencer gratuitement',
        'hero.statFiches': 'Fiches PDF',
        'hero.statQcm': 'QCM Corrigés',
        'hero.statTaux': 'Taux de réussite',
        'lib.bibliotheque': 'Bibliothèque de Révision',
        'lib.bibliothequeSub': 'Sélectionne ton examen et commence à réviser.',
        'chat.aide': "Besoin d'aide ?",
        'pricing.badge': '💎 FORMULES SANS ENGAGEMENT',
        'pricing.title': 'Tarifs clairs & Abonnements Mensuels Illimités',
        'pricing.sub': 'Profite de 3 chapitres gratuits par matière, puis choisis la liberté à la pièce ou l\'accès total illimité.',
        'pricing.decouverte': '3 Chapitres Gratuits',
        'pricing.decouverteSub': 'Idéal pour tester la qualité pédagogique de chaque discipline sans payer un franc.',
        'pricing.passBrevet': 'Abonnement Mensuel 3ème',
        'pricing.passBrevetSub': 'Débloque l\'intégralité du programme officiel du BEPC en illimité.',
        'pricing.passBac': 'Abonnement Mensuel BAC',
        'pricing.passBacSub': 'Accès illimité à toutes les séries BAC : A, B, C, D et G.',
        'pricing.ctaBrevet': 'Activer Pass Brevet',
        'pricing.ctaBac': 'Activer Pass BAC',
        'pricing.perMonth': '/ mois',
        'pricing.free': '3 premiers chapitres de chaque matière',
        'pricing.qcm': '50 QCM et Vrai/Faux avec corrigés détaillés',
        'pricing.fiches': 'Fiches de cours synthétiques + Exemples résolus',
        'pricing.ia': 'Assistant IA de révision 24h/24',
        'pricing.unlock': '100% des chapitres débloqués',
        'pricing.ia2': 'Accès illimité pendant 30 jours',
        'banner.title': 'Contenu Revisy national en préparation — {pays}.',
        'banner.body': 'Tu es en {pays} — les prix sont affichés en {devise}. Le contenu Revisy disponible ici est un modèle de révision aligné sur le programme Bénin ; il ne constitue pas le programme officiel de {pays}. Le programme officiel {pays} sera publié dans Revisy dès que sa mise en œuvre sera validée par les autorités compétentes.',
        'auth.signupNote': 'Création d\'un compte élève uniquement.',
        'auth.name': 'Nom complet',
        'auth.email': 'Adresse email',
        'auth.password': 'Mot de passe',
        'auth.passwordConfirm': 'Confirmer le mot de passe',
        'auth.classe': 'Ma classe',
        'auth.serie': 'Ma série',
        'auth.pays': 'Mon pays',
        'auth.paysHint': 'Le programme officiel et les prix sont adaptés à ton pays. Les pays africains sont proposés en premier.',
        'auth.create': 'Créer mon compte',
        'auth.login': 'Se connecter',
        'dash.welcome': 'Ravi de te revoir ! 👋',
        'dash.pays': 'Ton pays :',
        'dash.classe': 'Ta classe :',
        'dash.modifier': 'Modifier',
        'dash.compteActif': 'Compte Élève Actif',
        'exercices.titre': 'Exercices du chapitre',
        'exercices.info': 'exercices affichés',
        'exercices.preparation': 'Exercices en préparation…',
        'exercices.lot': 'Questions {de} à {au}',
        'exercices.clic': '(cliquez pour afficher)',
        'dash.classeLocale': '✅ Classe enregistrée sur cet appareil — elle sera synchronisée avec ton compte.',
        'epreuves.sujet': 'Sujet (gratuit)',
        'epreuves.corrige': 'Corrigé (payant)',
        'epreuves.source': 'Source',
        'epreuves.telechargerSujet': 'Télécharger le sujet',
        'epreuves.telechargerCorrige': 'Télécharger le corrigé',
        'epreuves.debloquer': 'Débloquer le corrigé',
        'epreuves.aucune': 'Aucune épreuve publiée pour le moment. Les sujets arrivent bientôt !',
        'epreuves.sourcesTitre': 'Où trouver les sujets d\'examen',
        'epreuves.typesTitre': 'Épreuves types à télécharger',
        'epreuves.typesIntro': 'Sujets et corrigés écrits par nos soins, à télécharger gratuitement en PDF ou en Word.',
        'epreuves.typesTelecharger': 'Télécharger',
        'epreuves.sourcesIntro': 'Ces catalogues restent la propriété de leur éditeur : Revisy n\'en recopie aucun document, il te conduit directement à la source.',
        'epreuves.sourcesOuvrir': 'Ouvrir le catalogue',
        'epreuves.sourcesHeberge': 'Document hébergé par la source',
        'epreuves.connexion': 'Connecte-toi pour télécharger les épreuves.',
        'epreuves.classe': 'Classe',
        'epreuves.serie': 'Série',
        'epreuves.format': 'Format',
        'epreuves.consulter': 'Consulter le corrigé',
        'epreuves.bareme': 'Barème',
        'epreuves.difficulte': 'Difficulté',
        'epreuves.validee': 'Corrigé validé par l\'équipe',
        'epreuves.nonValidee': 'En cours de validation',
        'epreuves.apercu': 'Ce que contient le corrigé',
        'epreuves.signaler': 'Signaler une erreur',
        'epreuves.signale': 'Merci : l\'erreur a été signalée à l\'équipe.',
        'epreuves.message': 'Ton message',
        'epreuves.envoyer': 'Envoyer',
        'epreuves.activite': 'Activité des élèves',
        'epreuves.achats': 'Achats',
        'epreuves.telechargements': 'Téléchargements',
        'epreuves.consultations': 'Consultations',
        'epreuves.signalements': 'Signalements',
        'epreuves.facile': 'Facile',
        'epreuves.moyen': 'Moyen',
        'epreuves.difficile': 'Difficile',
        'epreuves.solution': 'Solution détaillée',
        'epreuves.journalInactif': 'Journal des téléchargements inactif (clé service absente sur le serveur).',
        'epreuves.validationRequise': 'Corrigé non validé : il ne peut pas être mis en ligne avant relecture.',
        'epreuves.matiereToutes': 'Toutes les matières',
        'epreuves.anneesToutes': 'Toutes les années',
        'epreuves.classesToutes': 'Toutes les classes',
        'epreuves.seriesToutes': 'Toutes les séries',
        'epreuves.natureNational': 'Sessions nationales',
        'epreuves.natureDepartemental': 'Examens départementaux',
        'epreuves.natureBlanc': 'Examens blancs',
        'exercices.resume': '{n} exercices QCM / Vrai-Faux pour ce chapitre',
        'exercices.partage': '(banque partagée)',
        'exercices.generes': '(générés pour vous)',
        'exercices.cache': '(cache local)',
        'exercices.local': '(hors-ligne)',
        'quota.titre': 'Mode hors-ligne (quota IA atteint)',
        'quota.corps': "Le quota d'IA du jour est atteint : ce contenu provient de ton cache local. Les nouveaux chapitres seront générés automatiquement dans {minutes} minutes.",
        'cours.introTitre': 'Introduction et méthode de travail',
        'cours.intro': "Bienvenue dans le cours de {matiere} pour {pays}.\n\n🎯 Objectifs :\n• Maîtriser les notions du programme officiel de {pays}\n• Développer la méthode de résolution de problèmes\n• S'entraîner avec les QCM et exercices de chaque chapitre\n\n📚 Méthode de travail :\n1. Lire le cours et retenir les définitions clés\n2. Comprendre les exemples et la méthode de rédaction\n3. S'entraîner sur les exercices du chapitre\n4. Revenir sur les acquis chaque semaine",
        'cours.chapitre': '📚 {titre}\n\nCe chapitre suit le programme officiel de {pays}. Le contenu détaillé est en cours de préparation.',
        'cours.exempleTitre': 'Exemple guidé',
        'cours.exempleEnonce': 'Énoncé type examen.',
        'cours.exempleSolution': 'Correction détaillée.',
        'chat.titre': 'Assistant Revisy AI',
        'chat.bienvenue': 'Salut ! 👋 Bloqué sur un exercice ou une question ? Pose-moi ton problème !',
        'chat.placeholder': 'Pose ta question...',
        'chat.suggestion1': 'Explique le théorème de Pythagore',
        'chat.suggestion2': "C'est quoi la photosynthèse ?",
        'chat.suggestion3': 'Rappelle-moi les lois de Newton',
        'chat.suggestion4': 'Comment calculer une dérivée ?',
        'chat.suggestion5': 'Aide-moi en économie (offre/demande)',
        'chat.rateLimit': "⏳ Tu as posé beaucoup de questions d'affilée. Patiente quelques minutes, puis réessaie.",
        'chat.indisponible': "⚠️ Le tuteur IA est momentanément indisponible : voici une réponse de secours. Réessaie dans quelques instants.",
        'chat.sansReponse': "Désolé, je n'ai pas de réponse précise pour ça dans ma base de connaissances locale. 🤔\n\nNiveau actuel : {niveau}\n\nEssaie de me poser une question sur un cours précis, ou clique sur une suggestion ci-dessus. Tu peux aussi ouvrir tes fiches dans « Mes Cours » ou faire un QCM !",
        'chat.fiche': '📘 Fiche de révision (base de connaissances locale) :'
      }
    },
    en: {
      nom: 'English',
      dir: 'ltr',
      instructionIA: 'Write your entire answer in English.',
      ui: {
        'nav.signin': 'Sign in / Sign up',
        'nav.space': '👤 My learning space',
        'nav.admin': '⚙️ Admin area',
        'nav.logout': 'Log out',
        'hero.title': 'Revise smarter to pass your exams.',
        'hero.title1': 'Revise smarter to',
        'hero.title2': 'pass your exams.',
        'hero.sub': 'Clear revision notes, course summaries and interactive quizzes for the Brevet (3rd year) and the BAC.',
        'hero.guide': 'Video guide (1 min): how to succeed with Revisy?',
        'hero.search': 'What do you want to revise today? (e.g. Pythagoras, Genetics...)',
        'hero.cta': 'Start for free',
        'hero.statFiches': 'PDF lessons',
        'hero.statQcm': 'Quizzes with answers',
        'hero.statTaux': 'Success rate',
        'lib.bibliotheque': 'Revision Library',
        'lib.bibliothequeSub': 'Choose your exam and start revising.',
        'chat.aide': 'Need help?',
        'pricing.badge': '💎 NO COMMITMENT PLANS',
        'pricing.title': 'Clear prices & unlimited monthly plans',
        'pricing.sub': 'Get 3 free chapters in every subject, then pay per chapter or unlock everything.',
        'pricing.decouverte': '3 Free Chapters',
        'pricing.decouverteSub': 'The ideal way to test the teaching quality of every subject without paying a cent.',
        'pricing.passBrevet': 'Monthly plan — 3rd year',
        'pricing.passBrevetSub': 'Unlock the entire official Brevet programme.',
        'pricing.passBac': 'Monthly plan — BAC',
        'pricing.passBacSub': 'Unlimited access to all BAC series: A, B, C, D and G.',
        'pricing.ctaBrevet': 'Activate the Brevet plan',
        'pricing.ctaBac': 'Activate the BAC plan',
        'pricing.perMonth': '/ month',
        'pricing.free': 'First 3 chapters of every subject',
        'pricing.qcm': '50 multiple-choice and true/false questions with detailed answers',
        'pricing.fiches': 'Revision notes + worked examples',
        'pricing.ia': 'AI revision assistant, 24/7',
        'pricing.unlock': '100% of chapters unlocked',
        'pricing.ia2': 'Unlimited access for 30 days',
        'banner.title': 'Revisy generic revision for {pays} — official national programme coming soon.',
        'banner.body': 'You are in {pays} — prices are shown in {devise}. The current content is a Revisy revision model aligned with the Benin programme; it is not the official national programme of {pays}. The official {pays} programme will be published here as soon as it is validated by the competent authorities.',
        'auth.signupNote': 'Student account only.',
        'auth.name': 'Full name',
        'auth.email': 'Email address',
        'auth.password': 'Password',
        'auth.passwordConfirm': 'Confirm password',
        'auth.classe': 'My class',
        'auth.serie': 'My series',
        'auth.pays': 'My country',
        'auth.paysHint': 'The official programme and the prices adapt to your country. African countries come first.',
        'auth.create': 'Create my account',
        'auth.login': 'Sign in',
        'dash.welcome': 'Welcome back! 👋',
        'dash.pays': 'Your country:',
        'dash.classe': 'Your class:',
        'dash.modifier': 'Change',
        'dash.compteActif': 'Active student account',
        'exercices.titre': 'Chapter exercises',
        'exercices.info': 'exercises displayed',
        'exercices.preparation': 'Preparing exercises…',
        'exercices.lot': 'Questions {de} to {au}',
        'exercices.clic': '(click to display)',
        'dash.classeLocale': '✅ Class saved on this device — it will be synced with your account.',
        'epreuves.sujet': 'Past paper (free)',
        'epreuves.corrige': 'Answer key (paid)',
        'epreuves.source': 'Source',
        'epreuves.telechargerSujet': 'Download the past paper',
        'epreuves.telechargerCorrige': 'Download the answer key',
        'epreuves.debloquer': 'Unlock the answer key',
        'epreuves.aucune': 'No past paper published yet. They are coming soon!',
        'epreuves.sourcesTitre': 'Where to find past papers',
        'epreuves.typesTitre': 'Practice papers to download',
        'epreuves.typesIntro': 'Papers and solutions written by our team, free to download as PDF or Word.',
        'epreuves.typesTelecharger': 'Download',
        'epreuves.sourcesIntro': 'These catalogues stay the property of their publisher: Revisy does not copy a single document, it takes you straight to the source.',
        'epreuves.sourcesOuvrir': 'Open the catalogue',
        'epreuves.sourcesHeberge': 'Document hosted by the source',
        'epreuves.connexion': 'Sign in to download the past papers.',
        'epreuves.classe': 'Class',
        'epreuves.serie': 'Stream',
        'epreuves.format': 'Format',
        'epreuves.consulter': 'Read the answer key',
        'epreuves.bareme': 'Marking scheme',
        'epreuves.difficulte': 'Difficulty',
        'epreuves.validee': 'Answer key validated by our team',
        'epreuves.nonValidee': 'Being validated',
        'epreuves.apercu': 'What the answer key contains',
        'epreuves.signaler': 'Report an error',
        'epreuves.signale': 'Thanks: the error was reported to our team.',
        'epreuves.message': 'Your message',
        'epreuves.envoyer': 'Send',
        'epreuves.activite': 'Student activity',
        'epreuves.achats': 'Purchases',
        'epreuves.telechargements': 'Downloads',
        'epreuves.consultations': 'Views',
        'epreuves.signalements': 'Error reports',
        'epreuves.facile': 'Easy',
        'epreuves.moyen': 'Medium',
        'epreuves.difficile': 'Hard',
        'epreuves.solution': 'Detailed solution',
        'epreuves.journalInactif': 'Download log inactive (service key missing on the server).',
        'epreuves.validationRequise': 'Answer key not validated: it cannot be published before review.',
        'epreuves.matiereToutes': 'All subjects',
        'epreuves.anneesToutes': 'All years',
        'epreuves.classesToutes': 'All classes',
        'epreuves.seriesToutes': 'All streams',
        'epreuves.natureNational': 'National sessions',
        'epreuves.natureDepartemental': 'Departmental exams',
        'epreuves.natureBlanc': 'Mock exams',
        'exercices.resume': '{n} QCM / True-False exercises for this chapter',
        'exercices.partage': '(shared bank)',
        'exercices.generes': '(generated for you)',
        'exercices.cache': '(local cache)',
        'exercices.local': '(offline)',
        'quota.titre': 'Offline mode (AI quota reached)',
        'quota.corps': 'The daily AI quota is reached: this content comes from your local cache. New chapters will be generated automatically in {minutes} minutes.',
        'cours.introTitre': 'Introduction and study method',
        'cours.intro': "Welcome to the {matiere} course for {pays}.\n\n🎯 Goals:\n• Master the topics of the official {pays} programme\n• Build a solid problem-solving method\n• Practise with the quizzes and exercises of every chapter\n\n📚 How to study:\n1. Read the lesson and note the key definitions\n2. Understand the worked examples and the writing method\n3. Practise with the chapter exercises\n4. Review what you have learnt every week",
        'cours.chapitre': '📚 {titre}\n\nThis chapter follows the official {pays} programme. The detailed content is being prepared.',
        'cours.exempleTitre': 'Worked example',
        'cours.exempleEnonce': 'Typical exam question.',
        'cours.exempleSolution': 'Detailed answer.',
        'chat.titre': 'Revisy AI Assistant',
        'chat.bienvenue': 'Hi there! 👋 Stuck on an exercise or a question? Tell me your problem!',
        'chat.placeholder': 'Ask your question...',
        'chat.suggestion1': 'Explain the Pythagorean theorem',
        'chat.suggestion2': 'What is photosynthesis?',
        'chat.suggestion3': 'Remind me of Newton’s laws',
        'chat.suggestion4': 'How do I calculate a derivative?',
        'chat.suggestion5': 'Help me with economics (supply/demand)',
        'chat.rateLimit': "⏳ You have asked a lot of questions in a row. Wait a few minutes, then try again.",
        'chat.indisponible': "⚠️ The AI tutor is temporarily unavailable: here is a fallback answer. Try again in a few moments.",
        'chat.sansReponse': "Sorry, I don't have a precise answer for that in my local knowledge base. 🤔\n\nCurrent level: {niveau}\n\nTry asking me about a specific lesson, or click a suggestion below. You can also open your sheets in “My Courses” or do a quiz!",
        'chat.fiche': '📘 Revision sheet (local knowledge base):'
      }
    },
    ar: {
      nom: 'العربية',
      dir: 'rtl',
      instructionIA: 'اكتب جوابك بالكامل باللغة العربية.',
      ui: {
        'nav.signin': 'تسجيل الدخول / إنشاء حساب',
        'nav.space': '👤 مساحتي التعليمية',
        'nav.admin': '⚙️ فضاء الإدارة',
        'nav.logout': 'تسجيل الخروج',
        'hero.title': 'راجع بذكاء لنجح في امتحاناتك.',
        'hero.title1': 'راجع بذكاء',
        'hero.title2': 'لتنجح في امتحاناتك.',
        'hero.sub': 'ملخصات الدروس والمواد المراجعة واختبارات تفاعلية لشهادة التعليم المتوسط وال bac.',
        'hero.guide': 'دليل فيديو (دقيقة واحدة): كيف تنجح مع Revisy؟',
        'hero.search': 'ما الذي تريد مراجعته اليوم؟ (مثال: فيثاغورس، وراثة...)',
        'hero.cta': 'ابدأ مجاناً',
        'hero.statFiches': 'مذكرات PDF',
        'hero.statQcm': 'اختبارات مصححة',
        'hero.statTaux': 'نسبة النجاح',
        'lib.bibliotheque': 'مكتبة المراجعة',
        'lib.bibliothequeSub': 'اختر امتحانك وابدأ المراجعة.',
        'chat.aide': 'هل تحتاج إلى مساعدة؟',
        'pricing.badge': '💎 عروض بدون التزام',
        'pricing.title': 'أسعار واضحة واشتراكات شهرية غير محدودة',
        'pricing.sub': 'استفد من 3 فصول مجانية في كل مادة، ثم اختر الدفع لكل فصل أو الوصول الكامل.',
        'pricing.decouverte': '3 فصول مجانية',
        'pricing.decouverteSub': 'الطريقة المثالية لاختبار جودة التعليم في كل مادة دون دفع أي مبلغ.',
        'pricing.passBrevet': 'اشتراك شهري — السنة الثالثة',
        'pricing.passBrevetSub': 'افتح كامل البرنامج الرسمي لشهادة التعليم المتوسط.',
        'pricing.passBac': 'اشتراك شهري — البكالوريا',
        'pricing.passBacSub': 'وصول غير محدود إلى كل فروع البكالوريا: A، B، C، D و G.',
        'pricing.ctaBrevet': 'تفعيل اشتراك التخرج',
        'pricing.ctaBac': 'تفعيل اشتراك البكالوريا',
        'pricing.perMonth': '/ شهر',
        'banner.title': 'محتوى Revisy لبلد {pays} — البرنامج الرسمي يحضر.',
        'banner.body': 'أنت في {pays} — الأسعار تُعرض بـ {devise}. المحتوى الحالي نموذج مراجعة Revisy مبني على البرنامج البنيني؛ وهو ليس البرنامج الرسمي لـ {pays}. سيتم نشر البرنامج الرسمي لـ {pays} هنا فور اعتماده من الجهات المختصة.',
        'auth.name': 'الاسم الكامل',
        'auth.email': 'البريد الإلكتروني',
        'auth.password': 'كلمة المرور',
        'auth.passwordConfirm': 'تأكيد كلمة المرور',
        'auth.classe': 'فوجي',
        'auth.serie': 'السلسلة',
        'auth.pays': 'بلدي',
        'auth.paysHint': 'البرنامج الرسمي والأسعار تتكيف مع بلدك. تُعرض الدول الأفريقية أولاً.',
        'auth.create': 'إنشاء حسابي',
        'auth.login': 'تسجيل الدخول',
        'dash.welcome': 'مرحباً بعودتك! 👋',
        'dash.pays': 'بلدك:',
        'dash.classe': 'فوجك:',
        'dash.modifier': 'تغيير',
        'dash.compteActif': 'حساب تلميذ نشط',
        'exercices.titre': 'تمارين الفصل',
        'exercices.info': 'تمارين معروضة',
        'exercices.preparation': 'جارٍ تحضير التمارين…',
        'exercices.lot': 'الأسئلة {de} إلى {au}',
        'exercices.clic': '(انقر للعرض)',
        'dash.classeLocale': '✅ تم حفظ صفك على هذا الجهاز — وسيتم مزامنته مع حسابك.',
        'epreuves.sujet': 'موضوع (مجاني)',
        'epreuves.corrige': 'تصحيح (مدفوع)',
        'epreuves.source': 'المصدر',
        'epreuves.telechargerSujet': 'تحميل الموضوع',
        'epreuves.telechargerCorrige': 'تحميل التصحيح',
        'epreuves.debloquer': 'فتح التصحيح',
        'epreuves.aucune': 'لا توجد مواضيع منشورة بعد. ستصل قريبًا!',
        'epreuves.sourcesTitre': 'أين تجد مواضيع الامتحانات',
        'epreuves.typesTitre': 'مواضيع نموذجية للتحميل',
        'epreuves.typesIntro': 'مواضيع وحلول كتبها فريقنا، للتحميل مجانًا بصيغة PDF أو Word.',
        'epreuves.typesTelecharger': 'تحميل',
        'epreuves.sourcesIntro': 'تبقى هذه الدلائل ملكًا لناشرها: Revisy لا ينسخ أي مستند، بل يوصلك مباشرة إلى المصدر.',
        'epreuves.sourcesOuvrir': 'افتح الدليل',
        'epreuves.sourcesHeberge': 'المستند مستضاف لدى المصدر',
        'epreuves.connexion': 'سجّل الدخول لتحميل المواضيع.',
        'epreuves.classe': 'الفوج',
        'epreuves.serie': 'السلسلة',
        'epreuves.format': 'الصيغة',
        'epreuves.consulter': 'عرض التصحيح',
        'epreuves.bareme': 'سلم التنقيط',
        'epreuves.difficulte': 'الصعوبة',
        'epreuves.validee': 'تصحيح تحقّق منه الفريق',
        'epreuves.nonValidee': 'قيد التحقق',
        'epreuves.apercu': 'محتوى التصحيح',
        'epreuves.signaler': 'الإبلاغ عن خطأ',
        'epreuves.signale': 'شكرًا: تم الإبلاغ عن الخطأ للفريق.',
        'epreuves.message': 'رسالتك',
        'epreuves.envoyer': 'إرسال',
        'epreuves.activite': 'نشاط التلاميذ',
        'epreuves.achats': 'المشتريات',
        'epreuves.telechargements': 'التنزيلات',
        'epreuves.consultations': 'المعاينات',
        'epreuves.signalements': 'بلاغات الأخطاء',
        'epreuves.facile': 'سهل',
        'epreuves.moyen': 'متوسط',
        'epreuves.difficile': 'صعب',
        'epreuves.solution': 'حل مفصّل',
        'epreuves.journalInactif': 'سجل التنزيلات معطّل (مفتاح الخدمة غير موجود على الخادم).',
        'epreuves.validationRequise': 'التصحيح غير مُتحقَّق منه: لا يمكن نشره قبل المراجعة.',
        'epreuves.matiereToutes': 'كل المواد',
        'epreuves.anneesToutes': 'كل السنوات',
        'epreuves.classesToutes': 'كل الفوج',
        'epreuves.seriesToutes': 'كل السلاسل',
        'epreuves.natureNational': 'الامتحانات الوطنية',
        'epreuves.natureDepartemental': 'امتحانات المقاطعات',
        'epreuves.natureBlanc': 'امتحانات تجريبية',
        'exercices.resume': '{n} تمارين اختيار من متعدد / صح وخطأ لهذا الفصل',
        'exercices.partage': '(بنك مشترك)',
        'exercices.generes': '(مولّدة لك)',
        'exercices.cache': '(ذاكرة التخزين المحلية)',
        'exercices.local': '(دون اتصال)',
        'quota.titre': 'وضع عدم الاتصال (تم بلوغ حصة الذكاء الاصطناعي)',
        'quota.corps': 'تم بلوغ حصة الذكاء الاصطناعي اليومية: هذا المحتوى يأتي من ذاكرة التخزين المحلية. سيتم توليد الفصول الجديدة تلقائيًا خلال {minutes} دقيقة.',
        'chat.titre': 'مساعد Revisy الذكي',
        'chat.bienvenue': 'مرحباً! 👋 هل علقت في تمرين أو سؤال؟ أخبرني بالمشكلة!',
        'chat.placeholder': 'اكتب سؤالك...',
        'chat.suggestion1': 'اشرح مبرهنة فيثاغورس',
        'chat.suggestion2': 'ما هو التمثيل الضوئي؟',
        'chat.suggestion3': 'ذكّرني بقوانين نيوتن',
        'chat.suggestion4': 'كيف أحسب المشتقة؟',
        'chat.suggestion5': 'ساعدني في الاقتصاد (العرض/الطلب)',
        'chat.rateLimit': '⏳ طرحت أسئلة كثيرة متتالية. انتظر بضع دقائق ثم أعد المحاولة.',
        'chat.indisponible': '⚠️ المعلم الذكي غير متاح مؤقتاً: إليك إجابة احتياطية. أعد المحاولة بعد قليل.',
        'chat.sansReponse': "عذراً، لا لدي جواب دقيق لهذا في قاعدة معرفتي المحلية. 🤔\n\nالمستوى الحالي: {niveau}\n\nاسألني عن درس محدد، أو اضغط على أحد الاقتراحات. يمكنك أيضاً فتح ملخصاتك في «دروسي» أو حل اختبار!",
        'chat.fiche': '📘 ملخص المراجعة (قاعدة المعرفة المحلية):'
      }
    },
    pt: {
      nom: 'Português',
      dir: 'ltr',
      instructionIA: 'Escreva toda a sua resposta em português.',
      ui: {
        'nav.signin': 'Entrar / Criar conta',
        'nav.space': '👤 Meu espaço de aprendizagem',
        'nav.admin': '⚙️ Área do administrador',
        'nav.logout': 'Sair',
        'hero.title': 'Estude de forma inteligente para passar nos exames.',
        'hero.title1': 'Estude de forma inteligente',
        'hero.title2': 'para passar nos exames.',
        'hero.sub': 'Resumos de aulas, sínteses e(questionários) interativos para o Brevet (3.º ano) e o BAC.',
        'hero.guide': 'Guia em vídeo (1 min): como ter sucesso com o Revisy?',
        'hero.search': 'O que queres estudar hoje? (ex.: Pitágoras, Genética...)',
        'hero.cta': 'Começar grátis',
        'hero.statFiches': 'Aulas em PDF',
        'hero.statQcm': 'Questionários corrigidos',
        'hero.statTaux': 'Taxa de sucesso',
        'lib.bibliotheque': 'Biblioteca de Revisão',
        'lib.bibliothequeSub': 'Escolhe o teu exame e começa a estudar.',
        'chat.aide': 'Precisas de ajuda?',
        'pricing.badge': '💎 PLANOS SEM COMPROMISSO',
        'pricing.title': 'Preços claros e planos mensais ilimitados',
        'pricing.sub': 'Aproveita 3 capítulos grátis em cada disciplina e escolhe pagar por capítulo ou desbloquear tudo.',
        'pricing.decouverte': '3 Capítulos Grátis',
        'pricing.decouverteSub': 'A forma ideal de testar a qualidade pedagógica de cada disciplina sem pagar nada.',
        'pricing.passBrevet': 'Plano Mensal — 3.º ano',
        'pricing.passBrevetSub': 'Desbloqueia todo o programa oficial do Brevet.',
        'pricing.passBac': 'Plano Mensal — BAC',
        'pricing.passBacSub': 'Acesso ilimitado a todas as séries do BAC: A, B, C, D e G.',
        'pricing.ctaBrevet': 'Ativar o plano Brevet',
        'pricing.ctaBac': 'Ativar o plano BAC',
        'pricing.perMonth': '/ mês',
        'banner.title': 'Conteúdo Revisy para {pays} — programa nacional oficial por chegar.',
        'banner.body': 'Estás em {pays} — preços exibidos em {devise}. O conteúdo atual é um modelo de revisão Revisy alinhado ao programa do Benin; não é o programa oficial nacional de {pays}. O programa oficial de {pays} será publicado aqui assim que for validado pelas autoridades competentes.',
        'auth.name': 'Nome completo',
        'auth.email': 'Endereço de e-mail',
        'auth.password': 'Palavra-passe',
        'auth.passwordConfirm': 'Confirmar palavra-passe',
        'auth.classe': 'A minha turma',
        'auth.serie': 'A minha série',
        'auth.pays': 'O meu país',
        'auth.paysHint': 'O programa oficial e os preços adaptam-se ao teu país. Os países africanos aparecem primeiro.',
        'auth.create': 'Criar a minha conta',
        'auth.login': 'Entrar',
        'dash.welcome': 'Bem-vindo de volta! 👋',
        'dash.pays': 'O teu país:',
        'dash.classe': 'A tua turma:',
        'dash.modifier': 'Alterar',
        'dash.compteActif': 'Conta de aluno ativa',
        'exercices.titre': 'Exercícios do capítulo',
        'exercices.info': 'exercícios apresentados',
        'exercices.preparation': 'A preparar exercícios…',
        'exercices.lot': 'Perguntas {de} a {au}',
        'exercices.clic': '(clique para mostrar)',
        'dash.classeLocale': '✅ Turma guardada neste dispositivo — será sincronizada com a sua conta.',
        'epreuves.sujet': 'Prova (grátis)',
        'epreuves.corrige': 'Gabarito (pago)',
        'epreuves.source': 'Fonte',
        'epreuves.telechargerSujet': 'Baixar a prova',
        'epreuves.telechargerCorrige': 'Baixar o gabarito',
        'epreuves.debloquer': 'Desbloquear o gabarito',
        'epreuves.aucune': 'Nenhuma prova publicada ainda. Chegam em breve!',
        'epreuves.sourcesTitre': 'Onde encontrar os enunciados de exame',
        'epreuves.typesTitre': 'Provas-modelo para download',
        'epreuves.typesIntro': 'Provas e resoluções escritas pela nossa equipa, para descarregar gratuitamente em PDF ou Word.',
        'epreuves.typesTelecharger': 'Descarregar',
        'epreuves.sourcesIntro': 'Estes catálogos continuam a ser propriedade do seu editor: o Revisy não copia nenhum documento, leva-te diretamente à fonte.',
        'epreuves.sourcesOuvrir': 'Abrir o catálogo',
        'epreuves.sourcesHeberge': 'Documento alojado na fonte',
        'epreuves.connexion': 'Inicia sessão para baixar as provas.',
        'epreuves.classe': 'Turma',
        'epreuves.serie': 'Série',
        'epreuves.format': 'Formato',
        'epreuves.consulter': 'Ver o gabarito',
        'epreuves.bareme': 'Escala de avaliação',
        'epreuves.difficulte': 'Dificuldade',
        'epreuves.validee': 'Gabarito validado pela equipa',
        'epreuves.nonValidee': 'Em validação',
        'epreuves.apercu': 'O que inclui o gabarito',
        'epreuves.signaler': 'Comunicar um erro',
        'epreuves.signale': 'Obrigado: o erro foi comunicado à equipa.',
        'epreuves.message': 'A tua mensagem',
        'epreuves.envoyer': 'Enviar',
        'epreuves.activite': 'Atividade dos alunos',
        'epreuves.achats': 'Compras',
        'epreuves.telechargements': 'Transferências',
        'epreuves.consultations': 'Consultas',
        'epreuves.signalements': 'Comunicados de erro',
        'epreuves.facile': 'Fácil',
        'epreuves.moyen': 'Médio',
        'epreuves.difficile': 'Difícil',
        'epreuves.solution': 'Resolução detalhada',
        'epreuves.journalInactif': 'Registo de transferências inativo (chave de serviço em falta no servidor).',
        'epreuves.validationRequise': 'Gabarito não validado: não pode ser publicado antes da revisão.',
        'epreuves.matiereToutes': 'Todas as matérias',
        'epreuves.anneesToutes': 'Todos os anos',
        'epreuves.classesToutes': 'Todas as turmas',
        'epreuves.seriesToutes': 'Todas as séries',
        'epreuves.natureNational': 'Sessões nacionais',
        'epreuves.natureDepartemental': 'Exames departamentais',
        'epreuves.natureBlanc': 'Exames simulados',
        'exercices.resume': '{n} exercícios de múltipla escolha / verdadeiro-falso para este capítulo',
        'exercices.partage': '(banco compartilhado)',
        'exercices.generes': '(gerados para você)',
        'exercices.cache': '(cache local)',
        'exercices.local': '(offline)',
        'quota.titre': 'Modo offline (cota de IA atingida)',
        'quota.corps': 'A cota diária de IA foi atingida: este conteúdo vem do seu cache local. Os novos capítulos serão gerados automaticamente em {minutes} minutos.',
        'chat.titre': 'Assistente Revisy IA',
        'chat.bienvenue': 'Olá! 👋 Com dificuldade num exercício ou numa dúvida? Explica-me o teu problema!',
        'chat.placeholder': 'Escreve a tua pergunta...',
        'chat.suggestion1': 'Explica o teorema de Pitágoras',
        'chat.suggestion2': 'O que é a fotossíntese?',
        'chat.suggestion3': 'Lembra-me as leis de Newton',
        'chat.suggestion4': 'Como se calcula uma derivada?',
        'chat.suggestion5': 'Ajuda-me em economia (oferta/procura)',
        'chat.rateLimit': '⏳ Fizeste muitas perguntas seguidas. Espera alguns minutos e tenta outra vez.',
        'chat.indisponible': '⚠️ O tutor de IA está temporariamente indisponível: aqui tens uma resposta de reserva. Tenta outra vez daqui a pouco.',
        'chat.sansReponse': "Desculpa, não tenho uma resposta precisa para isso na minha base de conhecimento local. 🤔\n\nNível atual: {niveau}\n\nTenta perguntar-me sobre uma aula específica, ou clica numa sugestão. Também podes abrir os teus resumos em «Os Meus Cursos» ou fazer um quiz!",
        'chat.fiche': '📘 Ficha de revisão (base de conhecimento local):'
      }
    },
    es: {
      nom: 'Español',
      dir: 'ltr',
      instructionIA: 'Escribe toda tu respuesta en español.',
      ui: {
        'nav.signin': 'Iniciar sesión / Registrarse',
        'nav.space': '👤 Mi espacio de aprendizaje',
        'nav.admin': '⚙️ Área del administrador',
        'nav.logout': 'Cerrar sesión',
        'hero.title': 'Estudia mejor para aprobar tus exámenes.',
        'hero.title1': 'Estudia mejor',
        'hero.title2': 'para aprobar tus exámenes.',
        'hero.sub': 'Resúmenes de lecciones, fichas y cuestionarios interactivos para el Brevet (3.º) y el BAC.',
        'hero.guide': 'Guía en vídeo (1 min): ¿cómo aprobar con Revisy?',
        'hero.search': '¿Qué quieres estudiar hoy? (ej.: Pitágoras, Genética...)',
        'hero.cta': 'Empezar gratis',
        'hero.statFiches': 'Fichas PDF',
        'hero.statQcm': 'Cuestionarios corregidos',
        'hero.statTaux': 'Tasa de éxito',
        'lib.bibliotheque': 'Biblioteca de Repaso',
        'lib.bibliothequeSub': 'Elige tu examen y empieza a estudiar.',
        'chat.aide': '¿Necesitas ayuda?',
        'pricing.badge': '💎 PLANES SIN COMPROMISO',
        'pricing.title': 'Precios claros y planes mensuales ilimitados',
        'pricing.sub': 'Disfruta de 3 capítulos gratis por asignatura y elige pagar por capítulo o desbloquearlo todo.',
        'pricing.decouverte': '3 Capítulos Gratis',
        'pricing.decouverteSub': 'La forma ideal de probar la calidad de cada asignatura sin pagar nada.',
        'pricing.passBrevet': 'Plan Mensual — 3.º',
        'pricing.passBrevetSub': 'Desbloquea todo el programa oficial del Brevet.',
        'pricing.passBac': 'Plan Mensual — BAC',
        'pricing.passBacSub': 'Acceso ilimitado a todas las series del BAC: A, B, C, D y G.',
        'pricing.ctaBrevet': 'Activar el plan Brevet',
        'pricing.ctaBac': 'Activar el plan BAC',
        'pricing.perMonth': '/ mes',
        'banner.title': 'Contenido Revisy para {pays} — programa nacional oficial próximamente.',
        'banner.body': 'Estás en {pays} — los precios se muestran en {devise}. El contenido actual es un modelo de revisión Revisy alineado con el programa de Benín; no es el programa oficial nacional de {pays}. El programa oficial de {pays} se publicará aquí tan pronto como lo validen las autoridades competentes.',
        'auth.name': 'Nombre completo',
        'auth.email': 'Correo electrónico',
        'auth.password': 'Contraseña',
        'auth.passwordConfirm': 'Confirmar contraseña',
        'auth.classe': 'Mi clase',
        'auth.serie': 'Mi serie',
        'auth.pays': 'Mi país',
        'auth.paysHint': 'El programa oficial y los precios se adaptan a tu país. Los países africanos aparecen primero.',
        'auth.create': 'Crear mi cuenta',
        'auth.login': 'Iniciar sesión',
        'dash.welcome': '¡Hola de nuevo! 👋',
        'dash.pays': 'Tu país:',
        'dash.classe': 'Tu clase:',
        'dash.modifier': 'Cambiar',
        'dash.compteActif': 'Cuenta de estudiante activa',
        'exercices.titre': 'Ejercicios del capítulo',
        'exercices.info': 'ejercicios mostrados',
        'exercices.preparation': 'Preparando ejercicios…',
        'exercices.lot': 'Preguntas {de} a {au}',
        'exercices.clic': '(haz clic para mostrar)',
        'dash.classeLocale': '✅ Clase guardada en este dispositivo — se sincronizará con tu cuenta.',
        'epreuves.sujet': 'Examen (gratis)',
        'epreuves.corrige': 'Solución (de pago)',
        'epreuves.source': 'Fuente',
        'epreuves.telechargerSujet': 'Descargar el examen',
        'epreuves.telechargerCorrige': 'Descargar la solución',
        'epreuves.debloquer': 'Desbloquear la solución',
        'epreuves.aucune': 'Todavía no hay exámenes publicados. ¡Llegarán pronto!',
        'epreuves.sourcesTitre': 'Dónde encontrar los exámenes',
        'epreuves.typesTitre': 'Exámenes tipo para descargar',
        'epreuves.typesIntro': 'Ejercicios y soluciones escritos por nuestro equipo, para descargar gratis en PDF o Word.',
        'epreuves.typesTelecharger': 'Descargar',
        'epreuves.sourcesIntro': 'Estos catálogos siguen siendo propiedad de su editor: Revisy no copia ningún documento, te lleva directamente a la fuente.',
        'epreuves.sourcesOuvrir': 'Abrir el catálogo',
        'epreuves.sourcesHeberge': 'Documento alojado en la fuente',
        'epreuves.connexion': 'Inicia sesión para descargar los exámenes.',
        'epreuves.classe': 'Curso',
        'epreuves.serie': 'Serie',
        'epreuves.format': 'Formato',
        'epreuves.consulter': 'Ver la solución',
        'epreuves.bareme': 'Escala de calificación',
        'epreuves.difficulte': 'Dificultad',
        'epreuves.validee': 'Solución validada por el equipo',
        'epreuves.nonValidee': 'En validación',
        'epreuves.apercu': 'Qué incluye la solución',
        'epreuves.signaler': 'Informar de un error',
        'epreuves.signale': 'Gracias: el error se ha informado al equipo.',
        'epreuves.message': 'Tu mensaje',
        'epreuves.envoyer': 'Enviar',
        'epreuves.activite': 'Actividad de los estudiantes',
        'epreuves.achats': 'Compras',
        'epreuves.telechargements': 'Descargas',
        'epreuves.consultations': 'Consultas',
        'epreuves.signalements': 'Errores informados',
        'epreuves.facile': 'Fácil',
        'epreuves.moyen': 'Media',
        'epreuves.difficile': 'Difícil',
        'epreuves.solution': 'Solución detallada',
        'epreuves.journalInactif': 'Registro de descargas inactivo (falta la clave de servicio en el servidor).',
        'epreuves.validationRequise': 'Solución sin validar: no puede publicarse antes de la revisión.',
        'epreuves.matiereToutes': 'Todas las materias',
        'epreuves.anneesToutes': 'Todos los años',
        'epreuves.classesToutes': 'Todas las clases',
        'epreuves.seriesToutes': 'Todas las series',
        'epreuves.natureNational': 'Sesiones nacionales',
        'epreuves.natureDepartemental': 'Exámenes departamentales',
        'epreuves.natureBlanc': 'Exámenes simulados',
        'exercices.resume': '{n} ejercicios de opción múltiple / verdadero-falso para este capítulo',
        'exercices.partage': '(banco compartido)',
        'exercices.generes': '(generados para ti)',
        'exercices.cache': '(caché local)',
        'exercices.local': '(sin conexión)',
        'quota.titre': 'Modo sin conexión (cuota de IA alcanzada)',
        'quota.corps': 'Se alcanzó la cuota diaria de IA: este contenido viene de tu caché local. Los nuevos capítulos se generarán automáticamente en {minutes} minutos.',
        'chat.titre': 'Asistente Revisy IA',
        'chat.bienvenue': '¡Hola! 👋 ¿Atascado con un ejercicio o una duda? ¡Cuéntame tu problema!',
        'chat.placeholder': 'Escribe tu pregunta...',
        'chat.suggestion1': 'Explica el teorema de Pitágoras',
        'chat.suggestion2': '¿Qué es la fotosíntesis?',
        'chat.suggestion3': 'Recuérdame las leyes de Newton',
        'chat.suggestion4': '¿Cómo se calcula una derivada?',
        'chat.suggestion5': 'Ayúdame en economía (oferta/demanda)',
        'chat.rateLimit': '⏳ Has hecho muchas preguntas seguidas. Espera unos minutos e inténtalo de nuevo.',
        'chat.indisponible': '⚠️ El tutor de IA no está disponible ahora mismo: aquí tienes una respuesta de respaldo. Inténtalo de nuevo en unos instantes.',
        'chat.sansReponse': "Lo siento, no tengo una respuesta precisa para eso en mi base de conocimiento local. 🤔\n\nNivel actual: {niveau}\n\nPrueba a preguntarme sobre una lección concreta, o haz clic en una sugerencia. También puedes abrir tus fichas en «Mis cursos» o hacer un cuestionario.",
        'chat.fiche': '📘 Ficha de repaso (base de conocimiento local):'
      }
    },
    it: {
      nom: 'Italiano',
      dir: 'ltr',
      instructionIA: 'Scrivi tutta la tua risposta in italiano.',
      ui: {
        'nav.signin': 'Accedi / Registrati',
        'nav.space': '👤 Il mio spazio di studio',
        'nav.admin': '⚙️ Area amministratore',
        'nav.logout': 'Esci',
        'hero.title': 'Studia in modo smart per superare gli esami.',
        'hero.title1': 'Studia in modo smart',
        'hero.title2': 'per superare gli esami.',
        'hero.sub': 'Sintesi delle lezioni, appunti e quiz interattivi per il Brevet (3ª) e il BAC.',
        'hero.guide': 'Guida video (1 min): come riuscire con Revisy?',
        'hero.search': 'Cosa vuoi studiare oggi? (es.: Pitagora, Genetica...)',
        'hero.cta': 'Inizia gratis',
        'hero.statFiches': 'Schede PDF',
        'hero.statQcm': 'Quiz con soluzioni',
        'hero.statTaux': 'Tasso di successo',
        'lib.bibliotheque': 'Biblioteca di Ripasso',
        'lib.bibliothequeSub': 'Scegli il tuo esame e inizia a studiare.',
        'chat.aide': 'Ti serve aiuto?',
        'pricing.badge': '💎 OFFERTE SENZA IMPEGNO',
        'pricing.title': 'Prezzi chiari e abbonamenti mensili illimitati',
        'pricing.sub': 'Prova 3 capitoli gratis per ogni materia, poi scegli di pagare a capitolo o sbloccare tutto.',
        'pricing.decouverte': '3 Capitoli Gratis',
        'pricing.decouverteSub': 'Il modo ideale per testare la qualità di ogni materia senza pagare nulla.',
        'pricing.passBrevet': 'Abbonamento Mensile — 3ª',
        'pricing.passBrevetSub': 'Sblocca tutto il programma ufficiale del Brevet.',
        'pricing.passBac': 'Abbonamento Mensile — BAC',
        'pricing.passBacSub': 'Accesso illimitato a tutte le serie del BAC: A, B, C, D e G.',
        'pricing.ctaBrevet': 'Attiva il piano Brevet',
        'pricing.ctaBac': 'Attiva il piano BAC',
        'pricing.perMonth': '/ mese',
        'banner.title': 'Contenuto Revisy per {pays} — programma nazionale ufficiale in cantiere.',
        'banner.body': 'Sei in {pays} — i prezzi sono mostrati in {devise}. Il contenuto attuale è un modello di revisione Revisy allineato al programa del Benin; non è il programma ufficiale nazionale di {pays}. Il programma ufficiale di {pays} sarà pubblicato qui non appena sarà validato dalle autorità competenti.',
        'auth.name': 'Nome completo',
        'auth.email': 'Indirizzo email',
        'auth.password': 'Password',
        'auth.passwordConfirm': 'Conferma password',
        'auth.classe': 'La mia classe',
        'auth.serie': 'La mia serie',
        'auth.pays': 'Il mio paese',
        'auth.paysHint': 'Il programma ufficiale e i prezzi si adattano al tuo paese. I paesi africani compaiono per primi.',
        'auth.create': 'Crea il mio account',
        'auth.login': 'Accedi',
        'dash.welcome': 'Bentornato! 👋',
        'dash.pays': 'Il tuo paese:',
        'dash.classe': 'La tua classe:',
        'dash.modifier': 'Modifica',
        'dash.compteActif': 'Account studente attivo',
        'exercices.titre': 'Esercizi del capitolo',
        'exercices.info': 'esercizi mostrati',
        'exercices.preparation': 'Preparazione degli esercizi…',
        'exercices.lot': 'Domande {de} a {au}',
        'exercices.clic': '(clic per mostrare)',
        'dash.classeLocale': '✅ Classe salvata su questo dispositivo — verrà sincronizzata con il tuo account.',
        'epreuves.sujet': 'Prova (gratis)',
        'epreuves.corrige': 'Soluzione (a pagamento)',
        'epreuves.source': 'Fonte',
        'epreuves.telechargerSujet': 'Scarica la prova',
        'epreuves.telechargerCorrige': 'Scarica la soluzione',
        'epreuves.debloquer': 'Sblocca la soluzione',
        'epreuves.aucune': 'Nessuna prova pubblicata per ora. Arrivano presto!',
        'epreuves.sourcesTitre': 'Dove trovare le prove d\'esame',
        'epreuves.typesTitre': 'Prove tipo da scaricare',
        'epreuves.typesIntro': 'Prove e soluzioni scritte dal nostro team, da scaricare gratis in PDF o Word.',
        'epreuves.typesTelecharger': 'Scarica',
        'epreuves.sourcesIntro': 'Questi cataloghi restano proprietà del loro editore: Revisy non copia alcun documento, ti porta direttamente alla fonte.',
        'epreuves.sourcesOuvrir': 'Apri il catalogo',
        'epreuves.sourcesHeberge': 'Documento ospitato dalla fonte',
        'epreuves.connexion': 'Accedi per scaricare le prove.',
        'epreuves.classe': 'Classe',
        'epreuves.serie': 'Serie',
        'epreuves.format': 'Formato',
        'epreuves.consulter': 'Consulta la soluzione',
        'epreuves.bareme': 'Griglia di valutazione',
        'epreuves.difficulte': 'Difficoltà',
        'epreuves.validee': 'Soluzione convalidata dal team',
        'epreuves.nonValidee': 'In validazione',
        'epreuves.apercu': 'Cosa contiene la soluzione',
        'epreuves.signaler': 'Segnala un errore',
        'epreuves.signale': 'Grazie: l\'errore è stato segnalato al team.',
        'epreuves.message': 'Il tuo messaggio',
        'epreuves.envoyer': 'Invia',
        'epreuves.activite': 'Attività degli studenti',
        'epreuves.achats': 'Acquisti',
        'epreuves.telechargements': 'Download',
        'epreuves.consultations': 'Consultazioni',
        'epreuves.signalements': 'Errori segnalati',
        'epreuves.facile': 'Facile',
        'epreuves.moyen': 'Medio',
        'epreuves.difficile': 'Difficile',
        'epreuves.solution': 'Soluzione dettagliata',
        'epreuves.journalInactif': 'Registro dei download inattivo (chiave di servizio mancante sul server).',
        'epreuves.validationRequise': 'Soluzione non convalidata: non può essere pubblicata prima della revisione.',
        'epreuves.matiereToutes': 'Tutte le materie',
        'epreuves.anneesToutes': 'Tutti gli anni',
        'epreuves.classesToutes': 'Tutte le classi',
        'epreuves.seriesToutes': 'Tutte le serie',
        'epreuves.natureNational': 'Sessioni nazionali',
        'epreuves.natureDepartemental': 'Esami dipartimentali',
        'epreuves.natureBlanc': 'Esami simulati',
        'exercices.resume': '{n} esercizi a scelta multipla / vero-falso per questo capitolo',
        'exercices.partage': '(banco condiviso)',
        'exercices.generes': '(generati per te)',
        'exercices.cache': '(cache locale)',
        'exercices.local': '(offline)',
        'quota.titre': 'Modalità offline (quota IA raggiunta)',
        'quota.corps': 'La quota giornaliera di IA è stata raggiunta: questo contenuto proviene dalla tua cache locale. I nuovi capitoli verranno generati automaticamente tra {minutes} minuti.',
        'chat.titre': 'Assistente Revisy IA',
        'chat.bienvenue': 'Ciao! 👋 Bloccato su un esercizio o un dubbio? Raccontami il tuo problema!',
        'chat.placeholder': 'Scrivi la tua domanda...',
        'chat.suggestion1': 'Spiega il teorema di Pitagora',
        'chat.suggestion2': 'Che cos’è la fotosintesi?',
        'chat.suggestion3': 'Ricordami le leggi di Newton',
        'chat.suggestion4': 'Come si calcola una derivata?',
        'chat.suggestion5': 'Aiutami in economia (offerta/domanda)',
        'chat.rateLimit': '⏳ Hai fatto molte domande di fila. Aspetta qualche minuto e riprova.',
        'chat.indisponible': '⚠️ Il tutor IA non è disponibile in questo momento: ecco una risposta di riserva. Riprova tra poco.',
        'chat.sansReponse': "Scusa, non ho una risposta precisa per questo nella mia base di conoscenze locale. 🤔\n\nLivello attuale: {niveau}\n\nProva a chiedermi su una lezione precisa, oppure clicca un suggerimento. Puoi anche aprire le tue schede in «I miei corsi» o fare un quiz!",
        'chat.fiche': '📘 Scheda di ripasso (base di conoscenze locale):'
      }
    },
    ru: {
      nom: 'Русский',
      dir: 'ltr',
      instructionIA: 'Отвечай полностью на русском языке.',
      ui: {
        'nav.signin': 'Войти / Зарегистрироваться',
        'nav.space': '👤 Мой учебный кабинет',
        'nav.admin': '⚙️ Раздел администратора',
        'nav.logout': 'Выйти',
        'hero.title': 'Учись умнее — сдавай экзамены.',
        'hero.title1': 'Учись умнее —',
        'hero.title2': 'сдавай экзамены.',
        'hero.sub': 'Конспекты, краткие уроки и интерактивные тесты для Brevet (3 класс) и BAC.',
        'hero.guide': 'Видео-руководство (1 мин): как преуспеть с Revisy?',
        'hero.search': 'Что ты хочешь повторить сегодня? (например: Пифагор, генетика...)',
        'hero.cta': 'Начать бесплатно',
        'hero.statFiches': 'Конспекты PDF',
        'hero.statQcm': 'Тесты с ответами',
        'hero.statTaux': 'Успеваемость',
        'lib.bibliotheque': 'Библиотека повторения',
        'lib.bibliothequeSub': 'Выбери экзамен и начни готовиться.',
        'chat.aide': 'Нужна помощь?',
        'pricing.badge': '💎 ТАРИФЫ БЕЗ ОБЯЗАТЕЛЬСТВ',
        'pricing.title': 'Понятные цены и безлимитные месячные подписки',
        'pricing.sub': 'Получи 3 бесплатных главы по каждому предмету, затем плати за главу или открой всё.',
        'pricing.decouverte': '3 главы бесплатно',
        'pricing.decouverteSub': 'Идеальный способ проверить качество материала по каждому предмету, ничего не платя.',
        'pricing.passBrevet': 'Месячная подписка — 3 класс',
        'pricing.passBrevetSub': 'Открывает всю официальную программу Brevet.',
        'pricing.passBac': 'Месячная подписка — BAC',
        'pricing.passBacSub': 'Безлимитный доступ ко всем сериям BAC: A, B, C, D и G.',
        'pricing.ctaBrevet': 'Подключить подписку Brevet',
        'pricing.ctaBac': 'Подключить подписку BAC',
        'pricing.perMonth': '/ месяц',
        'banner.title': 'Содержимое Revisy для {pays} — официальная национальная программа предстоит.',
        'banner.body': 'Ты в {pays} — цены показаны в {devise}. Текущий материал — модель ревизии Revisy, соответствует программе Бенина; это не является официальной национальной программой {pays}. Официальная программа {pays} будет опубликована здесь, как только будет утверждена компетентными органами.',
        'auth.name': 'Полное имя',
        'auth.email': 'Электронная почта',
        'auth.password': 'Пароль',
        'auth.passwordConfirm': 'Подтвердите пароль',
        'auth.classe': 'Мой класс',
        'auth.serie': 'Моя серия',
        'auth.pays': 'Моя страна',
        'auth.paysHint': 'Официальная программа и цены адаптируются к твоей стране. Африканские страны идут первыми.',
        'auth.create': 'Создать аккаунт',
        'auth.login': 'Войти',
        'dash.welcome': 'С возвращением! 👋',
        'dash.pays': 'Твоя страна:',
        'dash.classe': 'Твой класс:',
        'dash.modifier': 'Изменить',
        'dash.compteActif': 'Активный аккаунт ученика',
        'exercices.titre': 'Упражнения к главе',
        'exercices.info': 'упражнений показано',
        'exercices.preparation': 'Готовим упражнения…',
        'exercices.lot': 'Вопросы {de}—{au}',
        'exercices.clic': '(нажмите, чтобы показать)',
        'dash.classeLocale': '✅ Класс сохранён на этом устройстве — он будет синхронизирован с вашим аккаунтом.',
        'epreuves.sujet': 'Экзаменационный вариант (бесплатно)',
        'epreuves.corrige': 'Ответы (платно)',
        'epreuves.source': 'Источник',
        'epreuves.telechargerSujet': 'Скачать вариант',
        'epreuves.telechargerCorrige': 'Скачать ответы',
        'epreuves.debloquer': 'Открыть ответы',
        'epreuves.aucune': 'Пока нет опубликованных вариантов. Они скоро появятся!',
        'epreuves.sourcesTitre': 'Где найти экзаменационные работы',
        'epreuves.typesTitre': 'Тренировочные варианты для скачивания',
        'epreuves.typesIntro': 'Варианты и разборы, написанные нашей командой, скачиваются бесплатно в PDF или Word.',
        'epreuves.typesTelecharger': 'Скачать',
        'epreuves.sourcesIntro': 'Эти каталоги остаются собственностью их издателя: Revisy не копирует ни одного документа и сразу ведёт к источнику.',
        'epreuves.sourcesOuvrir': 'Открыть каталог',
        'epreuves.sourcesHeberge': 'Документ хранится у источника',
        'epreuves.connexion': 'Войди, чтобы скачать варианты.',
        'epreuves.classe': 'Класс',
        'epreuves.serie': 'Поток',
        'epreuves.format': 'Формат',
        'epreuves.consulter': 'Посмотреть решение',
        'epreuves.bareme': 'Критерии оценивания',
        'epreuves.difficulte': 'Сложность',
        'epreuves.validee': 'Решение проверено нашей командой',
        'epreuves.nonValidee': 'На проверке',
        'epreuves.apercu': 'Что входит в решение',
        'epreuves.signaler': 'Сообщить об ошибке',
        'epreuves.signale': 'Спасибо: ошибка сообщена команде.',
        'epreuves.message': 'Твоё сообщение',
        'epreuves.envoyer': 'Отправить',
        'epreuves.activite': 'Активность учеников',
        'epreuves.achats': 'Покупки',
        'epreuves.telechargements': 'Скачивания',
        'epreuves.consultations': 'Просмотры',
        'epreuves.signalements': 'Сообщения об ошибках',
        'epreuves.facile': 'Лёгкий',
        'epreuves.moyen': 'Средний',
        'epreuves.difficile': 'Сложный',
        'epreuves.solution': 'Подробное решение',
        'epreuves.journalInactif': 'Журнал скачиваний отключён (на сервере нет сервисного ключа).',
        'epreuves.validationRequise': 'Решение не проверено: его нельзя публиковать до вычитки.',
        'epreuves.matiereToutes': 'Все предметы',
        'epreuves.anneesToutes': 'Все годы',
        'epreuves.classesToutes': 'Все классы',
        'epreuves.seriesToutes': 'Все потоки',
        'epreuves.natureNational': 'Национальные сессии',
        'epreuves.natureDepartemental': 'Районные экзамены',
        'epreuves.natureBlanc': 'Пробные экзамены',
        'exercices.resume': '{n} заданий с выбором ответа / верно-неверно для этой главы',
        'exercices.partage': '(общий банк)',
        'exercices.generes': '(созданы для вас)',
        'exercices.cache': '(локальный кэш)',
        'exercices.local': '(офлайн)',
        'quota.titre': 'Офлайн-режим (квота ИИ исчерпана)',
        'quota.corps': 'Дневная квота ИИ исчерпана: этот контент взят из локального кэша. Новые главы будут созданы автоматически через {minutes} минут.',
        'chat.titre': 'ИИ-помощник Revisy',
        'chat.bienvenue': 'Привет! 👋 Застрял на упражнении или вопросе? Расскажи, в чём дело!',
        'chat.placeholder': 'Напиши свой вопрос...',
        'chat.suggestion1': 'Объясни теорему Пифагора',
        'chat.suggestion2': 'Что такое фотосинтез?',
        'chat.suggestion3': 'Напомни законы Ньютона',
        'chat.suggestion4': 'Как вычислить производную?',
        'chat.suggestion5': 'Помоги с экономикой (предложение/спрос)',
        'chat.rateLimit': '⏳ Ты задал много вопросов подряд. Подожди несколько минут и попробуй снова.',
        'chat.indisponible': '⚠️ ИИ-репетитор временно недоступен: вот запасной ответ. Попробуй ещё раз через несколько минут.',
        'chat.sansReponse': "Извини, у меня нет точного ответа на это в моей локальной базе знаний. 🤔\n\nТекущий уровень: {niveau}\n\nСпроси меня про конкретный урок или нажми одну из подсказок. Ты также можешь открыть свои конспекты в «Мои курсы» или пройти тест!",
        'chat.fiche': '📘 Шпаргалка (локальная база знаний):'
      }
    },
    zh: {
      nom: '中文',
      dir: 'ltr',
      instructionIA: '请用中文完整作答。',
      ui: {
        'nav.signin': '登录 / 注册',
        'nav.space': '👤 我的学习中心',
        'nav.admin': '⚙️ 管理后台',
        'nav.logout': '退出登录',
        'hero.title': '聪明复习，考试顺利通过。',
        'hero.title1': '聪明复习，',
        'hero.title2': '考试顺利通过。',
        'hero.sub': '课程提纲、知识摘要与互动题库，助你备考 Brevet（初三）和 BAC。',
        'hero.guide': '视频指南（1 分钟）：如何用 Revisy 成功提分？',
        'hero.search': '今天想复习什么？（例如：勾股定理、遗传学……）',
        'hero.cta': '免费开始',
        'hero.statFiches': 'PDF 讲义',
        'hero.statQcm': '带解析的题库',
        'hero.statTaux': '通过率',
        'lib.bibliotheque': '复习资料库',
        'lib.bibliothequeSub': '选择你的考试，开始复习。',
        'chat.aide': '需要帮助吗？',
        'pricing.badge': '💎 无长期合约的套餐',
        'pricing.title': '清晰价格 + 无限月度套餐',
        'pricing.sub': '每科先免费解锁 3 章，之后按章付费或整套解锁。',
        'pricing.decouverte': '3 章免费',
        'pricing.decouverteSub': '零成本体验每一科的教学质量。',
        'pricing.passBrevet': '月度套餐 — 初三',
        'pricing.passBrevetSub': '解锁 Brevet 全部官方课程。',
        'pricing.passBac': '月度套餐 — BAC',
        'pricing.passBacSub': '无限访问所有 BAC 科目：A、B、C、D、G。',
        'pricing.ctaBrevet': '开通 Brevet 套餐',
        'pricing.ctaBac': '开通 BAC 套餐',
        'pricing.perMonth': '/ 月',
        'banner.title': 'Revisy 用于 {pays} 的通用内容 — 官方国家课程即将上线。',
        'banner.body': '你在 {pays}，价格以 {devise} 显示。当前内容是基于贝宁课程的 Revisy 复习模型，不代表 {pays} 的官方国家课程。{pays} 的官方国家课程经相关主管部门采用后将自动发布到此处。',
        'auth.name': '姓名',
        'auth.email': '电子邮箱',
        'auth.password': '密码',
        'auth.passwordConfirm': '确认密码',
        'auth.classe': '我的班级',
        'auth.serie': '我的科系',
        'auth.pays': '我的国家',
        'auth.paysHint': '官方课程和价格会适应你的国家，非洲国家排在前面。',
        'auth.create': '创建账号',
        'auth.login': '登录',
        'dash.welcome': '欢迎回来！👋',
        'dash.pays': '你的国家：',
        'dash.classe': '你的班级：',
        'dash.modifier': '修改',
        'dash.compteActif': '已激活的学生账号',
        'exercices.titre': '本章练习',
        'exercices.info': '道练习已显示',
        'exercices.preparation': '正在准备练习……',
        'exercices.lot': '第 {de} 至 {au} 题',
        'exercices.clic': '（点击展开）',
        'dash.classeLocale': '✅ 班级已保存在本设备上，稍后将与你的账号同步。',
        'epreuves.sujet': '试题（免费）',
        'epreuves.corrige': '答案（付费）',
        'epreuves.source': '来源',
        'epreuves.telechargerSujet': '下载试题',
        'epreuves.telechargerCorrige': '下载答案',
        'epreuves.debloquer': '解锁答案',
        'epreuves.aucune': '暂时还没有试题，很快就会上线！',
        'epreuves.sourcesTitre': '在哪里找到历年试题',
        'epreuves.typesTitre': '可下载的模拟试题',
        'epreuves.typesIntro': '由我们团队编写的试题与解析，可免费下载 PDF 或 Word 版本。',
        'epreuves.typesTelecharger': '下载',
        'epreuves.sourcesIntro': '这些题库仍归各自出版方所有：Revisy 不复制任何文件，只带你直达原站。',
        'epreuves.sourcesOuvrir': '打开题库',
        'epreuves.sourcesHeberge': '文件由原站托管',
        'epreuves.connexion': '登录后即可下载试题。',
        'epreuves.classe': '班级',
        'epreuves.serie': '科系',
        'epreuves.format': '格式',
        'epreuves.consulter': '查看答案',
        'epreuves.bareme': '评分标准',
        'epreuves.difficulte': '难度',
        'epreuves.validee': '答案已由团队校验',
        'epreuves.nonValidee': '校验中',
        'epreuves.apercu': '答案包含内容',
        'epreuves.signaler': '报告错误',
        'epreuves.signale': '谢谢：错误已反馈给团队。',
        'epreuves.message': '你的留言',
        'epreuves.envoyer': '发送',
        'epreuves.activite': '学生活动',
        'epreuves.achats': '购买',
        'epreuves.telechargements': '下载',
        'epreuves.consultations': '查看',
        'epreuves.signalements': '错误反馈',
        'epreuves.facile': '简单',
        'epreuves.moyen': '中等',
        'epreuves.difficile': '困难',
        'epreuves.solution': '详细解答',
        'epreuves.journalInactif': '下载日志未启用（服务器缺少服务密钥）。',
        'epreuves.validationRequise': '答案未校验，复核前无法上线。',
        'epreuves.matiereToutes': '全部科目',
        'epreuves.anneesToutes': '全部年份',
        'epreuves.classesToutes': '全部班级',
        'epreuves.seriesToutes': '全部科系',
        'epreuves.natureNational': '全国考试',
        'epreuves.natureDepartemental': '地区考试',
        'epreuves.natureBlanc': '模拟考试',
        'exercices.resume': '本章 {n} 道选择题 / 判断题',
        'exercices.partage': '（共享题库）',
        'exercices.generes': '（为你生成）',
        'exercices.cache': '（本地缓存）',
        'exercices.local': '（离线）',
        'quota.titre': '离线模式（AI 配额已用尽）',
        'quota.corps': '当天的 AI 配额已用尽：当前内容来自本地缓存。新章节将在 {minutes} 分钟后自动生成。',
        'chat.titre': 'Revisy AI 助手',
        'chat.bienvenue': '你好！👋 遇到习题或问题卡住了？把你的问题告诉我！',
        'chat.placeholder': '输入你的问题……',
        'chat.suggestion1': '讲解勾股定理',
        'chat.suggestion2': '什么是光合作用？',
        'chat.suggestion3': '提醒我牛顿三大定律',
        'chat.suggestion4': '如何求导数？',
        'chat.suggestion5': '帮我讲解经济学（供给/需求）',
        'chat.rateLimit': '⏳ 你连续问了很多问题。请等几分钟后再试。',
        'chat.indisponible': '⚠️ AI 导师暂时不可用：这是备用回答。请过几分钟再试。',
        'chat.sansReponse': "抱歉，我的本地知识库里没有这个问题的准确答案。🤔\n\n当前级别：{niveau}\n\n可以问我某一课的具体内容，或点击下面的建议。你也可以在「我的课程」中打开讲义或做测验！",
        'chat.fiche': '📘 复习提纲（本地知识库）：'
      }
    }
  };

  const LANGUE_PAR_DEFAUT = 'fr';

  /**
   * Libellés des fiches de révision de secours (base de connaissances locale
   * du tuteur). Les formules sont universelles, seuls les mots-clés sont
   * traduits pour que la fiche reste lisible dans la langue du pays.
   */
  const CHAT_LIBELLES = {
    fr: { definition: 'Définition', exemple: 'Exemple', reciproque: 'Réciproque', proprietes: 'Propriétés', methodes: 'Méthodes', formules: 'Formules de base', interpretation: 'Interprétation', sommation: 'Sommation' },
    en: { definition: 'Definition', exemple: 'Example', reciproque: 'Converse', proprietes: 'Properties', methodes: 'Methods', formules: 'Basic formulas', interpretation: 'Interpretation', sommation: 'Summation' },
    ar: { definition: 'التعريف', exemple: 'مثال', reciproque: 'العكس', proprietes: 'الخصائص', methodes: 'ال طرق', formules: 'الصيغ الأساسية', interpretation: 'التفسير', sommation: 'المجموع' },
    pt: { definition: 'Definição', exemple: 'Exemplo', reciproque: 'Recíproco', proprietes: 'Propriedades', methodes: 'Métodos', formules: 'Fórmulas básicas', interpretation: 'Interpretação', sommation: 'Somatória' },
    es: { definition: 'Definición', exemple: 'Ejemplo', reciproque: 'Recíproco', proprietes: 'Propiedades', methodes: 'Métodos', formules: 'Fórmulas básicas', interpretation: 'Interpretación', sommation: 'Sumatoria' },
    it: { definition: 'Definizione', exemple: 'Esempio', reciproque: 'Reciproco', proprietes: 'Proprietà', methodes: 'Metodi', formules: 'Formule di base', interpretation: 'Interpretazione', sommation: 'Sommatoria' },
    ru: { definition: 'Определение', exemple: 'Пример', reciproque: 'Обратное', proprietes: 'Свойства', methodes: 'Методы', formules: 'Основные формулы', interpretation: 'Интерпретация', sommation: 'Суммирование' },
    zh: { definition: '定义', exemple: '示例', reciproque: '逆命题', proprietes: '性质', methodes: '方法', formules: '基本公式', interpretation: '解读', sommation: '求和' }
  };

  /** Langue d'enseignement d'un pays (jamais dérivée de l'IP). */
  function langueDe(code) {
    const c = normalizeCode(code);
    if (!c) return LANGUE_PAR_DEFAUT;
    if (LANGUE_PAR_PAYS[c]) return LANGUE_PAR_PAYS[c];
    const info = infosPays(c);
    if (info && info.langue) return info.langue;
    const ctx = CONTEXTS[c];
    if (ctx && ctx.langue) return ctx.langue;
    return LANGUE_PAR_DEFAUT;
  }

  /** Dictionnaire d'une langue (avec repli sur l'anglais puis le français). */
  function langueUI(code) {
    const l = langueDe(code);
    return LANGUES[l] || LANGUES[LANGUE_PAR_DEFAUT];
  }

  /**
   * Traduit un libellé dans la langue du pays.
   * Les paramètres {pays}, {devise} sont remplacés.
   */
  function traduire(code, cle, params = {}) {
    const langue = langueUI(code);
    const texte = (langue.ui && langue.ui[cle])
      || (LANGUES.en.ui && LANGUES.en.ui[cle])
      || (LANGUES.fr.ui && LANGUES.fr.ui[cle])
      || cle;
    return String(texte).replace(/\{(\w+)\}/g, (m, nom) => (
      Object.prototype.hasOwnProperty.call(params, nom) ? params[nom] : m
    ));
  }

  // Taux de conversion : nombre d'unités de la devise pour 1 FCFA.
  // Valeurs indicatives à mettre à jour (le FCFA est pegué à l'euro).
  const TAUX_DE_CHANGE = {
    XOF: 1, XAF: 1, EUR: 0.00152, USD: 0.00167, CAD: 0.00228, GBP: 0.0021, CHF: 0.00185,
    NGN: 2.5, GHS: 0.025, GMD: 0.03, GNF: 0.005, LRD: 0.17, SLE: 0.05, CVE: 0.008,
    CDF: 4.5, AOA: 0.28, STN: 0.17,
    ETB: 0.04, KES: 0.216, TZS: 4.5, UGX: 6.3, RWF: 0.6, BIF: 0.6, SOS: 0.03, DJF: 0.03, ERN: 0.03, SSP: 0.3, KMF: 0.6,
    MAD: 0.0166, DZD: 0.22, TND: 0.0052, EGP: 0.08, LYD: 0.02, SDG: 0.3,
    ZAR: 0.031, NAD: 0.031, BWP: 0.25, ZWL: 0.02, MZN: 0.16, MWK: 0.5, ZMW: 0.1, MGA: 0.2, MUR: 0.4, SCR: 0.16, LSL: 0.03, SZL: 0.03,
    BRL: 0.009, INR: 0.012, CNY: 0.012, RUB: 0.011
  };

  /**
   * Symbole lisible d'une devise (« 3 000 FCFA » et non « 3 000 XOF »).
   * La table est construite à partir du catalogue des pays ; les devises
   * internationales absentes du catalogue ont une valeur de repli explicite.
   */
  const SYMBOLE_DEVISE = {
    XOF: 'FCFA', XAF: 'FCFA', EUR: '€', USD: '$', GBP: '£', CHF: 'CHF',
    CAD: '$', BRL: 'R$', INR: '₹', CNY: '¥', RUB: '₽'
  };
  PAYS_DISPONIBLES.forEach(p => {
    if (p && p.codeDevise && p.devise && !SYMBOLE_DEVISE[p.codeDevise]) SYMBOLE_DEVISE[p.codeDevise] = p.devise;
  });
  Object.keys(CONTEXTS).forEach(code => {
    const ctx = CONTEXTS[code];
    if (ctx && ctx.codeDevise && ctx.devise && !SYMBOLE_DEVISE[ctx.codeDevise]) SYMBOLE_DEVISE[ctx.codeDevise] = ctx.devise;
  });

  /** Symbole d'affichage d'un code devise. */
  function symboleDevise(codeDevise) {
    return SYMBOLE_DEVISE[codeDevise] || codeDevise || 'FCFA';
  }

  /** Prix exprimés dans la devise d'un pays. */
  function prixEnDevise(montantXof, codeDevise) {
    const taux = TAUX_DE_CHANGE[codeDevise];
    const devise = symboleDevise(codeDevise);
    if (!taux) return { montant: montantXof, devise, codeDevise, converti: false };
    if (!montantXof) return { montant: 0, devise, codeDevise, converti: true };
    const valeur = montantXof * taux;
    const arrondi = valeur >= 100 ? Math.round(valeur / 10) * 10 : (valeur >= 10 ? Math.round(valeur) : Math.ceil(valeur));
    return { montant: Math.max(arrondi, 1), devise, codeDevise, converti: true };
  }

  /** Informations d'un pays du catalogue (devise, zone, programme). */
  function infosPays(code) {
    const c = normalizeCode(code);
    return PAYS_DISPONIBLES.find(p => p.code === c) || null;
  }

  /** Devise d'un pays (ou du contexte s'il a un programme). */
  function devisePour(code) {
    const ctx = CONTEXTS[normalizeCode(code)];
    if (ctx && ctx.codeDevise) return { devise: ctx.devise, codeDevise: ctx.codeDevise };
    const info = infosPays(code);
    if (info) return { devise: info.devise, codeDevise: info.codeDevise };
    return { devise: 'FCFA', codeDevise: 'XOF' };
  }

  /**
   * Liste des pays pour les sélecteurs : pays africains d'abord,
   * puis le reste du monde. À l'intérieur de chaque zone, par nom.
   */
  function listePaysPourSelecteur(options = {}) {
    const avecProgramme = options.avecProgramme === true;
    return PAYS_DISPONIBLES
      .filter(p => p.actif)
      .filter(p => !avecProgramme || p.programme)
      .slice()
      .sort((a, b) => {
        if (a.zone !== b.zone) return a.zone === 'afrique' ? -1 : 1;
        return a.nom.localeCompare(b.nom, 'fr');
      });
  }

  const DEFAULT_CODE = 'BJ';

  function normalizeCode(value) {
    return String(value || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  }

  function getContext(code) {
    const c = normalizeCode(code);
    return CONTEXTS[c] || CONTEXTS[DEFAULT_CODE];
  }

  /**
   * Contexte léger pour un pays du catalogue dont le programme officiel
   * n'est pas encore publié.
   * Il porte ce qui est déjà connu : nom, devise, langue d'enseignement.
   * Le programme et les matières restent ceux du pays de référence, et le
   * front l'annonce (bandeau) au lieu d'afficher une page vide.
   */
  function contexteCatalogue(code) {
    const info = infosPays(code);
    if (!info) return null;
    const langue = langueDe(info.code);
    const nom = info.nom;
    return {
      code: info.code,
      slug: info.slug || info.code.toLowerCase(),
      nom,
      nomLong: info.nomLong || nom,
      langue,
      actif: true,
      bientot: !info.programme,
      devise: info.devise,
      codeDevise: info.codeDevise,
      providers: info.providers || [],
      organisme: info.organisme || '',
      libelleExamen: info.libelleExamen || examenDe(info.code),
      classes: info.classes || { bac: 'Terminale', brevet: '3ème' },
      series: info.series || ['A', 'B', 'C', 'D', 'G'],
      // Les paiements sont débités en FCFA (FedaPay) : les prix du
      // contexte restent donc en XOF, seule l'affichage change.
      prix: info.prix || { chapitre: { brevet: 100, bac: 150 }, abonnement: { brevet: 2000, bac: 3000 } },
      textes: {
        systemeEducatif: `système éducatif ${nom}`,
        programmeOfficiel: `programme officiel de ${nom}`,
        examens: `examens ${nom}`,
        vocabulaire: `vocabulaire scolaire ${nom}`,
        paysLocution: `à ${nom}`,
        paysTitre: `à ${nom}`,
        slogan: `Réussir les examens à ${nom}`,
        credential: info.credential || 'BAC'
      },
      curriculum: null,
      matieres: { bac: {}, brevet: [] }
    };
  }

  function getContextBySlug(slug) {
    const s = String(slug || '').trim().toLowerCase();
    return Object.values(CONTEXTS).find(c => c.slug === s) || null;
  }

  /** Contextes accessibles au public (pour le sélecteur de pays). */
  function listContexts() {
    return Object.values(CONTEXTS).map(c => ({
      code: c.code,
      slug: c.slug,
      nom: c.nom,
      nomLong: c.nomLong,
      langue: c.langue,
      actif: c.actif,
      bientot: !!c.bientot,
      devise: c.devise,
      codeDevise: c.codeDevise,
      classes: c.classes,
      libelleExamen: c.libelleExamen,
      series: c.series
    }));
  }

  /**
   * Détermine le contexte d'une requête.
   * Ordre de priorité :
   *   1. paramètre explicite (query ?pays=XX ou en-tête X-Revisy-Pays)
   *   2. sous-domaine (senegal.revisy.onrender.com)
   *   3. préfixe d'URL (/senegal/cours/...)
   *   4. contexte par défaut (Bénin)
   */
  function resolveContext(input = {}) {
    const explicit = normalizeCode(input.code);
    if (explicit) {
      if (CONTEXTS[explicit]) return CONTEXTS[explicit];
      // Pays du catalogue sans programme publié : on renvoie son contexte
      // léger (langue, devise) pour que la réponse soit dans la bonne
      // langue, tout en servant le programme disponible.
      const light = contexteCatalogue(explicit);
      if (light) return light;
    }

    const host = String(input.host || '').split(':')[0].toLowerCase();
    if (host) {
      const parts = host.split('.');
      if (parts.length > 2) {
        const byHost = getContextBySlug(parts[0]);
        if (byHost) return byHost;
      }
    }

    const path = String(input.path || '');
    const m = path.match(/^\/([a-z][a-z0-9-]{1,15})(?:\/|$)/i);
    if (m) {
      const byPath = getContextBySlug(m[1]);
      if (byPath) return byPath;
    }

    return CONTEXTS[DEFAULT_CODE];
  }

  /**
   * Contexte dont le programme est réellement publié.
   * Un pays dont le programme officiel n'est pas encore publié continue
   * d'être sélectionnable (et sa devise s'applique), mais on affiche le
   * programme disponible le plus proche plutôt qu'une page vide.
   */
  function contexteAvecProgramme(code) {
    const ctx = getContext(code);
    const matieres = (ctx && ctx.matieres) || {};
    const aDesMatieres =
      (Array.isArray(matieres.brevet) && matieres.brevet.length > 0) ||
      (matieres.bac && Object.keys(matieres.bac).length > 0);
    return aDesMatieres ? ctx : CONTEXTS[DEFAULT_CODE];
  }

  /** Vrai si le pays a son propre programme officiel publié. */
  function programmeDisponible(code) {
    const c = normalizeCode(code);
    const info = PAYS_DISPONIBLES.find(p => p.code === c);
    if (info) return info.programme === true;
    const ctx = getContext(c);
    const matieres = (ctx && ctx.matieres) || {};
    return (
      (Array.isArray(matieres.brevet) && matieres.brevet.length > 0) ||
      (matieres.bac && Object.keys(matieres.bac).length > 0)
    );
  }

  /**
   * Catalogues d'épreuves externes (« copies » / annales).
   *
   * Règle : Revisy ne recopie AUCUN document tiers. On liste les
   * catalogues où l'élève peut trouver les sujets d'examen, et on le
   * conduit directement à la source qui les publie. Le `verdict` reprend
   * la règle de DEPLOY.md :
   *   - 'lien'        : on ne fait qu'un lien (numérisation de tiers) ;
   *   - 'inspiration' : on ne reprend rien, on s'inspire de la structure ;
   *   - 'reprise'     : reprise possible avec autorisation / licence.
   * `statut: 'injoignable'` = lien vérifié mort : masqué côté interface
   * (le contrôle de disponibilité est dans tools/test-sources-epreuves.js).
   */
  const SOURCES_EPREUVES = [
    {
      id: 'studirex',
      nom: 'Studirex Bénin',
      url: 'https://www.studirex.com/',
      contenu: "Sujets du BAC, du BEPC et du CEP classés par matière, année et établissement. Aperçu gratuit, téléchargement PDF payant.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Catalogue'
    },
    {
      id: 'educbenin',
      nom: 'EducBénin',
      url: 'https://www.educbenin.com/epreuves.php',
      contenu: "Banque d'épreuves partagée par les établissements du Bénin : devoirs des CEG, compositions, corrigés types.",
      verdict: 'lien',
      statut: 'injoignable',
      tag: 'Établissements'
    },
    {
      id: 'fomesoutra',
      nom: 'Fomesoutra',
      url: 'https://www.fomesoutra.com/',
      contenu: "Annales et épreuves de Terminale : bac blancs, sessions d'Afrique de l'Ouest, dossiers par épreuve et par année.",
      verdict: 'inspiration',
      statut: 'ok',
      tag: 'Annales'
    },
    {
      id: 'sujetdebac',
      nom: 'Sujet de Bac',
      url: 'https://www.sujetdebac.fr/',
      contenu: "Archives d'épreuves du baccalauréat général et technologique, classées par matière, série et année.",
      verdict: 'inspiration',
      statut: 'ok',
      tag: 'Archives'
    },
    {
      id: 'kartable',
      nom: 'Kartable',
      url: 'https://www.kartable.com/',
      contenu: "Catalogue complet de sujets d'examen pour le bac et le brevet : annales, exercices corrigés, cours et QCM, par matière et par série.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Plateformes freemium'
    },
    {
      id: 'schoolmouv',
      nom: 'SchoolMouv',
      url: 'https://www.schoolmouv.fr/',
      contenu: "Sujets d'examen et annales du baccalauréat et du brevet : exercices corrigés, fiches de cours et parcours de révision par matière et par série.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Plateformes freemium'
    },
    {
      id: 'afterclasse',
      nom: 'Afterclasse',
      url: 'https://afterclasse.com/',
      contenu: "Annales des examens et des rattrapages : bac blancs, sessions officielles, exercices et corrigés, organisés par série et par matière.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Plateformes freemium'
    },
    {
      id: 'lumni',
      nom: 'Lumni',
      url: 'https://www.lumni.fr/',
      contenu: "Cours, exercices et sujets d'examen pour le secondaire : fiches de révision, devoirs et évaluations corrigées, par matière et par classe.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Plateformes freemium'
    },
    {
      id: 'maxicours',
      nom: 'Maxicours',
      url: 'https://www.maxicours.fr/',
      contenu: "Cours et exercices scolaires pour toutes les matières du secondaire : fiches, exercices et évaluations corrigées, par niveau et par matière.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Plateformes freemium'
    },
    {
      id: 'annabac',
      nom: 'Annabac',
      url: 'https://www.annabac.fr/',
      contenu: "Annales et corrigés du baccalauréat français : sujets des épreuves, corrigés détaillés et sujets d'annales, par série et par matière.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Plateformes freemium'
    },
    {
      id: 'touteslesepreuves',
      nom: 'ToutesLesEpreuves',
      url: 'https://touteslesepreuves.com/',
      contenu: "Examens et corrigés nationaux et blancs du Bénin (tous les départements) : BEPC, BAC, CAP, DT, CEP et BTS, par matière, année, établissement et type d'épreuve.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Examens blancs'
    },
    {
      id: 'epreuvesetcorriges',
      nom: 'Epreuves et Corriges',
      url: 'https://epreuvesetcorriges.com/',
      contenu: "Épreuves et corrigés des examens du Bénin (tous les départements) : examens blancs départementaux, examens nationaux des années antérieures, exercices des collèges et lycées privés/catholiques et autres établissements.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Examens blancs'
    },
    {
      id: 'admis',
      nom: 'Admis',
      url: 'https://admis.online/',
      contenu: "Examens blancs notés sur 20 et programmes officiels (Bénin, Togo) : préparation aux examens nationaux et blancs, copies corrigées ligne par ligne, exercices du programme national.",
      verdict: 'lien',
      statut: 'ok',
      tag: 'Examens blancs'
    }
  ];

  return {
    CONTEXTS,
    PAYS_DISPONIBLES,
    SOURCES_EPREUVES,
    TAUX_DE_CHANGE,
    LANGUES,
    CHAT_LIBELLES,
    LANGUE_PAR_PAYS,
    LANGUE_PAR_DEFAUT,
    EXAMEN_PAR_PAYS,
    DEFAULT_CODE,
    getContext,
    getContextBySlug,
    contexteCatalogue,
    listContexts,
    listePaysPourSelecteur,
    infosPays,
    devisePour,
    symboleDevise,
    SYMBOLE_DEVISE,
    prixEnDevise,
    contexteAvecProgramme,
    programmeDisponible,
    langueDe,
    langueUI,
    traduire,
    traduireMatiere,
    MATIERES_LANGUE,
    examenDe,
    resolveContext
  };
});
