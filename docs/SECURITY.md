# Sécurité du MVP

## Périmètre de la recette 2.0

Les [contrôles réseau et de confidentialité](recette-2.0/README.md) portent sur des données synthétiques, des corps JSON, des journaux applicatifs et les appels au client Stripe simulé. Ils ne constituent pas un audit indépendant de l’infrastructure. Les preuves publiques exposent des totaux et peuvent renseigner sur un petit lot. Les liens d’invitation, originaux, clés de signature et sauvegardes restent confidentiels.

Le [guide de reprise](recette-2.0/EXPLOITATION.md) décrit le contrôle de l’intégrité SQLite et la restauration dans un répertoire neuf. Restreindre les copies au même niveau que la base active et définir leur durée de conservation avant le pilote.

Ces contrôles améliorent la résistance du produit ; ils ne constituent pas un audit indépendant du compilateur ou des bibliothèques cryptographiques.

## Frontières de confiance

L’utilisateur contrôle les circuits et fichiers importés. Le code de l’application, les SDK et les adaptateurs enregistrés sont de confiance. Aucune preuve ne peut déclencher le chargement d’un module distant ni fournir librement son programme de vérification.

La validité d’une preuve sur des données déclarées ne certifie pas leur véracité, leur origine ou leur détenteur. Les attestations signées ajoutent une provenance vérifiable, sans certifier l’identité du porteur ni l’exactitude de la déclaration. Les connecteurs métier restent à implémenter.

## Contrôles appliqués

- Validation stricte des objets et refus des champs additionnels ; limite de taille HTTP, profondeur et nombre de blocs vérifiés avant les schémas récursifs.
- Paramètres publics contrôlés selon leur type : date réelle, booléen 0/1, entier 32 bits. Les formats hexadécimaux/base64 sont bornés.
- Compilation sérialisée, huit travaux distincts en attente au maximum, déduplication, cache de cinquante circuits et 64 Mio de JSON sérialisé au maximum, et copies indépendantes des résultats.
- Hachage scrypt asynchrone avec sels aléatoires et comparaison à temps constant. Les nouveaux hashes utilisent N=32768, r=8, p=3 ; les formats antérieurs sont reconnus puis migrés à la connexion. Ce compromis mémoire/CPU fait partie des configurations de référence [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt).
- Cookies HttpOnly, SameSite=Strict, Secure en HTTPS, avec préfixe __Host- en HTTPS ; jetons aléatoires stockés sous forme d’empreinte, rotation à la connexion et expiration côté serveur.
- Protection d’origine sur les mutations ; webhook Stripe exempté uniquement parce que sa signature est vérifiée sur le corps brut.
- Autorisation serveur à chaque opération protégée et filtrage de propriétaire dans toutes les requêtes d’archives.
- Administration par identifiants de comptes autorisés. Les clés P-256 sont parsées cryptographiquement ; clés privées et points invalides sont refusés.
- SQL isolé dans le repository avec paramètres liés.
- Erreurs attendues explicites ; erreurs inattendues retournées en 500 générique avec identifiant. Les journaux ne contiennent ni corps de requête, ni message d’exception susceptible d’inclure un secret. Voir les recommandations [OWASP sur les erreurs](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html).
- Témoin ZK effacé dans un finally après exécution, y compris en cas d’échec de génération/vérification. Le backend est détruit avant de publier un résultat. Les messages du worker ne reprennent pas les diagnostics privés du fournisseur.
- Annulation, erreur, message invalide et dépassement de délai arrêtent le worker et règlent la promesse une seule fois.
- Le mode démonstration exige une origine et une écoute locales ; il est interdit en production. La production exige HTTPS.
- Stripe est relu côté serveur ; les paramètres du navigateur n’activent pas un abonnement. Les synchronisations d’un client sont sérialisées et l’expiration concerne uniquement le prix configuré.

## Exploitation

Garder .env, data/, les exports d’utilisateurs et les journaux hors du dépôt. Utiliser un volume persistant et des sauvegardes SQLite. Configurer le proxy explicitement ; l’application ne fait pas confiance à des en-têtes X-Forwarded-For arbitraires.

