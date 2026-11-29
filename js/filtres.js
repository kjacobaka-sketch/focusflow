"use strict";

/* =====================================================
   filtres.js : filtres enregistrés
   Une combinaison de critères (priorité, tag, statut, échéance) que tu nommes une fois
   et que tu retrouves dans le menu latéral, comme « Aujourd'hui » ou « À venir ».
   Ex. « Urgent cette semaine » = priorité haute + à terminer + échéance cette semaine.
   Ils sont gardés dans les réglages (donc sauvegardés et exportés avec le reste).
   ===================================================== */

App.Filtres = (function () {
  const STATUTS = { "": "Tous les statuts", nonfait: "À terminer", afaire: "À faire", encours: "En cours", fait: "Terminées" };
  const ECHEANCES = {
    "": "Toutes les dates", retard: "En retard", aujourdhui: "Aujourd'hui", semaine: "Cette semaine",
    avenir: "À venir", avecdate: "Avec une date", sansdate: "Sans date",
  };
  const MAX = 20;

  const liste = () => App.etat.reglages.filtres || [];
  const trouver = (id) => liste().find((f) => f.id === id);

  // Une tâche correspond-elle au filtre ?
  function test(f) {
    const aujourdhui = App.aujourdhui();
    const debut = App.Objectif.debutSemaine();
    const fin = App.ajouterJours(debut, 6);
    return ({ bloc }) => {
      if (f.prio && bloc.priorite !== f.prio) return false;
      if (f.tag && !bloc.tags.includes(f.tag)) return false;
      if (f.statut === "nonfait" && bloc.fait) return false;
      if (f.statut === "afaire" && (bloc.fait || bloc.encours)) return false;
      if (f.statut === "encours" && (bloc.fait || !bloc.encours)) return false;
      if (f.statut === "fait" && !bloc.fait) return false;
      const e = bloc.echeance;
      switch (f.echeance) {
        case "retard": return !!e && e < aujourdhui && !bloc.fait;
        case "aujourdhui": return e === aujourdhui;
        case "semaine": return !!e && e >= debut && e <= fin;
        case "avenir": return !!e && e > aujourdhui;
        case "avecdate": return !!e;
        case "sansdate": return !e;
        default: return true;
      }
    };
  }

  function description(f) {
    const morceaux = [];
    if (f.prio) morceaux.push(App.tr("Priorité") + " " + App.tr(App.PRIORITES[f.prio].nom).toLowerCase());
    if (f.tag) morceaux.push("#" + f.tag);
    if (f.statut) morceaux.push(App.tr(STATUTS[f.statut]));
    if (f.echeance) morceaux.push(App.tr(ECHEANCES[f.echeance]));
    return morceaux.join(" · ") || App.tr("Toutes les tâches");
  }

  function nettoyer(f) {
    return {
      id: typeof f.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(f.id) ? f.id : App.id(),
      nom: String(f.nom || "").trim().slice(0, 40),
      prio: App.PRIORITES[f.prio] ? f.prio : "",
      tag: typeof f.tag === "string" ? App.nettoyerTag(f.tag) || "" : "",
      statut: Object.prototype.hasOwnProperty.call(STATUTS, f.statut) ? f.statut : "",
      echeance: Object.prototype.hasOwnProperty.call(ECHEANCES, f.echeance) ? f.echeance : "",
    };
  }

  function enregistrer(f) {
    const propre = nettoyer(f);
    if (!propre.nom) return null;
    const tous = liste().slice();
    const i = tous.findIndex((x) => x.id === propre.id);
    if (i >= 0) tous[i] = propre;
    else if (tous.length < MAX) tous.push(propre);
    else { App.Toast.afficher("Tu as déjà 20 filtres : supprime-en un d'abord"); return null; }
    App.etat.reglages.filtres = tous;
    App.sauver();
    return propre;
  }

  function supprimer(id) {
    App.etat.reglages.filtres = liste().filter((f) => f.id !== id);
    App.sauver();
  }

  // Fenêtre pour créer ou modifier un filtre
  function ouvrirEditeur(existant) {
    const f = existant || { id: App.id(), nom: "", prio: "", tag: "", statut: "nonfait", echeance: "" };
    const nom = App.el("input", { type: "text", maxlength: "40", value: f.nom, placeholder: "Urgent cette semaine", "aria-label": "Nom du filtre" });
    const option = (valeur, texte, choisi) => App.el("option", { value: valeur, selected: choisi }, texte);
    const prio = App.el("select", { "aria-label": "Priorité" },
      option("", "Toutes les priorités", !f.prio),
      Object.keys(App.PRIORITES).map((c) => option(c, App.PRIORITES[c].icone + " " + App.PRIORITES[c].nom, f.prio === c)));
    const tags = Object.keys(App.tousLesTags()).sort();
    if (f.tag && !tags.includes(f.tag)) tags.push(f.tag);
    const tag = App.el("select", { "aria-label": "Tag" },
      option("", "Tous les tags", !f.tag),
      tags.map((t) => App.el("option", { value: t, selected: f.tag === t, "data-notr": "" }, "#" + t)));
    const statut = App.el("select", { "aria-label": "Statut" },
      Object.keys(STATUTS).map((c) => option(c, STATUTS[c], f.statut === c)));
    const echeance = App.el("select", { "aria-label": "Échéance" },
      Object.keys(ECHEANCES).map((c) => option(c, ECHEANCES[c], f.echeance === c)));
    const erreur = App.el("p", { class: "erreur-form", hidden: true }, "Donne un nom au filtre");

    const valider = () => {
      const propre = enregistrer({ id: f.id, nom: nom.value, prio: prio.value, tag: tag.value, statut: statut.value, echeance: echeance.value });
      if (!propre) { erreur.hidden = !!nom.value.trim(); return; }
      App.Feuille.fermer();
      App.Vues.ouvrir({ type: "filtre", id: propre.id });
    };

    App.Feuille.ouvrir(existant ? "Modifier le filtre" : "Nouveau filtre", [
      App.el("p", { class: "aide" }, "Un filtre rassemble les tâches de toutes tes pages qui répondent à tous ces critères. Il apparaît dans le menu à gauche."),
      App.el("div", { class: "champ-form" }, App.el("label", null, "Nom"), nom),
      App.el("div", { class: "deux-colonnes" },
        App.el("div", { class: "champ-form" }, App.el("label", null, "Priorité"), prio),
        App.el("div", { class: "champ-form" }, App.el("label", null, "Tag"), tag)),
      App.el("div", { class: "deux-colonnes" },
        App.el("div", { class: "champ-form" }, App.el("label", null, "Statut"), statut),
        App.el("div", { class: "champ-form" }, App.el("label", null, "Échéance"), echeance)),
      erreur,
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: valider }, "Enregistrer"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => App.Feuille.fermer() }, "Annuler")),
    ]);
    setTimeout(() => nom.focus(), 50);
  }

  async function demanderSuppression(f) {
    if (!(await App.Confirmer("Supprimer ce filtre ? Tes tâches ne sont pas touchées.", "Supprimer"))) return;
    supprimer(f.id);
    App.Vues.fermer();
    App.Toast.afficher("Filtre supprimé");
  }

  return { liste: liste, trouver: trouver, test: test, description: description, nettoyer: nettoyer, ouvrirEditeur: ouvrirEditeur, supprimer: demanderSuppression };
})();
