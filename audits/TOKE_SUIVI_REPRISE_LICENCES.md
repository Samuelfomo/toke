# TOKÉ — Suivi cumulatif de la reprise du système de gestion des licences

**Version 0.7 | 30 novembre 2026 | État : audit frontend consolidé, implémentation différée**

## 1. Objectif et règles de travail

Ce registre vivant conserve le périmètre initial, les constats, les correctifs prévus, les décisions, les réalisations et les validations. Il complète le document de contrats `TOKE_INTEGRATION_CUSTOMER_LICENCES_CONSOLIDEE.md`, sans le remplacer.

Ordre retenu : audit frontend, consolidation frontend, révision métier backend, implémentation backend, recette globale. Aucun lancement Codex pour le moment. Aucun changement backend pendant la première phase. Les dépendances manquantes ne doivent pas être simulées comme opérationnelles. Privilégier les corrections ciblées et les tests indispensables.

### Statuts

- À auditer : aucune conclusion définitive.
- Constaté : anomalie identifiée dans les sources, non corrigée.
- À confirmer : hypothèse ou écart de version à vérifier.
- À décider : choix métier ou technique non validé.
- En cours : correction effectivement engagée.
- Corrigé : modification réalisée, recette restante.
- Validé : critères d'acceptation vérifiés, preuve consignée.
- Bloqué : dépendance explicite empêchant la réalisation.

Ne jamais assimiler la présence d'un composant à une validation fonctionnelle. Conserver les identifiants des tâches et les lignes clôturées. Pour chaque évolution, renseigner date, fichiers, preuve de validation et reste à faire. Les statuts ne changent qu'après constat effectif.

## 2. Tableau de bord des missions

| ID | Mission | État | Reste à faire |
|---|---|---|---|
| F01 | Première souscription et onboarding | Audit statique initial effectué | 5 correctifs proposés ; recette non exécutée |
| F02 | Licence de l'organisation | Audit statique effectué | 7 points recensés ; recette non exécutée |
| F03 | Licences individuelles et équipes | Audit statique effectué | 7 points recensés ; recette non exécutée |
| F04 | Renouvellement | Audit statique effectué | 7 points recensés ; préparation bloquée volontairement |
| F05 | Factures, paiements et régularisations | Audit statique effectué | 7 points recensés ; dépendances financières |
| F06 | Expérience utilisateur | Audit statique effectué | 7 points recensés ; recette visuelle restante |
| F07 | Consolidation frontend | Consolidation documentaire effectuée | Lots proposés à valider ; recette non exécutée |
| B01–B09 | Reprise backend | Différée | Révision métier et dépendances ci-dessous |

**Bilan v0.7 :** 7/7 étapes documentaires terminées (6 audits statiques et 1 consolidation) ; 40 points frontend recensés (dont décisions et dépendances), 0 correctif réalisé.

**Bilan initial :** 0 correctif réalisé dans cette reprise, 0 recette exécutée, 0 mission Codex lancée. Les cinq correctifs F01 ne sont pas encore autorisés à l'exécution.

## 3. F01 — Première souscription et onboarding

### 3.1 Attendu initial et couverture

Référence : guide customer, sections 3 à 5 et 10. Parcours attendu : lien email → statut/offre → moyens de paiement → estimation → souscription → validation du TTC définitif → initiation → suivi/reprise → confirmation financière → activation → accès READY.

| Fonction | État initial |
|---|---|
| Token et retrait du fragment URL | Présent ; reprise à consolider |
| Offre, sièges, moyens et estimation | Présents selon audit initial ; recette à faire |
| Souscription et confirmation du montant | Présentes selon audit initial ; recette à faire |
| Paiement Mobile Money et suivi | Présents ; robustesse à consolider |
| Reconnexion et reprise | Présentes ; cas ambigus à consolider |
| Renvoi du lien, activation et READY | Présents selon audit initial ; recette à faire |

### 3.2 Registre des correctifs

Chemins relatifs à `packages/cloud/src/` : S = `stores/tenantOnboardingStore.ts` ; P = `views/onboarding/components/MobileMoneyPaymentPanel.vue` ; A = `service/TenantOnboardingService.ts`.

