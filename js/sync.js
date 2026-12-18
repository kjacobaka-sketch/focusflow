"use strict";

// Bouton « Se connecter avec Google » : fond blanc et logo officiel, comme le demande Google
function boutonGoogle(action) {
  const logo = App.el("span", { class: "bouton-google-logo", "aria-hidden": "true" });
  logo.innerHTML = '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
  return App.el("button", { type: "button", class: "bouton-google", onclick: action },
    logo, App.el("span", null, "Se connecter avec Google"));
}

/* =====================================================
   sync.js : synchronisation entre appareils avec le serveur (serveur/main.py)
   Principe : on télécharge la version du serveur, on la fusionne avec la nôtre
   (la page modifiée en dernier gagne), puis on renvoie le résultat.
   ===================================================== */

App.Sync = (function () {
  const CLE = "mes-blocs-sync";
  const $ = (id) => document.getElementById(id);

  let config = lireConfig();
  const estConnecte = () => !!(config.token || (config.mode === "cloud" && config.nom));
  const enLigne = () => config.mode === "cloud";
  let enCours = false;
  let encore = false;          // une nouvelle synchro est demandée pendant qu'une autre tourne
  let minuteur = null;
  let applique = false;        // vrai pendant qu'on applique des données venues du serveur
  let echecs = 0;              // échecs successifs : sert à espacer les nouveaux essais
  let etat = { code: estConnecte() ? "attente" : "deconnecte", message: "" };

  function lireConfig() {
    const defaut = { url: "", token: "", nom: "", version: 0, auto: true, mode: "" };
    try { return Object.assign(defaut, JSON.parse(localStorage.getItem(CLE) || "{}")); } catch (erreur) { return defaut; }
  }
  function ecrireConfig() {
    try { localStorage.setItem(CLE, JSON.stringify(config)); } catch (erreur) { /* ignoré */ }
  }

  const base = () => String(config.url || "").trim().replace(/\/+$/, ""); // "" = le serveur qui a servi l'appli

  async function requete(methode, chemin, corps, avecJeton, delaiMs) {
    const entetes = { "Content-Type": "application/json" };
    if (avecJeton !== false && config.token) entetes.Authorization = "Bearer " + config.token;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), delaiMs || 35000) : null;
    try {
      const reponse = await fetch(base() + "/api" + chemin, {
        method: methode,
        headers: entetes,
        body: corps ? JSON.stringify(corps) : undefined,
        signal: ctrl ? ctrl.signal : undefined,
      });
      let donnees = null;
      try { donnees = await reponse.json(); } catch (erreur) { /* pas de JSON */ }
      return { statut: reponse.status, donnees: donnees };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Lecture et écriture : serveur FastAPI, ou Firebase en mode « cloud »
  async function distantLire() {
    if (!enLigne()) return requete("GET", "/donnees");
    try {
      const r = await App.Cloud.lire();
      return { statut: 200, donnees: { donnees: r.donnees, version: r.version } };
    } catch (erreur) {
      if (erreur.statut === 401) return { statut: 401, donnees: null };
      throw erreur;
    }
  }

  async function distantEcrire(fusion, versionBase) {
    if (!enLigne()) return requete("PUT", "/donnees", { base_version: versionBase, donnees: versServeur(fusion) });
    try {
      const v = await App.Cloud.ecrire(versServeur(fusion), versionBase);
      return { statut: 200, donnees: { version: v } };
    } catch (erreur) {
      if (erreur.conflit) return { statut: 409, donnees: null };
      if (erreur.statut === 401) return { statut: 401, donnees: null };
      throw erreur;
    }
  }

  const messageErreur = (r) => (r.donnees && typeof r.donnees.detail === "string" ? r.donnees.detail
    : r.donnees && Array.isArray(r.donnees.detail) ? "Nom (3 caractères minimum, sans espace) ou mot de passe (8 caractères minimum) invalide"
    : "Erreur du serveur (" + r.statut + ")");


  /* ---------- État affiché ---------- */

  function majEtat(code, message) {
    etat = { code: code, message: message || "" };
    const point = $("etat-sync");
    if (point) {
      point.dataset.etat = code;
      point.title = message || "";
    }
    const texte = $("texte-sync");
    if (texte) texte.textContent = estConnecte() ? (code === "sync" ? "Synchronisation…" : code === "ok" ? "Synchronisé" : code === "hors-ligne" ? "Hors ligne" : code === "attente" ? "En attente d'envoi" : code === "erreur" ? "Erreur" : "Synchronisation") : "Synchronisation";
    const dansFeuille = $("sync-statut");
    if (dansFeuille) dansFeuille.textContent = message || "";
  }

  const heure = () => new Date().toLocaleTimeString(App.locale, { hour: "2-digit", minute: "2-digit" });


  /* ---------- Comparaison et application ---------- */

  // Empreinte d'un ensemble de données, indépendante de l'ordre des pages
  function empreinte(d) {
    return JSON.stringify([
      [...d.pages].sort((a, b) => (a.id < b.id ? -1 : 1)),
      d.corbeille.map((e) => e.id).sort(),
      Object.keys(d.supprimees).sort().map((k) => [k, d.supprimees[k]]),
      d.stats,
    ]);
  }

  const copieLocale = () => App.normaliser(Object.assign(JSON.parse(JSON.stringify(App.donneesExportables())), { __sansDemo: true }));
  const versServeur = (d) => ({ format: "mes-blocs", version: 3, pages: d.pages, corbeille: d.corbeille, supprimees: d.supprimees, stats: d.stats });

  // Applique des données venues du serveur sans perdre le curseur de l'utilisateur
  function appliquer(fusion) {
    const curseur = App.curseurActuel();
    applique = true;
    App.appliquerDonnees(fusion, { sansMaj: true, afficher: false });
    if (App.afficherEntete) {
      App.afficherEntete();
      App.afficherBlocs(null);
      App.afficherPages();
      App.Vues.afficherBoutons();
      if (curseur) App.focaliser(curseur.id, curseur.pos);
    }
    applique = false;
  }


  /* ---------- Synchronisation ---------- */

  async function synchroniser(manuel) {
    if (!estConnecte()) return;
    if (enCours) { encore = true; return; }
    enCours = true;
    majEtat("sync", "Synchronisation…");
    try {
      if (App.ImagesDB) await App.ImagesDB.pret();
      for (let essai = 0; essai < 4; essai++) {
        const lu = await distantLire();
        if (lu.statut === 401) { deconnecterLocalement("Session expirée : reconnecte-toi"); return; }
        if (lu.statut !== 200) throw new Error(messageErreur(lu));

        const distant = lu.donnees.donnees
          ? App.normaliser(Object.assign({}, lu.donnees.donnees, { __sansDemo: true })) : null;
        const local = copieLocale();
        const fusion = distant ? App.fusionner(local, distant) : local;
        const recu = empreinte(fusion) !== empreinte(local);
        if (recu) appliquer(fusion);
        if (recu && config.enAttente && distant) App.Toast.afficher("Modifications d'un autre appareil fusionnées");

        if (distant && empreinte(fusion) === empreinte(distant)) { // le serveur est déjà à jour
          config.version = lu.donnees.version;
          ecrireConfig();
          break;
        }
        const envoi = await distantEcrire(fusion, lu.donnees.version);
        if (envoi.statut === 200) { config.version = envoi.donnees.version; ecrireConfig(); break; }
        if (envoi.statut === 409) continue; // un autre appareil a écrit entre-temps : on recommence
        if (envoi.statut === 401) { deconnecterLocalement("Session expirée : reconnecte-toi"); return; }
        throw new Error(messageErreur(envoi));
      }
      config.enAttente = false; config.attenteDepuis = 0; config.dernierEnvoi = Date.now(); ecrireConfig();
      echecs = 0;
      majEtat("ok", "Synchronisé à " + heure());
      if (manuel) App.Toast.afficher("Synchronisé");
    } catch (erreur) {
      const horsLigne = erreur instanceof TypeError; // fetch échoue : pas de réseau ou serveur injoignable
      majEtat(horsLigne ? "hors-ligne" : "erreur", horsLigne ? "Serveur injoignable (hors ligne ?)" : App.messageErreur(erreur, "Synchronisation impossible pour le moment"));
      echecs++;
      if (estConnecte() && config.auto && navigator.onLine) planifier(Math.min(5 * 60000, 15000 * 2 ** Math.min(echecs - 1, 5)));
      if (manuel) App.Toast.afficher(horsLigne ? "Serveur injoignable" : App.messageErreur(erreur, "Synchronisation impossible pour le moment"));
    } finally {
      enCours = false;
      if (encore) { encore = false; planifier(1500); }
    }
  }

  function planifier(delai) {
    if (!estConnecte() || !config.auto) return;
    clearTimeout(minuteur);
    minuteur = setTimeout(() => synchroniser(false), delai);
  }

  function deconnecterLocalement(message) {
    if (enLigne() && App.Cloud) App.Cloud.deconnecter().catch(() => { /* déjà déconnecté */ });
    config.token = "";
    config.mode = "";
    config.nom = "";
    config.version = 0;
    ecrireConfig();
    majEtat("deconnecte", message || "");
    if (message) App.Toast.afficher(message);
  }

  // À chaque sauvegarde locale, on synchronise 3 secondes après la dernière modification
  App.ecouteurs.push(() => {
    if (applique || !estConnecte()) return;
    if (!config.enAttente) { config.enAttente = true; config.attenteDepuis = Date.now(); ecrireConfig(); }
    if (!navigator.onLine) majEtat("hors-ligne", "Hors ligne : tes modifications sont gardées sur cet appareil");
    else if (!enCours) majEtat("attente", "Modifications en attente d'envoi…");
    planifier(3000);
  });

  // Toutes les 20 s (appli visible), on demande au serveur son numéro de version : c'est minuscule.
  // Si un autre appareil a écrit, on synchronise ; sinon rien d'autre n'est téléchargé.
  async function verifierNouveautes() {
    if (!estConnecte() || !config.auto || enCours || document.hidden || !navigator.onLine) return;
    if (enLigne()) {   // Firebase : on relit au plus une fois par minute (quotas gratuits)
      if (Date.now() - dernierControleEnLigne > 60000) { dernierControleEnLigne = Date.now(); synchroniser(false); }
      return;
    }
    try {
      const r = await requete("GET", "/version", null, true, 10000);
      if (r.statut === 401) { deconnecterLocalement("Session expirée : reconnecte-toi"); return; }
      if (r.statut === 200 && r.donnees && r.donnees.version !== config.version) synchroniser(false);
      else if (r.statut === 200 && etat.code === "hors-ligne") majEtat("ok", "Synchronisé à " + heure());
    } catch (erreur) { if (etat.code !== "attente") majEtat("hors-ligne", "Serveur injoignable (hors ligne ?)"); }
  }
  let dernierControleEnLigne = 0;
  setInterval(verifierNouveautes, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { planifier(300); verifierNouveautes(); } });
  window.addEventListener("online", () => planifier(300));
  window.addEventListener("offline", () => { if (estConnecte()) majEtat("hors-ligne", "Hors ligne : tes modifications sont gardées sur cet appareil"); });


  /* ---------- Fenêtre de connexion ---------- */

  function ouvrir() {
    document.body.classList.remove("menu-ouvert");
    if (estConnecte()) ouvrirConnecte();
    else ouvrirConnexion();
  }

  function ouvrirConnexion() {
    const url = App.el("input", { type: "url", value: config.url, placeholder: "ex. https://focusflow-sync.onrender.com (ou vide si même serveur)", autocomplete: "off", "aria-label": "Adresse du serveur" });
    const nom = App.el("input", { type: "text", placeholder: "ex. manou", autocomplete: "username", autocapitalize: "none", "aria-label": "Nom d'utilisateur" });
    const mdp = App.el("input", { type: "password", placeholder: "8 caractères minimum", autocomplete: "current-password", "aria-label": "Mot de passe" });
    const message = App.el("p", { class: "erreur-form", id: "sync-statut", role: "alert" });
    const infoTest = App.el("p", { class: "aide petit" });

    function verifierAdresse() {
      const adresse = url.value.trim();
      if (adresse && !/^https?:\/\//i.test(adresse)) { message.textContent = "L'adresse doit commencer par http:// ou https://"; return null; }
      if (adresse.startsWith("http://") && location.protocol === "https:" && !/^http:\/\/(localhost|127\.)/.test(adresse)) {
        message.textContent = "Cette appli est en https : le serveur doit l'être aussi.";
        return null;
      }
      return adresse;
    }

    async function testerServeur() {
      message.textContent = "";
      const adresse = verifierAdresse();
      if (adresse === null) return;
      config.url = adresse;
      infoTest.textContent = "⏳ Contact du serveur en cours… (peut prendre 20-30 s si Render sort de veille)";
      try {
        const r = await requete("GET", "/sante", null, false, 35000);
        if (r.statut === 200) {
          ecrireConfig();
          infoTest.textContent = "Serveur en ligne et prêt !";
        } else {
          infoTest.textContent = "";
          message.textContent = "Le serveur a répondu avec le code " + r.statut + ".";
        }
      } catch (e) {
        infoTest.textContent = "";
        message.textContent = "Serveur injoignable. Vérifie l'URL ou lance main.py.";
      }
    }

    async function valider(chemin) {
      message.textContent = "";
      const adresse = verifierAdresse();
      if (adresse === null) return;
      config.url = adresse;
      infoTest.textContent = "⏳ Connexion au serveur…";
      try {
        const r = await requete("POST", chemin, { nom: nom.value.trim(), mot_de_passe: mdp.value }, false, 35000);
        infoTest.textContent = "";
        if (r.statut !== 200) { message.textContent = messageErreur(r); return; }
        config.token = r.donnees.token;
        config.nom = r.donnees.nom;
        config.version = 0;
        ecrireConfig();
        if (r.donnees.code_secours) App.Compte.afficherCode(r.donnees.code_secours, premiereSynchro);   // nouveau compte : le code est montré une seule fois
        else await premiereSynchro();
      } catch (erreur) {
        infoTest.textContent = "";
        message.textContent = "Serveur injoignable. Vérifie l'adresse et que le serveur FastAPI est lancé.";
      }
    }

    // Charge Firebase pendant que le volet s'ouvre : la fenêtre de connexion s'ouvre alors sans délai après le clic
    if (App.Cloud && App.Cloud.precharger) App.Cloud.precharger();
    App.Feuille.ouvrir("Synchronisation", [
      App.el("p", { class: "aide" }, "Retrouve tes pages sur tous tes appareils. Le plus simple : connecte-toi avec ton compte Google."),
      boutonGoogle(connecterGoogle),
      boutonsAutres(),
      App.el("p", { class: "aide petit" }, "Ou avec une adresse e-mail :"),
      formulaireEmail(),
      App.el("p", { class: "aide petit" }, "Ou utilise ton propre serveur, ci-dessous :"),
      App.el("div", { class: "champ-form" }, App.el("label", null, "Adresse du serveur (Render ou local)"), url),
      App.el("div", { class: "champ-form" }, App.el("label", null, "Nom d'utilisateur"), nom),
      App.el("div", { class: "champ-form" }, App.el("label", null, "Mot de passe"), mdp),
      infoTest,
      message,
      App.el("p", { class: "aide petit" }, "En créant un compte, tu acceptes la ",
        App.el("a", { href: "#", onclick: (e) => { e.preventDefault(); const a = verifierAdresse(); if (a === null) return; config.url = a; window.open(App.Compte.lienPolitique(), "_blank", "noopener"); } }, "politique de confidentialité"),
        ". Tes pages sont stockées sur le serveur sans chiffrement de bout en bout."),
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: () => valider("/connexion") }, "Se connecter"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => valider("/inscription") }, "Créer un compte"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: testerServeur }, "Tester le serveur")),
      App.el("button", { type: "button", class: "lien-discret", onclick: () => { const a = verifierAdresse(); if (a === null) return; config.url = a; App.Compte.recuperation(nom.value.trim()); } }, "Mot de passe oublié ?"),
    ]);
  }

  // Connexion avec Google : les pages sont alors gardées dans Firebase
  // methode : "google", "github", "microsoft" ou "email" (extra = { email, mdp, creer })
  async function connecterAvec(methode, extra) {
    try {
      majEtat("sync", "Connexion…");
      const r = await App.Cloud.connecter(methode, extra);
      config.mode = "cloud";
      config.token = "";
      config.url = "";
      config.nom = r.nom;
      config.version = 0;
      ecrireConfig();
      App.Feuille.fermer();
      await premiereSynchro();
    } catch (erreur) {
      majEtat("erreur", "");
      const annule = erreur && (erreur.code === "auth/popup-closed-by-user" || erreur.code === "auth/cancelled-popup-request");
      App.Toast.afficher(annule ? "Connexion annulée" : messageConnexion(erreur));
    }
  }

  function connecterGoogle() { return connecterAvec("google"); }

  // Message clair pour les erreurs de connexion Firebase
  function messageConnexion(erreur) {
    const codes = {
      "auth/invalid-credential": "Adresse ou mot de passe incorrect",
      "auth/wrong-password": "Mot de passe incorrect",
      "auth/user-not-found": "Aucun compte avec cette adresse",
      "auth/email-already-in-use": "Un compte existe déjà avec cette adresse",
      "auth/weak-password": "Mot de passe trop court (6 caractères minimum)",
      "auth/invalid-email": "Adresse e-mail invalide",
      "auth/operation-not-allowed": "Ce mode de connexion n'est pas encore activé",
      "auth/account-exists-with-different-credential": "Ce compte existe déjà avec un autre mode de connexion",
      "auth/network-request-failed": "Pas de connexion internet",
      "auth/popup-closed-by-user": "La fenêtre de connexion a été fermée avant la fin",
      "auth/cancelled-popup-request": "La fenêtre de connexion a été fermée avant la fin",
      "auth/popup-blocked": "Autorise les fenêtres pop-up pour ce site, puis réessaie",
      "auth/too-many-requests": "Trop de tentatives. Attends quelques minutes, puis réessaie",
    };
    return codes[erreur && erreur.code] || "Connexion impossible pour le moment. Réessaie.";
  }

  // Formulaire e-mail + mot de passe (connexion ou création de compte)
  function formulaireEmail() {
    const email = App.el("input", { type: "email", autocomplete: "email", placeholder: "toi@exemple.com", "aria-label": "Adresse e-mail" });
    const mdp = App.el("input", { type: "password", autocomplete: "current-password", placeholder: "Mot de passe", "aria-label": "Mot de passe" });
    const envoyer = (creer) => {
      const adresse = email.value.trim();
      if (!adresse || !mdp.value) { App.Toast.afficher("Entre ton adresse et ton mot de passe"); return; }
      connecterAvec("email", { email: adresse, mdp: mdp.value, creer: creer });
    };
    return App.el("div", { class: "formulaire-email" },
      App.el("div", { class: "champ-form" }, App.el("label", null, "Adresse e-mail"), email),
      App.el("div", { class: "champ-form" }, App.el("label", null, "Mot de passe"), mdp),
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: () => envoyer(false) }, "Se connecter"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => envoyer(true) }, "Créer un compte")));
  }

  // Autres façons de se connecter (fenêtre GitHub)
  function boutonsAutres() {
    const bouton = (texte, methode) => {
      const logo = App.el("span", { class: "bouton-google-logo", "aria-hidden": "true" });
      logo.innerHTML = '<svg width="18" height="18" viewBox="0 0 16 16" fill="#24292f"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
      return App.el("button", { type: "button", class: "bouton-google bouton-autre", onclick: () => connecterAvec(methode) }, logo, App.el("span", null, texte));
    };
    return App.el("div", { class: "bouton-autres" },
      bouton("Se connecter avec GitHub", "github"));
  }

  // Une session vient d'être ouverte (connexion, inscription ou récupération du compte)
  async function demarrerSession(donnees) {
    config.token = donnees.token;
    config.nom = donnees.nom;
    config.version = 0;
    ecrireConfig();
    await premiereSynchro();
  }

  // Première connexion : on demande quoi faire si le serveur contient déjà des données
  async function premiereSynchro() {
    const lu = await distantLire();
    if (lu.statut !== 200) { await synchroniser(true); ouvrirConnecte(); return; }
    if (!lu.donnees.donnees) { await synchroniser(true); ouvrirConnecte(); return; }

    const distant = App.normaliser(Object.assign({}, lu.donnees.donnees, { __sansDemo: true }));
    App.Feuille.ouvrir("Ce compte contient déjà des pages", [
      App.el("p", null, "Le serveur a " + distant.pages.length + " page" + (distant.pages.length > 1 ? "s" : "") + ". Que faire des pages de cet appareil ?"),
      App.el("div", { class: "actions colonne" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: async () => { await synchroniser(true); ouvrirConnecte(); } }, "Fusionner les deux"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: async () => {
          App.appliquerDonnees(distant, { sansMaj: true });
          config.version = lu.donnees.version;
          ecrireConfig();
          majEtat("ok", "Synchronisé à " + heure());
          ouvrirConnecte();
        } }, "Utiliser celles du serveur (efface cet appareil)")),
    ]);
  }

  function ouvrirConnecte() {
    const auto = App.el("input", { type: "checkbox", checked: !!config.auto, onchange: () => { config.auto = auto.checked; ecrireConfig(); if (config.auto) planifier(300); } });
    const statut = App.el("p", { class: "aide", id: "sync-statut" }, etat.message);
    const formatHeure = (t) => new Date(t).toLocaleTimeString(App.locale, { hour: "2-digit", minute: "2-digit" });
    const bilan = config.enAttente
      ? "⏳ Modifications non envoyées depuis " + formatHeure(config.attenteDepuis || Date.now()) + "."
      : "✅ Tout est envoyé" + (config.dernierEnvoi ? " (dernier envoi à " + formatHeure(config.dernierEnvoi) + ")" : "") + ".";

    App.Feuille.ouvrir("Synchronisation", [
      App.el("p", null, "Connecté en tant que ", App.el("strong", null, config.nom), enLigne() ? " avec Google" : config.url ? " sur " + config.url : " (ce serveur)"),
      statut,
      App.el("p", { class: "aide", "data-notr": "" }, bilan),
      App.el("label", { class: "case-form" }, auto, " Synchroniser automatiquement"),
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-primaire", onclick: () => synchroniser(true) }, "Synchroniser maintenant"),
        App.el("button", { type: "button", class: "btn-secondaire", onclick: async () => {
          if (!enLigne()) { try { await requete("POST", "/deconnexion"); } catch (erreur) { /* hors ligne : on se déconnecte quand même ici */ } }
          deconnecterLocalement("Déconnecté");
          App.Feuille.fermer();
        } }, "Se déconnecter")),
      App.el("p", { class: "aide petit" }, "Tes pages restent sur cet appareil après la déconnexion. Seul le lien avec le serveur est coupé."),
      App.el("button", { type: "button", class: "ligne-action", onclick: () => App.Compte.ouvrir() },
        App.el("span", { class: "ligne-icone" }, "🔒"),
        App.el("span", { class: "ligne-texte" }, App.el("strong", null, "Compte et confidentialité"), App.el("small", null, "Mot de passe, code de secours, mes données, suppression")),
        App.el("span", { class: "ligne-droite" }, "›")),
    ]);
  }

  // Fermer l'onglet alors que des modifications ne sont pas encore envoyées : on demande confirmation
  window.addEventListener("beforeunload", (e) => {
    if (estConnecte() && config.enAttente) { e.preventDefault(); e.returnValue = ""; }
  });

  // Première ouverture : proposer la connexion, une seule fois, après la présentation de l'app
  function proposerConnexion() {
    try { if (localStorage.getItem("focusflow-connexion-vue") || estConnecte()) return; } catch (erreur) { return; }
    const attendre = () => {
      if (App.Feuille.ouverte()) return setTimeout(attendre, 1000);
      try { localStorage.setItem("focusflow-connexion-vue", "1"); } catch (erreur) { /* ignoré */ }
      App.Feuille.ouvrir(App.g ? App.g("Bienvenue") : "Bienvenue", [
        App.el("p", null, "Retrouve tes pages sur tous tes appareils."),
        App.el("p", { class: "aide" }, "Connecte-toi avec ton compte Google pour synchroniser tes pages entre ton PC et ton téléphone. Sans compte, tout reste sur cet appareil."),
        App.el("div", { class: "actions colonne" },
          boutonGoogle(() => connecterGoogle()),
          App.el("button", { type: "button", class: "btn-secondaire", onclick: () => App.Feuille.fermer() }, "Continuer sans compte")),
      ]);
    };
    setTimeout(attendre, 1500);
  }

  majEtat(etat.code, "");
  proposerConnexion();
  if (estConnecte()) setTimeout(() => { if (enLigne()) App.Cloud.charger().catch(() => { /* hors ligne : réessai plus tard */ }); synchroniser(false); }, 1200);

  return { synchroniser: synchroniser, ouvrir: ouvrir, connecterGoogle: connecterGoogle, connecterAvec: connecterAvec, appel: requete, erreur: messageErreur, deconnecter: deconnecterLocalement, demarrerSession: demarrerSession, jeton: () => config.token, adresse: () => base() || location.origin, connecte: () => estConnecte(),
    serveur: () => !!config.token, infos: () => ({ connecte: estConnecte(), serveur: !!config.token, nom: config.nom, etat: etat }) };
})();
