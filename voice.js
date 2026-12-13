'use strict';
/* Shared wire values come from app.js. Playback volume and shuffle history stay on this device. */
window.createFocusVoices = function createFocusVoices({
  $, VoiceDB, chimeAudio, voiceObjectUrls, VOICE_CATEGORIES, SOUND_EVENTS, BUILTIN_SOUNDS,
  RANDOM_ALL_VALUE, RANDOM_CUSTOM_VALUE, MAX_VOICE_SYNC_BYTES, settings, voiceMeta,
  saveSettings, saveVoiceMeta, markSoundSlotUpdated, formatBytes, guessExtAndMime,
  getCategoryInfo, generateUUID, escapeHtml, showToast
}) {

  const card = $('sound-settings-card');
  const byName = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });
  const nameKey = name => String(name).normalize('NFC').toLowerCase().trim();
  const categoryOf = voice => getCategoryInfo(voice.category).id;
  const eventFor = key => SOUND_EVENTS.find(e => e.key === key);
  const poolFor = key => new Set(settings.customPools[key] || []);
  const shuffleBags = new Map();
  const failedURLs = new Set();
  const bulkSelection = new Set();
  let editingSlot = '';
  let category = 'all';
  let visibleVoices = [];
  let busy = false;

  async function initVoiceLibrary() {
    try {
      const rows = await VoiceDB.getAll();
      const ids = new Set(voiceMeta.voices.map(v => v.id));
      for (const { id, blob } of rows) {
        if (ids.has(id) && blob?.size && !voiceObjectUrls[id]) {
          voiceObjectUrls[id] = URL.createObjectURL(blob);
        }
      }
      // A missing local blob can be restored by sync. Keep its metadata and pool memberships.
    } catch {
      showToast('無法開啟本機語音庫，請確認瀏覽器允許儲存資料。');
    }
    renderSoundSettings();
  }

  function canPlay(v) {
    return Boolean(voiceObjectUrls[v.id]) && !failedURLs.has(voiceObjectUrls[v.id]);
  }

  function candidatesFor(key) {
    const value = settings.sounds[key];
    const pool = poolFor(key);
    return voiceMeta.voices.filter(v => canPlay(v) && (
      value === RANDOM_ALL_VALUE ||
      (value === RANDOM_CUSTOM_VALUE && pool.has(v.id)) ||
      value === 'random:cat:' + categoryOf(v)
    ));
  }

  // Draw every available clip once. A changed sort order must not restart an unfinished round.
  function draw(candidates, key) {
    if (!candidates.length) return null;
    const signature = JSON.stringify(candidates.map(v => v.id).sort());
    const previous = shuffleBags.get(key);
    let bag = previous;
    if (!bag || bag.signature !== signature || !bag.queue.length) {
      const queue = [...candidates];
      for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [queue[i], queue[j]] = [queue[j], queue[i]];
      }
      const end = queue.length - 1;
      if (end > 0 && queue[end].id === previous?.last) {
        const other = Math.floor(Math.random() * end);
        [queue[end], queue[other]] = [queue[other], queue[end]];
      }
      bag = { signature, queue };
      shuffleBags.set(key, bag);
    }
    const chosen = bag.queue.pop();
    bag.last = chosen.id;
    return chosen;
  }

  let gain = null;
  let nativeVolume;
  let generation = 0;
  let playing = null;
  const volume = () => Number.isFinite(settings.voiceVolume)
    ? Math.max(0, Math.min(1, settings.voiceVolume)) : 1;

  function applyVolume() {
    const level = volume();
    chimeAudio.muted = level === 0;
    // Some mobile browsers silently ignore HTMLMediaElement.volume. Probe before playback
    // and keep the original <audio> path when it works, including background playback.
    if (nativeVolume === undefined) {
      try {
        chimeAudio.volume = 0.37;
        nativeVolume = Math.abs(chimeAudio.volume - 0.37) < 0.001;
        chimeAudio.volume = 1;
      } catch { nativeVolume = false; }
    }
    if (nativeVolume) {
      chimeAudio.volume = level;
    } else if (gain || (level < 1 && level > 0)) {
      try {
        if (!gain) {
          const Context = window.AudioContext || window.webkitAudioContext;
          const context = new Context();
          const node = context.createGain();
          node.gain.value = level;
          node.connect(context.destination);
          context.createMediaElementSource(chimeAudio).connect(node);
          gain = node;
        }
        gain.gain.value = level;
        if (gain.context.state !== 'running') {
          gain.context.resume().catch(() => showToast('請回到網頁點一下試聽，重新啟用音訊。'));
        }
      } catch {
        // Never emit full-volume audio if attenuating it failed.
        chimeAudio.muted = true;
        showToast('無法調整提示音量，已暫停播放。請重新開啟網頁。');
        return false;
      }
    }
    return level > 0;
  }

  function updatePlaybackUI() {
    if (!$('voice-playing')) return;
    $('voice-playing').toggleAttribute('data-active', Boolean(playing?.preview));
    $('voice-playing').textContent = playing?.preview ? '試聽中 · ' + playing.name : '僅套用於本機，背景音量不變。';
    $('btn-voice-stop').disabled = !playing;
    for (const button of card.querySelectorAll('[data-lib-play]')) {
      const active = playing?.source === button.dataset.libPlay;
      if (button.getAttribute('aria-pressed') === String(active)) continue;
      button.textContent = active ? '■' : '▶';
      button.setAttribute('aria-pressed', String(active));
    }
    for (const button of card.querySelectorAll('[data-sound-preview]')) {
      const active = playing?.source === button.dataset.soundPreview;
      button.textContent = active ? '停止' : '試聽';
      button.setAttribute('aria-label', button.textContent + eventFor(button.dataset.soundPreview).title);
    }
  }

  function stopChime() {
    ++generation;
    chimeAudio.pause();
    playing = null;
    updatePlaybackUI();
  }

  function unlockAudioElements() {
    stopChime();
    if (!applyVolume()) return;
    // Five ms of silence. A late promise from unlocking must never pause the real prompt.
    const ticket = generation;
    chimeAudio.src = 'data:audio/wav;base64,UklGRkwAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSgAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICA';
    chimeAudio.play().then(() => {
      if (ticket === generation) chimeAudio.pause();
    }).catch(() => {});
  }

  chimeAudio.addEventListener('ended', () => {
    if (chimeAudio.ended) stopChime();
  });
  document.addEventListener('click', e => {
    if (playing?.preview && e.target.closest('.tab-btn')) stopChime();
  });

  async function playClip({ url, name, source, id, retry }) {
    stopChime();
    if (!url || !applyVolume()) {
      if (source && !volume()) showToast('提示音量目前為 0%，請先調高音量。');
      return;
    }
    const ticket = generation;
    playing = { name, source, preview: Boolean(source), id };
    updatePlaybackUI();
    try {
      chimeAudio.src = url;
      await chimeAudio.play();
    } catch (error) {
      if (generation !== ticket) return;
      stopChime();
      if (error.name === 'NotAllowedError') {
        showToast('瀏覽器尚未允許播放，請點一下「試聽」。');
      } else if (id && (error.name === 'NotSupportedError' || [3, 4].includes(chimeAudio.error?.code))) {
        failedURLs.add(url);
        renderSoundSettings();
        if (retry) retry();
        else showToast('裝置無法播放這個音檔，請改用 MP3 或 M4A。');
      } else if (error.name !== 'AbortError') {
        showToast('無法播放提示音，請重新試聽。');
      }
    }
  }

  function playEventSound(key, preview = false) {
    const event = eventFor(key);
    if (!event) return;
    const value = settings.sounds[key] || event.defaultSound;
    const source = preview ? key : '';
    if (value === '无' || value === 'none') {
      stopChime();
      if (preview) showToast('這個時段已設為無聲。');
      return;
    }
    if (!volume()) {
      stopChime();
      if (preview) showToast('提示音量目前為 0%，請先調高音量。');
      return;
    }
    const isRandom = value.startsWith('random:');
    if (isRandom || value.startsWith('voice:')) {
      const voice = isRandom
        ? draw(candidatesFor(key), preview ? 'preview:' + key : key)
        : voiceMeta.voices.find(v => v.id === value.slice(6) && canPlay(v));
      if (voice) {
        return playClip({
          url: voiceObjectUrls[voice.id], id: voice.id, name: voice.name, source,
          retry: () => playEventSound(key, preview)
        });
      }
      if (preview) showToast('沒有可播放的語音，改用預設提示音。');
    }
    const sound = BUILTIN_SOUNDS.find(s => s.id === value) ||
      BUILTIN_SOUNDS.find(s => s.id === event.defaultSound);
    if (sound) return playClip({ ...sound, id: null, name: sound.label, source });
  }

  // Test one file at a time. Releasing the temporary URL keeps batch imports bounded.
  function validateAudio(file) {
    return new Promise((resolve, reject) => {
      const test = new Audio();
      const url = URL.createObjectURL(file);
      const timeout = setTimeout(() => finish(false), 8000);
      function finish(ok) {
        clearTimeout(timeout);
        test.onloadedmetadata = test.onerror = null;
        test.removeAttribute('src');
        test.load();
        URL.revokeObjectURL(url);
        if (ok) resolve();
        else reject(new Error('無法讀取音訊'));
      }
      test.preload = 'metadata';
      test.onloadedmetadata = () => finish(Number.isFinite(test.duration) && test.duration > 0);
      test.onerror = () => finish(false);
      test.src = url;
      test.load();
    });
  }

  async function sameContent(a, b) {
    if (!a || !b || a.size !== b.size) return false;
    const size = 128 * 1024;
    for (let start = 0; start < a.size; start += size) {
      const bytes = new Uint8Array(await a.slice(start, start + size).arrayBuffer());
      const other = new Uint8Array(await b.slice(start, start + size).arrayBuffer());
      if (!bytes.every((x, i) => x === other[i])) return false;
    }
    return true;
  }

  function setPool(key, ids) {
    const next = [...new Set(ids)];
    const prev = poolFor(key);
    if (settings.sounds[key] === RANDOM_CUSTOM_VALUE &&
        next.length === prev.size && next.every(id => prev.has(id))) return;
    settings.customPools[key] = next;
    settings.sounds[key] = RANDOM_CUSTOM_VALUE;
    markSoundSlotUpdated(key);
    saveSettings();
    refreshSlots();
  }

  async function addFiles(fileList, destCategory, destSlot) {
    const files = Array.from(fileList).sort((a, b) => byName.compare(a.name, b.name));
    if (!files.length) return;
    busy = true;
    $('btn-lib-add').disabled = true;
    const added = [];
    const errors = [];
    let duplicate = 0;
    for (const [i, file] of files.entries()) {
      $('voice-import-note').textContent = `正在匯入 ${i + 1} / ${files.length}`;
      try {
        const { ext, mime } = guessExtAndMime({
          name: file.name,
          type: file.type.startsWith('audio/') ? file.type : ''
        });
        if (!file.size || !/^[a-z0-9]{1,12}$/.test(ext)) throw new Error('格式錯誤');
        const blob = file.slice(0, file.size, mime);
        await validateAudio(blob);
        const base = file.name.replace(/\.[^.]+$/, '').trim() || '自訂語音';
        const existing = new Map(voiceMeta.voices.map(v => [nameKey(v.name), v]));
        let name = base;
        let suffix = 2;
        let identical = false;
        while (existing.has(nameKey(name))) {
          const old = existing.get(nameKey(name));
          if (await sameContent(blob, await VoiceDB.get(old.id))) {
            identical = true;
            break;
          }
          name = `${base} (${suffix++})`;
        }
        if (identical) {
          duplicate++;
          continue;
        }

        const id = 'v_' + generateUUID().replace(/-/g, '').slice(0, 12);
        const item = {
          id, name, ext, mime, sizeBytes: blob.size, createdAt: new Date().toISOString(),
          category: destCategory === 'all' ? 'other' : destCategory
        };
        await VoiceDB.put(id, blob);
        voiceObjectUrls[id] = URL.createObjectURL(blob);
        voiceMeta.voices.push(item);
        try {
          saveVoiceMeta();
        } catch (err) {
          voiceMeta.voices = voiceMeta.voices.filter(v => v.id !== id);
          await releaseFile(id);
          throw err;
        }
        added.push(item);
      } catch (err) {
        const message = err.name === 'QuotaExceededError' ? '儲存空間不足' : '格式或儲存錯誤';
        errors.push(`${file.name}（${message}）`);
      }
    }
    const local = added.filter(v => v.sizeBytes > MAX_VOICE_SYNC_BYTES).length;
    const notes = [`已加入 ${added.length} 筆`];
    if (duplicate) notes.push(`略過 ${duplicate} 筆相同音檔`);
    if (local) notes.push(`${local} 筆超過 700 KB，僅存本機`);
    if (errors.length) notes.push(`${errors.length} 筆失敗，請查看語音庫`);
    busy = false;
    $('btn-lib-add').disabled = false;
    if (added.length && destSlot) {
      const ids = new Set(voiceMeta.voices.map(v => v.id));
      setPool(destSlot, [...poolFor(destSlot), ...added.map(v => v.id).filter(id => ids.has(id))]);
      notes.push(`已套用到「${eventFor(destSlot).title}」`);
    }
    $('voice-import-note').textContent = [...notes, ...errors].join(' · ');
    if (added.length) $('voice-search').value = '';
    renderSoundSettings();
    showToast(notes.join(' · '));
  }

  function moveToCategory(ids, nextCategory) {
    let changed = false;
    for (const v of voiceMeta.voices) {
      if (!ids.has(v.id) || categoryOf(v) === nextCategory) continue;
      v.category = nextCategory;
      const old = Date.parse(v.categoryUpdatedAt || v.createdAt) || 0;
      v.categoryUpdatedAt = new Date(Math.max(Date.now(), old + 1)).toISOString();
      changed = true;
    }
    if (changed) saveVoiceMeta();
    renderSoundSettings();
  }

  async function releaseFile(id) {
    if (playing?.id === id) stopChime();
    const url = voiceObjectUrls[id];
    if (url) {
      URL.revokeObjectURL(url);
      failedURLs.delete(url);
      delete voiceObjectUrls[id];
    }
    await VoiceDB.delete(id).catch(() => showToast('無法釋放本機音檔空間。'));
  }

  async function removeVoices(replacements) {
    voiceMeta.voices = voiceMeta.voices.filter(v => !replacements.has(v.id));
    voiceMeta.deletedIds = [...new Set([...voiceMeta.deletedIds, ...replacements.keys()])];
    for (const { key, defaultSound } of SOUND_EVENTS) {
      const value = settings.sounds[key];
      const pool = poolFor(key);
      const replaceSingle = value.startsWith('voice:') && replacements.has(value.slice(6));
      const replacePool = [...pool].some(id => replacements.has(id));
      if (replaceSingle) {
        const id = replacements.get(value.slice(6));
        settings.sounds[key] = id ? 'voice:' + id : defaultSound;
      }
      if (replacePool) {
        const updated = [...pool].map(id => replacements.has(id) ? replacements.get(id) : id);
        settings.customPools[key] = [...new Set(updated.filter(Boolean))];
      }
      if (replaceSingle || replacePool) markSoundSlotUpdated(key);
    }
    saveVoiceMeta();
    saveSettings();
    renderSoundSettings();
    for (const id of replacements.keys()) await releaseFile(id);
  }

  async function deduplicate() {
    const seen = new Map();
    const matches = new Map();
    for (const v of voiceMeta.voices) {
      const key = nameKey(v.name);
      if (!seen.has(key)) {
        seen.set(key, v);
        continue;
      }
      const first = seen.get(key);
      if (await sameContent(await VoiceDB.get(first.id), await VoiceDB.get(v.id))) {
        matches.set(v.id, first.id);
      }
    }
    if (!matches.size) return showToast('同名語音的內容不同或尚未下載，已全部保留。');
    if (confirm(`有 ${matches.size} 筆同名且內容相同的語音。保留第一筆並更新清單？同步後其他裝置也會移除重複檔。`)) {
      await removeVoices(matches);
    }
  }

  // One shared editor for the library and all five lists. Ticking a box leaves the
  // search field, list scroll position and other native controls intact.
  const option = (value, label) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`;
  const categoryOptions = VOICE_CATEGORIES.map(c => option(c.id, '移到 ' + c.label)).join('');
  const slotOptions = SOUND_EVENTS.map(ev => option(ev.key, '加入隨機 · ' + ev.title)).join('');
  const builtinOptions = BUILTIN_SOUNDS.map(v => option(v.id, v.label)).join('');
  let sorted = [];
  let librarySignature;
  let slotList = '';

  function mount() {
    card.innerHTML = `
      <div class="setting-row voice-section">
        <div class="voice-line">
          <label for="set-voice-volume" class="setting-label">語音與提示音量</label>
          <output id="voice-volume-value" for="set-voice-volume"></output>
        </div>
        <div class="voice-line">
          <input id="set-voice-volume" type="range" min="0" max="100" step="1">
          <button class="btn btn-sm btn-secondary" type="button" id="btn-voice-test">試聽</button>
          <button class="btn btn-sm btn-secondary" type="button" id="btn-voice-stop" disabled>停止</button>
        </div>
        <div id="voice-playing" class="setting-desc" role="status"></div>
      </div>
      <div class="setting-row voice-section">
        <div class="voice-line">
          <div class="setting-label voice-grow">各時段提示音</div>
          <button id="voice-library-link" type="button" class="btn btn-sm btn-secondary">我的語音庫 ↓</button>
        </div>
        <div class="setting-desc">每個時段各自洗牌，同一輪播完才重複。試聽不會改變下一次的抽選。</div>
        <div id="voice-slots">${SOUND_EVENTS.map(ev => `
          <div class="voice-slot">
            <div class="voice-line">
              <label class="voice-grow" for="voice-slot-${ev.key}">${ev.title}</label>
              <button data-pool-expand="${ev.key}" class="btn btn-sm voice-link" type="button"
                aria-label="編輯${ev.title}隨機清單">編輯隨機清單</button>
            </div>
            <div class="voice-line">
              <select class="voice-grow" data-sound-select="${ev.key}" id="voice-slot-${ev.key}"></select>
              <button type="button" data-sound-preview="${ev.key}" aria-label="試聽${ev.title}"
                class="btn btn-sm btn-secondary">試聽</button>
            </div>
            <div class="setting-desc" id="voice-note-${ev.key}"></div>
          </div>`).join('')}
        </div>
      </div>
      <div class="setting-row voice-section" id="voice-library">
        <div class="voice-line">
          <div class="setting-label voice-grow" id="voice-lib-title"></div>
          <button id="btn-lib-add" class="btn btn-primary btn-sm" type="button">＋ 新增語音</button>
          <input id="lib-file-input" class="hidden-file" type="file" multiple
            accept="audio/*,.mp3,.wav,.m4a,.aif,.aiff,.ogg,.aac,.caf,.flac,.opus,.webm">
        </div>
        <div class="voice-line">
          <label for="voice-edit-slot">編輯</label>
          <select class="voice-grow" id="voice-edit-slot">
            <option value="">管理語音庫</option>
            ${SOUND_EVENTS.map(ev => option(ev.key, ev.title + ' · 隨機清單')).join('')}
          </select>
        </div>
        <div id="voice-editor-note" class="setting-desc"></div>
        <div id="voice-import-note" class="setting-desc" role="status"></div>
        <div id="voice-filters" class="cat-pills"></div>
        <div class="voice-line">
          <input aria-label="搜尋語音名稱" type="search" id="voice-search" class="voice-grow" placeholder="搜尋語音">
          <select id="sel-lib-sort" aria-label="語音排序">
            <option value="name_asc">名稱 A–Z</option>
            <option value="name_desc">名稱 Z–A</option>
            <option value="newest">最新加入</option>
            <option value="oldest">最早加入</option>
          </select>
        </div>
        <div class="voice-line" id="voice-selection">
          <span class="voice-grow" id="voice-checked-count" role="status"></span>
          <button id="voice-select-shown" type="button" class="btn btn-secondary btn-sm">全選</button>
          <button id="voice-clear" type="button" class="btn btn-secondary btn-sm">清空</button>
        </div>
        <div class="voice-line" hidden id="voice-move-row">
          <select id="voice-move" aria-label="批次處理" class="voice-grow">
            <optgroup label="移到分類">${categoryOptions}</optgroup>
            <optgroup label="加入隨機清單並套用">${slotOptions}</optgroup>
          </select>
          <button id="voice-apply" class="btn btn-secondary btn-sm" type="button">套用</button>
        </div>
        <div class="voice-scroll" id="voice-list"></div>
        <button id="btn-lib-dedup" type="button" hidden class="btn btn-secondary btn-sm">檢查同名音檔</button>
        <button id="voice-done" type="button" hidden class="btn btn-secondary btn-sm">完成編輯</button>
      </div>`;

    $('set-voice-volume').addEventListener('input', e => {
      settings.voiceVolume = Number(e.target.value) / 100;
      showVolume();
      if (!applyVolume()) stopChime();
      saveSettings();
    });
    // A timer may have started muted. Use the slider gesture to unlock subsequent prompts.
    $('set-voice-volume').addEventListener('change', () => {
      if (!playing && volume() > 0) unlockAudioElements();
    });
    $('voice-search').addEventListener('input', () => refreshList(true));
    $('lib-file-input').addEventListener('change', e => {
      if (!busy) {
        addFiles(e.target.files, category, editingSlot).catch(() => {
          busy = false;
          $('btn-lib-add').disabled = false;
          showToast('語音匯入中斷，請檢查本機剩餘空間。');
          renderSoundSettings();
        });
      }
      e.target.value = '';
    });
    card.addEventListener('change', handleChange);
    card.addEventListener('click', handleClick);
  }

  function showVolume() {
    const pct = Math.round(volume() * 100);
    $('set-voice-volume').value = String(pct);
    $('voice-volume-value').textContent = pct ? pct + '%' : '0% · 靜音';
    $('set-voice-volume').setAttribute('aria-valuetext', pct + '%');
  }

  function sortVoices() {
    const order = settings.voiceSortOrder;
    sorted = [...voiceMeta.voices].sort((a, b) => {
      if (order === 'newest' || order === 'oldest') {
        const delta = Date.parse(a.createdAt) - Date.parse(b.createdAt);
        if (delta) return order === 'newest' ? -delta : delta;
      }
      return byName.compare(a.name, b.name) * (order === 'name_desc' ? -1 : 1);
    });
  }

  function refreshSlots() {
    const choices = `
      <optgroup label="隨機抽播">
        ${option(RANDOM_CUSTOM_VALUE, '自訂隨機清單')}
        ${option(RANDOM_ALL_VALUE, `全部語音隨機（${sorted.length}）`)}
        ${VOICE_CATEGORIES.map(c => option('random:cat:' + c.id,
          `${c.label}隨機（${sorted.filter(v => categoryOf(v) === c.id).length}）`)).join('')}
      </optgroup>
      <optgroup label="內建音效">${builtinOptions}</optgroup>
      <optgroup label="指定單一語音">${sorted.map(v => option('voice:' + v.id, v.name)).join('')}</optgroup>`;
    for (const ev of SOUND_EVENTS) {
      const key = ev.key;
      const select = $('voice-slot-' + key);
      const value = settings.sounds[key] || ev.defaultSound;
      if (slotList !== choices || select.querySelector('[data-unavailable]')) select.innerHTML = choices;
      const count = poolFor(key).size;
      select.options[0].text = `自訂隨機清單（${count}）`;
      select.value = value;
      if (!select.value) {
        const missing = new Option('尚未下載的語音', value, true, true);
        missing.dataset.unavailable = '';
        select.add(missing);
      }
      const empty = (value.startsWith('random:') && !candidatesFor(key).length) ||
        (value.startsWith('voice:') && !sorted.some(v => 'voice:' + v.id === value && canPlay(v)));
      $('voice-note-' + key).textContent = empty ? '沒有可播放的語音，暫時改用預設提示音。' : '';
    }
    slotList = choices;
  }

  function showEditor(key, scroll = false) {
    editingSlot = key;
    $('voice-edit-slot').value = key;
    $('voice-done').hidden = !key;
    if (scroll) {
      category = 'all';
      $('voice-search').value = '';
    }
    refreshFilters();
    refreshList(true);
    if (scroll) $('voice-library').scrollIntoView({ block: 'start' });
  }

  function refreshFilters() {
    $('voice-lib-title').textContent = `我的語音庫（${sorted.length}）`;
    $('voice-filters').innerHTML = [{ id: 'all', short: '全部' }, ...VOICE_CATEGORIES].map(c => {
      const count = c.id === 'all' ? sorted.length : sorted.filter(v => categoryOf(v) === c.id).length;
      return `<button type="button" data-cat-filter="${c.id}" aria-pressed="${category === c.id}"
        class="cat-pill ${category === c.id ? 'active' : ''}">${c.short} ${count}</button>`;
    }).join('');
    const destination = category === 'all' ? '其他' : getCategoryInfo(category).label;
    $('voice-editor-note').textContent = (editingSlot
      ? `勾選或新增語音後，會立即套用到「${eventFor(editingSlot).title}」的隨機清單。`
      : '勾選後可以批次變更分類，或加入指定時段的隨機清單。') +
      `可一次新增多個檔案到「${destination}」。單檔超過 700 KB 僅存本機。`;
    $('btn-lib-dedup').hidden = new Set(sorted.map(v => nameKey(v.name))).size === sorted.length;
  }

  function selectedIds() {
    return editingSlot ? poolFor(editingSlot) : bulkSelection;
  }

  function refreshChecked() {
    const selected = selectedIds();
    const all = visibleVoices.every(v => selected.has(v.id));
    $('voice-checked-count').textContent = `已選 ${selected.size} 筆`;
    $('voice-select-shown').disabled = !visibleVoices.length;
    $('voice-select-shown').textContent = `${all && visibleVoices.length ? '取消' : '全選'} ${visibleVoices.length} 筆`;
    $('voice-clear').disabled = !selected.size;
    $('voice-move-row').hidden = Boolean(editingSlot);
    $('voice-apply').disabled = !selected.size;
    for (const cb of card.querySelectorAll('[data-voice-id]')) cb.checked = selected.has(cb.dataset.voiceId);
  }

  function refreshList(resetScroll = false) {
    const query = nameKey($('voice-search').value);
    visibleVoices = sorted.filter(v => (category === 'all' || categoryOf(v) === category) &&
      nameKey(v.name).includes(query));
    const list = $('voice-list');
    const top = resetScroll ? 0 : list.scrollTop;
    list.innerHTML = visibleVoices.map(v => {
      const id = escapeHtml(v.id);
      const name = escapeHtml(v.name);
      const state = !voiceObjectUrls[v.id] ? ' · 尚未下載' :
        failedURLs.has(voiceObjectUrls[v.id]) ? ' · 無法播放' :
        v.sizeBytes > MAX_VOICE_SYNC_BYTES ? ' · 僅本機' : '';
      return `
        <div class="voice-item">
          <label class="voice-line voice-grow">
            <input type="checkbox" data-voice-id="${id}" data-pool-toggle="${editingSlot}">
            <span class="voice-grow">${name}
              <small>${getCategoryInfo(v.category).short} · ${formatBytes(v.sizeBytes)}${state}</small>
            </span>
          </label>
          <button class="btn btn-sm btn-secondary" data-lib-play="${id}" aria-label="試聽 ${name}"
            type="button" ${voiceObjectUrls[v.id] ? '' : 'disabled'}>▶</button>
          <button type="button" class="btn btn-sm voice-delete" data-lib-del="${id}"
            aria-label="刪除 ${name}">刪除</button>
        </div>`;
    }).join('') || `<div class="setting-desc">${sorted.length ? '沒有符合條件的語音。' :
      '可從手機選擇音檔，或同步 Mac 上的語音庫。'}</div>`;
    list.scrollTop = top;
    refreshChecked();
    updatePlaybackUI();
  }

  function renderSoundSettings() {
    if (!$('set-voice-volume')) mount();
    showVolume();
    $('sel-lib-sort').value = settings.voiceSortOrder || 'name_asc';
    const signature = JSON.stringify([settings.voiceSortOrder, voiceMeta.voices, voiceMeta.voices.map(v => canPlay(v))]);
    if (librarySignature !== signature) {
      librarySignature = signature;
      sortVoices();
      for (const id of bulkSelection) if (!sorted.some(v => v.id === id)) bulkSelection.delete(id);
      refreshFilters();
      refreshList();
    } else {
      refreshChecked();
    }
    refreshSlots();
  }

  function changeChecks(fn) {
    const selected = selectedIds();
    fn(selected);
    if (editingSlot) setPool(editingSlot, selected);
    refreshChecked();
  }

  function handleChange(e) {
    const control = e.target;
    const { soundSelect, voiceId } = control.dataset;
    const value = control.value;
    if (soundSelect) {
      settings.sounds[soundSelect] = value;
      markSoundSlotUpdated(soundSelect);
      saveSettings();
      refreshSlots();
      if (value === RANDOM_CUSTOM_VALUE) showEditor(soundSelect, true);
      else if (editingSlot === soundSelect) showEditor('');
    } else if (voiceId) {
      changeChecks(ids => control.checked ? ids.add(voiceId) : ids.delete(voiceId));
    } else if (control.id === 'sel-lib-sort') {
      settings.voiceSortOrder = value;
      saveSettings();
      renderSoundSettings();
      $('voice-list').scrollTop = 0;
    } else if (control.id === 'voice-edit-slot') {
      showEditor(value);
    }
  }

  async function handleClick(e) {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    const { catFilter, poolExpand, soundPreview, libPlay, libDel } = btn.dataset;
    if (catFilter) {
      category = catFilter;
      refreshFilters();
      refreshList(true);
    } else if (poolExpand) {
      showEditor(poolExpand, true);
    } else if (soundPreview) {
      if (playing?.source === soundPreview) stopChime();
      else playEventSound(soundPreview, true);
    } else if (libPlay) {
      if (playing?.source === libPlay) return stopChime();
      const voice = sorted.find(v => v.id === libPlay);
      failedURLs.delete(voiceObjectUrls[libPlay]);
      renderSoundSettings();
      playClip({ url: voiceObjectUrls[libPlay], id: libPlay, name: voice.name, source: libPlay });
    } else if (libDel) {
      const voice = sorted.find(v => v.id === libDel);
      if (confirm(`刪除「${voice.name}」？同步後，其他裝置的語音庫和清單也會移除這筆語音。`)) {
        await removeVoices(new Map([[libDel, null]]));
      }
    } else if (btn.id === 'voice-library-link') {
      showEditor('', true);
    } else if (btn.id === 'btn-lib-add') {
      $('lib-file-input').click();
    } else if (btn.id === 'btn-voice-stop') {
      stopChime();
    } else if (btn.id === 'btn-voice-test') {
      const sound = BUILTIN_SOUNDS.find(s => s.id === 'Ding');
      playClip({ url: sound.url, name: sound.label, source: 'volume' });
    } else if (btn.id === 'voice-select-shown') {
      changeChecks(ids => {
        const remove = visibleVoices.every(v => ids.has(v.id));
        for (const v of visibleVoices) remove ? ids.delete(v.id) : ids.add(v.id);
      });
    } else if (btn.id === 'voice-clear') {
      if (editingSlot && !confirm(`清空「${eventFor(editingSlot).title}」的隨機清單？音檔會保留。`)) return;
      changeChecks(ids => ids.clear());
    } else if (btn.id === 'voice-apply') {
      const value = $('voice-move').value;
      if (eventFor(value)) {
        setPool(value, [...poolFor(value), ...bulkSelection]);
        showToast(`已加入「${eventFor(value).title}」並套用隨機清單。`);
      } else {
        moveToCategory(bulkSelection, value);
        showToast(`已移到「${getCategoryInfo(value).label}」。`);
      }
      bulkSelection.clear();
      refreshChecked();
    } else if (btn.id === 'voice-done') {
      const key = editingSlot;
      showEditor('');
      $('voice-slot-' + key).scrollIntoView({ block: 'center' });
    } else if (btn.id === 'btn-lib-dedup') {
      btn.disabled = true;
      try { await deduplicate(); }
      catch { showToast('無法檢查同名語音，請稍後再試。'); }
      finally { btn.disabled = false; }
    }
  }

  return { initVoiceLibrary, renderSoundSettings, playEventSound, unlockAudioElements, stopChime };
};