| ID | Constat / preuve statique | Correctif attendu | Priorité | Statut |
|---|---|---|---|---|
| F01.1 | S : `bootstrapTokenFromFragment` retire le fragment et conserve le token en mémoire | Reprise sécurisée après rechargement ; choix de conservation temporaire à valider, nettoyage à expiration/fin de parcours, aucun token dans les logs | Haute | Constaté |
| F01.2 | S : `loadPaymentAttempts` retourne false en cas d'échec ; P : `loadAttempts` ignore ce résultat et `showPaymentForm` ne distingue pas lecture échouée et liste vide | Bloquer toute nouvelle initiation si l'état est inconnu ; contrôler aussi le handler de soumission | Haute | Constaté |
| F01.3 | P : `actionKey` et `actionPhone` en mémoire ; `sanitizePhone` efface la clé si le numéro change | Conserver une intention non résolue et ses paramètres ; interdire une nouvelle clé après timeout ambigu ; nouvelle intention explicite après vérification serveur | Haute | Constaté |
| F01.4 | P : `schedulePolling` appelle refresh toutes les 5 s hors succès ; statut toutes les 15 s après succès ; pas de gestion de visibilité dans ce composant | Privilégier GET, espacer refresh, éviter chevauchements, suspendre en arrière-plan et reprendre au retour | Moyenne | Constaté |
| F01.5 | A normalise `financialSettlement` et `reconciliationRequired` ; P construit les messages principalement à partir du statut de tentative | Distinguer TEST, règlement en attente et réconciliation ; conserver la décision READY côté serveur | Moyenne | Constaté |

Précision F01.3 : contrairement à une formulation de l'audit précédent, `actionPhone` est bien utilisé par `sanitizePhone`. Le problème est précisément la remise à zéro de la clé lors d'un changement de numéro alors qu'une intention peut rester indéterminée.

### 3.3 Critères de recette à exécuter ultérieurement

- [ ] F01.1 : actualisation pendant paiement, reprise du contexte ; token expiré nettoyé et renvoi du lien possible.
- [ ] F01.2 : erreur de lecture, timeout et état UNKNOWN ne permettent aucun nouveau débit ; liste vide confirmée permet une première intention.
- [ ] F01.3 : rejeu après timeout/rechargement conserve clé et paramètres ; changement de numéro ne contourne pas une intention ambiguë ; échec terminal confirmé permet une nouvelle intention explicite.
- [ ] F01.4 : suivi sans appels concurrents, pause onglet masqué, reprise au retour, arrêt adapté aux états terminaux.
- [ ] F01.5 : succès prestataire TEST ou réconciliation ne déclenche ni annonce de règlement réel ni accès prématuré.
- [ ] Non-régression : offre et bornes serveur, TTC définitif accepté, reprise de souscription existante, renvoi du lien, READY seul autorise l'accès, aucun identifiant SQL ou secret affiché.

Aucun paiement réel requis pour ces vérifications ciblées ; privilégier des réponses simulées en test. Aucun test n'a encore été exécuté.

### 3.4 Réalisations et reste à faire

Réalisations : aucune modification. Reste : valider les choix techniques, vérifier la version locale, implémenter F01.1–F01.5 lorsque l'exécution sera autorisée, consigner les résultats puis clôturer F01.

## 4. Missions frontend suivantes — périmètre attendu

| Mission | Attendu à vérifier | Limites documentées à ne pas masquer |
|---|---|---|
| F02 | Licence, périodes, sièges, paiements de cycle, décision access.allowed | Statut global historique limité aux cycles ; motifs inconnus à gérer |
| F03 | Liste et détail des licences collaborateurs, activité, équipes | Pagination BFF et droits/filtrage équipe à vérifier |
| F04 | PREPAID/POSTPAID, durée, sièges, estimation, préparation et reprise | Paiement électronique du renouvellement non raccordé dans le guide ; habilitations à sécuriser |
| F05 | Factures, soldes, avenants, historique métier | Avenants et historique complet non raccordés dans le guide |
| F06 | Interfaces cohérentes, responsive, alertes, états vides/erreurs | Audit statique effectué ; recette visuelle et fonctionnelle restante |
| F07 | Consolidation des écarts et validation | Dépendances backend explicitement consignées |

Ces lignes définissent le travail futur, pas des anomalies confirmées du frontend actuel. Ajouter les fiches détaillées et identifiants F02.1, etc. après chaque audit.

### 4.1 F02 — Licence de l’organisation (audit statique du 30 novembre 2026)

Attendu : présenter la licence applicable, sa capacité payée, son minimum contractuel, sa couverture, son renouvellement et la décision d’accès serveur ; distinguer les données absentes des valeurs nulles ou zéro. Ne pas recalculer les montants ni les droits.

Sources vérifiées dans `toke.zip` : `packages/cloud/src/views/setting.vue`, `stores/licenseStore.ts`, `service/LicenseService.ts`, `views/components/license/LicensePaymentsOverview.vue` (ces trois derniers chemins relatifs à `packages/cloud/src/`), `packages/api/src/master/class/Tenant.ts#getLicenseStatus`, `packages/api/src/master/database/base_model/db.tenant-license-status.ts`, `packages/backend/src/routes/license.route.ts`, `packages/backend/src/tools/tenant.config.ts`.

