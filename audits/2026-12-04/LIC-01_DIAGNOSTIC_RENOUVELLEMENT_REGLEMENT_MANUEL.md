# LIC-01 — Vérification du renouvellement et du règlement manuel

## Parcours exploitable

Pour une licence prépayée, le parcours prévu est `preview` → `prepare` → réception réelle du montant → `cash-payments/:transactionGuid/confirm` → relecture de l’état de licence. `prepare` crée un cycle et une transaction en attente, sans prélèvement. La confirmation comptant accepte le montant exact de la transaction et déclenche, dans une transaction DB, la preuve de règlement, la mise à jour du cycle et la création du droit de capacité. L’état d’accès doit ensuite être relu côté serveur.

`cash-installments/:transactionGuid/record` ne constitue pas une variante générale du règlement comptant. Le code le limite à des cycles mensuels couverts par une politique mensuelle et une transition commerciale correspondante.

## Endpoints

| Endpoint | Conditions / comportement |
|---|---|
| `GET /license-renewals/:licenseGuid/preview` | Durée 1, 3, 6 ou 12 mois. Vérifie statut, dates, période courante et capacité minimale. Calcule les montants avec les règles serveur. La capacité suggérée peut être provisoire si aucune période de référence n’est clôturée. |
| `POST /license-renewals/:licenseGuid/prepare` | Requiert `actor_user_guid`, `idempotency_key`, `payment_method_guid`, `billing_cycle_months`, `requested_seats`. Vérifie chevauchements, cycle de base, devise, méthode active, taxes/conversion et limites. Rejeu identique accepté, paramètres différents sous la même clé refusés. Crée une transaction `PENDING`. |
| `POST /cash-payments/:transactionGuid/confirm` | Règlement comptant intégral uniquement. Montant/devise doivent correspondre exactement à la transaction et à la dette, méthode active de type `CASH`. Protège le double règlement et accepte le rejeu strictement identique. Écrit reçu, statuts et grant atomiquement. |
| `POST /cash-installments/:transactionGuid/record` | Réservé aux mensualités admissibles après transition commerciale. Versement positif, devise du cycle, plafond au solde restant. La dernière échéance clôture le cycle et crée le grant. Idempotence stricte par clé. |
| `GET /cash-installments/:transactionGuid/balance` | Retourne le solde de la vue serveur et son état `UNPAID`, `PARTIALLY_PAID` ou `PAID`. Le relais BFF vérifie l’appartenance à la licence du tenant connecté. |
| `PUT /global-license/:guid` | Route administrative de modification de champs de licence. Ne crée ni transaction, ni reçu, ni cycle, ni grant. À exclure du parcours normal d’encaissement/renouvellement. |

## Anomalies et limites

- **Autorisation opérateur et traçabilité** : l’API Master est protégée par l’authentification/signature de client serveur. Les routes `cash confirm`, `cash installment` et `PUT global-license` n’ajoutent pas de vérification de rôle/session humaine ni `requirePermission`. `actor_user_guid` est fourni dans le corps et sert de donnée d’audit, sans être authentifié comme identité réelle. La préparation BFF vérifie la session et le périmètre tenant, mais transmet le corps tel quel, y compris l’acteur. Une couche de confiance doit autoriser l’opérateur et fixer son identité côté serveur avant usage par l’équipe.
- **PUT administratif** : permet de modifier directement le tenant associé, les dates, le statut, le prix et le minimum contractuel. Ces modifications ne sont pas liées à une preuve financière ni à une création de cycle/grant. `total_seats_purchased` est accepté par le schéma mais son setter est commenté et la route l’ignore. Les changements peuvent désynchroniser licence et grand livre financier.
- **Erreurs de preview/prepare** : les classes `Renewal` transforment toutes les erreurs internes en erreurs de validation. Une panne DB peut ainsi apparaître comme réponse 400 au lieu d’une erreur serveur.
- **Reprise après réponse perdue à prepare** : le rejeu nécessite de conserver la même clé et les mêmes paramètres. Les endpoints examinés n’exposent pas de recherche directe par clé d’idempotence. Avant toute nouvelle clé, retrouver la transaction via le statut/licence ou une consultation financière existante.
- **Cash installments** : la fonction d’usage est bien plus étroite que le renouvellement prépayé standard. Ne pas l’utiliser sans satisfaire les gardes de politique mensuelle et transition.
- **Données collaborateurs** : les paiements couvrent la capacité de la licence globale via `xa_paid_seat_grant`. Les affectations/activations de sièges collaborateurs sont des mécanismes séparés. Cela évite une transaction financière par collaborateur, mais exige que le nombre de sièges du cycle corresponde à la capacité effectivement vendue.

