"""Vérifie les fichiers de traduction (js/traductions.js) : pas de colonne vide, pas de doublon."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

RACINE = Path(__file__).resolve().parent.parent
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js n'est pas installé")

SCRIPT = """
const fs = require('fs'), vm = require('vm');
const ctx = {App: {}}; vm.createContext(ctx); vm.runInContext('globalThis.App = App;', ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
console.log(JSON.stringify({
  trad: ctx.App.TRADUCTIONS, graines: ctx.App.GRAINES,
  regles: ctx.App.REGLES.map(r => [r[0].source, typeof r[1], typeof r[2]])
}));
"""


@pytest.fixture(scope="module")
def donnees():
    sortie = subprocess.run(["node", "-e", SCRIPT, str(RACINE / "js" / "traductions.js")],
                            capture_output=True, text=True, check=True).stdout
    return json.loads(sortie)


def test_chaque_ligne_a_trois_colonnes_non_vides(donnees):
    for liste in (donnees["trad"], donnees["graines"]):
        for ligne in liste:
            assert len(ligne) == 3 and all(isinstance(c, str) and c for c in ligne), ligne


def test_pas_de_doublon(donnees):
    for liste in (donnees["trad"], donnees["graines"]):
        cles = [ligne[0] for ligne in liste]
        assert len(cles) == len(set(cles)), [c for c in cles if cles.count(c) > 1]


def test_les_textes_de_depart_ne_sont_pas_dans_le_dictionnaire_d_affichage(donnees):
    # Sinon tes propres pages (ex. « Bienvenue ») seraient traduites à l'affichage.
    communs = {l[0] for l in donnees["trad"]} & {l[0] for l in donnees["graines"]}
    assert communs == set(), communs


def test_les_regles_ont_un_remplacement_pour_chaque_langue(donnees):
    for source, en, es in donnees["regles"]:
        assert en in ("string", "function") and es in ("string", "function"), source


def test_i18n_est_charge_avant_store():
    html = (RACINE / "index.html").read_text(encoding="utf-8")
    assert html.index("js/i18n.js") < html.index("js/traductions.js") < html.index("js/store.js")