Couverture : chargement global, mode de facturation, décision d’accès, états de chargement/erreur/vide et paiements de cycles présents. La synthèse n’affiche pas toutes les informations disponibles. La vue des paiements précise déjà que son historique est partiel et ne fabrique pas de total global. F03–F05 traiteront les détails collaborateurs, renouvellements et paiements.

| ID | Constat et preuve | Correctif ou décision attendue | Priorité | Statut |
|---|---|---|---|---|
| F02.1 | `Tenant.getLicenseStatus` projette `period_start/end` ; `TenantLicenseStatusItem` et `setting.vue` attendent `current_period_start/end` | Aligner le contrat global et les consommateurs, y compris le panneau de renouvellement ; ne pas modifier sans preuve le contrat distinct de licence individuelle | Haute | Constaté |
| F02.2 | `setting.vue` n’affiche ni début de couverture, ni `next_renewal_date`, ni `minimum_seats`, ni `paid_seats`, pourtant projetés par le Master | Compléter la synthèse avec les valeurs serveur, sans confondre capacité payée et usage ; gérer valeurs absentes et zéro | Haute | Constaté |
| F02.3 | `setting.vue` affiche directement `license_status` et `access.basis` | Libellés métier français, motif inconnu neutre, décision `access.allowed` inchangée | Moyenne | Constaté |
| F02.4 | `primaryLicense = licenses[0]` ; SQL `ORDER BY l.id DESC` | Définir la licence applicable avec le backend ; ne pas inventer une sélection par statut ou date côté client | Haute | À décider |
| F02.5 | `loadTenantLicenseStatus` réutilise le cache sans durée de validité ; bouton de relecture dans l’état erreur | Actualisation explicite après succès et invalidation aux événements pertinents ; protéger contre réponses obsolètes/concurrentes | Moyenne | Constaté |
| F02.6 | `formatDate` utilise Intl sans `timeZone` dans `setting.vue` et la vue paiements | Utiliser le fuseau métier fourni par le contexte tenant ; vérifier disponibilité du fuseau, ne pas figer Douala pour tous | Moyenne | Constaté |
| F02.7 | `canViewOrganizationLicense` filtre RH/HR et sous-chaînes ADMIN ; route BFF globale utilise `TenantConfig.authenticate` et contrôle tenant, sans `authenticateUser` sur ce chemin ; `license_type` absent de la projection Master | D01 : vérifier protections globales puis définir habilitations exactes et les appliquer serveur ; aligner visibilité UI. D11 : exposer le type si nécessaire ou afficher un libellé neutre sans inventer une offre | Haute | Dépendance backend / à confirmer |

Note : F02.7 regroupe deux dépendances de projection/autorisation, non des corrections frontend autonomes. Le middleware `authenticateUser` existe dans l’archive, mais n’est pas monté sur la route examinée ; la présence éventuelle de protections globales n’a pas été vérifiée. Le fallback actuel `Toké` ne prouve pas le type commercial.

#### Critères de recette ultérieure

- [ ] F02.1 : réponse avec `period_start/end` correctement rendue et transmise au renouvellement.
- [ ] F02.2 : capacité payée, minimum, début/fin et renouvellement affichés ; zéro distinct d’une valeur absente.
- [ ] F02.3 : états connus traduits, motif inconnu neutre, accès refusé ou indéterminé jamais présenté comme autorisé.
- [ ] F02.4 : cas de licences multiples validés selon règle métier serveur à définir.
- [ ] F02.5 : actualisation après succès et changement de contexte, sans écrasement par réponse ancienne.
- [ ] F02.6 : même date métier pour navigateurs dans des fuseaux différents.
- [ ] F02.7 : droits vérifiés côté serveur, visibilité UI cohérente, type commercial réel ou libellé neutre.

Réalisations : aucune modification du code. Reste : valider les solutions, traiter les dépendances backend ultérieurement, appliquer et recetter les correctifs après autorisation. Maquette de synthèse proposée dans la conversation, non validée et non implémentée.

### 4.2 F03 — Licences individuelles et équipes (audit statique du 30 novembre 2026)

Attendu : consultation personnelle, organisationnelle et par équipe ; distinguer contrat, facturation, activité, capacité et accès. Ne pas déduire la facturabilité de la dernière activité seule.