## Exemples de requêtes

Les valeurs sont illustratives. Les réponses sont des projections des structures retournées par le code. Les endpoints Master exigent l’authentification/signature serveur configurée.

### Aperçu

```http
GET /license-renewals/123456/preview?billing_cycle_months=12&requested_seats=8
```

Réponse `200`, enveloppe `success/data`, avec notamment `period_start`, `period_end`, `payment_due_date`, `reference_period_start/end`, `reference_period_closed`, `data_completeness`, `suggested_seats_provisional`, `minimum_seats`, `billed_seats`, `subtotal_local`, `tax_amount_local`, `total_amount_local`, `billing_currency_code`, `tax_rules_applied` et `warning`.

### Préparer

```http
POST /license-renewals/123456/prepare
Content-Type: application/json
```

```json
{
  "actor_user_guid": "operator-guid",
  "idempotency_key": "renewal-123456-2027",
  "payment_method_guid": 123457,
  "billing_cycle_months": 12,
  "requested_seats": 8
}
```

La réponse `data` contient les GUID du cycle et de transaction, la période, échéance, capacité, devise et montants, ainsi que `replayed` et `financial_status`.

### Confirmer un règlement comptant intégral

```http
POST /cash-payments/234567/confirm
Content-Type: application/json
```

```json
{
  "actor_user_guid": "operator-guid",
  "amount_local": "75000.00",
  "currency_code": "XAF",
  "receipt_reference": "RECU-CLIENT-001",
  "idempotency_key": "cash-234567-001",
  "received_at": "2026-12-04T10:30:00Z"
}
```

Réponse `data` : `{ "receiptId": 1, "replayed": false, "accessAction": "ACTIVE" }`. `accessAction` peut aussi être planifiée ou exiger une revue manuelle. La valeur ne remplace pas la relecture de l’état d’accès serveur.

### Enregistrer un versement admissible

```http
POST /cash-installments/234567/record
Content-Type: application/json
```

```json
{
  "actor_user_guid": "operator-guid",
  "amount_local": "25000.00",
  "currency_code": "XAF",
  "received_at": "2026-12-04T10:30:00Z",
  "receipt_reference": "RECU-CLIENT-002",
  "idempotency_key": "installment-234567-001"
}
```

Réponse `data` : `receipt_id`, `replayed`, `amount_due_local`, `received_local`, `outstanding_local`, `currency`, `billing_state` et `access_action`.

### Lire le solde

```http
GET /cash-installments/234567/balance
```

Réponse `data` : projections financières de la vue `xa_payment_balance`, plus `billing_state` calculé à partir des montants de cette vue.

## Vérifications

**Lecture du code** : routes Master/BFF, calcul preview, préparation, confirmation, versements, balance, modification globale et attribution de sièges examinés.

**Exécution** : aucun appel financier ni test DB n’a été fait. Les scripts ciblés existants n’ont pas pu s’exécuter dans cet environnement : certains référencent d’anciens chemins `packages/api/master/...`; les autres échouent sous Node 20.18 car `node:module.stripTypeScriptTypes` est indisponible. Aucun changement de données, migration ou déploiement.
