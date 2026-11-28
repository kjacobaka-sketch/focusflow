"""Durcissement : hachage, mots de passe faibles, sessions, en-têtes."""
import secrets
import time
from pathlib import Path

from fastapi.testclient import TestClient

from serveur import main


def test_en_tetes_de_securite(client):
    r = client.get("/")
    csp = r.headers["content-security-policy"]
    assert "script-src 'self'" in csp and "frame-ancestors 'none'" in csp and "object-src 'none'" in csp
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["referrer-policy"] == "no-referrer"
    assert "strict-transport-security" not in r.headers            # pas de HSTS en http simple
    assert "content-security-policy" not in client.get("/js/store.js").headers    # seulement sur les pages HTML
    assert client.get("/api/sante").headers["cache-control"] == "no-store"


def test_hsts_en_https():
    with TestClient(main.app, base_url="https://serveur.exemple") as c:
        assert "max-age=" in c.get("/api/sante").headers["strict-transport-security"]


def test_page_partagee_garde_sa_propre_csp(client, utilisateur, envoyer):
    envoyer({"pages": [{"id": "p1", "titre": "T", "blocs": []}]})
    chemin = client.post("/api/partages", headers=utilisateur["H"], json={"page_id": "p1"}).json()["chemin"]
    r = client.get(chemin)
    assert "default-src 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-frame-options"] == "DENY"


def test_mots_de_passe_trop_faciles_refuses(client):
    for mdp in ("password", "12345678", "aaaaaaaaaa", "monnomcomplet"):
        nom = "monnomcomplet" if mdp == "monnomcomplet" else "test" + secrets.token_hex(3)
        r = client.post("/api/inscription", json={"nom": nom, "mot_de_passe": mdp})
        assert r.status_code == 422, mdp
        assert "facile à deviner" in r.json()["detail"]


def test_nouveaux_comptes_utilisent_le_reglage_actuel(client):
    client.post("/api/inscription", json={"nom": "recent", "mot_de_passe": "Tr0mbone-verte"})
    with main.connexion() as base:
        assert base.execute("SELECT reglage FROM utilisateurs WHERE nom='recent'").fetchone()[0] == main.PARAMETRES_ACTUELS


def test_ancien_compte_mis_a_niveau_a_la_connexion(client):
    """Un compte créé avec l'ancien réglage scrypt continue de fonctionner, puis est re-haché."""
    sel = secrets.token_bytes(16)
    with main.connexion() as base:
        base.execute("INSERT INTO utilisateurs (nom, sel, hash, cree, reglage) VALUES (?,?,?,?,?)",
                     ("ancien", sel, main.hacher("MotDePasse-Ancien9", sel, "n14"), time.time(), "n14"))
    assert client.post("/api/connexion", json={"nom": "ancien", "mot_de_passe": "faux-faux-faux1"}).status_code == 401
    assert client.post("/api/connexion", json={"nom": "ancien", "mot_de_passe": "MotDePasse-Ancien9"}).status_code == 200
    with main.connexion() as base:
        ligne = base.execute("SELECT sel, hash, reglage FROM utilisateurs WHERE nom='ancien'").fetchone()
    assert ligne["reglage"] == main.PARAMETRES_ACTUELS and ligne["sel"] != sel
    assert client.post("/api/connexion", json={"nom": "ancien", "mot_de_passe": "MotDePasse-Ancien9"}).status_code == 200


def test_au_plus_20_sessions_par_compte(client):
    client.post("/api/inscription", json={"nom": "multi", "mot_de_passe": "Tr0mbone-verte"})
    premier = None
    for i in range(22):
        main._essais.clear()
        r = client.post("/api/connexion", json={"nom": "multi", "mot_de_passe": "Tr0mbone-verte"})
        premier = premier or r.json()["token"]
        time.sleep(0.01)
    with main.connexion() as base:
        n = base.execute("SELECT COUNT(*) FROM sessions s JOIN utilisateurs u ON u.id=s.user_id WHERE u.nom='multi'").fetchone()[0]
    assert n <= 20
    assert client.get("/api/donnees", headers={"Authorization": "Bearer " + premier}).status_code == 401   # la plus ancienne a été retirée


def test_sessions_expirees_refusees(client, utilisateur):
    with main.connexion() as base:
        base.execute("UPDATE sessions SET expire = ?", (time.time() - 1,))
    assert client.get("/api/donnees", headers=utilisateur["H"]).status_code == 401


# ---------------------------------------------------------------- audit : adresse IP, mémoire, CSP

def test_ip_inventee_derriere_proxy_ne_contourne_pas_la_limite(client, monkeypatch):
    """Un attaquant qui change X-Forwarded-For à chaque essai ne doit pas échapper à la limite par nom."""
    monkeypatch.setenv("MES_BLOCS_PROXY", "1")
    codes = []
    for i in range(40):
        r = client.post("/api/connexion", json={"nom": "cible-limite", "mot_de_passe": "Mauvais-mdp-%d" % i},
                        headers={"X-Forwarded-For": "6.6.6.%d, 10.0.0.1" % i})
        codes.append(r.status_code)
    assert 429 in codes


def test_ip_client_lit_la_derniere_adresse_du_proxy(monkeypatch):
    from serveur import main

    class Fausse:
        headers = {"x-forwarded-for": "6.6.6.6, 203.0.113.9"}
        client = None

    monkeypatch.setenv("MES_BLOCS_PROXY", "1")
    assert main.ip_client(Fausse()) == "203.0.113.9"
    monkeypatch.delenv("MES_BLOCS_PROXY")
    assert main.ip_client(Fausse()) == "?"


def test_hachage_sature_renvoie_503(monkeypatch):
    import threading
    from fastapi import HTTPException
    from serveur import main

    monkeypatch.setattr(main, "_places_hachage", threading.BoundedSemaphore(0))
    monkeypatch.setattr(threading.BoundedSemaphore, "acquire", lambda self, timeout=None: False)
    try:
        main.hacher("x" * 10, b"0" * 16)
        assert False
    except HTTPException as e:
        assert e.status_code == 503


def test_limiter_purge_les_anciennes_cles():
    from serveur import main

    main._essais.clear()
    for i in range(5001):
        main._essais["vieux:%d" % i] = [time.time() - 7200]
    main.limiter("neuf", 5, 60)
    assert len(main._essais) < 100


def test_index_contient_une_csp():
    html = (Path(__file__).resolve().parent.parent / "index.html").read_text(encoding="utf-8")
    assert 'http-equiv="Content-Security-Policy"' in html and "script-src 'self'" in html
