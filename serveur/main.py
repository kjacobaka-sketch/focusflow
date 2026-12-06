"""
Serveur de synchronisation pour « FocusFlow » (FastAPI + SQLite).

Il fait six choses :
  1. créer des comptes et connecter les utilisateurs ;
  2. stocker les pages de chaque utilisateur dans une base SQLite ;
  3. analyser les tâches en SQL (/api/analyse, /api/export.csv) ;
  4. envoyer des rappels push (rappels.py) ;
  5. publier des pages en lecture seule via un lien révocable (partage.py) ;
  6. servir l'appli elle-même (pratique en local : un seul serveur à lancer).

Lancer (depuis le dossier du projet, celui qui contient index.html) :
    pip install -r serveur/requirements.txt
    python -m uvicorn serveur.main:app --port 8000
"""

import hashlib
import html
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import analyse, partage, rappels

DOSSIER = Path(__file__).resolve().parent
RACINE = DOSSIER.parent
BASE = Path(os.environ.get("MES_BLOCS_DB", DOSSIER / "donnees.db"))
# Adresses autorisées à appeler l'API depuis un autre site (ex. l'appli sur Netlify).
# Par défaut tout est autorisé : l'accès se fait par jeton, pas par cookie.
ORIGINES = [o.strip() for o in os.environ.get("MES_BLOCS_ORIGINES", "*").split(",") if o.strip()]
TAILLE_MAX = 5 * 1024 * 1024          # 5 Mo de données par utilisateur
DUREE_SESSION = 90 * 24 * 3600        # une connexion reste valable 90 jours


# ---------------------------------------------------------------- base de données

@contextmanager
def connexion():
    base = sqlite3.connect(BASE, timeout=10, isolation_level=None)  # isolation_level=None : on gère les transactions
    base.row_factory = sqlite3.Row
    base.execute("PRAGMA foreign_keys = ON")
    try:
        yield base
    finally:
        base.close()


def initialiser() -> None:
    BASE.parent.mkdir(parents=True, exist_ok=True)
    with connexion() as base:
        base.execute("PRAGMA journal_mode = WAL")
        base.executescript(
            """
            CREATE TABLE IF NOT EXISTS utilisateurs (
                id      INTEGER PRIMARY KEY,
                nom     TEXT NOT NULL UNIQUE COLLATE NOCASE,
                sel     BLOB NOT NULL,
                hash    BLOB NOT NULL,
                cree    REAL NOT NULL,
                reglage TEXT NOT NULL DEFAULT 'n14',
                code_hash TEXT,              -- empreinte du code de secours (jamais le code lui-même)
                code_cree REAL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                jeton_hash TEXT PRIMARY KEY,
                user_id    INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                cree       REAL NOT NULL,
                expire     REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS donnees (
                user_id INTEGER PRIMARY KEY REFERENCES utilisateurs(id) ON DELETE CASCADE,
                contenu TEXT NOT NULL,
                version INTEGER NOT NULL,
                maj     REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS partages (
                jeton   TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES utilisateurs(id) ON DELETE CASCADE,
                page_id TEXT NOT NULL,
                cree    REAL NOT NULL
            );
            """
        )
        colonnes = [c["name"] for c in base.execute("PRAGMA table_info(utilisateurs)")]
        if "reglage" not in colonnes:   # base créée avant le renforcement du hachage
            base.execute("ALTER TABLE utilisateurs ADD COLUMN reglage TEXT NOT NULL DEFAULT 'n14'")
        for colonne, type_ in (("code_hash", "TEXT"), ("code_cree", "REAL")):
            if colonne not in colonnes:   # base créée avant le code de secours
                base.execute(f"ALTER TABLE utilisateurs ADD COLUMN {colonne} {type_}")
        base.executescript(analyse.SCHEMA)
        analyse.migrer(base)
        base.executescript(rappels.SCHEMA)


# ---------------------------------------------------------------- mots de passe et jetons

