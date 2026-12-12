# Clinique — site de démonstration

Prototype cliquable d'une plateforme de clinique, dans l'esprit des sites de prise de rendez-vous médicaux : prise de rendez-vous, visio, messagerie patient ↔ médecin et dashboard de la clinique piloté par des agents IA.

> Démo uniquement : médecins, patients et chiffres sont fictifs. « Clinique Lumen » est un nom provisoire.
> Il n'y a pas de serveur : les données sont gardées dans le navigateur (localStorage) et partagées entre les pages.
> Les agents IA sont simulés en JavaScript.

## Pages

| Page | Contenu |
| --- | --- |
| `index.html` | Espace patient : recherche, créneaux issus du planning de chaque médecin, réservation cabinet/visio, mes RDV (annulation), messagerie, **visio à la demande** |
| `visio.html` | Salle d'attente (triage IA, choix du médecin) puis téléconsultation avec **la vraie caméra du patient**, micro/caméra, partage de document, chat, raccrocher |
| `dashboard.html` | Dashboard clinique en **Glassmorphism** : KPIs, 4 agents IA activables, planning des médecins par jour, file d'attente visio avec validation des suggestions IA, journal des agents en direct, RDV pris en ligne |

## Scénario de démo

1. Ouvrez `dashboard.html` dans un onglet et `index.html` dans un autre.
2. Côté patient, réservez un créneau : il apparaît aussitôt dans le planning et le journal du dashboard.
3. Cliquez sur « Lancer une visio maintenant » avec un motif (ex. « fièvre de mon enfant ») : l'agent Accueil trie la demande, l'agent Visio propose un pédiatre, et vous pouvez valider l'affectation depuis le dashboard.
4. Dans le dashboard, « Lancer l'optimisation IA » comble les créneaux libres avec la liste d'attente.
5. « Réinitialiser la démo » (pied de page) remet tout à zéro.

## Lancer en local

```bash
python3 -m http.server 8000
```

Puis ouvrir http://localhost:8000. La caméra demande HTTPS ou localhost (GitHub Pages convient).

## Pour aller plus loin (version réelle)

- Back-end + base de données (plannings, RDV, dossiers) conforme HDS / RGPD
- Visio WebRTC (ex. un fournisseur certifié santé)
- Agents IA branchés sur un modèle de langage, avec validation humaine des actions sensibles
- Authentification patient et praticien, notifications SMS/e-mail réelles

## Version fonctionnelle (`app/`)

La démo ci-dessus reste intacte. Le dossier `app/` contient une version **qui marche pour de vrai**, branchée sur une base Supabase (Europe, Paris) :

- **Comptes** patient et personnel de la clinique (médecin ou accueil). L'inscription du personnel demande le code de la clinique.
- **Prise de RDV** sur les créneaux calculés à partir des horaires réels de chaque médecin (modifiables dans le dashboard), au cabinet ou en visio, avec annulation et liste d'attente.
- **Visio à la demande** : salle d'attente, triage automatique, affectation par l'équipe, puis **vraie vidéo** entre le patient et le médecin (WebRTC pair-à-pair), chat et partage d'écran.
- **Messagerie** patient ↔ médecin et **notifications**.
- **Dashboard Glassmorphism** en temps réel : KPIs, file d'attente, planning, journal et interrupteurs des agents.

### Les agents (règles côté serveur)

| Agent | Ce qu'il fait |
|---|---|
| Planification | Vérifie chaque réservation contre le planning, empêche les doublons, prévient la liste d'attente quand un créneau se libère |
| Accueil & triage | Analyse le motif d'une demande de visio (mots-clés) : priorité, spécialité, consigne d'urgence |
| Visio à la demande | Propose le médecin libre le plus adapté ; affecte seul après 3 min sans validation |
| Rappels | Confirmation à la réservation, rappel 24 h avant (tâche planifiée chaque minute) |

Les agents sont des fonctions et déclencheurs PostgreSQL. Pour les brancher sur Claude, il suffit de remplacer la fonction `triage_visio()` par un appel à une Edge Function qui interroge l'API Anthropic ; le reste de l'application ne change pas.

### Limites

- Environnement de **test** : ne saisissez pas de vraies données de santé (l'hébergement n'est pas certifié HDS).
- La visio passe en direct entre les deux navigateurs, sans serveur relais (TURN) : elle peut échouer sur certains réseaux d'entreprise.
