# Ivalis Atelier

Version indépendante hébergée sur GitHub Pages et reliée à Firebase. Les données existantes (tâches, prompts, lore, votes, tableurs, notes de version et PDF) ont été transférées vers Firestore ; **aucune de ces données réelles ne figure dans ce dépôt public**. Les adresses de production et le serveur MCP d'origine ont été retirés. `docs/` est la page et les ressources statiques publiées. La configuration Firebase Web est publique par conception ; les droits sont vérifiés par Firebase Authentication et les règles Firestore déployées, jamais par la visibilité du code.

## Architecture
- `web/` : interface HTML/CSS/JavaScript originale (tableau, prompts, lore, tableurs, Actu IA, patch notes).
- `firebase-web/` : adaptateur des opérations de l'interface à Firestore, authentification Google, préparation du build et tests. `firestore.rules.template` utilise uniquement des adresses fictives pour les tests. Les identités réelles ne doivent jamais être commitées dans le dépôt public ; les règles de production sont gérées dans la console Firebase.
- `worker/` : API et MCP de la version hébergée par Sites, dépendante de ses identités vérifiées, de D1 et de R2. **Ne pas déployer cette API telle quelle sur un serveur public** : elle suppose que la passerelle d'hébergement authentifie et filtre les en-têtes d'identité. `example.test` désigne des identités et URLs fictives, pas des comptes effectifs. Les MCP et l'archivage automatisé restent sur l'ancien hébergement jusqu'à la migration de leur serveur propre, car GitHub Pages ne peut exécuter un serveur.
- `drizzle/` : schémas et migrations SQL d'origine.
- `patch-notes.json` : jeu de test fictif ; les notes de version réelles se lisent uniquement dans Firestore.
- `build.mjs`, `test.mjs` : compilation et tests de l'architecture Sites originale.

## Développer
Node 24. Installer les dépendances avec `npm install`. `npm run build && npm test` vérifie l'ancienne architecture. `npm run build:firebase` reconstruit les fichiers statiques de `docs/`, `npm run test:firebase` teste l'adaptateur et `npm run test:firebase-rules` teste les règles sur un projet de démonstration local avec Java et Firebase Emulator.

Les opérations d'écriture du client sont réalisées par transactions ; les droits et révisions sont contrôlés par les règles Firestore. Les votes sont liés au rôle de l'utilisateur et les questions sont privées. Les PDF sont rangés sous `reports/{id}/chunks/{index}` et assemblés côté client. Les modifications entre la version Sites et la version Firebase ne sont pas synchronisées. Vérifier les changements des deux côtés avant de basculer définitivement.
