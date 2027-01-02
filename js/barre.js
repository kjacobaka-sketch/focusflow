/* =====================================================================
   FocusFlow — barre du bas qui se masque pendant le défilement
   • Descendre dans la page : la barre glisse hors de l'écran.
   • Remonter, ou s'arrêter de défiler (une seconde) : elle revient.
   • Pas de masquage quand la page ne défile pas, ou avec le mouvement réduit.
   ===================================================================== */
(function () {
  let derniere = 0;
  let minuterie = null;
  let ticking = false;

  const barre = () => document.querySelector(".barre");
  // Clavier virtuel ouvert (téléphone) : la barre se colle au-dessus du clavier et reste visible
  const vv = window.visualViewport;
  function majClavier() {
    if (!vv) return;
    const h = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty("--clavier", h + "px");
    document.body.classList.toggle("clavier-ouvert", h > 120);
  }
  if (vv) { vv.addEventListener("resize", majClavier); vv.addEventListener("scroll", majClavier); }
  majClavier();

  const afficher = (visibleDemandee) => {
    const visible = visibleDemandee || document.body.classList.contains("clavier-ouvert");
    const b = barre();
    if (b) {
      b.classList.toggle("barre-cachee", !visible);
      // Barre cachée : elle ne reçoit plus le focus clavier ni les lecteurs d'écran
      b.inert = !visible;
      b.setAttribute("aria-hidden", String(!visible));
    }
  };

  function surDefilement() {
    ticking = false;
    const y = window.scrollY;
    const delta = y - derniere;
    derniere = y;
    if (y < 80) { afficher(true); return; }            // tout en haut : toujours visible
    if (delta > 4) afficher(false);                     // on descend
    else if (delta < -4) afficher(true);                // on remonte
    clearTimeout(minuterie);
    minuterie = setTimeout(() => afficher(true), 1000); // arrêt : elle revient
  }

  window.addEventListener("scroll", () => {
    if (!ticking) { ticking = true; requestAnimationFrame(surDefilement); }
  }, { passive: true });
})();
