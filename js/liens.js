"use strict";

/* =====================================================
   liens.js : liens entre pages
   • Taper « [[ » dans un bloc ouvre la liste des pages ; choisir une page insère un lien cliquable.
   • Sous chaque page, « Mentionnée dans » liste les pages qui pointent vers elle (liens retour).
   • Si tu renommes une page, ses liens affichent le nouveau titre.
   Un lien est enregistré comme <a class="lien-page" data-page="identifiant"> dans le texte enrichi du bloc.
   ===================================================== */

/* ---------- La liste des pages proposées après « [[ » ---------- */

App.MenuPages = (function () {
  const el = document.createElement("div");
  el.id = "menu-pages";
  el.className = "menu";
  el.setAttribute("role", "listbox");
  el.setAttribute("aria-label", "Pages");
  el.hidden = true;
  document.body.append(el);

  const etat = { ouvert: false, index: 0, items: [], rappel: null };
  const MAX = 8;

  function construire(filtre) {
    const f = App.simplifier(filtre);
    const courante = App.page();
    const pages = App.etat.pages.filter((p) => p.id !== courante.id && (!f || App.simplifier(p.titre || "").includes(f)));
    // Les titres qui commencent par la saisie passent devant
    pages.sort((a, b) => Number(App.simplifier(b.titre || "").startsWith(f)) - Number(App.simplifier(a.titre || "").startsWith(f)));
    etat.items = pages.slice(0, MAX).map((p) => ({ page: p }));
    const nom = filtre.trim();
    if (nom && !App.etat.pages.some((p) => App.simplifier(p.titre || "") === f)) etat.items.push({ creer: nom });
    if (etat.index >= etat.items.length) etat.index = 0;

    el.replaceChildren(...etat.items.map((it, i) => {
      const bouton = document.createElement("button");
      bouton.type = "button";
      bouton.setAttribute("role", "option");
      bouton.className = "menu-item" + (i === etat.index ? " actif" : "");
      bouton.innerHTML = '<span class="menu-icone"></span><span class="menu-texte"><strong></strong><small></small></span>';
      bouton.querySelector(".menu-icone").textContent = it.page ? it.page.icone : "＋";
      const titre = bouton.querySelector("strong");
      if (it.page) {
        titre.textContent = it.page.titre || App.tr("Sans titre");
        titre.setAttribute("data-notr", "");
        bouton.querySelector("small").textContent = App.tr("Lier à cette page");
      } else {
        titre.textContent = App.tr("Créer la page") + " « " + it.creer + " »";
        bouton.querySelector("small").textContent = App.tr("Nouvelle page, liée ici");
      }
      bouton.addEventListener("mousedown", (e) => e.preventDefault());   // le curseur reste dans le bloc
      bouton.addEventListener("click", () => choisir(i));
      return bouton;
    }));
    if (!etat.items.length) {
      const vide = document.createElement("p");
      vide.className = "vide";
      vide.textContent = App.tr("Aucune page trouvée");
      el.replaceChildren(vide);
    }
  }

  function positionner() {
    if (window.innerWidth <= 640) { el.style.left = ""; el.style.top = ""; return; }
    const sel = window.getSelection();
    let r = null;
    if (sel && sel.rangeCount) {
      const rects = sel.getRangeAt(0).getClientRects();
      r = rects.length ? rects[rects.length - 1] : sel.getRangeAt(0).getBoundingClientRect();
    }
    if (!r || (!r.width && !r.height && !r.top)) r = document.activeElement.getBoundingClientRect();
    const h = el.offsetHeight;
    let haut = r.bottom + 6;
    if (haut + h > window.innerHeight - 10) haut = Math.max(10, r.top - h - 6);
    el.style.top = haut + "px";
    el.style.left = Math.max(10, Math.min(r.left, window.innerWidth - el.offsetWidth - 10)) + "px";
  }

  function ouvrir(filtre, rappel) {
    if (!etat.ouvert || (etat.filtre || "") !== filtre) etat.index = 0;
    etat.filtre = filtre;
    etat.rappel = rappel;
    construire(filtre);
    if (!etat.items.length && !filtre) { fermer(); return; }
    el.hidden = false;
    etat.ouvert = true;
    positionner();
  }

  function fermer() { el.hidden = true; etat.ouvert = false; }

  function bouger(delta) {
    const n = etat.items.length;
    if (!n) return;
    etat.index = (etat.index + delta + n) % n;
    [...el.children].forEach((b, i) => b.classList.toggle("actif", i === etat.index));
    const actif = el.children[etat.index];
    if (actif && actif.scrollIntoView) actif.scrollIntoView({ block: "nearest" });
  }

  function choisir(i) {
    const it = etat.items[i];
    const rappel = etat.rappel;
    fermer();
    if (!it || !rappel) return;
    let page = it.page;
    if (!page) {   // « Créer la page … » : la nouvelle page est créée tout de suite, vide
      const n = App.etat.pages.length;
      page = App.nouvellePage(it.creer, App.COULEURS_PAGE[n % App.COULEURS_PAGE.length], App.ICONES[n % App.ICONES.length]);
      App.etat.pages.push(page);
      App.afficherPages();
    }
    rappel(page);
  }

  document.addEventListener("pointerdown", (e) => { if (etat.ouvert && !el.contains(e.target)) fermer(); });

  return { ouvrir: ouvrir, fermer: fermer, bouger: bouger, valider: () => choisir(etat.index), ouvert: () => etat.ouvert };
})();


