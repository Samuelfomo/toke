# LIC-02.1 — Résolution des périmètres

## Sources métier identifiées

- Les rôles système sont `ADMIN-RH`, `MANAGER` et `EMPLOYEE` (`packages/api/src/tenant/class/Role.ts:10-34`). `UserRole.hasRole()` compare le code serveur du rôle (`UserRole.ts:128-131`).
- `OrgHierarchy.getAllTeamMembers(managerId, true)` fusionne les affectations UserRole et les membres des groupes, applique ses règles de conflit, puis parcourt les sous-managers (`OrgHierarchy.ts:175-337`). `getAllDescendantUserIds()` protège la hiérarchie d’organisation par un ensemble de nœuds visités (`OrgHierarchy.ts:124-158`).
- `GET /org-hierarchy/employee/all-subordinates?supervisor=...` et `UserService.listSubordinates()` existent (`routes/org.hierarchy.route.ts:153-179`, `cloud/src/service/UserService.ts:131-139`). L’ancienne route accepte un superviseur fourni en query; elle n’est pas utilisée comme preuve d’autorisation par la nouvelle projection.
- La session humaine est validée côté Tenant par le client d’introspection Master; `schedule.suggestion.route.ts:597-649` fournit le précédent d’authentification et de vérification du rôle. Le BFF la vérifie aussi (`TenantConfig.authenticateUser`), puis transmet le bearer au Tenant.
- `User` expose GUID, nom, matricule, département et `employee_license` (`tenant/class/User.ts:165-207, 247-250`). `OrgHierarchy.getAllTeamMembers` est la source des appartenances équipe/sous-équipe; les noms de groupes sont relus séparément pour préserver les appartenances multiples.
- Le frontend distingue les rôles avec `cloud/src/stores/userStore.ts:162-165` et charge l’équipe depuis `teamStore.ts:68-82`; ces données UI ne servent pas à déterminer le périmètre serveur.

## Implémentation et endpoints

- Nouveau `GET /license-renewal/projection-scope` côté Tenant : exige une session humaine valide pour le sous-domaine courant, relit l’utilisateur actif et ses rôles en base. Admin‑RH reçoit les collaborateurs workforce non supprimés de l’organisation; Manager reçoit uniquement les membres issus de ses équipes/sous-équipes. Autres profils refusés. Les collaborateurs sont dédupliqués par GUID et leurs appartenances de groupe sont fusionnées.
- Nouveau `GET /license-renewals/:licenseGuid/projection` côté BFF : exige une session, vérifie la licence liée au tenant authentifié, récupère preview Master, licence et licences individuelles, puis joint les lignes aux collaborateurs autorisés. Exemple de forme :

```json
{
  "scope": { "role": "MANAGER", "type": "TEAM", "team_financial_allocation": "NOT_AVAILABLE" },
  "reference_period": { "start": "…", "end": "…", "closed": true, "provisional": false },
  "capacity": null,
  "financial": null,
  "employees": [{ "employee_guid": "…", "employee_code": "…", "team_names": [], "contractual_status": "…", "activity": { "active_days": 4 }, "inclusion_reason": "ACTIVITY_SIGNAL_IN_REFERENCE_PERIOD" }],
  "transaction_created": false
}
```

- Admin‑RH reçoit la projection globale, l’identité commerciale disponible, périodes, capacité et valeurs financières exactes de l’aperçu Master, avec ses avertissements et son indicateur estimatif. Manager reçoit les seules lignes autorisées et aucune somme/capacité globale. Le Master preview reste en lecture seule; `prepare` demeure séparé.
- `contractual_status`, dernière activité et métriques d’activité existantes sont ajoutés aux lignes `reference_employees` du preview. L’offre est le `license_type` disponible; aucune dénomination absente n’est inventée. Les licences multiples d’un collaborateur sont présentées une seule fois, avec `MULTIPLE_LICENSE_RECORDS_REQUIRE_REVIEW` et sans statut choisi arbitrairement.
- Les routes BFF de consultation individuelle sont maintenant authentifiées et filtrées au périmètre; preview/préparation, balance, activité mensuelle, accès et événements globaux exigent Admin‑RH. Un Manager ne peut donc pas réutiliser ces routes globales pour contourner la projection.
- Aucune imputation financière par équipe n’existe dans le contrat observé : `financial` et `capacity` restent null pour Manager, `team_financial_allocation` est `NOT_AVAILABLE`. La projection équipe est informative; aucun montant payable ni dette autonome n’est créé.

## Permissions Master

Les trois routes privilégiées utilisent `ServerAuth.requirePermission()` avec `CONFIRM_CASH_PAYMENT`, `RECORD_CASH_INSTALLMENT`, `UPDATE_GLOBAL_LICENSE`. Ce middleware cherche l’Endpoint par code, puis la Permission du profil client (`middle/server-auth.ts:210-239`). `scripts/manageEndpoint.ts` enregistre un endpoint et `scripts/managePermission.ts` attribue une permission à un profil. Aucun endpoint/permission n’est seedé ni attribué automatiquement ici : il faut enregistrer les codes et ne les attribuer qu’aux profils d’intégration technique autorisés. Aucun appelant cash-confirm/cash-installment ni PUT global-license n’a été trouvé dans les consommateurs du dépôt; le BFF n’expose pas l’encaissement. L’identité enregistrée pour l’encaissement reste celle du client API, pas celle d’un agent humain.

## Contrôles et limites

- Effectués : parsing syntaxique TypeScript ciblé des fichiers modifiés et `git diff --check` — succès. Aucun test fonctionnel, appel DB, paiement ou changement de données n’a été exécuté.
- À vérifier dans un environnement Tenant/Master isolé : Admin‑RH global, Manager et sous-équipes, refus équipe/inter-tenant, collaborateurs multi-groupes dédupliqués, preview sans transaction et filtrage des endpoints BFF. Ces cas ne sont pas revendiqués comme vérifiés par exécution.
- Fichiers modifiés pour LIC‑02.1 : `packages/api/src/tenant/routes/license-renewal.route.ts`, `packages/api/src/tenant/app.ts`, `packages/api/src/master/database/base_model/db.renewal-preview.ts`, `packages/backend/src/routes/license.route.ts`, `packages/backend/src/services/license.service.ts`. Les changements Master de permissions et scripts de vérification déjà présents depuis LIC‑02 sont conservés.
