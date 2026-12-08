/* FocusSync PWA - Random Micro-Break Timer, Categorized Personal Voice Library, No-Repeat Random Pools, iOS Lock-Screen Audio Keepalive, & GitHub Gist Cloud Sync */
(() => {
  'use strict';

  // ==============================
  // Constants & Built-in Sounds (100% Parity with Mac FocusSync)
  // ==============================
  const STORAGE_SETTINGS = 'focussync.settings.v1';
  const STORAGE_SESSIONS = 'focussync.sessions.v1';
  const STORAGE_SYNC = 'focussync.sync.v1';
  const STORAGE_VOICE_META = 'focussync.voices.v1';

  const SESSIONS_FILENAME = 'focus_sessions.json';
  const VOICE_INDEX_FILENAME = 'sound_library_index.json';
  const GIST_DESCRIPTION = 'FocusSync Cloud Data';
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
    { key: 'microBreakEnd', title: '微休息結束', desc: '10 秒後提醒回到專注', defaultSound: 'Ba' },
    { key: 'focusEnd', title: '專注結束', desc: '完成整個專注週期', defaultSound: 'BellRing' },
    { key: 'breakEnd', title: '長休息結束', desc: '準備開始下一輪', defaultSound: 'Piano' }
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
        tx.onerror = () => reject(tx.error);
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
        tx.onerror = () => reject(tx.error);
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

  // Runtime caches & UI state
  const voiceObjectUrls = {};
  const lastRandomVoiceIdBySlot = {};
  const expandedCustomPoolSlots = new Set();
  let selectedLibCategory = 'all';

  let keepaliveObjectUrl = null;
  let keepaliveCurrentMode = null;
  let wakeLockSentinel = null;

  const timerState = {
    mode: 'work',
    running: false,
    remainingMs: settings.workMinutes * 60 * 1000,
    totalMs: settings.workMinutes * 60 * 1000,
    elapsedMs: 0,
    stopwatchAnchorMs: null,
    sessionStartIso: null,
    sessionEndAt: null,
    inMicroBreak: false,
    nextMicroBreakAt: null,
    microBreakEndAt: null,
    tickHandle: null
  };

  const statsState = {
    period: 'day',
    unit: 'time',
    currentDate: new Date()
  };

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

  function saveSettings() {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }

  function saveSyncConfig() {
    localStorage.setItem(STORAGE_SYNC, JSON.stringify(syncConfig));
  }

  function saveSessions() {
    localStorage.setItem(STORAGE_SESSIONS, JSON.stringify(sessions));
  }

  function saveVoiceMeta() {
    localStorage.setItem(STORAGE_VOICE_META, JSON.stringify(voiceMeta));
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ==============================
  // Voice Library & No-Repeat Random Audio Engine
  // ==============================
  async function initVoiceLibrary() {
    try {
      const rows = await VoiceDB.getAll();
      const blobIds = new Set();
      for (const row of rows) {
        if (row.blob) {
          voiceObjectUrls[row.id] = URL.createObjectURL(row.blob);
          blobIds.add(row.id);
        }
      }
      voiceMeta.voices = (voiceMeta.voices || [])
        .filter((v) => blobIds.has(v.id))
        .map((v) => Object.assign({ category: 'other' }, v));
      saveVoiceMeta();
    } catch (e) {
      console.warn('VoiceDB init error:', e);
    }
    renderSoundSettings();
  }

  function normalizedVoiceKey(name) {
    return String(name || '').trim().toLowerCase();
  }

  function sortVoiceList(list, order) {
    const arr = [...(list || [])];
    const cmpName = (a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hant', { numeric: true, sensitivity: 'base' });
    if (order === 'name_desc') {
      return arr.sort((a, b) => cmpName(b, a));
    }
    if (order === 'newest') {
      return arr.sort((a, b) => {
        const ta = a.createdAt || '', tb = b.createdAt || '';
        return ta !== tb ? (tb > ta ? 1 : -1) : cmpName(a, b);
      });
    }
    if (order === 'oldest') {
      return arr.sort((a, b) => {
        const ta = a.createdAt || '', tb = b.createdAt || '';
        return ta !== tb ? (ta > tb ? 1 : -1) : cmpName(a, b);
      });
    }
    return arr.sort(cmpName);
  }

  function getDuplicateVoiceCount() {
    const seen = new Set();
    let dupes = 0;
    for (const v of voiceMeta.voices || []) {
      const k = normalizedVoiceKey(v.name);
      if (seen.has(k)) dupes++;
      else seen.add(k);
    }
    return dupes;
  }

  async function removeDuplicateVoices() {
    const seen = new Map();
    const kept = [];
    const removedIds = [];
    let selChanged = false;

    for (const v of voiceMeta.voices || []) {
      const k = normalizedVoiceKey(v.name);
      if (!seen.has(k)) {
        seen.set(k, v);
        kept.push(v);
      } else {
        const keptItem = seen.get(k);
        removedIds.push(v.id);
        if (voiceObjectUrls[v.id]) {
          URL.revokeObjectURL(voiceObjectUrls[v.id]);
          delete voiceObjectUrls[v.id];
        }
        await VoiceDB.delete(v.id).catch(() => {});
        if (!voiceMeta.deletedIds.includes(v.id)) voiceMeta.deletedIds.push(v.id);

        const oldVal = `voice:${v.id}`;
        const newVal = `voice:${keptItem.id}`;
        for (const ev of SOUND_EVENTS) {
          if (settings.sounds[ev.key] === oldVal) {
            settings.sounds[ev.key] = newVal;
            selChanged = true;
          }
          if (Array.isArray(settings.customPools[ev.key])) {
            const before = settings.customPools[ev.key].length;
            settings.customPools[ev.key] = settings.customPools[ev.key].filter((vid) => vid !== v.id);
            if (settings.customPools[ev.key].length !== before) selChanged = true;
          }
        }
      }
    }

    if (removedIds.length === 0) return;
    voiceMeta.voices = kept;
    saveVoiceMeta();
    if (selChanged) {
      settings.selectionsUpdatedAt = new Date().toISOString();
      saveSettings();
    }
    renderSoundSettings();
    showToast(`🧹 已清理 ${removedIds.length} 條重複語音`);
    if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
  }

  async function importVoiceFilesFromInput(fileList, category) {
    const files = Array.from(fileList || []).sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hant', { numeric: true, sensitivity: 'base' })
    );
    if (!files.length) return;
    let addedCount = 0;
    let skippedCount = 0;
    let firstId = null;
    const cat = category && category !== 'all' ? category : 'other';
    const existingKeys = new Set((voiceMeta.voices || []).map((v) => normalizedVoiceKey(v.name)));

    for (const file of files) {
      const name = file.name.replace(/\.[^.]+$/, '') || '自訂語音';
      const normKey = normalizedVoiceKey(name);
      if (existingKeys.has(normKey)) {
        skippedCount++;
        continue;
      }

      const id = 'v_' + generateUUID().replace(/-/g, '').slice(0, 10);
      const { ext, mime } = guessExtAndMime(file);

      await VoiceDB.put(id, file);
      voiceObjectUrls[id] = URL.createObjectURL(file);

      voiceMeta.voices.push({
        id,
        name,
        ext,
        mime,
        sizeBytes: file.size || 0,
        createdAt: new Date().toISOString(),
        category: cat
      });
      existingKeys.add(normKey);
      voiceMeta.deletedIds = (voiceMeta.deletedIds || []).filter((d) => d !== id);
      if (!firstId) firstId = id;
      addedCount++;
    }

    if (addedCount > 0) {
      saveVoiceMeta();
      renderSoundSettings();
      if (firstId) playVoiceById(firstId);
      const oversized = files.some((f) => f.size > MAX_VOICE_SYNC_BYTES);
      const skipNote = skippedCount > 0 ? `（自動略過 ${skippedCount} 條重複）` : '';
      showToast(
        oversized
          ? `🎵 已加入 ${addedCount} 條語音${skipNote}（超過 700KB 僅存本機）`
          : `🎵 已加入 ${addedCount} 條語音到「${getCategoryInfo(cat).label}」${skipNote}`
      );
      if (syncConfig.enabled && syncConfig.token) {
        syncWithCloud(true);
      }
    } else if (skippedCount > 0) {
      showToast(`ℹ️ 所選 ${skippedCount} 條語音均已存在，未重複加入`);
    }
  }

  function updateVoiceCategory(id, newCat) {
    const v = (voiceMeta.voices || []).find((x) => x.id === id);
    if (!v) return;
    v.category = newCat;
    saveVoiceMeta();
    renderSoundSettings();
    if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
  }

  async function deleteVoiceFromLibrary(id) {
    if (voiceObjectUrls[id]) {
      URL.revokeObjectURL(voiceObjectUrls[id]);
      delete voiceObjectUrls[id];
    }
    await VoiceDB.delete(id).catch(() => {});
    voiceMeta.voices = voiceMeta.voices.filter((v) => v.id !== id);
    if (!voiceMeta.deletedIds.includes(id)) voiceMeta.deletedIds.push(id);
    saveVoiceMeta();

    const val = `voice:${id}`;
    let selChanged = false;
    for (const ev of SOUND_EVENTS) {
      if (settings.sounds[ev.key] === val) {
        settings.sounds[ev.key] = ev.defaultSound;
        selChanged = true;
      }
      if (Array.isArray(settings.customPools[ev.key])) {
        const before = settings.customPools[ev.key].length;
        settings.customPools[ev.key] = settings.customPools[ev.key].filter((vid) => vid !== id);
        if (settings.customPools[ev.key].length !== before) selChanged = true;
      }
    }
    if (selChanged) {
      settings.selectionsUpdatedAt = new Date().toISOString();
      saveSettings();
    }

    renderSoundSettings();
    showToast('已刪除語音（同步後 Mac 也會移除）');
    if (syncConfig.enabled && syncConfig.token) {
      syncWithCloud(true);
    }
  }

  function getValidPoolIds(eventKey) {
    const validSet = new Set((voiceMeta.voices || []).map((v) => v.id));
    return (settings.customPools[eventKey] || []).filter((id) => validSet.has(id));
  }

  function toggleVoiceInCustomPool(eventKey, voiceId) {
    const list = getValidPoolIds(eventKey);
    const idx = list.indexOf(voiceId);
    if (idx >= 0) list.splice(idx, 1);
    else list.push(voiceId);
    settings.customPools[eventKey] = list;
    settings.selectionsUpdatedAt = new Date().toISOString();
    saveSettings();
    renderSoundSettings();
    if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
  }

  function setCustomPoolIds(eventKey, ids) {
    const validSet = new Set((voiceMeta.voices || []).map((v) => v.id));
    settings.customPools[eventKey] = ids.filter((id) => validSet.has(id));
    settings.selectionsUpdatedAt = new Date().toISOString();
    saveSettings();
    renderSoundSettings();
    if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
  }

  function playVoiceById(id) {
    const url = voiceObjectUrls[id];
    if (!url) return;
    playAudioUrl(url);
  }

  function playAudioUrl(url) {
    if (!url) return;
    try {
      chimeAudio.pause();
      chimeAudio.src = url;
      chimeAudio.currentTime = 0;
      chimeAudio.volume = 1.0;
      const p = chimeAudio.play();
      if (p && p.catch) p.catch((e) => console.warn('Chime playback blocked:', e));
    } catch (e) {
      console.warn('Chime error:', e);
    }
  }

  function pickNonRepeatingVoice(candidates, eventKey) {
    if (!candidates || candidates.length === 0) return null;
    if (candidates.length === 1) {
      lastRandomVoiceIdBySlot[eventKey] = candidates[0].id;
      return candidates[0];
    }
    const lastId = lastRandomVoiceIdBySlot[eventKey];
    const filtered = candidates.filter((v) => v.id !== lastId);
    const pool = filtered.length > 0 ? filtered : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    lastRandomVoiceIdBySlot[eventKey] = chosen.id;
    return chosen;
  }

  function getCandidateVoicesForRandom(selection, eventKey) {
    // Strictly personal voice library only — NEVER mixes classic built-in chimes!
    const available = (voiceMeta.voices || []).filter((v) => Boolean(voiceObjectUrls[v.id]));
    if (selection === RANDOM_ALL_VALUE) {
      return available;
    }
    if (selection.startsWith('random:cat:')) {
      const cat = selection.slice('random:cat:'.length);
      return available.filter((v) => (v.category || 'other') === cat);
    }
    if (selection === RANDOM_CUSTOM_VALUE) {
      const idSet = new Set(getValidPoolIds(eventKey));
      return available.filter((v) => idSet.has(v.id));
    }
    return [];
  }

  function getSoundSrcForEvent(eventKey) {
    const val = settings.sounds[eventKey];
    if (!val || val === '无' || val === 'none') return null;

    if (val.startsWith('random:')) {
      const candidates = getCandidateVoicesForRandom(val, eventKey);
      const picked = pickNonRepeatingVoice(candidates, eventKey);
      if (picked && voiceObjectUrls[picked.id]) {
        return voiceObjectUrls[picked.id];
      }
      // Graceful fallback if pool is empty
      const ev = SOUND_EVENTS.find((e) => e.key === eventKey);
      const fallback = BUILTIN_SOUNDS.find((s) => s.id === (ev ? ev.defaultSound : 'Ding'));
      return fallback ? fallback.url : null;
    }

    if (val.startsWith('voice:')) {
      const vid = val.slice('voice:'.length);
      if (voiceObjectUrls[vid]) return voiceObjectUrls[vid];
      const ev = SOUND_EVENTS.find((e) => e.key === eventKey);
      const fallback = BUILTIN_SOUNDS.find((s) => s.id === (ev ? ev.defaultSound : 'Ding'));
      return fallback ? fallback.url : null;
    }

    const found = BUILTIN_SOUNDS.find((s) => s.id === val);
    return found ? found.url : null;
  }

  function playEventSound(eventKey) {
    const src = getSoundSrcForEvent(eventKey);
    if (!src) return;
    playAudioUrl(src);
  }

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
    keepaliveAudio.volume = settings.ambientType === 'quiet' ? 0.25 : 0.65;
    keepaliveAudio.play()
      .then(() => {
        updateKeepaliveBadge('鎖屏保活運行中 🎧', true);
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
    updateKeepaliveBadge('鎖屏保活：待命', false);
  }

  function updateKeepaliveBadge(text, active) {
    const badge = $('badge-keepalive');
    badge.textContent = text;
    badge.classList.toggle('active', Boolean(active));
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    try {
      const title = timerState.inMicroBreak
        ? `微休息中 · 閉眼放鬆 ${settings.microBreakSeconds} 秒`
        : (timerState.mode === 'work'
            ? (settings.stopwatchMode ? 'FocusSync 正計時專注中' : 'FocusSync 專注中')
            : 'FocusSync 長休息中');
      const artist = timerState.mode === 'work'
        ? (settings.promptEnabled ? `隨機提示音每 ${settings.minInterval}–${settings.maxInterval} 分觸發` : '純專注計時（無中途提示音）')
        : '休息結束將自動提醒';

      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album: 'FocusSync',
        artwork: [{ src: './icon-512.png', sizes: '512x512', type: 'image/png' }]
      });
      navigator.mediaSession.playbackState = timerState.running ? 'playing' : 'paused';
      navigator.mediaSession.setActionHandler('play', () => {
        if (!timerState.running) startTimer();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        if (timerState.running) pauseTimer();
      });
    } catch {}
  }

  async function requestWakeLockIfNeeded() {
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

  function unlockAudioElements() {
    try {
      const dummyUrl = prepareKeepaliveBlob();
      chimeAudio.src = dummyUrl;
      chimeAudio.volume = 0.01;
      const p = chimeAudio.play();
      if (p && p.then) {
        p.then(() => {
          chimeAudio.pause();
          chimeAudio.currentTime = 0;
          chimeAudio.volume = 1.0;
        }).catch(() => {});
      }
    } catch {}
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
    resetTimer('work');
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

  // ==============================
  // Timer & Random Micro-Break Logic (Classic + U-Curve Adaptive Focus Algorithm + Stopwatch)
  // ==============================
  function isWorkStopwatch() {
    return timerState.mode === 'work' && Boolean(settings.stopwatchMode);
  }

  function computeRandomIntervalSec(nowMs) {
    const minSec = Math.max(10, settings.minInterval * 60);
    const maxSec = Math.max(minSec, settings.maxInterval * 60);

    if (settings.promptAlgorithm !== 'adaptive') {
      return minSec + Math.random() * (maxSec - minSec);
    }

    // U-Curve New Focus Algorithm (前密・中疏・後密)
    let progress = 0;
    if (isWorkStopwatch()) {
      const elapsedMs = timerState.running && timerState.stopwatchAnchorMs != null
        ? Math.max(0, nowMs - timerState.stopwatchAnchorMs)
        : timerState.elapsedMs;
      progress = Math.max(0, Math.min(1, elapsedMs / (90 * 60 * 1000)));
    } else {
      if (timerState.totalMs <= 0 || !timerState.sessionEndAt) {
        return minSec + Math.random() * (maxSec - minSec);
      }
      const remainingMs = Math.max(0, timerState.sessionEndAt - nowMs);
      progress = Math.max(0, Math.min(1, 1 - remainingMs / timerState.totalMs));
    }
    const span = Math.max(30, maxSec - minSec);

    let low, high;
    if (progress < 0.35) {
      // Phase 1 (前 35%：暖機進入心流，提示較密集)
      low = minSec;
      high = minSec + 0.55 * span;
    } else if (progress < 0.70) {
      // Phase 2 (中段 35%~70%：深度心流巡航，減少打斷頻率)
      low = minSec + 0.55 * span;
      high = Math.max(maxSec, minSec + span) * 1.15;
    } else {
      // Phase 3 (後 30%：大腦抗疲勞期，重新提高微休息頻率)
      low = minSec;
      high = minSec + 0.50 * span;
    }

    const base = low + Math.random() * Math.max(5, high - low);
    // Natural ±8% jitter so brain cannot anticipate exact timestamp
    const jitter = 1 + (Math.random() * 0.16 - 0.08);
    return Math.max(15, base * jitter);
  }

  function scheduleNextMicroBreak(nowMs) {
    if (!settings.promptEnabled || timerState.mode !== 'work') {
      timerState.nextMicroBreakAt = null;
      return;
    }
    const randomSec = computeRandomIntervalSec(nowMs);
    const candidate = nowMs + randomSec * 1000;
    if (!isWorkStopwatch() && timerState.sessionEndAt && candidate + settings.microBreakSeconds * 1000 >= timerState.sessionEndAt - 5000) {
      timerState.nextMicroBreakAt = null;
    } else {
      timerState.nextMicroBreakAt = candidate;
    }
  }

  function startTimer() {
    if (timerState.running) return;
    unlockAudioElements();
    const now = Date.now();

    if (!timerState.sessionStartIso && timerState.mode === 'work') {
      timerState.sessionStartIso = new Date(now).toISOString();
      if (settings.promptEnabled) {
        playEventSound('focusStart');
      }
    }

    timerState.running = true;
    if (isWorkStopwatch()) {
      timerState.stopwatchAnchorMs = now - timerState.elapsedMs;
      timerState.sessionEndAt = null;
    } else {
      timerState.stopwatchAnchorMs = null;
      timerState.sessionEndAt = now + timerState.remainingMs;
    }

    if (timerState.mode === 'work' && !timerState.inMicroBreak) {
      scheduleNextMicroBreak(now);
    }

    startKeepalive();
    requestWakeLockIfNeeded();
    updateMediaSession();

    clearInterval(timerState.tickHandle);
    timerState.tickHandle = setInterval(onTick, 400);
    renderTimer();
  }

  function pauseTimer() {
    if (!timerState.running) return;
    const now = Date.now();
    if (isWorkStopwatch()) {
      if (timerState.stopwatchAnchorMs != null) {
        timerState.elapsedMs = Math.max(0, now - timerState.stopwatchAnchorMs);
      }
      timerState.stopwatchAnchorMs = null;
    } else {
      timerState.remainingMs = Math.max(0, (timerState.sessionEndAt || now) - now);
      timerState.sessionEndAt = null;
    }
    timerState.running = false;
    timerState.nextMicroBreakAt = null;
    if (timerState.inMicroBreak) {
      endMicroBreak(false);
    }
    clearInterval(timerState.tickHandle);
    timerState.tickHandle = null;
    stopKeepalive();
    releaseWakeLock();
    updateMediaSession();
    renderTimer();
  }

  function resetTimer(targetMode = timerState.mode) {
    pauseTimer();
    timerState.mode = targetMode;
    const mins = targetMode === 'work' ? settings.workMinutes : settings.breakMinutes;
    timerState.totalMs = mins * 60 * 1000;
    timerState.remainingMs = timerState.totalMs;
    timerState.elapsedMs = 0;
    timerState.stopwatchAnchorMs = null;
    timerState.sessionStartIso = null;
    renderTimer();
  }

  function finishStopwatchSession() {
    if (!isWorkStopwatch()) return;
    const now = Date.now();
    const finalElapsedMs = timerState.running && timerState.stopwatchAnchorMs != null
      ? Math.max(0, now - timerState.stopwatchAnchorMs)
      : timerState.elapsedMs;
    const elapsedSec = Math.floor(finalElapsedMs / 1000);
    if (elapsedSec < 10) {
      showToast('專注時間需滿 10 秒才可寫入紀錄');
      return;
    }

    pauseTimer();
    const durationMins = Math.max(1, Math.round(elapsedSec / 60));
    const startIso = timerState.sessionStartIso || new Date(now - finalElapsedMs).toISOString();
    const newSession = {
      id: generateUUID(),
      startTime: startIso,
      endTime: new Date(now).toISOString(),
      durationMinutes: durationMins,
      isWorkSession: true,
      device: syncConfig.deviceName || detectDefaultDeviceName()
    };
    sessions.push(newSession);
    saveSessions();
    renderStats();
    playEventSound('focusEnd');
    showToast(`🎉 正計時完成 ${durationMins} 分鐘專注！已記錄`);

    if (syncConfig.enabled && syncConfig.token) {
      syncWithCloud(true);
    }

    timerState.elapsedMs = 0;
    timerState.stopwatchAnchorMs = null;
    timerState.sessionStartIso = null;
    renderTimer();
  }

  function triggerMicroBreak(nowMs) {
    timerState.inMicroBreak = true;
    timerState.nextMicroBreakAt = null;
    timerState.microBreakEndAt = nowMs + settings.microBreakSeconds * 1000;
    playEventSound('microBreakStart');
    if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
    if (settings.blackoutEnabled) {
      $('micro-overlay').classList.add('show');
    }
    updateMediaSession();
    renderTimer();
  }

  function endMicroBreak(playSound = true) {
    timerState.inMicroBreak = false;
    timerState.microBreakEndAt = null;
    $('micro-overlay').classList.remove('show');
    if (playSound) {
      playEventSound('microBreakEnd');
      if (navigator.vibrate) navigator.vibrate(100);
    }
    if (timerState.running && timerState.mode === 'work') {
      scheduleNextMicroBreak(Date.now());
    }
    updateMediaSession();
    renderTimer();
  }

  function completeCurrentPeriod() {
    const now = Date.now();
    const wasWork = timerState.mode === 'work';

    if (timerState.inMicroBreak) {
      endMicroBreak(false);
    }

    if (wasWork) {
      const startIso = timerState.sessionStartIso || new Date(now - settings.workMinutes * 60 * 1000).toISOString();
      const newSession = {
        id: generateUUID(),
        startTime: startIso,
        endTime: new Date(now).toISOString(),
        durationMinutes: settings.workMinutes,
        isWorkSession: true,
        device: syncConfig.deviceName || detectDefaultDeviceName()
      };
      sessions.push(newSession);
      saveSessions();
      renderStats();
      showToast(`🎉 完成 ${settings.workMinutes} 分鐘專注！已記錄`);
      playEventSound('focusEnd');

      if (syncConfig.enabled && syncConfig.token) {
        syncWithCloud(true);
      }

      timerState.mode = 'break';
      timerState.totalMs = settings.breakMinutes * 60 * 1000;
      timerState.remainingMs = timerState.totalMs;
      timerState.sessionStartIso = null;
      timerState.sessionEndAt = now + timerState.totalMs;
      timerState.nextMicroBreakAt = null;
      updateMediaSession();
      renderTimer();
    } else {
      playEventSound('breakEnd');
      showToast('🔔 長休息結束，準備下一輪專注');
      resetTimer('work');
    }
  }

  function onTick() {
    if (!timerState.running) return;
    const now = Date.now();

    if (isWorkStopwatch()) {
      timerState.elapsedMs = Math.max(0, now - (timerState.stopwatchAnchorMs || now));
    } else {
      timerState.remainingMs = Math.max(0, (timerState.sessionEndAt || now) - now);
      if (timerState.remainingMs <= 0) {
        completeCurrentPeriod();
        return;
      }
    }

    if (timerState.inMicroBreak && timerState.microBreakEndAt && now >= timerState.microBreakEndAt) {
      endMicroBreak(true);
      return;
    }

    if (!timerState.inMicroBreak && timerState.nextMicroBreakAt && now >= timerState.nextMicroBreakAt) {
      triggerMicroBreak(now);
      return;
    }

    renderTimer();
  }

  keepaliveAudio.addEventListener('timeupdate', () => {
    if (timerState.running) onTick();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (timerState.running) {
        onTick();
        requestWakeLockIfNeeded();
      }
    }
  });

  function formatMMSS(ms) {
    const totalSec = Math.ceil(ms / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function formatStopwatch(ms) {
    const totalSec = Math.floor(Math.max(0, ms) / 1000);
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function getTodayCompletedCount() {
    const now = new Date();
    const start5AM = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 5, 0, 0, 0);
    if (now.getHours() < 5) start5AM.setDate(start5AM.getDate() - 1);
    const next5AM = new Date(start5AM.getTime() + 24 * 3600 * 1000);
    return sessions.filter((s) => {
      if (!s.isWorkSession) return false;
      const t = new Date(s.endTime || s.startTime).getTime();
      return t >= start5AM.getTime() && t < next5AM.getTime();
    }).length;
  }

  function renderTimer() {
    const stopwatch = isWorkStopwatch();
    $('time-display').textContent = stopwatch
      ? formatStopwatch(timerState.elapsedMs)
      : formatMMSS(timerState.remainingMs);

    let ratio = 0;
    if (stopwatch) {
      const elapsedSec = Math.floor(timerState.elapsedMs / 1000);
      ratio = elapsedSec > 0 ? ((elapsedSec % 3600) / 3600 || 1) : 0;
    } else {
      ratio = timerState.totalMs > 0 ? (1 - timerState.remainingMs / timerState.totalMs) : 0;
    }
    const offset = RING_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, ratio)));
    const ring = $('ring-progress');
    ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    ring.style.strokeDashoffset = String(offset);
    ring.classList.toggle('break-mode', timerState.mode === 'break');
    ring.classList.toggle('micro-mode', timerState.inMicroBreak);
    ring.classList.toggle('stopwatch-mode', stopwatch && !timerState.inMicroBreak);

    $('mode-work').classList.toggle('active', timerState.mode === 'work');
    $('mode-break').classList.toggle('active', timerState.mode === 'break');

    const btn = $('btn-toggle');
    if (timerState.running) {
      btn.textContent = '⏸ 暫停';
      btn.classList.add('running');
    } else {
      btn.textContent = timerState.mode === 'work' ? '▶ 開始專注' : '▶ 開始休息';
      btn.classList.remove('running');
    }

    const finishBtn = $('btn-finish-stopwatch');
    if (finishBtn) {
      finishBtn.style.display = (stopwatch && timerState.elapsedMs >= 10000) ? '' : 'none';
    }

    if (timerState.inMicroBreak && timerState.microBreakEndAt) {
      const leftSec = Math.max(1, Math.ceil((timerState.microBreakEndAt - Date.now()) / 1000));
      $('state-label').textContent = `微休息倒數中：閉眼 ${leftSec} 秒`;
      $('micro-countdown').textContent = String(leftSec);
    } else if (timerState.running) {
      if (stopwatch) {
        $('state-label').textContent = settings.promptEnabled
          ? '正計時專注中 · 隨機微休息已啟動'
          : '正計時專注中';
      } else {
        $('state-label').textContent = timerState.mode === 'work'
          ? (settings.promptEnabled ? '專注中 · 隨機微休息已啟動' : '專注計時中')
          : '長休息放鬆中';
      }
    } else {
      if (stopwatch) {
        $('state-label').textContent = timerState.elapsedMs >= 10000
          ? '正計時已暫停 · 可點「✓ 完成記錄」存檔'
          : '正計時模式 · 準備開始專注';
      } else {
        $('state-label').textContent = timerState.mode === 'work' ? '準備開始專注' : '準備開始長休息';
      }
    }

    $('badge-today').textContent = `今日完成：${getTodayCompletedCount()} 次`;
    const algoTag = settings.promptAlgorithm === 'adaptive' ? '新算法' : '真隨機';
    $('badge-micro').textContent = settings.promptEnabled
      ? `微休息(${algoTag})：${settings.minInterval}–${settings.maxInterval} 分 / ${settings.microBreakSeconds} 秒`
      : '隨機微休息：已關閉';
  }

  // ==============================
  // GitHub Private Gist Cloud Sync (Sessions + Categorized Voice Library + Custom Random Pools)
  // ==============================
  function normalizeSession(s) {
    return {
      id: String(s.id || generateUUID()).toLowerCase(),
      startTime: new Date(s.startTime).toISOString(),
      endTime: new Date(s.endTime || s.startTime).toISOString(),
      durationMinutes: Number(s.durationMinutes) || 1,
      isWorkSession: s.isWorkSession !== false,
      device: s.device || 'Unknown'
    };
  }

  function mergeSessions(localList, remoteList) {
    const byId = new Map();
    for (const raw of [...remoteList, ...localList]) {
      if (!raw || !raw.startTime) continue;
      const item = normalizeSession(raw);
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    const sorted = Array.from(byId.values()).sort(
      (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
    );
    const deduped = [];
    for (const item of sorted) {
      const last = deduped[deduped.length - 1];
      if (
        last &&
        Math.abs(new Date(last.startTime).getTime() - new Date(item.startTime).getTime()) < 5000 &&
        last.durationMinutes === item.durationMinutes &&
        last.isWorkSession === item.isWorkSession
      ) {
        continue;
      }
      deduped.push(item);
    }
    return deduped;
  }

  function voiceGistFileName(v) {
    return `voice_${v.id}.${v.ext || 'm4a'}.b64`;
  }

  function setSyncPill(state, text) {
    const pill = $('top-sync-btn');
    pill.classList.remove('synced', 'syncing', 'error');
    if (state) pill.classList.add(state);
    $('top-sync-label').textContent = text;
  }

  async function githubFetch(url, token, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error('Token 無效或已過期（401），請確認已勾選 gist 權限');
      if (res.status === 404) throw new Error('找不到該 Gist ID（404），可清空 Gist ID 讓系統自動尋找');
      const txt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${txt.slice(0, 120)}`);
    }
    return res.json();
  }

  async function resolveGistFileContent(fileObj) {
    if (!fileObj) return null;
    if (!fileObj.truncated && typeof fileObj.content === 'string' && fileObj.content.length > 0) {
      return fileObj.content;
    }
    if (fileObj.raw_url) {
      // IMPORTANT: Do NOT send Authorization header to gist.githubusercontent.com!
      // Sending custom headers triggers a CORS OPTIONS preflight which returns 403 Forbidden;
      // raw_url already includes the secret capability hash and allows CORS simple GET (*).
      const res = await fetch(fileObj.raw_url, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`下載雲端音檔失敗 (HTTP ${res.status})`);
      }
      return await res.text();
    }
    return fileObj.content || null;
  }

  function buildLocalVoiceIndexObj() {
    return {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      voices: (voiceMeta.voices || []).map((v) => ({
        id: v.id,
        name: v.name,
        ext: v.ext || 'm4a',
        mime: v.mime || 'audio/mp4',
        sizeBytes: v.sizeBytes || 0,
        createdAt: v.createdAt || new Date().toISOString(),
        category: v.category || 'other'
      })),
      deletedIds: [...new Set(voiceMeta.deletedIds || [])].sort(),
      selections: { ...settings.sounds },
      customPools: { ...(settings.customPools || {}) },
      selectionsUpdatedAt: settings.selectionsUpdatedAt || '1970-01-01T00:00:00Z'
    };
  }

  let isSyncingNow = false;
  async function syncWithCloud(silent = false) {
    const token = (syncConfig.token || '').trim();
    if (!token) {
      setSyncPill('', '本機模式');
      if (!silent) showToast('請先在「設定」填入 GitHub Token 或貼上 Mac 配置碼');
      return;
    }
    if (isSyncingNow) return;
    isSyncingNow = true;
    setSyncPill('syncing', '同步中…');
    $('sync-status-text').textContent = '正在連線至 GitHub 私密 Gist 同步紀錄與語音庫…';

    try {
      let gistId = (syncConfig.gistId || '').trim();

      if (!gistId) {
        const list = await githubFetch('https://api.github.com/gists?per_page=30', token);
        const found = list.find(
          (g) => (g.files && g.files[SESSIONS_FILENAME]) || g.description === GIST_DESCRIPTION
        );
        if (found) {
          gistId = found.id;
          syncConfig.gistId = gistId;
          $('set-gist-id').value = gistId;
          saveSyncConfig();
        } else {
          const initialFiles = {
            [SESSIONS_FILENAME]: {
              content: JSON.stringify(
                { schemaVersion: 1, updatedAt: new Date().toISOString(), sessions: sessions.map(normalizeSession) },
                null,
                2
              )
            },
            [VOICE_INDEX_FILENAME]: {
              content: JSON.stringify(buildLocalVoiceIndexObj(), null, 2)
            }
          };
          for (const v of voiceMeta.voices) {
            const blob = await VoiceDB.get(v.id);
            if (blob && blob.size <= MAX_VOICE_SYNC_BYTES) {
              initialFiles[voiceGistFileName(v)] = { content: arrayBufferToBase64(await blob.arrayBuffer()) };
            }
          }
          const created = await githubFetch('https://api.github.com/gists', token, {
            method: 'POST',
            body: JSON.stringify({
              description: GIST_DESCRIPTION,
              public: false,
              files: initialFiles
            })
          });
          syncConfig.gistId = created.id;
          syncConfig.lastSyncAt = new Date().toISOString();
          $('set-gist-id').value = created.id;
          saveSyncConfig();
          setSyncPill('synced', `已同步 (${sessions.length})`);
          $('sync-status-text').textContent = `已建立私密雲端（${sessions.length} 筆紀錄 · ${voiceMeta.voices.length} 條語音）。`;
          if (!silent) showToast('✅ 已建立雲端並完成同步');
          return;
        }
      }

      const gist = await githubFetch(`https://api.github.com/gists/${gistId}`, token);
      const gistFiles = gist.files || {};

      // 1. Merge Focus Sessions
      let remoteSessions = [];
      if (gistFiles[SESSIONS_FILENAME]) {
        const rawStr = await resolveGistFileContent(gistFiles[SESSIONS_FILENAME], token);
        if (rawStr) {
          const parsed = JSON.parse(rawStr);
          if (Array.isArray(parsed.sessions)) remoteSessions = parsed.sessions;
        }
      }
      const mergedSessions = mergeSessions(sessions, remoteSessions);
      const remoteSessionsNorm = mergeSessions([], remoteSessions);
      sessions = mergedSessions;
      saveSessions();

      // 2. Merge Personal Voice Library + Categories + Custom Pools
      let remoteIndex = null;
      if (gistFiles[VOICE_INDEX_FILENAME]) {
        const rawIdx = await resolveGistFileContent(gistFiles[VOICE_INDEX_FILENAME], token);
        if (rawIdx) {
          try { remoteIndex = JSON.parse(rawIdx); } catch {}
        }
      }

      const mergedDeletedSet = new Set([
        ...(voiceMeta.deletedIds || []),
        ...((remoteIndex && remoteIndex.deletedIds) || [])
      ]);

      for (const delId of mergedDeletedSet) {
        if (voiceObjectUrls[delId]) {
          URL.revokeObjectURL(voiceObjectUrls[delId]);
          delete voiceObjectUrls[delId];
        }
        await VoiceDB.delete(delId).catch(() => {});
      }

      const mergedVoiceMap = new Map();
      // Prefer remote category/meta if present, fall back to local
      for (const v of [...((remoteIndex && remoteIndex.voices) || []), ...(voiceMeta.voices || [])]) {
        if (v && v.id && !mergedDeletedSet.has(v.id) && !mergedVoiceMap.has(v.id)) {
          mergedVoiceMap.set(v.id, Object.assign({ category: 'other' }, v));
        }
      }
      const candidateVoices = Array.from(mergedVoiceMap.values()).sort(
        (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
      );

      // Check which voices already exist locally vs need download
      const existingRows = await VoiceDB.getAll();
      const localBlobMap = new Map();
      for (const r of existingRows) {
        if (r && r.blob) localBlobMap.set(r.id, r.blob);
      }

      const missingVoices = candidateVoices.filter((v) => !localBlobMap.has(v.id) && gistFiles[voiceGistFileName(v)]);
      let downloadedCount = 0;

      // Parallel download in batches of 6 for fast 78+ voice sync!
      const CONCURRENCY = 6;
      for (let i = 0; i < missingVoices.length; i += CONCURRENCY) {
        const batch = missingVoices.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (v) => {
            const gf = gistFiles[voiceGistFileName(v)];
            const b64 = await resolveGistFileContent(gf);
            if (b64) {
              const blob = base64ToBlob(b64, v.mime);
              await VoiceDB.put(v.id, blob);
              localBlobMap.set(v.id, blob);
            }
            downloadedCount++;
            setSyncPill('syncing', `下載語音 ${downloadedCount}/${missingVoices.length}`);
            $('sync-status-text').textContent = `正在高速下載語音庫 (${downloadedCount}/${missingVoices.length})…`;
          })
        );
      }

      const finalVoices = [];
      for (const v of candidateVoices) {
        const blob = localBlobMap.get(v.id);
        if (blob) {
          if (!voiceObjectUrls[v.id]) {
            voiceObjectUrls[v.id] = URL.createObjectURL(blob);
          }
          finalVoices.push(v);
        }
      }

      voiceMeta.voices = finalVoices;
      voiceMeta.deletedIds = Array.from(mergedDeletedSet).sort();
      saveVoiceMeta();

      if (
        remoteIndex &&
        remoteIndex.selectionsUpdatedAt &&
        remoteIndex.selectionsUpdatedAt > (settings.selectionsUpdatedAt || '1970-01-01T00:00:00Z')
      ) {
        if (remoteIndex.selections) {
          for (const ev of SOUND_EVENTS) {
            if (remoteIndex.selections[ev.key]) {
              settings.sounds[ev.key] = remoteIndex.selections[ev.key];
            }
          }
        }
        if (remoteIndex.customPools) {
          settings.customPools = { ...remoteIndex.customPools };
        }
        settings.selectionsUpdatedAt = remoteIndex.selectionsUpdatedAt;
      }

      const validVoiceIds = new Set(finalVoices.map((v) => v.id));
      const validVoiceVals = new Set(finalVoices.map((v) => `voice:${v.id}`));
      for (const ev of SOUND_EVENTS) {
        const cur = settings.sounds[ev.key];
        if (cur && cur.startsWith('voice:') && !validVoiceVals.has(cur)) {
          settings.sounds[ev.key] = ev.defaultSound;
        }
        if (Array.isArray(settings.customPools[ev.key])) {
          settings.customPools[ev.key] = settings.customPools[ev.key].filter((id) => validVoiceIds.has(id));
        }
      }
      saveSettings();

      // 3. Incremental PATCH back to Gist
      const patchFiles = {};

      if (JSON.stringify(mergedSessions) !== JSON.stringify(remoteSessionsNorm) || !gistFiles[SESSIONS_FILENAME]) {
        patchFiles[SESSIONS_FILENAME] = {
          content: JSON.stringify(
            { schemaVersion: 1, updatedAt: new Date().toISOString(), sessions: mergedSessions },
            null,
            2
          )
        };
      }

      for (const v of finalVoices) {
        const fname = voiceGistFileName(v);
        if (!gistFiles[fname]) {
          const blob = await VoiceDB.get(v.id);
          if (blob && blob.size <= MAX_VOICE_SYNC_BYTES) {
            patchFiles[fname] = { content: arrayBufferToBase64(await blob.arrayBuffer()) };
          }
        }
      }

      for (const fname of Object.keys(gistFiles)) {
        if (fname.startsWith('voice_') && fname.endsWith('.b64')) {
          const isDel = voiceMeta.deletedIds.some((delId) => fname.startsWith(`voice_${delId}.`));
          if (isDel) patchFiles[fname] = null;
        }
      }

      const finalIdx = buildLocalVoiceIndexObj();
      const idxChanged =
        !remoteIndex ||
        JSON.stringify(remoteIndex.voices || []) !== JSON.stringify(finalIdx.voices) ||
        JSON.stringify(remoteIndex.deletedIds || []) !== JSON.stringify(finalIdx.deletedIds) ||
        JSON.stringify(remoteIndex.selections || {}) !== JSON.stringify(finalIdx.selections) ||
        JSON.stringify(remoteIndex.customPools || {}) !== JSON.stringify(finalIdx.customPools) ||
        (remoteIndex.selectionsUpdatedAt || '') < finalIdx.selectionsUpdatedAt;

      if (idxChanged) {
        patchFiles[VOICE_INDEX_FILENAME] = { content: JSON.stringify(finalIdx, null, 2) };
      }

      if (Object.keys(patchFiles).length > 0) {
        await githubFetch(`https://api.github.com/gists/${gistId}`, token, {
          method: 'PATCH',
          body: JSON.stringify({ files: patchFiles })
        });
      }

      syncConfig.lastSyncAt = new Date().toISOString();
      saveSyncConfig();
      const timeStr = new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
      setSyncPill('synced', `已同步 (${mergedSessions.length})`);
      $('sync-status-text').textContent = `同步完成（${mergedSessions.length} 筆紀錄 · ${finalVoices.length} 條語音 · ${timeStr}）。`;
      renderTimer();
      renderStats();
      renderSoundSettings();
      if (!silent) showToast(`✅ 同步成功！${mergedSessions.length} 筆紀錄 · ${finalVoices.length} 條語音`);
    } catch (err) {
      console.error('Sync error:', err);
      setSyncPill('error', '同步失敗');
      $('sync-status-text').textContent = `同步失敗：${err.message}`;
      if (!silent) showToast(`❌ ${err.message}`);
    } finally {
      isSyncingNow = false;
    }
  }

  function applyConfigCode(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return false;
    let b64 = trimmed;
    if (b64.startsWith('FOCUSSYNC:')) b64 = b64.slice('FOCUSSYNC:'.length);
    try {
      const obj = JSON.parse(atob(b64));
      if (!obj.token) return false;
      syncConfig.enabled = true;
      syncConfig.token = obj.token;
      if (obj.gistId) syncConfig.gistId = obj.gistId;
      saveSyncConfig();
      hydrateSettingsUI();
      showToast('✅ 已匯入 Mac 同步配置，開始下載紀錄與語音庫…');
      syncWithCloud(false);
      return true;
    } catch {
      return false;
    }
  }

  // ==============================
  // Statistics Dashboard
  // ==============================
  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function startOfWeek(d) {
    const diff = (d.getDay() + 6) % 7;
    const s = startOfDay(d);
    s.setDate(s.getDate() - diff);
    return s;
  }

  function formatDurationShort(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}小時${m}分鐘` : `${m}分鐘`;
  }

  function calculateStreak(workSessions) {
    const daySet = new Set(
      workSessions.map((s) => {
        const d = new Date(s.startTime);
        return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      })
    );
    let streak = 0;
    const cursor = startOfDay(new Date());
    while (true) {
      const key = `${cursor.getFullYear()}-${cursor.getMonth()}-${cursor.getDate()}`;
      if (!daySet.has(key)) break;
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function canGoNextPeriod() {
    const now = new Date();
    const cur = statsState.currentDate;
    if (statsState.period === 'day') return startOfDay(cur) < startOfDay(now);
    if (statsState.period === 'week') return startOfWeek(cur) < startOfWeek(now);
    if (statsState.period === 'month') {
      return cur.getFullYear() < now.getFullYear() || (cur.getFullYear() === now.getFullYear() && cur.getMonth() < now.getMonth());
    }
    return cur.getFullYear() < now.getFullYear();
  }

  function navigatePeriod(delta) {
    const d = new Date(statsState.currentDate);
    if (statsState.period === 'day') d.setDate(d.getDate() + delta);
    else if (statsState.period === 'week') d.setDate(d.getDate() + delta * 7);
    else if (statsState.period === 'month') d.setMonth(d.getMonth() + delta);
    else d.setFullYear(d.getFullYear() + delta);
    statsState.currentDate = d;
    renderStats();
  }

  function renderStats() {
    const workSessions = sessions.filter((s) => s.isWorkSession !== false);
    const cur = statsState.currentDate;
    let points = [];
    let title = '';

    if (statsState.period === 'day') {
      const dayStart = startOfDay(cur);
      title = `${cur.getFullYear()}年${cur.getMonth() + 1}月${cur.getDate()}日`;
      for (let h = 0; h < 24; h++) {
        const s0 = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), h).getTime();
        const s1 = s0 + 3600 * 1000;
        const matched = workSessions.filter((s) => {
          const t = new Date(s.startTime).getTime();
          return t >= s0 && t < s1;
        });
        const val = statsState.unit === 'time'
          ? matched.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0)
          : matched.length;
        points.push({ label: h % 3 === 0 ? String(h).padStart(2, '0') : '', rawLabel: `${h}:00`, value: val });
      }
    } else if (statsState.period === 'week') {
      const wStart = startOfWeek(cur);
      const wEnd = new Date(wStart);
      wEnd.setDate(wEnd.getDate() + 6);
      title = `${wStart.getMonth() + 1}/${wStart.getDate()} - ${wEnd.getMonth() + 1}/${wEnd.getDate()}`;
      const names = ['一', '二', '三', '四', '五', '六', '日'];
      for (let i = 0; i < 7; i++) {
        const s0 = new Date(wStart.getFullYear(), wStart.getMonth(), wStart.getDate() + i).getTime();
        const s1 = s0 + 24 * 3600 * 1000;
        const matched = workSessions.filter((s) => {
          const t = new Date(s.startTime).getTime();
          return t >= s0 && t < s1;
        });
        const val = statsState.unit === 'time'
          ? matched.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0)
          : matched.length;
        points.push({ label: `週${names[i]}`, rawLabel: `週${names[i]}`, value: val });
      }
    } else if (statsState.period === 'month') {
      const y = cur.getFullYear(), m = cur.getMonth();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      title = `${y}年${m + 1}月`;
      for (let d = 1; d <= daysInMonth; d++) {
        const s0 = new Date(y, m, d).getTime();
        const s1 = new Date(y, m, d + 1).getTime();
        const matched = workSessions.filter((s) => {
          const t = new Date(s.startTime).getTime();
          return t >= s0 && t < s1;
        });
        const val = statsState.unit === 'time'
          ? matched.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0)
          : matched.length;
        points.push({ label: (d === 1 || d % 5 === 0) ? String(d) : '', rawLabel: `${m + 1}/${d}`, value: val });
      }
    } else {
      const y = cur.getFullYear();
      title = `${y}年`;
      for (let m = 0; m < 12; m++) {
        const s0 = new Date(y, m, 1).getTime();
        const s1 = new Date(y, m + 1, 1).getTime();
        const matched = workSessions.filter((s) => {
          const t = new Date(s.startTime).getTime();
          return t >= s0 && t < s1;
        });
        const val = statsState.unit === 'time'
          ? matched.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0)
          : matched.length;
        points.push({ label: `${m + 1}月`, rawLabel: `${m + 1}月`, value: val });
      }
    }

    const periodSum = points.reduce((a, p) => a + p.value, 0);
    const maxVal = Math.max(1, ...points.map((p) => p.value));

    $('stats-date-label').textContent = title;
    $('stats-total-label').textContent = statsState.unit === 'time' ? formatDurationShort(periodSum) : `${periodSum} 次`;
    $('stats-next').disabled = !canGoNextPeriod();

    const chart = $('chart-box');
    chart.innerHTML = '';
    for (const pt of points) {
      const col = document.createElement('div');
      col.className = 'bar-col';
      col.title = `${pt.rawLabel}: ${statsState.unit === 'time' ? pt.value + ' 分鐘' : pt.value + ' 次'}`;
      const pct = pt.value > 0 ? Math.max(6, Math.round((pt.value / maxVal) * 100)) : 0;
      col.innerHTML = `
        <div class="bar-track">
          <div class="bar-fill" style="height:${pct}%"></div>
        </div>
        <div class="bar-label">${pt.label}</div>
      `;
      chart.appendChild(col);
    }

    const totalCount = workSessions.length;
    const totalMinutes = workSessions.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0);
    const avg = totalCount > 0 ? Math.round(totalMinutes / totalCount) : 0;
    const streak = calculateStreak(workSessions);

    $('sum-sessions').textContent = String(totalCount);
    $('sum-minutes').textContent = formatDurationShort(totalMinutes);
    $('sum-avg').textContent = String(avg);
    $('sum-streak').textContent = String(streak);

    const listEl = $('session-list');
    const recent = [...workSessions].sort((a, b) => new Date(b.startTime) - new Date(a.startTime)).slice(0, 15);
    if (recent.length === 0) {
      listEl.innerHTML = '<div style="font-size:13px;color:var(--text-secondary);text-align:center;padding:12px 0;">尚無專注紀錄</div>';
    } else {
      listEl.innerHTML = '';
      for (const s of recent) {
        const dt = new Date(s.startTime);
        const dtStr = `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
        const dev = s.device || 'Mac';
        const icon = /mac/i.test(dev) ? '💻' : '📱';
        const row = document.createElement('div');
        row.className = 'session-item';
        row.innerHTML = `
          <div>
            <strong>${formatDurationShort(s.durationMinutes)}</strong>
            <span style="color:var(--text-secondary);margin-left:8px;font-size:12px;">${dtStr}</span>
          </div>
          <span class="device-tag">${icon} ${dev}</span>
        `;
        listEl.appendChild(row);
      }
    }
  }

  // ==============================
  // Settings & Categorized Personal Voice Library UI
  // ==============================
  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderSoundSettings() {
    const card = $('sound-settings-card');
    card.innerHTML = '';

    const sortOrder = settings.voiceSortOrder || 'name_asc';
    const allVoices = sortVoiceList(voiceMeta.voices || [], sortOrder);
    const filteredVoices = selectedLibCategory === 'all'
      ? allVoices
      : allVoices.filter((v) => (v.category || 'other') === selectedLibCategory);
    const dupCount = getDuplicateVoiceCount();

    // 1. Personal Voice Library Manager with Category Filter Pills
    const libBlock = document.createElement('div');
    libBlock.className = 'setting-row';
    libBlock.style.flexDirection = 'column';
    libBlock.style.alignItems = 'stretch';

    const pillsHtml = [
      `<button class="cat-pill ${selectedLibCategory === 'all' ? 'active' : ''}" data-cat-filter="all" type="button">全部(${allVoices.length})</button>`,
      ...VOICE_CATEGORIES.map((c) => {
        const cnt = allVoices.filter((v) => (v.category || 'other') === c.id).length;
        return `<button class="cat-pill ${selectedLibCategory === c.id ? 'active' : ''}" data-cat-filter="${c.id}" type="button">${c.short}${cnt > 0 ? `(${cnt})` : ''}</button>`;
      })
    ].join('');

    const addBtnText = selectedLibCategory === 'all'
      ? '＋ 批量上傳'
      : `＋ 加到${getCategoryInfo(selectedLibCategory).short}`;

    const voiceRowsHtml = filteredVoices.length === 0
      ? `<div class="setting-desc" style="margin-top:8px;">${
          selectedLibCategory === 'all'
            ? '在 Mac 加入並分類的語音同步後會自動出現在這裡，也可直接從手機批量上傳。'
            : `「${getCategoryInfo(selectedLibCategory).label}」目前尚無語音。`
        }</div>`
      : `<div class="voice-scroll">${filteredVoices.map((v) => {
          const catOpts = VOICE_CATEGORIES.map(
            (c) => `<option value="${c.id}" ${(v.category || 'other') === c.id ? 'selected' : ''}>${c.short}</option>`
          ).join('');
          return `
            <div class="session-item" style="padding:7px 9px;gap:6px;">
              <div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;">
                <button class="btn btn-secondary btn-sm" data-lib-play="${escapeHtml(v.id)}" type="button" style="padding:4px 7px;">▶</button>
                <span style="font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(v.name)}</span>
              </div>
              <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
                <select data-lib-cat="${escapeHtml(v.id)}" style="padding:3px 5px;font-size:11px;">${catOpts}</select>
                <span style="font-size:10px;color:var(--text-secondary);">${formatBytes(v.sizeBytes)}</span>
                <button class="btn btn-danger btn-sm" data-lib-del="${escapeHtml(v.id)}" type="button" style="padding:4px 7px;">✕</button>
              </div>
            </div>
          `;
        }).join('')}</div>`;

    const sortOptsHtml = [
      { id: 'name_asc', label: '排序：名稱 A→Z' },
      { id: 'name_desc', label: '排序：名稱 Z→A' },
      { id: 'newest', label: '排序：最新加入' },
      { id: 'oldest', label: '排序：最早加入' }
    ]
      .map((o) => `<option value="${o.id}" ${sortOrder === o.id ? 'selected' : ''}>${o.label}</option>`)
      .join('');

    libBlock.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div class="setting-label">🎙 我的語音庫（${allVoices.length}）</div>
        <button id="btn-lib-add" class="btn btn-primary btn-sm" type="button">${addBtnText}</button>
        <input id="lib-file-input" class="hidden-file" type="file" multiple accept="audio/*,.mp3,.wav,.m4a,.aiff,.ogg" />
      </div>
      <div class="cat-pills">${pillsHtml}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;">
        <select id="sel-lib-sort" style="padding:5px 8px;font-size:12px;">${sortOptsHtml}</select>
        ${dupCount > 0 ? `<button id="btn-lib-dedup" class="btn btn-secondary btn-sm" type="button" style="color:var(--amber);padding:5px 9px;font-size:12px;">✨ 一鍵去重(${dupCount})</button>` : ''}
      </div>
      ${voiceRowsHtml}
    `;
    card.appendChild(libBlock);

    libBlock.querySelector('#sel-lib-sort').addEventListener('change', (e) => {
      settings.voiceSortOrder = e.target.value;
      saveSettings();
      renderSoundSettings();
    });
    const dedupBtn = libBlock.querySelector('#btn-lib-dedup');
    if (dedupBtn) {
      dedupBtn.addEventListener('click', () => removeDuplicateVoices());
    }

    libBlock.querySelector('#btn-lib-add').addEventListener('click', () => {
      libBlock.querySelector('#lib-file-input').click();
    });
    libBlock.querySelector('#lib-file-input').addEventListener('change', (e) => {
      importVoiceFilesFromInput(e.target.files, selectedLibCategory);
      e.target.value = '';
    });
    libBlock.querySelectorAll('[data-cat-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedLibCategory = btn.getAttribute('data-cat-filter');
        renderSoundSettings();
      });
    });
    libBlock.querySelectorAll('[data-lib-play]').forEach((btn) => {
      btn.addEventListener('click', () => playVoiceById(btn.getAttribute('data-lib-play')));
    });
    libBlock.querySelectorAll('[data-lib-cat]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        updateVoiceCategory(e.target.getAttribute('data-lib-cat'), e.target.value);
      });
    });
    libBlock.querySelectorAll('[data-lib-del]').forEach((btn) => {
      btn.addEventListener('click', () => deleteVoiceFromLibrary(btn.getAttribute('data-lib-del')));
    });

    // 2. 5-slot dropdowns (🎲 Random Personal Voices / 🎙 Single Voice / 🔔 Classic Built-in)
    for (const ev of SOUND_EVENTS) {
      const curVal = settings.sounds[ev.key] || ev.defaultSound;
      const isCustomRand = curVal === RANDOM_CUSTOM_VALUE;
      const poolIds = getValidPoolIds(ev.key);

      const row = document.createElement('div');
      row.className = 'setting-row';
      row.style.flexDirection = 'column';
      row.style.alignItems = 'stretch';

      let randomGroup = '';
      if (allVoices.length > 0) {
        const catRandOpts = VOICE_CATEGORIES
          .map((c) => {
            const cnt = allVoices.filter((v) => (v.category || 'other') === c.id).length;
            if (cnt === 0) return '';
            const val = `random:cat:${c.id}`;
            return `<option value="${val}" ${curVal === val ? 'selected' : ''}>🎲 僅「${c.label}」隨機 (${cnt}句)</option>`;
          })
          .join('');
        randomGroup = `
          <optgroup label="🎲 隨機抽播（僅我的語音）">
            <option value="${RANDOM_ALL_VALUE}" ${curVal === RANDOM_ALL_VALUE ? 'selected' : ''}>🎲 全部我的語音隨機 (${allVoices.length}句)</option>
            ${catRandOpts}
            <option value="${RANDOM_CUSTOM_VALUE}" ${isCustomRand ? 'selected' : ''}>🎲 自訂隨機清單 (已選${poolIds.length}句)</option>
          </optgroup>
        `;
      }

      const singleVoiceGroup = allVoices.length > 0
        ? `<optgroup label="🎙 指定單一語音">${allVoices.map((v) => {
            const cShort = getCategoryInfo(v.category || 'other').short;
            return `<option value="voice:${escapeHtml(v.id)}" ${curVal === `voice:${v.id}` ? 'selected' : ''}>🎙 [${cShort}] ${escapeHtml(v.name)}</option>`;
          }).join('')}</optgroup>`
        : '';

      const builtinGroup = `<optgroup label="🔔 經典內建音效">${BUILTIN_SOUNDS.map(
        (s) => `<option value="${s.id}" ${curVal === s.id ? 'selected' : ''}>${s.label}</option>`
      ).join('')}</optgroup>`;

      const showPool = isCustomRand && expandedCustomPoolSlots.has(ev.key);
      const poolHtml = showPool ? `
        <div class="pool-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="font-size:11px;color:var(--text-secondary);">勾選「${ev.title}」要隨機抽播的語音（已選 ${poolIds.length} 句）</span>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-secondary btn-sm" data-pool-all="${ev.key}" type="button" style="padding:3px 7px;font-size:11px;">全選</button>
              <button class="btn btn-secondary btn-sm" data-pool-clear="${ev.key}" type="button" style="padding:3px 7px;font-size:11px;">清空</button>
            </div>
          </div>
          <div class="voice-scroll" style="max-height:140px;margin-top:2px;">
            ${allVoices.map((v) => {
              const checked = poolIds.includes(v.id);
              const cShort = getCategoryInfo(v.category || 'other').short;
              return `
                <label class="pool-check-item">
                  <input type="checkbox" data-pool-toggle="${ev.key}" data-voice-id="${escapeHtml(v.id)}" ${checked ? 'checked' : ''} />
                  <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">[${cShort}] ${escapeHtml(v.name)}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      ` : '';

      row.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div class="setting-info">
            <div class="setting-label">${ev.title}</div>
            <div class="setting-desc">${ev.desc}</div>
          </div>
          <div class="sound-controls">
            ${isCustomRand ? `<button class="btn btn-secondary btn-sm" data-pool-expand="${ev.key}" type="button">${showPool ? '收起' : '勾選'}</button>` : ''}
            <select data-sound-select="${ev.key}" style="max-width:155px;">${randomGroup}${singleVoiceGroup}${builtinGroup}</select>
            <button class="btn btn-secondary btn-sm" data-sound-preview="${ev.key}" type="button" title="隨機模式下連點可聽不同語音">▶</button>
          </div>
        </div>
        ${poolHtml}
      `;
      card.appendChild(row);
    }

    card.querySelectorAll('[data-sound-select]').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const key = e.target.getAttribute('data-sound-select');
        const val = e.target.value;
        settings.sounds[key] = val;
        settings.selectionsUpdatedAt = new Date().toISOString();
        if (val === RANDOM_CUSTOM_VALUE) expandedCustomPoolSlots.add(key);
        else expandedCustomPoolSlots.delete(key);
        saveSettings();
        renderSoundSettings();
        playEventSound(key);
        if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
      });
    });

    card.querySelectorAll('[data-sound-preview]').forEach((btn) => {
      btn.addEventListener('click', () => playEventSound(btn.getAttribute('data-sound-preview')));
    });

    card.querySelectorAll('[data-pool-expand]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-pool-expand');
        if (expandedCustomPoolSlots.has(key)) expandedCustomPoolSlots.delete(key);
        else expandedCustomPoolSlots.add(key);
        renderSoundSettings();
      });
    });

    card.querySelectorAll('[data-pool-toggle]').forEach((cb) => {
      cb.addEventListener('change', (e) => {
        toggleVoiceInCustomPool(e.target.getAttribute('data-pool-toggle'), e.target.getAttribute('data-voice-id'));
      });
    });

    card.querySelectorAll('[data-pool-all]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setCustomPoolIds(btn.getAttribute('data-pool-all'), allVoices.map((v) => v.id));
      });
    });

    card.querySelectorAll('[data-pool-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setCustomPoolIds(btn.getAttribute('data-pool-clear'), []);
      });
    });
  }

  function applyTheme() {
    document.body.classList.remove('theme-auto', 'theme-dark', 'theme-light');
    document.body.classList.add(`theme-${settings.theme || 'auto'}`);
  }

  function hydrateSettingsUI() {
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
      setSyncPill('synced', `雲端 (${sessions.length})`);
    } else {
      setSyncPill('', '本機模式');
    }
    applyTheme();
    renderModePresets();
  }

  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === `page-${tab}`));
        if (tab === 'stats') {
          renderStats();
          if (syncConfig.enabled && syncConfig.token) syncWithCloud(true);
        }
      });
    });

    $('quick-mode-select').addEventListener('change', (e) => {
      if (e.target.value) applyModePreset(e.target.value);
    });
    $('mode-work').addEventListener('click', () => resetTimer('work'));
    $('mode-break').addEventListener('click', () => resetTimer('break'));
    $('btn-toggle').addEventListener('click', () => (timerState.running ? pauseTimer() : startTimer()));
    $('btn-finish-stopwatch').addEventListener('click', () => finishStopwatchSession());
    $('btn-reset').addEventListener('click', () => resetTimer(timerState.mode));
    $('btn-skip-micro').addEventListener('click', () => endMicroBreak(false));
    $('btn-test-micro').addEventListener('click', () => {
      unlockAudioElements();
      triggerMicroBreak(Date.now());
      if (!timerState.running) {
        const previewEnd = Date.now() + settings.microBreakSeconds * 1000;
        const previewHandle = setInterval(() => {
          if (!timerState.inMicroBreak) {
            clearInterval(previewHandle);
            return;
          }
          const left = Math.ceil((previewEnd - Date.now()) / 1000);
          if (left <= 0) {
            clearInterval(previewHandle);
            endMicroBreak(true);
          } else {
            $('micro-countdown').textContent = String(left);
            $('state-label').textContent = `微休息試跑中：${left} 秒`;
          }
        }, 250);
      }
    });

    document.querySelectorAll('#period-segment .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#period-segment .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        statsState.period = btn.getAttribute('data-period');
        renderStats();
      });
    });
    $('stats-unit').addEventListener('change', (e) => {
      statsState.unit = e.target.value;
      renderStats();
    });
    $('stats-prev').addEventListener('click', () => navigatePeriod(-1));
    $('stats-next').addEventListener('click', () => {
      if (canGoNextPeriod()) navigatePeriod(1);
    });
    $('btn-stats-sync').addEventListener('click', () => syncWithCloud(false));
    $('top-sync-btn').addEventListener('click', () => {
      if (syncConfig.enabled && syncConfig.token) syncWithCloud(false);
      else document.querySelector('.tab-btn[data-tab="settings"]').click();
    });

    $('set-work-min').addEventListener('change', (e) => {
      settings.workMinutes = Math.max(1, Math.min(240, parseInt(e.target.value, 10) || 90));
      e.target.value = settings.workMinutes;
      saveSettings();
      markManualParameterEdit();
      if (!timerState.running && timerState.mode === 'work') resetTimer('work');
    });
    $('set-break-min').addEventListener('change', (e) => {
      settings.breakMinutes = Math.max(1, Math.min(120, parseInt(e.target.value, 10) || 20));
      e.target.value = settings.breakMinutes;
      saveSettings();
      markManualParameterEdit();
      if (!timerState.running && timerState.mode === 'break') resetTimer('break');
    });
    $('set-stopwatch').addEventListener('change', (e) => {
      settings.stopwatchMode = e.target.checked;
      saveSettings();
      const workRow = $('row-work-min');
      if (workRow) workRow.classList.toggle('dimmed', settings.stopwatchMode);
      markManualParameterEdit();
      resetTimer('work');
    });
    $('set-prompt-enabled').addEventListener('change', (e) => {
      settings.promptEnabled = e.target.checked;
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-min-interval').addEventListener('change', (e) => {
      settings.minInterval = Math.max(1, Math.min(60, parseInt(e.target.value, 10) || 3));
      if (settings.minInterval > settings.maxInterval) {
        settings.maxInterval = settings.minInterval;
        $('set-max-interval').value = settings.maxInterval;
      }
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-max-interval').addEventListener('change', (e) => {
      settings.maxInterval = Math.max(settings.minInterval, Math.min(60, parseInt(e.target.value, 10) || 5));
      e.target.value = settings.maxInterval;
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-algorithm').addEventListener('change', (e) => {
      settings.promptAlgorithm = e.target.value;
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-micro-sec').addEventListener('change', (e) => {
      settings.microBreakSeconds = Math.max(3, Math.min(120, parseInt(e.target.value, 10) || 10));
      e.target.value = settings.microBreakSeconds;
      saveSettings();
      markManualParameterEdit();
      renderTimer();
    });
    $('set-blackout').addEventListener('change', (e) => {
      settings.blackoutEnabled = e.target.checked;
      saveSettings();
    });
    $('set-keepalive').addEventListener('change', (e) => {
      settings.keepaliveEnabled = e.target.checked;
      saveSettings();
      if (timerState.running) {
        settings.keepaliveEnabled ? startKeepalive() : stopKeepalive();
      }
    });
    $('set-ambient-type').addEventListener('change', (e) => {
      settings.ambientType = e.target.value;
      saveSettings();
      if (timerState.running && settings.keepaliveEnabled) startKeepalive();
    });
    $('set-wakelock').addEventListener('change', (e) => {
      settings.wakeLockEnabled = e.target.checked;
      saveSettings();
      if (timerState.running) {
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

    $('btn-add-demo').addEventListener('click', () => {
      const now = Date.now();
      sessions.push({
        id: generateUUID(),
        startTime: new Date(now - 60 * 1000).toISOString(),
        endTime: new Date(now).toISOString(),
        durationMinutes: 1,
        isWorkSession: true,
        device: syncConfig.deviceName || detectDefaultDeviceName()
      });
      saveSessions();
      renderTimer();
      renderStats();
      showToast('已寫入 1 分鐘測試紀錄');
      if (syncConfig.enabled && syncConfig.token) syncWithCloud(false);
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
        sessions = mergeSessions(sessions, arr);
        saveSessions();
        renderTimer();
        renderStats();
        showToast(`✅ 已匯入並合併，共 ${sessions.length} 筆紀錄`);
      } catch (err) {
        showToast('❌ 匯入失敗：' + err.message);
      }
    });
  }

  function checkUrlHashImport() {
    if (location.hash && location.hash.startsWith('#sync=')) {
      const b64 = decodeURIComponent(location.hash.slice('#sync='.length));
      if (applyConfigCode(b64)) {
        history.replaceState(null, '', location.pathname + location.search);
      }
    }
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  hydrateSettingsUI();
  bindEvents();
  initVoiceLibrary();
  renderTimer();
  renderStats();
  checkUrlHashImport();
  if (syncConfig.enabled && syncConfig.token) {
    syncWithCloud(true);
  }
})();
