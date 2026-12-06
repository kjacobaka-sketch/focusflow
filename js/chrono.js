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
  bloc.duree = Math.min((bloc.duree || 0) + (Date.now() - bloc.chrono), 3650 * 86400000);
  bloc.chrono = 0;
}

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
