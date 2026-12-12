{
  const go = async (uid) => {
    const { data: p } = await sb.from('profiles').select('role').eq('id', uid).single();
    location.replace(p && p.role !== 'patient' ? 'clinique.html' : 'patient.html');
  };
  sb.auth.getSession().then(({ data: { session } }) => { if (session) go(session.user.id); });

  document.querySelector('.tabs2').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('.tabs2 button').forEach((x) => x.classList.toggle('on', x === b));
    $('login').hidden = b.dataset.t !== 'login'; $('signup').hidden = b.dataset.t !== 'signup';
  });

  async function loadDoctors() {
    const { data } = await sb.from('doctors').select('id,name,specialty,user_id').order('name');
    const free = (data || []).filter((d) => !d.user_id);
    $('sd').innerHTML = free.map((d) => `<option value="${d.id}">${esc(d.name)} · ${esc(d.specialty)}</option>`).join('') + '<option value="new">Nouveau médecin (créer ma fiche)</option>';
    $('newDoc').hidden = $('sd').value !== 'new';
  }
  function sync() {
    const clinic = document.querySelector('input[name=kind]:checked').value === 'clinic';
    const doctor = document.querySelector('input[name=srole]:checked').value === 'doctor';
    $('staffBox').hidden = !clinic; $('docBox').hidden = !doctor;
    $('newDoc').hidden = $('sd').value !== 'new';
    if (clinic && !$('sd').options.length) loadDoctors();
  }
  $('signup').addEventListener('change', sync);

  $('login').addEventListener('submit', async (e) => {
    e.preventDefault(); $('lerr').textContent = '';
    const { data, error } = await sb.auth.signInWithPassword({ email: $('le').value.trim(), password: $('lp').value });
    if (error) { $('lerr').textContent = /invalid/i.test(error.message) ? 'E-mail ou mot de passe incorrect.' : errMsg(error); return; }
    go(data.user.id);
  });

  $('signup').addEventListener('submit', async (e) => {
    e.preventDefault(); $('serr').textContent = ''; $('sbtn').disabled = true;
    const clinic = document.querySelector('input[name=kind]:checked').value === 'clinic';
    const srole = document.querySelector('input[name=srole]:checked').value;
    const body = { email: $('se').value.trim(), password: $('sp').value, full_name: $('sn').value.trim(), role: clinic ? srole : 'patient' };
    if (clinic) {
      body.code = $('sc').value;
      if (srole === 'doctor') { if ($('sd').value === 'new') { body.specialty = $('ss').value; body.visio = $('sv').checked; } else body.doctor_id = $('sd').value; }
    }
    try {
      const r = await fetch(SB_URL + '/functions/v1/signup', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SB_KEY }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Création impossible');
      const { data, error } = await sb.auth.signInWithPassword({ email: body.email, password: body.password });
      if (error) throw error;
      go(data.user.id);
    } catch (err) { $('serr').textContent = errMsg(err); $('sbtn').disabled = false; }
  });
}
