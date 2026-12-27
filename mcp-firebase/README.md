# Passerelle MCP Ivalis (Cloudflare Workers)

Déployer ce dossier avec `wrangler deploy`. `MCP_MASTER_KEY` est un secret serveur de 32 octets aléatoires (hexadécimal) ; ne jamais le publier dans GitHub ni le partager. L'authentification Firebase utilise des comptes techniques séparés et révocables, sans compte de service administrateur. Les jetons remis aux assistants sont chiffrés en AES-GCM ; ils n'exposent jamais le mot de passe Firebase. La route `/api/wrap` transforme un identifiant technique déjà autorisé en jeton utilisable par le MCP. Le tableau n'expose que les clés Muse créées par Nico ; le compte d'archivage est provisionné séparément et n'a aucun accès aux tâches, prompts ou lore.

- MCP Streamable HTTP : `POST /api/mcp`, `Authorization: Bearer <clé>`.
- Rapport Muse : `PUT /api/reports/muse/YYYY-MM-DD.pdf`.
- Journal d'archivage : `GET` (métadonnées) ou `PUT` (PDF brut) `/api/reports/journal/YYYY-MM-DD.pdf`, avec une clé d'archivage distincte.
- Santé : `GET /health`, sans aucune donnée privée.

Le serveur valide chaque clé contre son autorisation Firestore active. `firebase-web/firestore.rules.template` utilise uniquement des identités de test et doit être adapté à la configuration privée avant déploiement. Ne jamais rendre publics les identifiants techniques, les adresses des membres ni les données migrées. Les rapports sont écrits par fragments, relus et ne deviennent visibles qu'après création des métadonnées ; un fichier différent ne remplace jamais une édition existante. Les tests MCP et les tests Firestore s'exécutent localement sur des données fictives.

- Patch notes : `publish_patch_note` (version entière, date ISO, title, changes) avec une clé Muse active. Création uniquement, ID = numéro de version ; une note existante est immuable et un réessai identique est sans effet.

- Questions à Nico : `create_question_group` (title, questions, `request_id` stable), `list_question_groups`, `get_question_group`. Les groupes appartiennent au vrai compte Firebase de Nico : son site écrit une seule fois `owner_uid` sur chaque clé Muse active (`mcp_keys`), et les règles limitent la clé aux groupes de ce compte. La clé crée des groupes sans réponse et les relit ; elle ne peut ni répondre, ni modifier, ni supprimer, ni voir les questions de Ben. Une clé non reliée reçoit un message demandant à Nico d'ouvrir l'Atelier.