Les limites de fréquence des requêtes et les verrous de facturation sont en mémoire et conçus pour une instance. Les quotas d’abonnement et les réservations de génération sont persistés dans SQLite avec des transactions ; ils ne dépendent pas des compteurs affichés par le navigateur. Le passage à plusieurs processus demande un stockage partagé pour les sessions, limites et verrous. La préparation Circom est isolée dans un sous-processus avec délai maximal ; la compilation Noir utilise désormais un sous-processus sans héritage des secrets, avec délai de 180 secondes et plafond de tas V8 de 512 Mio. Ce plafond ne couvre pas toute la mémoire native/WASM : les limites OS restent à configurer.

Le JavaScript ne permet pas de garantir l’effacement physique de toutes les copies mémoire. Le calcul est local mais Noir charge des paramètres publics depuis crs.aztec.network. Circom nécessite un premier téléchargement des paramètres universels PSE par le serveur, avec empreinte épinglée. Le service web n’est pas entièrement hors ligne. Un [vérificateur portable distinct](OFFLINE.md) embarque ses paramètres et un instantané du registre pour fonctionner sans connexion. Voir [ENGINES.md](ENGINES.md) pour les frontières de confiance.

Les versions Noir/Barretenberg restent verrouillées ensemble afin de préserver les preuves historiques. Toute mise à jour doit exécuter les tests cryptographiques et de compatibilité. L’absence d’alerte npm audit ne prouve pas l’absence de vulnérabilité.

Restent hors périmètre : audit cryptographique indépendant, récupération de mot de passe, vérification d’e-mail, connecteurs d’attestations, preuve de possession et protection contre la copie.

## Validité et résultat public

Pour les circuits v2, une preuve cryptographiquement valide peut annoncer `result: false`. Une application qui exige une condition satisfaite doit contrôler **la validité de la preuve et le résultat vrai**, ainsi que le circuit attendu et ses paramètres publics. Un succès de vérification seul ne signifie plus que la condition est satisfaite.

Les champs lisibles `result` et `publicData` doivent correspondre aux paramètres cryptographiques. Ils ne constituent pas une source de confiance indépendante. Leur falsification est rejetée à l'import ou à la vérification. Les preuves v1 conservent leur sémantique historique : seule une condition vraie peut être prouvée.

## Provenance signée

Les attestations clair-attestation/1 portent uniquement sur des entrées publiques. Le worker vérifie leur signature ECDSA, leur correspondance exacte avec les paramètres publics du circuit, leur période de validité et la clé du registre approuvé relu par le client. La politique de source appartient à l’empreinte du circuit ; une enveloppe signée ne peut pas être rétrogradée en preuve déclarée du même circuit. Les clés embarquées ne sont pas des autorités. Révocation et remplacement de clé retirent l’approbation à la prochaine vérification.

Pour les entrées publiques, la signature est vérifiée hors du circuit. Pour les entrées privées, Noir impose dans le circuit SHA-256, ECDSA P-256 et la liaison à la valeur utilisée. La clé publique est figée dans la politique du circuit et son empreinte est comparée à la clé approuvée. L’enveloppe clair-proof/4 exclut la valeur, la signature et l’identifiant de l’attestation privée. Les dates d’émission et d’expiration sont publiques et liées aux paramètres prouvés ; leur validité est contrôlée à chaque vérification. Circom refuse ces entrées, y compris si un appel force un autre moteur. La signature se fait sur la page d’émission d’attestation ou dans le volet manuel de génération, sans connexion externe : la clé privée est traitée uniquement en mémoire locale, effacée du formulaire après la tentative et exclue des messages envoyés au worker et au serveur. La possession d’une attestation ne prouve pas l’identité de son porteur. Le registre dépend de l’instance de vérification et la validité temporelle de son horloge. Voir [SOURCES.md](SOURCES.md).

## Preuves de TVA

