"use strict";

/* =====================================================
   objectif.js : l'objectif de la semaine
   Un nombre de tâches à terminer du lundi au dimanche (0 = pas d'objectif).
   Une petite carte dans le menu latéral montre où tu en es.
   Les tâches comptées sont celles des statistiques (« terminées chaque jour »).
   ===================================================== */

App.Objectif = (function () {
  const zone = document.getElementById("objectif");
  const DEFAUT = 10;

  const but = () => {
    const n = App.etat.reglages.objectifSemaine;
    return Number.isInteger(n) && n >= 0 && n <= 99 ? n : DEFAUT;
  };

  // Le lundi de la semaine en cours (AAAA-MM-JJ)
  function debutSemaine() {
    const aujourdhui = App.aujourdhui();
    const jour = (new Date(aujourdhui + "T00:00:00").getDay() + 6) % 7;   // lundi = 0
    return App.ajouterJours(aujourdhui, -jour);
  }

  function faitesCetteSemaine() {
    const debut = debutSemaine();
    const faits = App.etat.stats.faits;
    let total = 0;
    for (let i = 0; i < 7; i++) total += faits[App.ajouterJours(debut, i)] || 0;
    return total;
  }

  let dernier = null;   // dernier total vu : sert à fêter l'objectif seulement quand on vient de l'atteindre

  function afficher() {
    if (!zone) return;
    const objectif = but();
    const faites = faitesCetteSemaine();
    const semaine = debutSemaine();

    // Fête : seulement au moment où le total monte jusqu'à l'objectif
    if (objectif > 0 && faites >= objectif && App.etat.reglages.objectifFete !== semaine) {
      App.etat.reglages.objectifFete = semaine;
      if (dernier !== null && faites > dernier) {
        App.Toast.afficher("🎯 Objectif de la semaine atteint ! Bravo 🎉");
        App.confettis(zone, 24);
      }
      App.sauver();
    }
    dernier = faites;

    zone.hidden = objectif === 0;
    if (objectif === 0) { zone.replaceChildren(); return; }
    const pourcent = Math.min(100, Math.round(100 * faites / objectif));
    zone.replaceChildren(App.el("button", {
      type: "button", class: "objectif-carte" + (faites >= objectif ? " atteint" : ""), onclick: ouvrir,
      title: "Changer l'objectif de la semaine",
    },
      App.el("span", { class: "objectif-titre" }, faites >= objectif ? "🎯 Objectif atteint !" : "🎯 Objectif de la semaine"),
      App.el("span", { class: "objectif-nombres", "data-notr": "" }, faites + " / " + objectif),
      App.el("span", { class: "objectif-barre", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(objectif),
        "aria-valuenow": String(Math.min(faites, objectif)), "aria-label": "Objectif de la semaine" },
        App.el("i", { style: "width:" + pourcent + "%" }))));
  }

  function ouvrir() {
    const champ = App.el("input", { type: "number", min: "0", max: "99", step: "1", value: String(but()), inputmode: "numeric", "aria-label": "Tâches par semaine" });
    const enregistrer = () => {
      const n = Math.max(0, Math.min(99, Math.round(Number(champ.value))));
      App.etat.reglages.objectifSemaine = Number.isFinite(n) ? n : DEFAUT;
      App.etat.reglages.objectifFete = "";
      App.sauver();
      App.Feuille.fermer();
      afficher();
    };
    App.Feuille.ouvrir("Objectif de la semaine", [
      App.el("p", { class: "aide" }, "Combien de tâches veux-tu terminer chaque semaine (du lundi au dimanche) ? Mets 0 pour ne pas avoir d'objectif."),
      App.el("div", { class: "champ-form" }, App.el("label", null, "Tâches par semaine"), champ),
      App.el("p", { class: "aide petit" }, App.tr("Cette semaine") + " : " + faitesCetteSemaine()),
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: enregistrer }, "Enregistrer"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => App.Feuille.fermer() }, "Annuler")),
    ]);
  }

  let minuteur = null;
  App.ecouteurs.push(() => { clearTimeout(minuteur); minuteur = setTimeout(afficher, 250); });
  afficher();

  return { ouvrir: ouvrir, but: but, faites: faitesCetteSemaine, debutSemaine: debutSemaine };
})();
