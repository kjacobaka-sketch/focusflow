"use strict";

/* =====================================================
   versions.js : historique des versions d'une page

   Pendant que tu écris, une version de la page est gardée automatiquement
   (au plus une toutes les 10 minutes, et quand tu quittes l'appli).
   Tu peux voir l'aperçu d'une version et y revenir. Revenir à une version
   enregistre d'abord l'état actuel : on peut toujours « annuler l'annulation ».

   Les versions restent sur CET appareil (elles ne sont pas synchronisées) :
   elles sont limitées à 20 par page et à environ 1 Mo au total.
   ===================================================== */

App.Versions = (function () {
  const CLE = "focusflow-versions";
  const INTERVALLE = 10 * 60 * 1000;     // au plus une version automatique toutes les 10 minutes
  const MAX_PAR_PAGE = 20;
  const MAX_OCTETS = 1000000;            // ~1 Mo en tout
  let magasin = lire();                  // { idPage: [ {t, titre, icone, sig, raison, blocs}, … ] }  (la plus récente en premier)
  let minuteur = null;

  function lire() {
    try {
      const donnees = JSON.parse(localStorage.getItem(CLE) || "{}");
      return donnees && typeof donnees === "object" && !Array.isArray(donnees) ? donnees : {};
    } catch (erreur) { return {}; }
  }

  function ecrire() {
    // On ne garde que les pages qui existent encore (ou sont dans la corbeille)
    const vivantes = new Set(App.etat.pages.map((p) => p.id));
    (App.etat.corbeille || []).forEach((e) => { if (e.kind === "page" && e.data) vivantes.add(e.data.id); });
    Object.keys(magasin).forEach((id) => { if (!vivantes.has(id) || !magasin[id].length) delete magasin[id]; });

    let texte = JSON.stringify(magasin);
    while (texte.length > MAX_OCTETS) {            // trop gros : on retire la plus ancienne version, toutes pages confondues
      let plusAncienne = null;
      Object.keys(magasin).forEach((id) => {
        const v = magasin[id][magasin[id].length - 1];
        if (v && (!plusAncienne || v.t < plusAncienne.v.t)) plusAncienne = { id: id, v: v };
      });
      if (!plusAncienne) break;
      magasin[plusAncienne.id].pop();
      texte = JSON.stringify(magasin);
    }
    try { localStorage.setItem(CLE, texte); } catch (erreur) { /* stockage plein ou indisponible : l'historique est un bonus */ }
  }

  // Ce qui compte comme « le contenu » d'une page (sans les dates techniques de synchronisation)
  function signature(page) {
    return JSON.stringify([page.titre, page.icone, page.blocs.map((b) =>
      [b.type, b.texte, b.html, b.fait, b.encours, b.niveau, b.echeance, b.heure, b.tags, b.repete, b.priorite, b.couleur, b.src, b.replie])]);
  }

  const copie = (x) => JSON.parse(JSON.stringify(x));

  function lister(idPage) { return magasin[idPage] || []; }

  // Enregistre une version. `force` ignore le délai de 10 minutes (jamais les doublons exacts).
  function instantane(page, raison, force) {
    if (!page) return false;
    const liste = magasin[page.id] || (magasin[page.id] = []);
    const sig = signature(page);
    const derniere = liste[0];
    if (derniere && derniere.sig === sig) return false;
    if (derniere && !force && Date.now() - derniere.t < INTERVALLE) return false;
    liste.unshift({
      t: Date.now(), titre: page.titre, icone: page.icone, sig: sig, raison: raison || "auto",
      blocs: copie(page.blocs.map((b) => { const c = Object.assign({}, b); delete c.rappele; return c; })),
    });
    liste.length = Math.min(liste.length, MAX_PAR_PAGE);
    ecrire();
    return true;
  }

  // Après une série de modifications : on attend un instant, puis on regarde la page ouverte
  App.ecouteurs.push(() => {
    if (App._sansMaj) return;
    clearTimeout(minuteur);
    minuteur = setTimeout(() => { if (!App.Vues.active()) instantane(App.page(), "auto", false); }, 3000);
  });
  // Quand tu quittes l'appli, on garde l'état si la dernière version a plus d'une minute
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    const page = App.page();
    const derniere = lister(page.id)[0];
    if (!derniere || Date.now() - derniere.t > 60000) instantane(page, "auto", true);
  });

  function restaurer(idPage, index) {
    const page = App.etat.pages.find((p) => p.id === idPage);
    const version = lister(idPage)[index];
    if (!page || !version) return false;
    instantane(page, "avant", true);                 // l'état actuel reste récupérable
    page.titre = version.titre;
    page.icone = version.icone;
    page.blocs = copie(version.blocs);
    page.blocs.forEach((b) => { b.rappele = ""; });
    App.sauver();                                     // dates et suppressions sont calculées par la sauvegarde
    App.ouvrirPage(page.id, false);
    return true;
  }

  function resume(version) {
    const taches = version.blocs.filter((b) => b.type === "tache");
    const faites = taches.filter((b) => b.fait).length;
    return version.blocs.length + " bloc" + (version.blocs.length > 1 ? "s" : "") +
      (taches.length ? " · " + faites + "/" + taches.length + " tâche" + (taches.length > 1 ? "s" : "") : "");
  }

  function quand(t) {
    return new Date(t).toLocaleString(App.locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function apercu(version) {
    const lignes = version.blocs.filter((b) => b.type !== "separateur").slice(0, 14).map((b) => {
      const marque = b.type === "tache" ? (b.fait ? "☑ " : "☐ ") : (b.type === "liste" ? "• " : (b.type === "titre" || b.type === "sous_titre" ? "# " : ""));
      return App.el("div", { class: "apercu-ligne" }, marque + (b.type === "image" ? "🖼 " : "") + (b.texte || ""));
    });
    if (version.blocs.length > 14) lignes.push(App.el("div", { class: "apercu-ligne" }, "…"));
    return App.el("div", { class: "apercu-version", "data-notr": "" }, lignes.length ? lignes : App.el("div", { class: "apercu-ligne" }, "—"));
  }

  function ouvrir(page) {
    page = page || App.page();
    const liste = lister(page.id);
    const contenu = [
      App.el("p", { class: "aide" }, "Une version de la page est gardée automatiquement pendant que tu écris (au plus toutes les 10 minutes). Elles restent sur cet appareil."),
      App.el("div", { class: "actions" },
        App.el("button", { type: "button", class: "btn-secondaire", onclick: () => {
          App.Toast.afficher(instantane(page, "manuelle", true) ? "Version enregistrée ✓" : "Rien n'a changé depuis la dernière version");
          ouvrir(page);
        } }, "💾 Enregistrer une version maintenant")),
    ];
    if (!liste.length) {
      contenu.push(App.el("p", { class: "aide" }, "Aucune version pour l'instant. Modifie la page : la première est enregistrée toute seule."));
    }
    liste.forEach((v, i) => {
      const zone = App.el("div", { class: "version", "data-index": String(i) });
      const boutonApercu = App.el("button", { type: "button", class: "btn-secondaire petit" }, "Aperçu");
      let ouvert = null;
      boutonApercu.addEventListener("click", () => {
        if (ouvert) { ouvert.remove(); ouvert = null; return; }
        ouvert = apercu(v);
        zone.append(ouvert);
      });
      zone.append(
        App.el("div", { class: "version-tete" },
          App.el("div", null,
            App.el("strong", { "data-notr": "" }, quand(v.t)),
            App.el("small", null, resume(v) + (v.raison === "avant" ? " · avant une restauration" : v.raison === "manuelle" ? " · enregistrée par toi" : ""))),
          App.el("div", { class: "version-actions" }, boutonApercu,
            App.el("button", { type: "button", class: "btn-primaire petit", onclick: async () => {
              if (!(await App.Confirmer("Revenir à cette version ? L'état actuel sera enregistré d'abord.", "Restaurer", false))) return;
              App.Feuille.fermer();
              if (restaurer(page.id, i)) App.Toast.afficher("Version restaurée ✅");
            } }, "Restaurer"))));
      contenu.push(zone);
    });
    App.Feuille.ouvrir("Historique des versions", contenu, { large: true });
  }

  return { ouvrir: ouvrir, lister: lister, instantane: instantane, restaurer: restaurer, signature: signature };
})();
