# Administration Revisy — Initialisation sécurisée des 2 comptes

## Principes
- **Exactement 2 comptes administrateurs autorisés** (aucun troisième).
- Aucun formulaire d’inscription publique pour devenir administrateur.
- Aucun changement de rôle possible depuis l’espace client ou par auto-promotion.
- Les droits sont vérifiés **côté serveur** (authentification, rôle, liste autorisée, code de vérification email) sur chaque route/API admin.
- **Aucun mot de passe ne doit être inscrit dans le code source.**

## Comptes autorisés (projet)
Les comptes administrateurs doivent correspondre aux identités officielles configurées côté serveur (`ADMIN_EMAILS` / liste autorisée en environnement) et disposer d’un profil/accès conforme en base (Supabase). Toute tentative d’accès avec un autre compte doit être refusée.

## Procédure d’initialisation / rotation (recommandée)
1. **Créer les utilisateurs dans Supabase Auth** (console Supabase, projet de production) avec des emails professionnels contrôlés — **pas via l’inscription publique du site**.
2. **Définir des mots de passe forts** (gestionnaire de mots de passe) et les transmettre par canal sécurisé aux titulaires ; ne jamais les stocker dans le dépôt.
3. **Vérification par code email** : l’accès administration exige un code à 6 chiffres envoyé à l’adresse Gmail officielle de l’administrateur (compte Supabase Auth).
   - L’espace `/administration` affiche l’écran « Vérification par email » : envoi automatique du code, saisie du code, bouton Renvoyer et déconnexion.
   - Le code est valable 15 minutes, à usage unique. Aucun accès admin (API ou page `/admin-panel`) sans code validé.
4. **Configurer les variables d’environnement serveur** (ex. Render) :
   - `ADMIN_EMAILS` : liste stricte des 2 emails autorisés (séparés par virgule), en cohérence avec les comptes Auth.
   - `ADMIN_APPROVAL_EMAIL_PROVIDER=resend`, `RESEND_API_KEY` et `MAIL_FROM` : envoi des codes par Resend. Le domaine de `MAIL_FROM` doit être vérifié dans Resend (SPF et DKIM).
   - Ne pas exposer `SUPABASE_SERVICE_KEY` ni secrets côté client.
5. **Vérifier l’état en base** (`profiles.role` / politiques RLS) : seuls les 2 comptes légitimes doivent disposer des privilèges admin effectifs. En cas de compte admin non autorisé détecté, le retirer via procédure protégée (outil/commande admin sécurisé ou intervention base contrôlée) et invalider ses sessions.
6. **Tester** : connexion des 2 comptes, accès `/administration`, refus pour un compte client, refus d’accès direct aux API admin sans droits.

## Interdictions
- Ne pas créer de compte admin via le front-end public.
- Ne pas ajouter de 3e administrateur.
- Ne pas coder de mots de passe, clés privées ou secrets dans le dépôt.
- Ne pas considérer le masquage d’URL comme une protection.

## Journaux et suivi
- Surveiller les journaux d’accès/événements sécurité (endpoints admin de sécurité/audit) et les alertes de blocage.
- En cas d’incident, révoquer sessions, faire tourner les secrets/identifiants si nécessaire et appliquer les scripts SQL de remédiation fournis par le projet **uniquement en environnement autorisé**.
