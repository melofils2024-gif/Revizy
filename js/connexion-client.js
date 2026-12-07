(function () {
  const cfg = window.Revisy_CONFIG || {};
  const supabase = (cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase)
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;

  const $ = (id) => document.getElementById(id);
  const msg = $('msg');
  const formLogin = $('form-login');
  const formSignup = $('form-signup');
  const formReset = $('form-reset');
  const tabs = Array.from(document.querySelectorAll('.tab[data-mode]'));

  function showMsg(text, type = 'error') {
    if (!msg) return;
    msg.textContent = text || '';
    msg.className = 'msg ' + (text ? 'show ' + type : '');
  }
  function clearMsg() { showMsg('', ''); }

  function setMode(mode) {
    const m = (mode === 'signup' || mode === 'reset') ? mode : 'login';
    formLogin.classList.toggle('hidden', m !== 'login');
    formSignup.classList.toggle('hidden', m !== 'signup');
    formReset.classList.toggle('hidden', m !== 'reset');
    tabs.forEach(t => t.classList.toggle('active', t.dataset.mode === (m === 'reset' ? 'login' : m)));
    $('authTitle').textContent = m === 'signup' ? 'Bienvenue !' : (m === 'reset' ? 'Réinitialiser le mot de passe' : 'Content de te revoir');
    $('authSubtitle').textContent = m === 'signup'
      ? 'Crée ton compte en quelques instants — c’est gratuit.'
      : (m === 'reset' ? 'Pas de panique : on t’envoie un lien sécurisé.' : 'Ton espace t’attend 👋');
    clearMsg();
    try {
      const qs = new URLSearchParams(location.search);
      const next = qs.get('next');
      const nextPart = (next && m !== 'signup') ? `&next=${encodeURIComponent(next)}` : (next && m === 'signup' ? `?next=${encodeURIComponent(next)}` : '');
      let path;
      if (m === 'signup') path = next ? `/inscription?next=${encodeURIComponent(next)}` : '/inscription';
      else if (m === 'reset') path = next ? `/connexion?mode=reset&next=${encodeURIComponent(next)}` : '/connexion?mode=reset';
      else path = next ? `/connexion?next=${encodeURIComponent(next)}` : '/connexion';
      history.replaceState({ mode: m }, '', path);
    } catch (_) {}
  }

  function getRedirectTo() {
    return location.origin + '/espace-client/tableau-de-bord';
  }

  async function getSession() {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data && data.session ? data.session : null;
  }

  async function isAdminSession(session) {
    try {
      const res = await fetch((cfg.API_BASE_URL || '') + '/auth/me', {
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      const data = await res.json().catch(() => ({}));
      return res.ok && data && data.isAdmin === true && data.role === 'admin';
    } catch (_) { return false; }
  }

  async function redirectAfterAuth(session) {
    if (!session) return;
    const params = new URLSearchParams(location.search);
    const next = params.get('next') || '';
    const safeNext = (next.startsWith('/') && !next.startsWith('//')) ? next : '';
    if (await isAdminSession(session)) {
      location.replace(safeNext.startsWith('/administration') ? safeNext : '/administration/tableau-de-bord');
      return;
    }
    // Ne pas envoyer un non-admin vers l'administration
    if (safeNext && !safeNext.startsWith('/administration')) {
      location.replace(safeNext);
      return;
    }
    location.replace('/espace-client/tableau-de-bord');
  }

  function populatePays() {
    const sel = $('signup-pays');
    if (!sel) return;
    const pays = [
      ['BJ', 'Bénin'], ['TG', 'Togo'], ['CI', "Côte d'Ivoire"], ['SN', 'Sénégal'],
      ['CM', 'Cameroun'], ['BF', 'Burkina Faso'], ['NE', 'Niger'], ['ML', 'Mali'],
      ['GN', 'Guinée'], ['GA', 'Gabon'], ['CG', 'Congo'], ['CD', 'RD Congo'],
      ['TD', 'Tchad'], ['CF', 'Centrafrique'], ['MG', 'Madagascar'], ['KM', 'Comores'],
      ['FR', 'France'], ['BE', 'Belgique'], ['CH', 'Suisse'], ['CA', 'Canada'],
      ['MA', 'Maroc'], ['TN', 'Tunisie'], ['DZ', 'Algérie'], ['OTHER', 'Autre']
    ];
    sel.innerHTML = pays.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    sel.value = 'BJ';
  }

  function updateSerieVisibility() {
    const classe = $('signup-classe').value;
    $('serie-wrap').style.display = classe === '3ème' ? 'none' : '';
  }

  tabs.forEach(t => t.addEventListener('click', () => setMode(t.dataset.mode)));
  $('link-to-signup').addEventListener('click', (e) => { e.preventDefault(); setMode('signup'); });
  $('link-to-login').addEventListener('click', (e) => { e.preventDefault(); setMode('login'); });
  $('link-reset').addEventListener('click', (e) => { e.preventDefault(); setMode('reset'); });
  $('link-back-login').addEventListener('click', (e) => { e.preventDefault(); setMode('login'); });
  $('signup-classe').addEventListener('change', updateSerieVisibility);

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) { showMsg('Service d’authentification indisponible.'); return; }
    clearMsg();
    const btn = $('btn-login'); btn.disabled = true; btn.textContent = 'Connexion…';
    try {
      const email = $('login-email').value.trim();
      const password = $('login-pass').value;
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        let m = error.message || 'Connexion impossible.';
        if (/invalid login credentials/i.test(m)) m = 'Adresse email ou mot de passe incorrect.';
        else if (/email not confirmed/i.test(m)) m = "Votre adresse email n'est pas encore confirmée. Vérifiez votre boîte de réception.";
        else if (/too many requests/i.test(m)) m = 'Trop de tentatives. Réessayez dans quelques instants.';
        showMsg(m, 'error');
        return;
      }
      await redirectAfterAuth(data.session);
    } catch (err) {
      showMsg('Connexion impossible. Vérifiez votre connexion internet.', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Se connecter';
    }
  });

  formSignup.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) { showMsg('Service d’authentification indisponible.'); return; }
    clearMsg();
    const name = $('signup-name').value.trim();
    const email = $('signup-email').value.trim();
    const pass = $('signup-pass').value;
    const pass2 = $('signup-pass2').value;
    const pays = $('signup-pays').value || 'BJ';
    const classe = $('signup-classe').value || 'Terminale';
    const serie = classe === '3ème' ? '' : ($('signup-serie').value || 'C');
    const niveau = classe === '3ème' ? 'brevet' : 'bac';
    if (pass.length < 6) { showMsg('Le mot de passe doit contenir au moins 6 caractères.'); return; }
    if (pass !== pass2) { showMsg('Les mots de passe ne correspondent pas.'); return; }
    const btn = $('btn-signup'); btn.disabled = true; btn.textContent = 'Création…';
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password: pass,
        options: {
          emailRedirectTo: location.origin + '/connexion',
          data: { name, role: 'client', niveau, classe, serie, pays }
        }
      });
      if (error) {
        let m = error.message || 'Inscription impossible.';
        if (/already registered/i.test(m)) m = 'Un compte existe déjà avec cette adresse email. Connectez-vous.';
        showMsg(m, 'error');
        return;
      }
      if (!data.session) {
        showMsg('Compte créé. Vérifiez votre email pour confirmer votre adresse, puis connectez-vous.', 'success');
        setTimeout(() => setMode('login'), 1200);
        return;
      }
      await redirectAfterAuth(data.session);
    } catch (err) {
      showMsg('Inscription impossible. Réessayez.', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Créer mon compte';
    }
  });

  formReset.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) { showMsg('Service d’authentification indisponible.'); return; }
    clearMsg();
    const btn = $('btn-reset'); btn.disabled = true; btn.textContent = 'Envoi…';
    try {
      const email = $('reset-email').value.trim();
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/connexion?mode=reset' });
      if (error) { showMsg(error.message || 'Envoi impossible.', 'error'); return; }
      showMsg('Si un compte correspond à cet email, un lien de réinitialisation a été envoyé.', 'success');
    } catch (_) {
      showMsg('Envoi impossible. Réessayez.', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Envoyer le lien';
    }
  });

  // Retour d'un lien de confirmation Supabase, sous quatre formes :
  //  - #access_token=…&refresh_token=…  (flux implicite, le plus courant)
  //  - ?code=…                          (PKCE, lié au navigateur d'inscription)
  //  - ?token_hash=…&type=…             (modèle d'email personnalisé)
  //  - ?error_code=… / #error=…         (lien refusé, déjà utilisé, expiré)
  function lireRetourConfirmation() {
    const qs = new URLSearchParams(location.search);
    const hash = new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
    return {
      erreur: qs.get('error_code') || qs.get('error_description') || qs.get('error')
        || hash.get('error_code') || hash.get('error_description') || hash.get('error') || '',
      code: qs.get('code') || '',
      accessToken: hash.get('access_token') || '',
      refreshToken: hash.get('refresh_token') || '',
      tokenHash: qs.get('token_hash') || hash.get('token_hash') || '',
      type: qs.get('type') || hash.get('type') || 'signup'
    };
  }

  // Consomme le retour du lien et renvoie la session ouverte (ou null).
  // Les jetons sont lus AVANT setMode() : celui-ci réécrit l'URL et les
  // efface, ce qui laissait l'élève devant un formulaire vide, sans message.
  async function ouvrirSessionDepuisLien(retour) {
    if (!supabase || !retour) return null;
    let session = null;
    try {
      if (retour.accessToken) {
        const { data, error } = await supabase.auth.setSession({
          access_token: retour.accessToken,
          refresh_token: retour.refreshToken
        });
        if (!error) session = data.session;
        else retour.erreur = retour.erreur || 'invalid_link';
      } else if (retour.tokenHash) {
        const { data, error } = await supabase.auth.verifyOtp({
          token_hash: retour.tokenHash,
          type: retour.type
        });
        if (!error) session = data.session;
        else retour.erreur = retour.erreur || 'invalid_link';
      } else if (retour.code) {
        const { data, error } = await supabase.auth.exchangeCodeForSession(retour.code);
        if (!error) session = data.session;
        // Un code PKCE ouvert sur un autre appareil échoue ici alors que le
        // compte peut être confirmé : on l'explique au lieu de rester muet.
        else retour.erreur = retour.erreur || 'code_autre_appareil';
      }
    } catch (_) {
      retour.erreur = retour.erreur || 'invalid_link';
    }
    if (retour.accessToken || retour.tokenHash || retour.code || retour.erreur) {
      try {
        const propre = new URL(location.href);
        ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description']
          .forEach(p => propre.searchParams.delete(p));
        propre.hash = '';
        history.replaceState(history.state, '', propre.pathname + propre.search);
      } catch (_) {}
    }
    return session;
  }

  async function init() {
    // À lire avant setMode(), qui réécrit l'URL et perdrait ces paramètres.
    const retour = lireRetourConfirmation();
    populatePays();
    updateSerieVisibility();
    // mode from path/query
    const params = new URLSearchParams(location.search);
    if (location.pathname.includes('/inscription')) setMode('signup');
    else if (params.get('mode') === 'reset') setMode('reset');
    else setMode('login');

    // message transmis (ex: redirection depuis l'administration)
    try {
      const notice = sessionStorage.getItem('auth_notice');
      if (notice) { showMsg(notice, 'info'); sessionStorage.removeItem('auth_notice'); }
    } catch (_) {}

    if (!supabase) { if (!msg || !msg.classList.contains('show')) showMsg('Configuration d’authentification indisponible.', 'error'); return; }
    // Le lien de confirmation est consommé en premier : la session ouverte
    // ici envoie directement l'élève dans son espace, sans repasser par le
    // formulaire de connexion.
    let session = await ouvrirSessionDepuisLien(retour);
    if (!session) session = await getSession();
    if (session) { await redirectAfterAuth(session); return; }
    if (retour.erreur) {
      if (retour.erreur === 'code_autre_appareil') {
        showMsg('Ce lien ne peut être validé que dans le navigateur où le compte a été créé. Si ton adresse est déjà confirmée, connecte-toi simplement.', 'info');
      } else {
        showMsg(/expired|expiré|otp_expired/i.test(String(retour.erreur))
          ? 'Ce lien de confirmation a expiré ou a déjà été utilisé. Demande un nouveau lien avec « Renvoyer le lien de confirmation ».'
          : 'Le lien de confirmation est invalide. Demande un nouveau lien avec « Renvoyer le lien de confirmation ».', 'error');
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
