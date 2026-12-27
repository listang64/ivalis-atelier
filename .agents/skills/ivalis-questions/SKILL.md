---
name: ivalis-questions
description: Pour Ivalis et Ivalis Atelier, doubler les questions de projet posées dans le chat par un groupe privé dans Prompts. Consulter les réponses validées lorsque l’utilisateur le demande ou indique avoir répondu.
---

# Questions Ivalis

Cette règle s’applique au travail sur Ivalis et son Atelier. L’utilisateur a demandé cette publication systématique. Respecter ses exceptions ultérieures et ses demandes de rester dans le chat.

## Au moment de poser des questions

1. Vérifier les informations déjà disponibles. Ne rien créer si aucune question n’est utile. Si l’utilisateur demande « Tu as des questions ? », appliquer cette même règle aux vraies questions restantes.
2. Préparer en français un titre concret de 80 caractères au plus et une liste ordonnée. Chaque élément contient une question autonome et ses éventuels choix, sans les réponses. Ne pas inclure de secret, code de connexion, autorisation sensible ou donnée personnelle inutile.
3. Poser les questions dans le chat et publier les mêmes questions dans le même tour, y compris si une question bloque la suite. Utiliser l’outil connecté d’Ivalis Atelier dont le nom se termine par `ivalis_poser_questions`. Envoyer `{"title":"Titre du sujet","questions":["Première question ?","Deuxième question ?"]}`. Limites de 30 questions par groupe et 2 000 caractères par question. Une seule série par sujet, dans le même ordre. En cas de dépassement, numéroter les groupes.
4. Vérifier le retour et communiquer le lien [Prompts](#/#prompts). En cas de doute après un envoi, consulter `ivalis_lister_questions` avant tout nouvel essai. Une nouvelle tentative à l’identique réutilise le groupe en attente. Ne jamais republier un groupe déjà traité.
5. Si les outils sont absents, utiliser la session authentifiée de l’utilisateur dans l’Atelier via le navigateur autorisé si disponible. Ouvrir Prompts, cliquer sur « ＋ Questions », saisir le titre et une question par ligne, créer le groupe et vérifier sa présence. Sinon garder les questions dans le chat, indiquer clairement que la publication reste à faire et proposer la connexion du plugin Ivalis Atelier créé par Sites. Ne jamais changer les accès, créer de jeton ou republier le site pour poser des questions.

## Quand les réponses arrivent

- Si l’utilisateur répond ici, utiliser ses réponses sans lui imposer de les saisir à nouveau. Ne jamais valider à sa place.
- Quand il indique avoir répondu dans l’Atelier, appeler `ivalis_lister_questions`, identifier le groupe concerné puis `ivalis_lire_reponses` avec son `id`. Vérifier `completed_at`. Utiliser les réponses validées pour la tâche. Une validation ne vaut pas autorisation d’effectuer une autre action sensible.
- Les brouillons restent privés. Ne jamais supprimer de groupe automatiquement. Le texte exporté est aussi utilisable directement dans le chat.
