"use strict";

/* =====================================================
   sw.js : service worker (fait marcher l'appli hors ligne)
   Quand tu modifies un fichier, change le numéro de VERSION
   pour que le téléphone récupère la nouvelle version.
   ===================================================== */

const VERSION = "v28";
const CACHE = "focusflow-" + VERSION;

const FICHIERS = [
  "vendor/firebase-bundle.js",
  "./",
  "index.html",
  "style.css",
  "blocs.css",
  "extras.css",
  "design.css",
  "plus.css",
  "app.js",
  "js/i18n.js",
  "js/traductions.js",
  "js/store.js",
  "js/outils.js",
  "js/ui.js",
  "js/histoire.js",
  "js/editor.js",
  "js/menus.js",
  "js/taches.js",
  "js/vues.js",
  "js/filtres.js",
  "js/objectif.js",
  "js/donnees.js",
  "js/focus.js",
  "js/pages.js",
  "js/menupage.js",
  "js/liens.js",
  "js/versions.js",
  "js/recherche.js",
  "js/palette.js",
  "js/barre.js",
  "js/importcsv.js",
  "js/fichiers.js",
  "js/tableaux.js",
  "js/chrono.js",
  
  "js/modeles.js",
  "js/vuesplus.js",
  "js/images.js",
  "js/accueil.js",
  "js/compte.js",
  "js/push.js",
  "js/analyse.js",
  "js/cloud.js",
  "js/sync.js",
  "js/parametres.js",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-180.png",
  "icons/icon-96.png",
  "icons/icon-48.png",
  "icons/icon-maskable-512.png",
];

// Installation : on met tous les fichiers en cache
self.addEventListener("install", (evenement) => {
  evenement.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FICHIERS)));
  self.skipWaiting();
});

// Activation : on supprime les anciens caches
self.addEventListener("activate", (evenement) => {
  evenement.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

// Chaque requête : le réseau d'abord (pour avoir la dernière version), le cache si pas de réseau.
// Les appels à l'API de synchronisation ne sont jamais mis en cache.
self.addEventListener("fetch", (evenement) => {
  const requete = evenement.request;
  if (requete.method !== "GET" || !requete.url.startsWith(self.location.origin)) return;
  const chemin = new URL(requete.url).pathname;
  if (chemin.startsWith("/api/") || chemin.startsWith("/p/") || chemin === "/confidentialite") return;

  // Le réseau a 3 secondes pour répondre ; sinon on affiche la version en cache pendant qu'il continue
  // (sur une connexion lente ou bloquée, l'app ne doit pas rester bloquée plusieurs minutes).
  evenement.respondWith((async () => {
    const reseau = fetch(requete).then((reponse) => {
      if (reponse.ok) caches.open(CACHE).then((cache) => cache.put(requete, reponse.clone()));
      return reponse;
    });
    const delai = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
    const premier = await Promise.race([reseau.catch(() => null), delai]);
    if (premier) return premier;                               // le réseau a répondu vite
    const trouve = await caches.match(requete);
    if (trouve) return trouve;                                 // hors ligne ou trop lent : le cache
    return reseau.catch(() => caches.match("index.html"));      // rien en cache : on attend le réseau
  })());
});

// Notification « push » envoyée par le serveur (rappel d'une tâche, même appli fermée)
self.addEventListener("push", (evenement) => {
  let message = { titre: "FocusFlow", corps: "", tag: "focusflow" };
  try { Object.assign(message, evenement.data ? evenement.data.json() : {}); } catch (erreur) { /* message illisible : on affiche le défaut */ }
  evenement.waitUntil(self.registration.showNotification(message.titre, {
    body: message.corps, tag: message.tag, icon: "icons/icon-192.png", badge: "icons/icon-96.png",
  }));
});

// Un toucher sur une notification (rappel, fin de pomodoro) ramène sur l'appli
self.addEventListener("notificationclick", (evenement) => {
  evenement.notification.close();
  evenement.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((fenetres) => {
      if (fenetres.length) return fenetres[0].focus();
      return self.clients.openWindow("./");
    })
  );
});
