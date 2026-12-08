/* =====================================================================
   FocusFlow — chronomètre des tâches
   • Un seul chrono tourne à la fois : démarrer une tâche arrête la précédente.
   • Le temps est gardé dans la tâche (bloc.duree en ms) : il survit au rechargement.
   • Attention : si tu oublies d'arrêter, le temps continue de compter.
   ===================================================================== */
"use strict";

App.formatDuree = function (ms) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return minutes + " min";
  return Math.floor(minutes / 60) + " h " + String(minutes % 60).padStart(2, "0") + " min";
};

App.tempsTache = function (bloc) {
  return (bloc.duree || 0) + (bloc.chrono ? Date.now() - bloc.chrono : 0);
};

// Arrête le chrono d'une tâche : le temps écoulé est ajouté à sa durée
function arreterChrono(bloc) {
  if (!bloc.chrono) return;
  const ecoule = Date.now() - bloc.chrono;
  bloc.duree = Math.min((bloc.duree || 0) + ecoule, 3650 * 86400000);
  compterFocus(ecoule);
  bloc.chrono = 0;
}

// Le temps de chrono est aussi compté par jour (pour « Focus par jour »)
function compterFocus(ms) {
  if (!(ms > 0) || !App.etat || !App.etat.stats) return;
  const focus = App.etat.stats.focus || (App.etat.stats.focus = {});
  const jour = App.aujourdhui();
  focus[jour] = Math.min((focus[jour] || 0) + Math.floor(ms), 24 * 3600000 * 30);
}

// Fenêtre « Focus par jour » : les 7 derniers jours
App.ouvrirFocusJour = function () {
  const focus = (App.etat.stats && App.etat.stats.focus) || {};
  const aujourdhui = App.aujourdhui();
  const jours = [];
  for (let i = 6; i >= 0; i--) jours.push(App.ajouterJours(aujourdhui, -i));
  const max = Math.max(1, ...jours.map((j) => focus[j] || 0));
  const total = jours.reduce((somme, j) => somme + (focus[j] || 0), 0);
  const lignes = jours.map((j) => {
    const ms = focus[j] || 0;
    const nom = j === aujourdhui ? "Aujourd'hui" : new Date(j + "T00:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
    return App.el("div", { class: "focus-jour" },
      App.el("span", { class: "focus-jour-nom" }, nom),
      App.el("span", { class: "focus-jour-barre" }, App.el("i", { style: "width:" + Math.round(100 * ms / max) + "%" })),
      App.el("span", { class: "focus-jour-valeur", "data-notr": "" }, ms ? App.formatDuree(ms) : "—"));
  });
  App.Feuille.ouvrir("Focus par jour", [
    App.el("p", { class: "aide" }, "Temps passé avec le chronomètre sur les 7 derniers jours. Total : " + App.formatDuree(total) + "."),
    App.el("div", { class: "focus-jours" }, ...lignes),
  ]);
};

// Un bouton à côté du compteur Pomodoro ouvre la fenêtre
(function () {
  const compte = document.getElementById("pomo-compte");
  if (!compte) return;
  const bouton = document.createElement("button");
  bouton.type = "button";
  bouton.className = "pomo-focus-jour";
  bouton.textContent = "Focus par jour";
  bouton.addEventListener("click", () => App.ouvrirFocusJour());
  compte.insertAdjacentElement("afterend", bouton);
})();

App.basculerChrono = function (id) {
  const blocs = App.page().blocs;
  const bloc = blocs.find((b) => b.id === id);
  if (!bloc || bloc.type !== "tache") return;
  const etaitActif = !!bloc.chrono;
  blocs.forEach((b) => { if (b.type === "tache") arreterChrono(b); });   // un seul chrono à la fois
  if (!etaitActif) bloc.chrono = Date.now();
  bloc.maj = Date.now();
  App.sauver();
  App.afficherBlocs(null);
  App.Toast.afficher(etaitActif ? "Chronomètre arrêté ⏹" : "Chronomètre lancé ⏱");
};

// La pastille « ⏱ 12 min » affichée sur la tâche ; un clic arrête ou relance le chrono
App.chronoPastille = function (bloc) {
  if (!bloc.duree && !bloc.chrono) return null;
  return App.el("button", {
    type: "button",
    class: "chip chrono" + (bloc.chrono ? " actif" : ""),
    "data-chrono": bloc.id,
    title: bloc.chrono ? "Arrêter le chronomètre" : "Chronomètre : " + App.formatDuree(App.tempsTache(bloc)),
    onclick: () => App.basculerChrono(bloc.id),
  }, "⏱ " + App.formatDuree(App.tempsTache(bloc)) + (bloc.chrono ? " ●" : ""));
};

// Met à jour l'affichage du chrono en cours, toutes les 30 secondes
setInterval(() => {
  document.querySelectorAll(".chip.chrono.actif").forEach((el) => {
    const bloc = App.page().blocs.find((b) => b.id === el.dataset.chrono);
    if (bloc) el.textContent = "⏱ " + App.formatDuree(App.tempsTache(bloc)) + " ●";
  });
}, 30000);
