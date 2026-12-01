# TOKÉ — Migrations automatiques des bases tenant

Le Master applique les migrations des tenants déjà publiés au démarrage, avant de servir les routes. Il croise le cache
de publication avec le registre des tenants et utilise l’hôte PostgreSQL de provisionnement. La création d’un tenant
initialise d’abord les modèles Sequelize dans une base vide, puis exécute les migrations dans l’ordre. Le Master ne
publie la configuration dans le cache qu’après réussite. Une demande de provisionnement interrompue peut reprendre sur
la même base.

| Point d’entrée                     | Fichier                                                                                                                                               |
|------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| Création, reprise et publication   | `packages/api/src/utils/generate.database.ts`, `packages/api/src/master/routes/tenant.route.ts`, `packages/api/src/tenant/database/db.initializer.ts` |
| Synchronisation des bases publiées | `packages/api/src/master/app.ts`, `packages/api/src/master/database/sync-tenant-schemas.ts`, `packages/api/src/tools/tenant-cache.service.ts`         |
| Exécution transactionnelle         | `packages/api/src/utils/tenant-migrations.ts`, `packages/api/migrations/tenant/001…004-*.sql`                                                         |

Les quatre étapes installent les fondations B1 et leurs objets de pointage, puis les écritures, la lecture et les
médias. L’adoption vérifie le manifeste des fondations, les fonctions, droits, contraintes, index et marqueurs des
étapes suivantes. Les clés étrangères d’accusés de lecture incompatibles sont remplacées après validation de leurs
remplaçantes. En présence d’orphelins ou de doublons empêchant les contraintes, la transaction échoue et les lignes sont
conservées.

Le verrou PostgreSQL sérialise les exécutions. Le registre `public.toke_tenant_schema_migrations` enregistre chaque
étape et son empreinte après vérification. La connexion de migration réutilise le compte administratif de création de
bases `DB_SUPERUSER` et `DB_SUPERPASS` du Master. Le runner refuse un rôle runtime privilégié ou identique à celui de
migration. Les requêtes métier continuent à charger les modèles avec le compte runtime.

## Déploiement

Inclure `packages/api/migrations/tenant` dans la release à côté de `dist`, vérifier les paramètres de provisionnement
PostgreSQL du Master, puis exécuter `npm run build --workspace=@toke/api` depuis la racine et redémarrer `api-master`.
Surveiller les erreurs `TENANT_MIGRATION_FAILED`, qui donnent le tenant, l’étape et le diagnostic sans les identifiants.
La synchronisation de démarrage échoue si une base publiée ne passe pas les contrôles. Les bases encore en cours de
provisionnement reprennent via la route existante. Cette livraison ne nécessite aucun script par tenant dans pgAdmin.

## Ajouter une migration

Ajouter un fichier SQL stable dans `packages/api/migrations/tenant/` et une entrée ordonnée dans le registre de
`tenant-migrations.ts`, avec une vérification des effets depuis le catalogue ou les données. Le runner possède la
transaction et le verrou. Une nouvelle étape doit accepter les versions précédentes prises en charge et définir comment
reconnaître une installation existante. Toute correction d’une étape déjà déployée doit porter un nouvel identifiant,
avec une vérification compatible avec les nouveaux effets. Les migrations de la base Master restent gérées par la
configuration Sequelize CLI existante.

Le provisionnement neuf, la synchronisation historique avec conservation des accusés, l’adoption manuelle sans
réécriture du writer, le rejeu concurrent et le rollback sur échec ont été vérifiés sur PostgreSQL jetable. Aucune
opération en production.
