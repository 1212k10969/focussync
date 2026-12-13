/* Pure timing and history rules shared by the UI, backups and Gist sync. */
(() => {
  'use strict';
  const iso = ms => new Date(ms).toISOString();
  const secs = s => s.durationSeconds ?? s.durationMinutes * 60;
  const pad = n => String(n).padStart(2, '0');
  const clock = n => (n >= 3600 ? pad(Math.floor(n / 3600)) + ':' : '') +
    pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60);
  function duration(n) {
    const h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, s = n % 60;
    return [h && h + ' 小時', m && m + ' 分', s && s + ' 秒'].filter(Boolean).join(' ') || '0 分';
  }

  function normalizeSession(s) {
    const integer = v => Number.isSafeInteger(v) && v >= 0 && v <= 2147483647;
    if (!s || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s.id) ||
        typeof s.startTime !== 'string' || typeof s.endTime !== 'string' ||
        !(Date.parse(s.endTime) >= Date.parse(s.startTime)) || !integer(s.durationMinutes) ||
        typeof s.isWorkSession !== 'boolean' || (s.device != null && typeof s.device !== 'string') ||
        (s.durationSeconds != null && !integer(s.durationSeconds)) ||
        (s.purpose != null && typeof s.purpose !== 'string')) throw Error('紀錄格式或日期錯誤，已停止合併');
    return {
      id: s.id.toLowerCase(), startTime: iso(s.startTime), endTime: iso(s.endTime),
      durationMinutes: s.durationMinutes, isWorkSession: s.isWorkSession, device: s.device || 'Mac',
      ...(s.durationSeconds == null ? {} : {durationSeconds: s.durationSeconds}),
      ...(s.purpose ? {purpose: s.purpose} : {})
    };
  }

  function mergeSessions(local, remote) {
    const byID = new Map();
    for (const list of [local, remote]) for (const raw of list) {
      const item = normalizeSession(raw);
      const previous = byID.get(item.id);
      if (previous) {
        item.purpose ??= previous.purpose;
        if (item.durationSeconds == null && previous.durationSeconds != null) {
          item.durationSeconds = previous.durationSeconds;
          item.durationMinutes = previous.durationMinutes;
        }
      }
      byID.set(item.id, item);
    }
    return Array.from(byID.values()).sort((a,b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
  }

  function makeRecord(id, from, until, isWorkSession, device, purpose) {
    const durationSeconds = Math.floor((until - from) / 1000);
    if (!(durationSeconds > 0)) return null;
    return normalizeSession({id, startTime: iso(from), endTime: iso(until), durationSeconds,
      durationMinutes: Math.floor(durationSeconds / 60), isWorkSession, device,
      purpose: (purpose || '').trim().slice(0,120)});
  }

  // Allocate by differencing cumulative totals. For legacy records this preserves the
  // stored minutes even if the wall-clock span included pauses or was rounded.
  function overlap(s, from, until) {
    const a = Date.parse(s.startTime), b = Date.parse(s.endTime);
    if (a === b) return a >= from && a < until ? secs(s) : 0;
    if (a >= until || b <= from) return 0;
    const part = t => Math.round(secs(s) * (Math.max(a, Math.min(b,t)) - a) / (b - a));
    return part(until) - part(from);
  }

  function period(date, unit) {
    const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
    const monday = d - (date.getDay()+6)%7;
    const points = [];
    function add(start, end, label, name = label) {
      points.push({from: +start, until: +end, label, name, work: 0, rest: 0, workCount: 0, restCount: 0});
    }
    if (unit === 'day') {
      const end = +new Date(y,m,d+1);
      for (let a = +new Date(y,m,d); a < end; a += 3600000) {
        const hour = new Date(a).getHours();
        add(a, Math.min(a + 3600000,end), hour % 3 ? '' : pad(hour), pad(hour) + ':00');
      }
    } else if (unit === 'week') {
      for (let i=0;i<7;i++) add(new Date(y,m,monday+i), new Date(y,m,monday+i+1), '週' + '一二三四五六日'[i]);
    } else if (unit === 'month') {
      for (let i=1;i<=new Date(y,m+1,0).getDate();i++)
        add(new Date(y,m,i), new Date(y,m,i+1), i===1 || i%5===0 ? String(i) : '', (m+1)+'/'+i);
    } else {
      for (let i=0;i<12;i++) add(new Date(y,i), new Date(y,i+1), (i+1)+'月');
    }
    return {points, from: points[0].from, until: points[points.length-1].until};
  }

  function stats(records,date,unit) {
    const range = period(date,unit);
    const entries = [];
    let work = 0, rest = 0, workCount = 0, restCount = 0;
    for (const s of records) {
      const a = Date.parse(s.startTime);
      if (a >= range.until || (a < range.from && Date.parse(s.endTime) <= range.from)) continue;
      const key = s.isWorkSession ? 'work' : 'rest';
      for (const p of range.points) {
        p[key] += overlap(s,p.from,p.until);
        if (a >= p.from && a < p.until) p[key+'Count']++;
      }
      const seconds = overlap(s, range.from, range.until);
      if (s.isWorkSession) { work += seconds; if (a >= range.from) workCount++; }
      else { rest += seconds; if (a >= range.from) restCount++; }
      entries.push({record: s, seconds});
    }
    return {...range, entries: entries.sort((a,b)=>Date.parse(b.record.startTime)-Date.parse(a.record.startTime)),
      work, rest, workCount, restCount};
  }

  const phase = (goal, anchor, id) => ({goal, anchor, id, elapsed: 0});
  const current = t => t.rest || t.work;
  const running = t => current(t)?.anchor != null;
  const deadline = p => p?.goal != null && p.anchor != null ? p.anchor + 1000 * (p.goal-p.elapsed) : null;
  function elapsed(p, now) {
    if (!p) return 0;
    return p.elapsed + (p.anchor == null ? 0 : Math.max(0, Math.floor((Math.min(now,deadline(p) ?? now)-p.anchor)/1000)));
  }
  const blank = () => ({work:null,rest:null,previousRest:0,purpose:'',next:null,microEnd:null});
  const canResume = t => !!(t.rest && t.work && t.work.goal !== t.work.elapsed);
  // A running leg has one persistent UUID. Replaying a delayed expiry after a reload
  // cannot duplicate it. Each action returns a new snapshot and the legs to commit.
  function step(state, action, now, options) {
    let t = structuredClone(state);
    const {id, device, workGoal, restGoal, autoRest, purpose, delta} = options;
    let event = null, eventAt = now;
    const records = [];
    function pause(at) {
      if (!running(t)) return;
      const p = current(t);
      const row = makeRecord(p.id,p.anchor,at,!t.rest,device,t.purpose);
      if (row) records.push(row);
      p.elapsed = elapsed(p,at);
      p.anchor = null;
      t.microEnd = t.next = null;
    }
    const due = deadline(current(t));
    if (due != null && due <= now) {
      pause(due);
      eventAt = due;
      if (t.rest) {
        event = 'breakEnd';
        if (canResume(t)) { t.previousRest += t.rest.elapsed; t.rest = null; }
        else t = blank();
      } else {
        event = 'focusEnd';
        if (autoRest > 0) {
          // A deterministic second ID is reserved when work starts.
          t.rest = phase(autoRest,due,t.autoID);
          if (deadline(t.rest) <= now) {
            eventAt = deadline(t.rest);
            pause(eventAt);
            t = blank();
            event = 'breakEnd';
          }
        } else t = blank();
      }
    } else if (action === 'start' && !running(t)) {
      if (!current(t)) {
        t.purpose = purpose;
        t.work = phase(workGoal,now,id());
        t.autoID = id();
        event = 'focusStart';
      } else {
        current(t).anchor = now;
        current(t).id = id();
      }
    } else if (action === 'pause') pause(now);
    else if (action === 'rest' && !t.rest) {
      if (!t.work) t.purpose = purpose;
      pause(now);
      t.rest = phase(restGoal,now,id());
    } else if (action === 'resume' && canResume(t)) {
      pause(now);
      t.previousRest += t.rest.elapsed;
      t.rest = null;
      t.work.anchor = now;
      t.work.id = id();
    } else if (action === 'finish') {
      pause(now);
      if (current(t)?.elapsed) event = t.rest ? 'breakEnd' : 'focusEnd';
      t = blank();
    } else if (action === 'adjust' && current(t)?.goal != null) {
      const p = current(t);
      p.goal = Math.min(86400, Math.max(elapsed(p,now)+1,p.goal+delta));
    }
    return {state:t,records,event,eventAt};
  }

  function interval(settings, progress, random = Math.random()) {
    let lo = settings.minInterval*60, hi = Math.max(lo,settings.maxInterval*60);
    if (settings.promptAlgorithm === 'adaptive') {
      const middle = lo + Math.floor((hi-lo)*0.55);
      if (progress < 0.35) hi = middle;
      else if (progress < 0.7) lo = middle;
      else hi = lo + Math.floor((hi-lo)/2);
    }
    return lo + Math.floor(random*(hi-lo+1));
  }
  const api = {secs,clock,duration,normalizeSession,mergeSessions,makeRecord,overlap,period,stats,
    blank,current,canResume,running,deadline,elapsed,step,interval};
  if (typeof module !== 'undefined') module.exports = api;
  else window.FocusCore = api;
})();