# scrypt est volontairement lent : cela décourage les attaques par essais répétés.
# Réglage actuel : recommandation OWASP (N=2^16, r=8, p=2, soit ~64 Mo de mémoire par calcul).
# Les comptes créés avec l'ancien réglage (« n14 ») sont reconnus puis mis à niveau à leur prochaine connexion.
PARAMETRES_SCRYPT = {
    "n16": {"n": 2**16, "r": 8, "p": 2},
    "n14": {"n": 2**14, "r": 8, "p": 1},
}
PARAMETRES_ACTUELS = "n16"
MOTS_DE_PASSE_COURANTS = {
    "password", "password1", "motdepasse", "motdepasse1", "12345678", "123456789", "1234567890", "azertyuiop",
    "azerty123", "qwertyuiop", "qwerty123", "iloveyou", "00000000", "11111111", "abcd1234", "focusflow",
}


# Au plus 4 hachages en même temps (~64 Mo chacun) : sans cela, quelques dizaines de connexions simultanées
# pourraient épuiser la mémoire d'un petit serveur.
_places_hachage = threading.BoundedSemaphore(4)


def hacher(mot_de_passe: str, sel: bytes, reglage: str = PARAMETRES_ACTUELS) -> bytes:
    p = PARAMETRES_SCRYPT[reglage]
    if not _places_hachage.acquire(timeout=10):
        raise HTTPException(503, "Serveur occupé, réessaie dans un instant")
    try:
        return hashlib.scrypt(mot_de_passe.encode("utf-8"), salt=sel, n=p["n"], r=p["r"], p=p["p"], dklen=32,
                              maxmem=256 * 1024 * 1024)
    finally:
        _places_hachage.release()


def hacher_jeton(jeton: str) -> str:
    return hashlib.sha256(jeton.encode("utf-8")).hexdigest()


def creer_session(base: sqlite3.Connection, user_id: int) -> str:
    jeton = secrets.token_urlsafe(32)
    maintenant = time.time()
    base.execute("DELETE FROM sessions WHERE expire < ?", (maintenant,))
    # au plus 20 appareils connectés par compte : on retire les plus anciennes sessions
    base.execute(
        """DELETE FROM sessions WHERE user_id = ? AND jeton_hash NOT IN
           (SELECT jeton_hash FROM sessions WHERE user_id = ? ORDER BY cree DESC LIMIT 19)""", (user_id, user_id))
    base.execute(
        "INSERT INTO sessions (jeton_hash, user_id, cree, expire) VALUES (?, ?, ?, ?)",
        (hacher_jeton(jeton), user_id, maintenant, maintenant + DUREE_SESSION),
    )
    return jeton


# Limite les essais pour freiner les attaques (en mémoire : se remet à zéro au redémarrage)
_essais: Dict[str, list] = {}


def ip_client(requete: Request) -> str:
    """Adresse du visiteur. Derrière un proxy (MES_BLOCS_PROXY=1) on lit la DERNIÈRE adresse de X-Forwarded-For :
    c'est celle que le proxy de l'hébergeur a ajoutée lui-même. Les adresses plus à gauche peuvent être inventées par
    l'attaquant, on ne les croit donc jamais."""
    if os.environ.get("MES_BLOCS_PROXY"):
        morceaux = [m.strip() for m in requete.headers.get("x-forwarded-for", "").split(",") if m.strip()]
        if morceaux:
            return morceaux[-1][:64]
    return requete.client.host if requete.client else "?"


def limiter(cle: str, maximum: int, fenetre: int) -> None:
    maintenant = time.time()
    if len(_essais) > 5000:   # ménage : sans cela le dictionnaire grossirait à l'infini (la plus longue fenêtre est 1 h)
        for k in [k for k, v in _essais.items() if not v or maintenant - v[-1] > 3600]:
            del _essais[k]
    liste = [t for t in _essais.get(cle, []) if maintenant - t < fenetre]
    if len(liste) >= maximum:
        raise HTTPException(429, "Trop d'essais. Réessaie dans quelques minutes.")
    liste.append(maintenant)
    _essais[cle] = liste


