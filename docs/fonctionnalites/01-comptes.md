# Comptes et connexion

## À quoi ça sert

On se connecte à storix avec un compte du fournisseur d'identité. C'est lui
qui gère le mot de passe, le second facteur et la récupération du compte ;
storix ne garde aucun mot de passe de compte.

Un même compte peut appartenir à plusieurs espaces.

## Les photos

La photo d'une personne est celle de son compte chez le fournisseur d'identité ;
storix n'en garde pas de copie. Elle s'affiche là où la personne est nommée
(membres, propriétaire d'un fichier ou d'un dossier, journal d'audit), et ses
initiales quand elle n'en a pas.

- On voit sa propre photo et celles des personnes avec qui on partage un espace.
- Les [opérateurs](12-console.md) voient les photos des autres opérateurs, pas
  celles des membres des espaces.
- Une personne qui n'est plus dans aucun espace commun n'apparaît plus qu'avec
  ses initiales.
- Une application connectée ou un jeton ne voit aucune photo.

## Les règles

- Sans compte, on peut seulement : consulter l'aperçu d'une invitation,
  utiliser un [lien de partage ou de dépôt](06-liens.md).
- Certaines actions sensibles demandent d'avoir confirmé son identité
  récemment, sinon storix demande de se reconnecter :
  - changer le rôle d'un membre ou retirer un membre ;
  - envoyer ou annuler une invitation ;
  - créer, modifier ou révoquer une application connectée.
- Une [application connectée](10-applications.md) n'est pas une personne :
  elle a ses propres accès.
