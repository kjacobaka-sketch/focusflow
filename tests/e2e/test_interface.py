"""
Tests de bout en bout de l'interface (navigateur réel, Chromium via Playwright).

Ils lancent l'appli statique avec un petit serveur local et vérifient les
fonctions utilisateur : palette, liens entre pages, barre qui se masque,
import CSV, tableaux, pièces jointes, état hors ligne, accessibilité.

Si Playwright ou Chromium n'est pas installé, les tests sont ignorés (et non en échec).
Installation : pip install -r requirements-dev.txt && python -m playwright install chromium
"""
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

RACINE = Path(__file__).resolve().parents[2]


def port_libre():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="session")
def url():
    port = port_libre()
    serveur = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=RACINE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    time.sleep(0.8)
    yield f"http://127.0.0.1:{port}/index.html"
    serveur.terminate()


@pytest.fixture(scope="session")
def navigateur():
    with sync_api.sync_playwright() as pw:
        try:
            b = pw.chromium.launch()
        except Exception as erreur:  # Chromium pas installé
            pytest.skip(f"Chromium indisponible : {erreur}")
        yield b
        b.close()


@pytest.fixture
def appli(navigateur, url):
    """Une session neuve (stockage vide) avec l'appli chargée et la fenêtre d'accueil fermée."""
    contexte = navigateur.new_context(viewport={"width": 1100, "height": 800})
    page = contexte.new_page()
    erreurs = []
    page.on("pageerror", lambda e: erreurs.append(str(e)))
    page.goto(url, wait_until="load")
    page.wait_for_timeout(800)
    page.evaluate("document.getElementById('feuille')?.close?.()")
    page.keyboard.press("Escape")
    page.erreurs = erreurs
    yield page
    contexte.close()


def ouvrir_page_demo(page, index=1):
    page.evaluate(f"App.ouvrirPage(App.etat.pages[{index}].id)")
    page.wait_for_timeout(300)


def nouveau_bloc(page, type_bloc):
    """Ajoute un bloc du type donné à la page ouverte et renvoie son identifiant."""
    return page.evaluate(
        """(t) => { const bl = App.nouveauBloc(t); App.page().blocs.push(bl);
                   App.afficherBlocs(bl.id, 'fin', bl.id); return bl.id; }""",
        type_bloc,
    )


def test_chargement_sans_erreur(appli):
    assert appli.erreurs == []


def test_palette_ctrl_k(appli):
    appli.keyboard.press("Control+k")
    assert appli.evaluate("document.getElementById('palette').open") is True
    appli.keyboard.press("Escape")


def test_lien_entre_pages(appli):
    ouvrir_page_demo(appli, 0)
    appli.locator('[contenteditable="true"]:not(#titre-page)').first.click()
    appli.keyboard.press("End")
    appli.keyboard.type(" [[My")
    appli.wait_for_timeout(300)
    appli.keyboard.press("Enter")
    appli.wait_for_timeout(300)
    liens = appli.evaluate("[...document.querySelectorAll('a.lien-page')].map(a => a.textContent)")
    assert "My projects" in liens


def test_barre_se_cache_en_descendant(appli):
    ouvrir_page_demo(appli, 1)
    appli.evaluate("const d = document.createElement('div'); d.style.height = '3000px'; document.getElementById('page').appendChild(d)")
    appli.wait_for_timeout(200)
    # Défilement programmatique : fiable sur un serveur CI sans fenêtre réelle
    appli.evaluate("window.scrollTo(0, 0)")
    appli.wait_for_timeout(100)
    appli.evaluate("window.scrollTo(0, 400)")
    appli.wait_for_timeout(400)
    assert appli.evaluate("window.scrollY") > 0, "la page doit avoir défilé"
    assert appli.evaluate("document.querySelector('.barre').classList.contains('barre-cachee')") is True
    appli.evaluate("window.scrollTo(0, 200)")
    appli.wait_for_timeout(400)
    assert appli.evaluate("document.querySelector('.barre').classList.contains('barre-cachee')") is False


