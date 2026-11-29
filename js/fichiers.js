/* =====================================================================
   FocusFlow — pièces jointes (blocs « Fichier »)
   • Un PDF, un document ou un tableur, jusqu'à 5 Mo.
   • Le fichier est rangé dans IndexedDB de cet appareil, comme les images.
     La page ne garde qu'une référence : elle reste légère.
   • Ouvrir : PDF, images et texte s'ouvrent dans un onglet, le reste se télécharge.
   ===================================================================== */
"use strict";

const TAILLE_MAX_FICHIER = 5 * 1024 * 1024;

const TYPES_FICHIER = new Set([
  "application/pdf", "text/plain", "text/csv", "text/markdown",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.oasis.opendocument.text", "application/vnd.oasis.opendocument.spreadsheet",
  "application/zip", "image/png", "image/jpeg", "image/webp", "image/gif",
]);

App.formatTaille = function (octets) {
  if (octets < 1024) return octets + " o";
  if (octets < 1024 * 1024) return Math.round(octets / 1024) + " Ko";
  return (octets / (1024 * 1024)).toFixed(1) + " Mo";
};

function lireFichier(fichier) {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(String(lecteur.result));
    lecteur.onerror = () => reject(new Error("lecture impossible"));
    lecteur.readAsDataURL(fichier);
  });
}

// « data:…;base64,… » → Blob, pour ouvrir ou télécharger
function versBlob(dataUrl, type) {
  const base64 = dataUrl.split(",")[1] || "";
  const binaire = atob(base64);
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return new Blob([octets], { type: type || "application/octet-stream" });
}

async function donneesDuBloc(bloc) {
  return App.ImagesDB ? await App.ImagesDB.obtenir(bloc.src) : bloc.src;
}

// Choisir un fichier pour un bloc
App.choisirFichier = function (id) {
  const bloc = App.page().blocs.find((b) => b.id === id);
  if (!bloc) return;
  const champ = document.createElement("input");
  champ.type = "file";
  champ.hidden = true;
  champ.addEventListener("change", async () => {
    const fichier = champ.files && champ.files[0];
    champ.remove();
    if (!fichier) return;
    if (fichier.size > TAILLE_MAX_FICHIER) { App.Toast.afficher("Fichier trop gros (5 Mo maximum)"); return; }
    try {
      const mime = TYPES_FICHIER.has(fichier.type) ? fichier.type : "application/octet-stream";
      const brut = await lireFichier(fichier);
      const dataUrl = "data:" + mime + ";base64," + brut.split(",")[1];
      bloc.src = App.ImagesDB ? await App.ImagesDB.enregistrer(dataUrl) : dataUrl;
      bloc.fichierNom = fichier.name.slice(0, 200);
      bloc.fichierType = mime;
      bloc.fichierTaille = fichier.size;
      App.sauver();
      App.afficherBlocs(id, "fin", id);
      App.Toast.afficher("Fichier ajouté 📎");
    } catch (erreur) {
      App.Toast.afficher("Impossible d'ajouter ce fichier");
    }
  });
  document.body.append(champ);
  champ.click();
};

// Ouvre dans un onglet (PDF, images, texte) ou télécharge le reste
App.ouvrirFichier = async function (bloc) {
  const data = await donneesDuBloc(bloc);
  if (!data) { App.Toast.afficher("Fichier introuvable sur cet appareil"); return; }
  const type = bloc.fichierType || "application/octet-stream";
  if (/^(application\/pdf|image\/|text\/plain)/.test(type)) {
    const url = URL.createObjectURL(versBlob(data, type));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } else {
    App.telechargerFichier(bloc);
  }
};

App.telechargerFichier = async function (bloc) {
  const data = await donneesDuBloc(bloc);
  if (!data) { App.Toast.afficher("Fichier introuvable sur cet appareil"); return; }
  const url = URL.createObjectURL(versBlob(data, bloc.fichierType));
  const lien = App.el("a", { href: url, download: bloc.fichierNom || "fichier" });
  document.body.append(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

// La carte affichée dans le bloc
App.creerCarteFichier = function (bloc) {
  const carte = App.el("div", { class: "fichier-carte" });
  if (!bloc.src) {
    carte.append(App.el("button", { type: "button", class: "fichier-vide", onclick: () => App.choisirFichier(bloc.id) }, "📎 Ajouter un fichier (5 Mo max)"));
    return carte;
  }
  const type = bloc.fichierType || "";
  const icone = type === "application/pdf" ? "📕" : type.startsWith("image/") ? "🖼" : type.startsWith("text/") ? "📄" : "📎";
  carte.append(
    App.el("span", { class: "fichier-icone", "aria-hidden": "true" }, icone),
    App.el("span", { class: "fichier-infos" },
      App.el("strong", { "data-notr": "" }, bloc.fichierNom || "Fichier"),
      App.el("small", { "data-notr": "" }, App.formatTaille(bloc.fichierTaille || 0))),
    App.el("button", { type: "button", class: "btn-secondaire petit", onclick: () => App.ouvrirFichier(bloc) }, "Ouvrir"),
    App.el("button", { type: "button", class: "btn-secondaire petit", "aria-label": "Télécharger le fichier", onclick: () => App.telechargerFichier(bloc) }, "⬇️"));
  return carte;
};
