/* =====================================================================
   FocusFlow — import de tâches depuis un fichier CSV
   • Accepte le CSV exporté par FocusFlow (séparateur « ; »), ou un CSV
     à virgules, par exemple celui de Todoist ou de Notion.
   • Colonnes reconnues par leur nom (français ou anglais, sans accents) :
       tâche / texte / task / content   → le texte de la tâche (obligatoire)
       page / projet / project          → la page où ranger la tâche
       fait / done / terminé            → 1 ou oui = terminée
       échéance / date / due            → AAAA-MM-JJ ou JJ/MM/AAAA
       heure / time                     → HH:MM
       tags / étiquettes / labels       → séparés par des espaces ou des virgules
   • Aperçu avant import. Les pages qui existent déjà (même nom) reçoivent les tâches.
   ===================================================================== */
(function () {


  const normaliser = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

  const CORRESPONDANCES = {
    tache: ["tache", "taches", "texte", "task", "content", "titre", "nom", "name"],
    page: ["page", "projet", "project", "liste", "list"],
    fait: ["fait", "faite", "done", "termine", "terminee", "completed", "statut", "status"],
    echeance: ["echeance", "date", "due", "due date", "due_date", "echeance date"],
    heure: ["heure", "time", "horaire"],
    tags: ["tags", "tag", "etiquettes", "etiquette", "labels", "label"],
  };

  /* Découpe un CSV en lignes de cases. Gère les guillemets et les retours à la ligne. */
  function lireCsv(texte) {
    texte = texte.replace(/^﻿/, "");
    const premiere = texte.split(/\r?\n/)[0] || "";
    const separateur = (premiere.match(/;/g) || []).length >= (premiere.match(/,/g) || []).length ? ";" : ",";
    const lignes = [];
    let ligne = [], case_ = "", dansGuillemets = false;
    for (let i = 0; i < texte.length; i++) {
      const c = texte[i];
      if (dansGuillemets) {
        if (c === '"' && texte[i + 1] === '"') { case_ += '"'; i++; }
        else if (c === '"') dansGuillemets = false;
        else case_ += c;
      } else if (c === '"') dansGuillemets = true;
      else if (c === separateur) { ligne.push(case_); case_ = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && texte[i + 1] === "\n") i++;
        ligne.push(case_); lignes.push(ligne); ligne = []; case_ = "";
      } else case_ += c;
    }
    if (case_ !== "" || ligne.length) { ligne.push(case_); lignes.push(ligne); }
    return lignes.filter((l) => l.some((x) => x.trim() !== ""));
  }

  /* Repère la position de chaque colonne utile d'après l'en-tête. */
  function colonnes(entete) {
    const trouvees = {};
    entete.forEach((nom, index) => {
      const n = normaliser(nom);
      for (const cle of Object.keys(CORRESPONDANCES)) {
        if (trouvees[cle] === undefined && CORRESPONDANCES[cle].includes(n)) { trouvees[cle] = index; break; }
      }
    });
    return trouvees;
  }

  function dateIso(valeur) {
    const v = String(valeur || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
    if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    return "";
  }

  /* Transforme le CSV en tâches prêtes à être ajoutées. Ne modifie rien. */
  function analyser(texte) {
    const lignes = lireCsv(texte);
    if (lignes.length < 2) return { taches: [], erreur: "Le fichier ne contient aucune tâche." };
    const col = colonnes(lignes[0]);
    if (col.tache === undefined) return { taches: [], erreur: "Je ne trouve pas de colonne « tâche » ou « task » dans la première ligne." };

    const taches = [];
    let ignorees = 0;
    lignes.slice(1).forEach((l) => {
      const val = (cle) => (col[cle] !== undefined ? String(l[col[cle]] || "").trim() : "");
      const texteTache = val("tache");
      if (!texteTache) { ignorees++; return; }
      const fait = ["1", "oui", "yes", "true", "x", "fait", "done"].includes(normaliser(val("fait")));
      const tags = val("tags").split(/[\s,]+/).map((t) => t.replace(/^#/, "")).filter(Boolean);
      taches.push({
        page: val("page") || "Tâches importées",
        texte: texteTache, fait,
        echeance: dateIso(val("echeance")),
        heure: /^\d{2}:\d{2}$/.test(val("heure")) ? val("heure") : "",
        tags,
      });
    });
    return { taches, ignorees };
  }

  /* Ajoute les tâches aux pages de l'app (crée les pages manquantes). */
  function ajouter(taches) {
    const parPage = new Map();
    taches.forEach((t) => {
      if (!parPage.has(t.page)) parPage.set(t.page, []);
      parPage.get(t.page).push(t);
    });
    let nbPages = 0;
    parPage.forEach((liste, nom) => {
      let page = App.etat.pages.find((p) => (p.titre || "").toLowerCase() === nom.toLowerCase() && !p.suppr);
      if (!page) {
        page = App.nouvellePage(nom);
        page.blocs = [];
        App.etat.pages.push(page);
        nbPages++;
      } else if (page.blocs.length === 1 && page.blocs[0].type === "paragraphe" && !page.blocs[0].texte) {
        page.blocs = []; // retire le bloc vide d'une page existante
      }
      liste.forEach((t) => {
        const bloc = App.nouveauBloc("tache", t.texte);
        bloc.fait = t.fait;
        bloc.faitLe = t.fait ? Date.now() : 0;
        bloc.echeance = t.echeance;
        bloc.heure = t.heure;
        bloc.tags = t.tags;
        page.blocs.push(bloc);
      });
      page.maj = Date.now();
    });
    App.sauver();
    if (App.afficherPages) App.afficherPages();
    return { nbTaches: taches.length, nbPages };
  }

  /* Ouvre l'aperçu, puis importe. */
  function ouvrir() {
    const entree = App.el("input", { type: "file", accept: ".csv,text/csv", hidden: true, onchange: () => lire(entree.files[0]) });
    entree.click();
  }

  function lire(fichier) {
    if (!fichier) return;
    if (fichier.size > 2 * 1024 * 1024) { App.Toast.afficher("Fichier trop gros (2 Mo maximum)"); return; }
    const lecteur = new FileReader();
    lecteur.onerror = () => App.Toast.afficher("Impossible de lire ce fichier");
    lecteur.onload = () => {
      const { taches, ignorees, erreur } = analyser(String(lecteur.result));
      if (erreur) { App.Toast.afficher(erreur); return; }
      const pages = new Set(taches.map((t) => t.page)).size;
      const faites = taches.filter((t) => t.fait).length;
      App.Feuille.ouvrir("Importer des tâches", [
        App.el("p", null, taches.length + " tâche" + (taches.length > 1 ? "s" : "") + " trouvée" + (taches.length > 1 ? "s" : "") + " (" + faites + " terminée" + (faites > 1 ? "s" : "") + "), réparties dans " + pages + " page" + (pages > 1 ? "s" : "") + "."),
        ignorees ? App.el("p", { class: "aide" }, ignorees + " ligne" + (ignorees > 1 ? "s" : "") + " sans texte de tâche " + (ignorees > 1 ? "ont" : "a") + " été ignorée" + (ignorees > 1 ? "s" : "") + ".") : "",
        App.el("p", { class: "aide" }, "Les pages qui portent le même nom qu'une de tes pages reçoivent les tâches. Les autres pages sont créées. Rien n'est supprimé."),
        App.el("div", { class: "actions" },
          App.el("button", { type: "button", class: "btn-primaire", onclick: () => {
            const r = ajouter(taches);
            App.Feuille.fermer();
            App.Toast.afficher(r.nbTaches + " tâche" + (r.nbTaches > 1 ? "s" : "") + " importée" + (r.nbTaches > 1 ? "s" : "") + " ✅");
          } }, "Importer"),
          App.el("button", { type: "button", class: "btn-secondaire", onclick: () => App.Feuille.fermer() }, "Annuler")),
      ]);
    };
    lecteur.readAsText(fichier, "utf-8");
  }

  App.ImportCSV = { analyser, ajouter, ouvrir, lireCsv };
})();
