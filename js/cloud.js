/* =====================================================================
   FocusFlow — synchronisation en ligne avec Firebase
   • Connexion avec un compte Google (Firebase Authentication).
   • Les données de chaque utilisateur sont dans un seul document :
       users/{uid} → { donnees: "<JSON>", version: n, maj }
   • Le document n'est écrit que si la version n'a pas changé entre-temps
     (sinon un autre appareil a écrit : on relit, on fusionne, on recommence).
   • Le SDK est fourni dans vendor/firebase-bundle.js (la politique de sécurité
     n'autorise pas les scripts venus de Google).
   ===================================================================== */
(function () {
  const CONFIG = {
    apiKey: "AIzaSyD0pI9dyBTlB83nv5sda60VF8jhBqz6vPk",
    authDomain: "focusflow-35a92.firebaseapp.com",
    projectId: "focusflow-35a92",
    storageBucket: "focusflow-35a92.firebasestorage.app",
    messagingSenderId: "290864850301",
    appId: "1:290864850301:web:2aef5ff6b88fa4b5759814",
  };
  const TAILLE_MAX = 1000000;   // un document Firestore fait au plus 1 Mo

  // Clé publique Fraud Defense / reCAPTCHA Enterprise (App Check). Ce n'est pas un secret : elle se trouve dans la console Firebase.
  const RECAPTCHA_CLE = "6Lc1tUwuAAAAAKbbQV14MuWa8CV8_SXwTqP2zESZ";
  let fb = null, auth = null, db = null, appli = null, utilisateur = null;
  let chargement = null, premierEtat = null, resoudrePremierEtat = null;

  premierEtat = new Promise((resolve) => { resoudrePremierEtat = resolve; });

  function charger() {
    if (chargement) return chargement;
    chargement = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "vendor/firebase-bundle.js";
      script.onload = () => {
        try {
          fb = window.FirebaseCloud;
          const app = fb.initializeApp(CONFIG);
          appli = app;
          if (RECAPTCHA_CLE) fb.initializeAppCheck(app, { provider: new fb.ReCaptchaEnterpriseProvider(RECAPTCHA_CLE), isTokenAutoRefreshEnabled: true });
          auth = fb.getAuth(app);
          db = fb.getFirestore(app);
          fb.setPersistence(auth, fb.browserLocalPersistence).catch(() => { /* navigateur sans stockage : tant pis */ });
          fb.onAuthStateChanged(auth, (u) => {
            utilisateur = u;
            resoudrePremierEtat();
            if (App.Sync && App.Sync.connexionChangee) App.Sync.connexionChangee(u);
          });
          resolve();
        } catch (erreur) { reject(erreur); }
      };
      script.onerror = () => reject(new Error("Impossible de charger la synchronisation (vérifie ta connexion)"));
      document.head.appendChild(script);
    });
    return chargement;
  }

  async function attendre() {
    await charger();
    await premierEtat;
  }

  // methode : "google", "microsoft" (fenêtre pop-up) ou "email" (extra = { email, mdp, creer })
  async function connecter(methode, extra) {
    await charger();
    let resultat;
    if (methode === "email") {
      const identifiants = [auth, extra.email, extra.mdp];
      resultat = extra.creer
        ? await fb.createUserWithEmailAndPassword(...identifiants)
        : await fb.signInWithEmailAndPassword(...identifiants);
      utilisateur = resultat.user;
      return { nom: resultat.user.email || "Compte e-mail" };
    }
    let fournisseur;
    if (methode === "microsoft") fournisseur = new fb.OAuthProvider("microsoft.com");
    else { fournisseur = new fb.GoogleAuthProvider(); fournisseur.setCustomParameters({ prompt: "select_account" }); }
    resultat = await fb.signInWithPopup(auth, fournisseur);
    utilisateur = resultat.user;
    const libelle = { microsoft: "Microsoft", google: "Google" }[methode] || "Compte";
    return { nom: resultat.user.displayName || resultat.user.email || libelle };
  }

  async function deconnecter() {
    if (!chargement) return;
    await charger();
    await fb.signOut(auth);
    utilisateur = null;
  }

  // Lit les données du compte : { donnees, version } ou { donnees: null, version: 0 }
  async function lire() {
    await attendre();
    if (!utilisateur) { const e = new Error("Non connecté"); e.statut = 401; throw e; }
    const instantane = await fb.getDoc(fb.doc(db, "users", utilisateur.uid));
    if (!instantane.exists()) return { donnees: null, version: 0 };
    const ligne = instantane.data();
    let donnees = null;
    try { donnees = JSON.parse(ligne.donnees); } catch (erreur) { donnees = null; }
    return { donnees: donnees, version: Number(ligne.version) || 0 };
  }

  // Écrit les données si la version est toujours celle attendue. Renvoie la nouvelle version.
  async function ecrire(donnees, versionAttendue) {
    await attendre();
    if (!utilisateur) { const e = new Error("Non connecté"); e.statut = 401; throw e; }
    const json = JSON.stringify(donnees);
    if (json.length > TAILLE_MAX) {
      const trop = new Error("Trop de données pour la synchronisation en ligne (plus de 1 Mo). Retire les images ou les fichiers joints."); trop.francais = true; throw trop;
    }
    const ref = fb.doc(db, "users", utilisateur.uid);
    let nouvelle = 0;
    await fb.runTransaction(db, async (t) => {
      const actuel = await t.get(ref);
      const versionActuelle = actuel.exists() ? (Number(actuel.data().version) || 0) : 0;
      if (versionActuelle !== versionAttendue) {
        const conflit = new Error("conflit"); conflit.conflit = true; throw conflit;
      }
      nouvelle = versionActuelle + 1;
      // merge : on garde les autres champs du compte (ex. la photo de profil)
      t.set(ref, { donnees: json, version: nouvelle, maj: fb.serverTimestamp() }, { merge: true });
    });
    return nouvelle;
  }

  // Photo de profil : un champ « photo » (image JPEG en texte) dans users/{uid}. Vide = pas de photo.
  const TAILLE_PHOTO_MAX = 200000;
  async function lirePhoto() {
    await attendre();
    if (!utilisateur) return null;
    const instantane = await fb.getDoc(fb.doc(db, "users", utilisateur.uid));
    return instantane.exists() ? (instantane.data().photo || null) : null;
  }

  async function ecrirePhoto(photo) {
    await attendre();
    if (!utilisateur) { const e = new Error("Non connecté"); e.statut = 401; throw e; }
    const valeur = photo || "";
    if (valeur.length > TAILLE_PHOTO_MAX) { const trop = new Error("photo trop lourde"); trop.francais = true; throw trop; }
    const ref = fb.doc(db, "users", utilisateur.uid);
    await fb.runTransaction(db, async (t) => {
      t.set(ref, { photo: valeur, photoMaj: fb.serverTimestamp() }, { merge: true });
    });
  }

  // Demande à Gemini (via Firebase AI Logic). Réservé aux comptes connectés.
  async function assistant(consigne) {
    await charger();
    if (!utilisateur) { const e = new Error("Non connecté"); e.code = "unauthenticated"; throw e; }
    const modele = fb.getGenerativeModel(fb.getAI(appli, { backend: new fb.GoogleAIBackend() }), { model: "gemini-3.5-flash-lite" });
    const reponse = await modele.generateContent(consigne);
    return { resultat: reponse.response.text() };
  }

  App.Cloud = {
    assistant: assistant,
    compte: () => (utilisateur ? { email: utilisateur.email || "", nom: utilisateur.displayName || utilisateur.email || "" } : null),
    charger: charger,
    attendre: attendre,
    connecter: connecter,
    precharger: () => charger().catch(() => { /* réessayé au moment de la connexion */ }),
    deconnecter: deconnecter,
    lire: lire,
    ecrire: ecrire,
    lirePhoto: lirePhoto,
    ecrirePhoto: ecrirePhoto,
    utilisateur: () => utilisateur,
  };
})();
