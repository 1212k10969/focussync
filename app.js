/* FocusSync PWA - Random Micro-Break Timer, Categorized Personal Voice Library, No-Repeat Random Pools, iOS Lock-Screen Audio Keepalive, & GitHub Gist Cloud Sync */
(() => {
  'use strict';

  // ==============================
  // Wire values shared with Mac FocusSync
  // ==============================
  const STORAGE_SETTINGS = 'focussync.settings.v1';
  const STORAGE_SESSIONS = 'focussync.sessions.v1';
  const STORAGE_SYNC = 'focussync.sync.v1';
  const STORAGE_VOICE_META = 'focussync.voices.v1';

  const MAX_VOICE_SYNC_BYTES = 700 * 1024;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 98; // r=98 -> 615.752

  const RANDOM_ALL_VALUE = 'random:all';
  const RANDOM_CUSTOM_VALUE = 'random:custom';

  const VOICE_CATEGORIES = [
    { id: 'start',     label: '⚡ 開始專注', short: '⚡開始' },
    { id: 'micro',     label: '🌿 小休息',   short: '🌿小休' },
    { id: 'micro_end', label: '🔔 小休結束', short: '🔔休完' },
    { id: 'long',      label: '☕ 大休息',   short: '☕大休' },
    { id: 'other',     label: '📁 其他',     short: '📁其他' }
  ];

  const BUILTIN_SOUNDS = [
    { id: '无', label: '無', url: null },
    { id: 'Ding', label: '點擊 (Ding)', url: './sounds/Ding.mp3' },
    { id: 'Ba', label: '輕提 (Ba)', url: './sounds/Ba.mp3' },
    { id: 'BellRing', label: '清鈴 (BellRing)', url: './sounds/BellRing.mp3' },
    { id: 'Piano', label: '鋼琴 (Piano)', url: './sounds/Piano.mp3' },
    { id: 'Deng', label: '短鳴 (Deng)', url: './sounds/Deng.wav' },
    { id: 'Livechat', label: '完成 (Livechat)', url: './sounds/Livechat.mp3' },
    { id: 'DingEnd', label: '連擊 (DingEnd)', url: './sounds/DingEnd.MP3' },
    { id: 'KeTingEnd', label: '鐘聲 (KeTingEnd)', url: './sounds/KeTingEnd.MP3' },
    { id: 'BellNotification', label: '鈴聲 (BellNotification)', url: './sounds/BellNotification.mp3' },
    { id: 'Notification', label: '通知 (Notification)', url: './sounds/Notification.mp3' },
    { id: 'Notification2', label: '清新 (Notification2)', url: './sounds/Notification2.mp3' },
    { id: 'Notification3', label: '廣播 (Notification3)', url: './sounds/Notification3.mp3' },
    { id: 'Rock', label: '搖滾 (Rock)', url: './sounds/Rock.mp3' }
  ];

  const SOUND_EVENTS = [
    { key: 'focusStart', title: '專注開始', desc: '按下開始專注時播放', defaultSound: 'Ding' },
    { key: 'microBreakStart', title: '微休息開始', desc: '隨機響起提醒閉眼', defaultSound: 'Ding' },
    { key: 'microBreakEnd', title: '微休息結束', desc: '微休息結束後提醒回到專注', defaultSound: 'Ba' },
    { key: 'focusEnd', title: '專注結束', desc: '結束專注時播放', defaultSound: 'BellRing' },
    { key: 'breakEnd', title: '休息結束', desc: '準備開始下一輪', defaultSound: 'Piano' }
  ];

  const BUILTIN_MODES = [
    {
      id: 'random_default',
      name: '隨機提示音（預設）',
      workMinutes: 90,
      breakMinutes: 20,
      stopwatchMode: false,
      promptEnabled: true,
      minInterval: 3,
      maxInterval: 5,
      microBreakSeconds: 10,
      promptAlgorithm: 'adaptive',
      builtin: true
    },
    {
      id: 'pomodoro',
      name: '傳統番茄鐘法',
      workMinutes: 25,
      breakMinutes: 5,
      stopwatchMode: false,
      promptEnabled: false,
      minInterval: 3,
      maxInterval: 5,
      microBreakSeconds: 10,
      promptAlgorithm: 'adaptive',
      builtin: true
    },
    {
      id: 'anti_distract',
      name: '防走神模式',
      workMinutes: 50,
      breakMinutes: 10,
      stopwatchMode: false,
      promptEnabled: true,
      minInterval: 1,
      maxInterval: 3,
      microBreakSeconds: 8,
      promptAlgorithm: 'classic',
      builtin: true
    },
    {
      id: 'flow_stopwatch',
      name: '心流正計時模式',
      workMinutes: 90,
      breakMinutes: 20,
      stopwatchMode: true,
      promptEnabled: true,
      minInterval: 3,
      maxInterval: 5,
      microBreakSeconds: 10,
      promptAlgorithm: 'adaptive',
      builtin: true
    }
  ];

  // ==============================
  // IndexedDB for Personal Voice Library Blobs
  // ==============================
  const VoiceDB = {
    dbPromise: null,
    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open('FocusSyncAudioDB', 2);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('voices')) {
            db.createObjectStore('voices', { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this.dbPromise;
    },
    async put(id, blob) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('voices', 'readwrite');
        tx.objectStore('voices').put({ id, blob, savedAt: Date.now() });
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || Error('本機語音庫儲存中斷'));
      });
    },
    async get(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('voices', 'readonly');
        const req = tx.objectStore('voices').get(id);
        req.onsuccess = () => resolve(req.result ? req.result.blob : null);
        req.onerror = () => reject(req.error);
      });
    },
    async getMany(ids) {
      if (!ids.length) return [];
      const db = await this.open();
      // All lookups share a single read-only transaction, including on mobile Safari.
      return new Promise((resolve,reject)=>{
        const tx = db.transaction('voices','readonly');
        const store = tx.objectStore('voices');
        const rows = [];
        for (const id of ids) {
          const req = store.get(id);
          req.onsuccess = () => { if (req.result) rows.push(req.result); };
        }
        tx.oncomplete = () => resolve(rows);
        tx.onabort = () => reject(tx.error || Error('本機語音庫讀取中斷'));
      });
    },
    async getAll() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('voices', 'readonly');
        const req = tx.objectStore('voices').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },
    async delete(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('voices', 'readwrite');
        tx.objectStore('voices').delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || Error('本機語音庫儲存中斷'));
      });
    }
  };

  // ==============================
  // Base64 & Audio Helpers
  // ==============================
  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToBlob(b64, mime) {
    const clean = (b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime || 'audio/mp4' });
  }

  function formatBytes(size) {
    if (!size) return '0 KB';
    if (size >= 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(size / 1024))} KB`;
  }

  function guessExtAndMime(file) {
    const ext = (file.name.split('.').pop() || 'm4a').toLowerCase();
    const map = {
      m4a: 'audio/mp4',
      mp4: 'audio/mp4',
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      aiff: 'audio/aiff',
      aif: 'audio/aiff',
      ogg: 'audio/ogg'
    };
    return { ext, mime: file.type || map[ext] || 'audio/mp4' };
  }

  function getCategoryInfo(catId) {
    return VOICE_CATEGORIES.find((c) => c.id === catId) || VOICE_CATEGORIES[VOICE_CATEGORIES.length - 1];
  }

  // ==============================
  // Procedural WAV Generator (for iOS Lock-Screen Keepalive)
  // ==============================
  function createKeepaliveWavBlob(mode) {
    const sampleRate = 22050;
    const durationSec = 10;
    const numSamples = sampleRate * durationSec;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    let lastOut = 0;
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < numSamples; i++) {
      let sample = 0;
      const white = Math.random() * 2 - 1;

      if (mode === 'quiet') {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        sample = lastOut * 0.004;
      } else if (mode === 'brown') {
        lastOut = (lastOut + 0.025 * white) / 1.025;
        sample = Math.max(-0.9, Math.min(0.9, lastOut * 0.35));
      } else if (mode === 'rain') {
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        sample = Math.max(-0.9, Math.min(0.9, (b0 + b1 + b2 + white * 0.015) * 0.14));
      }

      const fadeSamples = Math.floor(sampleRate * 0.1);
      if (i < fadeSamples) sample *= i / fadeSamples;
      else if (i > numSamples - fadeSamples) sample *= (numSamples - i) / fadeSamples;

      view.setInt16(44 + i * 2, Math.floor(sample * 32767), true);
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  function detectDefaultDeviceName() {
    const ua = navigator.userAgent || '';
    if (/iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
      return 'iPad';
    }
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/Macintosh/i.test(ua)) return 'Mac Web';
    return 'Mobile Web';
  }

  function generateUUID() {
    if (crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().toLowerCase();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // ==============================
  // State
  // ==============================
  const defaultSettings = {
    autoRest: true,
    voiceVolume: 1,
    workMinutes: 90,
    breakMinutes: 20,
    stopwatchMode: false,
    activeModeId: 'random_default',
    customModes: [],
    promptEnabled: true,
    minInterval: 3,
    maxInterval: 5,
    promptAlgorithm: 'adaptive', // 'adaptive' (新專注算法) | 'classic' (真隨機算法)
    voiceSortOrder: 'name_asc',  // 'name_asc' | 'name_desc' | 'newest' | 'oldest'
    microBreakSeconds: 10,
    blackoutEnabled: true,
    keepaliveEnabled: true,
    ambientType: 'quiet',
    wakeLockEnabled: false,
    theme: 'auto',
    sounds: {
      focusStart: 'Ding',
      microBreakStart: 'Ding',
      microBreakEnd: 'Ba',
      focusEnd: 'BellRing',
      breakEnd: 'Piano'
    },
    customPools: {},
    selectionsUpdatedAt: '1970-01-01T00:00:00Z'
  };

  const defaultSync = {
    enabled: false,
    token: '',
    gistId: '',
    deviceName: detectDefaultDeviceName(),
    lastSyncAt: null
  };

  const defaultVoiceMeta = {
    voices: [],
    deletedIds: []
  };

  let settings = loadJSON(STORAGE_SETTINGS, defaultSettings);
  settings.sounds = Object.assign({}, defaultSettings.sounds, settings.sounds || {});
  settings.customPools = settings.customPools || {};
  settings.customModes = Array.isArray(settings.customModes) ? settings.customModes : [];
  settings.stopwatchMode = Boolean(settings.stopwatchMode);
  for (const ev of SOUND_EVENTS) {
    if (settings.sounds[ev.key] === 'none') settings.sounds[ev.key] = '无';
  }
  let syncConfig = loadJSON(STORAGE_SYNC, defaultSync);
  let sessions = loadJSON(STORAGE_SESSIONS, []);
  let voiceMeta = loadJSON(STORAGE_VOICE_META, defaultVoiceMeta);


  const C = window.FocusCore;
  const STORAGE_CLOCK = 'focussync.clock.v2';
  const voiceObjectUrls = Object.create(null);
  const statsState = {period:'day',unit:'time',currentDate:new Date()};
  let timerState = loadJSON(STORAGE_CLOCK,C.blank());
  let keepaliveObjectUrl = null, keepaliveCurrentMode = null, wakeLockSentinel = null;
  let tickHandle, previewEnd = 0, syncTimer, syncing = false, queued = false;
  let dirtySelection = false, syncingLast = 0, visibleRows = 25;
  const mergeSessions = C.mergeSessions;

  const $ = (id) => document.getElementById(id);
  const keepaliveAudio = $('keepalive-audio');
  const chimeAudio = $('chime-audio');

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      const parsed = JSON.parse(raw);
      return Array.isArray(fallback) ? (Array.isArray(parsed) ? parsed : []) : Object.assign(structuredClone(fallback), parsed);
    } catch {
      return structuredClone(fallback);
    }
  }


  function markSoundSlotUpdated(key) {
    settings.slotUpdatedAt ||= {};
    for (const ev of SOUND_EVENTS) settings.slotUpdatedAt[ev.key] ||= settings.selectionsUpdatedAt;
    const stamp = new Date(Math.max(Date.now(),(Date.parse(settings.slotUpdatedAt[key]) || 0)+1)).toISOString();
    settings.slotUpdatedAt[key] = stamp;
    settings.selectionsUpdatedAt = Object.values(settings.slotUpdatedAt)
      .reduce((a,b)=>Date.parse(b)>Date.parse(a)?b:a,stamp);
    dirtySelection = true;
  }
  function saveSettings() {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
    if (dirtySelection) { dirtySelection = false; enqueueSync(); }
  }
  function saveSyncConfig() { localStorage.setItem(STORAGE_SYNC,JSON.stringify(syncConfig)); }
  function saveSessions(list,queue = true) {
    const disk = JSON.parse(localStorage.getItem(STORAGE_SESSIONS) || '[]');
    const merged = C.mergeSessions(list,disk);
    localStorage.setItem(STORAGE_SESSIONS, JSON.stringify(merged));
    sessions = merged;
    if (queue) enqueueSync();
  }
  function saveVoiceMeta(queue = true) {
    localStorage.setItem(STORAGE_VOICE_META,JSON.stringify(voiceMeta));
    if (queue) enqueueSync();
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }


  const { initVoiceLibrary, renderSoundSettings, playEventSound, unlockAudioElements, stopChime } =
    window.createFocusVoices({ $, VoiceDB, chimeAudio, voiceObjectUrls, VOICE_CATEGORIES, SOUND_EVENTS,
      BUILTIN_SOUNDS, RANDOM_ALL_VALUE, RANDOM_CUSTOM_VALUE, MAX_VOICE_SYNC_BYTES, settings, voiceMeta,
      saveSettings, saveVoiceMeta, markSoundSlotUpdated, formatBytes, guessExtAndMime,
      getCategoryInfo, generateUUID, escapeHtml, showToast });

  function prepareKeepaliveBlob() {
    if (keepaliveObjectUrl && keepaliveCurrentMode === settings.ambientType) {
      return keepaliveObjectUrl;
    }
    if (keepaliveObjectUrl) URL.revokeObjectURL(keepaliveObjectUrl);
    const blob = createKeepaliveWavBlob(settings.ambientType);
    keepaliveObjectUrl = URL.createObjectURL(blob);
    keepaliveCurrentMode = settings.ambientType;
    keepaliveAudio.src = keepaliveObjectUrl;
    return keepaliveObjectUrl;
  }

  function startKeepalive() {
    if (!settings.keepaliveEnabled) {
      updateKeepaliveBadge('已關閉', false);
      return;
    }
    prepareKeepaliveBlob();
    try { keepaliveAudio.volume = settings.ambientType === 'quiet' ? 0.25 : 0.65; } catch {}
    keepaliveAudio.play()
      .then(() => {
        updateKeepaliveBadge('背景音軌播放中', true);
        updateMediaSession();
      })
      .catch(() => {
        updateKeepaliveBadge('請點擊開始授權音訊', false);
      });
  }

  function stopKeepalive() {
    try {
      keepaliveAudio.pause();
      keepaliveAudio.currentTime = 0;
    } catch {}
    updateKeepaliveBadge('背景音軌待命', false);
  }

  function updateKeepaliveBadge(text, active) {
    const badge = $('badge-keepalive');
    badge.textContent = text;
    badge.classList.toggle('active', Boolean(active));
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const title = timerState.microEnd
        ? `微休息中 · 閉眼放鬆 ${settings.microBreakSeconds} 秒`
        : (!timerState.rest
            ? (settings.stopwatchMode ? 'FocusSync 正計時專注中' : 'FocusSync 專注中')
            : 'FocusSync 長休息中');
      const artist = !timerState.rest
        ? (settings.promptEnabled ? `隨機提示音每 ${settings.minInterval}–${settings.maxInterval} 分觸發` : '純專注計時（無中途提示音）')
        : '休息中';

      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album: 'FocusSync',
        artwork: [{ src: './icon-512.png', sizes: '512x512', type: 'image/png' }]
      });
      navigator.mediaSession.playbackState = C.running(timerState) ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => {
        if (!C.running(timerState)) startTimer();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (C.running(timerState)) pauseTimer();
      });
    } catch {}
  }

  async function requestWakeLockIfNeeded() {
    if (wakeLockSentinel && !wakeLockSentinel.released) return;
    if (!settings.wakeLockEnabled || !('wakeLock' in navigator)) return;
    try {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
    } catch {}
  }

  function releaseWakeLock() {
    if (wakeLockSentinel) {
      wakeLockSentinel.release().catch(() => {});
      wakeLockSentinel = null;
    }
  }

  // ==============================
  // Focus Mode Presets (隨機提示音 / 傳統番茄鐘法 / 防走神 / 心流正計時 / 自訂)
  // ==============================
  function getAllModes() {
    return [...BUILTIN_MODES, ...(settings.customModes || [])];
  }

  function modeSubtitle(m) {
    const timePart = m.stopwatchMode
      ? `正計時 00:00 起 · 休 ${m.breakMinutes} 分`
      : `${m.workMinutes} 分專注 / ${m.breakMinutes} 分休息`;
    const microPart = m.promptEnabled
      ? `${m.promptAlgorithm === 'adaptive' ? '新專注算法' : '真隨機'} ${m.minInterval}–${m.maxInterval} 分`
      : '關閉隨機提醒';
    return `${timePart} · ${microPart}`;
  }

  function applyModePreset(modeId) {
    const mode = getAllModes().find((m) => m.id === modeId);
    if (!mode) return;
    if (C.current(timerState)) {
      renderModePresets();
      return showToast('請先結束目前的計時，再切換模式');
    }
    settings.activeModeId = mode.id;
    settings.workMinutes = mode.workMinutes;
    settings.breakMinutes = mode.breakMinutes;
    settings.stopwatchMode = Boolean(mode.stopwatchMode);
    settings.promptEnabled = Boolean(mode.promptEnabled);
    settings.minInterval = mode.minInterval;
    settings.maxInterval = mode.maxInterval;
    settings.microBreakSeconds = mode.microBreakSeconds;
    settings.promptAlgorithm = mode.promptAlgorithm || 'adaptive';
    saveSettings();
    hydrateSettingsUI();
    renderTimer();
    showToast(`🎯 已切換為「${mode.name}」`);
  }

  function saveCurrentAsCustomMode(rawName) {
    const name = (rawName || '').trim();
    if (!name) {
      showToast('請輸入自訂模式名稱');
      return false;
    }
    const preset = {
      id: 'custom_' + generateUUID().replace(/-/g, '').slice(0, 8),
      name,
      workMinutes: settings.workMinutes,
      breakMinutes: settings.breakMinutes,
      stopwatchMode: Boolean(settings.stopwatchMode),
      promptEnabled: Boolean(settings.promptEnabled),
      minInterval: settings.minInterval,
      maxInterval: settings.maxInterval,
      microBreakSeconds: settings.microBreakSeconds,
      promptAlgorithm: settings.promptAlgorithm || 'adaptive',
      builtin: false
    };
    settings.customModes.push(preset);
    settings.activeModeId = preset.id;
    saveSettings();
    renderModePresets();
    showToast(`✅ 已儲存自訂模式「${name}」`);
    return true;
  }

  function deleteCustomMode(id) {
    settings.customModes = (settings.customModes || []).filter((m) => m.id !== id);
    if (settings.activeModeId === id) {
      settings.activeModeId = '';
    }
    saveSettings();
    renderModePresets();
    showToast('已刪除自訂模式');
  }

  function markManualParameterEdit() {
    if (settings.activeModeId) {
      settings.activeModeId = '';
      saveSettings();
      renderModePresets();
    }
  }

  function renderModePresets() {
    const allModes = getAllModes();

    // 1. Update quick dropdown on Timer page
    const qSel = $('quick-mode-select');
    if (qSel) {
      const hasActive = allModes.some((m) => m.id === settings.activeModeId);
      qSel.innerHTML =
        allModes
          .map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === settings.activeModeId ? 'selected' : ''}>${escapeHtml(m.name)}</option>`)
          .join('') +
        (!hasActive ? `<option value="" selected>自訂參數</option>` : '');
    }

    // 2. Render iOS-style 模式選擇 list on Settings page
    const card = $('mode-presets-card');
    if (!card) return;
    card.innerHTML = `
      <div class="mode-list">
        ${allModes
          .map((m) => {
            const isActive = m.id === settings.activeModeId;
            return `
              <div class="mode-item ${isActive ? 'active' : ''}" data-apply-mode="${escapeHtml(m.id)}">
                <div class="mode-item-main">
                  <div class="mode-item-title">${escapeHtml(m.name)}</div>
                  <div class="mode-item-sub">${escapeHtml(modeSubtitle(m))}</div>
                </div>
                <div class="mode-item-right">
                  ${isActive ? '<span class="mode-check">✓</span>' : ''}
                  ${!m.builtin ? `<button class="btn btn-danger btn-sm" data-del-mode="${escapeHtml(m.id)}" type="button" style="padding:4px 8px;">✕</button>` : ''}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
      <div class="mode-add-row">
        <input id="new-mode-name" type="text" placeholder="輸入名稱，儲存目前參數為新模式…" maxlength="24" />
        <button id="btn-save-mode" class="btn btn-primary btn-sm" type="button">＋ 新增模式</button>
      </div>
    `;

    card.querySelectorAll('[data-apply-mode]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-del-mode]')) return;
        applyModePreset(row.getAttribute('data-apply-mode'));
      });
    });

    card.querySelectorAll('[data-del-mode]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteCustomMode(btn.getAttribute('data-del-mode'));
      });
    });

    const inputEl = card.querySelector('#new-mode-name');
    const saveBtn = card.querySelector('#btn-save-mode');
    const doSave = () => {
      if (saveCurrentAsCustomMode(inputEl.value)) {
        inputEl.value = '';
      }
    };
    saveBtn.addEventListener('click', doSave);
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doSave();
    });
  }

  const localTime = ms => new Date(ms).toTimeString().slice(0,5);
  const dateKey = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
  const localInput = ms => dateKey(new Date(ms)) + 'T' + localTime(ms);
  const configuredGoal = () => settings.stopwatchMode ? null : settings.workMinutes * 60;
  const deviceName = () => syncConfig.deviceName || detectDefaultDeviceName();

  function schedulePrompt(t,now) {
    t.next = null;
    if (!settings.promptEnabled || t.rest || !C.running(t) || t.microEnd) return;
    const progress = C.elapsed(t.work,now)/(t.work.goal || 5400);
    const candidate = now + 1000*C.interval(settings,progress);
    if (candidate + settings.microBreakSeconds*1000 + 5000 < (C.deadline(t.work) ?? Infinity)) t.next = candidate;
  }

  function refreshPrompt() {
    if (!settings.promptEnabled && timerState.microEnd) { timerState.microEnd = null; stopChime(); }
    schedulePrompt(timerState,Date.now());
    saveClock(timerState);
    renderTimer();
  }

  function saveClock(t) {
    localStorage.setItem(STORAGE_CLOCK,JSON.stringify(t));
    timerState = t;
  }

  function run(action,options = {}) {
    const now = Date.now();
    const result = C.step(timerState,action,now,{
      id:generateUUID,device:deviceName(),workGoal:configuredGoal(),
      autoRest: settings.autoRest ? settings.breakMinutes*60 : null,
      purpose:$('purpose').value.trim(),...options
    });
    const t = result.state;
    if (!t.next || action === 'adjust') schedulePrompt(t,now);
    try {
      if (result.records.length) saveSessions(result.records);
      saveClock(t);
    } catch {
      showToast('本機空間不足或紀錄異常，未完成儲存。請先匯出備份。');
      clearInterval(tickHandle);
      return;
    }
    previewEnd = 0;
    if (action !== 'adjust') stopChime();
    if (result.event && now-result.eventAt < 15000) playEventSound(result.event);
    if (!C.current(t)) $('purpose').value = '';
    if (result.event === 'breakEnd' && t.work) showToast('休息結束，準備好再繼續專注');
    else if (action === 'finish' || result.event === 'focusEnd' || result.event === 'breakEnd')
      showToast(result.records.length || result.event ? '已儲存計時紀錄' : '未滿 1 秒，沒有新增紀錄');
    if (result.records.length && $('page-stats').classList.contains('active')) renderStats();
    resumeRuntime();
  }

  function resumeRuntime() {
    clearInterval(tickHandle);
    if (C.running(timerState)) {
      tickHandle = setInterval(onTick,400);
      if (keepaliveAudio.paused) startKeepalive();
      requestWakeLockIfNeeded();
    } else {
      stopKeepalive();
      releaseWakeLock();
      if (previewEnd) tickHandle = setInterval(onTick,300);
    }
    updateMediaSession();
    renderTimer();
  }

  function startTimer() {
    if (C.running(timerState)) return;
    unlockAudioElements();
    run('start');
  }
  function pauseTimer() { if (C.running(timerState)) run('pause'); }

  function endMicroBreak(play = false) {
    if (!timerState.microEnd && !previewEnd) return;
    const preview = !!previewEnd;
    previewEnd = 0;
    if (!preview) {
      timerState.microEnd = null;
      schedulePrompt(timerState,Date.now());
      saveClock(timerState);
    }
    if (play) playEventSound('microBreakEnd',preview);
    else stopChime();
    if (!C.running(timerState)) clearInterval(tickHandle);
    updateMediaSession();
    renderTimer();
  }

  let lastTick = '';
  function onTick() {
    const now = Date.now(), t = timerState;
    if (C.running(t) && now >= (C.deadline(C.current(t)) ?? Infinity)) {
      run('expire');
      return;
    }
    const end = t.microEnd || previewEnd;
    if (end && now >= end) return endMicroBreak(now-end<5000);
    // Both timeupdate and the UI ticker can fire several times in one second.
    // Always handle deadlines above, but avoid rebuilding unchanged UI.
    const tickKey = [C.current(t)?.id,C.elapsed(C.current(t),now),end && Math.ceil((end-now)/1000),
      Math.floor(now/60000)].join('/');
    if (tickKey===lastTick && !(t.next && now>=t.next)) return;
    lastTick = tickKey;
    if (previewEnd) { renderTimer(); return; }
    if (t.next && now >= t.next) {
      // A resumed background tab skips missed cues instead of playing a backlog.
      if (now-t.next < 5000 && C.running(t) && !t.rest && settings.promptEnabled) {
        t.microEnd = now + settings.microBreakSeconds*1000;
        t.next = null;
        playEventSound('microBreakStart');
        if (navigator.vibrate) navigator.vibrate([120,60,120]);
        updateMediaSession();
      } else schedulePrompt(t,now);
      saveClock(t);
    }
    renderTimer();
  }

  let todayCache;
  function renderTimer() {
    const now = Date.now(), t = timerState, p = C.current(t), running = C.running(t);
    const goal = p ? p.goal : configuredGoal(), seconds = C.elapsed(p,now);
    const up = goal == null, rest = !!t.rest;
    const end = t.microEnd || previewEnd;
    const left = Math.max(0,Math.ceil((end-now)/1000));
    $('time-display').textContent = C.clock(up ? seconds : goal-seconds);
    $('time-display').classList.toggle('hours', $('time-display').textContent.length > 5);
    const kind = rest ? '休息' : '專注';
    $('state-label').textContent = end ? '微休息 · '+left+' 秒' :
      (running ? kind+'中' : p ? kind+'已暫停' : '準備專注');
    $('micro-overlay').classList.toggle('show',!!(end && settings.blackoutEnabled));
    $('micro-countdown').textContent = String(left);
    const range = $('time-range');
    const finish = C.deadline(p) ?? now+(goal-seconds)*1000;
    const nextDay = dateKey(new Date(now)) !== dateKey(new Date(finish));
    range.textContent = up ? (running ? localTime(p.anchor)+' 起' : '不限時間') :
      (running ? '預計 ' : localTime(now)+' → ')+(nextDay?'明天 ':'')+localTime(finish)+(running?' 結束':'');
    range.disabled = up || !!p;
    const ring = $('ring-progress');
    const ratio = up ? (seconds % 3600)/3600 : (goal-seconds)/goal;
    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE*(1-ratio));
    ring.classList.toggle('break-mode',rest);
    ring.classList.toggle('micro-mode',!!end);
    $('page-timer').classList.toggle('resting',rest);
    $('purpose').disabled = !!p;
    if (p && $('purpose').value!==t.purpose) $('purpose').value = t.purpose;
    $('quick-mode-select').disabled = !!p;
    $('set-stopwatch').disabled = !!p;
    for (const [key,active] of [['mode-work',!rest&&!up],['mode-up',!rest&&up],['mode-break',rest]]) {
      $(key).classList.toggle('active',active);
      $(key).setAttribute('aria-pressed',String(active));
      $(key).disabled = !!p && (key!=='mode-break' || rest);
    }
    $('duration-row').hidden = up;
    $('edit-duration').hidden = !!p;
    $('time-minus').disabled = goal-seconds <= 300;
    $('time-plus').disabled = goal>=86400;
    $('btn-toggle').textContent = !p ? '開始專注' : running ? '暫停' : '繼續'+kind;
    $('btn-rest').hidden = !p || (rest && !C.canResume(t));
    $('btn-rest').textContent = rest ? '繼續專注' : '中途休息';
    $('btn-finish').hidden = !p;
    $('btn-finish').textContent = rest && C.canResume(t) ? '全部結束' : '結束並儲存';
    $('btn-reset').hidden = false;
    $('btn-reset').textContent = p ? '重設' : '清除';
    $('btn-reset').title = p ? '捨棄尚未儲存的這段計時' : '清除目的';
    $('btn-test-micro').hidden = rest;
    $('btn-test-micro').textContent = end ? '停止' : '試聽提醒';
    $('timer-note').textContent = p ?
      '本輪專注 '+C.clock(C.elapsed(t.work,now))+'　休息 '+C.clock(t.previousRest+C.elapsed(t.rest,now)) : '';
    $('timer-note').hidden = !p;
    $('badge-micro').textContent = rest ? '休息時間獨立記錄' : settings.promptEnabled ?
      '每 '+settings.minInterval+(settings.minInterval!==settings.maxInterval?'–'+settings.maxInterval:'')+' 分 · 微休息 '+settings.microBreakSeconds+' 秒' : '隨機提醒已關閉';
    const key = dateKey(new Date(now));
    if (!todayCache || todayCache.key!==key || todayCache.list!==sessions) {
      const range = C.period(new Date(now),'day');
      const totals = {work:0,rest:0};
      for (const s of sessions) totals[s.isWorkSession?'work':'rest'] += C.overlap(s,range.from,range.until);
      todayCache = {key,list:sessions,...range,...totals};
    }
    const live = running ? Math.max(0,Math.floor((Math.min(now,C.deadline(p)??now)-Math.max(p.anchor,todayCache.from))/1000)) : 0;
    $('today-work').textContent = C.clock(todayCache.work+(rest?0:live));
    $('today-rest').textContent = C.clock(todayCache.rest+(rest?live:0));
  }

  function selectTimer(up) {
    if (C.current(timerState)) return;
    settings.stopwatchMode = up;
    markManualParameterEdit();
    saveSettings();
    hydrateSettingsUI();
    renderTimer();
  }
  function setMinutes(n) {
    settings.workMinutes = Math.min(1440,Math.max(1,n));
    selectTimer(false);
  }
  let choosingRest = false;
  function openDuration(rest) {
    choosingRest = rest;
    $('duration-title').textContent = rest ? (timerState.work?'中途休息':'開始休息') : '專注時間';
    $('duration').value = rest ? settings.breakMinutes : settings.workMinutes;
    $('duration-help').textContent = rest ? (timerState.work ?
      '專注會先儲存。休息時間另計，隨時可以繼續原本的專注。' : '休息會單獨記錄。選擇自由計時，直到手動結束。') : '可以設定 1 到 1,440 分鐘，計時中也能加減。';
    $('save-duration').textContent = rest ? '開始休息' : '設定';
    const choices = $('duration-presets');
    choices.replaceChildren();
    for (const n of rest ? [5,10,20,null] : [25,50,90,120]) {
      const btn = document.createElement('button');
      btn.type='button';
      btn.textContent = n == null ? '自由計時' : n+' 分';
      btn.onclick = () => {
        if (n) $('duration').value = n;
        else { $('duration-dialog').close(); startRest(null); }
      };
      choices.appendChild(btn);
    }
    $('duration-dialog').showModal();
  }
  function startRest(goal) {
    if (timerState.rest) return;
    unlockAudioElements();
    run('rest',{restGoal:goal});
  }

  function setSyncPill(state, text) {
    const pill = $('top-sync-btn');
    pill.classList.remove('synced', 'syncing', 'error');
    if (state) pill.classList.add(state);
    $('top-sync-label').textContent = text;
  }

  function enqueueSync(delay = 1100) {
    if (!syncConfig.enabled || !syncConfig.token) return;
    if (syncing) { queued = true; return; }
    clearTimeout(syncTimer);
    setSyncPill('',navigator.onLine ? '待同步' : '離線待同步');
    syncTimer = setTimeout(()=>syncWithCloud(true),delay);
  }

  function voiceIndex() {
    return {schemaVersion:1,voices:voiceMeta.voices,deletedIds:voiceMeta.deletedIds,
      selections:settings.sounds,customPools:settings.customPools,
      selectionsUpdatedAt:settings.selectionsUpdatedAt,slotUpdatedAt:settings.slotUpdatedAt};
  }

  function applyVoiceIndex(index,blobs) {
    const prev = voiceIndex();
    const {voices,deletedIds,selections,customPools,slotUpdatedAt,selectionsUpdatedAt} = index;
    Object.assign(voiceMeta,{voices,deletedIds});
    Object.assign(settings,{sounds:selections,customPools,slotUpdatedAt,selectionsUpdatedAt});
    let changed = !FocusCloud.same(prev,voiceIndex());
    for (const v of voices) {
      if (blobs.has(v.id) && !voiceObjectUrls[v.id]) {
        voiceObjectUrls[v.id] = URL.createObjectURL(blobs.get(v.id));
        changed = true;
      }
    }
    if (changed) {
      saveVoiceMeta(false);
      saveSettings();
      renderSoundSettings();
    }
  }

  async function syncWithCloud(silent = false) {
    const token = syncConfig.token.trim();
    let bound = syncConfig.gistId.trim();
    if (!token || !syncConfig.enabled) {
      setSyncPill('','本機模式');
      if (!silent) showToast('請先到設定啟用同步並貼上配置碼或 Token');
      return;
    }
    if (syncing) { queued = true; return; }
    if (!navigator.onLine) {
      setSyncPill('error','離線待同步');
      $('sync-status-text').textContent = '離線中，網路恢復後會再試。';
      return;
    }
    clearTimeout(syncTimer);
    syncing = true;
    const status = $('sync-status-text');
    function progress(text) { setSyncPill('syncing',text); status.textContent = text; }
    const check = () => {
      if (!syncConfig.enabled || token!==syncConfig.token.trim() || bound!==syncConfig.gistId.trim())
        throw Error('同步設定已變更，已停止原本的同步');
    };
    try {
      progress('同步中…');
      const result = await FocusCloud.sync({
        id:bound,token,events:SOUND_EVENTS,limit:MAX_VOICE_SYNC_BYTES,db:VoiceDB,check,progress,
        bind(id) {
          bound = syncConfig.gistId = id;
          $('set-gist-id').value = id;
          saveSyncConfig();
        },
        index:voiceIndex,apply:applyVoiceIndex,records:()=>sessions,urls:voiceObjectUrls,
        mergeRecords:rows=>saveSessions(rows,false),encode:arrayBufferToBase64,decode:base64ToBlob
      });
      check();
      syncingLast = Date.now();
      syncConfig.lastSyncAt = new Date(syncingLast).toISOString();
      saveSyncConfig();
      const msg = [result.count+' 筆紀錄',result.voices+' 個雲端音檔',
        result.local ? result.local+' 個僅存本機' : '',result.atCapacity?'雲端已達檔案上限':'',result.missing ? result.missing+' 個音檔待補齊' : ''].filter(Boolean).join(' · ');
      setSyncPill(result.missing || result.atCapacity?'error':'synced',result.atCapacity?'雲端已滿':result.missing?'音檔待補齊':'已同步');
      status.textContent = localTime(syncingLast)+' · '+msg;
      if (!silent || result.missing) showToast(msg);
    } catch (e) {
      const msg = e.name==='AbortError' ? '連線逾時，請重試' : e.name==='SyntaxError' ? '雲端資料格式錯誤，已停止寫入' : e.message;
      setSyncPill(syncConfig.enabled?'error':'',syncConfig.enabled?'待重試':'本機模式');
      status.textContent = '同步未完成 · '+msg;
      if (!silent) showToast(msg);
    } finally {
      syncing = false;
      renderTimer();
      if ($('page-stats').classList.contains('active')) renderStats();
      if (queued) { queued = false; enqueueSync(400); }
    }
  }

  function applyConfigCode(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return false;
    let b64 = trimmed;
    if (b64.startsWith('FOCUSSYNC:')) b64 = b64.slice('FOCUSSYNC:'.length);
    try {
      const obj = JSON.parse(atob(b64));
      if (typeof obj.token !== 'string' || !obj.token.trim() ||
          (obj.gistId && !/^[a-f0-9]{1,64}$/i.test(obj.gistId))) return false;
      syncConfig.enabled = true;
      syncConfig.token = obj.token;
      syncConfig.gistId = obj.gistId || '';
      saveSyncConfig();
      hydrateSettingsUI();
      showToast('✅ 已匯入 Mac 同步配置，開始下載紀錄與語音庫…');
      syncWithCloud(false);
      return true;
    } catch {
      return false;
    }
  }

  function navigatePeriod(delta) {
    const {from,until} = C.period(statsState.currentDate,statsState.period);
    statsState.currentDate = new Date(delta < 0 ? from-1 : Math.min(Date.now(),until));
    visibleRows = 25;
    renderStats();
  }
  function chooseDate(d) {
    statsState.currentDate = d;
    statsState.period = 'day';
    visibleRows = 25;
    renderStats();
  }

  function renderStats() {
    const {period,unit,currentDate} = statsState, now = new Date();
    const {points,from,until,entries,work,rest,workCount,restCount} = C.stats(sessions,currentDate,period);
    const counts = unit === 'count';
    const label = ms => dateKey(new Date(ms)).replaceAll('-','/');
    const title = period==='day' ? label(from) : period==='week' ? label(from)+' – '+label(until-1).slice(5) :
      period==='month' ? label(from).slice(0,7) : label(from).slice(0,4)+' 年';
    $('stats-date-label').textContent = title;
    $('stats-next').disabled = until > +now;
    $('pick-date').max = dateKey(now);
    $('pick-date').value = dateKey(currentDate);
    document.querySelectorAll('[data-period]').forEach(btn=>btn.classList.toggle('active',btn.dataset.period===period));
    $('period-work').textContent = counts ? workCount+' 次' : C.duration(work);
    $('period-rest').textContent = counts ? restCount+' 次' : C.duration(rest);
    $('period-ratio').textContent = rest ? '專注與休息比　'+(work/rest).toFixed(1)+' ∶ 1' : '';
    const week = $('week-days');
    week.hidden = period!=='day';
    week.replaceChildren();
    if (!week.hidden) {
      for (const p of C.stats(sessions,currentDate,'week').points) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.classList.toggle('active',p.from===from);
        btn.disabled = p.from > +now;
        btn.innerHTML = p.label.slice(-1)+'<b>'+new Date(p.from).getDate()+'</b><i></i>';
        btn.classList.toggle('logged',!!(p.work || p.rest));
        btn.onclick=()=>chooseDate(new Date(p.from));
        week.appendChild(btn);
      }
    }
    const caption = $('chart-caption');
    const chart = $('chart-box');
    chart.replaceChildren();
    const workKey = counts ? 'workCount' : 'work', restKey = counts ? 'restCount' : 'rest';
    const max = Math.max(1,...points.map(p=>p[workKey]+p[restKey]));
    const val = n => counts ? n+' 次' : C.duration(n);
    caption.textContent = counts ? '每段只計入開始的時段。' : '點選直條查看該時段的專注和休息時間。';
    for (const p of points) {
      const btn = document.createElement('button');
      btn.className = 'bar-col';
      btn.type = 'button';
      const a = p[workKey], b = p[restKey];
      btn.title = p.name+'　專注 '+val(a)+'　休息 '+val(b);
      btn.setAttribute('aria-label',btn.title);
      btn.onclick = () => { caption.textContent = btn.title; };
      btn.innerHTML = '<span class="bar-track"><span class="bar-work" style="height:'+100*a/max+'%"></span>'+
        '<span class="bar-rest" style="height:'+100*b/max+'%"></span></span><span class="bar-label">'+p.label+'</span>';
      chart.appendChild(btn);
    }
    const list = $('session-list');
    list.replaceChildren();
    if (!entries.length) list.textContent = '這段期間還沒有紀錄。';
    for (const {record:s,seconds} of entries.slice(0,visibleRows)) {
      const row = document.createElement('div');
      row.className = 'session-item '+(s.isWorkSession?'work':'rest');
      const dt = ms => (period==='day'?'':label(ms).slice(5)+' ')+new Date(ms).toTimeString().slice(0,8);
      const start = Math.max(from,Date.parse(s.startTime)), end = Math.min(until,Date.parse(s.endTime));
      const sub = dt(start)+' – '+(end===until && period==='day'?'24:00:00':dt(end));
      row.innerHTML = '<div><strong>'+ (s.isWorkSession?'專注':'休息')+'</strong> '+escapeHtml(s.purpose || '')+
        '<small>'+sub+'</small></div><div><b>'+C.duration(seconds)+'</b><small>'+escapeHtml(s.device || 'Mac')+'</small></div>';
      list.appendChild(row);
    }
    if (entries.length > visibleRows) {
      const more = document.createElement('button');
      more.textContent = '顯示更多';
      more.className = 'link-btn';
      more.onclick = () => { visibleRows+=50; renderStats(); };
      list.appendChild(more);
    }
    const all = sessions.filter(s=>s.isWorkSession);
    const total = all.reduce((n,s)=>n+C.secs(s),0);
    const breaks = sessions.reduce((n,s)=>n+(s.isWorkSession?0:C.secs(s)),0);
    const days = new Set();
    for (const s of all) {
      const d = new Date(s.startTime);
      const end = Date.parse(s.endTime);
      days.add(dateKey(d));
      d.setHours(0,0,0,0);
      while (d.setDate(d.getDate()+1)<end) days.add(dateKey(d));
    }
    let streak = 0;
    while (days.has(dateKey(now))) { streak++; now.setDate(now.getDate()-1); }
    $('lifetime').textContent = '專注 '+C.duration(total)+'（'+all.length+' 段） · 休息 '+C.duration(breaks)+
      ' · 平均專注 '+C.duration(Math.round(total/Math.max(1,all.length)))+' · 連續 '+streak+' 天';
  }

  function entryPreview() {
    const a = Date.parse($('entry-start').value), b = Date.parse($('entry-end').value);
    $('entry-span').textContent = b>a ? C.duration((b-a)/1000) : '—';
    $('entry-error').textContent = '';
  }
  function openEntry() {
    const date = new Date(statsState.currentDate);
    date.setHours(12,0,0,0);
    const now = Date.now();
    const end = dateKey(date)===dateKey(new Date()) ? now : Math.min(now,+date);
    $('entry-form').reset();
    $('entry-start').value = localInput(end-1500000);
    $('entry-end').value = localInput(end);
    entryPreview();
    $('entry-dialog').showModal();
  }
  function addEntry(e) {
    e.preventDefault();
    const a = Date.parse($('entry-start').value), b = Date.parse($('entry-end').value);
    const error = $('entry-error');
    if (!(a < b && b <= Date.now())) {
      error.textContent = '請確認起迄日期，結束時間須晚於開始且不超過現在。';
      return;
    }
    const p = C.current(timerState);
    if ((p?.anchor!=null && b>p.anchor) || sessions.some(s=>Date.parse(s.startTime)<b && Date.parse(s.endTime)>a)) {
      error.textContent = '這段時間跟現有紀錄或進行中的計時重疊。';
      return;
    }
    const work = new FormData(e.target).get('type')==='work';
    const entry = C.makeRecord(generateUUID(),a,b,work,deviceName(),$('entry-name').value);
    try { saveSessions([entry]); }
    catch { error.textContent = '無法寫入本機，請先確認剩餘空間。'; return; }
    $('entry-dialog').close();
    chooseDate(new Date(a));
    renderTimer();
    showToast('已補登'+(work?'專注':'休息')+' '+C.duration(entry.durationSeconds));
  }

  // ==============================
  // Settings & Categorized Personal Voice Library UI
  // ==============================
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function applyTheme() {
    document.body.classList.remove('theme-auto', 'theme-dark', 'theme-light');
    document.body.classList.add(`theme-${settings.theme || 'auto'}`);
  }

  function hydrateSettingsUI() {
    $('set-auto-rest').checked = settings.autoRest;
    $('set-work-min').value = settings.workMinutes;
    $('set-break-min').value = settings.breakMinutes;
    $('set-stopwatch').checked = Boolean(settings.stopwatchMode);
    const workRow = $('row-work-min');
    if (workRow) workRow.classList.toggle('dimmed', Boolean(settings.stopwatchMode));
    $('set-prompt-enabled').checked = settings.promptEnabled;
    $('set-min-interval').value = settings.minInterval;
    $('set-max-interval').value = settings.maxInterval;
    $('set-algorithm').value = settings.promptAlgorithm || 'adaptive';
    $('set-micro-sec').value = settings.microBreakSeconds;
    $('set-blackout').checked = settings.blackoutEnabled;
    $('set-keepalive').checked = settings.keepaliveEnabled;
    $('set-ambient-type').value = settings.ambientType;
    $('set-wakelock').checked = settings.wakeLockEnabled;
    $('set-theme').value = settings.theme;

    $('set-sync-enabled').checked = syncConfig.enabled;
    $('set-gh-token').value = syncConfig.token || '';
    $('set-gist-id').value = syncConfig.gistId || '';
    $('set-device-name').value = syncConfig.deviceName || detectDefaultDeviceName();

    if (syncConfig.enabled && syncConfig.token) {
      if (!syncing && !syncingLast) setSyncPill('', '待同步');
    } else {
      setSyncPill('', '本機模式');
    }
    applyTheme();
    renderModePresets();
  }

  function openPage(name, scrollTo) {
    document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));
    document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-'+name));
    if (name==='stats') {
      renderStats();
      if (!syncing && syncingLast+30000<Date.now() && syncConfig.enabled) syncWithCloud(true);
    }
    if (name==='timer') renderTimer();
    if (scrollTo) $(scrollTo).scrollIntoView({block:'start'});
    else window.scrollTo(0,0);
  }

  function bindEvents() {
    document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>openPage(b.dataset.tab));
    $('quick-mode-select').onchange = e=>applyModePreset(e.target.value);
    $('show-today').onclick = () => { chooseDate(new Date()); openPage('stats'); };
    $('open-voices').onclick = () => openPage('settings','sound-settings-card');
    $('mode-work').onclick = () => selectTimer(false);
    $('mode-up').onclick = () => selectTimer(true);
    $('mode-break').onclick = () => openDuration(true);
    $('time-range').onclick = $('edit-duration').onclick = () => openDuration(false);
    $('cancel-duration').onclick = () => $('duration-dialog').close();
    $('duration-form').onsubmit = e => {
      e.preventDefault();
      const n = Number($('duration').value);
      $('duration-dialog').close();
      if (choosingRest) startRest(n*60);
      else setMinutes(n);
    };
    for (const [id,n] of [['time-minus',-5],['time-plus',5]]) {
      $(id).onclick = () => C.current(timerState) ? run('adjust',{delta:n*60}) : setMinutes(settings.workMinutes+n);
    }
    $('btn-toggle').onclick = () => C.running(timerState) ? pauseTimer() : startTimer();
    $('btn-rest').onclick = () => {
      if (C.canResume(timerState)) { unlockAudioElements(); run('resume'); }
      else openDuration(true);
    };
    $('btn-finish').onclick = () => run('finish');
    $('btn-reset').onclick = () => {
      if (C.current(timerState)) {
        if (!confirm('要重設計時嗎？只會捨棄上次開始或繼續後尚未儲存的時段，之前的紀錄會保留。')) return;
        saveClock(C.blank());
        resumeRuntime();
      }
      $('purpose').value = '';
      endMicroBreak();
      stopChime();
      renderTimer();
    };
    $('btn-skip-micro').onclick = () => endMicroBreak();
    $('btn-test-micro').onclick = () => {
      if (timerState.microEnd || previewEnd) return endMicroBreak();
      if (timerState.rest) return;
      unlockAudioElements();
      playEventSound('microBreakStart',true);
      previewEnd = Date.now()+1000*settings.microBreakSeconds;
      resumeRuntime();
    };
    document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>{
      statsState.period=b.dataset.period;
      visibleRows=25;
      renderStats();
    });
    $('stats-unit').onchange = e => { statsState.unit=e.target.value; renderStats(); };
    $('stats-prev').onclick = () => navigatePeriod(-1);
    $('stats-next').onclick = () => navigatePeriod(1);
    $('stats-today').onclick = () => chooseDate(new Date());
    $('pick-date').onchange = e => { if (e.target.value && e.target.validity.valid) chooseDate(new Date(e.target.value+'T00:00')); };
    $('btn-add').onclick = openEntry;
    $('entry-start').oninput = $('entry-end').oninput = entryPreview;
    for (const [id,n] of [['entry-minus',-10],['entry-plus',10]]) {
      $(id).onclick = () => {
        const end = Date.parse($('entry-end').value);
        if (Number.isFinite(end)) $('entry-end').value = localInput(end+n*60000);
        entryPreview();
      };
    }
    $('cancel-entry').onclick = () => $('entry-dialog').close();
    $('entry-form').onsubmit = addEntry;
    $('btn-stats-sync').onclick = $('top-sync-btn').onclick = () => {
      if (syncConfig.enabled && syncConfig.token) syncWithCloud(false);
      else openPage('settings','sync-heading');
    };

    $('set-work-min').addEventListener('change', (e) => {
      settings.workMinutes = Math.max(1, Math.min(1440, parseInt(e.target.value, 10) || 90));
      e.target.value = settings.workMinutes;
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-break-min').addEventListener('change', (e) => {
      settings.breakMinutes = Math.max(1, Math.min(1440, parseInt(e.target.value, 10) || 20));
      e.target.value = settings.breakMinutes;
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-stopwatch').addEventListener('change', (e) => selectTimer(e.target.checked));
    $('set-auto-rest').addEventListener('change', e => {
      settings.autoRest = e.target.checked;
      saveSettings();
    });
    $('set-prompt-enabled').addEventListener('change', (e) => {
      settings.promptEnabled = e.target.checked;
      saveSettings();
      markManualParameterEdit();
      refreshPrompt();
    });
    $('set-min-interval').addEventListener('change', (e) => {
      settings.minInterval = Math.max(1, Math.min(60, parseInt(e.target.value, 10) || 3));
      e.target.value = settings.minInterval;
      if (settings.minInterval > settings.maxInterval) {
        settings.maxInterval = settings.minInterval;
        $('set-max-interval').value = settings.maxInterval;
      }
      saveSettings();
      markManualParameterEdit();
      refreshPrompt();
    });
    $('set-max-interval').addEventListener('change', (e) => {
      settings.maxInterval = Math.max(settings.minInterval, Math.min(60, parseInt(e.target.value, 10) || 5));
      e.target.value = settings.maxInterval;
      saveSettings();
      markManualParameterEdit();
      refreshPrompt();
    });
    $('set-algorithm').addEventListener('change', (e) => {
      settings.promptAlgorithm = e.target.value;
      saveSettings();
      markManualParameterEdit();
      refreshPrompt();
    });
    $('set-micro-sec').addEventListener('change', (e) => {
      settings.microBreakSeconds = Math.max(3, Math.min(120, parseInt(e.target.value, 10) || 10));
      e.target.value = settings.microBreakSeconds;
      saveSettings();
      markManualParameterEdit();
      refreshPrompt();
    });
    $('set-blackout').addEventListener('change', (e) => {
      settings.blackoutEnabled = e.target.checked;
      renderTimer();
      saveSettings();
    });
    $('set-keepalive').addEventListener('change', (e) => {
      settings.keepaliveEnabled = e.target.checked;
      saveSettings();
      if (C.running(timerState)) {
        settings.keepaliveEnabled ? startKeepalive() : stopKeepalive();
      }
    });
    $('set-ambient-type').addEventListener('change', (e) => {
      settings.ambientType = e.target.value;
      saveSettings();
      if (C.running(timerState) && settings.keepaliveEnabled) startKeepalive();
    });
    $('set-wakelock').addEventListener('change', (e) => {
      settings.wakeLockEnabled = e.target.checked;
      saveSettings();
      if (C.running(timerState)) {
        settings.wakeLockEnabled ? requestWakeLockIfNeeded() : releaseWakeLock();
      }
    });
    $('set-theme').addEventListener('change', (e) => {
      settings.theme = e.target.value;
      saveSettings();
      applyTheme();
    });

    $('set-sync-enabled').addEventListener('change', (e) => {
      syncConfig.enabled = e.target.checked;
      if (syncConfig.enabled && syncConfig.token) enqueueSync();
      else if (!syncConfig.enabled) {
        clearTimeout(syncTimer);
        $('sync-status-text').textContent = '已關閉自動同步，本機資料會保留。';
      }
      saveSyncConfig();
      hydrateSettingsUI();
    });
    $('set-gh-token').addEventListener('input', (e) => {
      syncConfig.token = e.target.value.trim();
      saveSyncConfig();
    });
    $('set-gist-id').addEventListener('input', (e) => {
      syncConfig.gistId = e.target.value.trim();
      saveSyncConfig();
    });
    $('set-device-name').addEventListener('input', (e) => {
      syncConfig.deviceName = e.target.value.trim() || detectDefaultDeviceName();
      saveSyncConfig();
    });

    $('btn-sync-now').addEventListener('click', () => {
      syncConfig.enabled = true;
      $('set-sync-enabled').checked = true;
      saveSyncConfig();
      syncWithCloud(false);
    });

    $('btn-import-code').addEventListener('click', () => {
      const code = prompt('請貼上從 Mac 版 FocusSync 設定頁複製的「FOCUSSYNC:...」配置碼：');
      if (code && !applyConfigCode(code)) {
        showToast('❌ 配置碼格式不正確，請重新從 Mac 複製');
      }
    });

    $('btn-export-json').addEventListener('click', () => {
      const blob = new Blob(
        [JSON.stringify({ schemaVersion: 1, updatedAt: new Date().toISOString(), sessions }, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `focussync-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已匯出 JSON 備份檔');
    });

    $('btn-import-json').addEventListener('click', () => $('import-json-file').click());
    $('import-json-file').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const arr = Array.isArray(parsed) ? parsed : parsed.sessions;
        if (!Array.isArray(arr)) throw new Error('JSON 內找不到 sessions 陣列');
        saveSessions(mergeSessions(sessions, arr));
        renderTimer();
        renderStats();
        showToast(`✅ 已匯入並合併，共 ${sessions.length} 筆紀錄`);
      } catch (err) {
        showToast('❌ 匯入失敗：' + err.message);
      }
    });
  }

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
  }
  keepaliveAudio.addEventListener('timeupdate',()=>{ if (C.running(timerState)) onTick(); });
  keepaliveAudio.addEventListener('pause',()=>{
    if (C.running(timerState) && settings.keepaliveEnabled) updateKeepaliveBadge('背景音軌已暫停',false);
  });
  window.addEventListener('online',()=>enqueueSync(150));
  window.addEventListener('storage',e=>{
    if (e.key===STORAGE_SESSIONS) {
      sessions = loadJSON(STORAGE_SESSIONS,sessions);
      if ($('page-stats').classList.contains('active')) renderStats();
      renderTimer();
    }
    if (e.key===STORAGE_SETTINGS) {
      Object.assign(settings,loadJSON(STORAGE_SETTINGS,settings));
      hydrateSettingsUI();
      renderTimer();
      renderSoundSettings();
    }
    if (e.key===STORAGE_VOICE_META) {
      Object.assign(voiceMeta,loadJSON(STORAGE_VOICE_META,voiceMeta));
      initVoiceLibrary();
    }
    if (e.key===STORAGE_CLOCK) {
      timerState = loadJSON(STORAGE_CLOCK,C.blank());
      resumeRuntime();
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if (document.visibilityState!=='visible') return;
    timerState = loadJSON(STORAGE_CLOCK,timerState);
    onTick();
    if (C.running(timerState)) {
      requestWakeLockIfNeeded();
      if (settings.keepaliveEnabled && keepaliveAudio.paused) startKeepalive();
    }
    renderTimer();
    if (!syncing && Date.now()-syncingLast>60000) enqueueSync(250);
  });
  hydrateSettingsUI();
  bindEvents();
  onTick();
  resumeRuntime();
  initVoiceLibrary().then(()=>{
    if (location.hash.startsWith('#sync=')) {
      const raw = location.hash.slice(6);
      history.replaceState(null,'',location.pathname+location.search);
      if (confirm('要匯入網址中的配置碼並同步本機紀錄與語音嗎？請只使用自己建立的配置碼。')) {
        try { if (applyConfigCode(decodeURIComponent(raw))) return; } catch {}
        showToast('無法匯入配置碼');
      }
    }
    if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
  });
})();
