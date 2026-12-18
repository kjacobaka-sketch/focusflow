/* ============================================================
   i18n.js : langues de l'interface (français, English, Español)

   Comment ça marche, sans rien changer au reste du code :
     • le code écrit toujours en français (le français est la langue d'origine) ;
     • quand une autre langue est choisie, ce module remplace chaque texte français affiché
       (texte, placeholder, title, aria-label, alt) par sa traduction, au moment où il apparaît ;
     • un texte sans traduction reste en français : rien ne casse, on le voit juste.
   Ce que tu écris toi-même (titres de pages, blocs, tags) n'est JAMAIS traduit.

   Ajouter une langue : voir js/traductions.js (une colonne de plus) puis la déclarer dans LANGUES.
   ============================================================ */

/* L'objet qui porte toute l'appli (créé ici car ce fichier est chargé en premier) */
const App = {};

// Message d'erreur lisible pour l'utilisateur : jamais le texte technique brut
App.messageErreur = function (erreur, repli) {
  if (erreur && erreur.francais) return erreur.message; // message déjà rédigé en français
  if (erreur instanceof TypeError) return "Pas de connexion ou serveur injoignable. Réessaie plus tard.";
  return repli;
};

(function () {
  const CLE = "focusflow-langue";
  const LANGUES = { fr: "Français", en: "English", es: "Español" };
  const LOCALES = { fr: "fr-FR", en: "en-GB", es: "es-ES" };

  function detecter() {
    try {
      const choisie = localStorage.getItem(CLE);
      if (choisie && LANGUES[choisie]) return choisie;
    } catch (erreur) { /* stockage indisponible : on suit le navigateur */ }
    const navigateur = String(navigator.language || "fr").slice(0, 2).toLowerCase();
    return LANGUES[navigateur] ? navigateur : "fr";
  }

  App.LANGUES = LANGUES;
  App.langue = detecter();
  App.locale = LOCALES[App.langue];
  document.documentElement.lang = App.langue;

  /* ---------- dictionnaire (construit à la première traduction) ---------- */
  let dico = null;
  function construire() {
    const colonne = { en: 1, es: 2 }[App.langue];
    const exact = new Map();
    const regles = [];
    (App.TRADUCTIONS || []).forEach((ligne) => { if (ligne[colonne]) exact.set(ligne[0], ligne[colonne]); });
    (App.REGLES || []).forEach((ligne) => { if (ligne[colonne]) regles.push([ligne[0], ligne[colonne]]); });
    dico = { exact: exact, regles: regles };
  }

  // Traduit un texte (espaces de début et de fin conservés). Sans traduction : le texte d'origine.
  App.tr = function (texte) {
    if (App.langue === "fr" || typeof texte !== "string") return texte;
    const noyau = texte.trim();
    if (!noyau) return texte;
    if (!dico) construire();
    let resultat = dico.exact.get(noyau);
    if (resultat === undefined) {
      for (let i = 0; i < dico.regles.length; i++) {
        if (dico.regles[i][0].test(noyau)) { resultat = noyau.replace(dico.regles[i][0], dico.regles[i][1]); break; }
      }
    }
    if (resultat === undefined) return texte;
    return texte.slice(0, texte.indexOf(noyau)) + resultat + texte.slice(texte.indexOf(noyau) + noyau.length);
  };

  // Textes de départ (pages d'exemple, modèles) : traduits UNE fois à la création, puis ils t'appartiennent.
  // Ils sont à part car ils ne doivent jamais être traduits à l'affichage (ce sont tes données).
  let graines = null;
  App.trGraine = function (texte) {
    if (App.langue === "fr" || typeof texte !== "string" || !texte) return texte;
    if (!graines) {
      const colonne = { en: 1, es: 2 }[App.langue];
      graines = new Map((App.GRAINES || []).map((l) => [l[0], l[colonne]]));
    }
    const r = graines.get(texte);
    return r === undefined ? texte : r;
  };

  App.definirLangue = function (code) {
    if (!LANGUES[code]) return;
    try { localStorage.setItem(CLE, code); } catch (erreur) { /* ignoré */ }
    location.reload();
  };

  /* ---------- mode « collecte » (outil de développement) : liste les textes affichés ---------- */
  const collecte = (() => { try { return localStorage.getItem("focusflow-collecte") === "1"; } catch (e) { return false; } })();
  const vus = new Set();
  if (collecte) window.__textesVus = vus;

  /* ---------- traduction du DOM ---------- */
  const ATTRIBUTS = ["placeholder", "title", "aria-label", "alt"];
  const IGNORES = "script,style,textarea,input,select,[contenteditable],[data-notr]";

  function ignore(noeud) {
    const parent = noeud.nodeType === 1 ? noeud : noeud.parentElement;
    return !parent || !!parent.closest(IGNORES);
  }

  // Ce que nous avons nous-mêmes écrit : on n'y retouche jamais (évite une double traduction)
  const ecrit = new WeakMap();

  function noeudTexte(noeud) {
    if (ignore(noeud)) return;
    const brut = noeud.nodeValue;
    if (ecrit.get(noeud) === brut) return;
    if (collecte && /[A-Za-zÀ-ÿ]{2}/.test(brut)) vus.add(brut.trim());
    if (App.langue === "fr") return;
    const traduit = App.tr(brut);
    if (traduit !== brut) { noeud.nodeValue = traduit; ecrit.set(noeud, traduit); }
  }

  const ecritAttr = new WeakMap();

  function attributs(el) {
    if (el.nodeType !== 1) return;
    const parent = el.closest("script,style,[data-notr]");
    if (parent) return;
    ATTRIBUTS.forEach((nom) => {
      const valeur = el.getAttribute(nom);
      if (!valeur) return;
      const memo = ecritAttr.get(el);
      if (memo && memo[nom] === valeur) return;
      if (collecte && /[A-Za-zÀ-ÿ]{2}/.test(valeur)) vus.add(valeur.trim());
      if (App.langue === "fr") return;
      const traduit = App.tr(valeur);
      if (traduit !== valeur) {
        el.setAttribute(nom, traduit);
        ecritAttr.set(el, Object.assign(memo || {}, { [nom]: traduit }));
      }
    });
  }

  function parcourir(racine) {
    if (racine.nodeType === 3) { noeudTexte(racine); return; }
    if (racine.nodeType !== 1) return;
    attributs(racine);
    if (racine.closest(IGNORES) && !racine.matches("input,textarea")) return;
    const marcheur = document.createTreeWalker(racine, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let n = marcheur.nextNode();
    while (n) {
      if (n.nodeType === 3) noeudTexte(n); else attributs(n);
      n = marcheur.nextNode();
    }
  }

  function demarrer() {
    if (App.langue === "fr" && !collecte) return;
    parcourir(document.body);
    document.title = App.tr(document.title);
    new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "childList") m.addedNodes.forEach(parcourir);
        else if (m.type === "characterData") noeudTexte(m.target);
        else if (m.type === "attributes") attributs(m.target);
      }
      if (App.langue !== "fr") document.title = App.tr(document.title);
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTS });
  }

  /* ---------- boîtes de dialogue du navigateur (confirm, alert, prompt) ---------- */
  if (App.langue !== "fr") {
    const confirmer = window.confirm.bind(window);
    const alerter = window.alert.bind(window);
    const demander = window.prompt.bind(window);
    window.confirm = (m) => confirmer(App.tr(m));
    window.alert = (m) => alerter(App.tr(m));
    window.prompt = (m, d) => demander(App.tr(m), d);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
