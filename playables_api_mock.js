/**
 * Universal Multi-Engine Playables & H5 Game Runtime Mock
 * Compatible with: YouTube Playables, GameSnacks, Poki, CrazyGames & Unity WebGL
 * 
 * Features:
 * - 100% Ad Bypass: Auto-approves rewarded & interstitial ads instantly with success callbacks
 * - Isolated persistent save/load in localStorage per game
 * - AudioContext auto-unlocker on user interaction
 * - Global error shield to prevent third-party analytics telemetry from breaking games
 */
(function() {
  'use strict';

  var gamePath = window.location.pathname.replace(/^\/|\/index\.html$/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  var SAVE_KEY = 'yt_playable_save_' + (gamePath || 'default');

  var audioEnabled = true;
  var audioListeners = [];
  var pauseListeners = [];
  var resumeListeners = [];

  function dismissLingeringLogos() {
    try {
      // If Playgama or any bridge loading screen is still covering the screen, dismiss it safely
      var splashOverlays = document.querySelectorAll('.fullscreen, .playgama-loading, #bridge-loading, [id^="bridge-loading"]');
      for (var i = 0; i < splashOverlays.length; i++) {
        var el = splashOverlays[i];
        if (el && el.id !== 'canvas' && el.tagName !== 'CANVAS') {
          el.style.transition = 'opacity 0.4s ease';
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          (function(elem) {
            setTimeout(function() {
              if (elem && elem.parentNode) elem.parentNode.removeChild(elem);
            }, 450);
          })(el);
        }
      }
    } catch(e) {}
  }

  // Auto safety watch: Clear stuck splash overlays once Unity canvas is ready
  setTimeout(function() {
    dismissLingeringLogos();
  }, 5000);

  // ============================================================
  // 1. YOUTUBE PLAYABLES SDK (ytgame)
  // ============================================================
  window.ytgame = window.ytgame || {};
  window.ytgame.IN_PLAYABLES_ENV = true;

  window.ytgame.game = {
    firstFrameReady: function() {
      console.log('[PlayablesMock] ytgame.game.firstFrameReady()');
      dismissLingeringLogos();
    },
    gameReady: function() {
      console.log('[PlayablesMock] ytgame.game.gameReady()');
      dismissLingeringLogos();
    },
    saveData: function(data) {
      try {
        localStorage.setItem(SAVE_KEY, typeof data === 'string' ? data : JSON.stringify(data));
      } catch (e) {
        console.warn('[PlayablesMock] saveData error:', e);
      }
      return Promise.resolve();
    },
    loadData: function() {
      var data = '';
      try {
        data = localStorage.getItem(SAVE_KEY) || '';
      } catch (e) {
        console.warn('[PlayablesMock] loadData error:', e);
      }
      return Promise.resolve(data);
    }
  };

  window.ytgame.ads = {
    requestRewardedAd: function(rewardId) {
      console.log('[PlayablesMock] ★ Rewarded Ad AUTO-APPROVED:', rewardId);
      return Promise.resolve(true);
    },
    requestInterstitialAd: function() {
      console.log('[PlayablesMock] ★ Interstitial Ad AUTO-APPROVED');
      return Promise.resolve(true);
    }
  };

  window.ytgame.engagement = {
    sendScore: function(scoreObj) {
      console.log('[PlayablesMock] Score recorded:', scoreObj);
      return Promise.resolve();
    }
  };

  window.ytgame.system = {
    isAudioEnabled: function() {
      return audioEnabled;
    },
    onAudioEnabledChange: function(callback) {
      if (typeof callback === 'function') audioListeners.push(callback);
    },
    onPause: function(callback) {
      if (typeof callback === 'function') pauseListeners.push(callback);
    },
    onResume: function(callback) {
      if (typeof callback === 'function') resumeListeners.push(callback);
    },
    getLanguage: function() {
      var lang = (navigator.language || 'en').slice(0, 2);
      var p = Promise.resolve(lang);
      p.toString = function() { return lang; };
      p.valueOf = function() { return lang; };
      if (typeof Symbol !== 'undefined' && Symbol.toPrimitive) {
        p[Symbol.toPrimitive] = function() { return lang; };
      }
      return p;
    }
  };

  window.ytgame.health = {
    logWarning: function(msg) {
      console.warn('[PlayablesMock Health]', msg);
    }
  };

  // YoutubeBridge fallback
  window.YoutubeBridge = {
    firstFrameReady: function() { window.ytgame.game.firstFrameReady(); },
    gameReady: function() { window.ytgame.game.gameReady(); },
    requestRewardedAd: function(rewardId) { return window.ytgame.ads.requestRewardedAd(rewardId); },
    requestInterstitialAd: function() { return window.ytgame.ads.requestInterstitialAd(); },
    saveData: function(data) { return window.ytgame.game.saveData(data); },
    loadData: function() { return window.ytgame.game.loadData(); },
    sendScore: function(score) { return window.ytgame.engagement.sendScore({ value: Math.max(0, Math.floor(score || 0)) }); }
  };

  // ============================================================
  // 2. GAMESNACKS SDK (window.GAMESNACKS)
  // ============================================================
  var gamesnacksStorage = {
    getItem: function(key) {
      try { return localStorage.getItem('gs_' + gamePath + '_' + key); } catch(e) { return null; }
    },
    setItem: function(key, val) {
      try { localStorage.setItem('gs_' + gamePath + '_' + key, val); } catch(e) {}
    },
    removeItem: function(key) {
      try { localStorage.removeItem('gs_' + gamePath + '_' + key); } catch(e) {}
    }
  };

  window.GAMESNACKS = {
    gameReady: function() {
      console.log('[PlayablesMock] GAMESNACKS.gameReady()');
    },
    gameOver: function() {
      console.log('[PlayablesMock] GAMESNACKS.gameOver()');
    },
    score: function(val) {
      console.log('[PlayablesMock] GAMESNACKS.score:', val);
    },
    sendScore: function(val) {
      console.log('[PlayablesMock] GAMESNACKS.sendScore:', val);
    },
    isAudioEnabled: function() {
      return audioEnabled;
    },
    onAudioVolumeChange: function(cb) {
      if (typeof cb === 'function') audioListeners.push(cb);
    },
    onPause: function(cb) {
      if (typeof cb === 'function') pauseListeners.push(cb);
    },
    onResume: function(cb) {
      if (typeof cb === 'function') resumeListeners.push(cb);
    },
    rewardedAd: function(options) {
      console.log('[PlayablesMock] ★ GameSnacks Rewarded Ad AUTO-APPROVED');
      if (options && typeof options.beforeAd === 'function') options.beforeAd();
      setTimeout(function() {
        if (options && typeof options.adViewed === 'function') options.adViewed();
        if (options && typeof options.afterAd === 'function') options.afterAd();
      }, 50);
    },
    interstitialAd: function(options) {
      console.log('[PlayablesMock] ★ GameSnacks Interstitial Ad AUTO-APPROVED');
      if (options && typeof options.beforeAd === 'function') options.beforeAd();
      setTimeout(function() {
        if (options && typeof options.adDismissed === 'function') options.adDismissed();
        if (options && typeof options.afterAd === 'function') options.afterAd();
      }, 50);
    },
    subscribe: function(event, callback) {
      console.log('[PlayablesMock] GAMESNACKS.subscribe:', event);
    },
    storage: gamesnacksStorage
  };
  window.gamesnacks = window.GAMESNACKS;

  // ============================================================
  // 3. POKI & CRAZYGAMES & FBINSTANT COMPATIBILITY
  // ============================================================
  window.PokiSDK = {
    init: function() { return Promise.resolve(); },
    gameLoadingStart: function() {},
    gameLoadingFinished: function() {},
    gameplayStart: function() {},
    gameplayStop: function() {},
    commercialBreak: function() { return Promise.resolve(); },
    rewardedBreak: function() { return Promise.resolve(true); },
    setDebug: function() {}
  };

  window.CrazyGames = {
    SDK: {
      game: {
        gameplayStart: function() {},
        gameplayStop: function() {},
        happytime: function() {},
        loadingStart: function() {},
        loadingStop: function() {}
      },
      ad: {
        requestAd: function(type, callbacks) {
          if (callbacks && typeof callbacks.adStarted === 'function') callbacks.adStarted();
          setTimeout(function() {
            if (callbacks && typeof callbacks.adFinished === 'function') callbacks.adFinished();
          }, 50);
        }
      },
      user: {
        isUserAccountAvailable: false,
        getUser: function() { return Promise.resolve(null); }
      }
    }
  };

  // ============================================================
  // 4. AUTOPLAY & AUDIOCONTEXT UNLOCKER
  // ============================================================
  function unlockAudio() {
    var AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      if (!window.__activeAudioCtx) {
        try { window.__activeAudioCtx = new AudioContext(); } catch(e) {}
      }
      if (window.__activeAudioCtx && window.__activeAudioCtx.state === 'suspended') {
        window.__activeAudioCtx.resume().catch(function() {});
      }
    }
  }
  ['click', 'touchstart', 'keydown'].forEach(function(evt) {
    window.addEventListener(evt, unlockAudio, { once: true, passive: true });
  });

  // ============================================================
  // 5. GLOBAL FALLBACKS & ENVIRONMENT IDENTIFIERS
  // ============================================================
  window.__YOUTUBE_PLAYABLES__ = true;
  window.getLocationHash = function() { return window.location.hash; };
  window.getCurrentSdkUrl = function() { return null; };
  window.loadYTGame = function() {};
  window.enableSendingResourceLoadedEvents = false;

  console.log('[PlayablesMock] Multi-Engine Runtime & Ad Bypass Active for: ' + (gamePath || 'current game'));
})();
