/* =====================================================================
   FocusFlow — blocs « Tableau » (lignes et colonnes, comme une petite base)
   • Colonnes : texte, nombre ou date. Renommer une colonne en cliquant dessus.
   • Cliquer sur un en-tête trie l'affichage (le tri n'est pas enregistré).
   • Les données sont dans le bloc : elles se sauvegardent et se synchronisent avec la page.
   ===================================================================== */
"use strict";

const TYPES_COLONNE = { texte: "Texte", nombre: "Nombre", date: "Date" };
const MAX_COLONNES = 20;
const MAX_LIGNES = 500;

App.colonnesParDefaut = () => [
  { id: "c0", nom: "Nom", type: "texte" },
  { id: "c1", nom: "Valeur", type: "nombre" },
];

App.creerTableau = function (bloc) {
  const racine = document.createElement("div");
  racine.className = "tableau-bloc";
  let tri = { colonne: null, sens: 1 };
  const enregistrer = () => { bloc.maj = Date.now(); App.sauver(); };
  const nouvelId = (prefixe) => prefixe + Math.random().toString(36).slice(2, 8);

  function valeursTriees() {
    const lignes = bloc.lignes.slice();
    if (!tri.colonne) return lignes;
    const col = bloc.colonnes.find((c) => c.id === tri.colonne);
    if (!col) return lignes;
    return lignes.sort((a, b) => {
      const va = a.cellules[col.id] || "", vb = b.cellules[col.id] || "";
      if (col.type === "nombre") return ((parseFloat(va) || 0) - (parseFloat(vb) || 0)) * tri.sens;
      return va.localeCompare(vb, undefined, { numeric: true }) * tri.sens;
    });
  }

  function cellule(ligne, col) {
    const champ = document.createElement("input");
    champ.type = col.type === "nombre" ? "text" : col.type === "date" ? "date" : "text";
    if (col.type === "nombre") champ.inputMode = "decimal";
    champ.className = "tableau-cellule";
    champ.value = ligne.cellules[col.id] || "";
    champ.setAttribute("aria-label", (col.nom || "Colonne") + ", ligne " + (bloc.lignes.indexOf(ligne) + 1));
    champ.addEventListener("input", () => {
      ligne.cellules[col.id] = champ.value.slice(0, 500);
      enregistrer();
    });
    return champ;
  }

  function entete(col) {
    const th = document.createElement("th");
    th.scope = "col";
    if (tri.colonne === col.id) th.setAttribute("aria-sort", tri.sens > 0 ? "ascending" : "descending");
    const bouton = document.createElement("button");
    bouton.type = "button";
    bouton.className = "tableau-tri";
    const fleche = tri.colonne === col.id ? (tri.sens > 0 ? " ▲" : " ▼") : "";
    bouton.textContent = (col.nom || "Colonne") + fleche;
    bouton.title = "Trier par " + (col.nom || "cette colonne");
    bouton.addEventListener("click", () => {
      tri = tri.colonne === col.id ? { colonne: col.id, sens: -tri.sens } : { colonne: col.id, sens: 1 };
      dessiner();
    });
    const renommer = document.createElement("input");
    renommer.type = "text";
    renommer.className = "tableau-nom";
    renommer.value = col.nom;
    renommer.maxLength = 80;
    renommer.setAttribute("aria-label", "Nom de la colonne");
    renommer.addEventListener("input", () => { col.nom = renommer.value.slice(0, 80); enregistrer(); });
    renommer.addEventListener("change", () => dessiner());
    const type = document.createElement("select");
    type.className = "tableau-type";
    type.setAttribute("aria-label", "Type de la colonne");
    Object.keys(TYPES_COLONNE).forEach((t) => {
      const o = document.createElement("option");
      o.value = t; o.textContent = TYPES_COLONNE[t];
      if (col.type === t) o.selected = true;
      type.append(o);
    });
    type.addEventListener("change", () => { col.type = type.value; enregistrer(); dessiner(); });
    const supprimer = document.createElement("button");
    supprimer.type = "button";
    supprimer.className = "tableau-supprimer";
    supprimer.textContent = "×";
    supprimer.setAttribute("aria-label", "Supprimer la colonne " + (col.nom || ""));
    supprimer.addEventListener("click", async () => {
      if (bloc.colonnes.length <= 1) { App.Toast.afficher("Un tableau garde au moins une colonne"); return; }
      if (!(await App.Confirmer("Supprimer la colonne « " + (col.nom || "sans nom") + " » et ses valeurs ?"))) return;
      bloc.colonnes = bloc.colonnes.filter((c) => c !== col);
      bloc.lignes.forEach((l) => delete l.cellules[col.id]);
      if (tri.colonne === col.id) tri = { colonne: null, sens: 1 };
      enregistrer(); dessiner();
    });
    th.append(bouton, renommer, type, supprimer);
    return th;
  }

  function dessiner() {
    racine.replaceChildren();
    const enveloppe = document.createElement("div");
    enveloppe.className = "tableau-defilement";
    const table = document.createElement("table");
    table.className = "tableau";
    const tete = document.createElement("thead");
    const ligneTete = document.createElement("tr");
    bloc.colonnes.forEach((c) => ligneTete.append(entete(c)));
    ligneTete.append(document.createElement("th"));
    tete.append(ligneTete);
    const corps = document.createElement("tbody");
    valeursTriees().forEach((ligne) => {
      const tr = document.createElement("tr");
      bloc.colonnes.forEach((c) => {
        const td = document.createElement("td");
        td.append(cellule(ligne, c));
        tr.append(td);
      });
      const td = document.createElement("td");
      const suppr = document.createElement("button");
      suppr.type = "button";
      suppr.className = "tableau-supprimer";
      suppr.textContent = "×";
      suppr.setAttribute("aria-label", "Supprimer cette ligne");
      suppr.addEventListener("click", () => {
        bloc.lignes = bloc.lignes.filter((l) => l !== ligne);
        enregistrer(); dessiner();
      });
      td.append(suppr);
      tr.append(td);
      corps.append(tr);
    });
    table.append(tete, corps);
    enveloppe.append(table);
    racine.append(enveloppe);

    const barre = document.createElement("div");
    barre.className = "tableau-barre";
    const ajouterLigne = document.createElement("button");
    ajouterLigne.type = "button";
    ajouterLigne.className = "btn-secondaire petit";
    ajouterLigne.textContent = "+ Ligne";
    ajouterLigne.disabled = bloc.lignes.length >= MAX_LIGNES;
    ajouterLigne.addEventListener("click", () => {
      bloc.lignes.push({ id: nouvelId("l"), cellules: {} });
      enregistrer(); dessiner();
      racine.querySelector("tbody tr:last-child input")?.focus();
    });
    const ajouterColonne = document.createElement("button");
    ajouterColonne.type = "button";
    ajouterColonne.className = "btn-secondaire petit";
    ajouterColonne.textContent = "+ Colonne";
    ajouterColonne.disabled = bloc.colonnes.length >= MAX_COLONNES;
    ajouterColonne.addEventListener("click", () => {
      bloc.colonnes.push({ id: nouvelId("c"), nom: "Colonne " + (bloc.colonnes.length + 1), type: "texte" });
      enregistrer(); dessiner();
    });
    barre.append(ajouterLigne, ajouterColonne);
    racine.append(barre);
  }

  dessiner();
  return racine;
};