Sources vérifiées : `packages/cloud/src/views/setting.vue`, `views/equipe.vue`, `views/components/license/OrganizationEmployeeLicenses.vue`, `views/components/license/TeamEmployeeLicenseDrawer.vue`, `stores/licenseStore.ts`, `service/LicenseService.ts` (chemins frontend relatifs à `packages/cloud/src/` sauf premier) ; `packages/backend/src/routes/license.route.ts`, `services/license.service.ts` ; `packages/api/src/master/routes/employee.license.route.ts`.

Couverture : trois espaces de consultation présents, chargement/erreur et détail individuel présents. Aucune décision d’accès individuelle n’est inventée par le drawer. Pas de recette exécutée.

| ID | Constat et preuve | Correctif ou décision attendue | Priorité | Statut |
|---|---|---|---|---|
| F03.1 | `OrganizationEmployeeLicenses.vue` affiche `item.employee` et le matricule ; le drawer utilise aussi le GUID en dernier recours | Afficher nom/matricule, vérifier rapprochement avec référentiel existant avant projection backend ; masquer identifiants techniques | Haute | Constaté |
| F03.2 | `setting.vue` charge offset 0/limit 50 ; tableau sans pagination ; BFF `listEmployeeLicenses` ne relaie pas la query, Master accepte offset/limit | Relayer et valider pagination serveur, puis navigation UI et total exact ; D12 | Haute | Dépendance backend |
| F03.3 | Drawer `statusClass` utilise includes ACTIVE/PAID (INACTIVE/UNPAID peuvent être verts) ; couleur contractuelle appliquée au badge de facturation ; autres vues affichent codes bruts | Correspondance exacte, libellés métier, badges distincts et état inconnu neutre | Haute | Constaté |
| F03.4 | Store `loadMyLicense` traite 404 comme erreur, `loadTeamEmployeeLicense` traite tout 404 comme absence ; cache équipe par GUID sans expiration, liste et détail sans séquencement | Distinguer absence métier confirmée et erreur technique selon contrat ; actualiser après succès, protéger contre réponses obsolètes et changement de contexte | Haute | Constaté / contrat à confirmer |
| F03.5 | Routes BFF individuelles contrôlent la licence globale mais ne montent pas authenticateUser sur les chemins examinés | D01 : vérifier protections globales et définir droits personnels, équipe, RH/admin côté serveur ; UI cohérente | Haute | Dépendance backend |
| F03.6 | Drawer indique absence de décision individuelle ; type EmployeeLicenseData sans access ; dates formatées sans timeZone | Conserver état d’accès indéterminé, décider si projection individuelle nécessaire (D13) ; harmoniser dates avec F02.6 et retirer explications techniques de l’écran client | Moyenne | À décider / constaté |
| F03.7 | Service frontend LicenseService ne raccorde pas monthly-usage ; BFF possède cette route ; tableau présente des licences et dernière activité, pas un bilan de période | Définir vue d’usage observé et indicateurs selon règles métier ; ne pas assimiler liste, activité et facturabilité ; D13/B04 | Haute | À décider |

#### Critères de recette ultérieure

- [ ] Identification lisible sans GUID visible ; collaborateur non rapproché traité explicitement.
- [ ] Plus de 50 licences : navigation complète, aucune duplication, total serveur cohérent.
- [ ] Statuts INACTIVE/UNPAID et codes inconnus correctement représentés ; contrat et facturation distincts.
- [ ] Absence confirmée, 403, erreur réseau et 404 technique distingués ; actualisation et changements de contexte sans données obsolètes.
- [ ] Accès personnel/équipe/RH testé côté serveur, y compris accès hors périmètre.
- [ ] Accès individuel inconnu jamais présenté comme autorisé ; dates cohérentes avec fuseau métier.
- [ ] Si vue d’usage retenue : période, complétude et caractère estimatif explicites ; aucune facture déduite localement.

Réalisations : aucune correction ni exécution. Reste : valider les solutions, vérifier les contrats d’absence et droits, traiter D01/D12/D13, puis implémenter et recetter après autorisation.

### 4.3 F04 — Renouvellement (audit statique du 30 novembre 2026)

Attendu : aperçu PREPAID, choix durée/sièges, estimation, préparation autorisée, reprise, paiement et confirmation de couverture. Le panneau existe ; `preparationEnabled = false` et le handler `setting.vue` est volontairement inactif. Ne pas lever ces protections avant D01. Le paiement électronique reste dépendant de D05.

Sources : `packages/cloud/src/views/components/license/LicenseRenewalPanel.vue`, `views/setting.vue`, `stores/licenseStore.ts` ; route BFF `packages/backend/src/routes/license.route.ts` ; guide §6.4–6.5. Le store possède déjà un séquencement des réponses d’aperçu : le conserver.

