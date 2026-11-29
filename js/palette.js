"use strict";

/* =====================================================
   palette.js : la palette de commandes (Ctrl+K, ou le bouton 🔎 en haut)
   Une seule barre pour tout faire au clavier : aller à une page, retrouver une tâche,
   ouvrir une vue ou un filtre, lancer une action (nouvelle page, focus, paramètres…).
   Flèches ↑ ↓ pour choisir, Entrée pour valider, Échap pour fermer.
   ===================================================== */

App.Palette = (function () {
  const fenetre = document.getElementById("palette");
  const champ = document.getElementById("palette-champ");
  const liste = document.getElementById("palette-liste");
  const MAX = 12;
  let items = [];
  let index = 0;

  /* ---------- Ce qu'on peut trouver ---------- */

  function actions() {
    const liste = [
      { icone: "＋", nom: "Nouvelle page", cles: "nouvelle page creer ajouter", aller: () => App.Modeles.ouvrir() },
      { icone: "📅", nom: "Aujourd'hui", cles: "aujourd'hui vue today", aller: () => App.Vues.ouvrir({ type: "aujourdhui" }) },
      { icone: "⚠️", nom: "En retard", cles: "retard vue", aller: () => App.Vues.ouvrir({ type: "retard" }) },
      { icone: "🗓", nom: "À venir", cles: "venir vue", aller: () => App.Vues.ouvrir({ type: "avenir" }) },
      { icone: "▦", nom: "Tableau", cles: "tableau kanban vue", aller: () => App.Vues.ouvrir({ type: "tableau" }) },
      { icone: "🗓️", nom: "Calendrier", cles: "calendrier vue", aller: () => App.Vues.ouvrir({ type: "calendrier" }) },
      { icone: "🎯", nom: "Mode focus", cles: "focus concentration pomodoro", aller: () => document.getElementById("btn-focus").click() },
      { icone: "🔎", nom: "Nouveau filtre", cles: "filtre nouveau creer", aller: () => App.Filtres.ouvrirEditeur() },
      { icone: "🎯", nom: "Objectif de la semaine", cles: "objectif semaine", aller: () => App.Objectif.ouvrir() },
      { icone: "⚙️", nom: "Paramètres", cles: "parametres reglages langue theme", aller: () => App.Parametres.ouvrir() },
    ];
    if (!App.Vues.active()) {
      liste.push({ icone: "🕘", nom: "Historique des versions de cette page", cles: "historique versions restaurer", aller: () => App.Versions.ouvrir() });
      liste.push({ icone: "⋯", nom: "Options de la page", cles: "options page partager couleur", aller: () => App.MenuPage.ouvrir() });
    }
    liste.push({ icone: "↶", nom: "Annuler", cles: "annuler undo", aller: () => document.querySelector('[data-action="annuler"]').click() });
    return liste;
  }

  function construire(texte) {
    const q = App.simplifier(texte.trim());
    const resultat = [];

    // Pages
    App.etat.pages
      .filter((p) => !q || App.simplifier(p.titre || "").includes(q))
      .sort((a, b) => Number(App.simplifier(b.titre || "").startsWith(q)) - Number(App.simplifier(a.titre || "").startsWith(q)) || Number(!!b.favori) - Number(!!a.favori))
      .slice(0, q ? 8 : 6)
      .forEach((p) => resultat.push({
        icone: p.icone, nom: p.titre || App.tr("Sans titre"), brut: true, detail: p.favori ? "⭐ " + App.tr("Page") : App.tr("Page"),
        aller: () => App.ouvrirPage(p.id),
      }));

    // Filtres enregistrés
    App.Filtres.liste()
      .filter((f) => !q || App.simplifier(f.nom).includes(q))
      .forEach((f) => resultat.push({ icone: "🔎", nom: f.nom, brut: true, detail: App.tr("Filtre"), aller: () => App.Vues.ouvrir({ type: "filtre", id: f.id }) }));

    // Actions
    actions()
      .filter((a) => !q || App.simplifier(App.tr(a.nom) + " " + a.nom + " " + a.cles).includes(q))
      .slice(0, q ? 6 : 10)
      .forEach((a) => resultat.push(Object.assign({ detail: App.tr("Action") }, a)));

    // Tâches (seulement quand on tape)
    if (q.length >= 2) {
      App.toutesLesTaches()
        .filter(({ bloc }) => !bloc.fait && App.simplifier(bloc.texte).includes(q))
        .slice(0, 5)
        .forEach(({ page, bloc }) => resultat.push({
          icone: "☐", nom: bloc.texte, brut: true, detail: page.icone + " " + (page.titre || App.tr("Sans titre")),
          aller: () => { App.ouvrirPage(page.id); setTimeout(() => App.focaliser(bloc.id, "fin"), 80); },
        }));
    }
    return resultat.slice(0, MAX + 6);
  }

  function afficher() {
    items = construire(champ.value);
    if (index >= items.length) index = Math.max(0, items.length - 1);
    if (!items.length) {
      liste.replaceChildren(App.el("p", { class: "vide" }, "Aucun résultat"));
      return;
    }
    liste.replaceChildren(...items.map((it, i) => {
      const bouton = App.el("button", {
        type: "button", role: "option", id: "palette-" + i, "aria-selected": String(i === index),
        class: "palette-item" + (i === index ? " actif" : ""),
        onmousemove: () => { if (index !== i) { index = i; marquer(); } },
        onclick: () => choisir(i),
      },
        App.el("span", { class: "palette-icone" }, it.icone),
        App.el("span", it.brut ? { class: "palette-nom", "data-notr": "" } : { class: "palette-nom" }, it.nom),
        App.el("small", { class: "palette-detail" }, it.detail || ""));
      return bouton;
    }));
  }

  function marquer() {
    [...liste.children].forEach((b, i) => {
      b.classList.toggle("actif", i === index);
      b.setAttribute("aria-selected", String(i === index));
    });
    const actif = liste.children[index];
    if (actif) {
      champ.setAttribute("aria-activedescendant", actif.id);
      if (actif.scrollIntoView) actif.scrollIntoView({ block: "nearest" });
    }
  }

  function choisir(i) {
    const it = items[i];
    if (!it) return;
    fermer();
    document.body.classList.remove("menu-ouvert");
    setTimeout(it.aller, 30);
  }

  function ouvrir() {
    if (fenetre.open) { champ.focus(); champ.select(); return; }
    if (App.Feuille.ouverte()) App.Feuille.fermer();
    champ.value = "";
    index = 0;
    afficher();
    fenetre.showModal();
    champ.focus();
  }

  function fermer() { if (fenetre.open) fenetre.close(); }

  champ.addEventListener("input", () => { index = 0; afficher(); });
  champ.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (items.length) { index = (index + 1) % items.length; marquer(); } }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (items.length) { index = (index - 1 + items.length) % items.length; marquer(); } }
    else if (e.key === "Enter") { e.preventDefault(); choisir(index); }
  });
  fenetre.addEventListener("click", (e) => { if (e.target === fenetre) fermer(); });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (fenetre.open) fermer(); else ouvrir();
    }
  });
  document.addEventListener("click", (e) => { if (e.target.closest('[data-action="palette"]')) ouvrir(); });

  return { ouvrir: ouvrir, fermer: fermer, ouverte: () => fenetre.open };
})();
