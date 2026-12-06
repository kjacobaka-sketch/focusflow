"""Les tâches sont aplaties dans une table SQL puis analysées."""
import time
from datetime import datetime, timezone

from conftest import tache


def ms(annee, mois, jour, heure=12):
    return int(datetime(annee, mois, jour, heure, tzinfo=timezone.utc).timestamp() * 1000)


DONNEES = {
    "pages": [
        {"id": "p1", "titre": "Cours", "blocs": [
            tache("a", "Réviser SQL", fait=True, creeLe=ms(2026, 11, 2), faitLe=ms(2026, 11, 3), tags=["sql", "examen"]),   # mardi 3 nov
            tache("b", "Faire le TP", echeance="2020-01-01", tags=["sql"]),                                             # en retard
            tache("c", "Relire", encours=True, echeance="2999-01-01"),
            {"id": "x", "type": "paragraphe", "texte": "pas une tâche"},
        ]},
        {"id": "p2", "titre": "Perso", "blocs": [tache("d", "=SOMME(A1)", fait=True, creeLe=ms(2026, 11, 3, 10), faitLe=ms(2026, 11, 3, 14))]},
    ],
    "stats": {"faits": {"2026-11-03": 2, "2026-11-04": 1}, "pomodoros": {"2026-11-03": 3}},
}


def test_resume_sql(client, utilisateur, envoyer):
    envoyer(DONNEES)
    r = client.get("/api/analyse", headers=utilisateur["H"]).json()
    g = r["global"]
    assert (g["total"], g["faites"], g["en_cours"], g["en_retard"], g["sans_date"]) == (4, 2, 1, 1, 0)
    assert g["taux_reussite"] == 50.0
    par_page = {p["page"]: p for p in r["par_page"]}
    assert par_page["Cours"]["total"] == 3 and par_page["Cours"]["faites"] == 1
    assert par_page["Perso"]["taux"] == 100.0
    semaine = {j["jour"]: j["faites"] for j in r["par_jour_semaine"]}
    assert semaine["mar"] == 2 and sum(semaine.values()) == 2         # les deux tâches ont été faites un mardi
    assert r["delai_moyen_heures"] == 14.0                            # (24 h + 4 h) / 2
    assert [j["jour"] for j in r["derniers_jours"]] == ["2026-11-03", "2026-11-04"]
    assert {t["tag"]: t["nombre"] for t in r["tags"]} == {"sql": 2, "examen": 1}
    assert r["jours_actifs"] == 2


def test_la_table_suit_les_modifications(client, utilisateur, envoyer):
    envoyer(DONNEES)
    envoyer({"pages": [{"id": "p1", "titre": "Cours", "blocs": [tache("z", "Seule")]}]})
    g = client.get("/api/analyse", headers=utilisateur["H"]).json()["global"]
    assert g["total"] == 1 and g["faites"] == 0


def test_analyse_isolee_par_utilisateur(client, utilisateur, envoyer):
    envoyer(DONNEES)
    autre = client.post("/api/inscription", json={"nom": "vide", "mot_de_passe": "Tr0mbone-verte"}).json()["token"]
    r = client.get("/api/analyse", headers={"Authorization": "Bearer " + autre}).json()
    assert r["global"]["total"] == 0 and r["global"]["taux_reussite"] == 0.0 and r["par_page"] == []


def test_export_csv(client, utilisateur, envoyer):
    envoyer(DONNEES)
    r = client.get("/api/export.csv", headers=utilisateur["H"])
    assert r.headers["content-type"].startswith("text/csv")
    lignes = r.text.lstrip("﻿").splitlines()
    assert lignes[0].startswith("page_titre;texte;fait")
    assert len(lignes) == 5
    assert any("'=SOMME(A1)" in l for l in lignes)       # une « formule » est neutralisée pour Excel