| ID | Constat / preuve | Correctif attendu | Priorité | Statut |
|---|---|---|---|---|
| F04.1 | selectionInitialized non réinitialisé ; saisie invalide ne déclenche pas de nouvel aperçu ; canConfirm ne vérifie pas la concordance des choix ni previewLoading | Réinitialiser par contexte, valider les bornes et durées, bloquer confirmation si aperçu obsolète ou en cours ; conserver séquencement | Haute | Constaté |
| F04.2 | Sous-total USD, taxes locales ; formatInteger(null) donne 0 ; hasFinalTotal ne vérifie pas la validité numérique | Montants locaux serveur, données absentes distinctes de zéro, validation du TTC ; aucun recalcul | Haute | Constaté |
| F04.3 | Échéance et période de référence non présentées ; suggestion provisoire déjà signalée | Exposer échéance, référence et complétude selon contrat ; dates F02.1/F02.6 | Moyenne | À compléter |
| F04.4 | getRenewalIdempotencyKey ne compare que licence et moyen ; clé en mémoire | Lier intention à contexte, période, durée, sièges et moyen ; reprise sans nouvelle clé après timeout ambigu | Haute | Constaté |
| F04.5 | canConfirm vérifie une sélection non vide, pas selectedMethod ; catalogue compatible devise ne prouve pas capacité de paiement | Vérifier moyen réellement sélectionné et capacité serveur ; distinguer préparation et paiement ; D05 | Haute | Constaté / dépendance |
| F04.6 | preparationEnabled=false ; handler parent inactif ; BFF relaie req.body et ne monte pas directement authenticateUser | Maintenir blocage ; vérifier protections globales, habilitations et auteur serveur D01 ; après validation, raccorder préparation et montant définitif | Haute | Bloqué |
| F04.7 | prepared dépend du résultat en mémoire ; pas de reprise durable ni paiement électronique raccordé | Relire état financier, retrouver facture existante, confirmer TTC définitif et suivre paiement sans détourner onboarding ; D05/D14 | Haute | Bloqué |

Critères de recette ultérieure :
- [ ] Choix invalides, changement de licence, réponses hors ordre et actualisation ne permettent pas de confirmer un aperçu obsolète.
- [ ] TTC, devise, échéance et période correspondent aux données serveur ; valeurs absentes non assimilées à zéro.
- [ ] Moyen sélectionné compatible et réellement disponible ; écriture interdite sans habilitation serveur.
- [ ] Même intention rejouée sans duplication ; modification des choix et timeout traités sans création aveugle.
- [ ] Facture préparée retrouvée après rechargement ; montant définitif accepté avant débit ; règlement et couverture confirmés par serveur.

Réalisations : aucune correction ni recette. Reste : valider les solutions et traiter les dépendances avant activation des écritures.

### 4.4 F05 — Factures, paiements et régularisations (audit statique du 30 novembre 2026)

Sources relues dans `toke.zip` : `packages/cloud/src/views/components/license/LicensePaymentsOverview.vue`, `views/setting.vue`, `service/LicenseService.ts`, `packages/backend/src/routes/license.route.ts`, `packages/api/src/master/database/base_model/db.tenant-license-status.ts` et `db.license-records.ts`.

Attendu : consultation fiable des factures, paiements, soldes, avenants et historique ; paiement des dettes selon les capacités autorisées. Existant : tableau consultatif des transactions de cycles de la licence principale. Préserver l’absence de recalcul et de total global artificiel, ainsi que la prudence sur les listes vides.

| ID | Constat / preuve | Correctif attendu | Priorité | État |
|---|---|---|---|---|
| F05.1 | setting.vue transmet primaryLicense.payments uniquement | Définir le périmètre financier organisationnel ; F02.4/D11/D15 | Haute | À décider / dépendance backend |
| F05.2 | transaction_status prioritaire sur billing_status ; cycle affiché secondairement | Séparer état de facture/cycle et transaction ; ne pas assimiler confirmation et règlement intégral | Haute | À corriger |
| F05.3 | GUID transaction affiché ; formatMoney retourne la valeur brute invalide ; formatDate sans fuseau explicite | Masquer GUID, traiter valeurs invalides et mutualiser formatage F02.6/F04.2 | Moyenne | À corriger |
| F05.4 | Projection Master limitée à source_type=CYCLE ; aucun appel frontend au solde cash | Exposer et consulter avenants et soldes autorisés, sans émettre de dette ni confirmer du cash côté customer ; D04/D15 | Haute | Bloqué |
| F05.5 | Aucun parcours de paiement de facture dans le composant ; service frontend sans initiation générale | Raccorder paiement et reprise après sécurisation du backend ; D01/D05/D14 | Haute | Bloqué |
| F05.6 | Route events présente au BFF mais non consommée ; requête Master sans xa_license_event | Définir une projection métier sûre et historique paginé, sans payloads techniques ; D06 | Moyenne | Dépendance backend |
| F05.7 | Tableau à sept colonnes avec scroll horizontal, sans filtres ni détail de facture | Simplifier la présentation, prévoir filtres et détails selon données disponibles ; téléchargement de pièces à valider | Moyenne | À décider / compléter |

