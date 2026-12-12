"use strict";

/* =====================================================
   compte.js : compte et confidentialité
   Code de secours, mot de passe oublié, changer de mot de passe, appareils connectés,
   télécharger ses données, supprimer son compte, politique de confidentialité.
   Tout passe par le serveur (serveur/main.py) via App.Sync.appel.
   ===================================================== */

App.Compte = (function () {
  const date = (secondes) => (secondes ? new Date(secondes * 1000).toLocaleDateString(App.locale, { day: "numeric", month: "long", year: "numeric" }) : "—");
  const pluriel = (n, mot) => n + " " + mot + (n > 1 ? "s" : "");

  function champ(libelle, attributs) {
    return App.el("div", { class: "champ-form" }, App.el("label", null, libelle), App.el("input", attributs));
  }
  const valeur = (conteneur) => conteneur.querySelector("input").value;

  function ligne(icone, titre, sousTitre, action, danger) {
    return App.el("button", { type: "button", class: "ligne-action" + (danger ? " danger" : ""), onclick: action },
      App.el("span", { class: "ligne-icone" }, icone),
      App.el("span", { class: "ligne-texte" }, App.el("strong", null, titre), sousTitre ? App.el("small", null, sousTitre) : null),
      App.el("span", { class: "ligne-droite" }, "›"));
  }

  const lienPolitique = () => App.Sync.adresse() + "/confidentialite";

  /* ---------- Le code de secours : affiché UNE fois ---------- */

  function afficherCode(code, apres, titre) {
    const case_ = App.el("input", { type: "checkbox", "aria-label": "J'ai noté mon code" });
    const continuer = App.el("button", { type: "button", class: "btn-primaire", disabled: true, onclick: () => { App.Feuille.fermer(); if (apres) apres(); } }, "Continuer");
    case_.addEventListener("change", () => { continuer.disabled = !case_.checked; });

    App.Feuille.ouvrir(titre || "Ton code de secours", [
      App.el("p", null, "FocusFlow n'utilise pas d'e-mail. Si tu oublies ton mot de passe, ce code est le ", App.el("strong", null, "seul moyen"), " de retrouver ton compte."),
      App.el("div", { class: "code-secours", "data-code": code, "aria-label": "Code de secours" }, code),
      App.el("p", { class: "aide petit" }, "Il ne sera plus jamais affiché. Note-le sur papier ou dans un gestionnaire de mots de passe. Ne le partage avec personne."),
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-secondaire", onclick: async () => {
          try { await navigator.clipboard.writeText(code); App.Toast.afficher("Code copié"); } catch (e) { App.Toast.afficher("Copie impossible : recopie-le à la main"); }
        } }, "Copier"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => {
          App.telecharger("focusflow-code-secours.txt", "FocusFlow : code de secours\nCompte : " + (App.Sync.infos().nom || "") + "\nCode : " + code + "\n\nGarde ce fichier en lieu sûr.\n", "text/plain;charset=utf-8");
        } }, "⬇ Télécharger")),
      App.el("label", { class: "case-form" }, case_, " J'ai noté mon code en lieu sûr"),
      App.el("div", { class: "actions" }, continuer),
    ]);
  }

  /* ---------- Mot de passe oublié (depuis l'écran de connexion) ---------- */

  function recuperation(nomInitial) {
    const nom = champ("Nom d'utilisateur", { type: "text", value: nomInitial || "", autocomplete: "username", autocapitalize: "none", "aria-label": "Nom d'utilisateur" });
    const code = champ("Code de secours", { type: "text", placeholder: "XXXXX-XXXXX-XXXXX-XXXXX", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-label": "Code de secours" });
    const mdp = champ("Nouveau mot de passe", { type: "password", placeholder: "8 caractères minimum", autocomplete: "new-password", "aria-label": "Nouveau mot de passe" });
    const message = App.el("p", { class: "erreur-form", role: "alert" });

    App.Feuille.ouvrir("Mot de passe oublié", [
      App.el("p", { class: "aide" }, "Entre le code de secours que tu as reçu à la création de ton compte, puis choisis un nouveau mot de passe. Tes pages sont conservées. Tous tes appareils devront se reconnecter."),
      nom, code, mdp, message,
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: async () => {
          message.textContent = "";
          try {
            const r = await App.Sync.appel("POST", "/recuperation", { nom: valeur(nom).trim(), code: valeur(code).trim(), nouveau_mot_de_passe: valeur(mdp) });
            if (r.statut !== 200) { message.textContent = App.Sync.erreur(r); return; }
            afficherCode(r.donnees.code_secours, () => App.Sync.demarrerSession(r.donnees), "Ton nouveau code de secours");
          } catch (erreur) { message.textContent = "Serveur injoignable. Vérifie l'adresse et ta connexion."; }
        } }, "Changer mon mot de passe"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => App.Sync.ouvrir() }, "Retour")),
    ]);
  }

  /* ---------- Actions du compte connecté ---------- */

  function changerMotDePasse() {
    const actuel = champ("Mot de passe actuel", { type: "password", autocomplete: "current-password", "aria-label": "Mot de passe actuel" });
    const nouveau = champ("Nouveau mot de passe", { type: "password", placeholder: "8 caractères minimum", autocomplete: "new-password", "aria-label": "Nouveau mot de passe" });
    const message = App.el("p", { class: "erreur-form", role: "alert" });
    App.Feuille.ouvrir("Changer le mot de passe", [
      App.el("p", { class: "aide" }, "Tes autres appareils seront déconnectés et devront se reconnecter avec le nouveau mot de passe."),
      actuel, nouveau, message,
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: async () => {
          message.textContent = "";
          try {
            const r = await App.Sync.appel("POST", "/mot-de-passe", { actuel: valeur(actuel), nouveau: valeur(nouveau) });
            if (r.statut !== 200) { message.textContent = App.Sync.erreur(r); return; }
            App.Toast.afficher("Mot de passe changé");
            ouvrir();
          } catch (erreur) { message.textContent = "Serveur injoignable"; }
        } }, "Enregistrer"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: ouvrir }, "Annuler")),
    ]);
  }

  function nouveauCode() {
    const mdp = champ("Ton mot de passe", { type: "password", autocomplete: "current-password", "aria-label": "Mot de passe" });
    const message = App.el("p", { class: "erreur-form", role: "alert" });
    App.Feuille.ouvrir("Nouveau code de secours", [
      App.el("p", { class: "aide" }, "Un nouveau code remplace l'ancien, qui cessera de fonctionner. Confirme avec ton mot de passe."),
      mdp, message,
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: async () => {
          message.textContent = "";
          try {
            const r = await App.Sync.appel("POST", "/code-secours", { mot_de_passe: valeur(mdp) });
            if (r.statut !== 200) { message.textContent = App.Sync.erreur(r); return; }
            afficherCode(r.donnees.code_secours, ouvrir);
          } catch (erreur) { message.textContent = "Serveur injoignable"; }
        } }, "Créer un nouveau code"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: ouvrir }, "Annuler")),
    ]);
  }

  async function deconnecterAutres() {
    if (!(await App.Confirmer("Déconnecter tous tes autres appareils ? Ils devront se reconnecter.", "Déconnecter"))) return;
    try {
      const r = await App.Sync.appel("POST", "/sessions/autres/deconnecter");
      App.Toast.afficher(r.statut === 200 ? (r.donnees.deconnectes ? pluriel(r.donnees.deconnectes, "appareil") + " déconnecté" + (r.donnees.deconnectes > 1 ? "s" : "") : "Aucun autre appareil connecté") : App.Sync.erreur(r));
    } catch (erreur) { App.Toast.afficher("Serveur injoignable"); }
    ouvrir();
  }

  async function telechargerDonnees() {
    try {
      const reponse = await fetch(App.Sync.adresse() + "/api/mes-donnees", { headers: { Authorization: "Bearer " + App.Sync.jeton() } });
      if (!reponse.ok) throw new Error(String(reponse.status));
      App.telecharger("focusflow-mes-donnees.json", await reponse.text(), "application/json;charset=utf-8");
      App.Toast.afficher("Fichier téléchargé");
    } catch (erreur) { App.Toast.afficher("Téléchargement impossible pour l'instant"); }
  }

  function supprimer() {
    const mdp = champ("Ton mot de passe", { type: "password", autocomplete: "current-password", "aria-label": "Mot de passe" });
    const message = App.el("p", { class: "erreur-form", role: "alert" });
    App.Feuille.ouvrir("Supprimer mon compte", [
      App.el("p", null, "Le compte, les pages synchronisées, les liens de partage et les abonnements aux notifications seront ", App.el("strong", null, "effacés du serveur, définitivement"), ". Les pages présentes sur cet appareil ne sont pas touchées."),
      mdp, message,
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-danger", onclick: async () => {
          message.textContent = "";
          try {
            const r = await App.Sync.appel("DELETE", "/compte", { mot_de_passe: valeur(mdp) });
            if (r.statut !== 200) { message.textContent = App.Sync.erreur(r); return; }
            App.Sync.deconnecter("Compte supprimé");
            App.Feuille.fermer();
          } catch (erreur) { message.textContent = "Serveur injoignable"; }
        } }, "Supprimer définitivement"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: ouvrir }, "Annuler")),
    ]);
  }

  /* ---------- L'écran principal ---------- */

  async function ouvrir() {
    if (!App.Sync.connecte()) { App.Sync.ouvrir(); return; }
    // Connexion Google (Firebase) : pas de serveur, donc pas de réglages de compte à gérer ici
    if (!App.Sync.infos().serveur) {
      App.Feuille.ouvrir("Compte et confidentialité", [
        App.el("p", { class: "aide" }, "Tu es connecté avec Google. C'est Google qui gère le mot de passe : rien à changer ici."),
        App.el("p", null, "Connecté en tant que ", App.el("strong", null, App.Sync.infos().nom || "")),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => App.Sync.deconnecter("Déconnecté") }, "Se déconnecter"),
      ]);
      return;
    }
    App.Feuille.ouvrir("Compte et confidentialité", [App.el("p", { class: "aide" }, "⏳ Chargement…")]);
    let info;
    try {
      const r = await App.Sync.appel("GET", "/compte");
      if (r.statut !== 200) throw new Error(App.Sync.erreur(r));
      info = r.donnees;
    } catch (erreur) {
      App.Feuille.ouvrir("Compte et confidentialité", [App.el("p", { class: "erreur-form" }, erreur instanceof TypeError ? "Serveur injoignable (hors ligne ?)" : erreur.message)]);
      return;
    }
    const alerte = info.code_secours ? null : App.el("p", { class: "bandeau-alerte", role: "alert" },
      "Ton compte n'a pas de code de secours : si tu oublies ton mot de passe, il sera impossible de le récupérer. Crée-en un maintenant.");

    App.Feuille.ouvrir("Compte et confidentialité", [
      App.el("div", { class: "resume-page" },
        App.el("span", { class: "resume-icone" }, "👤"),
        App.el("div", null, App.el("strong", null, info.nom),
          App.el("small", null, "Compte créé le " + date(info.cree) + " · " + pluriel(info.taches, "tâche") + " synchronisée" + (info.taches > 1 ? "s" : "")))),
      alerte,
      App.el("section", { class: "param-section" },
        App.el("h3", { class: "titre-section" }, "Accès"),
        ligne("🔑", "Changer le mot de passe", "Déconnecte tes autres appareils", changerMotDePasse),
        ligne("🛟", info.code_secours ? "Nouveau code de secours" : "Créer un code de secours", info.code_secours ? "Créé le " + date(info.code_secours_cree) + " · remplace l'ancien" : "Indispensable si tu oublies ton mot de passe", nouveauCode),
        ligne("📱", "Appareils connectés : " + info.appareils, "Déconnecter tous les autres appareils", deconnecterAutres)),
      App.el("section", { class: "param-section" },
        App.el("h3", { class: "titre-section" }, "Mes données"),
        ligne("⬇️", "Télécharger mes données", "Tout ce que le serveur garde sur toi (JSON)", telechargerDonnees),
        ligne("📄", "Politique de confidentialité", "Ce qui est gardé, pourquoi et combien de temps", () => window.open(lienPolitique(), "_blank", "noopener")),
        App.el("p", { class: "aide petit" }, info.liens_partage + " lien" + (info.liens_partage > 1 ? "s" : "") + " de partage actif" + (info.liens_partage > 1 ? "s" : "") + " · " + pluriel(info.appareils_push, "appareil") + " avec rappels push.")),
      App.el("section", { class: "param-section" },
        App.el("h3", { class: "titre-section" }, "Zone sensible"),
        ligne("🗑", "Supprimer mon compte", "Efface le compte et les données du serveur", supprimer, true)),
    ]);
  }

  return { ouvrir: ouvrir, afficherCode: afficherCode, recuperation: recuperation, lienPolitique: lienPolitique };
})();
