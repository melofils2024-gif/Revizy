# Sécurité — Revisy

Ce document décrit ce qui protège Revisy, ce qui a été laissé
ouvert, et comment réagir en cas de compromission. Il s'adresse à
l'exploitant du site (2 administrateurs), pas aux élèves.

## Le modèle de menace, en une phrase

Un visiteur non authentifié, un élève inscrit, et un administrateur dont le
mot de passe a fuité ne doivent **jamais** pouvoir administrer le site, lire un
corrigé payant sans l'avoir payé, ni s'auto-débloquer un cours.

## Les barrières de l'espace administrateur

L'administration est un espace séparé, pas une page du site. Cinq barrières
indépendantes :

### 1. Le rôle est une donnée serveur, pas une donnée navigateur

- `public.handle_new_user` (base) : à l'inscription, le rôle est **toujours**
  `client`. Le rôle envoyé dans les métadonnées du navigateur est ignoré.
- `public.protect_profile_role` (base) : avant chaque écriture sur
  `public.profiles`, le rôle est comparé à l'ancien. Seuls le propriétaire de
  la base (SQL Editor), la clé `service_role` et un administrateur déjà
  promu peuvent le changer ; sinon l'écriture est annulée.
- Droits de colonne : `revoke update on public.profiles` puis
  `grant update (name, email, niveau, classe, serie, pays)`. La colonne
  `role` n'est plus inscriptible par un élève, même si le déclencheur était
  supprimé.

> **C'est la barrière la plus importante.** Si elle tombe, les quatre autres ne
> servent plus à rien : il suffit de se nommer admin dans la base.

### 2. Une liste stricte d'administrateurs, comparée à l'adresse vérifiée

Même avec le rôle `admin` en base, l'accès est refusé si l'adresse du compte
n'est pas dans `ADMIN_EMAILS` (2 maximum). La comparaison se fait sur
l'adresse **vérifiée par Supabase Auth** (`GET /auth/v1/user`), **jamais** sur
la colonne `profiles.email` : cette colonne est modifiable par l'élève et ne
peut donc pas servir de preuve d'identité.

```
ADMIN_EMAILS=melofils2024@gmail.com,m.second-admin@exemple.com
```

Liste vide = aucun administrateur autorisé (fail-closed) : le back-office
reste fermé à tout le monde, y compris aux deux comptes officiels. Variable
absente = la liste par défaut du dépôt s'applique (les deux administrateurs
officiels).

### 3. La vérification par code email est faite côté serveur

Après le mot de passe, l'administrateur doit valider un code à 6 chiffres
envoyé par email à son adresse Gmail officielle (compte Supabase Auth).

- Le code est valable 15 minutes et à usage unique. Un code validé ouvre
  l'accès admin pendant 15 minutes. Après 5 codes faux, le code en cours est
  annulé et il faut en demander un nouveau. Le code est généré par le
  générateur cryptographique de Node et comparé en temps constant.
- Sans code validé, `exigerAdmin()` refuse tout l'espace admin avec le code
  `MFA_REQUIS` (403), et `/admin-panel` répond aussi 403.
- Le contrôle est sur le serveur : modifier le JavaScript du navigateur, ou
  envoyer de faux en-têtes, ne donne rien.
- L'envoi passe par Resend (`ADMIN_APPROVAL_EMAIL_PROVIDER=resend`,
  `RESEND_API_KEY`, `MAIL_FROM` avec domaine vérifié). Si l'email ne part pas,
  l'accès reste fermé.
- Routes : `POST /v1/auth/admin-verification/send` (5/min) et
  `POST /v1/auth/admin-verification/verify` (10/min).

### 4. La page admin n'est pas un document public

- `index.html` ne contient **plus** le balisage du back-office (le fichier est
  passé de 83 Ko à 47 Ko).
- Le balisage vit dans `admin.html`, servi uniquement par `GET /admin-panel`,
  qui exige un jeton d'administrateur doublement authentifié.
- Le serveur répond **404** (et non 403) à un visiteur ou à un élève : on ne
  confirme même pas que la page existe.
- `admin.html` n'est pas dans `PUBLIC_FILES` : le fichier n'est pas
  téléchargeable directement.

### 5. Chaque action est tracée, les rafales sont bloquées

- `admin_journal` (table) : `epreuve_creee`, `epreuve_modifiee`,
  `campagne_publiee`, `campagne_masquee`, `document_televerse`, avec l'identifiant
  de l'auteur, la cible et les détails. Écriture par le serveur uniquement :
  aucune policy d'insertion n'est ouverte aux élèves.