#### Critères de recette ultérieure

- Une transaction confirmée avec solde restant ne rend pas la facture payée.
- Montants absents ou invalides non assimilés à zéro ; devises et dates cohérentes ; aucun GUID technique affiché.
- Aucun double comptage ; liste vide ou partielle non assimilée à absence de dette.
- Avenants et factures de cycles distingués ; accès limité au périmètre autorisé.
- Paiement repris sans duplication après interruption ; aucune confirmation cash par le customer.
- Historique métier paginé et sans snapshots internes ; consultation mobile utilisable.

Réalisations : audit et documentation uniquement. Aucun correctif exécuté ; aucun test d’exécution. Les filtres, pièces téléchargeables et la portée du relevé financier restent à valider.

### 4.5 F06 — Expérience utilisateur et cohérence globale (audit statique du 30 novembre 2026)

Sources relues dans `toke.zip`, sous `packages/cloud/src/` : `router.ts` (routes et garde active), `views/setting.vue` (onglet access, rôles, activeTab), `views/components/license/{LicensePaymentsOverview,OrganizationEmployeeLicenses,LicenseRenewalPanel,TeamEmployeeLicenseDrawer}.vue`.

Attendu : navigation claire, synthèse prioritaire, restrictions compréhensibles, consultation mobile et accessibilité. Existant : onglet Ma licence regroupant les sections personnelles et organisationnelles, grilles responsives, états de chargement et attributs ARIA partiels. Préserver les protections et composants existants.

| ID | Constat / preuve | Correctif attendu | Priorité | État |
|---|---|---|---|---|
| F06.1 | setting.vue : onglet access regroupe licence personnelle, organisation, paiements, renouvellement et collaborateurs | Distinguer espace personnel et gestion organisationnelle ; sections et routes à valider | Haute | À décider |
| F06.2 | Synthèse de statut dans setting.vue, sans espace consolidé des actions financières | Prioriser alertes et actions autorisées, détails secondaires ; états serveur uniquement ; F02/F05 | Haute | À compléter / dépendance |
| F06.3 | router.ts : garde active vérifie session et contexte délégué, sans décision de licence explicite | Traiter restrictions serveur distinctement des erreurs de session/réseau ; préserver accès aux actions de régularisation autorisées ; D08/B08 | Haute | Dépendance backend |
| F06.4 | Fonctions formatDate/formatMoney et statuts réparties entre composants | Mutualiser formatage, badges, erreurs et confirmations sans nouvelle bibliothèque ; F02.3/F02.6/F03.3/F04.2/F05.3 | Moyenne | À corriger |
| F06.5 | Deux tableaux overflow-x-auto ; grilles responsives existantes | Adapter les informations prioritaires et détails mobiles ; F05.7 | Moyenne | À compléter / recette |
| F06.6 | aria-live et aria-modal présents par endroits ; aside du drawer sans rôle de dialogue explicite | Vérifier et corriger focus, clavier, fermeture, annonces et contrastes ; ne pas dépendre de la couleur | Moyenne | À corriger / recette |
| F06.7 | activeTab initialisé à account, sélection locale non synchronisée avec URL | Accès direct et reprise de section après actualisation ; stratégie de navigation à valider | Moyenne | À corriger |

Critères de recette ultérieure :
- [ ] Un collaborateur et un responsable habilité trouvent leurs informations sans confusion ni fuite financière ; autorisations serveur vérifiées séparément.
- [ ] Alertes et actions correspondent aux états serveur ; session expirée, restriction et erreur technique distinguées ; aucune boucle de redirection.
- [ ] Accès aux opérations de régularisation autorisées maintenu selon politique B08 validée.
- [ ] Statuts, dates, devises et erreurs cohérents dans tous les écrans ; absence de données distincte d'une erreur.
- [ ] Vérification visuelle à 390, 768 et 1440 px (largeurs proposées) ; clavier, focus, fermeture et annonces des dialogues vérifiés.
- [ ] Lien direct et actualisation conservent la section de consultation autorisée.

