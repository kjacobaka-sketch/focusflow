"""
Tests de bout en bout avec le VRAI serveur (uvicorn) et un navigateur :
création de compte, synchronisation réussie et tableau de bord.
Ignorés si Playwright ou Chromium n'est pas installé.
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

RACINE = Path(__file__).resolve().parents[2]


def ms(annee, mois, jour, heure=12):
    return int(datetime(annee, mois, jour, heure, tzinfo=timezone.utc).timestamp() * 1000)


def appel(url, methode="GET", corps=None, jeton=None):
    donnees = json.dumps(corps).encode() if corps is not None else None
    requete = urllib.request.Request(url, data=donnees, method=methode)
    requete.add_header("Content-Type", "application/json")
    if jeton:
        requete.add_header("Authorization", "Bearer " + jeton)
    with urllib.request.urlopen(requete, timeout=10) as r:
        return json.loads(r.read() or b"{}")


@pytest.fixture(scope="module")
def serveur():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = dict(os.environ, MES_BLOCS_DB=os.path.join(tempfile.mkdtemp(), "e2e.db"),
               MES_BLOCS_SANS_RAPPELS="1", MES_BLOCS_ORIGINES="*")
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "serveur.main:app", "--host", "127.0.0.1", "--port", str(port)],
                            cwd=RACINE, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f"http://127.0.0.1:{port}"
    for _ in range(50):
        try:
            appel(base + "/api/sante")
            break
        except Exception:
            time.sleep(0.2)
    yield base
    proc.terminate()


@pytest.fixture(scope="module")
def compte(serveur):
    nom = "e2e" + os.urandom(3).hex()
    r = appel(serveur + "/api/inscription", "POST", {"nom": nom, "mot_de_passe": "Tr0mbone-verte"})
    donnees = {
        "format": "mes-blocs", "version": 3, "corbeille": [], "supprimees": [],
        "pages": [{"id": "p1", "titre": "Cours", "blocs": [
            {"id": "a", "type": "tache", "texte": "Réviser", "fait": True, "niveau": 0, "tags": [],
             "echeance": "2026-11-03", "creeLe": ms(2026, 11, 2), "faitLe": ms(2026, 11, 3, 12)},
            {"id": "b", "type": "tache", "texte": "Rendre", "fait": True, "niveau": 0, "tags": [],
             "echeance": "2026-11-05", "creeLe": ms(2026, 11, 2), "faitLe": ms(2026, 11, 10, 20)},
        ]}],
        "stats": {"faits": {}, "pomodoros": {}},
    }
    appel(serveur + "/api/donnees", "PUT", {"base_version": 0, "donnees": donnees}, jeton=r["token"])
    return {"nom": nom, "token": r["token"]}


def connecte(navigateur, serveur, compte):
    """Une session du navigateur connectée au compte, sur le serveur réel."""
    contexte = navigateur.new_context(viewport={"width": 1100, "height": 800})
    page = contexte.new_page()
    erreurs = []
    page.on("pageerror", lambda e: erreurs.append(str(e)))
    page.goto(serveur + "/", wait_until="load")
    page.evaluate("""([t, n]) => localStorage.setItem('mes-blocs-sync', JSON.stringify(
        { token: t, nom: n, url: '', auto: true, version: 0 }))""", [compte["token"], compte["nom"]])
    page.reload(wait_until="load")
    page.wait_for_timeout(1500)
    page.evaluate("document.getElementById('feuille')?.close?.()")
    page.keyboard.press("Escape")
    page.erreurs = erreurs
    return contexte, page


def test_synchro_vide_l_etat_en_attente(navigateur, serveur, compte):
    contexte, page = connecte(navigateur, serveur, compte)
    page.evaluate("App.ouvrirPage(App.etat.pages[0].id)")
    page.locator('[contenteditable="true"]:not(#titre-page)').first.click()
    page.keyboard.press("End")
    page.keyboard.type(" (vérif)")
    # La modification passe « en attente », puis la synchro réussit et l'efface
    # Lecture régulière de l'état (pas d'attente de chaîne JS : la politique de sécurité du serveur l'interdit)
    def attente(valeur, delai):
        fin = time.time() + delai
        while time.time() < fin:
            if page.evaluate("JSON.parse(localStorage.getItem('mes-blocs-sync')).enAttente") == valeur:
                return True
            time.sleep(0.25)
        return False
    assert attente(True, 5), "la modification doit être marquée « en attente »"
    assert attente(False, 25), "la synchronisation doit effacer l'attente"
    config = page.evaluate("JSON.parse(localStorage.getItem('mes-blocs-sync'))")
    assert config.get("dernierEnvoi", 0) > 0
    assert page.erreurs == []
    contexte.close()


def test_tableau_de_bord_affiche_la_carte(navigateur, serveur, compte):
    contexte, page = connecte(navigateur, serveur, compte)
    page.evaluate("App.Analyse.ouvrir()")
    page.wait_for_selector(".carte-heures", timeout=10000)
    assert page.locator(".carte-case").count() == 7 * 24
    # Deux tâches terminées : la somme des cases colorées par leur titre vaut 2 (en tenant compte des fuseaux)
    titres = page.locator(".carte-case[title]").evaluate_all("els => els.map(e => e.title)")
    assert sum(int(t.split(" : ")[1].split(" ")[0]) for t in titres if " : " in t) >= 2
    assert page.erreurs == []
    contexte.close()
