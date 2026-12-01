# TOKÉ — Pièces jointes des mémos

| Composant | Fichiers |
| --- | --- |
| API Tenant | `middle/memo-b2-reads.ts`, `tenant/memos/{media,reads.service,writes.service}.ts` |
| BFF | `tools/memo-manager-reads.ts` |
| Cloud | `MemoService.ts`, `memoStore.ts`, `memoReadError.ts`, `MemoAttachmentPicker.vue`, `AuthenticatedMedia.vue`, `memoChat.vue`, `memoCreateChat.vue`, `memoDetailChat.vue` |
| Vérifications | `memo-manager-reads.test.cjs`, `postgres-memo-b2.cjs` |
| SQL | [TOKE_MEMOS_MEDIA_B1.sql](./TOKE_MEMOS_MEDIA_B1.sql) |

La commande B1 accepte JSON ou multipart. L’API contrôle le droit d’écrire avant la persistance et valide le format par signature des octets. Les fichiers sont écrits dans le volume existant, sous `uploads/memo-media/<tenant>`, à l’écart du répertoire des fichiers historiques. L’identifiant de commande et le condensat du contenu rendent le rejeu déterministe. La commande, sa version et son événement restent journalisés dans la transaction B1. Un échec d’écriture disque annule la commande. Les fichiers temporaires sont supprimés au retour d’erreur. Après une transaction interrompue, le prochain téléversement réussi du tenant peut purger les fichiers privés de plus de 24 heures absents du journal. La purge est limitée à un passage par heure et conserve tous les fichiers référencés par le journal, y compris après retrait d’un brouillon.

La consultation et le téléchargement passent par `GET /memo/:guid/media/:id`, avec contrôle du détail par manager effectif. Les historiques `/upload/f/<fichier>` du même hôte tenant sont résolus sur le disque existant. Les autres URLs restent dans les données historiques et ne sont pas ouvertes par le serveur. Les documents non prévisualisables sont fournis en téléchargement. Une modification met à jour la version du mémo et passe par les invalidations temps réel existantes.

Le Cloud permet jusqu’à cinq fichiers par message, 10 Mo par fichier et 25 Mo par nouvel envoi. Les formats acceptés couvrent images raster, PDF, texte UTF‑8, MP3, WAV, Ogg, M4A, MP4 et WebM. Les limites et la compatibilité des médias historiques dépendent aussi de leur présence sur le volume.

## Déploiement

1. Renseigner `expected_database` et exécuter le SQL entier comme `postgres` dans pgAdmin sur chaque base tenant. Il remplace uniquement le writer B1 et ajoute un marqueur de capacité. Il conserve les commandes, événements et médias existants.
2. Exécuter `npm run build` puis redéployer `api-tenant` et `api-backend` avec leurs flags Mémos existants. Conserver le volume `packages/api/uploads` entre releases. Le proxy doit accepter une requête multipart jusqu’à 26 Mio sur la route des commandes.
3. Faire la recette depuis le Cloud local puis publier la nouvelle version Cloud statique pour les utilisateurs. Vérifier l’ajout, le retrait d’un brouillon, la réponse sans texte et le téléchargement d’un historique dans les deux contextes sur le même tenant.

Le SQL a été validé sur PostgreSQL jetable pour la création et la réponse sans texte, la modification, le rejeu et les contraintes différées. La vérification ciblée des médias couvre le multipart, les types, le stockage, la lecture et l’isolation du chemin tenant. Aucune intervention en production.
