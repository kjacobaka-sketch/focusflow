"use strict";

/* =====================================================
   menucompte.js : bas du menu latéral (nom du compte + menu déroulant)
   Affiche le compte connecté, et propose Paramètres et Se déconnecter.
   ===================================================== */

(function () {
  const bouton = document.getElementById("compte-bouton");
  const menu = document.getElementById("compte-menu");
  if (!bouton || !menu) return;

  // Nom et adresse du compte : Firebase d'abord, sinon le serveur personnel
  function compte() {
    const cloud = App.Cloud && App.Cloud.compte && App.Cloud.compte();
    if (cloud) return cloud;
    const sync = App.Sync && App.Sync.infos && App.Sync.infos();
    if (sync && sync.connecte) return { email: "", nom: sync.nom || "Compte personnel" };
    return { email: "", nom: "Mon compte" };
  }

  function afficher() {
    const c = compte();
    const nom = c.nom || "Mon compte";
    document.getElementById("compte-nom").textContent = nom;
    document.getElementById("compte-avatar").textContent = nom.trim().charAt(0).toUpperCase() || "?";
    document.getElementById("compte-mail").textContent = c.email || "";
    document.getElementById("compte-mail").hidden = !c.email;
  }

  function ouvrir(ouvert) {
    if (ouvert) afficher();
    menu.hidden = !ouvert;
    bouton.setAttribute("aria-expanded", String(ouvert));
  }

  bouton.addEventListener("click", (e) => {
    e.stopPropagation();
    ouvrir(menu.hidden);
  });
  // Clic à côté ou Échap : on ferme le menu
  document.addEventListener("click", (e) => {
    if (!menu.hidden && !menu.contains(e.target) && e.target !== bouton) ouvrir(false);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) ouvrir(false); });

  // Paramètres : géré par parametres.js (data-action="parametres") ; on ferme simplement le menu
  menu.addEventListener("click", (e) => { if (e.target.closest("[data-action='parametres']")) ouvrir(false); });

  document.getElementById("compte-deconnexion").addEventListener("click", () => {
    ouvrir(false);
    App.Sync.deconnecter("Déconnecté");
  });

  afficher();
})();
