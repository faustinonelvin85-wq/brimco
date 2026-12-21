/* ============================================================
   BRIMCO. — motion.js
   Intro motion graphic controller
   Plays once per browser session, then removes itself.
   ============================================================ */

(function () {
  const intro = document.getElementById("intro");
  if (!intro) return;

  // Respect users who prefer reduced motion (CSS also hides the intro).
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Play once per session — set data-intro="always" on <body> to force replay.
  const seen = sessionStorage.getItem("brimco-intro");
  const force = document.body.dataset.intro === "always";

  if (reduced || (seen && !force)) {
    intro.remove();
    return;
  }

  document.body.classList.add("intro-lock");
  sessionStorage.setItem("brimco-intro", "1");

  const TOTAL = 3400; // matches --intro-dur in motion.css

  const finish = () => {
    intro.classList.add("done");
    document.body.classList.remove("intro-lock");
    window.setTimeout(() => intro.remove(), 100);
    window.dispatchEvent(new CustomEvent("brimco:intro-done"));
  };

  // Skip on click / tap / Esc so nobody is stuck watching it.
  intro.addEventListener("pointerdown", finish);
  window.addEventListener("keydown", function onKey(e) {
    if (e.key === "Escape") {
      finish();
      window.removeEventListener("keydown", onKey);
    }
  });

  window.setTimeout(finish, TOTAL);
})();
