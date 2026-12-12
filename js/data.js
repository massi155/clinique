/* Données de démonstration + petit "back-end" local (localStorage).
   Toutes les pages partagent cet état : un RDV pris côté patient
   apparaît dans le dashboard clinique, la file de visio est commune, etc. */

const DOCTORS = [
  { id: 'sb', name: 'Dr Sarah Benali', short: 'Dr S. Benali', spe: 'Médecin généraliste', ini: 'SB', bg: '#fde7c9', fg: '#7a4a06', room: 'Salle 2', visio: true, slot: 30,
    hours: { 1: [[8.5, 12], [14, 18]], 2: [[8.5, 12], [14, 18]], 3: [[8.5, 12]], 4: [[8.5, 12], [14, 18]], 5: [[8.5, 12], [14, 17]] } },
  { id: 'ml', name: 'Dr Marc Lefèvre', short: 'Dr M. Lefèvre', spe: 'Cardiologue', ini: 'ML', bg: '#ffdede', fg: '#8f1d1d', room: 'Salle 5', visio: false, slot: 45,
    hours: { 1: [[9, 12.75]], 2: [[9, 12.75], [14, 17]], 3: [[14, 18.5]], 5: [[9, 12.75], [14, 17]] } },
  { id: 'im', name: 'Dr Inès Moreau', short: 'Dr I. Moreau', spe: 'Dermatologue', ini: 'IM', bg: '#e3dcfb', fg: '#43308f', room: 'Salle 3', visio: true, slot: 30,
    hours: { 1: [[13.5, 18]], 3: [[9, 12], [13.5, 17]], 4: [[9, 12]], 5: [[9, 12], [14, 16]] } },
  { id: 'kh', name: 'Dr Karim Haddad', short: 'Dr K. Haddad', spe: 'Pédiatre', ini: 'KH', bg: '#d6f0ff', fg: '#0b5277', room: 'Salle 1', visio: true, slot: 30,
    hours: { 1: [[8, 12]], 2: [[8, 12], [14, 18]], 3: [[8, 12], [14, 16]], 4: [[8, 12], [14, 18]], 5: [[8, 12]] } },
  { id: 'an', name: 'Dr Anh Nguyen', short: 'Dr A. Nguyen', spe: 'Gynécologue', ini: 'AN', bg: '#dcf5e6', fg: '#1d6b3c', room: 'Salle 4', visio: true, slot: 30,
    hours: { 1: [[9, 12], [13.5, 17.5]], 2: [[13.5, 18]], 4: [[9, 12], [13.5, 17.5]], 5: [[9, 12]] } }
];

const PATIENT = { name: 'Camille L.', ini: 'CL' };
const KEY = 'clinique-demo-v1';

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hm = (h) => pad(Math.floor(h)) + ':' + pad(Math.round((h % 1) * 60));
const toH = (t) => { const [a, b] = t.split(':').map(Number); return a + b / 60; };
const DAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
const DAYS_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const fmtDay = (k) => { const d = new Date(k + 'T12:00'); return DAYS_LONG[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; };
const nowTime = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const docById = (id) => DOCTORS.find((d) => d.id === id);

/* Les créneaux "déjà pris" par d'autres patients sont simulés de façon stable. */
function seeded(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 100; }

function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { s = null; }
  if (!s) s = seed();
  if (!s.stats) s.stats = { plan: 38, acc: 51, rap: 124, vis: 17 };
  return s;
}
function save(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* mode privé : on garde en mémoire */ }
  window.dispatchEvent(new Event('clinique:update'));
}
function reset() { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); }

function seed() {
  return {
    appointments: [],
    queue: [
      { id: 'q1', name: 'Léa D., 4 ans', reason: 'Fièvre 39 °C', since: Date.now() - 3 * 60000, status: 'waiting' },
      { id: 'q2', name: 'Jean R.', reason: 'Renouvellement de traitement', since: Date.now() - 7 * 60000, status: 'waiting' },
      { id: 'q3', name: 'Nora B.', reason: 'Éruption cutanée', since: Date.now() - 9 * 60000, status: 'waiting' }
    ],
    log: [{ t: nowTime(), a: 'Système', m: 'Démo initialisée. Les agents IA surveillent les demandes.' }],
    messages: [
      { from: 'doc', doc: 'sb', text: "Bonjour, vos résultats d'analyse sont normaux. On en reparle au prochain rendez-vous.", t: '09:12' },
      { from: 'me', doc: 'sb', text: 'Merci docteur ! Faut-il refaire une prise de sang en mars ?', t: '09:20' },
      { from: 'doc', doc: 'sb', text: "Oui, je vous ai joint l'ordonnance.", t: '09:31', file: 'Ordonnance_bilan_mars.pdf' }
    ],
    agentsOff: {},
    stats: { plan: 38, acc: 51, rap: 124, vis: 17 }
  };
}

function addLog(s, a, m) { s.log.unshift({ t: nowTime(), a, m }); s.log = s.log.slice(0, 40); }

/* Jours ouvrés à venir (5). */
function nextDays(n = 5) {
  const out = []; const d = new Date(); d.setHours(12, 0, 0, 0);
  while (out.length < n) { if (d.getDay() >= 1 && d.getDay() <= 5) out.push(new Date(d)); d.setDate(d.getDate() + 1); }
  return out;
}

/* Tous les créneaux d'un médecin un jour donné, avec leur état. */
function daySlots(s, doc, date) {
  const k = dayKey(date); const ranges = doc.hours[date.getDay()] || [];
  const isToday = k === dayKey(new Date()); const nowH = new Date().getHours() + new Date().getMinutes() / 60;
  const out = [];
  for (const [a, b] of ranges) {
    for (let h = a; h + doc.slot / 60 <= b + 1e-6; h += doc.slot / 60) {
      const t = hm(h);
      const appt = s.appointments.find((x) => x.doc === doc.id && x.day === k && x.time === t && x.status !== 'cancelled');
      const r = seeded(doc.id + k + t);
      const taken = !appt && r < 55;
      out.push({ t, h, end: h + doc.slot / 60, appt, taken, mode: appt ? appt.mode : (doc.visio && r % 4 === 0 ? 'visio' : 'cabinet'), past: isToday && h < nowH });
    }
  }
  return out;
}
function freeSlots(s, doc, date) { return daySlots(s, doc, date).filter((x) => !x.appt && !x.taken && !x.past); }

/* Médecin disponible maintenant pour une visio (le premier libre parmi ceux qui consultent en visio). */
function doctorFreeNow(s, exclude = []) {
  const busy = new Set(s.queue.filter((q) => q.status === 'incall' || q.status === 'assigned').map((q) => q.doc));
  return DOCTORS.find((d) => d.visio && !busy.has(d.id) && !exclude.includes(d.id)) || null;
}

/* Triage simulé par mots-clés (dans une vraie version : un modèle d'IA + validation humaine). */
function triage(reason) {
  const r = reason.toLowerCase();
  if (/thorax|poitrine|thoracique|respir|malaise|saign/.test(r)) return { prio: 'À rappeler', hi: true, spe: 'cardio', note: "Symptôme à risque : appel d'un infirmier avant visio." };
  if (/enfant|bébé|ans\b|fièvre/.test(r)) return { prio: 'Haute', hi: true, spe: 'kh', note: 'Orientation pédiatre.' };
  if (/peau|cutan|bouton|eczéma|grain/.test(r)) return { prio: 'Normale', hi: false, spe: 'im', note: 'Orientation dermatologue.' };
  return { prio: 'Normale', hi: false, spe: 'sb', note: 'Orientation médecin généraliste.' };
}
