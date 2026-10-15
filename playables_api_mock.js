/**
 * Universal YouTube Playables API Mock for Local / Offline Gaming
 * 
 * Features:
 * - Auto-approves all rewarded ads (requestRewardedAd -> Promise.resolve(true))
 * - Auto-approves all interstitial ads (requestInterstitialAd -> Promise.resolve(true))
 * - Persists save/load data in localStorage per game
 * - Implements all ytgame.* and YoutubeBridge interfaces
 */
(function() {
  'use strict';

  // Game-specific save key based on path or document title
  var gamePath = window.location.pathname.replace(/^\/|\/index\.html$/g, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  var SAVE_KEY = 'yt_playable_save_' + (gamePath || 'default');

  var audioEnabled = true;
  var audioListeners = [];
  var pauseListeners = [];
  var resumeListeners = [];

  window.ytgame = window.ytgame || {};
  window.ytgame.IN_PLAYABLES_ENV = true;

  window.ytgame.game = {
    firstFrameReady: function() {
      console.log('[PlayablesMock] game.firstFrameReady()');
    },
    gameReady: function() {
      console.log('[PlayablesMock] game.gameReady()');
    },
    saveData: function(data) {
      console.log('[PlayablesMock] game.saveData() length:', data ? data.length : 0);
      try {
        localStorage.setItem(SAVE_KEY, data || '');
      } catch (e) {
        console.warn('[PlayablesMock] saveData localStorage error:', e);
      }
      return Promise.resolve();
    },
    loadData: function() {
      var data = '';
      try {
        data = localStorage.getItem(SAVE_KEY) || '';
      } catch (e) {
        console.warn('[PlayablesMock] loadData localStorage error:', e);
      }
      console.log('[PlayablesMock] game.loadData() ->', data ? data.length + ' chars' : 'empty');
      return Promise.resolve(data);
    }
  };

  window.ytgame.ads = {
    /**
     * AUTO-APPROVE REWARDED ADS
     * Bypasses ads and immediately approves rewards
     */
    requestRewardedAd: function(rewardId) {
      console.log('[PlayablesMock] ★ requestRewardedAd("' + rewardId + '") -> AUTO-APPROVED (true)');
      return Promise.resolve(true);
    },
    /**
     * AUTO-APPROVE INTERSTITIAL ADS
     */
    requestInterstitialAd: function() {
      console.log('[PlayablesMock] ★ requestInterstitialAd() -> AUTO-APPROVED (true)');
      return Promise.resolve(true);
    }
  };

  window.ytgame.engagement = {
    sendScore: function(scoreObj) {
      console.log('[PlayablesMock] engagement.sendScore:', scoreObj);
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
      return navigator.language || 'en';
    }
  };

  window.ytgame.health = {
    logWarning: function(msg) {
      console.warn('[PlayablesMock Warning]', msg);
    }
  };

  // YoutubeBridge fallback
  window.YoutubeBridge = {
    firstFrameReady: function() {
      window.ytgame.game.firstFrameReady();
    },
    gameReady: function() {
      window.ytgame.game.gameReady();
    },
    requestRewardedAd: function(rewardId) {
      return window.ytgame.ads.requestRewardedAd(rewardId);
    },
    requestInterstitialAd: function() {
      return window.ytgame.ads.requestInterstitialAd();
    },
    saveData: function(data) {
      return window.ytgame.game.saveData(data);
    },
    loadData: function() {
      return window.ytgame.game.loadData();
    },
    sendScore: function(score) {
      return window.ytgame.engagement.sendScore({ value: Math.max(0, Math.floor(score || 0)) });
    }
  };

  window.__YOUTUBE_PLAYABLES__ = true;
  window.getLocationHash = function() { return window.location.hash; };
  window.getCurrentSdkUrl = function() { return null; };
  window.loadYTGame = function() {};
  window.enableSendingResourceLoadedEvents = false;

  console.log('[PlayablesMock] Initialized successfully. Ad bypass active.');
})();
