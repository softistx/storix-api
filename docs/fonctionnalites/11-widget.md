# Accès depuis la page d'une application (widget)

## À quoi ça sert

Permettre à la page d'une [application connectée](10-applications.md) de
montrer les fichiers d'un dossier et, si elle y est autorisée, d'en envoyer,
sans que la personne ait un compte storix.

Cette fiche décrit ce que l'API offre à une telle page.

## Ce qu'on peut faire

| Action | Jeton de lecture | Jeton d'envoi |
| --- | --- | --- |
| Parcourir, chercher, voir les aperçus, voir le stockage | oui | oui |
| Envoyer un fichier, créer un dossier | non | oui |

## Les règles

- Le jeton ne voit que son dossier et ce qu'il contient.
- Il ne fonctionne que depuis le site autorisé, pour une courte durée.
- Les envois peuvent être limités en types, en nombre et en taille. Les
  fichiers appartiennent à l'application ; un nom déjà pris reçoit un numéro.
- Seules des opérations prévues à l'avance sont acceptées, avec des limites de
  fréquence.
- Avec l'[antivirus](03-fichiers.md#antivirus), le widget ne montre que les
  fichiers ouvrables, et l'envoi est refusé quand la vérification est
  indisponible.
