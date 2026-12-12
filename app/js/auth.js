/* Connexion, inscription et mot de passe oublié. */
(async () => {
  mountHeader({ me: null, links: [['index.html', 'Trouver un médecin']] });
  $('perks').innerHTML = [['cal', 'Prise de RDV 24 h/24 au cabinet ou en visio'], ['bell', 'Confirmation et rappel automatiques'], ['msg', 'Messagerie sécurisée avec vos médecins'], ['shield', 'Accès aux données contrôlé par la base, rôle par rôle']]
    .map(([i, t]) => `<li>${ic(i)}<span>${esc(t)}</span></li>`).join('');
  const q = new URLSearchParams(location.search);
  const next = q.get('next') && /^[a-z]+\.html/.test(q.get('next')) ? q.get('next') : null;
  if (q.get('suspendu')) $('susp').hidden = false;
  const pb = JSON.parse(sessionStorage.getItem('pendingBooking') || 'null');
  if (pb) { $('pendingBook').hidden = false; $('pendingBook').innerHTML = `${ic('clock')}<span>Connectez-vous ou créez un compte pour confirmer votre rendez-vous du <b>${esc(fmtFull(pb.slot))}</b>. Le créneau n'est réservé qu'après confirmation.</span>`; }

  const go = async (uid) => {
    const { data: p } = await sb.from('profiles').select('role,status').eq('id', uid).maybeSingle();
    if (!p) { $('lerr').textContent = 'Profil introuvable.'; await sb.auth.signOut(); return; }
    if (p.status === 'suspended') { await sb.auth.signOut(); $('susp').hidden = false; return; }
    if (p.role === 'patient' && pb) return location.replace('medecin.html?id=' + pb.doctor + '&slot=' + encodeURIComponent(pb.slot) + '&confirmer=1');
    const okNext = next && (p.role === 'patient' ? /^(patient|medecin|visio|index)\./ : p.role === 'admin' ? /^(admin|pro|visio)\./ : /^(pro|visio)\./).test(next);
    location.replace(okNext ? next : homeFor(p.role));
  };

  let recovering = false;
  sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') { recovering = true; show('reset'); } });
  const { data: { session } } = await sb.auth.getSession();
  if (session && !location.hash.includes('type=recovery')) go(session.user.id);

  function show(t) {
    ['login', 'signup', 'reset'].forEach((id) => ($(id).hidden = id !== t));
    $('tLogin').setAttribute('aria-selected', String(t === 'login')); $('tSignup').setAttribute('aria-selected', String(t === 'signup'));
    qs('.tabs').hidden = t === 'reset';
  }
  $('tLogin').onclick = () => show('login'); $('tSignup').onclick = () => show('signup');
  if (q.get('inscription')) show('signup');

  /* Champs */
  const setErr = (input, bad) => input.setAttribute('aria-invalid', bad ? 'true' : 'false');
  const emailOk = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v);
  const pwdOk = (v) => v.length >= 8 && /[A-Za-z]/.test(v) && /[0-9]/.test(v);

  /* Connexion */
  $('login').onsubmit = async (e) => {
    e.preventDefault(); $('lerr').textContent = '';
    const em = $('le').value.trim(); setErr($('le'), !emailOk(em)); setErr($('lp'), !$('lp').value);
    if (!emailOk(em) || !$('lp').value) { $('lerr').textContent = 'Renseignez votre e-mail et votre mot de passe.'; return; }
    await busy($('lbtn'), async () => {
      const { data, error } = await sb.auth.signInWithPassword({ email: em, password: $('lp').value });
      if (error) { $('lerr').textContent = /invalid/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : /rate|too many/i.test(error.message) ? 'Trop de tentatives. Patientez quelques minutes.' : errMsg(error); return; }
      await go(data.user.id);
    });
  };
  $('forgot').onclick = async () => {
    const em = $('le').value.trim();
    if (!emailOk(em)) { setErr($('le'), true); $('lerr').textContent = 'Saisissez d\'abord votre e-mail ci-dessus.'; $('le').focus(); return; }
    const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
    if (error) return toast(errMsg(error), true);
    toast('Si un compte existe, un e-mail de réinitialisation vient d\'être envoyé.');
  };
  $('reset').onsubmit = async (e) => {
    e.preventDefault(); if (!pwdOk($('np').value)) { $('rerr').textContent = '8 caractères minimum, avec une lettre et un chiffre.'; return; }
    const { data, error } = await sb.auth.updateUser({ password: $('np').value });
    if (error) { $('rerr').textContent = errMsg(error); return; }
    toast('Mot de passe modifié'); recovering = false; go(data.user.id);
  };

  /* Inscription */
  let loaded = false;
  async function loadPro() {
    if (loaded) return; loaded = true;
    const [{ data: docs }, { data: spes }] = await Promise.all([sb.from('doctors').select('id,name,specialty,user_id').order('name'), sb.from('specialties').select('name').order('name')]);
    const free = (docs || []).filter((d) => !d.user_id);
    $('sd').innerHTML = '<option value="new">Je crée ma fiche (nouveau médecin)</option>' + free.map((d) => `<option value="${d.id}">${esc(d.name)} · ${esc(d.specialty)}</option>`).join('');
    $('ss').innerHTML = (spes || []).map((s) => `<option>${esc(s.name)}</option>`).join('');
    sync();
  }
  function sync() {
    const pro = qs('input[name=kind]:checked').value === 'pro';
    const doctor = qs('input[name=srole]:checked').value === 'doctor';
    $('proBox').hidden = !pro; $('docBox').hidden = !doctor; $('newDoc').hidden = $('sd').value !== 'new';
    if (pro) loadPro();
  }
  $('signup').addEventListener('change', sync);
  $('signup').onsubmit = async (e) => {
    e.preventDefault(); $('serr').textContent = '';
    const body = { email: $('se').value.trim(), password: $('sp').value, full_name: $('sn').value.trim(), phone: $('sph').value.trim(), role: 'patient' };
    const bad = [[$('sn'), body.full_name.length < 2, 'Indiquez votre nom.'], [$('se'), !emailOk(body.email), 'Adresse e-mail invalide.'], [$('sp'), !pwdOk(body.password), 'Mot de passe : 8 caractères minimum, avec une lettre et un chiffre.'], [$('sph'), body.phone && !/^[+0-9 ().-]{6,20}$/.test(body.phone), 'Numéro de téléphone invalide.']];
    bad.forEach(([i, b]) => setErr(i, b));
    const first = bad.find((x) => x[1]); if (first) { $('serr').textContent = first[2]; first[0].focus(); return; }
    if (!$('cgu').checked) { $('serr').textContent = 'Merci d\'accepter le traitement de vos données.'; return; }
    if (qs('input[name=kind]:checked').value === 'pro') {
      body.role = qs('input[name=srole]:checked').value;
      if (body.role === 'doctor') { if ($('sd').value === 'new') { body.specialty = $('ss').value; body.visio = $('sv').checked; } else body.doctor_id = $('sd').value; }
    }
    await busy($('sbtn'), async () => {
      try {
        const r = await fetch(SB_URL + '/functions/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Création du compte impossible');
        const { data, error } = await sb.auth.signInWithPassword({ email: body.email, password: body.password });
        if (error) throw error;
        toast('Compte créé. Bienvenue !'); await go(data.user.id);
      } catch (err) { $('serr').textContent = errMsg(err); }
    });
  };
})();
