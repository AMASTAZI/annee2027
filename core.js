/* ==========================================================================
   core.js — Logique pure, testable et sans dépendance (partagée app + tests)
   ========================================================================== */
(function (global) {
  "use strict";

  const THEMES = {
    "gold-celebration": {
      nom: "Gold Celebration",
      apercu: ["#0d0b08", "#f5c542", "#ffe699"],
      feux: ["#ffd700", "#ffecb3", "#f59e0b", "#fff8dc", "#e6b800"]
    },
    "royal-blue": {
      nom: "Royal Blue",
      apercu: ["#07142b", "#2563eb", "#93c5fd"],
      feux: ["#60a5fa", "#3b82f6", "#e0f2fe", "#facc15", "#93c5fd"]
    },
    "christmas-red": {
      nom: "Christmas Red",
      apercu: ["#26070a", "#dc2626", "#f5c542"],
      feux: ["#ef4444", "#ffffff", "#ffd700", "#fca5a5", "#f59e0b"]
    },
    "emerald-green": {
      nom: "Emerald Green",
      apercu: ["#051f18", "#10b981", "#f5c542"],
      feux: ["#34d399", "#10b981", "#ffd700", "#d1fae5", "#fbbf24"]
    },
    "purple-night": {
      nom: "Purple Night",
      apercu: ["#120a24", "#8b5cf6", "#e879f9"],
      feux: ["#c084fc", "#8b5cf6", "#f0abfc", "#60a5fa", "#fde68a"]
    },
    "rose-gold": {
      nom: "Rose Gold",
      apercu: ["#1c1114", "#e09f96", "#f7d6c4"],
      feux: ["#f4b6a8", "#e8999c", "#fde8e1", "#ffd700", "#fbcfe8"]
    },
    "midnight-dark": {
      nom: "Midnight Dark",
      apercu: ["#05060a", "#38bdf8", "#f472b6"],
      feux: ["#38bdf8", "#f472b6", "#facc15", "#4ade80", "#c084fc", "#fb923c"]
    }
  };

  const THEMES_VALIDES = Object.keys(THEMES);

  const CONFIG_DEFAUT = {
    titre: "2027 arrive dans…",
    // Format : AAAA-MM-JJTHH:MM:SS+01:00 (+01:00 = heure locale Cameroun / CET)
    dateCible: "2027-01-01T00:00:00+01:00",
    messageFin: "BONNE ANNÉE 2027 !",
    salon: "compte-a-rebours/evenement-7k3q9x",
    serveur: "wss://broker.hivemq.com:8884/mqtt",
    theme: "gold-celebration",
    son: false,
    ecoule: false,
    neige: true
  };

  /**
   * Nettoie une chaîne (longueur max et suppression des caractères de contrôle).
   */
  function nettoyerTexte(valeur, max = 120) {
    if (typeof valeur !== "string") return "";
    return valeur.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, max);
  }

  const DUREE_VIE_VOEU_MS = 5 * 60 * 60 * 1000; // 5 heures

  /**
   * Génère un identifiant unique via crypto.randomUUID() (repli sûr si indisponible).
   */
  function genererIdUnique() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    const octets = new Uint8Array(16);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(octets);
    } else {
      for (let i = 0; i < 16; i++) octets[i] = Math.floor(Math.random() * 256);
    }
    octets[6] = (octets[6] & 0x0f) | 0x40;
    octets[8] = (octets[8] & 0x3f) | 0x80;
    const hex = Array.from(octets, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  /**
   * Valide et prépare un vœu structuré avec ID unique et expiration à 5 heures.
   */
  function preparerVoeu(usernameRaw, messageRaw, options = {}) {
    const username = nettoyerTexte(usernameRaw, 28).replace(/\s+/g, " ");
    const message = nettoyerTexte(messageRaw, 140).replace(/\s+/g, " ");
    if (!username || username.length < 2) {
      return { valide: false, erreur: "Veuillez saisir votre prénom ou nom (2 caractères min)." };
    }
    if (!message || message.length < 2) {
      return { valide: false, erreur: "Veuillez écrire un petit message de vœux." };
    }
    const maintenant = Date.now();
    const createdAt = Number.isFinite(options.created_at) ? options.created_at : maintenant;
    const expiresAt = Number.isFinite(options.expires_at) ? options.expires_at : createdAt + DUREE_VIE_VOEU_MS;
    const id = typeof options.id === "string" && /^[a-z0-9_-]{8,64}$/i.test(options.id)
      ? options.id
      : genererIdUnique();
    const replyTo = typeof options.reply_to === "string" && /^[a-z0-9_-]{8,64}$/i.test(options.reply_to)
      ? options.reply_to
      : null;

    return {
      valide: true,
      voeu: {
        id,
        username,
        message,
        created_at: createdAt,
        expires_at: expiresAt,
        reply_to: replyTo
      }
    };
  }

  /**
   * Valide et normalise un nom de salon MQTT (uniquement caractères sûrs).
   */
  function nettoyerSalon(valeur, defaut = CONFIG_DEFAUT.salon) {
    if (typeof valeur !== "string") return defaut;
    const propre = valeur.trim().replace(/[^a-zA-Z0-9/_-]/g, "").slice(0, 80);
    return propre.length >= 3 ? propre : defaut;
  }

  /**
   * Valide un identifiant de thème.
   */
  function validerTheme(theme, defaut = CONFIG_DEFAUT.theme) {
    return THEMES_VALIDES.includes(theme) ? theme : defaut;
  }

  /**
   * Parse une date ISO ou compatible Date() et renvoie le timestamp ms, ou null.
   */
  function parserDateValide(valeur) {
    if (typeof valeur !== "string" || !valeur.trim()) return null;
    const ms = new Date(valeur.trim()).getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  /**
   * Convertit un timestamp ms en valeur locale adaptée à <input type="datetime-local">.
   */
  function versDatetimeLocal(ms) {
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /**
   * Lit la configuration depuis les paramètres d'URL (?titre=&cible=&fin=&salon=&theme=&son=&ecoule=&neige=).
   */
  function lireConfigUrl(search, base = CONFIG_DEFAUT) {
    const params = new URLSearchParams(search || "");
    const config = { ...base };

    const titre = nettoyerTexte(params.get("titre"), 100);
    if (titre) config.titre = titre;

    const cibleRaw = params.get("cible");
    if (cibleRaw && parserDateValide(cibleRaw) !== null) {
      config.dateCible = cibleRaw.trim();
    }

    const fin = nettoyerTexte(params.get("fin"), 120);
    if (fin) config.messageFin = fin;

    const salon = params.get("salon");
    if (salon) config.salon = nettoyerSalon(salon, base.salon);

    const theme = params.get("theme");
    if (theme && THEMES_VALIDES.includes(theme)) config.theme = theme;

    if (params.has("son")) config.son = params.get("son") === "1";
    if (params.has("ecoule")) config.ecoule = params.get("ecoule") === "1";
    if (params.has("neige")) config.neige = params.get("neige") !== "0";

    return config;
  }

  /**
   * Construit les paramètres d'URL partageables pour une configuration donnée.
   */
  function construireQueryUrl(config) {
    const params = new URLSearchParams();
    params.set("titre", nettoyerTexte(config.titre, 100) || CONFIG_DEFAUT.titre);
    params.set("cible", config.dateCible);
    if (config.messageFin) params.set("fin", nettoyerTexte(config.messageFin, 120));
    params.set("salon", nettoyerSalon(config.salon));
    if (config.theme && THEMES_VALIDES.includes(config.theme)) params.set("theme", config.theme);
    if (config.son) params.set("son", "1");
    if (config.ecoule) params.set("ecoule", "1");
    if (config.neige === false) params.set("neige", "0");
    return params.toString();
  }

  /**
   * Décompose un nombre de secondes en jours, heures, minutes, secondes + libellés FR.
   */
  function decomposerDuree(secondes) {
    const total = Math.max(0, Math.floor(Number.isFinite(secondes) ? secondes : 0));
    const jours = Math.floor(total / 86400);
    const heures = Math.floor(total / 3600) % 24;
    const minutes = Math.floor(total / 60) % 60;
    const secs = total % 60;
    return {
      total,
      jours,
      heures,
      minutes,
      secondes: secs,
      libelles: {
        jours: jours > 1 ? "jours" : "jour",
        heures: heures > 1 ? "heures" : "heure",
        minutes: minutes > 1 ? "minutes" : "minute",
        secondes: secs > 1 ? "secondes" : "seconde"
      }
    };
  }

  /**
   * Détermine la phase visuelle d'urgence selon le temps restant (en secondes).
   */
  function determinerPhase(resteSecondes) {
    if (resteSecondes <= 0) return "done";
    if (resteSecondes <= 10) return "critical";
    if (resteSecondes <= 60) return "warning";
    return "normal";
  }

  /**
   * Parseur intelligent en langage naturel (FR) pour créer un événement en 1 ligne.
   */
  function parserTexteRapide(saisie, maintenant = Date.now()) {
    const texte = nettoyerTexte(saisie, 160);
    if (!texte) return null;

    const base = new Date(maintenant);

    // 1. "dans X min/h/s/j [titre]"
    const mRelatif = texte.match(/^dans\s+(\d+)\s*(s|sec|secondes?|m|min|minutes?|h|heure?s?|j|jours?)\b\s*(.*)$/i);
    if (mRelatif) {
      const qte = parseInt(mRelatif[1], 10);
      const u = mRelatif[2].toLowerCase();
      const mult = u.startsWith("j") ? 86400000 : u.startsWith("h") ? 3600000 : u.startsWith("m") ? 60000 : 1000;
      if (qte <= 0) return null;
      const cible = new Date(maintenant + qte * mult);
      return {
        titre: nettoyerTexte(mRelatif[3], 100) || `Compte à rebours (${qte} ${mRelatif[2]})`,
        dateCible: cible.toISOString(),
        messageFin: "C'est l'heure !"
      };
    }

    // 2. "demain [HHhMM|HH:MM] [titre]"
    const mDemain = texte.match(/^(demain)\s+(?:(\d{1,2})[h:](\d{2})?)?\s*(.*)$/i);
    if (mDemain) {
      const cible = new Date(base);
      cible.setDate(cible.getDate() + 1);
      const h = mDemain[2] !== undefined ? Math.min(23, parseInt(mDemain[2], 10)) : 9;
      const min = mDemain[3] !== undefined ? Math.min(59, parseInt(mDemain[3], 10)) : 0;
      cible.setHours(h, min, 0, 0);
      return {
        titre: nettoyerTexte(mDemain[4], 100) || "Événement de demain",
        dateCible: cible.toISOString(),
        messageFin: "L'événement commence !"
      };
    }

    // 3. Date explicite "JJ/MM/AAAA [HHhMM|HH:MM] [titre]"
    const mDateFr = texte.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})[h:](\d{2})?)?/i);
    if (mDateFr) {
      const jour = parseInt(mDateFr[1], 10);
      const mois = parseInt(mDateFr[2], 10) - 1;
      const annee = parseInt(mDateFr[3], 10);
      const h = mDateFr[4] !== undefined ? Math.min(23, parseInt(mDateFr[4], 10)) : 0;
      const min = mDateFr[5] !== undefined ? Math.min(59, parseInt(mDateFr[5], 10)) : 0;
      const cible = new Date(annee, mois, jour, h, min, 0, 0);
      if (cible.getMonth() === mois && cible.getDate() === jour) {
        const titre = nettoyerTexte(texte.replace(mDateFr[0], ""), 100) || "Événement programmé";
        return { titre, dateCible: cible.toISOString(), messageFin: `${titre} — c'est maintenant !` };
      }
    }

    // 4. Année seule "Titre 2028"
    const mAnnee = texte.match(/\b(20\d{2})\b/);
    if (mAnnee) {
      const annee = parseInt(mAnnee[1], 10);
      const cible = new Date(annee, 0, 1, 0, 0, 0, 0);
      return {
        titre: texte,
        dateCible: cible.toISOString(),
        messageFin: `BONNE ANNÉE ${annee} !`
      };
    }

    return null;
  }

  /**
   * Échappe un texte pour le format iCalendar (.ics, RFC 5545).
   */
  function echapperIcs(texte) {
    return String(texte || "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  /**
   * Génère un fichier calendrier iCalendar (.ics) compatible Google / Apple / Outlook.
   */
  function genererIcs(config, maintenant = Date.now()) {
    const cibleMs = parserDateValide(config.dateCible);
    if (cibleMs === null) return "";
    const fmt = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const uid = `${nettoyerSalon(config.salon).replace(/\//g, "-")}-${Math.floor(cibleMs / 1000)}@compte-a-rebours`;
    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Compte a rebours connecte//FR",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${fmt(maintenant)}`,
      `DTSTART:${fmt(cibleMs)}`,
      `DTEND:${fmt(cibleMs + 3600000)}`,
      `SUMMARY:${echapperIcs(config.titre)}`,
      `DESCRIPTION:${echapperIcs(config.messageFin || "Compte à rebours synchronisé")}`,
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");
  }

  /* ---- Helpers MQTT 3.1.1 (encodage/décodage sécurisés) ---- */
  const encodeur = new TextEncoder();
  const decodeur = new TextDecoder();

  function coderLongueurMqtt(n) {
    const octets = [];
    let reste = Math.max(0, Math.floor(n));
    do {
      let b = reste % 128;
      reste = Math.floor(reste / 128);
      if (reste > 0) b |= 128;
      octets.push(b);
    } while (reste > 0);
    return octets;
  }

  function decoderLongueurMqtt(tampon, offset = 1) {
    let longueur = 0;
    let facteur = 1;
    let i = offset;
    while (i < tampon.length) {
      const octet = tampon[i++];
      longueur += (octet & 127) * facteur;
      if (!(octet & 128)) {
        return { longueur, finEntete: i };
      }
      facteur *= 128;
      if (facteur > 128 * 128 * 128) {
        return null;
      }
    }
    return null;
  }

  function champMqtt(texte) {
    const octets = encodeur.encode(String(texte));
    return [octets.length >> 8, octets.length & 255, ...octets];
  }

  /**
   * Construit un paquet MQTT CONNECT avec Last Will and Testament (LWT).
   */
  function construireConnectMqtt(clientId, topicSalon, lwtPayload, keepAlive = 60) {
    const flags = lwtPayload ? 0x06 : 0x02;
    const entete = [...champMqtt("MQTT"), 4, flags, (keepAlive >> 8) & 255, keepAlive & 255];
    const charge = [...champMqtt(clientId)];
    if (lwtPayload) {
      charge.push(...champMqtt(topicSalon), ...champMqtt(lwtPayload));
    }
    const contenu = [...entete, ...charge];
    return new Uint8Array([0x10, ...coderLongueurMqtt(contenu.length), ...contenu]);
  }

  /**
   * Décode de manière sûre un paquet PUBLISH MQTT (protégé contre troncature).
   */
  function decoderPublishMqtt(contenu) {
    if (!contenu || contenu.length < 2) return null;
    const lenTopic = (contenu[0] << 8) | contenu[1];
    const debutPayload = 2 + lenTopic;
    if (debutPayload > contenu.length) return null;
    const topic = decodeur.decode(new Uint8Array(contenu.slice(0, 2 + lenTopic).slice(2)));
    const payload = decodeur.decode(new Uint8Array(contenu.slice(debutPayload)));
    return { topic, payload };
  }

  const api = {
    THEMES,
    THEMES_VALIDES,
    CONFIG_DEFAUT,
    DUREE_VIE_VOEU_MS,
    nettoyerTexte,
    genererIdUnique,
    preparerVoeu,
    nettoyerSalon,
    validerTheme,
    parserDateValide,
    versDatetimeLocal,
    lireConfigUrl,
    construireQueryUrl,
    decomposerDuree,
    determinerPhase,
    parserTexteRapide,
    echapperIcs,
    genererIcs,
    coderLongueurMqtt,
    decoderLongueurMqtt,
    champMqtt,
    construireConnectMqtt,
    decoderPublishMqtt
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    global.CoreCAR = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
