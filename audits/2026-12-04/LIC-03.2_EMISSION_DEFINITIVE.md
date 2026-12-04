# LIC-03.2 — Émission des avis TOKÉ

## État

**Implémentation partielle ; émission réelle non livrable avant résolution des blocages ci-dessous.** Aucun changement de période n’a été décidé et aucune donnée réelle n’a été modifiée.

| Réserve antérieure | Traitement |
|---|---|
| Référence commerciale absente | Une référence `TOK-REN-AAAA-NNNNNN` est attribuée à l’émission et enregistrée avec son instantané immuable. L’aperçu reste en lecture seule. |
| Modalités non vérifiées | Seuls les moyens actifs, compatibles avec la devise et le montant côté Master sont proposés. L’avis définitif exige le comptant configuré ; les modalités Mobile Money/virement restent bloquées faute de bénéficiaire/coordonnées dans le contrat existant. |
| Période déjà commencée | Le Master marque la réconciliation nécessaire et l’émission est refusée. Aucune date n’est déplacée automatiquement. |
| 14 actifs / 13 lignes positives | La projection Admin-RH inclut les profils supprimés et conserve une ligne d’activité historique non rapprochée au lieu de la supprimer. La nouvelle projection expose le matricule ou GUID de licence manquant à l’administration. |
| Rapprochement historique incomplet | Une identité non rapprochée bloque l’émission. Le collaborateur réel n’a pas pu être identifié depuis les seules données fournies dans la session ; le nouvel endpoint doit être exécuté après mise à jour. |

## Implémenté

- Emission séparée de l’aperçu, réutilisation idempotente liée aux paramètres commerciaux, référence stable, lecture de l’avis émis et instantané non modifiable.
- Autorisation Admin-RH globale vérifiée par la session Tenant ; l’identité opérateur est obtenue côté Tenant. L’export Manager conserve son périmètre et n’expose ni capacité ni prix global.
- Le Master revalide tenant, période, capacité, devise, prix, taxes et moyen comptant avant l’enregistrement. Aucun cycle, dette ou transaction n’est créé.
- L’émetteur est configurable par `TOKE_ISSUER_LEGAL_NAME`, `TOKE_ISSUER_ADDRESS`, `TOKE_ISSUER_PHONE`, `TOKE_ISSUER_EMAIL`, `TOKE_ISSUER_WEBSITE`, `TOKE_ISSUER_REGISTRATION_NUMBER`, `TOKE_ISSUER_TAX_NUMBER`. Aucune coordonnée réelle n’a été inventée.
- Le Master retourne le tarif local et la trace de normalisation du total ; le PDF affiche le taux, l’écart d’arrondi serveur, les montants en FCFA, la référence et le bénéficiaire. Les montants ne sont pas recalculés dans le PDF.
- PDF de démonstration fictif, deux pages chacun : [Avis Admin-RH](lic03.1-demo/avis-admin-rh-definitif-demo.pdf), [État Manager](lic03.1-demo/etat-manager-demo.pdf).

## Blocages et décision requise

1. Les vraies coordonnées légales de l’émetteur doivent être fournies dans la configuration de déploiement. Aucun avis réel n’est émis tant que les champs exigés sont absents.
2. La période exemple du 1er novembre au 1er décembre 2026 était déjà commencée à l’émission du 4 décembre. Choisir la règle métier : **(A)** régulariser et facturer la période échue avant d’ouvrir une nouvelle couverture ; **(B)** réancrer la couverture à une date future décidée, sans facturer le passé ; ou **(C)** autre règle explicite. Ce choix détermine les montants, l’existence d’une dette antérieure et la date de rétablissement d’accès. Aucune option n’est codée.
3. Pour le 14e collaborateur, le calcul Master s’appuie sur les licences ayant au moins un signal dans la période `[début, fin)`. Le BFF ne rapprochait qu’avec les profils Tenant visibles ; un profil supprimé pouvait donc disparaître de l’annexe. Le code conserve maintenant l’activité historique sans inventer de nom. Si le profil est définitivement absent, seule une correspondance de référentiel autorisée permettra de compléter l’identité ; l’avis restera bloqué.
4. La migration `20261204190000-license-renewal-notice.cjs` doit être appliquée avant l’utilisation des endpoints d’émission. Elle n’a pas été exécutée. Aucune base ni aucun déploiement n’a été touché.

## Fichiers

- `packages/api/migrations/20261204190000-license-renewal-notice.cjs`
- `packages/api/src/master/database/base_model/db.renewal-preview.ts`
- `packages/api/src/master/database/base_model/db.renewal.ts`
- `packages/api/src/master/class/Renewal.ts`
- `packages/api/src/master/routes/renewal.route.ts`
- `packages/api/src/tenant/routes/license-renewal.route.ts`
- `packages/backend/src/routes/license.route.ts`
- `packages/backend/src/services/license.service.ts`
- `packages/backend/src/services/license-commercial-config.ts`
- `packages/cloud/src/service/LicenseService.ts`
- `packages/cloud/src/utils/renewalNoticePdf.ts`
- `packages/cloud/src/views/components/license/RenewalNoticeExport.vue`
- `audits/2026-12-04/lic03.1-demo/avis-admin-rh-definitif-demo.pdf`
- `audits/2026-12-04/lic03.1-demo/etat-manager-demo.pdf`

## Contrôles

- PDF fictifs générés et pages Admin-RH/Manager rendues puis examinées visuellement ; format portrait, signatures, montants et pagination vérifiés sur ces données uniquement.
- Compilation syntaxique ciblée esbuild des TypeScript modifiés, compilation Vue SFC ciblée, `tsc` ciblé du service/projection Cloud, `node --check` de la migration et `git diff --check` : réussis.
- Le `tsc` ciblé API/BFF ne remonte aucune erreur dans les lignes modifiées, mais reste en échec sur trois erreurs préexistantes de `Groups.ts` et `OrgHierarchy.ts`.
- Restent à vérifier après migration/configuration : émission/réimpression Admin-RH, rejet d’un manager, rejeu idempotent, nouvelle version, et rapprochement de l’identité historique réelle. Aucun test réel ou paiement n’a été exécuté.
