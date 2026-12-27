# Ivalis Atelier

Copie portable du code de l'Atelier. Les données existantes (tâches, prompts, lore, votes, tableurs, notes de version et PDF) ne sont pas incluses dans ce dépôt public. Les adresses de production et le serveur MCP d'origine ont été retirés. `docs/` est la page d'attente statique à publier avec GitHub Pages, sans accès à aucune donnée privée.

## Architecture actuelle
- `web/` : interface HTML/CSS/JavaScript originale (tableau, prompts, lore, tableurs, Actu IA, patch notes).
- `worker/` : API et MCP de la version hébergée par Sites, dépendante de ses identités vérifiées, de D1 et de R2. **Ne pas déployer cette API telle quelle sur un serveur public** : elle suppose que la passerelle d'hébergement authentifie et filtre les en-têtes d'identité. `example.test` désigne des identités et URLs fictives, pas des comptes effectifs.
- `drizzle/` : schémas et migrations SQL d'origine.
- `patch-notes.json` : jeu de test fictif, à remplacer uniquement dans un stockage privé lors de l'import.
- `build.mjs`, `test.mjs` : compilation et tests de l'architecture d'origine. Exécuter `npm run build && npm test` avec Node 24.

## Étape suivante : Firebase

Créer un projet Firebase indépendant. Mettre en place Firebase Authentication avec deux identités autorisées, et lier ces rôles aux UID validés via des règles et une configuration serveur privée ; aucune liste d'adresses, donnée ou clé secrète dans le code public. Préserver les IDs/revisions, votes, historique, notes et droits. Adapter les API à Firestore (transactions pour les révisions et votes) et le stockage des PDF à un stockage privé. Aucun accès ne doit être accordé par défaut. Migrer les données avec une procédure séparée et vérifier l'accès des deux utilisateurs ainsi que le refus des autres. Adapter le MCP pour la nouvelle authentification et ses clés révocables, sans réutiliser les anciens jetons. Ne pas basculer le site existant avant validation.