def test_import_csv_format_fichier_et_todoist(appli):
    resultat = appli.evaluate(
        """() => {
            const a = App.ImportCSV.analyser('"page";"tache";"fait";"echeance"\\r\\n"Projets";"Relire ""le"" rapport";1;"2026-12-02"\\r\\n');
            const t = App.ImportCSV.analyser('TYPE,CONTENT,DATE\\nTask,"Acheter du pain, du lait","03/12/2026"\\n');
            return { a: a.taches, t: t.taches };
        }"""
    )
    assert resultat["a"][0]["texte"] == 'Relire "le" rapport'
    assert resultat["a"][0]["fait"] is True
    assert resultat["a"][0]["echeance"] == "2026-12-02"
    assert resultat["t"][0]["texte"] == "Acheter du pain, du lait"
    assert resultat["t"][0]["echeance"] == "2026-12-03"


def test_tableau_tri_et_persistance(appli):
    ouvrir_page_demo(appli, 1)
    bloc_id = nouveau_bloc(appli, "tableau")
    lignes = appli.locator(f'[data-id="{bloc_id}"] tbody tr')
    lignes.nth(0).locator("input").nth(0).fill("Banane")
    lignes.nth(0).locator("input").nth(1).fill("12")
    lignes.nth(1).locator("input").nth(0).fill("Ananas")
    lignes.nth(1).locator("input").nth(1).fill("3")
    appli.locator(f'[data-id="{bloc_id}"] th .tableau-tri').nth(1).click()
    ordre = appli.locator(f'[data-id="{bloc_id}"] tbody tr input[aria-label^="Valeur"]').evaluate_all(
        "els => els.map(e => e.value)")
    assert ordre == ["3", "12"]  # tri croissant sur une colonne Nombre : 3 avant 12
    appli.evaluate("App.sauver()")
    appli.wait_for_timeout(300)
    lignes_sauvees = appli.evaluate(
        """(id) => { const b = App.etat.pages.flatMap(p => p.blocs).find(x => x.id === id);
                     return b.lignes.map(l => Object.values(l.cellules)); }""", bloc_id)
    assert ["Banane", "12"] in lignes_sauvees


def test_piece_jointe_pdf(appli, tmp_path):
    ouvrir_page_demo(appli, 1)
    bloc_id = nouveau_bloc(appli, "fichier")
    pdf = tmp_path / "test.pdf"
    pdf.write_bytes(b"%PDF-1.4\n%test FocusFlow\n%%EOF\n")
    with appli.expect_file_chooser() as info:
        appli.evaluate("(id) => App.choisirFichier(id)", bloc_id)
    info.value.set_files(str(pdf))
    appli.wait_for_timeout(800)
    bloc = appli.evaluate(
        "(id) => { const b = App.etat.pages.flatMap(p => p.blocs).find(x => x.id === id); return {src: b.src, nom: b.fichierNom}; }",
        bloc_id)
    assert bloc["nom"] == "test.pdf"
    assert bloc["src"].startswith("idb:")
    assert appli.locator(".fichier-carte").count() >= 1


def test_hors_ligne_marque_en_attente(navigateur, url):
    """Un compte connecté dont le serveur ne répond pas garde les modifications « en attente »."""
    contexte = navigateur.new_context(viewport={"width": 1100, "height": 800})
    page = contexte.new_page()
    page.goto(url, wait_until="load")
    page.evaluate("""() => localStorage.setItem('mes-blocs-sync', JSON.stringify(
        { token: 'faux-jeton', nom: 'test', url: 'http://127.0.0.1:9', auto: true, version: 0 }))""")
    page.reload(wait_until="load")
    page.wait_for_timeout(800)
    page.evaluate("document.getElementById('feuille')?.close?.()")
    ouvrir_page_demo(page, 1)
    page.locator('[contenteditable="true"]:not(#titre-page)').first.click()
    page.keyboard.type(" modif")
    page.wait_for_timeout(400)
    config = page.evaluate("JSON.parse(localStorage.getItem('mes-blocs-sync'))")
    assert config["enAttente"] is True
    assert config["attenteDepuis"] > 0
    contexte.close()


def test_lien_d_evitement_et_focus(appli):
    appli.keyboard.press("Tab")
    assert "Aller au contenu" in appli.evaluate("document.activeElement.textContent")
    appli.keyboard.press("Tab")
    appli.keyboard.press("Tab")
    contour = appli.evaluate("getComputedStyle(document.activeElement).outlineStyle")
    assert contour == "solid"
