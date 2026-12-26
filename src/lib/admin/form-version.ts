// Un formulaire ouvert pendant que le même écran supprime ou déplace un autre élément.
//
// La réponse du serveur prouve l’enchaînement : l’action n’a été acceptée que si le
// fichier était à `sentVersion`, et `savedVersion` est ce fichier plus cette seule
// action. Si le formulaire partait aussi de `sentVersion` et que l’action ne touche
// pas son élément, il peut donc continuer depuis `savedVersion`. La version relue
// ensuite avec la liste ne prouve rien : elle peut contenir le travail d’un autre.

export function versionAfterOwnChange(formVersion: string, sentVersion: string, savedVersion: unknown, touchesForm: boolean): string {
  if (touchesForm || formVersion !== sentVersion) return formVersion;
  return typeof savedVersion === "string" && savedVersion ? savedVersion : formVersion;
}

/** Les événements sont repérés par leur rang : une suppression plus haut dans la même année fait remonter les suivants. */
export function indexAfterDelete(index: number, deletedIndex: number): number {
  return deletedIndex < index ? index - 1 : index;
}