- Limitation de débit : **20 requêtes/minute/IP** sur `/v1/admin*` et
  `/admin-panel` (en plus de la limite globale). L'adresse IP est celle
  calculée par Express derrière le proxy ; les en-têtes fournis par le client
  (`cf-connecting-ip`, `X-Forwarded-For`) ne sont plus pris en compte, sinon
  il suffisait de les changer pour contourner les limites.

### 6. L'audit des comptes administrateurs

Onglet **👥 Gestion Élèves** → encadré **« Comptes administrateurs »**.

L'écran liste **tous** les comptes qui portent le rôle `admin` en base, avec
l'adresse **vérifiée par Supabase Auth** (et non la colonne
`profiles.email`, falsifiable). Deux verdicts possibles :

- **Autorisé** — l'adresse fait partie de la liste : le compte peut ouvrir le
  back-office ;
- **NON AUTORISÉ** — le compte porte le rôle mais son adresse n'est pas
  autorisée : le serveur **lui refuse l'accès**. C'est exactement ce qu'on
  veut voir : un rôle résiduel dans la base, sans accès.

Le bouton **« Rétrograder »** retire le rôle `admin` d'un compte non
autorisé (écriture serveur, action journalisée). Les deux administrateurs
officiels sont **protégés** : leur rétrogradation est refusée par le serveur
(garde-fou anti-éviction).

Sans `SUPABASE_SERVICE_KEY`, l'audit ne peut pas lire la liste complète :
l'écran affiche alors un avertissement explicite plutôt qu'un faux « tout va
bien ».

## Ce qui protège le paiement

| Attaque | Réponse |
|---|---|
| Un élève propose un prix | Le montant est **relu en base** au moment de la transaction (`resolveOfficialAmount`) : le navigateur ne peut ni proposer moins, ni faire facturer plus. |
| Un élève présente la transaction d'un autre | Les métadonnées FedaPay doivent porter son `user_id` et le bon `kind`/`chapter_id`/`epreuve_id`. **Sans aucune liaison, le paiement est refusé** (fail closed) : un simple identifiant de transaction partagé ne suffit pas à débloquer un contenu payant. |
| On rejoue un paiement | `payment_receipts` a une contrainte d'unicité sur `transaction_id` : un paiement ne sert qu'une fois. Le reçu est **réservé avant** tout déblocage. |
| Le client simule un Vrai/Faux | Le serveur contrôle statut, montant et devise **auprès de l'API FedaPay** : la seule source de vérité. |
| Une notification FedaPay est forgée | Le webhook est vérifié par HMAC (`FEDAPAY_WEBHOOK_SECRET`) avec comparaison en temps constant. Sans secret configuré, il est refusé (401). |
| L'élève est renvoyé ailleurs après paiement | L'URL de retour doit appartenir au site ; une URL extérieure est ignorée (`urlRetourPaiement`). |
| Un élève s'auto-débloque un cours | Les politiques d'insertion des élèves ont été retirées : seul le serveur écrit, après vérification du paiement. |
| Trop de tentatives | 3 créations de transaction / minute / IP, 10 vérifications / minute / IP, 10 webhooks / minute / IP. |

> **Trou corrigé (août 2026)** : une transaction FedaPay dépourvue de
> métadonnées **et** d'e-mail était acceptée par n'importe quel compte
> connecté, qui obtenait le déblocage. Test de régression :
> `tools/test-securite.js` → « un paiement sans lien avec le compte est refusé »
> (ancien code : 200, nouveau code : 403).

## Ce qui protège le contenu payant

| Attaque | Réponse |
|---|---|
| Un élève écrit `unlocked_chapters` lui-même | La policy d'insertion élève a été retirée : seul le serveur (clé `service_role`) écrit, après vérification FedaPay. |
| Un élève invente une transaction | Idem pour `transactions` : plus aucune écriture par les élèves. |
| Le client envoie un cours truqué à l'IA | Le serveur relit le chapitre **en base** (RPC `get_curriculum_chapters`) et n'utilise jamais le texte du navigateur. |
| Un élève télécharge un corrigé payant | `GET /v1/epreuves/:id/telecharger` vérifie les droits (achat / abonnement / admin) ; sinon 402. |
| Le client propose un prix | Le montant est relu **en base** au moment de la transaction. |
| La solution d'un corrigé fuite dans le catalogue | Elle vit dans `epreuve_corrections`, n'est jamais renvoyée par le catalogue public, et n'est exposée qu'après paiement. |
| Un exécutable est déposé dans le bucket | Extensions exécutables refusées, taille limitée, nom de fichier assaini. |
| Un contenu payant est lu via une autre table | `get_chapter_content` n'est plus exposée ; `get_admin_stats` ne renvoie plus rien aux non-admins. |

