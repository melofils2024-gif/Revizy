/**
 * js/garde-roles.js — verrou client du rôle.
 *
 * Revisy compte STRICTEMENT 2 administrateurs, désignés par leur adresse
 * officielle. Le serveur refuse déjà tout autre compte marqué « admin »
 * (getEntitlements les rétrograde) ; ce module applique la même règle dans
 * le navigateur : dès qu'un profil porte un rôle élevé sans être l'un des
 * 2 officiels, la session est fermée et l'écran est bloqué.
 *
 * Le navigateur n'écrit jamais le rôle : ce garde-fou ne fait que constater
 * une élévation (profil Supabase ou métadonnées du compte) et la bloquer.
 */
(function () {
  'use strict';

  const EMAILS_ADMIN_AUTORISES = ['melofils2024@gmail.com', 'dareitmahougnon@gmail.com'];
  const MAX_ADMINS = 2;
  const ROLE_PAR_DEFAUT = 'client';
  const CLE_PROFIL_LOCAL = 'revisy_profil_eleve';

  function normaliserEmail(valeur) {
    return String(valeur || '').trim().toLowerCase();
  }

  function estEmailAdminAutorise(email) {
    return EMAILS_ADMIN_AUTORISES.includes(normaliserEmail(email));
  }

  /**
   * Un rôle est accepté s'il est vide ou « client », ou s'il vaut « admin »
   * pour l'une des 2 adresses officielles. Tout le reste (admin non
   * autorisé, owner, superadmin…) est une élévation à bloquer.
   */
  function roleAutorise(email, role) {
    const r = String(role || '').trim().toLowerCase();
    if (!r || r === ROLE_PAR_DEFAUT) return true;
    return r === 'admin' && estEmailAdminAutorise(email);
  }

  function rolesDeclares(profil, utilisateurAuth) {
    const meta = (utilisateurAuth && utilisateurAuth.user_metadata) || {};
    return [profil && profil.role, meta.role]
      .map(r => String(r || '').trim().toLowerCase())
      .filter(Boolean);
  }

  function afficherBlocage(email, role) {
    if (document.getElementById('revisyBlocageRole')) return;
    const overlay = document.createElement('div');
    overlay.id = 'revisyBlocageRole';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'revisyBlocageRoleTitre');
    overlay.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:2147483647',
      'display:flex', 'align-items:center', 'justify-content:center',
      'padding:24px', 'background:rgba(15,23,42,.92)', 'backdrop-filter:blur(3px)',
      'font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', 'color:#0f172a'
    ].join(';');

    const carte = document.createElement('div');
    carte.style.cssText = [
      'max-width:520px', 'width:100%', 'background:#fff', 'border-radius:16px',
      'padding:28px', 'box-shadow:0 24px 60px rgba(0,0,0,.35)', 'line-height:1.55'
    ].join(';');

    const titre = document.createElement('h1');
    titre.id = 'revisyBlocageRoleTitre';
    titre.textContent = 'Compte bloqué';
    titre.style.cssText = 'margin:0 0 12px;font-size:1.35rem;';

    const texte = document.createElement('p');
    texte.textContent = 'Votre compte porte un rôle qui n’est pas autorisé. Revisy fonctionne avec exactement '
      + MAX_ADMINS + ' administrateurs, désignés par leur adresse officielle : toute autre élévation de rôle est bloquée automatiquement.';
    texte.style.cssText = 'margin:0 0 10px;color:#334155;';

    const detail = document.createElement('p');
    detail.textContent = 'Votre session a été fermée. Si vous pensez qu’il s’agit d’une erreur, contactez le support en indiquant l’adresse du compte.';
    detail.style.cssText = 'margin:0 0 18px;color:#334155;';

    const reference = document.createElement('p');
    reference.textContent = `Rôle détecté : ${role || '—'} · Compte : ${email || '—'}`;
    reference.style.cssText = 'margin:0 0 18px;font-size:.82rem;color:#64748b;word-break:break-word;';

    const lien = document.createElement('a');
    lien.href = '/connexion';
    lien.textContent = 'Aller à la page de connexion';
    lien.style.cssText = 'display:inline-block;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;padding:11px 18px;border-radius:10px;';

    carte.appendChild(titre);
    carte.appendChild(texte);
    carte.appendChild(detail);
    carte.appendChild(reference);
    carte.appendChild(lien);
    overlay.appendChild(carte);
    (document.body || document.documentElement).appendChild(overlay);
    try { document.title = 'Compte bloqué — Revisy'; } catch (_) {}
  }

  /**
   * Bloque la session si le rôle déclaré dépasse « client » sans être l'un
   * des 2 admins officiels.
   * @returns {boolean} true si le compte vient d'être bloqué.
   */
  function bloquerRole(profil, utilisateurAuth, clientSupabase) {
    const email = normaliserEmail(
      (profil && profil.email) || (utilisateurAuth && utilisateurAuth.email)
    );
    const suspects = rolesDeclares(profil, utilisateurAuth).filter(role => !roleAutorise(email, role));
    if (!suspects.length) return false;

    if (clientSupabase && clientSupabase.auth && typeof clientSupabase.auth.signOut === 'function') {
      try { clientSupabase.auth.signOut(); } catch (_) {}
    }
    try { localStorage.removeItem(CLE_PROFIL_LOCAL); } catch (_) {}
    try { sessionStorage.setItem('auth_notice', 'Votre compte a été bloqué : rôle non autorisé.'); } catch (_) {}

    afficherBlocage(email, suspects[0]);
    console.warn('[SECURITE] Rôle non autorisé bloqué côté client :', suspects[0], email);
    return true;
  }

  window.RevisyGardeRoles = {
    EMAILS_ADMIN_AUTORISES: EMAILS_ADMIN_AUTORISES.slice(),
    MAX_ADMINS: MAX_ADMINS,
    normaliserEmail: normaliserEmail,
    estEmailAdminAutorise: estEmailAdminAutorise,
    roleAutorise: roleAutorise,
    bloquerRole: bloquerRole
  };
})();
