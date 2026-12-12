{
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const qid = params.get('q'); const rdv = params.get('rdv');
  let stream = null, doc = null, t0 = 0, timerId = 0, talkId = 0;
  const chat = [];

  /* Caméra réelle du patient (si autorisée). */
  async function startCam() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch (e) {
      try { stream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e2) { stream = null; }
    }
    if (stream) { $('me').srcObject = stream; $('prev').srcObject = stream; }
    else { $('meOff').hidden = false; $('meOff').textContent = 'Caméra non autorisée'; $('prev').parentElement.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#c3d0ec;font-size:14px;padding:16px">Autorisez la caméra pour vous voir ici</div>'; }
  }

  function renderChat() {
    $('msgs').innerHTML = chat.map((m) => `<div class="bub ${m.from}">${m.from === 'doc' ? '<strong>' + esc(doc ? doc.short : 'Médecin') + '</strong> · ' : ''}${esc(m.text)}${m.file ? `<br><span class="file">${esc(m.file)}</span>` : ''}<time>${m.t}</time></div>`).join('');
    $('msgs').scrollTop = 1e6;
  }
  function docSays(text, delay) {
    setTimeout(() => {
      chat.push({ from: 'doc', text, t: nowTime() }); renderChat();
      const m = $('mouth'); m.classList.add('mouth'); clearTimeout(talkId); talkId = setTimeout(() => m.classList.remove('mouth'), 2500);
    }, delay);
  }

  const STEPS = ['Analyse de votre motif par l\'agent Accueil', 'Recherche du médecin disponible le plus adapté', 'Connexion sécurisée'];
  function renderSteps(i, extra) {
    $('steps').innerHTML = STEPS.map((s, k) => `<div class="step ${k < i ? 'done' : k === i ? 'on' : ''}"><i>${k < i ? '✓' : ''}</i><span>${k === 1 && extra ? extra : s}</span></div>`).join('');
  }

  function join(d) {
    doc = d;
    $('docName').textContent = d.name; $('docSpe').textContent = d.spe + ' · Clinique Lumen';
    $('wait').hidden = true;
    t0 = Date.now();
    timerId = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $('timer').textContent = pad(Math.floor(s / 60)) + ':' + pad(s % 60); }, 1000);
    docSays('Bonjour, je suis ' + d.name + '. Je vous entends bien. Pouvez-vous me décrire ce qui vous amène ?', 900);
    // Prochain créneau réel du médecin, calculé depuis son planning
    const S = load(); let nxt = null;
    for (const day of nextDays(10).slice(2)) { const f = freeSlots(S, d, day); if (f.length) { nxt = fmtDay(dayKey(day)) + ' à ' + f[0].t; break; } }
    $('nextRdv').textContent = nxt ? 'Contrôle · ' + nxt : 'Aucun créneau libre sur 2 semaines';
    setTimeout(() => { $('ordo').textContent = 'Signée par ' + d.short + ' · disponible dans vos documents'; }, 20000);
  }

  async function waitingRoom() {
    let S = load(); const q = S.queue.find((x) => x.id === qid);
    if (!q) { join(DOCTORS[0]); return; }
    renderSteps(0);
    const tri = triage(q.reason);
    await new Promise((r) => setTimeout(r, 2200));
    S = load(); const q1 = S.queue.find((x) => x.id === qid);
    q1.prio = tri.prio; q1.hi = tri.hi;
    addLog(S, 'Accueil', `${q1.name} : priorité ${tri.prio.toLowerCase()}. ${tri.note}`); save(S);
    renderSteps(1, 'Priorité ' + tri.prio.toLowerCase() + ' · ' + tri.note);
    // Attend une affectation depuis le dashboard ; sinon l'agent Visio affecte seul au bout de 5 s.
    const start = Date.now();
    const poll = setInterval(() => {
      S = load(); const q2 = S.queue.find((x) => x.id === qid);
      if (q2 && (q2.status === 'assigned' || q2.status === 'incall') && q2.doc) { clearInterval(poll); go(q2.doc); return; }
      if (Date.now() - start > 5000) {
        clearInterval(poll);
        const pref = docById(tri.spe); const d = pref && pref.visio ? pref : doctorFreeNow(S) || DOCTORS[0];
        q2.status = 'assigned'; q2.doc = d.id;
        addLog(S, 'Visio', `${q2.name} connecté(e) à ${d.short} (attente ${Math.max(1, Math.round((Date.now() - q2.since) / 60000))} min).`);
        save(S); go(d.id);
      }
    }, 800);
    function go(id) {
      renderSteps(2);
      setTimeout(() => { const S2 = load(); const q3 = S2.queue.find((x) => x.id === qid); if (q3) { q3.status = 'incall'; save(S2); } join(docById(id)); }, 1500);
    }
  }

  $('mic').addEventListener('click', () => {
    const b = $('mic'); const off = !b.classList.contains('off'); b.classList.toggle('off', off);
    b.querySelector('span').textContent = off ? 'Micro coupé' : 'Micro';
    if (stream) stream.getAudioTracks().forEach((t) => { t.enabled = !off; });
  });
  $('cam').addEventListener('click', () => {
    const b = $('cam'); const off = !b.classList.contains('off'); b.classList.toggle('off', off);
    b.querySelector('span').textContent = off ? 'Caméra coupée' : 'Caméra';
    if (stream) stream.getVideoTracks().forEach((t) => { t.enabled = !off; });
    $('meOff').hidden = !off;
  });
  $('hang').addEventListener('click', () => {
    clearInterval(timerId);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    const S = load(); const q = S.queue.find((x) => x.id === qid);
    if (q) q.status = 'done';
    if (doc) addLog(S, 'Rappels', `Fin de visio avec ${doc.short}. Compte rendu et rappel de contrôle envoyés.`);
    save(S); $('ended').hidden = false;
  });
  $('file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    chat.push({ from: 'me', text: 'Document partagé', file: f.name, t: nowTime() }); renderChat();
    docSays('Merci, je vois bien le document « ' + f.name + ' ».', 1500);
  });
  $('send').addEventListener('submit', (e) => {
    e.preventDefault(); const v = $('msg').value.trim(); if (!v) return;
    chat.push({ from: 'me', text: v, t: nowTime() }); $('msg').value = ''; renderChat();
    docSays(chat.filter((m) => m.from === 'me').length > 1 ? "D'accord. Je vous prépare l'ordonnance, elle sera dans l'onglet Documents." : 'Merci. Depuis quand avez-vous ces symptômes ?', 1800);
  });
  document.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x === b));
    $('chat').hidden = b.dataset.tab !== 'chat'; $('docs').hidden = b.dataset.tab !== 'docs';
  });

  startCam();
  if (rdv) {
    const a = load().appointments.find((x) => x.id === rdv);
    STEPS[0] = 'Vérification de votre rendez-vous'; renderSteps(0);
    setTimeout(() => { renderSteps(2); setTimeout(() => join(docById(a ? a.doc : 'sb')), 1200); }, 1500);
  } else waitingRoom();
}
