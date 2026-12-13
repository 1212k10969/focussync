/* Gist transport and merge policy. Never send a token to a raw file URL. */
(() => {
  'use strict';
  const api = 'https://api.github.com/gists';
  const historyFile = 'focus_sessions.json', indexFile = 'sound_library_index.json';
  const description = 'FocusSync Cloud Data';
  const epoch = '1970-01-01T00:00:00Z';
  const now = () => new Date().toISOString();
  const voiceFile = v => 'voice_' + v.id + '.' + v.ext + '.b64';
  const dict = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const validID = id => typeof id === 'string' && /^[a-z0-9_-]{1,128}$/i.test(id) &&
    !['__proto__','constructor','prototype'].includes(id);
  const validDate = s => typeof s === 'string' && Number.isFinite(Date.parse(s));
  const validIDs = a => Array.isArray(a) && a.every(validID);
  const stamped = (obj,key) => obj?.slotUpdatedAt?.[key] || obj?.selectionsUpdatedAt || epoch;
  const latest = stamps => Object.values(stamps).sort((a,b)=>Date.parse(b)-Date.parse(a))[0] || epoch;
  const assert = (ok,msg='雲端格式不完整，已停止寫入') => { if (!ok) throw Error(msg); };
  function canonical(x) {
    if (Array.isArray(x)) return x.map(canonical);
    if (!dict(x)) return x;
    return Object.fromEntries(Object.keys(x).sort().map(k => [k,canonical(x[k])]));
  }
  const same = (a,b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  function validateIndex(i) {
    assert(dict(i) && i.schemaVersion === 1 && Array.isArray(i.voices) && validIDs(i.deletedIds) &&
      dict(i.selections) && Object.values(i.selections).every(x=>typeof x==='string') &&
      validDate(i.selectionsUpdatedAt) &&
      (i.slotUpdatedAt == null || (dict(i.slotUpdatedAt) && Object.values(i.slotUpdatedAt).every(validDate))) &&
      (i.customPools == null || (dict(i.customPools) && Object.values(i.customPools).every(validIDs))),
      '語音索引格式錯誤，已停止寫入');
    const ids = new Set();
    for (const v of i.voices) {
      assert(dict(v) && validID(v.id) && !ids.has(v.id.toLowerCase()) && typeof v.ext==='string' && /^[a-z0-9]{1,12}$/i.test(v.ext) &&
        typeof v.name==='string' && typeof v.mime==='string' && Number.isSafeInteger(v.sizeBytes) && v.sizeBytes >= 0 &&
        validDate(v.createdAt) && (v.categoryUpdatedAt == null || validDate(v.categoryUpdatedAt)) &&
        (v.category == null || typeof v.category==='string'), '語音資料不完整或 ID 重複，已停止寫入');
      ids.add(v.id.toLowerCase());
    }
    return i;
  }

  function mergeIndex(local,remote,events,limit,files = null) {
    const deleted = new Set([...local.deletedIds,...(remote?.deletedIds || [])]);
    const remoteIDs = new Set(remote?.voices.map(v=>v.id));
    const map = new Map();
    for (const v of [...(remote?.voices || []),...local.voices]) {
      if (deleted.has(v.id)) continue;
      const old = map.get(v.id);
      if (!old || Date.parse(v.categoryUpdatedAt || v.createdAt) > Date.parse(old.categoryUpdatedAt || old.createdAt))
        map.set(v.id,v);
    }
    const voices = [...map.values()].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt) || (a.id<b.id?-1:1));
    const portable = voices.filter(v => (files ? !!files[voiceFile(v)] : v.sizeBytes <= limit) || remoteIDs.has(v.id));
    const synced = new Set(portable.map(v=>v.id));
    const result = {schemaVersion:1,updatedAt:now(),voices,deletedIds:[...deleted].sort(),
      selections:{},customPools:{},slotUpdatedAt:{}};
    const cloud = {...result,voices:portable,selections:{},customPools:{},slotUpdatedAt:{}};
    for (const {key,defaultSound} of events) {
      const L = stamped(local,key), R = stamped(remote,key);
      const pool = obj => [...new Set(obj?.customPools?.[key] || [])].filter(id=>map.has(id));
      const localPool = pool(local);
      const localOnly = value => value?.startsWith('voice:') && map.has(value.slice(6)) && !synced.has(value.slice(6));
      const keepLocal = localOnly(local.selections[key]) ||
        (local.selections[key]==='random:custom' && localPool.length && localPool.every(id=>!synced.has(id)));
      const newerRemote = !!remote?.selections[key] && (Date.parse(R)>Date.parse(L) ||
        (Date.parse(R)===Date.parse(L) && !keepLocal));
      const chosen = newerRemote ? remote : local;
      const ids = pool(chosen);
      if (newerRemote && Date.parse(L)===Date.parse(R))
        ids.push(...localPool.filter(id=>!synced.has(id)));
      const sanitize = val => !val || (val.startsWith('voice:') && !map.has(val.slice(6))) ? defaultSound : val;
      result.selections[key] = sanitize(chosen.selections[key]);
      if (ids.length) result.customPools[key] = ids;
      result.slotUpdatedAt[key] = stamped(chosen,key);
      const publish = keepLocal && !newerRemote ? remote : result;
      cloud.selections[key] = sanitize(publish?.selections[key]);
      const cloudPool = pool(publish).filter(id=>synced.has(id));
      if (cloudPool.length) cloud.customPools[key] = cloudPool;
      cloud.slotUpdatedAt[key] = stamped(publish,key);
    }
    for (const i of [cloud,result]) i.selectionsUpdatedAt = latest(i.slotUpdatedAt);
    return {result:validateIndex(result),cloud:validateIndex(cloud)};
  }

  async function request(url,token,method='GET',payload) {
    const controller = new AbortController();
    const timeout = setTimeout(()=>controller.abort(),45000);
    try {
      const headers = token ? {Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2022-11-28'} : {};
      if (payload) headers['Content-Type'] = 'application/json';
      const res = await fetch(url,{method,headers,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
        signal:controller.signal,body:payload ? JSON.stringify(payload) : undefined});
      if (!res.ok) {
        const detail = {401:'請檢查 Token 是否有效',403:'請檢查權限或稍後重試',404:'請確認 Gist ID 與存取權限',429:'請稍後重試'};
        throw Error('GitHub '+res.status+' · '+(detail[res.status] || '請重試同步'));
      }
      return token ? await res.json() : await res.text();
    } finally { clearTimeout(timeout); }
  }

  async function content(file) {
    if (!file.truncated && typeof file.content==='string' && file.content.length) return file.content;
    const url = new URL(file.raw_url);
    assert(url.origin==='https://gist.githubusercontent.com','Gist 原始檔網址無效');
    return request(url.href,null);
  }

  async function read(gist) {
    assert(gist.public === false && dict(gist.files) && !gist.truncated,
      '只同步檔案清單完整的非公開 Gist，請確認 ID 與檔案數量');
    const files = gist.files;
    assert(files[historyFile], '找不到 FocusSync 紀錄檔，請確認 Gist ID');
    const data = JSON.parse(await content(files[historyFile]));
    assert(data.schemaVersion === 1 && Array.isArray(data.sessions));
    const records = FocusCore.mergeSessions([],data.sessions);
    assert(records.length===data.sessions.length,'雲端紀錄 UUID 重複，已停止寫入');
    const index = files[indexFile] ? validateIndex(JSON.parse(await content(files[indexFile]))) : null;
    return {files,index,records};
  }

  async function locate(token,check) {
    const matches = [];
    for (let page = 1; ;page++) {
      const rows = await request(api+'?per_page=100&page='+page,token);
      check();
      assert(Array.isArray(rows));
      matches.push(...rows.filter(g=>g.public===false && g.files?.[historyFile]));
      if (rows.length<100) break;
    }
    assert(matches.length <= 1,'找到多份 FocusSync 資料，請填入要使用的 Gist ID');
    if (matches.length) return matches[0].id;
    const empty = JSON.stringify({schemaVersion:1,updatedAt:now(),sessions:[]});
    const created = await request(api,token,'POST',{description,public:false,files:{[historyFile]:{content:empty}}});
    check();
    return created.id;
  }

  // Local state is read again after downloads. A change during PATCH is queued
  // by the caller, never replaced with a stale pre-download snapshot.
  async function sync(io) {
    const {token,events,limit,db,check,progress} = io;
    const id = io.id || await locate(token,check);
    assert(typeof id==='string' && /^[a-f0-9]{1,64}$/i.test(id),'Gist ID 格式錯誤');
    if (!io.id) io.bind(id);
    const url = api+'/'+id;
    const get = async () => {
      const g = await request(url,token);
      check();
      assert(g.id===id,'Gist 回應與 ID 不符');
      return read(g);
    };
    let snapshot = await get();
    const uploaded = new Set();
    let verified = false;
    const blobs = new Map();
    const failed = new Set();
    for (let attempt=0;attempt<4;attempt++) {
      check();
      const {files,index,records} = snapshot;
      io.mergeRecords(records);
      const merge = availability => mergeIndex(validateIndex(io.index()),index,events,limit,availability);
      const candidates = merge().cloud.voices;
      const uploads = [], downloads = [];
      const needed = candidates.filter(v=>!blobs.has(v.id));
      if (db.getMany && needed.length) {
        const sizes = new Map(needed.map(v=>[v.id,v.sizeBytes]));
        for (const row of await db.getMany([...sizes.keys()])) {
          if (row.blob?.size && (!sizes.get(row.id) || sizes.get(row.id)===row.blob.size)) blobs.set(row.id,row.blob);
        }
      }
      for (const v of candidates) {
        const fname = voiceFile(v);
        if (!db.getMany && !blobs.has(v.id)) {
          const blob = await db.get(v.id);
          if (blob?.size && (!v.sizeBytes || blob.size===v.sizeBytes)) blobs.set(v.id,blob);
        }
        if (!blobs.has(v.id) && files[fname] && !failed.has(v.id)) downloads.push(v);
        if (!files[fname] && blobs.get(v.id)?.size <= limit && !uploaded.has(fname)) uploads.push(v);
      }
      let done = 0;
      for (let i=0;i<downloads.length;i+=4) {
        check();
        await Promise.all(downloads.slice(i,i+4).map(async v=>{
          try {
            const text = await content(files[voiceFile(v)]);
            const blob = io.decode(text,v.mime);
            assert(blob.size>0 && blob.size<=limit && (!v.sizeBytes || blob.size===v.sizeBytes));
            check();
            await db.put(v.id,blob);
            blobs.set(v.id,blob);
          } catch { failed.add(v.id); }
          progress('下載語音 '+(++done)+'/'+downloads.length);
        }));
      }

      check();
      const slots = 300-Object.keys(files).length-(index?0:1);
      assert(slots>=0,'Gist 沒有空間新增索引，請先減少檔案');
      const atCapacity = uploads.length > slots;
      uploads.splice(slots);
      let batch = {}, size = 0;
      async function send() {
        check();
        await request(url,token,'PATCH',{files:batch});
        Object.keys(batch).forEach(name=>uploaded.add(name));
        batch = {}; size = 0;
      }
      for (const v of uploads) {
        const text = io.encode(await blobs.get(v.id).arrayBuffer());
        if (size + text.length > 4*1024*1024) await send();
        batch[voiceFile(v)] = {content:text};
        size += text.length;
        progress('上傳語音 '+(uploaded.size+Object.keys(batch).length));
      }
      if (size) await send();
      if (uploads.length) { snapshot = await get(); verified = true; continue; }
      check();
      const {result,cloud} = merge(files);
      // Files added during a slow read get their own upload pass before publication.
      const planned = new Set(candidates.map(v=>v.id));
      if (result.voices.some(v=>v.sizeBytes<=limit && !planned.has(v.id))) continue;
      const expected = FocusCore.mergeSessions(io.records(),records);
      const patch = {};
      if (!same(expected,records))
        patch[historyFile] = {content:JSON.stringify({schemaVersion:1,updatedAt:now(),sessions:expected})};
      if (!index || !same({...index,updatedAt:''},{...cloud,updatedAt:''}))
        patch[indexFile] = {content:JSON.stringify(cloud)};
      const deleted = new Set(result.deletedIds);
      for (const name of Object.keys(files)) {
        const m = /^voice_([a-z0-9_-]+)\.[a-z0-9]+\.b64$/i.exec(name);
        if (m && deleted.has(m[1])) patch[name] = null;
      }
      // Re-read before writing to reduce races with other devices. No-change sync
      // only needs a single GET, even when downloading many clips.
      if (!verified && Object.keys(patch).length) {
        snapshot = await get();
        verified = true;
        continue;
      }
      // Persist received choices before any outbound write. If a local edit occurs
      // while network I/O is pending, the next pass merges the latest edit.
      io.apply(result,blobs);
      if (Object.keys(patch).length) {
        await request(url,token,'PATCH',{files:patch});
        snapshot = await get();
        if (!same(snapshot.records,expected) || !same({...snapshot.index,updatedAt:''},{...cloud,updatedAt:''})) continue;
        if (cloud.voices.some(v=>!!files[voiceFile(v)] !== !!snapshot.files[voiceFile(v)])) continue;
      }
      check();
      for (const id of deleted) if (io.urls[id] || blobs.has(id)) {
        URL.revokeObjectURL(io.urls[id]);
        delete io.urls[id];
        await db.delete(id);
      }
      return {atCapacity,count:expected.length, voices:cloud.voices.length, local:result.voices.length-cloud.voices.length,
        missing:cloud.voices.filter(v=>!blobs.has(v.id) || !snapshot.files[voiceFile(v)]).length};
    }
    throw Error('雲端資料仍在變更，請稍後重試');
  }

  const apiExports = {sync,mergeIndex,validateIndex,stamped,read,same};
  if (typeof module !== 'undefined') module.exports = apiExports;
  else window.FocusCloud = apiExports;
})();
