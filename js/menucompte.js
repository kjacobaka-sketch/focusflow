"use strict";

/* =====================================================
   menucompte.js : bas du menu latéral (compte + photo de profil + menu déroulant)
   La photo de profil est gardée dans ce navigateur (petite image carrée).
   ===================================================== */

(function () {
  const bouton = document.getElementById("compte-bouton");
  const menu = document.getElementById("compte-menu");
  if (!bouton || !menu) return;

  const CLE_PHOTO = "focusflow-photo";
  const TAILLE_PHOTO = 128;
  const TYPES_PHOTO = ["image/jpeg", "image/png", "image/webp"];
  const fichier = document.getElementById("compte-photo-fichier");

  function lirePhoto() {
    try { return localStorage.getItem(CLE_PHOTO); } catch (e) { return null; }
  }

  // Nom et adresse du compte : Firebase d'abord, sinon le serveur personnel
  function compte() {
    const cloud = App.Cloud && App.Cloud.compte && App.Cloud.compte();
    if (cloud) return cloud;
    const sync = App.Sync && App.Sync.infos && App.Sync.infos();
    if (sync && sync.connecte) return { email: "", nom: sync.nom || "Compte personnel" };
    return { email: "", nom: "Mon compte" };
  }

  function afficherAvatar(nom) {
    const avatar = document.getElementById("compte-avatar");
    const src = lirePhoto();
    avatar.replaceChildren();
    avatar.classList.toggle("avec-photo", !!src);
    if (src) {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      avatar.appendChild(img);
    } else {
      avatar.textContent = nom.trim().charAt(0).toUpperCase() || "?";
    }
    document.getElementById("compte-photo-retirer").hidden = !src;
  }

  function afficher() {
    const c = compte();
    const nom = c.nom || "Mon compte";
    document.getElementById("compte-nom").textContent = nom;
    document.getElementById("compte-mail").textContent = c.email || "";
    document.getElementById("compte-mail").hidden = !c.email;
    afficherAvatar(nom);
  }

  function ouvrir(ouvert) {
    if (ouvert) afficher();
    menu.hidden = !ouvert;
    bouton.setAttribute("aria-expanded", String(ouvert));
  }

  // Redimensionne l'image en carré 128 px (recadrage au centre), en JPEG léger
  function reduirePhoto(fichierChoisi) {
    return new Promise((resolve, reject) => {
      const lecteur = new FileReader();
      lecteur.onerror = () => reject(new Error("lecture"));
      lecteur.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("image"));
        img.onload = () => {
          const cote = Math.min(img.width, img.height);
          const x = (img.width - cote) / 2;
          const y = (img.height - cote) / 2;
          const canevas = document.createElement("canvas");
          canevas.width = TAILLE_PHOTO;
          canevas.height = TAILLE_PHOTO;
          canevas.getContext("2d").drawImage(img, x, y, cote, cote, 0, 0, TAILLE_PHOTO, TAILLE_PHOTO);
          resolve(canevas.toDataURL("image/jpeg", 0.85));
        };
        img.src = lecteur.result;
      };
      lecteur.readAsDataURL(fichierChoisi);
    });
  }

  // Garde une copie sur cet appareil (affichage rapide) et envoie la photo sur le compte
  async function enregistrerPhoto(valeur) {
    try {
      if (valeur) localStorage.setItem(CLE_PHOTO, valeur);
      else localStorage.removeItem(CLE_PHOTO);
    } catch (e) { /* pas de stockage local : la photo reste sur le compte */ }
    afficher();
    document.dispatchEvent(new Event("focusflow-photo"));
    if (!App.Cloud || !App.Cloud.utilisateur || !App.Cloud.utilisateur()) return true;
    try {
      await App.Cloud.ecrirePhoto(valeur);
      return true;
    } catch (e) {
      App.Toast.afficher(App.messageErreur(e, "La photo n'a pas pu être enregistrée sur ton compte. Réessaie."));
      return false;
    }
  }

  // Au démarrage : la photo du compte prime ; si le compte n'en a pas, on envoie celle de l'appareil
  async function synchroniserPhoto() {
    try {
      await App.Cloud.attendre();
      if (!App.Cloud.utilisateur()) return;
      const distante = await App.Cloud.lirePhoto();
      const locale = lirePhoto();
      if (distante) {
        if (distante !== locale) {
          try { localStorage.setItem(CLE_PHOTO, distante); } catch (e) { /* ignoré */ }
          afficher();
        }
      } else if (locale) {
        await App.Cloud.ecrirePhoto(locale);
      }
    } catch (e) { /* hors ligne : on réessaiera à la prochaine ouverture */ }
  }

  document.getElementById("compte-photo").addEventListener("click", () => fichier.click());

  fichier.addEventListener("change", async () => {
    const choisi = fichier.files && fichier.files[0];
    fichier.value = "";
    if (!choisi) return;
    if (!TYPES_PHOTO.includes(choisi.type)) {
      App.Toast.afficher("Choisis une image JPEG, PNG ou WebP.");
      return;
    }
    if (choisi.size > 8 * 1024 * 1024) {
      App.Toast.afficher("Cette image est trop lourde (8 Mo maximum).");
      return;
    }
    try {
      const photo = await reduirePhoto(choisi);
      if (await enregistrerPhoto(photo)) App.Toast.afficher("Photo de profil mise à jour.");
    } catch (e) {
      App.Toast.afficher("Cette image ne peut pas être utilisée.");
    }
    ouvrir(false);
  });

  document.getElementById("compte-photo-retirer").addEventListener("click", async () => {
    if (await enregistrerPhoto(null)) App.Toast.afficher("Photo de profil retirée.");
    ouvrir(false);
  });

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

  // L'état de synchro est montré en anneau autour de la photo (l'icône séparée est masquée)
  const etatSync = document.getElementById("etat-sync");
  function copierEtat() {
    if (!etatSync) return;
    bouton.dataset.etat = etatSync.dataset.etat || "deconnecte";
    bouton.title = etatSync.title || "";
  }
  if (etatSync) new MutationObserver(copierEtat).observe(etatSync, { attributes: true, attributeFilter: ["data-etat", "title"] });
  copierEtat();

  afficher();
  synchroniserPhoto();
})();