Les factures et le masque d’engagement restent dans le navigateur. Le lot certifié remis par l’émetteur contient ces données privées et doit être distingué de la preuve publique. La preuve lie un programme Noir fixe et un engagement Poseidon2 au relevé signé par une clé du registre approuvé. La période, le nombre et l’entreprise du relevé sont liés aux paramètres publics. L’exhaustivité vis-à-vis du logiciel de facturation est une déclaration de l’autorité signataire ; la preuve ne peut détecter des pièces inconnues de ce système ni garantir qu’un relevé est la dernière révision disponible. Les dates de validité et la révocation sont contrôlées à la vérification ; hors ligne, elles dépendent du registre téléchargé. Les bornes, formats et exclusions fiscales sont décrits dans [TVA.md](TVA.md).

## Import UBL

Les factures XML sont lues et validées localement, avec des limites avant construction du DOM, refus des DTD et entités, validation XSD sur un graphe de schémas embarqués et règles Schematron précompilées. Les données XML ne sont jamais rendues comme du HTML et ne déterminent pas les URL de chargement des ressources. Les originaux restent privés dans les lots version 2 ; leurs empreintes et les données normalisées sont liés par le relevé signé de l’autorité. Le circuit prouve les calculs normalisés, pas l’analyse du XML ou la validation d’une éventuelle signature XML. Voir [UBL.md](UBL.md).

## Paiement dans Clair

Les pages /abonnement/ utilisent des iframes Stripe et une CSP dédiée en production. Elles ne sont pas cross-origin isolated, conformément aux contraintes Stripe. Le reste du site conserve son isolation COOP/COEP et sa CSP sans Stripe. Les liens de paiement chargent un nouveau document ; revenir aux circuits charge à nouveau le document isolé. Le chargeur Stripe utilise son entrée pure et n’injecte aucun script à l’import.

Les données bancaires sont transmises directement à Stripe. Les réponses sensibles de facturation sont authentifiées et non mises en cache. Une session de retour ou un résultat du SDK ne donne pas de droits : le serveur relit Stripe. Le changement d’offre utilise un récapitulatif limité à cinq minutes, lié au compte, vérifié à nouveau avant mutation et protégé par une clé d’idempotence. Une carte de remplacement doit provenir d’un SetupIntent réussi, avec le même client que l’abonnement. Les mutations restent protégées par l’origine exacte. Les règles d’essai et de prorata sont définies dans [BILLING.md](BILLING.md).

## Audit du 02/11/2026

Voir [le rapport daté](AUDIT-SECURITE-2026-11-02.md), [la préparation NIS2](NIS2.md) et [le canevas de gestion d’incident](INCIDENTS.md). Cette revue et les tests ne délivrent pas une certification.

Le développement et la prévisualisation sont limités à une écoute et une origine locales, même avec Stripe. Vite ne sert que les dossiers navigateur nécessaires ; données, exports, clés, code serveur et base SQLite sont exclus. Les corps HTTP compressés sont refusés avant décompression ; les limites de taille et d’origine restent actives.

Les dérivations scrypt sont limitées à deux simultanément par processus. La connexion ajoute une limite de dix échecs par compte sur quinze minutes, en complément de la limite par IP. Mon abonnement propose la révocation de toutes les sessions d’un compte. Les événements sensibles sont journalisés avec une liste de champs autorisés ; la collecte et la rétention doivent être configurées par l’exploitant.

La production, la construction et le téléchargement d’un logiciel portable exigent un runtime LTS corrigé défini dans server/runtime-policy.mjs. La version recommandée figure dans .node-version (24.22.2 au moment de la revue). Node 25.4.0 sur la machine de développement n’est plus maintenu ; remplacer cette installation avant toute exploitation ou reconstruction via les commandes habituelles. Les minima de sécurité doivent être revus après chaque publication Node : cette politique n’effectue pas de mise à jour automatique.

Les dépendances sont contrôlables avec npm run audit:dependencies. La chaîne de polyfills cryptographiques génériques a été retirée ; seuls Buffer, global et process sont fournis au navigateur. Les overrides minimatch 11.0.1 et filelist 2.0.2 corrigent une dépendance transitive en conservant le traitement des chemins Windows ; le comportement des outils concernés est testé. Les moteurs ZK restent verrouillés pour préserver la compatibilité des preuves.
