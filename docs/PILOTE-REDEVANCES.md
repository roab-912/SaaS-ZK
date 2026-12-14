# Pilote de redevances financé · 1.6.0

## Ouvrir les deux espaces sur la même installation

1. Créez un compte gestionnaire par client. Dans **Espaces organisation**, créez une organisation par commanditaire. Communiquez son identifiant à l’opérateur Clair.
2. L’opérateur provisionne un devis distinct par espace avec quatre contrôles, trois partenaires et le module Redevances. La période du devis doit couvrir la période à contrôler et la date d’envoi. L’administrateur du client active le devis.
3. Pour la variante signée, approuvez la clé publique de démonstration dans le registre Clair, puis la source dans l’organisation. Utilisez une clé de test dédiée. Le fabricant ou son logiciel garde la clé privée. La signature atteste l’origine du lot. L’exhaustivité des ventes reste sous la responsabilité de la source.
4. Préparez un brouillon avec le contact invité, le contrat, la référence vendeur, le taux et la période. Vérifiez le récapitulatif puis confirmez l’envoi. Transmettez manuellement le lien à l’adresse invitée.
5. Le fabricant accepte avec un compte gratuit et suit le [guide des pièces](REDEVANCES.md). Il peut corriger son lot et recalculer avant la remise. La vérification locale précède l’aperçu. **Transmettre gratuitement** envoie uniquement la preuve publique et la référence du dossier. Les lignes, le masque et la clé privée restent locaux.
6. Dans **Mes demandes**, filtrez par partenaire ou par état **À vérifier**. Le gestionnaire choisit **Vérifier le résultat · 1 contrôle**. Relisez le rapport, demandez une précision ou acceptez le montant. En cas de signature, rapprochez l’identifiant d’entreprise du partenaire contractuel. Pour partager, téléchargez uniquement la preuve publique. Le destinataire l’ouvre dans **Vérifier une preuve**, sans compte.

## Cas de recette

| Espace | Contrat et référence | Assiette nette | Taux | Montant | Provenance            |
| ------ | -------------------- | -------------: | ---: | ------: | --------------------- |
| A      | A-1, SKU-A           |       10 000 € |  3 % |   300 € | Source de test signée |
| B      | B-1, SKU-C           |       10 000 € |  2 % |   200 € | Déclaration           |

Utilisez 12 000 € de ventes et 2 000 € d’avoirs sur la référence retenue, avec une autre référence exclue du calcul. Rejouez aussi A sur un espace de test neuf en mode déclaré. Le résultat indique « Calcul vérifié sur les données déclarées ». Une demande exigeant une signature refuse un lot déclaré. Une clé remplacée ou révoquée impose une nouvelle vérification de la confiance. Une déclaration ne remplace jamais une signature en échec.

| Étape par espace                                                   | Disponibles | Réservés | Consommés |
| ------------------------------------------------------------------ | ----------: | -------: | --------: |
| Brouillon                                                          |           4 |        0 |         0 |
| Envoi, calcul et remise                                            |           3 |        1 |         0 |
| Première vérification réussie                                      |           3 |        0 |         1 |
| Relecture, clarification, décision et vérification libre           |           3 |        0 |         1 |
| Annulation ou expiration avant vérification, à partir de la remise |           4 |        0 |         0 |

## Délais, historique et reprise

La remise est possible jusqu’à la fin du jour prévu en UTC. Le reçu de remise ouvre 30 jours de vérification à compter de son horodatage, sur le devis d’origine. Ce délai pilote reste à confirmer avec le client. Le serveur vérifie la preuve sur un circuit recompilé par Clair, les données publiques, la source convenue et le contexte figé. Il répète ces contrôles lors de la vérification payante. Après le calcul, une transaction SQLite contrôle encore les droits, l’état, la clé approuvée et le délai, puis écrit le débit et le rapport ensemble.

Une coupure permet de renvoyer la même preuve ou de redemander la vérification du même dossier. Le serveur restitue le reçu existant. Une révocation ultérieure conserve l’observation historique. Une vérification libre interroge le registre courant. Le reçu de remise atteste la transmission, le reçu de vérification atteste la consommation et la décision du gestionnaire reste distincte.

Pour corriger le lot, la période ou le contrat après remise, utilisez **Préparer une nouvelle demande liée**. Le brouillon conserve le lien historique et demande confirmation à l’envoi. Si l’ancien dossier attend encore sa vérification, annulez-le pour libérer sa réservation. Les montants déjà vérifiés restent archivés.

## Exploitation et mesure

Sauvegardez la base et vérifiez sa restauration avant le déploiement. La migration SQLite 6 ajoute `verify_until` et `previous_request` à `control_requests`, ainsi que `control_deliveries` et `control_reviews`. Les preuves personnelles restent séparées. La file de vérification exécute une opération à la fois par instance, avec six opérations au maximum en cours ou en attente. En cas de saturation, réessayez.

Lancez `npm test -- tests/funded-pilot.test.mjs`, puis `npm run build` et `npm run test:e2e:built -- tests/organizations.spec.mjs`. Le parcours Chromium isolé a pris 14 secondes sur le poste Windows de recette. Une mesure locale en mémoire, du provisionnement à la création du lien via le dépôt de données, a pris 2,8 ms pour A et 0,7 ms pour B. Ces mesures techniques excluent le travail humain et la connexion à une source client.

Pour le pilote commercial, tester sur devis l’hypothèse de 2 000 € HT par trimestre pour une source déjà compatible et un à trois licenciés. Relever pour chaque client les dates de début et de premier résultat, les minutes de configuration par Clair, le temps du gestionnaire, le temps de préparation du fabricant, les reprises et l’accord sur le délai de 30 jours. Aucun tarif automatique ni paiement par carte n’est déclenché par cette version.
