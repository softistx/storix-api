# Comptes et connexion

## À quoi ça sert

On se connecte à storix avec un compte du fournisseur d'identité. C'est lui
qui gère le mot de passe, le second facteur et la récupération du compte ;
storix ne garde aucun mot de passe de compte.

Un même compte peut appartenir à plusieurs espaces.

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
