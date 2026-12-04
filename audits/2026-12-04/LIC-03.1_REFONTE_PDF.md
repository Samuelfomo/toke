# LIC-03.1 — Refonte du PDF de renouvellement TOKÉ

## Livrables

- [Avis Admin-RH fictif](lic03.1-demo/avis-admin-rh-demo.pdf)
- [État Manager fictif](lic03.1-demo/etat-manager-demo.pdf)

Les deux PDF sont en A4 portrait, comportent deux pages pour 15 collaborateurs et ont été ouverts puis examinés page par page. Le texte est produit comme texte PDF (non comme capture). Une projection Manager fictive de 65 personnes a également été paginée et inspectée : lignes conservées ensemble, en-têtes et pagination présents.

## Anomalies de la projection

- **Période déjà écoulée :** `db.renewal-preview.ts` prend `license.current_period_end` comme `period_start` proposé et ne rejette pas une date antérieure à la génération. Le générateur conserve la date serveur et bloque la signature lorsque la période a commencé.
- **14 actifs contre 13 lignes positives :** le Master compte les licences distinctes avec `active_days > 0` (`monthly-usage.ts`). La projection BFF construit l’annexe à partir des collaborateurs/licences actuels du périmètre Tenant ; les lignes d’activité historique sans identité courante peuvent donc manquer. Le BFF marque désormais le rapprochement incomplet et l’avis reste en brouillon au lieu de masquer l’écart.
- **Arrondis :** le Master arrondit le payable XAF au FCFA entier le plus proche ; `payableTotalMatches` tolère l’écart serveur de −49 à +50 centimes lorsque TTC est entier. Le PDF affiche les montants locaux serveur sans les recalculer. La fixture cohérente utilisée ne nécessite aucun ajustement.

## Résultat et limites

Le modèle Admin présente l’offre, périodes, échéance, capacités, détail HT/taxes/TTC et signatures côte à côte. Le modèle Manager reste informatif, sans montant ni capacité globale, avec signatures de prise de connaissance. Dates affichées dans le fuseau transmis par le Master ; XAF apparaît en FCFA. Une période échue, des sommes incohérentes, un rapprochement incomplet ou des données obligatoires absentes maintiennent le document en brouillon.

La projection actuelle ne fournit pas de référence commerciale ni de modalités de règlement vérifiées : le document réel Admin restera donc non signable tant que ces informations ne sont pas disponibles dans le contrat serveur. Les PDF livrés utilisent des données explicitement fictives et cohérentes.

## Fichiers de code concernés

- `packages/cloud/src/utils/renewalNoticePdf.ts`
- `packages/cloud/src/views/components/license/RenewalNoticeExport.vue`
- `packages/cloud/src/service/LicenseService.ts`
- `packages/backend/src/services/license.service.ts` (timezone et signalement du rapprochement historique)

Contrôles réalisés : génération et inspection visuelle des deux PDF de démonstration et d’une pagination à 65 personnes ; compilation SFC ciblée ; vérification TypeScript ciblée du générateur et du service ; contrôle syntaxique TypeScript ciblé du BFF ; `git diff --check`.

Recette restante : vérifications fonctionnelle et visuelle dans l’interface avec l’utilisateur, puis confirmation des données serveur manquantes et du traitement métier des périodes échues et identités historiques.
