"use strict";

/* =====================================================
   accueil.js : écran de bienvenue (une seule fois) et raccourcis de l'écran d'accueil
   Les raccourcis (appui long sur l'icône) ouvrent l'appli avec ?action=…
   ===================================================== */

App.Accueil = (function () {
  const CLE = "focusflow-accueil-vu";

  const lu = () => { try { return localStorage.getItem(CLE) === "1"; } catch (e) { return false; } };
  const ecrire = () => { try { localStorage.setItem(CLE, "1"); } catch (e) { /* tant pis : on reverra l'accueil */ } };

  const ASTUCES = [
    ["⌨", "Tape « / » dans un bloc", "pour changer son type : titre, tâche, liste, image"],
    ["◷", "Ajoute une date à une tâche", "elle apparaît dans Aujourd'hui, le tableau et le calendrier"],
    ["↳", "Décale un bloc avec Tab", "il devient une sous-tâche, avec sa propre progression"],
    ["⋯", "Options de chaque page", "couleur, favori, partage, copie"],
    ["⚙", "Paramètres", "thème, palettes, sauvegarde, synchronisation, rappels"],
    ["⌕", "Ctrl + K", "ouvre la recherche dans tous les blocs de toutes les pages"],
  ];

  function ouvrir() {
    App.Feuille.ouvrir("Bienvenue sur FocusFlow", [
      App.el("p", { class: "aide" }, "Des tâches et des notes, organisées en blocs. Voici les gestes utiles :"),
      App.el("ul", { class: "astuces" }, ASTUCES.map(([icone, titre, texte]) =>
        App.el("li", null,
          App.el("span", { class: "ligne-icone", "aria-hidden": "true" }, icone),
          App.el("span", { class: "ligne-texte" }, App.el("strong", null, titre), App.el("small", null, texte))))),
      App.el("button", { type: "button", id: "accueil-ok", class: "btn-primaire", onclick: () => App.Feuille.fermer() }, "Commencer"),
    ], { surFermeture: ecrire });
  }

  function raccourci() {
    let action = null;
    try { action = new URLSearchParams(location.search).get("action"); } catch (e) { return false; }
    if (!action) return false;
    try { history.replaceState(null, "", location.pathname); } catch (e) { /* pas grave */ }

    if (action === "aujourdhui") {
      App.Vues.ouvrir({ type: "aujourdhui" });
    } else if (action === "tache") {
      const page = App.page();
      const bloc = App.nouveauBloc("tache");
      page.blocs.push(bloc);
      App.afficherBlocs(bloc.id, "fin", bloc.id);
    } else {
      return false;
    }
    return true;
  }

  // Après le démarrage de l'appli : on attend que TOUS les scripts aient fini de s'exécuter (événement « load »),
  // sinon app.js pourrait ouvrir la page principale par-dessus la vue demandée par le raccourci.
  // Connexion obligatoire : l'écran revient à chaque démarrage tant que personne n'est connecté
  function connecteQuelquePart() {
    return !!((App.Cloud && App.Cloud.utilisateur && App.Cloud.utilisateur()) || (App.Sync && App.Sync.connecte && App.Sync.connecte()));
  }
  function exigerConnexion() {
    App.Sync.ouvrir();
    App.Feuille.obligatoire(true);
  }
  function demarrer() {
    const parRaccourci = raccourci();
    // On attend que Firebase ait restauré la session avant de décider
    const attendre = App.Cloud && App.Cloud.precharger ? App.Cloud.precharger() : Promise.resolve();
    attendre.then(() => {
      if (!connecteQuelquePart()) setTimeout(exigerConnexion, 300);
      else if (!parRaccourci && !lu()) setTimeout(ouvrir, 500);
      else if (!parRaccourci && App.etat.reglages.accueil === "aujourdhui") setTimeout(() => App.Vues.ouvrir({ type: "aujourdhui" }), 400);
    });
  }
  if (document.readyState === "complete") setTimeout(demarrer, 0);
  else window.addEventListener("load", () => setTimeout(demarrer, 0));

  return { ouvrir: ouvrir };
})();
