# Abonnement annuel d’une organisation · 1.8.0

## Parcours administrateur

1. Dans **Espaces organisation**, sélectionner la bonne entreprise puis ouvrir **Forfait annuel et factures**. L’accès financier est réservé aux administrateurs de cette organisation. Un gestionnaire voit les soldes et les demandes.
2. Enregistrer des coordonnées fictives de facturation. La raison sociale, l’adresse, le contact financier et le numéro de TVA intracommunautaire éventuel sont attachés au client Stripe de la personne morale. La correction d’un identifiant fiscal déjà enregistré passe par le support.
3. Choisir un palier. Relire le nombre de partenaires actifs, les contrôles par an, les modules, le montant annuel, la devise, les taxes, la somme à régler et le renouvellement. Le récapitulatif expire après cinq minutes. Toute variation détectée lors de la confirmation exige une nouvelle lecture.
4. Confirmer pour ouvrir la page de paiement hébergée par Stripe **en mode test**. Après retour, Clair sélectionne l’organisation concernée et relit son abonnement. Si la confirmation tarde, utiliser **Actualiser le statut** ou reprendre la session en cours. Aucun droit ne dépend du seul lien de retour.
5. Le même volet affiche les douze dernières factures et permet de suspendre le renouvellement à l’échéance ou de le réactiver. Un changement de palier nécessite un nouvel accord sur le prorata. Une hausse en attente de règlement ne débloque aucune unité supplémentaire.

## Configuration de test

La valeur par défaut de `STRIPE_ORGANIZATION_PLANS` est `[]`. Le parcours sur devis et les comptes gratuits restent disponibles. Les forfaits organisation exigent `BILLING_MODE=stripe`, la configuration Stripe de test de [Clair](BILLING.md) et un tarif annuel distinct par palier. Les clés réelles sont refusées pour ces forfaits, même si les paiements individuels sont explicitement autorisés en production.

Dans le même environnement Stripe de test, préparer des prix récurrents, par unité fixe, une fois par an. Définir la variable sur une ligne JSON. Exemple pour **l’hypothèse commerciale Redevances** du pilote, à adapter après validation du devis et des taxes.

```dotenv
STRIPE_ORGANIZATION_PLANS=[{"name":"Redevances","price":"price_A_REMPLACER","taxRate":"txr_A_REMPLACER","seats":10,"units":40,"modules":["royalties"]}]
```

| Champ | Effet |
| --- | --- |
| `name` et `price` | Nom affiché et identifiant Stripe de test unique. Le serveur lit le montant et la devise chez Stripe. |
| `taxRate` | Identifiant du taux Stripe de test applicable à la ligne. Utiliser explicitement `null` pour un essai sans taux ajouté. Clair ne détermine pas le régime fiscal d’une entreprise. |
| `seats` | Nombre d’entreprises partenaires actives distinctes sur la période. Réutiliser la même référence stable, par exemple le SIREN, pour plusieurs contacts. |
| `units` | Contrôles vérifiés inclus par période annuelle. |
| `modules` | Une ou deux valeurs parmi `royalties` et `vat`. |

Ajouter un objet par palier. Un nouvel accord est nécessaire pour changer les limites déjà souscrites. Les 4 800 € HT annuels envisagés, la mise en service à 1 500 € HT et le pilote à 2 000 € HT restent des hypothèses commerciales. Le logiciel applique uniquement le prix récurrent et le taux configurés. La mise en service et la déduction éventuelle du pilote relèvent du devis séparé.

## Droits et décompte

- Le premier abonnement actif avec facture payée prend le relais du pilote à sa date d’effet. Aucun retour automatique au pilote après un impayé ou une résiliation. Une demande déjà provisionnée conserve son ancienne période, son échéance et sa fenêtre de vérification.
- Le serveur contrôle les droits à l’envoi. Une organisation abonnée peut ainsi demander la vérification d’un trimestre passé. Chaque envoi réserve une unité et une place si la référence partenaire est nouvelle. Annulation et expiration avant vérification libèrent la réservation. Seule la première vérification réussie consomme une unité.
- Un changement en cours d’année conserve les réservations et les consommations. En cas de réduction sous la consommation existante, le disponible reste à zéro. Un renouvellement payé crée une nouvelle période. Son début est inclus et sa fin exclue, à la milliseconde près.
- Les invités ne paient rien. Les unités, factures et identifiants Stripe du compte personnel restent indépendants. Les preuves, originaux, clés de signature, invitations, références de contrat et adresses des répondants restent hors de Stripe.

## Synchronisation et reprise

Configurer les événements signés vers `/api/billing/webhook`. En développement local, utiliser le secret fourni par le relais de test.

```powershell
stripe listen --forward-to http://localhost:3000/api/billing/webhook
```

Clair traite les événements `checkout.session.completed`, `checkout.session.expired`, `invoice.paid`, `invoice.payment_failed` et `customer.subscription.{created,updated,deleted,pending_update_applied,pending_update_expired}`. Le serveur vérifie la signature sur le corps brut puis relit les abonnements du client. L’ordre de livraison et les doublons ne fixent jamais le solde. Un verrou SQLite par organisation sérialise les écritures. En cas de réponse interrompue, reprendre la confirmation avec la même clé d’idempotence. Au-delà de 23 heures d’incertitude, vérifier la session avec le support avant toute nouvelle tentative.

Le schéma SQLite 7 conserve toutes les tables historiques. `organization_billing` sépare les clients et l’état de synchronisation. `organization_agreements` enregistre l’acteur, la date et les conditions acceptées. `organization_cycles` relie chaque abonnement et date de début à une seule période du registre existant. Sauvegarder la base avant migration et tester la restauration.

Consulter les guides Stripe sur [Checkout](https://docs.stripe.com/api/checkout/sessions/create), [prévisualisation des factures](https://docs.stripe.com/api/invoices/create_preview), [changements de palier avec paiement en attente](https://docs.stripe.com/billing/subscriptions/pending-updates) et [ordre des événements](https://docs.stripe.com/webhooks#event-ordering).

## Recette

Les tests reproductibles utilisent SQLite, des données fictives, des signatures webhook produites avec le SDK et des réponses Stripe simulées.

```powershell
npm test -- tests/server/organization-billing.test.mjs tests/src/features/billing/OrganizationBilling.test.jsx
npm run build
npm run test:e2e:built -- tests/organizations.spec.mjs
```

Pour la recette avec un tarif annuel Stripe de test configuré, inviter un partenaire pendant le pilote, ouvrir deux sessions administrateur puis confirmer une seule offre. Vérifier la réutilisation de la session, le retour dans le bon espace, une seule facture et une seule période. Remettre ensuite la demande initiale. Vérifier le débit sur le pilote et le solde annuel intact. Rejouer les événements puis tester un changement de palier, un règlement refusé, une réduction et un renouvellement. Contrôler que les droits personnels et ceux d’un second espace restent identiques. Un aperçu de facture sans paiement ne suffit pas à valider cette recette.
