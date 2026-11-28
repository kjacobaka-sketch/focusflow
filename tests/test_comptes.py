"""Compte et vie privée : code de secours, changement de mot de passe, export, suppression."""
import json
import os

from conftest import tache

MDP = "Tr0mbone-verte"


def creer(client, nom=None):
    nom = nom or "c" + os.urandom(4).hex()
    r = client.post("/api/inscription", json={"nom": nom, "mot_de_passe": MDP})
    assert r.status_code == 200
    return nom, r.json()["token"], r.json()["code_secours"], {"Authorization": "Bearer " + r.json()["token"]}


def test_inscription_donne_un_code_de_secours(client):
    nom, _, code, _ = creer(client)
    assert len(code.replace("-", "")) == 20 and code.count("-") == 3
    assert not set(code.replace("-", "")) & set("01OI")           # caractères ambigus exclus


def test_le_code_n_est_jamais_stocke_en_clair(client):
    from serveur import main
    nom, _, code, _ = creer(client)
    with main.connexion() as base:
        stocke = base.execute("SELECT code_hash FROM utilisateurs WHERE nom = ?", (nom,)).fetchone()[0]
    assert code.replace("-", "") not in stocke and len(stocke) == 64


def test_mot_de_passe_oublie_avec_le_code(client):
    nom, ancien_jeton, code, H = creer(client)
    client.put("/api/donnees", headers=H, json={"base_version": 0, "donnees": {"pages": [{"id": "p", "titre": "Gardé", "blocs": []}]}})
    r = client.post("/api/recuperation", json={"nom": nom, "code": code.lower().replace("-", " "), "nouveau_mot_de_passe": "Nouveau-mdp-77"})
    assert r.status_code == 200, r.text                                # le code est tolérant (minuscules, espaces)
    nouveau = r.json()
    assert nouveau["code_secours"] != code                            # un nouveau code est émis
    assert client.get("/api/donnees", headers=H).status_code == 401   # l'ancienne session est coupée
    H2 = {"Authorization": "Bearer " + nouveau["token"]}
    assert client.get("/api/donnees", headers=H2).json()["donnees"]["pages"][0]["titre"] == "Gardé"   # données intactes
    assert client.post("/api/connexion", json={"nom": nom, "mot_de_passe": MDP}).status_code == 401
    assert client.post("/api/connexion", json={"nom": nom, "mot_de_passe": "Nouveau-mdp-77"}).status_code == 200
    # un code ne sert qu'une fois
    assert client.post("/api/recuperation", json={"nom": nom, "code": code, "nouveau_mot_de_passe": "Encore-un-autre1"}).status_code == 401


def test_recuperation_refusee_sans_indice(client):
    nom, _, code, _ = creer(client)
    faux = client.post("/api/recuperation", json={"nom": nom, "code": "AAAAA-BBBBB-CCCCC-DDDDD", "nouveau_mot_de_passe": "Nouveau-mdp-77"})
    inconnu = client.post("/api/recuperation", json={"nom": "personne-ici", "code": code, "nouveau_mot_de_passe": "Nouveau-mdp-77"})
    assert faux.status_code == inconnu.status_code == 401
    assert faux.json()["detail"] == inconnu.json()["detail"]          # ne révèle pas si le nom existe
    faible = client.post("/api/recuperation", json={"nom": nom, "code": code, "nouveau_mot_de_passe": "password"})
    assert faible.status_code == 422


def test_recuperation_limitee(client):
    nom, _, _, _ = creer(client)
    codes = [client.post("/api/recuperation", json={"nom": nom, "code": "AAAAA-BBBBB-CCCCC-DDDDD", "nouveau_mot_de_passe": "Nouveau-mdp-77"}).status_code for _ in range(8)]
    assert 429 in codes


def test_changer_le_mot_de_passe(client):
    nom, jeton, _, H = creer(client)
    autre = client.post("/api/connexion", json={"nom": nom, "mot_de_passe": MDP}).json()["token"]
    HA = {"Authorization": "Bearer " + autre}
    assert client.post("/api/mot-de-passe", headers=H, json={"actuel": "mauvais-mdp-1", "nouveau": "Autre-mdp-4242"}).status_code == 403
    assert client.post("/api/mot-de-passe", headers=H, json={"actuel": MDP, "nouveau": "password"}).status_code == 422
    assert client.post("/api/mot-de-passe", headers=H, json={"actuel": MDP, "nouveau": "Autre-mdp-4242"}).status_code == 200
    assert client.get("/api/donnees", headers=H).status_code == 200      # l'appareil courant reste connecté
    assert client.get("/api/donnees", headers=HA).status_code == 401     # les autres sont déconnectés
    assert client.post("/api/connexion", json={"nom": nom, "mot_de_passe": "Autre-mdp-4242"}).status_code == 200


