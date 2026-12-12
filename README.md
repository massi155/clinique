# Clinique — version fonctionnelle

Application de clinique en ligne : prise de rendez-vous selon le planning réel des médecins, visio à la demande, messagerie patient ↔ médecin et dashboard Glassmorphism où des agents organisent les rendez-vous.

- **En ligne :** https://massi155.github.io/clinique/ (redirige vers `app/`)
- **Maquette de départ (version test, sans serveur) :** dépôt séparé [massi155/test-clinique](https://github.com/massi155/test-clinique), en ligne sur https://massi155.github.io/test-clinique/

> Environnement de **test** : ne saisissez pas de vraies données de santé (l'hébergement n'est pas certifié HDS).

## Ce qui fonctionne

- **Comptes** patient et personnel de la clinique (médecin ou accueil). L'inscription du personnel demande le code de la clinique.
- **Prise de RDV** sur les créneaux calculés à partir des horaires de chaque médecin (modifiables dans le dashboard), au cabinet ou en visio, avec annulation et liste d'attente.
- **Visio à la demande** : salle d'attente, triage automatique, affectation par l'équipe, puis vraie vidéo entre le patient et le médecin (WebRTC pair-à-pair), chat et partage d'écran.
- **Messagerie** patient ↔ médecin et **notifications**.
- **Dashboard Glassmorphism** en temps réel : chiffres du jour, file d'attente, planning, journal et interrupteurs des agents.

Les données sont dans une base Supabase (Europe, Paris), protégée par des règles d'accès par utilisateur.

## Les agents (règles côté serveur)

| Agent | Ce qu'il fait |
|---|---|
| Planification | Vérifie chaque réservation contre le planning, empêche les doublons, prévient la liste d'attente quand un créneau se libère |
| Accueil & triage | Analyse le motif d'une demande de visio (mots-clés) : priorité, spécialité, consigne d'urgence |
| Visio à la demande | Propose le médecin libre le plus adapté ; affecte seul après 3 min sans validation |
| Rappels | Confirmation à la réservation, rappel 24 h avant (tâche planifiée chaque minute) |

Ce sont des fonctions et déclencheurs PostgreSQL, pas encore de l'IA. Pour brancher Claude, il faudra une clé API Anthropic et une fonction serveur qui l'appelle pour le triage.

## Structure

| Dossier | Contenu |
|---|---|
| `app/` | Pages de l'application : connexion, espace patient, dashboard clinique, visio |
| `css/` | Styles partagés (repris de la maquette) |

## Limites

- La visio passe en direct entre les deux navigateurs, sans serveur relais (TURN) : elle peut échouer sur certains réseaux d'entreprise.
- Pas encore d'envoi réel de SMS ou d'e-mails : les rappels arrivent dans les notifications du site.
