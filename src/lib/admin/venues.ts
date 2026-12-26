import { parseDocument } from "yaml";
import { slugify, uniqueSlug } from "./slug";

function sanitizeVenueData(input: any): Record<string, unknown> {
  const required = (field: string, label: string) => {
    const v = String(input[field] || "").trim();
    if (!v) throw new Error(`Le champ "${label}" est obligatoire.`);
    return v;
  };

  const timeStart = required("time_start", "Heure de début");
  const timeEnd = required("time_end", "Heure de fin");
  if (!/^\d{2}:\d{2}$/.test(timeStart)) throw new Error('L\'heure de début doit être au format HH:MM.');
  if (!/^\d{2}:\d{2}$/.test(timeEnd)) throw new Error('L\'heure de fin doit être au format HH:MM.');

  const district = String(input.district || "").trim();
  const mapQuery = String(input.map_query || "").trim();
  const mapEmbed = String(input.map_embed || "").trim();

  return {
    name: required("name", "Nom"),
    address: required("address", "Adresse"),
    day: required("day", "Jour"),
    time_start: timeStart,
    time_end: timeEnd,
    ...(district ? { district } : {}),
    ...(mapQuery ? { map_query: mapQuery } : {}),
    ...(mapEmbed ? { map_embed: mapEmbed } : {}),
  };
}

/** Applique une action de /admin/venues et renvoie le YAML à enregistrer ; lève une erreur si la saisie est refusée. */
export function applyVenueAction(body: any, currentYaml: string) {
  const doc = parseDocument(currentYaml);
  const venues: Record<string, any> = doc.toJS() || {};
  const action = body?.action;

  let commitMessage: string;

  if (action === "delete") {
    const id = String(body.id || "");
    if (!venues[id]) throw new Error("Lieu introuvable.");
    doc.delete(id);
    commitMessage = `Supprime le lieu "${venues[id].name}" (admin)`;
  } else if (action === "create") {
    const data = sanitizeVenueData(body.venue || {});
    const id = uniqueSlug(slugify(String(data.name)), Object.keys(venues));
    doc.set(id, data);
    commitMessage = `Ajoute le lieu "${data.name}" (admin)`;
  } else if (action === "update") {
    const originalId = String(body.originalId || "");
    if (!venues[originalId]) throw new Error("Lieu introuvable.");
    const data = sanitizeVenueData(body.venue || {});
    doc.set(originalId, data);
    commitMessage = `Modifie le lieu "${data.name}" (admin)`;
  } else {
    throw new Error("Action inconnue.");
  }

  return { yaml: doc.toString(), commitMessage };
}
