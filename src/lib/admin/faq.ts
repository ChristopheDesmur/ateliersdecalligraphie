import { parseDocument } from "yaml";
import { assertFaqText } from "../../data/faq-tags";
import { slugify, uniqueSlug } from "./slug";

function sanitizeFaqData(input: any): Record<string, unknown> {
  const required = (field: string, label: string) => {
    const v = String(input[field] || "").trim();
    if (!v) throw new Error(`Le champ "${label}" est obligatoire.`);
    return v;
  };

  const category = required("category", "Catégorie");
  const question = required("question", "Question");
  const answer = required("answer", "Réponse");

  const rawOrder = input.order;
  let order: number | undefined = undefined;
  if (rawOrder !== undefined && rawOrder !== null && String(rawOrder).trim() !== "") {
    const parsed = Number(rawOrder);
    if (!Number.isNaN(parsed)) order = parsed;
  }

  const showOnHome = Boolean(input.show_on_home);
  const homeQuestion = String(input.home_question || "").trim();
  const homeAnswer = String(input.home_answer || "").trim();

  return {
    category,
    question,
    answer,
    ...(order !== undefined ? { order } : {}),
    ...(showOnHome ? { show_on_home: true } : {}),
    ...(homeQuestion ? { home_question: homeQuestion } : {}),
    ...(homeAnswer ? { home_answer: homeAnswer } : {}),
  };
}

/**
 * Applique une action de /admin/faq et renvoie le YAML à enregistrer. Lève une
 * erreur, donc rien n’est enregistré, si un texte contient un montant saisi à la
 * main ou une balise invalide.
 */
export function applyFaqAction(body: any, faqYaml: string, pricesYaml: string) {
  const doc = parseDocument(faqYaml);
  const faqs: Record<string, any> = doc.toJS() || {};
  const action = body?.action;

  const validData = () => {
    const data = sanitizeFaqData(body.faq || {});
    const prices = parseDocument(pricesYaml).toJS();
    for (const [field, label] of [
      ["question", "Question"],
      ["answer", "Réponse"],
      ["home_question", "Question courte pour l'accueil"],
      ["home_answer", "Réponse courte pour l'accueil"],
    ]) {
      if (data[field]) assertFaqText(String(data[field]), label, prices);
    }
    return data;
  };

  let commitMessage: string;

  if (action === "delete") {
    const id = String(body.id || "");
    if (!faqs[id]) throw new Error("Question FAQ introuvable.");
    const questionText = faqs[id].question || id;
    doc.delete(id);
    commitMessage = `Supprime la question FAQ "${questionText}" (admin)`;
  } else if (action === "create") {
    const data = validData();
    if (data.order === undefined) {
      // Auto-assign order at the end of this category
      const categoryItems = Object.values(faqs).filter((f: any) => f?.category === data.category);
      const maxOrder = categoryItems.reduce((max: number, f: any) => Math.max(max, Number(f?.order || 0)), 0);
      data.order = maxOrder + 1;
    }
    const baseSlug = slugify(String(data.question)).slice(0, 50) || "faq";
    const id = uniqueSlug(baseSlug, Object.keys(faqs));
    doc.set(id, data);
    commitMessage = `Ajoute la question FAQ "${data.question}" (admin)`;
  } else if (action === "update") {
    const originalId = String(body.originalId || "");
    if (!faqs[originalId]) throw new Error("Question FAQ introuvable.");
    const data = validData();
    if (data.order === undefined && faqs[originalId].order !== undefined) {
      data.order = faqs[originalId].order;
    }
    doc.set(originalId, data);
    commitMessage = `Modifie la question FAQ "${data.question}" (admin)`;
  } else if (action === "reorder") {
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) throw new Error("Aucun élément à réordonner.");
    for (const item of items) {
      const id = String(item.id || "");
      const order = Number(item.order);
      if (faqs[id] && !Number.isNaN(order)) {
        const current = doc.get(id) as any;
        if (current && typeof current.set === "function") {
          current.set("order", order);
        } else if (faqs[id]) {
          faqs[id].order = order;
          doc.set(id, faqs[id]);
        }
      }
    }
    commitMessage = "Réordonne les questions FAQ (admin)";
  } else {
    throw new Error("Action inconnue.");
  }

  return { yaml: doc.toString(), commitMessage };
}