## En-têtes HTTP

Présents sur toutes les réponses : `Content-Security-Policy`,
`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security` (en HTTPS).
Les réponses d'administration ajoutent `Cache-Control: no-store`.

## Ce qui n'est pas fait (et pourquoi)

- **Pas de CAPTCHA sur la connexion.** Supabase gère déjà la limitation de
  tentatives ; un CAPTCHA auto-déployé n'ajouterait qu'un point de rupture.
- **Pas de chiffrement des documents chez nous.** Les fichiers payants vivent
  dans un bucket privé ; les sujets gratuits sont publics par nature. Chiffrer
  un PDF public n'aurait aucun sens.
- **Pas de double validation (quatre yeux) sur les publications.** Avec deux
  administrateurs, une validation croisée bloquerait la production quand l'un
  des deux est absent. La trace dans `admin_journal` et le code email par
  personne suffisent pour l'instant ; si le volume de publications augmente,
  c'est la première brique à ajouter.
- **Le code JavaScript de l'administration reste dans `app.js`.** Il est inerte
  sans rôle serveur, mais il est public. Le déplacer dans un fichier séparé
  téléchargeable seulement par un admin est l'étape suivante si on veut
  limiter la fuite d'information.

## Vérifier l'état

```bash
node tools/test-securite.js        # ~100 contrôles (statiques + HTTP réels)
node tools/test-epreuves-http.js    # parcours épreuve complet
node tools/test-securite-bouclier.js # détection des automates et blocages
node tools/audit-site.js            # secrets en clair, anomalies
```

Diagnostic en production : `https://revisy.onrender.com/v1/ai/health`
→ `paiements.cleServiceSupabase`, `paiements.debloquageSecurise`.

## En cas de compromission

1. **Compte admin compromis**
   - Exécute `LIBERATION_ET_SECURITE_ADMIN.sql` dans le SQL Editor Supabase :
     il expulse toutes les sessions et tous les facteurs MFA, répare la
     fonction d'inscription (auto-promotion), rétrograde les administrateurs
     pirates, rétablit le propriétaire et remet le verrou à 2 administrateurs.
   - Change le mot de passe du compte (Supabase → Authentication → Users) : un
     mot de passe compromis ne se révoque pas autrement.
   - Relire `admin_journal` (qui, quoi, quand) et l'export du bucket.
2. **Clé `service_role` compromise**
   - La tourner immédiatement dans Supabase (API Keys), puis la mettre à jour
     sur Render. C'est la clé la plus sensible du projet : elle contourne
     toutes les RLS.
3. **Compte FedaPay compromis** → faire tourner la clé secrète FedaPay, puis
   `FEDAPAY_WEBHOOK_SECRET`.
4. **En cas de fuite massive** → désactiver la publication (`published =
   false` sur les documents en base) le temps de vérifier, et rebuild les URL de
   signature du bucket privé.

### Ce qui a permis la prise de contrôle (cas réel, corrigé)

La base en ligne tournait encore avec une fonction d'inscription **antérieure**
à la version durcie du dépôt : elle lisait le rôle dans les métadonnées
envoyées par le navigateur lors de l'inscription, avec un plafond de deux
administrateurs. Un tiers pouvait donc s'inscrire en se déclarant admin et
prendre une place — celle du propriétaire.

La chaîne de protection est désormais :

1. la migration (`MIGRATION_TOUT.sql`) installe la fonction corrigée ;
2. `LIBERATION_ET_SECURITE_ADMIN.sql` nettoie les rôles et expulse les
   sessions ;
3. le serveur exige en plus l'adresse vérifiée par Supabase Auth
   (`ADMIN_EMAILS`), puis un code à 6 chiffres envoyé par email et validé ;
4. chaque passage admin est journalisé.

## Règles d'or pour les administrateurs

- Mots de passe **différents** entre les deux comptes admin, jamais réutilisés
  ailleurs.
- Le code email arrive sur la boîte Gmail personnelle de chaque administrateur ; ne jamais le communiquer.
- Pas d'accès au back-office depuis un ordinateur partagé ou un cybercafé.
- Le mot de passe admin n'est jamais envoyé par e-mail ni écrit dans un
  document.
