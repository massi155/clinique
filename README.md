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
