# LIC-02 — Résultat ciblé

## Statut

- **Autorisations Master** : garde ajoutée aux confirmations comptant/versement et au `PUT /global-license/:guid` (`CONFIRM_CASH_PAYMENT`, `RECORD_CASH_INSTALLMENT`, `UPDATE_GLOBAL_LICENSE`). Le contexte `req.client` est maintenant renseigné pour les clients root afin que la garde fonctionne.
- **Identité d’audit** : `actor_user_guid` reçu du client est ignoré pour la préparation et les règlements; l’identifiant du client API authentifié est enregistré. C’est une identité de service, pas celle de l’agent humain ayant reçu les fonds.
- **Renouvellement Admin‑RH/Manager et projection PDF** : bloqués. Le BFF ne vérifie actuellement que la référence tenant; les sessions humaines disponibles identifient seulement un « manager » et ne distinguent pas les rôles Admin‑RH/Manager. Aucun résolveur serveur d’appartenance aux équipes/sous-équipes ni projection d’équipe n’est exposé par les contrats consultés. Autoriser le manager sur l’aperçu global divulguerait les données financières hors périmètre; aucune fausse projection payable n’a été ajoutée.
- **Imputation équipe → licence globale** : non établie par un mécanisme fiable; l’aperçu disponible porte sur la capacité globale. Une vue d’équipe doit rester informative jusqu’à définition du calcul d’allocation. Pas de dette ou transaction créée par un aperçu.
- **Modification globale** : la route conserve ses champs modifiables existants (tenant, offre, cycle, prix, minimum, périodes, échéance, statut); `total_seats_purchased` est ignoré. La garde ne supprime pas les effets de désynchronisation possibles avec cycles, grants et accès : une décision métier est requise avant de réduire les champs modifiables.

## Endpoints et limites

`GET /license-renewals/:licenseGuid/preview` demeure une projection de renouvellement global sans transaction. `POST .../prepare` crée le cycle et la transaction en attente et garde son idempotence. Confirmation cash et versement gardent leurs contrôles financiers/idempotence; balance demeure en lecture. Les trois opérations privilégiées exigent maintenant les permissions Master nommées ci-dessus. Ces codes doivent être enregistrés et attribués aux seuls profils de service autorisés dans la configuration Master.

Le BFF n’expose pas de confirmation cash. Les routes de renouvellement restent tenant-authentifiées, mais leur séparation Admin‑RH/Manager n’est pas réalisée : il manque un contrat fiable de rôles et de périmètre serveur. L’identité d’audit service limite l’usurpation d’un GUID arbitraire, mais ne remplace pas l’authentification d’un opérateur humain.

## Vérifications

- Exécutés : `git diff --check`; parsing syntaxique TypeScript ciblé des cinq fichiers Master modifiés; test simulé `cash-installment.test.cjs` (rejeu, conflit, surpaiement, règlement complet et rollback : PASS).
- Les scripts d’architecture/preview/préparation/confirmation ciblés restent en échec sur le harnais existant : faux chemins supplémentaires, imports relatifs non résolus depuis les data URLs et doubles manquants (`renewalSelection`). Node 22.22.3 a été utilisé; le blocage n’est plus la version Node. Aucun accès DB, encaissement réel, paiement test ou déploiement.
- À exécuter dans un environnement isolé après correction des harnais : tests d’autorisation des rôles, tenant et équipes; rejeu de confirmation, montants/devise et cohérence cycle/grant/accès. Tests fonctionnels restant manuels.

## Fichiers modifiés

`packages/api/src/middle/server-auth.ts`; routes `global.license`, `cash.payment`, `cash.installment`, `renewal`; six scripts ciblés de `packages/api/verification/` (correction des chemins vers `src/master`).