/* ---------- Ouvrir la page d'un lien ---------- */

App.ouvrirPageLiee = function (id) {
  if (App.etat.pages.some((p) => p.id === id)) App.ouvrirPage(id);
  else App.Toast.afficher("Cette page n'existe plus");
};


/* ---------- Affichage d'un lien : titre à jour, lien « mort » si la page n'existe plus ---------- */

App.decorerLiens = function (zone) {
  zone.querySelectorAll("a.lien-page").forEach((a) => {
    a.contentEditable = "false";
    const page = App.etat.pages.find((p) => p.id === a.dataset.page);
    a.classList.toggle("mort", !page);
    if (page) {
      const titre = page.titre || App.tr("Sans titre");
      if (a.textContent !== titre) a.textContent = titre;
    }
    a.setAttribute("data-notr", "");
  });
};


/* ---------- Liens retour et titres à jour ---------- */

(function () {
  const section = document.getElementById("liens-retour");
  const MOTIF = (id) => 'data-page="' + id + '"';

  function nombreDeLiens(page, idCible) {
    let n = 0;
    page.blocs.forEach((b) => {
      if (!b.html || b.html.indexOf(MOTIF(idCible)) < 0) return;
      const essai = document.createElement("div");
      essai.innerHTML = b.html;
      n += essai.querySelectorAll('a.lien-page[data-page="' + idCible + '"]').length;
    });
    return n;
  }

  App.afficherLiensRetour = function () {
    if (!section) return;
    const courante = App.page();
    const pages = App.etat.pages
      .filter((p) => p.id !== courante.id)
      .map((p) => ({ page: p, n: nombreDeLiens(p, courante.id) }))
      .filter((x) => x.n > 0);
    section.hidden = !pages.length || App.Vues.active();
    if (section.hidden) { section.replaceChildren(); return; }
    section.replaceChildren(
      App.el("h3", { class: "titre-section" }, "Mentionnée dans"),
      App.el("div", { class: "liens-retour-liste" }, pages.map(({ page, n }) => App.el("button", {
        type: "button", class: "chip lien-retour", onclick: () => App.ouvrirPage(page.id),
      }, App.el("span", { "data-notr": "" }, page.icone + " " + (page.titre || App.tr("Sans titre"))), n > 1 ? " × " + n : ""))));
  };

  // Quand une page change de titre, ses liens affichent le nouveau titre
  let titres = {};
  const noter = () => { titres = {}; App.etat.pages.forEach((p) => { titres[p.id] = p.titre; }); };
  noter();
  let minuteur = null;
  let enCours = false;

  function mettreAJourTitres() {
    if (enCours) return;
    const changes = App.etat.pages.filter((p) => titres[p.id] !== undefined && titres[p.id] !== p.titre);
    noter();
    if (!changes.length) return;
    let modifie = false;
    App.etat.pages.forEach((page) => {
      page.blocs.forEach((b) => {
        if (!b.html || b.html.indexOf('class="lien-page"') < 0) return;
        const essai = document.createElement("div");
        essai.innerHTML = b.html;
        let touche = false;
        changes.forEach((c) => {
          essai.querySelectorAll('a.lien-page[data-page="' + c.id + '"]').forEach((a) => {
            const nouveau = c.titre || App.tr("Sans titre");
            if (a.textContent !== nouveau) { a.textContent = nouveau; touche = true; }
          });
        });
        if (touche) { b.html = App.assainir(essai.innerHTML); b.texte = essai.textContent.replace(/ /g, " "); modifie = true; }
      });
    });
    if (modifie) {
      enCours = true;
      try { App.sauver(); } finally { enCours = false; }
      if (!document.activeElement || !document.activeElement.closest || !document.activeElement.closest("#blocs")) App.afficherBlocs(null);
    }
  }

  App.ecouteurs.push(() => {
    clearTimeout(minuteur);
    minuteur = setTimeout(() => { mettreAJourTitres(); App.afficherLiensRetour(); }, 900);
  });
})();
