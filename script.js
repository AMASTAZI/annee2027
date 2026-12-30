/* ==========================================================================
   script.js — Application Compte à rebours festif 2027
   S'appuie sur core.js (CoreCAR) pour la logique pure et testable.
   ========================================================================== */
(function () {
  "use strict";

  const C = window.CoreCAR;
  const CLE_FAVORIS = "car_favoris_v1";
  const CLE_PREF = "car_config_v2";
  const $ = (id) => document.getElementById(id);
  const reduireMouvement = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

  /* ============ 1. ÉTAT & CONFIGURATION ============ */
  function chargerConfigInitiale() {
    let base = { ...C.CONFIG_DEFAUT };
    try {
      const saved = JSON.parse(localStorage.getItem(CLE_PREF) || "null");
      if (saved && typeof saved === "object" && C.parserDateValide(saved.dateCible) !== null) {
        base = {
          ...base,
          titre: C.nettoyerTexte(saved.titre, 100) || base.titre,
          dateCible: saved.dateCible,
          messageFin: C.nettoyerTexte(saved.messageFin, 120) || base.messageFin,
          salon: C.nettoyerSalon(saved.salon, base.salon),
          theme: C.validerTheme(saved.theme, base.theme),
          son: Boolean(saved.son),
          ecoule: Boolean(saved.ecoule),
          neige: saved.neige !== false
        };
      }
    } catch {
      // localStorage indisponible : repli sur CONFIG_DEFAUT
    }
    return C.lireConfigUrl(location.search, base);
  }

  let CONFIG = chargerConfigInitiale();
  let cibleMs = C.parserDateValide(CONFIG.dateCible) ?? Date.now() + 86400000;
  let decalageHorlogeMs = 0;
  let dernierReste = null;
  let finalDeclenche = false;
  let minuterie = null;
  let toastTimer = null;
  let bandeauTimer = null;

  /* ============ 2. NOTIFICATIONS & ANNONCES ============ */
  function afficherToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
  }

  function afficherAnnonce(texte) {
    const propre = C.nettoyerTexte(texte, 120);
    if (!propre) return;
    $("bandeau-texte").textContent = propre;
    $("bandeau-annonce").hidden = false;
    clearTimeout(bandeauTimer);
    bandeauTimer = setTimeout(() => { $("bandeau-annonce").hidden = true; }, 12000);
  }

  $("bandeau-fermer").addEventListener("click", () => {
    $("bandeau-annonce").hidden = true;
  });

  /* ============ 3. GUIRLANDE LUMINEUSE COURBÉE (SVG) ============ */
  function construireGuirlande() {
    const conteneur = $("guirlande");
    if (!conteneur) return;
    const ns = "http://www.w3.org/2000/svg";
    const w = Math.max(600, innerWidth);
    const h = 86;
    const nbArches = Math.max(3, Math.round(w / 280));
    const largeurArche = w / nbArches;

    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("preserveAspectRatio", "none");

    let d = `M 0 10`;
    for (let i = 0; i < nbArches; i++) {
      const x0 = i * largeurArche;
      const xMid = x0 + largeurArche / 2;
      const x1 = x0 + largeurArche;
      d += ` Q ${xMid} 52 ${x1} 10`;
    }

    const fil = document.createElementNS(ns, "path");
    fil.setAttribute("d", d);
    fil.setAttribute("class", "fil");
    svg.appendChild(fil);

    // Points sur les courbes quadratiques pour suspendre les ampoules
    let idx = 0;
    const ampoulesParArche = 5;
    for (let i = 0; i < nbArches; i++) {
      const x0 = i * largeurArche;
      const xMid = x0 + largeurArche / 2;
      const x1 = x0 + largeurArche;
      for (let j = 1; j <= ampoulesParArche; j++) {
        const t = j / (ampoulesParArche + 1);
        const omt = 1 - t;
        const x = omt * omt * x0 + 2 * omt * t * xMid + t * t * x1;
        const y = omt * omt * 10 + 2 * omt * t * 52 + t * t * 10;

        const douille = document.createElementNS(ns, "rect");
        douille.setAttribute("x", (x - 3).toFixed(1));
        douille.setAttribute("y", (y - 1).toFixed(1));
        douille.setAttribute("width", "6");
        douille.setAttribute("height", "6");
        douille.setAttribute("rx", "1.5");
        douille.setAttribute("class", "douille");
        svg.appendChild(douille);

        const ampoule = document.createElementNS(ns, "circle");
        ampoule.setAttribute("cx", x.toFixed(1));
        ampoule.setAttribute("cy", (y + 11).toFixed(1));
        ampoule.setAttribute("r", "6.2");
        const couleurIdx = (idx % 4) + 1;
        ampoule.setAttribute("class", `ampoule ampoule-c${couleurIdx}`);
        ampoule.style.setProperty("--duree", `${(1.8 + (idx % 5) * 0.35).toFixed(2)}s`);
        ampoule.style.setProperty("--delai", `${((idx % 7) * 0.28).toFixed(2)}s`);
        svg.appendChild(ampoule);
        idx++;
      }
    }

    conteneur.textContent = "";
    conteneur.appendChild(svg);
  }

  let resizeTimer = null;
  addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      construireGuirlande();
      redimensionnerNeige();
      redimensionnerCelebration();
    }, 150);
  });

  /* ============ 4. MOTEUR DE NEIGE (CANVAS OPTIMISÉ) ============ */
  const canvasNeige = $("neige");
  const ctxNeige = canvasNeige.getContext("2d");
  let flocons = [];
  let rafNeige = null;
  let neigeActive = false;

  function redimensionnerNeige() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasNeige.width = innerWidth * dpr;
    canvasNeige.height = innerHeight * dpr;
    ctxNeige.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function creerFlocon(yAleatoire = false) {
    return {
      x: Math.random() * innerWidth,
      y: yAleatoire ? Math.random() * innerHeight : -10,
      r: 1.2 + Math.random() * 2.8,
      vy: 0.45 + Math.random() * 1.15,
      amplitude: 0.25 + Math.random() * 0.65,
      phase: Math.random() * Math.PI * 2,
      freq: 0.008 + Math.random() * 0.014,
      opacite: 0.22 + Math.random() * 0.55
    };
  }

  function animerNeige() {
    if (!neigeActive) return;
    ctxNeige.clearRect(0, 0, innerWidth, innerHeight);
    ctxNeige.fillStyle = "#ffffff";
    for (const f of flocons) {
      f.phase += f.freq;
      f.y += f.vy;
      f.x += Math.sin(f.phase) * f.amplitude;
      if (f.y > innerHeight + 8) {
        Object.assign(f, creerFlocon(false));
      } else if (f.x < -8) {
        f.x = innerWidth + 8;
      } else if (f.x > innerWidth + 8) {
        f.x = -8;
      }
      ctxNeige.globalAlpha = f.opacite;
      ctxNeige.beginPath();
      ctxNeige.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctxNeige.fill();
    }
    ctxNeige.globalAlpha = 1;
    rafNeige = requestAnimationFrame(animerNeige);
  }

  function majNeigeUI() {
    const btn = $("btn-neige");
    btn.textContent = CONFIG.neige ? "Neige : on" : "Neige : off";
    btn.setAttribute("aria-pressed", String(CONFIG.neige));
  }

  function demarrerOuArreterNeige() {
    const devraitTourner = Boolean(CONFIG.neige) && !reduireMouvement();
    majNeigeUI();
    if (devraitTourner && !neigeActive) {
      neigeActive = true;
      redimensionnerNeige();
      const nb = Math.min(85, Math.max(36, Math.floor((innerWidth * innerHeight) / 18000)));
      flocons = Array.from({ length: nb }, () => creerFlocon(true));
      animerNeige();
    } else if (!devraitTourner) {
      neigeActive = false;
      cancelAnimationFrame(rafNeige);
      ctxNeige.clearRect(0, 0, innerWidth, innerHeight);
    }
  }

  $("btn-neige").addEventListener("click", () => {
    CONFIG.neige = !CONFIG.neige;
    sauvegarderConfigLocale();
    demarrerOuArreterNeige();
    afficherToast(CONFIG.neige ? "Neige activée" : "Neige désactivée");
  });

  /* ============ 5. FEUX D'ARTIFICE & CONFETTIS (CANVAS) ============ */
  const canvasCel = $("celebration");
  const ctxCel = canvasCel.getContext("2d");
  let fusees = [];
  let etincelles = [];
  let confettis = [];
  let flashs = [];
  let rafCel = null;
  let timerSalves = null;
  let modeCelebrationContinue = false;

  function redimensionnerCelebration() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvasCel.width = innerWidth * dpr;
    canvasCel.height = innerHeight * dpr;
    ctxCel.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function paletteThemeActuel() {
    const themeId = document.documentElement.dataset.theme;
    return (C.THEMES[themeId] && C.THEMES[themeId].feux) || C.THEMES["gold-celebration"].feux;
  }

  function lancerFusee(xOptionnel) {
    const x = xOptionnel ?? innerWidth * (0.12 + Math.random() * 0.76);
    const cibleY = innerHeight * (0.14 + Math.random() * 0.36);
    const palette = paletteThemeActuel();
    fusees.push({
      x,
      y: innerHeight + 10,
      vx: (Math.random() - 0.5) * 1.8,
      vy: -(9.5 + Math.random() * 4.5),
      cibleY,
      couleur: palette[Math.floor(Math.random() * palette.length)],
      trail: []
    });
  }

  function exploserFusee(x, y, couleur) {
    const palette = paletteThemeActuel();
    flashs.push({ x, y, r: 10, maxR: 120 + Math.random() * 50, vie: 0.75, couleur });
    const count = 48 + Math.floor(Math.random() * 28);
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.14;
      const vitesse = 1.8 + Math.random() * 5.2;
      etincelles.push({
        x,
        y,
        vx: Math.cos(angle) * vitesse,
        vy: Math.sin(angle) * vitesse,
        couleur: Math.random() > 0.25 ? couleur : palette[Math.floor(Math.random() * palette.length)],
        taille: 1.8 + Math.random() * 2.4,
        vie: 1,
        decroit: 0.011 + Math.random() * 0.01
      });
    }
  }

  function ajouterConfettis(quantite = 75) {
    const palette = paletteThemeActuel();
    for (let i = 0; i < quantite; i++) {
      confettis.push({
        x: Math.random() * innerWidth,
        y: -20 - Math.random() * innerHeight * 0.35,
        vx: (Math.random() - 0.5) * 3.2,
        vy: 1.6 + Math.random() * 3.1,
        w: 6 + Math.random() * 6,
        h: 3.5 + Math.random() * 4.5,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.18,
        couleur: palette[Math.floor(Math.random() * palette.length)],
        vie: 1
      });
    }
  }

  function animerCelebration() {
    ctxCel.clearRect(0, 0, innerWidth, innerHeight);

    // Flashs lumineux
    for (let i = flashs.length - 1; i >= 0; i--) {
      const fl = flashs[i];
      fl.r += (fl.maxR - fl.r) * 0.18;
      fl.vie -= 0.045;
      if (fl.vie <= 0) { flashs.splice(i, 1); continue; }
      const grad = ctxCel.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.35, fl.couleur);
      grad.addColorStop(1, "transparent");
      ctxCel.save();
      ctxCel.globalAlpha = Math.max(0, fl.vie * 0.55);
      ctxCel.fillStyle = grad;
      ctxCel.beginPath();
      ctxCel.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
      ctxCel.fill();
      ctxCel.restore();
    }

    // Fusées en ascension
    for (let i = fusees.length - 1; i >= 0; i--) {
      const f = fusees[i];
      f.trail.push({ x: f.x, y: f.y });
      if (f.trail.length > 8) f.trail.shift();
      f.x += f.vx;
      f.y += f.vy;
      f.vy *= 0.985;

      ctxCel.save();
      ctxCel.strokeStyle = f.couleur;
      ctxCel.lineWidth = 2.2;
      ctxCel.beginPath();
      f.trail.forEach((p, idx) => {
        if (idx === 0) ctxCel.moveTo(p.x, p.y);
        else ctxCel.lineTo(p.x, p.y);
      });
      ctxCel.stroke();
      ctxCel.restore();

      if (f.y <= f.cibleY || f.vy > -1.5) {
        exploserFusee(f.x, f.y, f.couleur);
        fusees.splice(i, 1);
      }
    }

    // Étincelles
    for (let i = etincelles.length - 1; i >= 0; i--) {
      const p = etincelles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.065;
      p.vx *= 0.985;
      p.vie -= p.decroit;
      if (p.vie <= 0) { etincelles.splice(i, 1); continue; }
      ctxCel.save();
      ctxCel.globalAlpha = p.vie;
      ctxCel.fillStyle = p.couleur;
      ctxCel.beginPath();
      ctxCel.arc(p.x, p.y, p.taille, 0, Math.PI * 2);
      ctxCel.fill();
      ctxCel.restore();
    }

    // Confettis
    for (let i = confettis.length - 1; i >= 0; i--) {
      const c = confettis[i];
      c.x += c.vx + Math.sin(c.rot) * 0.5;
      c.y += c.vy;
      c.rot += c.vRot;
      if (c.y > innerHeight + 20) {
        confettis.splice(i, 1);
        continue;
      }
      ctxCel.save();
      ctxCel.translate(c.x, c.y);
      ctxCel.rotate(c.rot);
      ctxCel.fillStyle = c.couleur;
      ctxCel.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctxCel.restore();
    }

    const actif = fusees.length || etincelles.length || confettis.length || flashs.length;
    if (actif || modeCelebrationContinue) {
      rafCel = requestAnimationFrame(animerCelebration);
    } else {
      rafCel = null;
      ctxCel.clearRect(0, 0, innerWidth, innerHeight);
    }
  }

  function lancerSalveSpectaculaire(boucleAmbient = true) {
    if (reduireMouvement()) return;
    redimensionnerCelebration();
    modeCelebrationContinue = boucleAmbient;

    // Salve d'ouverture coordonnée (5 fusées décalées + pluie de confettis)
    [0.18, 0.36, 0.5, 0.64, 0.82].forEach((ratio, idx) => {
      setTimeout(() => lancerFusee(innerWidth * ratio), idx * 240);
    });
    ajouterConfettis(95);

    if (!rafCel) {
      rafCel = requestAnimationFrame(animerCelebration);
    }

    clearInterval(timerSalves);
    if (boucleAmbient) {
      timerSalves = setInterval(() => {
        if (document.visibilityState !== "visible") return;
        lancerFusee();
        if (Math.random() > 0.5) setTimeout(() => lancerFusee(), 360);
        if (confettis.length < 30 && Math.random() > 0.6) ajouterConfettis(28);
      }, 2200);
    }
  }

  function arreterCelebration() {
    modeCelebrationContinue = false;
    clearInterval(timerSalves);
    timerSalves = null;
    fusees = [];
    etincelles = [];
    confettis = [];
    flashs = [];
    if (rafCel) {
      cancelAnimationFrame(rafCel);
      rafCel = null;
    }
    ctxCel.clearRect(0, 0, innerWidth, innerHeight);
  }

  $("btn-relancer-feux").addEventListener("click", () => {
    debloquerAudio();
    jouerCarillon();
    lancerSalveSpectaculaire(true);
  });

  /* ============ 6. AUDIO (WEB AUDIO API) ============ */
  let audioCtx = null;

  function debloquerAudio() {
    if (!CONFIG.son) return;
    try {
      if (!audioCtx) {
        const AudioCtor = window.AudioContext || window.webkitAudioContext;
        if (AudioCtor) audioCtx = new AudioCtor();
      }
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
    } catch {
      // Non supporté
    }
  }

  function jouerBip(frequence = 660, duree = 0.09, volume = 0.08) {
    if (!CONFIG.son || !audioCtx || audioCtx.state !== "running") return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequence;
      gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(volume, audioCtx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duree);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duree + 0.02);
    } catch {
      // Ignorer
    }
  }

  function jouerCarillon() {
    if (!CONFIG.son) return;
    debloquerAudio();
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
      setTimeout(() => jouerBip(f, 0.5, 0.085), idx * 105);
    });
  }

  function majBoutonSon() {
    const btn = $("btn-son");
    btn.textContent = CONFIG.son ? "Son : on" : "Son : off";
    btn.setAttribute("aria-pressed", String(CONFIG.son));
  }

  function basculerSon() {
    CONFIG.son = !CONFIG.son;
    majBoutonSon();
    sauvegarderConfigLocale();
    if (CONFIG.son) {
      debloquerAudio();
      jouerBip(880, 0.08, 0.06);
      afficherToast("Alertes sonores activées");
    } else {
      afficherToast("Alertes sonores coupées");
    }
  }

  $("btn-son").addEventListener("click", basculerSon);

  /* ============ 7. SYNCHRONISATION D'HORLOGE RÉSEAU ============ */
  async function synchroniserHorloge() {
    if (!location.protocol.startsWith("http")) return;
    try {
      const t0 = Date.now();
      const rep = await fetch(location.href.split("?")[0], { method: "HEAD", cache: "no-store" });
      const t1 = Date.now();
      const dateHeader = rep.headers.get("Date");
      if (!dateHeader) return;
      const serveurMs = new Date(dateHeader).getTime();
      if (!Number.isFinite(serveurMs)) return;
      const offset = Math.round(serveurMs + (t1 - t0) / 2 - t1);
      if (Math.abs(offset) >= 1500 && Math.abs(offset) < 86400000) {
        decalageHorlogeMs = offset;
        const badge = $("badge-sync");
        badge.textContent = `· horloge ajustée (${offset > 0 ? "+" : ""}${(offset / 1000).toFixed(1)} s)`;
        badge.hidden = false;
      }
    } catch {
      // Repli silencieux sur l'horloge locale
    }
  }

  const maintenantSync = () => Date.now() + decalageHorlogeMs;

  /* ============ 8. THÈMES & PRÉVISUALISATION EN DIRECT ============ */
  function appliquerThemeDom(themeId) {
    const valide = C.validerTheme(themeId);
    document.documentElement.dataset.theme = valide;
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--fond").trim();
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme && bg) metaTheme.setAttribute("content", bg);
  }

  function construireGalerieThemes() {
    const galerie = $("galerie-themes");
    galerie.textContent = "";
    for (const id of C.THEMES_VALIDES) {
      const info = C.THEMES[id];
      const carte = document.createElement("button");
      carte.type = "button";
      carte.className = "carte-theme";
      carte.setAttribute("role", "radio");
      carte.setAttribute("aria-checked", String(CONFIG.theme === id));
      carte.dataset.themeId = id;

      const pastilles = document.createElement("span");
      pastilles.className = "pastilles-theme";
      for (const col of info.apercu) {
        const p = document.createElement("span");
        p.className = "pastille";
        p.style.backgroundColor = col;
        pastilles.appendChild(p);
      }

      const nom = document.createElement("span");
      nom.textContent = info.nom;

      carte.append(pastilles, nom);

      // Prévisualisation instantanée au survol / focus
      carte.addEventListener("pointerenter", () => appliquerThemeDom(id));
      carte.addEventListener("focus", () => appliquerThemeDom(id));
      carte.addEventListener("pointerleave", () => appliquerThemeDom(CONFIG.theme));
      carte.addEventListener("blur", () => appliquerThemeDom(CONFIG.theme));

      // Sélection immédiate & persistée au clic
      carte.addEventListener("click", () => {
        CONFIG.theme = id;
        appliquerThemeDom(id);
        sauvegarderConfigLocale();
        galerie.querySelectorAll(".carte-theme").forEach((el) => {
          el.setAttribute("aria-checked", String(el.dataset.themeId === id));
        });
        afficherToast(`Thème appliqué : ${info.nom}`);
      });

      galerie.appendChild(carte);
    }
  }

  function sauvegarderConfigLocale() {
    try {
      localStorage.setItem(CLE_PREF, JSON.stringify(CONFIG));
    } catch {
      // Ignorer quota / mode privé
    }
  }

  /* ============ 9. AFFICHAGE DU COMPTE À REBOURS ============ */
  function afficherUnite(id, idNom, valeur, libelle) {
    const element = $(id);
    const nom = $(idNom);
    if (nom && nom.textContent !== libelle) nom.textContent = libelle;
    const texte = String(valeur).padStart(2, "0");
    if (element.textContent === texte) return;
    element.textContent = texte;
    element.classList.remove("change");
    void element.offsetWidth;
    element.classList.add("change");
  }

  function appliquerConfigUI() {
    cibleMs = C.parserDateValide(CONFIG.dateCible) ?? Date.now() + 86400000;
    finalDeclenche = false;
    dernierReste = null;
    arreterCelebration();
    arreterCycleVoeuxCelebration();

    const estNouvelAn2027 = CONFIG.titre === C.CONFIG_DEFAUT.titre;
    const surTitre = $("sur-titre");
    if (surTitre) surTitre.hidden = !estNouvelAn2027;
    $("titre").textContent = CONFIG.titre;
    $("titre").hidden = false;

    if (estNouvelAn2027) {
      $("date-cible").hidden = true;
    } else {
      $("date-cible").textContent = new Date(cibleMs).toLocaleString("fr-FR", {
        dateStyle: "full",
        timeStyle: "short"
      });
      $("date-cible").hidden = false;
    }

    $("sous-statut").hidden = true;
    $("compteur").hidden = false;
    $("ligne").hidden = false;
    $("fin-zone").hidden = true;
    document.body.classList.remove("celebration-active");
    document.title = `${CONFIG.titre} — Compte à rebours`;
    appliquerThemeDom(CONFIG.theme);
    majBoutonSon();
    demarrerOuArreterNeige();

    clearInterval(minuterie);
    minuterie = setInterval(actualiser, 200);
    actualiser();
  }

  function actualiser() {
    const diffMs = cibleMs - maintenantSync();
    const estEcoule = diffMs <= 0;

    if (!estEcoule) {
      const reste = Math.ceil(diffMs / 1000);
      const d = C.decomposerDuree(reste);
      document.documentElement.dataset.phase = C.determinerPhase(reste);

      afficherUnite("jours", "nom-jours", d.jours, d.libelles.jours);
      afficherUnite("heures", "nom-heures", d.heures, d.libelles.heures);
      afficherUnite("minutes", "nom-minutes", d.minutes, d.libelles.minutes);
      afficherUnite("secondes", "nom-secondes", d.secondes, d.libelles.secondes);
      $("progression").style.transform = `scaleX(${(60 - (reste % 60)) / 60})`;

      if (dernierReste !== null && reste !== dernierReste && reste <= 3 && reste >= 1) {
        jouerBip(reste === 1 ? 880 : 660, 0.08, 0.07);
      }
      dernierReste = reste;
      return;
    }

    // Passage à minuit atteint (ou page actualisée après 2027) : déclenchement unique
    document.documentElement.dataset.phase = "done";
    if (!finalDeclenche) {
      finalDeclenche = true;
      if (dernierReste !== null && dernierReste > 0) {
        jouerCarillon();
      }
      lancerSalveSpectaculaire(true);
    }

    if (CONFIG.ecoule) {
      const ecoule = Math.floor(Math.abs(diffMs) / 1000);
      const d = C.decomposerDuree(ecoule);
      document.body.classList.remove("celebration-active");
      $("compteur").hidden = false;
      $("ligne").hidden = false;
      $("fin-zone").hidden = true;
      $("sous-statut").textContent = "Temps écoulé depuis le passage à la nouvelle année";
      $("sous-statut").hidden = false;
      afficherUnite("jours", "nom-jours", d.jours, d.libelles.jours);
      afficherUnite("heures", "nom-heures", d.heures, d.libelles.heures);
      afficherUnite("minutes", "nom-minutes", d.minutes, d.libelles.minutes);
      afficherUnite("secondes", "nom-secondes", d.secondes, d.libelles.secondes);
      $("progression").style.transform = `scaleX(${(ecoule % 60) / 60})`;
    } else {
      document.body.classList.add("celebration-active");
      const surTitre = $("sur-titre");
      if (surTitre) surTitre.hidden = true;
      $("compteur").hidden = true;
      $("ligne").hidden = true;
      $("date-cible").hidden = true;
      $("titre").hidden = true;
      $("sous-statut").hidden = true;
      $("fin").textContent = CONFIG.messageFin || "BONNE ANNÉE 2027 !";
      $("fin-zone").hidden = false;
      demarrerCycleVoeuxCelebration();
      document.title = CONFIG.messageFin || "BONNE ANNÉE 2027 !";
      clearInterval(minuterie);
    }
  }

  /* ============ 9b. LIVE DES VŒUX (TEMPS RÉEL, ÉPHÉMÈRE, SANS LOCALSTORAGE) ============ */
  const MAX_VOEUX_MEMOIRE = 50;
  const DELAI_ANTI_SPAM_MS = 4000;
  const voeuxLive = [];
  const idsVoeuxVus = new Set();
  const signaturesRecentes = new Map();
  let dernierEnvoiVoeuMs = 0;
  let timerFeedbackVoeu = null;
  let timerCycleVoeux = null;
  let indexCycleVoeux = 0;

  function afficherFeedbackVoeu(texte, estErreur = false) {
    const el = $("voeu-feedback");
    if (!el) return;
    el.textContent = texte;
    el.classList.toggle("est-erreur", estErreur);
    el.hidden = false;
    clearTimeout(timerFeedbackVoeu);
    timerFeedbackVoeu = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function formaterHeureVoeu(ts) {
    try {
      return new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    } catch {
      return "";
    }
  }

  function ajouterVoeuLive(voeuBrut) {
    if (!voeuBrut || typeof voeuBrut !== "object") return false;
    const res = C.preparerVoeu(voeuBrut.auteur, voeuBrut.texte, voeuBrut.id);
    if (!res.valide) return false;

    const voeu = res.voeu;
    const maintenant = Date.now();

    // Déduplication par identifiant
    if (idsVoeuxVus.has(voeu.id)) return false;

    // Déduplication anti-rebond (même auteur + même message en < 15 s)
    const signature = `${voeu.auteur.toLowerCase()}::${voeu.texte.toLowerCase()}`;
    for (const [sig, ts] of signaturesRecentes) {
      if (maintenant - ts > 15000) signaturesRecentes.delete(sig);
    }
    if (signaturesRecentes.has(signature)) return false;

    idsVoeuxVus.add(voeu.id);
    if (idsVoeuxVus.size > 200) {
      const premier = idsVoeuxVus.values().next().value;
      idsVoeuxVus.delete(premier);
    }
    signaturesRecentes.set(signature, maintenant);

    voeuxLive.push(voeu);
    if (voeuxLive.length > MAX_VOEUX_MEMOIRE) voeuxLive.shift();

    // Mise à jour DOM uniquement dans la fenêtre flottante (aucun reflow global)
    const flux = $("live-flux");
    if (flux) {
      const vide = $("live-vide");
      if (vide) vide.hidden = true;

      const article = document.createElement("article");
      article.className = "live-item";

      const entete = document.createElement("div");
      entete.className = "live-item-entete";
      const nom = document.createElement("strong");
      nom.className = "live-auteur";
      nom.textContent = voeu.auteur;
      const heure = document.createElement("span");
      heure.className = "live-heure";
      heure.textContent = formaterHeureVoeu(voeu.ts);
      entete.append(nom, heure);

      const message = document.createElement("p");
      message.className = "live-texte";
      message.textContent = voeu.texte;

      article.append(entete, message);
      flux.appendChild(article);

      while (flux.querySelectorAll(".live-item").length > MAX_VOEUX_MEMOIRE) {
        const ancien = flux.querySelector(".live-item");
        if (ancien) ancien.remove();
      }
      flux.scrollTop = flux.scrollHeight;
    }

    // Rafraîchit immédiatement la vitrine de célébration si active
    if (document.body.classList.contains("celebration-active")) {
      afficherVoeuxCelebration();
    }
    return true;
  }

  function afficherVoeuxCelebration() {
    const zone = $("voeux-celebration");
    if (!zone) return;
    zone.textContent = "";

    if (!voeuxLive.length) {
      const p = document.createElement("p");
      p.className = "voeux-cel-vide";
      p.textContent = "Envoyez vos vœux en direct dans la fenêtre LIVE DES VŒUX pour les afficher ici !";
      zone.appendChild(p);
      return;
    }

    const parLot = Math.min(3, voeuxLive.length);
    for (let i = 0; i < parLot; i++) {
      const voeu = voeuxLive[(indexCycleVoeux + i) % voeuxLive.length];
      const carte = document.createElement("article");
      carte.className = "carte-voeu-cel";
      const auteur = document.createElement("strong");
      auteur.textContent = voeu.auteur;
      const texte = document.createElement("p");
      texte.textContent = voeu.texte;
      carte.append(auteur, texte);
      zone.appendChild(carte);
    }
  }

  function demarrerCycleVoeuxCelebration() {
    afficherVoeuxCelebration();
    clearInterval(timerCycleVoeux);
    timerCycleVoeux = setInterval(() => {
      if (voeuxLive.length > 3) {
        indexCycleVoeux = (indexCycleVoeux + 1) % voeuxLive.length;
        afficherVoeuxCelebration();
      }
    }, 4500);
  }

  function arreterCycleVoeuxCelebration() {
    clearInterval(timerCycleVoeux);
    timerCycleVoeux = null;
    indexCycleVoeux = 0;
  }

  const btnToggleLive = $("btn-toggle-live");
  if (btnToggleLive) {
    btnToggleLive.addEventListener("click", () => {
      const panneau = $("live-voeux");
      const reduit = panneau.classList.toggle("est-reduit");
      btnToggleLive.setAttribute("aria-expanded", String(!reduit));
      btnToggleLive.textContent = reduit ? "+" : "–";
    });
  }

  const formVoeu = $("form-voeu");
  if (formVoeu) {
    formVoeu.addEventListener("submit", (e) => {
      e.preventDefault();
      const maintenant = Date.now();
      const restant = Math.ceil((DELAI_ANTI_SPAM_MS - (maintenant - dernierEnvoiVoeuMs)) / 1000);
      if (maintenant - dernierEnvoiVoeuMs < DELAI_ANTI_SPAM_MS) {
        afficherFeedbackVoeu(`Patientez ${restant} s avant un autre vœu.`, true);
        return;
      }
      const res = C.preparerVoeu($("voeu-auteur").value, $("voeu-texte").value);
      if (!res.valide) {
        afficherFeedbackVoeu(res.erreur, true);
        return;
      }
      const voeu = res.voeu;
      const ajoute = ajouterVoeuLive(voeu);
      if (!ajoute) {
        afficherFeedbackVoeu("Ce vœu vient déjà d'être envoyé.", true);
        return;
      }
      dernierEnvoiVoeuMs = maintenant;
      publier(`voeu:${JSON.stringify(voeu)}`);
      $("voeu-texte").value = "";
      afficherFeedbackVoeu("Vœu diffusé en direct ! ✨", false);
    });
  }

  /* ============ 10. PRÉSENCE & ANNONCES TEMPS RÉEL (MQTT 3.1.1) ============ */
  const monId = Math.random().toString(36).slice(2, 10);
  const vus = new Map();
  let picAppareils = 1;
  let socket = null;
  let battement = null;
  let pingTimer = null;
  let reconnectTimer = null;
  let tentatives = 0;
  let salonActuel = "";
  let tampon = [];
  const encodeur = new TextEncoder();

  function envoyerPaquet(type, contenu) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(new Uint8Array([type, ...C.coderLongueurMqtt(contenu.length), ...contenu]));
  }

  const publier = (message) => {
    if (!salonActuel) return;
    envoyerPaquet(0x30, [...C.champMqtt(salonActuel), ...encodeur.encode(message)]);
  };

  function majEtatConnexion(etat, texte) {
    $("point-statut").dataset.etat = etat;
    if (texte) $("appareils-texte").textContent = texte;
  }

  function majCompteurOeil(valeur) {
    const el = $("nb-oeil");
    if (el) el.textContent = String(valeur);
  }

  function compterPresence() {
    const limite = Date.now() - 15000;
    for (const [id, heure] of vus) {
      if (heure < limite) vus.delete(id);
    }
    vus.set(monId, Date.now());
    const n = vus.size;
    if (n > picAppareils) picAppareils = n;
    $("appareils").textContent = n;
    majCompteurOeil(n);
    $("appareils-texte").textContent = n > 1 ? "appareils connectés" : "appareil connecté";
    const picEl = $("pic-presence");
    if (picAppareils > 1) {
      picEl.textContent = `(pic ${picAppareils})`;
      picEl.hidden = false;
    }
  }

  function traiterPaquet(type, contenu) {
    if (type === 0x20) {
      if (contenu.length >= 2 && contenu[1] === 0) {
        tentatives = 0;
        envoyerPaquet(0x82, [0, 1, ...C.champMqtt(salonActuel), 0]);
      }
    } else if (type === 0x90) {
      majEtatConnexion("connecte");
      const signaler = () => { publier(monId); compterPresence(); };
      signaler();
      clearInterval(battement);
      clearInterval(pingTimer);
      battement = setInterval(signaler, 5000);
      pingTimer = setInterval(() => envoyerPaquet(0xC0, []), 25000);
    } else if ((type & 0xF0) === 0x30) {
      const msg = C.decoderPublishMqtt(contenu);
      if (!msg || msg.topic !== salonActuel) return;
      const charge = msg.payload;
      if (charge.startsWith("fin:")) {
        vus.delete(charge.slice(4));
        compterPresence();
      } else if (charge.startsWith("msg:")) {
        afficherAnnonce(charge.slice(4));
      } else if (charge.startsWith("voeu:")) {
        try {
          const data = JSON.parse(charge.slice(5));
          ajouterVoeuLive(data);
        } catch {
          // Charge malformée ignorée
        }
      } else if (/^[a-z0-9]{1,12}$/.test(charge)) {
        vus.set(charge, Date.now());
        compterPresence();
      }
    }
  }

  function lireFlux(donnees) {
    for (const octet of donnees) tampon.push(octet);
    if (tampon.length > 65536) { tampon = []; return; }
    while (tampon.length >= 2) {
      const info = C.decoderLongueurMqtt(tampon, 1);
      if (!info || tampon.length < info.finEntete + info.longueur) return;
      const type = tampon[0];
      const contenu = tampon.slice(info.finEntete, info.finEntete + info.longueur);
      tampon = tampon.slice(info.finEntete + info.longueur);
      traiterPaquet(type, contenu);
    }
  }

  function deconnecterMqtt(propre = false) {
    clearInterval(battement);
    clearInterval(pingTimer);
    clearTimeout(reconnectTimer);
    battement = null;
    pingTimer = null;
    if (socket) {
      try {
        if (propre && socket.readyState === WebSocket.OPEN) {
          publier("fin:" + monId);
          envoyerPaquet(0xE0, []);
        }
        socket.onclose = null;
        socket.close();
      } catch {
        // Ignorer
      }
      socket = null;
    }
  }

  function connecterMqtt() {
    deconnecterMqtt(false);
    salonActuel = C.nettoyerSalon(CONFIG.salon);
    tampon = [];
    if (navigator.onLine === false) {
      majEtatConnexion("hors-ligne", "hors ligne");
      $("appareils").textContent = "1";
      majCompteurOeil(1);
      return;
    }
    try {
      socket = new WebSocket(CONFIG.serveur, "mqtt");
      socket.binaryType = "arraybuffer";
    } catch {
      majEtatConnexion("hors-ligne", "reconnexion en cours");
      planifierReconnexion();
      return;
    }
    socket.onopen = () => {
      socket.send(C.construireConnectMqtt(`car-${monId}`, salonActuel, `fin:${monId}`, 60));
    };
    socket.onmessage = (e) => lireFlux(new Uint8Array(e.data));
    socket.onclose = () => {
      clearInterval(battement);
      clearInterval(pingTimer);
      vus.clear();
      $("appareils").textContent = "–";
      majCompteurOeil("–");
      majEtatConnexion("connexion", "reconnexion en cours");
      planifierReconnexion();
    };
  }

  function planifierReconnexion() {
    clearTimeout(reconnectTimer);
    tentatives++;
    const delai = Math.min(30000, 2000 * Math.pow(2, Math.min(tentatives - 1, 4))) + Math.random() * 600;
    reconnectTimer = setTimeout(connecterMqtt, delai);
  }

  addEventListener("pagehide", () => deconnecterMqtt(true));
  addEventListener("online", () => connecterMqtt());
  addEventListener("offline", () => {
    deconnecterMqtt(false);
    majEtatConnexion("hors-ligne", "hors ligne");
    $("appareils").textContent = "1";
    majCompteurOeil(1);
  });

  /* ============ 11. PLEIN ÉCRAN & ANTI-VEILLE ============ */
  async function demanderWakeLock() {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    try {
      await navigator.wakeLock.request("screen");
    } catch {
      // Non autorisé
    }
  }

  function majBoutonPleinEcran() {
    $("plein-ecran").textContent = document.fullscreenElement ? "Quitter plein écran" : "Plein écran";
  }

  async function basculerPleinEcran() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await document.documentElement.requestFullscreen();
        await demanderWakeLock();
      }
    } catch {
      afficherToast("Plein écran indisponible sur cet appareil");
    }
  }

  $("plein-ecran").addEventListener("click", basculerPleinEcran);
  document.addEventListener("fullscreenchange", majBoutonPleinEcran);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && document.fullscreenElement) {
      demanderWakeLock();
    }
  });

  /* ============ 12. PANNEAU RÉGLAGES, FAVORIS & PARTAGE ============ */
  const dialogue = $("dialogue-reglages");

  function lireFavoris() {
    try {
      const data = JSON.parse(localStorage.getItem(CLE_FAVORIS) || "[]");
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  function ecrireFavoris(liste) {
    try {
      localStorage.setItem(CLE_FAVORIS, JSON.stringify(liste.slice(0, 20)));
    } catch {
      // Ignorer
    }
  }

  function afficherFavoris() {
    const ul = $("liste-favoris");
    ul.textContent = "";
    const favoris = lireFavoris();
    if (!favoris.length) {
      const li = document.createElement("li");
      li.className = "vide-favoris";
      li.textContent = "Aucun favori enregistré pour l'instant.";
      ul.appendChild(li);
      return;
    }
    favoris.forEach((fav, idx) => {
      const li = document.createElement("li");
      li.className = "item-favori";
      const info = document.createElement("span");
      info.className = "item-favori-info";
      info.textContent = `${fav.titre} — ${new Date(fav.dateCible).toLocaleDateString("fr-FR")}`;
      const actions = document.createElement("div");
      actions.className = "item-favori-actions";
      const btnCharger = document.createElement("button");
      btnCharger.type = "button";
      btnCharger.textContent = "Ouvrir";
      btnCharger.addEventListener("click", () => {
        const ancienSalon = CONFIG.salon;
        CONFIG = { ...CONFIG, ...fav, theme: C.validerTheme(fav.theme, CONFIG.theme) };
        sauvegarderConfigLocale();
        appliquerConfigUI();
        if (ancienSalon !== CONFIG.salon) {
          picAppareils = 1;
          $("pic-presence").hidden = true;
          connecterMqtt();
        }
        dialogue.close();
        afficherToast(`Événement chargé : ${CONFIG.titre}`);
      });
      const btnSuppr = document.createElement("button");
      btnSuppr.type = "button";
      btnSuppr.textContent = "×";
      btnSuppr.setAttribute("aria-label", `Supprimer ${fav.titre}`);
      btnSuppr.addEventListener("click", () => {
        ecrireFavoris(lireFavoris().filter((_, i) => i !== idx));
        afficherFavoris();
      });
      actions.append(btnCharger, btnSuppr);
      li.append(info, actions);
      ul.appendChild(li);
    });
  }

  function remplirFormulaire() {
    construireGalerieThemes();
    $("champ-titre").value = CONFIG.titre;
    $("champ-date").value = C.versDatetimeLocal(cibleMs);
    $("champ-fin").value = CONFIG.messageFin;
    $("champ-salon").value = CONFIG.salon;
    $("champ-neige").checked = Boolean(CONFIG.neige);
    $("champ-son").checked = Boolean(CONFIG.son);
    $("champ-ecoule").checked = Boolean(CONFIG.ecoule);
    afficherFavoris();
  }

  function ouvrirReglages(focusThemes = false) {
    remplirFormulaire();
    if (typeof dialogue.showModal === "function") dialogue.showModal();
    else dialogue.open = true;
    if (focusThemes) {
      const actif = dialogue.querySelector('.carte-theme[aria-checked="true"]');
      actif?.focus();
    }
  }

  $("btn-reglages").addEventListener("click", () => ouvrirReglages(false));
  $("btn-themes").addEventListener("click", () => ouvrirReglages(true));
  $("btn-fermer-dialogue").addEventListener("click", () => {
    appliquerThemeDom(CONFIG.theme);
    dialogue.close();
  });
  dialogue.addEventListener("close", () => appliquerThemeDom(CONFIG.theme));
  dialogue.addEventListener("click", (e) => {
    if (e.target === dialogue) {
      appliquerThemeDom(CONFIG.theme);
      dialogue.close();
    }
  });

  $("form-rapide").addEventListener("submit", (e) => {
    e.preventDefault();
    const res = C.parserTexteRapide($("champ-rapide").value, maintenantSync());
    const aide = $("aide-rapide");
    if (!res) {
      aide.textContent = "Format non reconnu. Essayez « Dans 15 min Pause » ou « Demain 14h30 Démo ».";
      return;
    }
    $("champ-titre").value = res.titre;
    $("champ-date").value = C.versDatetimeLocal(new Date(res.dateCible).getTime());
    $("champ-fin").value = res.messageFin;
    aide.textContent = `Détecté : ${res.titre} (${new Date(res.dateCible).toLocaleString("fr-FR")}).`;
    $("champ-rapide").value = "";
  });

  $("form-reglages").addEventListener("submit", (e) => {
    e.preventDefault();
    const ms = C.parserDateValide($("champ-date").value);
    if (ms === null) {
      afficherToast("Date cible invalide");
      return;
    }
    const ancienSalon = CONFIG.salon;
    CONFIG = {
      ...CONFIG,
      titre: C.nettoyerTexte($("champ-titre").value, 100) || C.CONFIG_DEFAUT.titre,
      dateCible: new Date(ms).toISOString(),
      messageFin: C.nettoyerTexte($("champ-fin").value, 120) || "BONNE ANNÉE 2027 !",
      salon: C.nettoyerSalon($("champ-salon").value, C.CONFIG_DEFAUT.salon),
      neige: $("champ-neige").checked,
      son: $("champ-son").checked,
      ecoule: $("champ-ecoule").checked
    };
    if (CONFIG.son) debloquerAudio();
    sauvegarderConfigLocale();
    history.replaceState(null, "", `?${C.construireQueryUrl(CONFIG)}`);
    appliquerConfigUI();
    if (ancienSalon !== CONFIG.salon) {
      picAppareils = 1;
      $("pic-presence").hidden = true;
      connecterMqtt();
    }
    dialogue.close();
    afficherToast("Réglages appliqués");
  });

  $("btn-sauvegarder-preset").addEventListener("click", () => {
    const entree = {
      titre: CONFIG.titre,
      dateCible: CONFIG.dateCible,
      messageFin: CONFIG.messageFin,
      salon: CONFIG.salon,
      theme: CONFIG.theme,
      neige: CONFIG.neige,
      son: CONFIG.son,
      ecoule: CONFIG.ecoule
    };
    const sansDoublon = lireFavoris().filter((f) => !(f.titre === entree.titre && f.dateCible === entree.dateCible));
    ecrireFavoris([entree, ...sansDoublon]);
    afficherFavoris();
    afficherToast("Ajouté aux favoris");
  });

  $("btn-copier-lien").addEventListener("click", async () => {
    const baseUrl = location.href.split("?")[0].split("#")[0];
    try {
      await navigator.clipboard.writeText(`${baseUrl}?${C.construireQueryUrl(CONFIG)}`);
      afficherToast("Lien partageable copié");
    } catch {
      afficherToast("Copie impossible — vérifiez les permissions");
    }
  });

  $("btn-export-ics").addEventListener("click", () => {
    const ics = C.genererIcs(CONFIG, maintenantSync());
    if (!ics) return;
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nouvelle-annee-2027.ics";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    afficherToast("Fichier .ics téléchargé");
  });

  $("btn-envoyer-annonce").addEventListener("click", () => {
    const texte = C.nettoyerTexte($("champ-annonce").value, 120);
    if (!texte) return;
    publier(`msg:${texte}`);
    afficherAnnonce(texte);
    $("champ-annonce").value = "";
    afficherToast("Annonce diffusée au salon");
  });

  /* ============ 12b. PARTAGE DU LIVE « INVITER MES PROCHES » ============ */
  function obtenirUrlPubliquePartage() {
    if (location.protocol.startsWith("http")) {
      return location.href.split("#")[0];
    }
    const canonical = document.querySelector('link[rel="canonical"]')?.href;
    if (canonical) return canonical;
    return location.href.split("#")[0];
  }

  function copierTexteFallback(texte) {
    try {
      const champ = document.createElement("textarea");
      champ.value = texte;
      champ.setAttribute("readonly", "");
      champ.style.position = "fixed";
      champ.style.opacity = "0";
      champ.style.pointerEvents = "none";
      document.body.appendChild(champ);
      champ.select();
      const ok = document.execCommand("copy");
      champ.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function partagerLive() {
    const url = obtenirUrlPubliquePartage();
    const message = [
      "🎉 Et si nous célébrions l'arrivée de 2027 tous ensemble ?",
      "",
      "⏳ Le compte à rebours est lancé ! Rejoins-nous en direct pour compter les dernières secondes de 2026.",
      "",
      "🎆 Ensemble, vibrons, partageons nos vœux et crions tous à minuit : BONNE ANNÉE 2027 !!!",
      "",
      "❤️ Ne reste pas spectateur, fais partie de la fête !",
      "",
      `👉 Rejoins le LIVE ici : ${url}`
    ].join("\n");

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Bonne Année 2027 – Comptons ensemble !",
          text: message,
          url
        });
        afficherToast("Merci d'avoir invité vos proches ! 🎉");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
        // Repli automatique vers la copie si le partage natif échoue
      }
    }

    try {
      await navigator.clipboard.writeText(message);
      afficherToast("Message et lien copiés ! Prêt à partager ✨");
    } catch {
      if (copierTexteFallback(message)) {
        afficherToast("Message et lien copiés ! Prêt à partager ✨");
      } else {
        afficherToast("Copie impossible — copiez le lien dans la barre d'adresse.");
      }
    }
  }

  const btnInviter = $("btn-inviter");
  if (btnInviter) {
    btnInviter.addEventListener("click", partagerLive);
  }

  /* ============ 13. RACCOURCIS CLAVIER ============ */
  addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "f") { e.preventDefault(); basculerPleinEcran(); }
    else if (k === "r") { e.preventDefault(); ouvrirReglages(false); }
    else if (k === "t") { e.preventDefault(); ouvrirReglages(true); }
    else if (k === "m") { e.preventDefault(); basculerSon(); }
  });

  /* ============ 14. DÉMARRAGE ============ */
  construireGuirlande();
  appliquerConfigUI();
  synchroniserHorloge();
  connecterMqtt();
})();
