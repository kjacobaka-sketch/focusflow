"use strict";

/* =====================================================
   parametres.js : le menu Paramètres
   Profil, synchronisation, apparence, éditeur, rappels, données, application
   ===================================================== */

App.Parametres = (function () {
  const THEMES = [["auto", "Auto"], ["clair", "Clair"], ["sombre", "Sombre"]];

  const PALETTES = [["neutre", "Neutre"], ["ardoise", "Ardoise"], ["chaud", "Chaud"], ["noir", "Noir"]];
  const POLICES = [["systeme", "Système"], ["arrondie", "Arrondie"], ["serif", "Serif"], ["mono", "Mono"]];
  const AIDE_PALETTE = {
    neutre: "Gris doux, classique", ardoise: "Gris bleuté, plus tech", chaud: "Tons crème, agréable à lire",
    noir: "Noir profond en thème sombre (économise la batterie sur écran OLED)",
  };

  const SOUS_TITRE_THEME = {
    auto: "Suit le réglage de ton téléphone ou de ton ordinateur",
    clair: "Toujours clair", sombre: "Toujours sombre",
  };

  const RACCOURCIS = [
    ["/", "choisir le type d'un bloc"],
    ["Entrée", "nouveau bloc"],
    ["Tab · Maj+Tab", "décaler un bloc"],
    ["# · ## · - · [] · > · 1.", "titre, liste, tâche, citation… en début de ligne"],
    ["---", "séparateur (puis Entrée)"],
    ["[[", "lier une autre page (liens retour en bas de page)"],
    ["Ctrl+K", "palette de commandes : pages, tâches, actions"],
    ["Ctrl+S", "synchroniser ou sauvegarder"],
    ["Ctrl+Z · Ctrl+Y", "annuler · rétablir"],
    ["Ctrl+B · I · U", "gras · italique · souligné"],
    ["Échap", "fermer un menu, quitter le focus"],
  ];

  // Une ligne cliquable : icône, titre, sous-titre, et un petit texte à droite
  function ligne(icone, titre, sousTitre, action, droite) {
    return App.el("button", { type: "button", class: "ligne-action", onclick: action },
      App.el("span", { class: "ligne-icone" }, icone),
      App.el("span", { class: "ligne-texte" }, App.el("strong", null, titre), sousTitre ? App.el("small", null, sousTitre) : null),
      droite ? App.el("span", { class: "ligne-droite" }, droite) : null);
  }

  // Nombre borné (durées du minuteur)
  const borne = (valeur, min, max, defaut) => {
    const n = Math.round(Number(valeur));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defaut;
  };

  // « il y a 3 min », à partir d'une date en millisecondes
  function tempsEcoule(ms) {
    if (!ms) return "Pas encore synchronisé";
    const min = Math.round((Date.now() - ms) / 60000);
    if (min < 1) return "À l'instant";
    if (min < 60) return "Il y a " + min + " min";
    return "Il y a " + Math.round(min / 60) + " h";
  }

  // Interrupteur qui lance une action (activer ou désactiver), puis rafraîchit la page
  function interrupteur(titre, aide, actif, action) {
    const bouton = App.el("input", {
      type: "checkbox", role: "switch", checked: actif === true,
      onchange: async () => {
        bouton.disabled = true;
        try { await action(bouton.checked); } catch (e) { App.Toast.afficher("Action impossible pour le moment."); }
        ouvrir();
      },
    });
    return App.el("label", { class: "ligne-interrupteur" },
      App.el("span", { class: "ligne-texte" }, App.el("strong", null, titre), aide ? App.el("small", null, aide) : null),
      bouton);
  }

  function section(titre, ...contenu) {
    return App.el("section", { class: "param-section" }, App.el("h3", { class: "titre-section" }, titre), ...contenu);
  }

  /* ----- Menu à deux volets : sections groupées à gauche, réglages à droite ----- */
  const GROUPES = [
    [["compte", "◉", "Profil"], ["synchro", "⇄", "Synchronisation"]],
    [["apparence", "◐", "Apparence"], ["editeur", "≡", "Éditeur et texte"], ["rappels", "◔", "Rappels"]],
    [["focus", "◎", "Mode Focus"]],
    [["donnees", "◫", "Données"]],
    [["application", "✦", "Application"]],
  ];
  const ACCENTS = [["violet", "Violet", "#6366f1"], ["bleu", "Bleu", "#3b82f6"], ["emeraude", "Émeraude", "#10b981"], ["orange", "Orange", "#f97316"], ["rose", "Rose", "#ec4899"]];
  const CARTE_PALETTE = { neutre: "Gris doux", ardoise: "Gris bleuté", chaud: "Tons crème", noir: "Noir profond" };
  const CLE_PHOTO = "focusflow-photo";
  let onglet = "compte";   // mémorise le dernier volet ouvert pendant la session
  // Icônes de lignes (téléphone) : traits fins, même style que l'application mobile de Claude
  const ICONES_RM = {
    compte: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    synchro: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 9"/><path d="M20 4v5h-5"/><path d="M20 12a8 8 0 0 1-13.7 5.6L4 15"/><path d="M4 20v-5h5"/>',
    apparence: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/><path d="M12 4a8 8 0 0 1 0 16" fill="currentColor"/>',
    editeur: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    rappels: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
    donnees: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
    application: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
    deconnexion: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  };
  function iconeRm(cle) {
    const span = App.el("span", { class: "rm-icone", "aria-hidden": "true" });
    span.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + (ICONES_RM[cle] || "") + "</svg>";
    return span;
  }

  let detail = false;      // sur téléphone : false = liste des sections, true = une section ouverte

  function photoLocale() {
    try { return localStorage.getItem(CLE_PHOTO); } catch (e) { return null; }
  }

  // Une ligne de type « libellé à gauche, valeur ou bouton à droite », séparée par un trait
  function ligneCompte(titre, aide, droite) {
    return App.el("div", { class: "ligne-compte" },
      App.el("div", { class: "ligne-compte-texte" }, App.el("strong", null, titre), aide ? App.el("small", null, aide) : null),
      App.el("div", { class: "ligne-compte-droite" }, droite));
  }

  // Un réglage : titre, aide courte, puis son contrôle
  function reglage(titre, aide, ...controle) {
    return App.el("div", { class: "reglage" },
      App.el("div", { class: "reglage-tete" }, App.el("strong", null, titre), aide ? App.el("small", null, aide) : null),
      ...controle);
  }

  // Petit sélecteur à plusieurs boutons (langue, palette, police)
  function segment(nom, liste, actuel, onchoix, variante) {
    return App.el("div", { class: "segment" + (variante ? " " + variante : ""), role: "radiogroup", "aria-label": nom },
      liste.map(([valeur, libelle]) => App.el("button", {
        type: "button", role: "radio", "aria-checked": String(actuel === valeur), class: actuel === valeur ? "actif" : "",
        "data-valeur": valeur, onclick: () => onchoix(valeur),
      }, libelle)));
  }

  // Carte cliquable avec un aperçu visuel
  function carte(actif, onclick, apercu, titre, sousTitre) {
    return App.el("button", { type: "button", role: "radio", "aria-checked": String(actif), class: "carte-choix" + (actif ? " actif" : ""), onclick },
      apercu, App.el("strong", null, titre), sousTitre ? App.el("small", null, sousTitre) : null);
  }

  function apercuTheme(cle) {
    return App.el("span", { class: "apercu-theme apercu-" + cle, "aria-hidden": "true" },
      App.el("i", { class: "barre-haut" }), App.el("i", { class: "barre-court" }));
  }

  function apercuPalette(cle) {
    return App.el("span", { class: "pastilles pal-" + cle, "aria-hidden": "true" }, App.el("i"), App.el("i"), App.el("i"));
  }

  function ouvrir(ongletChoisi) {
    if (ongletChoisi) onglet = ongletChoisi;
    document.body.classList.remove("menu-ouvert");
    App.Feuille.marquerParametres(true);

    const reglages = App.etat.reglages;
    const themeActuel = App.etat.theme;
    const rafraichir = () => ouvrir();

    const compact = App.el("input", {
      type: "checkbox", role: "switch", checked: reglages.compact === true,
      onchange: () => { reglages.compact = compact.checked; App.sauver(); App.appliquerApparence(); },
    });
    const animations = App.el("input", {
      type: "checkbox", role: "switch", checked: reglages.animations !== false,
      onchange: () => { reglages.animations = animations.checked; App.sauver(); App.appliquerAnimations(); },
    });

    const nbCorbeille = App.etat.corbeille.length;
    const infosSync = App.Sync.infos();
    const rappelsActifs = App.Rappels.actifs();
    const pushActif = App.Push.actif();

    let installation;
    if (App.Installation.dejaInstallee()) {
      installation = App.el("p", { class: "aide" }, "L'appli est installée sur cet appareil.");
    } else if (App.Installation.disponible()) {
      installation = ligne("◔", "Installer l'appli", "L'ajouter à l'écran d'accueil, comme une vraie appli", async () => {
        await App.Installation.lancer();
        ouvrir();
      }, "Installer");
    } else if (location.protocol === "file:") {
      installation = App.el("p", { class: "aide" },
        "En mode fichier local, FocusFlow fonctionne déjà 100 % hors ligne. Pour l'installer comme application sur ton écran d'accueil, ouvre ce fichier via une adresse https (ex. GitHub Pages) ou localhost, puis choisis « Installer l'application » dans le menu du navigateur.");
    } else {
      installation = App.el("p", { class: "aide" },
        "Pour installer l'appli : ouvre le menu du navigateur (⋮ ou Partager) puis choisis « Installer l'application » ou « Sur l'écran d'accueil ».");
    }

    const pane = {
      compte: () => {
        const c = (App.Cloud && App.Cloud.compte && App.Cloud.compte()) || {};
        const nom = c.nom || infosSync.nom || "Mon compte";
        const photo = photoLocale();
        return [
          App.el("h2", { class: "reglages-titre" }, "Profil"),
          App.el("p", { class: "reglages-sous" }, "Ce qui te représente sur ton compte FocusFlow"),
          App.el("div", { class: "groupe-lignes" },
            ligneCompte("Photo de profil", "Visible dans le menu, synchronisée avec ton compte",
              App.el("div", { class: "photo-ligne" },
                App.el("span", { class: "photo-apercu" + (photo ? "" : " sans-photo"), "aria-hidden": "true" },
                  photo ? App.el("img", { src: photo, alt: "" }) : nom.trim().charAt(0).toUpperCase() || "?"),
                App.el("button", { type: "button", class: "btn-secondaire petit", onclick: () => document.getElementById("compte-photo").click() }, "Changer"),
                photo ? App.el("button", { type: "button", class: "btn-secondaire petit", onclick: () => document.getElementById("compte-photo-retirer").click() }, "Retirer") : null)),
            ligneCompte("Nom", null, App.el("span", { class: "valeur" }, nom)),
            ligneCompte("Adresse e-mail", null, App.el("span", { class: "valeur" }, c.email || "Non renseignée"))),
          App.el("div", { class: "groupe-lignes" },
            ligneCompte("Se déconnecter", "Tes pages restent sur cet appareil jusqu'à la prochaine connexion",
              App.el("button", { type: "button", class: "btn-secondaire petit danger", onclick: () => { App.Feuille.fermer(); App.Sync.deconnecter("Déconnecté"); } }, "Se déconnecter"))),
        ];
      },
      synchro: () => [
        App.el("h2", { class: "reglages-titre" }, "Synchronisation"),
        App.el("p", { class: "reglages-sous" }, "Tes pages sur tous tes appareils"),
        ligne("⇄", "Synchronisation", infosSync.connecte ? "Connecté en tant que " + infosSync.nom : "Retrouve tes pages sur ton téléphone et ton ordinateur", () => App.Sync.ouvrir(),
          infosSync.connecte ? App.el("span", { class: "point-etat", "data-etat": infosSync.etat.code, title: infosSync.etat.message }) : "›"),
      ],
      rappels: () => [
        App.el("h2", { class: "reglages-titre" }, "Rappels"),
        App.el("p", { class: "reglages-sous" }, "Des notifications à l'heure de tes tâches"),
        interrupteur("Rappels des tâches",
          rappelsActifs ? "Une notification à l'heure des tâches (appli ouverte)" : "Seul un message dans l'appli s'affiche",
          rappelsActifs, async (activer) => {
            if (activer) await App.Rappels.activer();
            else App.Rappels.desactiver();
          }),
        interrupteur("Rappels même appli fermée",
          infosSync.serveur
            ? (pushActif ? "Le serveur t'envoie la notification" : "Le serveur t'envoie la notification à l'heure, téléphone verrouillé")
            : "Demande la synchronisation et une adresse https",
          pushActif, async (activer) => {
            if (activer) await App.Push.activer();
            else await App.Push.desactiver();
          }),
      ],
      apparence: () => [
        App.el("h2", { class: "reglages-titre" }, "Apparence et thème"),
        App.el("p", { class: "reglages-sous" }, "Personnalise l'ambiance de ton espace de travail"),
        reglage("Langue de l'interface", "Traduction des menus et raccourcis",
          segment("Langue", Object.keys(App.LANGUES).map((code) => [code, App.LANGUES[code]]), App.langue, (code) => App.definirLangue(code))),
        reglage("Mode d'affichage", SOUS_TITRE_THEME[themeActuel],
          App.el("div", { class: "cartes-choix", role: "radiogroup", "aria-label": "Mode d'affichage" },
            THEMES.map(([cle, nom]) => carte(themeActuel === cle, () => { App.definirTheme(cle); rafraichir(); }, apercuTheme(cle), nom)))),
        reglage("Palette de couleurs", AIDE_PALETTE[reglages.palette],
          App.el("div", { class: "cartes-choix", role: "radiogroup", "aria-label": "Palette de couleurs" },
            PALETTES.map(([cle, nom]) => carte(reglages.palette === cle, () => {
              reglages.palette = cle; App.sauver(); App.appliquerApparence(); rafraichir();
            }, apercuPalette(cle), nom, CARTE_PALETTE[cle])))),
        reglage("Couleur d'accent", "Les boutons, les liens et les éléments actifs",
          App.el("div", { class: "pastilles-accent", role: "radiogroup", "aria-label": "Couleur d'accent" },
            ACCENTS.map(([cle, nom, couleur]) => App.el("button", {
              type: "button", role: "radio", "aria-checked": String(reglages.accent === cle), "aria-label": nom, title: nom,
              class: "pastille-accent" + (reglages.accent === cle ? " actif" : ""), style: "background:" + couleur,
              onclick: () => { reglages.accent = cle; App.sauver(); App.appliquerApparence(); rafraichir(); },
            })))),
        reglage("Largeur de la page", "Plus large pour les grands écrans, plus étroite pour lire",
          segment("Largeur de la page", [["etroite", "Étroite"], ["standard", "Standard"], ["large", "Large"]], reglages.largeur || "standard",
            (valeur) => { reglages.largeur = valeur; App.sauver(); App.appliquerApparence(); rafraichir(); }, "trois")),
        App.el("label", { class: "ligne-interrupteur" },
          App.el("span", { class: "ligne-texte" }, App.el("strong", null, "Animations"), App.el("small", null, "Confettis, transitions, effets de fond")),
          animations),
      ],
      editeur: () => [
        App.el("h2", { class: "reglages-titre" }, "Éditeur et texte"),
        App.el("p", { class: "reglages-sous" }, "La police et la densité des blocs"),
        reglage("Police", null,
          segment("Police", POLICES, reglages.police, (valeur) => { reglages.police = valeur; App.sauver(); App.appliquerApparence(); rafraichir(); }, "quatre")),
        reglage("Touche Entrée", "Ce qui se passe en fin de ligne",
          segment("Touche Entrée", [["bloc", "Même type"], ["paragraphe", "Texte"]], reglages.entreeNouveau || "bloc",
            (valeur) => { reglages.entreeNouveau = valeur; App.sauver(); rafraichir(); }, "deux")),
        reglage("Page au démarrage", "Ce qui s'affiche à l'ouverture de FocusFlow",
          segment("Page au démarrage", [["derniere", "Dernière page"], ["aujourdhui", "Aujourd'hui"]], reglages.accueil || "derniere",
            (valeur) => { reglages.accueil = valeur; App.sauver(); rafraichir(); }, "deux")),
        App.el("label", { class: "ligne-interrupteur" },
          App.el("span", { class: "ligne-texte" }, App.el("strong", null, "Mode compact"), App.el("small", null, "Des blocs plus serrés pour voir plus de contenu")),
          compact),
      ],
      donnees: () => [
        App.el("h2", { class: "reglages-titre" }, "Données"),
        App.el("p", { class: "reglages-sous" }, "Statistiques, corbeille, sauvegarde et export"),
        ligne("◫", "Statistiques", "Tâches terminées, séries, graphiques", () => App.Donnees.stats(), "›"),
        ligne("⌫", "Corbeille", nbCorbeille ? nbCorbeille + " élément" + (nbCorbeille > 1 ? "s" : "") + " récupérable" + (nbCorbeille > 1 ? "s" : "") : "Vide : les éléments supprimés restent 30 jours", () => App.Donnees.corbeille(), nbCorbeille ? App.el("span", { class: "badge" }, String(nbCorbeille)) : "›"),
        ligne("⇩", "Sauvegarde et export", "Fichier JSON, CSV pour Excel ou pandas", () => App.Donnees.sauvegarde(), "›"),
        reglage("Corbeille", "Suppression définitive automatique des éléments supprimés",
          segment("Corbeille", [["jamais", "Jamais"], ["7", "7 jours"], ["30", "30 jours"]], String(reglages.corbeilleAuto || "30"),
            (valeur) => { reglages.corbeilleAuto = valeur; App.sauver(); App.purgerCorbeille(); rafraichir(); }, "trois")),
        infosSync.connecte ? ligne("⇄", "Dernière synchro", tempsEcoule(infosSync.derniere), () => App.Sync.synchroniser(true), "Synchroniser maintenant") : null,
        infosSync.serveur ? ligne("◫", "Mon analyse", "Chiffres calculés en SQL par le serveur", () => App.Analyse.ouvrir(), "›") : null,
      ],
      focus: () => [
        App.el("h2", { class: "reglages-titre" }, "Mode Focus"),
        App.el("p", { class: "reglages-sous" }, "Le minuteur Pomodoro : durées, enchaînement et son"),
        reglage("Durée de travail", "En minutes (1 à 120)",
          App.el("input", { type: "number", class: "champ-nombre", min: 1, max: 120, value: reglages.pomoTravail || 25, "aria-label": "Durée de travail en minutes",
            onchange: (e) => { reglages.pomoTravail = borne(e.target.value, 1, 120, 25); App.sauver(); if (App.Pomodoro) App.Pomodoro.appliquerDurees(); rafraichir(); } })),
        reglage("Durée de pause", "En minutes (1 à 60)",
          App.el("input", { type: "number", class: "champ-nombre", min: 1, max: 60, value: reglages.pomoPause || 5, "aria-label": "Durée de pause en minutes",
            onchange: (e) => { reglages.pomoPause = borne(e.target.value, 1, 60, 5); App.sauver(); if (App.Pomodoro) App.Pomodoro.appliquerDurees(); rafraichir(); } })),
        interrupteur("Lancer la pause automatiquement", "Dès la fin d'une session de travail",
          reglages.pomoAuto === true, async (activer) => { reglages.pomoAuto = activer; App.sauver(); }),
        interrupteur("Lancer la session suivante automatiquement", "Dès la fin d'une pause",
          reglages.pomoSuite === true, async (activer) => { reglages.pomoSuite = activer; App.sauver(); }),
        reglage("Son de fin de session", "Un petit son discret quand le minuteur se termine",
          segment("Son de fin", [["cloche", "Cloche"], ["carillon", "Carillon"], ["silence", "Silence"]], reglages.son || "cloche",
            (valeur) => { reglages.son = valeur; App.sauver(); rafraichir(); }, "trois"),
          App.el("button", { type: "button", class: "btn-secondaire petit", onclick: () => { if (App.Pomodoro) App.Pomodoro.tester(); } }, "▶ Tester")),
      ],
      application: () => [
        App.el("h2", { class: "reglages-titre" }, "Application"),
        App.el("p", { class: "reglages-sous" }, "Installation, astuces et raccourcis"),
        installation,
        ligne("✦", "Revoir la présentation", "Les astuces de bienvenue", () => App.Accueil.ouvrir(), "›"),
        App.el("details", { class: "raccourcis" },
          App.el("summary", null, "⌨ Raccourcis et astuces"),
          App.el("dl", null, RACCOURCIS.map(([touche, texte]) => [App.el("dt", null, touche), App.el("dd", null, texte)]))),
        App.el("p", { class: "aide petit" }, "FocusFlow · version 6.1"),
      ],
    };

    const liste = App.el("nav", { class: "reglages-nav", "aria-label": "Sections des paramètres" },
      GROUPES.map((groupe) => App.el("div", { class: "reglages-groupe" },
        groupe.map(([cle, icone, nom]) => App.el("button", {
          type: "button", class: "reglages-onglet" + (onglet === cle ? " actif" : ""),
          ...(onglet === cle ? { "aria-current": "page" } : {}),
          onclick: () => { onglet = cle; ouvrir(); },
        }, App.el("span", { class: "reglages-icone", "aria-hidden": "true" }, icone), App.el("span", null, nom))))));

    // Téléphone : liste en rangées, comme l'application mobile de Claude ; une section s'ouvre ensuite
    if (window.matchMedia("(max-width: 768px)").matches) {
      const ouvrirSection = (cle) => { onglet = cle; detail = true; ouvrir(); };
      const rang = (cle, nom) => App.el("button", { type: "button", class: "rm-rang", onclick: () => ouvrirSection(cle) },
        iconeRm(cle),
        App.el("span", { class: "rm-texte" }, nom),
        App.el("span", { class: "rm-chev", "aria-hidden": "true" }, "›"));
      if (!detail) {
        const c = (App.Cloud && App.Cloud.compte && App.Cloud.compte()) || {};
        const nom = c.nom || infosSync.nom || "Mon compte";
        const photo = photoLocale();
        App.Feuille.ouvrir("Paramètres", [
          App.el("div", { class: "rm-conteneur" },
            App.el("h2", { class: "rm-titre" }, "Paramètres"),
            App.el("button", { type: "button", class: "rm-profil", onclick: () => ouvrirSection("compte") },
              App.el("span", { class: "rm-avatar", "aria-hidden": "true" }, photo ? App.el("img", { src: photo, alt: "" }) : (nom.trim().charAt(0).toUpperCase() || "?")),
              App.el("span", { class: "rm-profil-texte" }, App.el("strong", null, nom), App.el("small", null, c.email || "")),
              App.el("span", { class: "rm-chev", "aria-hidden": "true" }, "›")),
            GROUPES.map((groupe) => App.el("div", { class: "rm-groupe" }, groupe.map(([cle, , nom]) => rang(cle, nom)))),
            App.el("div", { class: "rm-groupe" },
              App.el("button", { type: "button", class: "rm-rang rm-danger", onclick: () => { App.Feuille.fermer(); App.Sync.deconnecter("Déconnecté"); } },
                iconeRm("deconnexion"),
                App.el("span", { class: "rm-texte" }, "Se déconnecter")))),
        ], { large: true });
      } else {
        const nomSection = ([...GROUPES.flat()].find(([cle]) => cle === onglet) || [null, null, "Paramètres"])[2];
        App.Feuille.ouvrir(nomSection, [
          App.el("div", { class: "rm-conteneur" },
            App.el("button", { type: "button", class: "rm-retour", onclick: () => { detail = false; ouvrir(); } }, "‹ Paramètres"),
            pane[onglet]()),
        ], { large: true });
      }
      return;
    }

    App.Feuille.ouvrir("Paramètres", [
      App.el("div", { class: "reglages-disposition" },
        liste,
        App.el("div", { class: "reglages-contenu" }, pane[onglet]())),
    ], { large: true });
  }

  // La photo a changé (menu du compte) : on rafraîchit la page Profil si elle est ouverte
  document.addEventListener("focusflow-photo", () => {
    const feuille = document.getElementById("feuille");
    if (feuille && feuille.open && onglet === "compte") ouvrir();
  });

  // Les boutons ⚙️ (barre latérale et en-tête mobile)
  document.addEventListener("click", (e) => {
    if (e.target.closest('[data-action="parametres"]')) { detail = false; ouvrir(); }
  });

  return { ouvrir: ouvrir };
})();
