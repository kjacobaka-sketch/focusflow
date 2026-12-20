"use strict";

/* =====================================================
   vues.js : « Aujourd'hui », « En retard », « À venir » et tags
   Des listes de tâches qui rassemblent toutes les pages.
   ===================================================== */

App.Vues = (function () {
  const boutons = document.getElementById("vues");
  const zone = document.getElementById("vue-page");
  const pagePrincipale = document.getElementById("page");

  // Icônes des vues : un seul jeu, en trait fin (pas d'émojis)
  const ICONE_VUE = {"aujourdhui": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"3\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/><circle cx=\"12\" cy=\"15\" r=\"1.4\"/></svg>", "retard": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><circle cx=\"12\" cy=\"12\" r=\"8.5\"/><path d=\"M12 7.5v5M12 16h.01\"/></svg>", "avenir": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"3\"/><path d=\"M3.5 10h17M8 3v4M16 3v4M8 15h8\"/></svg>", "tableau": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3\"/><path d=\"M4 10h16M4 15h16M10 4v16M15 4v16\"/></svg>", "calendrier": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><rect x=\"3.5\" y=\"5\" width=\"17\" height=\"15\" rx=\"3\"/><path d=\"M3.5 10h17M8 3v4M16 3v4\"/></svg>", "tag": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><path d=\"M4 9h16M4 15h16M10 4l-2 16M16 4l-2 16\"/></svg>", "filtre": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><path d=\"M4 5h16l-6 7.5V19l-4-2v-4.5z\"/></svg>", "plus": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\" width=\"18\" height=\"18\"><path d=\"M12 5v14M5 12h14\"/></svg>"};
  function iconeVue(cle, repli) {
    const span = App.el("span", { class: "vue-icone" });
    span.innerHTML = ICONE_VUE[cle] || repli || "";
    return span;
  }
  let vue = null;      // { type: "aujourdhui" | "retard" | "avenir" | "tag", tag }
  let minuteur = null;

  const TITRES = {
    aujourdhui: { icone: "◷", nom: "Aujourd'hui" },
    retard: { icone: "!", nom: "En retard" },
    avenir: { icone: "▦", nom: "À venir" },
  };

  function filtrer(v) {
    let liste = App.toutesLesTaches();
    if (v.type === "tag") {
      liste = liste.filter(({ bloc }) => bloc.tags.includes(v.tag));
    } else if (v.type === "filtre") {
      const f = App.Filtres.trouver(v.id);
      liste = f ? liste.filter(App.Filtres.test(f)) : [];
    } else if (v.type === "aujourdhui") {
      liste = liste.filter(({ bloc }) => App.statutDate(bloc) === "aujourdhui");
    } else {
      liste = liste.filter(({ bloc }) => App.statutDate(bloc) === v.type);
    }
    // Les tâches faites à la fin, puis les plus prioritaires, puis par date
    const rang = (b) => (b.priorite ? App.PRIORITES[b.priorite].rang : 9);
    return liste.sort((a, b) =>
      (a.bloc.fait - b.bloc.fait) || (rang(a.bloc) - rang(b.bloc)) || (a.bloc.echeance || "9999").localeCompare(b.bloc.echeance || "9999"));
  }

  const compter = (v) => filtrer(v).filter(({ bloc }) => !bloc.fait).length;
  const memeVue = (a, b) => a && b && a.type === b.type && a.tag === b.tag && a.id === b.id;


  /* ---------- Boutons du menu latéral ---------- */

  function afficherBoutons() {
    const un = (v, icone, nom, clefIcone) => {
      const n = (v.type === "tableau" || v.type === "calendrier") ? 0 : compter(v);
      return App.el("button", {
        type: "button",
        class: "vue-item" + (memeVue(vue, v) ? " actif" : "") + (v.type === "retard" && n ? " alerte" : ""),
        onclick: () => ouvrir(v),
      }, iconeVue(clefIcone, icone), App.el("span", Object.assign({ class: "vue-nom" }, v.type === "filtre" || v.type === "tag" ? { "data-notr": "" } : {}), nom), n ? App.el("span", { class: "vue-compte" }, String(n)) : null);
    };

    const tags = Object.keys(App.tousLesTags()).sort();
    // Vues du quotidien en premier ; le reste (tableau, calendrier, étiquettes) est replié
    const rares = [
      un({ type: "tableau" }, "▦", "Tableau", "tableau"),
      un({ type: "calendrier" }, "🗓️", "Calendrier", "calendrier"),
      ...tags.map((t) => un({ type: "tag", tag: t }, "#", t, "tag")),
    ];
    const plus = App.el("details", { class: "vues-plus" }, App.el("summary", null, "Plus de vues"), ...rares);
    if (vue && (vue.type === "tableau" || vue.type === "calendrier" || vue.type === "tag")) plus.open = true;
    boutons.replaceChildren(
      un({ type: "aujourdhui" }, "📅", "Aujourd'hui", "aujourdhui"),
      un({ type: "retard" }, "⚠️", "En retard", "retard"),
      un({ type: "avenir" }, "🗓", "À venir", "avenir"),
      plus,
      App.el("p", { class: "section-titre sous-section" }, "Mes filtres"),
      ...App.Filtres.liste().map((f) => un({ type: "filtre", id: f.id }, "🔎", f.nom, "filtre")),
      App.el("button", { type: "button", class: "vue-item ajouter-filtre", onclick: () => App.Filtres.ouvrirEditeur() },
        iconeVue("plus", "＋"), App.el("span", { class: "vue-nom" }, "Nouveau filtre"))
    );
  }


  /* ---------- Page de la vue ---------- */

  // Une ligne de tâche (case, texte, page d'origine, date, tags). Réutilisée par le calendrier.
  function ligneTache(page, bloc, rafraichir) {
    rafraichir = rafraichir || afficherVue;
    const case_ = App.el("button", {
        type: "button", class: "case", role: "checkbox", "aria-checked": String(!!bloc.fait), "aria-label": "Tâche terminée",
        onclick: () => {
          App.basculerTache(bloc, rafraichir);
          case_.setAttribute("aria-checked", String(bloc.fait));
          ligne.classList.toggle("fait", bloc.fait);
          if (bloc.fait) App.confettis(case_, 14);
        },
      });
      case_.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

      const texte = App.el("button", {
        type: "button", class: "vue-texte", title: "Ouvrir la page",
        onclick: () => {
          App.ouvrirPage(page.id);
          setTimeout(() => App.focaliser(bloc.id, "fin"), 60);
        },
      }, bloc.texte || "Tâche sans titre");

      const meta = App.el("div", { class: "meta" },
        App.el("span", { class: "chip page-chip" }, page.icone + " " + (page.titre || "Sans titre")),
        bloc.priorite && !bloc.fait ? App.el("span", { class: "chip prio prio-" + bloc.priorite }, App.PRIORITES[bloc.priorite].icone + " " + App.PRIORITES[bloc.priorite].nom) : null,
        bloc.echeance ? App.el("span", { class: "chip date " + App.statutDate(bloc) }, "📅 " + App.etiquetteDate(bloc.echeance, bloc.heure) + (bloc.repete ? " 🔁" : "")) : null,
        bloc.tags.map((t) => App.el("button", { type: "button", class: "chip tag", onclick: () => ouvrir({ type: "tag", tag: t }) }, "#" + t)));

      const ligne = App.el("div", { class: "vue-ligne" + (bloc.fait ? " fait" : "") },
        case_,
        App.el("div", { class: "corps" }, texte, meta),
        App.el("button", { type: "button", class: "detail visible", "aria-label": "Date, rappel et tags", onclick: () => App.ouvrirDetails(bloc.id) }, "📅"));
    return ligne;
  }


  function entete(icone, nom, sousTitre) {
    return [
      App.el("div", { class: "bandeau", "aria-hidden": "true" }),
      App.el("div", { class: "entete" },
        App.el("div", { class: "icone-page statique", "aria-hidden": "true" }, icone),
        App.el("h1", { class: "titre-vue" }, nom),
        App.el("p", { class: "sous-titre-vue" }, sousTitre)),
    ];
  }

  function afficherVue() {
    if (!vue) return;
    if (vue.type === "tableau" || vue.type === "calendrier") {
      const r = App.VuesPlus[vue.type]();
      zone.replaceChildren(...entete(r.icone, r.nom, r.sousTitre), r.contenu);
      return;
    }
    const f = vue.type === "filtre" ? App.Filtres.trouver(vue.id) : null;
    if (vue.type === "filtre" && !f) { fermer(); return; }
    const titre = vue.type === "tag" ? { icone: "🏷", nom: "#" + vue.tag } : f ? { icone: "🔎", nom: f.nom } : TITRES[vue.type];
    const liste = filtrer(vue);
    const restantes = liste.filter(({ bloc }) => !bloc.fait).length;

    const lignes = liste.map(({ page, bloc }) => ligneTache(page, bloc));

    zone.replaceChildren(
      App.el("div", { class: "bandeau", "aria-hidden": "true" }),
      App.el("div", { class: "entete" },
        App.el("div", { class: "icone-page statique", "aria-hidden": "true" }, titre.icone),
        App.el("h1", { class: "titre-vue" }, titre.nom),
        App.el("p", { class: "sous-titre-vue" }, restantes
          ? restantes + " tâche" + (restantes > 1 ? "s" : "") + " à faire"
          : (liste.length ? "Tout est fait" : "Rien ici pour le moment")),
        f ? App.el("p", { class: "filtre-criteres", "data-notr": "" }, App.Filtres.description(f)) : null,
        f ? App.el("div", { class: "filtre-actions" },
          App.el("button", { type: "button", class: "btn-secondaire petit", onclick: () => App.Filtres.ouvrirEditeur(f) }, "✏️ Modifier"),
          App.el("button", { type: "button", class: "btn-secondaire petit", onclick: () => App.Filtres.supprimer(f) }, "🗑 Supprimer")) : null),
      lignes.length ? App.el("div", { class: "vue-liste" }, lignes)
        : App.el("p", { class: "vue-vide" },
          vue.type === "tag" ? "Aucune tâche avec ce tag."
            : vue.type === "filtre" ? "Aucune tâche ne correspond à ce filtre."
            : "Ajoute une date limite à une tâche pour la retrouver ici."));
  }

  function ouvrir(v) {
    vue = v;
    document.body.classList.add("en-vue");
    document.body.classList.remove("menu-ouvert");
    pagePrincipale.hidden = true;
    zone.hidden = false;
    document.body.dataset.couleur = "violet";
    App.Toast.fermer();
    afficherVue();
    afficherBoutons();
    if (App.afficherPages) App.afficherPages();
    window.scrollTo(0, 0);
    if (!App.mouvementReduit()) {
      zone.classList.remove("change");
      void zone.offsetWidth;
      zone.classList.add("change");
    }
  }

  function fermer() {
    if (!vue) return;
    vue = null;
    document.body.classList.remove("en-vue");
    zone.hidden = true;
    pagePrincipale.hidden = false;
    afficherBoutons();
  }

  // Mise à jour après chaque changement (avec un petit délai pour laisser jouer les animations)
  App.ecouteurs.push(() => {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => {
      afficherBoutons();
      if (vue) afficherVue();
    }, 450);
  });

  return { ouvrir: ouvrir, fermer: fermer, afficherBoutons: afficherBoutons, active: () => !!vue, ligneTache: ligneTache, rafraichir: () => { if (vue) afficherVue(); } };
})();
