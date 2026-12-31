/** Ce qui n'a pas marché, dit simplement. */
export function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  const known = ["Elle refuse ce type de contenu", "Majorité pas encore vérifiée", "Elle doit d'abord donner son accord", "Aperçu"]
  const hit = known.find((k) => m.includes(k))
  if (hit === "Aperçu") return "Aperçu : rien n'est enregistré depuis ici."
  if (hit) return `${hit}.`
  if (/duplicate key/i.test(m)) return "Ce mois est déjà noté pour cette plateforme."
  if (/plus de place/i.test(m)) return m
  return "Ça n'a pas marché. Vérifie ta connexion puis réessaie."
}