Réalisations : audit statique et documentation uniquement. Aucun rendu navigateur ni test d'accessibilité effectué. Organisation des espaces, routes et présentation des alertes proposées, non validées. F06.4 et F06.5 recouvrent des correctifs précédents : consolider en F07 pour éviter les doublons d'implémentation. Aucun nouveau point backend distinct ; D08 et dépendances existantes réutilisés.

### 4.6 F07 — Consolidation frontend (30 novembre 2026)

Consolidation du registre existant, sans nouvel audit du code. Les 40 identifiants restent inchangés ; chaque point a un lot principal unique. Les lots sont des unités de planification, pas des missions Codex autorisées.

| Lot | Périmètre | Points sources | Conditions / dépendances | État |
|---|---|---|---|---|
| L01 | Souscription | F01.1, F01.2, F01.3, F01.4, F01.5 | D03/D09 : vérifier contrats de reprise et règlement | Planifié, non lancé |
| L02 | Contrats et composants communs | F02.1, F02.3, F02.6, F03.3, F04.2, F05.3, F06.4 | Vérifier fuseau et champs disponibles | Planifié, non lancé |
| L03 | Consultation et fiabilité | F02.2, F02.5, F03.1, F03.4 | Identité et sémantique 404 à confirmer ; D12 si projection nécessaire | Planifié, non lancé |
| L04 | Renouvellement existant | F04.1, F04.3, F04.4, F04.5 | D05 pour capacité de paiement ; préparation désactivée | Planifié, non lancé |
| L05 | Consultation financière et qualité UI | F05.2, F05.7, F06.5, F06.6, F06.7 | Limiter aux données existantes ; navigation à valider | Planifié, non lancé |
| L06 | Licence applicable et collaborateurs | F02.4, F02.7, F03.2, F03.5, F03.6, F03.7 | D01/D11/D12/D13 | Planifié, non lancé |
| L07 | Renouvellement opérationnel | F04.6, F04.7 | D01/D05/D14 | Planifié, non lancé |
| L08 | Gestion financière complète | F05.1, F05.4, F05.5, F05.6 | D01/D04/D05/D06/D14/D15 | Planifié, non lancé |
| L09 | Espace de gestion et restrictions | F06.1, F06.2, F06.3 | D08 et projections L06/L08 ; organisation à valider | Planifié, non lancé |

**Ordre proposé :** L01 → L02 → L03 → L04 → L05, uniquement pour les sous-tâches réalisables avec les contrats existants. L02 précède les consommateurs de ses fonctions communes. Les choix d'organisation L09 peuvent être validés avant L05 ; les restrictions effectives attendent B08. Après révision métier et sécurisation backend, L06 puis L07/L08 selon disponibilité des contrats, puis finalisation L09. Les 25 points L01–L05 ne sont pas tous indépendants du backend ; scinder les sous-tâches bloquées sans perdre leur identifiant. Les 15 points L06–L09 sont différés ou à décider.

**Recette minimale à prévoir (non exécutée)**

| Contrôle | Lots | Critère de sortie |
|---|---|---|
| Souscription et réseau | L01 | Rechargement, timeout ambigu, liste indisponible, reprise sans double initiation, distinction règlement/activation |
| Contrats et affichage | L02/L03 | Périodes réelles, zéro distinct de null, statuts exacts, fuseau, absence vs erreur, réponses obsolètes ignorées |
| Renouvellement | L04/L07 | Estimation concordante, clé par intention, moyen valide ; préparation bloquée avant habilitations ; reprise de facture sans doublon après raccordement |
| Finance | L05/L08 | Facture distincte de transaction, solde serveur, paiements partiels et avenants après raccordement, aucun total inventé |
| Habilitations | L06/L09 | Tests serveur positifs et négatifs par acteur, tenant et équipe ; pagination complète ; accès autorisé à la régularisation |
| UX | L05/L09 | 390/768/1440 px, clavier/focus, lien direct, erreurs et restrictions distinctes |

Pour chaque lot : vérifier la version locale et les constats, valider les choix ouverts, implémenter uniquement le périmètre autorisé, exécuter les contrôles ciblés, consigner fichiers et résultats, puis mettre à jour chaque ID source. Une recette globale reste nécessaire après raccordement backend ; aucun paiement réel ni déploiement sans accord explicite.

**Bilan :** 40/40 points affectés une seule fois (contrôle automatique des identifiants), 15 dépendances conservées, 0 correctif réalisé, 0 recette exécutée, 0 mission Codex lancée. Les neuf lots et leur ordre sont proposés, non validés. La phase suivante est B01 : établir les règles métier et le cycle de vie avant de modifier le backend.