# ---------------------------------------------------------------- modèles

class Identifiants(BaseModel):
    nom: str = Field(min_length=3, max_length=40, pattern=r"^[\w.\-@]+$")
    mot_de_passe: str = Field(min_length=8, max_length=200)


def verifier_mot_de_passe(identifiants) -> None:
    verifier_force(identifiants.nom, identifiants.mot_de_passe)


def verifier_force(nom: str, mot_de_passe: str) -> None:
    mdp = mot_de_passe.lower()
    if mdp in MOTS_DE_PASSE_COURANTS or mdp == nom.lower() or len(set(mdp)) < 4:
        raise HTTPException(422, "Mot de passe trop facile à deviner : choisis-en un autre")


# Code de secours : 20 caractères (≈ 100 bits) donnés UNE fois à la personne ; le serveur n'en garde que l'empreinte.
# Il sert à retrouver l'accès si le mot de passe est oublié (il n'y a pas d'e-mail dans FocusFlow).
ALPHABET_CODE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"      # sans 0/O ni 1/I, faciles à confondre


def nouveau_code() -> str:
    brut = "".join(secrets.choice(ALPHABET_CODE) for _ in range(20))
    return "-".join(brut[i:i + 5] for i in range(0, 20, 5))


def hacher_code(code: str) -> str:
    propre = "".join(c for c in code.upper() if c in ALPHABET_CODE)
    return hashlib.sha256(("focusflow-code:" + propre).encode()).hexdigest()


def enregistrer_code(base: sqlite3.Connection, user_id: int) -> str:
    code = nouveau_code()
    base.execute("UPDATE utilisateurs SET code_hash = ?, code_cree = ? WHERE id = ?", (hacher_code(code), time.time(), user_id))
    return code


def poser_mot_de_passe(base: sqlite3.Connection, user_id: int, mot_de_passe: str) -> None:
    sel = secrets.token_bytes(16)
    base.execute("UPDATE utilisateurs SET sel = ?, hash = ?, reglage = ? WHERE id = ?",
                 (sel, hacher(mot_de_passe, sel), PARAMETRES_ACTUELS, user_id))


def controler_mot_de_passe(base: sqlite3.Connection, user_id: int, mot_de_passe: str) -> None:
    """Redemande le mot de passe avant une action sensible (changer le mot de passe, supprimer le compte…)."""
    limiter("mdp:%d" % user_id, maximum=10, fenetre=600)
    ligne = base.execute("SELECT sel, hash, reglage FROM utilisateurs WHERE id = ?", (user_id,)).fetchone()
    reglage = ligne["reglage"] if ligne["reglage"] in PARAMETRES_SCRYPT else PARAMETRES_ACTUELS
    if not hmac.compare_digest(hacher(mot_de_passe, ligne["sel"], reglage), ligne["hash"]):
        raise HTTPException(403, "Mot de passe incorrect")


class Envoi(BaseModel):
    base_version: int = Field(ge=0)
    donnees: Dict[str, Any]


class Recuperation(BaseModel):
    nom: str = Field(min_length=3, max_length=40, pattern=r"^[\w.\-@]+$")
    code: str = Field(min_length=10, max_length=40)
    nouveau_mot_de_passe: str = Field(min_length=8, max_length=200)


class ChangementMotDePasse(BaseModel):
    actuel: str = Field(min_length=1, max_length=200)
    nouveau: str = Field(min_length=8, max_length=200)


class Confirmation(BaseModel):
    mot_de_passe: str = Field(min_length=1, max_length=200)


class Cles(BaseModel):
    p256dh: str = Field(min_length=10, max_length=300)
    auth: str = Field(min_length=10, max_length=100)


class Abonnement(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000, pattern=r"^https://")
    keys: Cles
    decalage: int = Field(default=0, ge=-840, le=840)    # Date.getTimezoneOffset()


class Desabonnement(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)


class NouveauPartage(BaseModel):
    page_id: str = Field(min_length=1, max_length=100)


# ---------------------------------------------------------------- application