def test_tableau_de_bord_enrichi(client, utilisateur, envoyer):
    """Carte de chaleur, tendance par semaine et respect des échéances."""
    envoyer({
        "pages": [{"id": "p1", "titre": "Cours", "blocs": [
            # mardi 3 nov. 2026 à 12 h UTC, échéance le 3 : à temps
            tache("a", "Réviser", fait=True, echeance="2026-11-03", creeLe=ms(2026, 11, 2), faitLe=ms(2026, 11, 3)),
            # mardi 10 nov. 2026 à 12 h UTC, échéance le 5 : en retard
            tache("b", "Rendre le TP", fait=True, echeance="2026-11-05", creeLe=ms(2026, 11, 2), faitLe=ms(2026, 11, 10)),
            tache("c", "Sans échéance", fait=True, creeLe=ms(2026, 11, 2), faitLe=ms(2026, 11, 10, 20)),
        ]}],
        "stats": {},
    })
    r = client.get("/api/analyse", headers=utilisateur["H"]).json()
    # Mardi = jour 1 (lundi = 0), à 12 h UTC deux fois, puis une fois à 20 h le même mardi
    cases = {(c["jour"], c["heure"]): c["nombre"] for c in r["carte_heures"]}
    assert cases == {(1, 12): 2, (1, 20): 1}
    # Deux tâches ont été terminées la semaine du 2 au 8 nov. et une autre la semaine suivante
    semaines = {s["semaine"]: s["faites"] for s in r["par_semaine"]}
    assert sum(semaines.values()) == 3 and len(semaines) == 2
    # Sur les tâches avec échéance : une à temps sur deux
    assert r["echeances"] == {"faites_avec_echeance": 2, "a_temps": 1, "taux": 50.0}


def test_respect_echeances_vide(client, utilisateur, envoyer):
    envoyer(DONNEES)                      # aucune tâche faite avec échéance
    r = client.get("/api/analyse", headers=utilisateur["H"]).json()
    assert r["echeances"]["taux"] is None
    assert isinstance(r["carte_heures"], list) and isinstance(r["par_semaine"], list)


def test_temps_suivi_par_tag(client, utilisateur, envoyer):
    """Le chronomètre alimente le temps total et le temps moyen par tag."""
    envoyer({"pages": [{"id": "p1", "titre": "Cours", "blocs": [
        {"id": "a", "type": "tache", "texte": "Réviser", "fait": True, "niveau": 0, "tags": ["maths", "révision"],
         "duree": 30 * 60000, "creeLe": ms(2026, 11, 2), "faitLe": ms(2026, 11, 3)},
        {"id": "b", "type": "tache", "texte": "Exercices", "fait": False, "niveau": 0, "tags": ["maths"],
         "duree": 90 * 60000, "creeLe": ms(2026, 11, 2)},
        {"id": "c", "type": "tache", "texte": "Sans chrono", "fait": False, "niveau": 0, "tags": ["maths"]},
    ]}], "stats": {}})
    r = client.get("/api/analyse", headers=utilisateur["H"]).json()
    assert r["temps"]["taches_chronometrees"] == 2
    assert r["temps"]["heures_suivies"] == 2.0          # 30 min + 90 min
    assert r["temps"]["minutes_moyennes"] == 60.0
    par_tag = {t["tag"]: t for t in r["temps_par_tag"]}
    assert par_tag["maths"]["taches"] == 2 and par_tag["maths"]["minutes_moyennes"] == 60.0
    assert par_tag["révision"]["minutes_moyennes"] == 30.0


def test_migration_ajoute_la_colonne_duree(tmp_path):
    """Une base créée avant le chronomètre reçoit la colonne au démarrage."""
    import sqlite3
    from serveur import analyse
    base = sqlite3.connect(tmp_path / "ancienne.db")
    base.execute("CREATE TABLE taches (user_id INTEGER, bloc_id TEXT, texte TEXT)")
    analyse.migrer(base)
    colonnes = {r[1] for r in base.execute("PRAGMA table_info(taches)").fetchall()}
    assert "duree_ms" in colonnes
    analyse.migrer(base)   # relancer ne casse rien
    base.close()