## 5. Backend — registre provisoire des dépendances

Les points suivants proviennent du guide du 22 octobre 2026 (§10), et doivent être revalidés sur la version actuelle avant toute implémentation. La logique métier sera revue avec l'utilisateur après la phase frontend.

| ID | Point à revoir | Mission indicative | État |
|---|---|---|---|
| D01 | Authentification et habilitations réelles BFF | B02 | À confirmer |
| D02 | Tranche initiale et conversion en sièges | B01/B03 | À décider |
| D03 | Reprise de souscription annulée ou abandonnée | B03 | À confirmer |
| D04 | Liste, solde, échéance des avenants et statut global | B06 | À confirmer |
| D05 | Paiement électronique renouvellements et avenants | B05/B07 | À confirmer |
| D06 | Historique xa_license_event et projection publique | B09 | À confirmer |
| D07 | Nettoyage des IDs SQL et cohérence des contrats | B09 | À confirmer |
| D08 | Lot 42.6 V3 et recette des restrictions | B08 | À confirmer |
| D09 | Type de paiement transmis à paymentInstructions() | B03 | À confirmer |
| D10 | TTC analytique si destiné à devenir payable | B04/B06 | À décider |
| D11 | Type commercial absent de la projection globale et identification de la licence applicable | B01/B09 | À décider / confirmer |

| D12 | Pagination des licences individuelles non relayée par le BFF ; projection identité à vérifier | B09 | Constaté / à confirmer |
| D13 | Décision d’accès individuelle et présentation de l’usage observé selon règles métier | B01/B04/B08 | À décider |

| D14 | Reprise durable du renouvellement préparé, identification de la facture et confirmation du montant définitif | B05/B07 | À confirmer / décider |

| D15 | Projection financière consolidée organisationnelle, distinction facture/transaction et couverture des cycles et avenants | B06/B07/B09 | À décider / confirmer |

Découpage backend provisoire : B01 cycle de vie et règles métier ; B02 sécurité ; B03 souscription/activation ; B04 activité/capacité ; B05 renouvellement ; B06 avenants ; B07 paiements/rapprochement ; B08 restrictions/grâce ; B09 historique/recette.

## 6. Journal des décisions et évolutions

| Date | Référence | Événement | Résultat |
|---|---|---|---|
| 2026-11-30 | Organisation | Frontend d'abord, backend ensuite ; différer Codex | Retenu par l'utilisateur |
| 2026-11-30 | F01 | Audit initial et vérification directe des cinq constats dans l'archive | Correctifs recensés, non exécutés |
| 2026-11-30 | v0.1 | Création du registre cumulatif | Document initial |
| 2026-11-30 | F02 / v0.2 | Audit statique frontend et comparaison directe Master/BFF | 7 points recensés, aucun correctif exécuté ; D11 ajouté |

| 2026-11-30 | F03 / v0.3 | Audit statique des trois espaces et du relais BFF | 7 points recensés ; D12/D13 ajoutés ; aucune correction |

| 2026-11-30 | F04 / v0.4 | Audit statique du renouvellement | 7 points recensés ; D14 ajouté ; aucune correction |

| 2026-11-30 | F05 / v0.5 | Audit statique facturation, relais BFF et projections Master | 7 points recensés ; D15 ajouté ; aucune correction |

| 2026-11-30 | F06 / v0.6 | Audit statique navigation, composants et expérience utilisateur | 7 points recensés ; aucune correction ; recette visuelle restante |

| 2026-11-30 | F07 / v0.7 | Consolidation documentaire des 40 points en neuf lots | Aucun correctif ni recette ; ordre proposé à valider |

### Fiche à compléter lors de chaque intervention

- ID / date / version du code :
- Attendu et décision validée :
- Correctif réalisé et fichiers modifiés :
- Vérifications et résultats :
- Limites, dépendances et reste à faire :
- Nouveau statut :

## 7. Sources et limites

- `toke.zip` : sources frontend archivées ; vérification directe ciblée de S, P et A pour les cinq constats F01.
- `TOKE_INTEGRATION_CUSTOMER_LICENCES_CONSOLIDEE.md` : contrats et limites historiques, notamment sections 3–10.
- Audit initial de la conversation : couverture générale F01, non équivalente à une recette.
- Capture Codex : quota hebdomadaire restant 9 %, motif du report des interventions.

La correspondance archive/version locale/production n'est pas établie. Aucun build, test d'exécution, paiement, déploiement ou changement du code n'a été réalisé dans cette reprise. Les priorités et solutions techniques proposées restent à valider. Prochaine étape : B01, revue du cycle de vie et des règles métier, sans lancer Codex.