app = FastAPI(title="FocusFlow : API", description="Synchronisation, analyse, rappels push et partage de pages.",
              docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
app.add_middleware(
    CORSMiddleware,
    allow_origins=ORIGINES,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
    allow_credentials=False,
)


@app.on_event("startup")
def au_demarrage() -> None:
    initialiser()
    if not os.environ.get("MES_BLOCS_SANS_RAPPELS"):   # les tests coupent la boucle d'arrière-plan
        rappels.demarrer_boucle(connexion)


# Politique de sécurité de l'appli : uniquement ses propres scripts, aucune frame, aucun objet.
# connect-src accepte https (serveur de synchronisation choisi par la personne) et localhost pour les essais.
CSP_APPLI = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    "connect-src 'self' https: http://localhost:* http://127.0.0.1:*; manifest-src 'self'; worker-src 'self'; "
    "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)


@app.middleware("http")
async def entetes_securite(request: Request, appel):
    reponse = await appel(request)
    h = reponse.headers
    h["X-Content-Type-Options"] = "nosniff"
    h["X-Frame-Options"] = "DENY"
    h["Referrer-Policy"] = "no-referrer"
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
    en_https = request.url.scheme == "https" or (
        os.environ.get("MES_BLOCS_PROXY") and request.headers.get("x-forwarded-proto", "").split(",")[-1].strip() == "https")
    if en_https:   # derrière le proxy de l'hébergeur, le schéma vient de X-Forwarded-Proto
        h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    chemin = request.url.path
    if chemin.startswith("/api"):
        h["Cache-Control"] = "no-store"
    elif not chemin.startswith("/p/") and "content-security-policy" not in h and "html" in h.get("content-type", ""):
        h["Content-Security-Policy"] = CSP_APPLI
    return reponse


def utilisateur_courant(authorization: Optional[str] = Header(default=None)) -> sqlite3.Row:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Connexion requise")
    jeton = authorization[7:].strip()
    with connexion() as base:
        ligne = base.execute(
            """SELECT u.id, u.nom FROM sessions s JOIN utilisateurs u ON u.id = s.user_id
               WHERE s.jeton_hash = ? AND s.expire > ?""",
            (hacher_jeton(jeton), time.time()),
        ).fetchone()
    if ligne is None:
        raise HTTPException(401, "Session expirée, reconnecte-toi")
    return ligne


@app.get("/api/sante")
def sante():
    return {"ok": True}


@app.post("/api/inscription")
def inscription(identifiants: Identifiants, requete: Request):
    ip = ip_client(requete)
    limiter("inscription:" + ip, maximum=10, fenetre=3600)
    verifier_mot_de_passe(identifiants)
    sel = secrets.token_bytes(16)
    empreinte = hacher(identifiants.mot_de_passe, sel)
    with connexion() as base:
        try:
            curseur = base.execute(
                "INSERT INTO utilisateurs (nom, sel, hash, cree, reglage) VALUES (?, ?, ?, ?, ?)",
                (identifiants.nom, sel, empreinte, time.time(), PARAMETRES_ACTUELS),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Ce nom d'utilisateur est déjà pris")
        code = enregistrer_code(base, curseur.lastrowid)
        jeton = creer_session(base, curseur.lastrowid)
    return {"token": jeton, "nom": identifiants.nom, "code_secours": code}


@app.post("/api/connexion")
def connexion_utilisateur(identifiants: Identifiants, requete: Request):
    ip = ip_client(requete)
    limiter("connexion:" + ip + ":" + identifiants.nom.lower(), maximum=8, fenetre=600)
    limiter("connexion-nom:" + identifiants.nom.lower(), maximum=30, fenetre=600)   # même si l'adresse change à chaque essai
    with connexion() as base:
        ligne = base.execute("SELECT id, nom, sel, hash, reglage FROM utilisateurs WHERE nom = ?", (identifiants.nom,)).fetchone()
        # On calcule toujours un hachage, pour ne pas révéler si le nom existe
        sel = ligne["sel"] if ligne else b"\x00" * 16
        attendu = ligne["hash"] if ligne else b"\x00" * 32
        reglage = ligne["reglage"] if ligne and ligne["reglage"] in PARAMETRES_SCRYPT else PARAMETRES_ACTUELS
        correct = hmac.compare_digest(hacher(identifiants.mot_de_passe, sel, reglage), attendu)
        if not ligne or not correct:
            raise HTTPException(401, "Nom ou mot de passe incorrect")
        if reglage != PARAMETRES_ACTUELS:   # ancien compte : on re-hache avec le réglage actuel
            nouveau_sel = secrets.token_bytes(16)
            base.execute("UPDATE utilisateurs SET sel = ?, hash = ?, reglage = ? WHERE id = ?",
                         (nouveau_sel, hacher(identifiants.mot_de_passe, nouveau_sel), PARAMETRES_ACTUELS, ligne["id"]))
        jeton = creer_session(base, ligne["id"])
    return {"token": jeton, "nom": ligne["nom"]}


@app.post("/api/deconnexion")
def deconnexion(authorization: Optional[str] = Header(default=None), _: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        base.execute("DELETE FROM sessions WHERE jeton_hash = ?", (hacher_jeton(authorization[7:].strip()),))
    return {"ok": True}


@app.get("/api/donnees")
def lire_donnees(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        ligne = base.execute("SELECT contenu, version FROM donnees WHERE user_id = ?", (utilisateur["id"],)).fetchone()
    if ligne is None:
        return {"version": 0, "donnees": None}
    return {"version": ligne["version"], "donnees": json.loads(ligne["contenu"])}


@app.get("/api/version")
def lire_version(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    """Très léger : permet aux appareils de savoir s'il y a du nouveau sans télécharger tout le document."""
    with connexion() as base:
        ligne = base.execute("SELECT version FROM donnees WHERE user_id = ?", (utilisateur["id"],)).fetchone()
    return {"version": ligne["version"] if ligne else 0}


@app.put("/api/donnees")
def ecrire_donnees(envoi: Envoi, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    if not isinstance(envoi.donnees.get("pages"), list):
        raise HTTPException(422, "Données invalides : il manque la liste des pages")
    contenu = json.dumps(envoi.donnees, ensure_ascii=False, separators=(",", ":"))
    if len(contenu.encode("utf-8")) > TAILLE_MAX:
        raise HTTPException(413, "Données trop volumineuses (5 Mo maximum)")

    with connexion() as base:
        base.execute("BEGIN IMMEDIATE")  # verrou : deux appareils ne peuvent pas écrire en même temps
        try:
            ligne = base.execute("SELECT contenu, version FROM donnees WHERE user_id = ?", (utilisateur["id"],)).fetchone()
            version = ligne["version"] if ligne else 0
            if version != envoi.base_version:
                # Un autre appareil a écrit entre-temps : le client doit refaire la fusion
                base.execute("ROLLBACK")
                return JSONResponse(
                    status_code=409,
                    content={"detail": "Conflit de version", "version": version,
                             "donnees": json.loads(ligne["contenu"]) if ligne else None},
                )
            nouvelle = version + 1
            base.execute(
                """INSERT INTO donnees (user_id, contenu, version, maj) VALUES (?, ?, ?, ?)
                   ON CONFLICT(user_id) DO UPDATE SET contenu = excluded.contenu,
                                                       version = excluded.version, maj = excluded.maj""",
                (utilisateur["id"], contenu, nouvelle, time.time()),
            )
            analyse.aplatir(base, utilisateur["id"], envoi.donnees)   # tâches -> table SQL, dans la même transaction
            base.execute("COMMIT")
        except HTTPException:
            raise
        except Exception:
            base.execute("ROLLBACK")
            raise
    return {"version": nouvelle}


# ---------------------------------------------------------------- analyse (SQL)

@app.get("/api/analyse")
def lire_analyse(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        return analyse.resume(base, utilisateur["id"])


@app.get("/api/export.csv")
def exporter_csv(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        contenu = analyse.exporter_csv(base, utilisateur["id"])
    return Response(contenu, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="focusflow-taches.csv"'})


# ---------------------------------------------------------------- rappels push

@app.get("/api/push/cle")
def cle_push():
    try:
        with connexion() as base:
            return {"cle": rappels.cle_publique(base)}
    except ImportError:
        raise HTTPException(503, "Les notifications push ne sont pas installées sur ce serveur (pip install pywebpush)")


@app.post("/api/push/abonner")
def abonner(abo: Abonnement, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        base.execute(
            """INSERT INTO push_abos (endpoint, user_id, p256dh, auth, decalage, cree) VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
                                                   auth = excluded.auth, decalage = excluded.decalage""",
            (abo.endpoint, utilisateur["id"], abo.keys.p256dh, abo.keys.auth, abo.decalage, time.time()))
    return {"ok": True}


@app.post("/api/push/desabonner")
def desabonner(d: Desabonnement, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        base.execute("DELETE FROM push_abos WHERE endpoint = ? AND user_id = ?", (d.endpoint, utilisateur["id"]))
    return {"ok": True}


# ---------------------------------------------------------------- liens de partage (lecture seule)

@app.post("/api/partages")
def creer_partage(demande: NouveauPartage, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        ligne = base.execute("SELECT contenu FROM donnees WHERE user_id = ?", (utilisateur["id"],)).fetchone()
        page = partage.trouver_page(json.loads(ligne["contenu"]) if ligne else None, demande.page_id)
        if page is None:
            raise HTTPException(404, "Cette page n'est pas encore synchronisée : synchronise d'abord, puis réessaie")
        existant = base.execute("SELECT jeton FROM partages WHERE user_id = ? AND page_id = ?",
                                (utilisateur["id"], demande.page_id)).fetchone()
        if existant:
            return {"jeton": existant["jeton"], "chemin": "/p/" + existant["jeton"]}
        nb = base.execute("SELECT COUNT(*) FROM partages WHERE user_id = ?", (utilisateur["id"],)).fetchone()[0]
        if nb >= 50:
            raise HTTPException(429, "Trop de liens actifs (50 maximum) : désactive-en quelques-uns")
        jeton = secrets.token_urlsafe(16)
        base.execute("INSERT INTO partages (jeton, user_id, page_id, cree) VALUES (?, ?, ?, ?)",
                     (jeton, utilisateur["id"], demande.page_id, time.time()))
    return {"jeton": jeton, "chemin": "/p/" + jeton}


@app.get("/api/partages")
def lister_partages(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        liens = base.execute("SELECT jeton, page_id, cree FROM partages WHERE user_id = ? ORDER BY cree DESC",
                             (utilisateur["id"],)).fetchall()
        ligne = base.execute("SELECT contenu FROM donnees WHERE user_id = ?", (utilisateur["id"],)).fetchone()
    donnees = json.loads(ligne["contenu"]) if ligne else None
    resultat = []
    for lien in liens:
        page = partage.trouver_page(donnees, lien["page_id"])
        resultat.append({"jeton": lien["jeton"], "page_id": lien["page_id"], "cree": lien["cree"],
                         "titre": (page or {}).get("titre") or ("(page supprimée)" if page is None else "Sans titre")})
    return {"partages": resultat}


@app.delete("/api/partages/{jeton}")
def revoquer_partage(jeton: str, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        base.execute("DELETE FROM partages WHERE jeton = ? AND user_id = ?", (jeton, utilisateur["id"]))
    return {"ok": True}


@app.get("/p/{jeton}", include_in_schema=False)
def voir_page_partagee(jeton: str, requete: Request):
    ip = ip_client(requete)
    limiter("partage:" + ip, maximum=120, fenetre=60)
    entetes = {
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
        "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store",
    }
    with connexion() as base:
        lien = base.execute(
            "SELECT p.page_id, p.user_id, u.nom FROM partages p JOIN utilisateurs u ON u.id = p.user_id WHERE p.jeton = ?",
            (jeton,)).fetchone()
        ligne = base.execute("SELECT contenu FROM donnees WHERE user_id = ?", (lien["user_id"],)).fetchone() if lien else None
    page = partage.trouver_page(json.loads(ligne["contenu"]), lien["page_id"]) if ligne else None
    if page is None:
        return HTMLResponse(partage.PAGE_INTROUVABLE, status_code=404, headers=entetes)
    return HTMLResponse(partage.rendre(page, lien["nom"]), headers=entetes)


# ---------------------------------------------------------------- compte et vie privée

def _jeton_de(authorization: Optional[str]) -> str:
    return hacher_jeton((authorization or "")[7:].strip())


@app.post("/api/recuperation")
def recuperer_compte(demande: Recuperation, requete: Request):
    """Mot de passe oublié : le code de secours donné à l'inscription permet d'en choisir un nouveau."""
    ip = ip_client(requete)
    limiter("recup:" + ip, maximum=10, fenetre=3600)
    limiter("recup-nom:" + demande.nom.lower(), maximum=5, fenetre=3600)
    verifier_force(demande.nom, demande.nouveau_mot_de_passe)
    with connexion() as base:
        ligne = base.execute("SELECT id, nom, code_hash FROM utilisateurs WHERE nom = ?", (demande.nom,)).fetchone()
        attendu = (ligne["code_hash"] if ligne and ligne["code_hash"] else "0" * 64)
        correct = hmac.compare_digest(hacher_code(demande.code), attendu)
        if not ligne or not ligne["code_hash"] or not correct:
            raise HTTPException(401, "Nom ou code de secours incorrect")
        poser_mot_de_passe(base, ligne["id"], demande.nouveau_mot_de_passe)
        base.execute("DELETE FROM sessions WHERE user_id = ?", (ligne["id"],))     # tous les appareils doivent se reconnecter
        code = enregistrer_code(base, ligne["id"])                                  # le code utilisé est remplacé
        jeton = creer_session(base, ligne["id"])
    return {"token": jeton, "nom": ligne["nom"], "code_secours": code}


@app.post("/api/mot-de-passe")
def changer_mot_de_passe(demande: ChangementMotDePasse, authorization: Optional[str] = Header(default=None),
                         utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    verifier_force(utilisateur["nom"], demande.nouveau)
    with connexion() as base:
        controler_mot_de_passe(base, utilisateur["id"], demande.actuel)
        poser_mot_de_passe(base, utilisateur["id"], demande.nouveau)
        # les autres appareils sont déconnectés : si quelqu'un avait volé l'accès, il le perd
        base.execute("DELETE FROM sessions WHERE user_id = ? AND jeton_hash <> ?", (utilisateur["id"], _jeton_de(authorization)))
    return {"ok": True}


@app.post("/api/code-secours")
def regenerer_code(demande: Confirmation, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    """Crée un nouveau code de secours (l'ancien cesse de marcher) : utile aux comptes créés avant cette fonction."""
    with connexion() as base:
        controler_mot_de_passe(base, utilisateur["id"], demande.mot_de_passe)
        return {"code_secours": enregistrer_code(base, utilisateur["id"])}


@app.get("/api/compte")
def lire_compte(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        u = base.execute("SELECT cree, code_hash, code_cree FROM utilisateurs WHERE id = ?", (utilisateur["id"],)).fetchone()
        compte = lambda sql: base.execute(sql, (utilisateur["id"],)).fetchone()[0]
        return {
            "nom": utilisateur["nom"], "cree": u["cree"],
            "code_secours": bool(u["code_hash"]), "code_secours_cree": u["code_cree"],
            "appareils": compte("SELECT COUNT(*) FROM sessions WHERE user_id = ? AND expire > %f" % time.time()),
            "liens_partage": compte("SELECT COUNT(*) FROM partages WHERE user_id = ?"),
            "appareils_push": compte("SELECT COUNT(*) FROM push_abos WHERE user_id = ?"),
            "taches": compte("SELECT COUNT(*) FROM taches WHERE user_id = ?"),
        }


@app.post("/api/sessions/autres/deconnecter")
def deconnecter_les_autres(authorization: Optional[str] = Header(default=None), utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        n = base.execute("DELETE FROM sessions WHERE user_id = ? AND jeton_hash <> ?", (utilisateur["id"], _jeton_de(authorization))).rowcount
    return {"deconnectes": n}


@app.get("/api/mes-donnees")
def exporter_mes_donnees(utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    """Tout ce que le serveur garde sur la personne (droit d'accès et de portabilité)."""
    with connexion() as base:
        u = base.execute("SELECT nom, cree, code_cree FROM utilisateurs WHERE id = ?", (utilisateur["id"],)).fetchone()
        d = base.execute("SELECT contenu, version, maj FROM donnees WHERE user_id = ?", (utilisateur["id"],)).fetchone()
        partages_ = base.execute("SELECT page_id, cree FROM partages WHERE user_id = ?", (utilisateur["id"],)).fetchall()
        sessions_ = base.execute("SELECT cree, expire FROM sessions WHERE user_id = ?", (utilisateur["id"],)).fetchall()
        abos = base.execute("SELECT cree FROM push_abos WHERE user_id = ?", (utilisateur["id"],)).fetchall()
    contenu = {
        "exporte_le": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "compte": {"nom": u["nom"], "cree": u["cree"], "code_secours_cree": u["code_cree"]},
        "donnees": {"version": d["version"], "modifie": d["maj"], "contenu": json.loads(d["contenu"])} if d else None,
        "liens_partage": [{"page_id": p["page_id"], "cree": p["cree"]} for p in partages_],
        "sessions": [{"cree": s["cree"], "expire": s["expire"]} for s in sessions_],
        "abonnements_push": len(abos),
        "note": "Le mot de passe et le code de secours ne sont jamais conservés, seulement leur empreinte.",
    }
    return Response(json.dumps(contenu, ensure_ascii=False, indent=2), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="focusflow-mes-donnees.json"'})


@app.delete("/api/compte")
def supprimer_compte(demande: Confirmation, utilisateur: sqlite3.Row = Depends(utilisateur_courant)):
    with connexion() as base:
        controler_mot_de_passe(base, utilisateur["id"], demande.mot_de_passe)   # action irréversible : on redemande le mot de passe
        base.execute("DELETE FROM utilisateurs WHERE id = ?", (utilisateur["id"],))  # sessions, données, liens, push suivent
    _essais.pop("mdp:%d" % utilisateur["id"], None)   # SQLite peut réutiliser le numéro : le prochain compte repart de zéro
    return {"ok": True}


@app.get("/confidentialite", include_in_schema=False)
def politique_de_confidentialite():
    modele = (RACINE / "confidentialite.html").read_text(encoding="utf-8")
    contact = html.escape(os.environ.get("MES_BLOCS_CONTACT", "").strip()) or "la personne qui héberge ce service (indiquée sur sa page d'accueil)"
    return HTMLResponse(modele.replace("{{CONTACT}}", contact), headers={"Cache-Control": "no-cache"})


# ---------------------------------------------------------------- l'appli elle-même
# On ne sert que les fichiers de l'appli (jamais le dossier serveur/ ni la base de données).

FICHIERS = ["index.html", "style.css", "blocs.css", "extras.css", "design.css", "app.js", "sw.js", "manifest.json"]


def _servir(nom: str):
    chemin = RACINE / nom

    def reponse():
        if not chemin.is_file():
            raise HTTPException(404, "Introuvable")
        return FileResponse(chemin, headers={"Cache-Control": "no-cache"})

    return reponse


for _nom in FICHIERS:
    app.add_api_route("/" + _nom, _servir(_nom), methods=["GET", "HEAD"], include_in_schema=False)
app.add_api_route("/", _servir("index.html"), methods=["GET", "HEAD"], include_in_schema=False)

for _dossier in ("js", "icons"):
    if (RACINE / _dossier).is_dir():
        app.mount("/" + _dossier, StaticFiles(directory=RACINE / _dossier), name=_dossier)