def test_regenerer_le_code(client):
    nom, _, code, H = creer(client)
    assert client.post("/api/code-secours", headers=H, json={"mot_de_passe": "faux-faux-1234"}).status_code == 403
    nouveau = client.post("/api/code-secours", headers=H, json={"mot_de_passe": MDP}).json()["code_secours"]
    assert nouveau != code
    assert client.post("/api/recuperation", json={"nom": nom, "code": code, "nouveau_mot_de_passe": "Nouveau-mdp-77"}).status_code == 401
    assert client.post("/api/recuperation", json={"nom": nom, "code": nouveau, "nouveau_mot_de_passe": "Nouveau-mdp-77"}).status_code == 200


def test_ancien_compte_sans_code(client):
    """Les comptes créés avant cette fonction n'ont pas de code : la récupération est impossible tant qu'ils n'en créent pas un."""
    from serveur import main
    nom, _, code, H = creer(client)
    with main.connexion() as base:
        base.execute("UPDATE utilisateurs SET code_hash = NULL WHERE nom = ?", (nom,))
    assert client.get("/api/compte", headers=H).json()["code_secours"] is False
    assert client.post("/api/recuperation", json={"nom": nom, "code": code, "nouveau_mot_de_passe": "Nouveau-mdp-77"}).status_code == 401


def test_apercu_du_compte_et_deconnexion_des_autres(client):
    nom, _, _, H = creer(client)
    for _ in range(2):
        client.post("/api/connexion", json={"nom": nom, "mot_de_passe": MDP})
    info = client.get("/api/compte", headers=H).json()
    assert info["nom"] == nom and info["appareils"] == 3 and info["code_secours"] is True
    assert client.post("/api/sessions/autres/deconnecter", headers=H).json() == {"deconnectes": 2}
    assert client.get("/api/compte", headers=H).json()["appareils"] == 1


def test_export_de_mes_donnees(client):
    nom, _, _, H = creer(client)
    donnees = {"pages": [{"id": "p1", "titre": "Ma page é", "blocs": [tache("a", "Tâche")]}]}
    client.put("/api/donnees", headers=H, json={"base_version": 0, "donnees": donnees})
    client.post("/api/partages", headers=H, json={"page_id": "p1"})
    r = client.get("/api/mes-donnees", headers=H)
    assert "attachment" in r.headers["content-disposition"]
    contenu = json.loads(r.text)
    assert contenu["compte"]["nom"] == nom
    assert contenu["donnees"]["contenu"] == donnees
    assert len(contenu["liens_partage"]) == 1 and len(contenu["sessions"]) == 1
    texte = r.text.lower()
    assert "hash" not in texte and "sel" not in json.dumps(list(contenu["compte"]))    # aucun secret dans l'export
    assert client.get("/api/mes-donnees").status_code == 401


def test_suppression_demande_le_mot_de_passe(client):
    nom, _, _, H = creer(client)
    assert client.request("DELETE", "/api/compte", headers=H, json={"mot_de_passe": "faux-faux-1234"}).status_code == 403
    assert client.get("/api/donnees", headers=H).status_code == 200               # toujours là
    assert client.request("DELETE", "/api/compte", headers=H, json={"mot_de_passe": MDP}).status_code == 200
    assert client.post("/api/connexion", json={"nom": nom, "mot_de_passe": MDP}).status_code == 401


def test_politique_de_confidentialite(client, monkeypatch):
    r = client.get("/confidentialite")
    assert r.status_code == 200 and "Politique de confidentialité" in r.text
    assert "{{CONTACT}}" not in r.text
    monkeypatch.setenv("MES_BLOCS_CONTACT", "aide@exemple.fr<script>")
    r = client.get("/confidentialite")
    assert "aide@exemple.fr&lt;script&gt;" in r.text and "<script>" not in r.text    # contact échappé
    assert "content-security-policy" in r.headers
