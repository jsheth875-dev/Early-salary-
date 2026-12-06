/* Goal Tracker (Claude) <-> Advance Money backend: GET/PUT/DELETE /api/v2/docs/goals.
 * Each goal (with its contributions and reminders) is a user-owned record. The existing single goal from
 * /api/wallet/goal is imported automatically the first time, so nothing saved before is lost.
 * Contributions here are records the user makes ("I saved"), not money movement. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var cache = null;
  var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
  var uid = function () { return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  function savedOf(g) { return Number(g.existing || 0) + (g.contribs || []).reduce(function (a, c) { return a + Number(c.amt || 0); }, 0); }
  function settle(g) { if (savedOf(g) >= Number(g.target || 0) && Number(g.target || 0) > 0) { if (!g.completedAt) g.completedAt = new Date().toISOString().slice(0, 10); } else delete g.completedAt; return g; }
  /* a goal photo is kept small (about 30 KB) so the goal always saves, on any connection */
  function shrink(src, max, q) {
    return new Promise(function (res) {
      var im = new Image();
      im.onload = function () {
        try {
          var k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
          c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', q));
        } catch (e) { res(null); }
      };
      im.onerror = function () { res(null); };
      im.src = src;
    });
  }
  function smallImg(g) {
    var src = g.img;
    if (!src || typeof src !== 'string' || src.indexOf('data:') !== 0 || src.length <= 45000) return Promise.resolve(g);
    return shrink(src, 480, 0.72).then(function (a) { return a && a.length > 45000 ? shrink(src, 360, 0.62) : a; })
      .then(function (a) { return a && a.length > 60000 ? shrink(src, 260, 0.55) : a; })
      .then(function (a) { g.img = a && a.length <= 90000 ? a : null; return g; });
  }
  function put(g) {
    return smallImg(g).then(function () {
      var data = clone(g); delete data._key;
      return AM.put('/api/v2/docs/goals/' + encodeURIComponent(g.id), { data: data });
    }).then(function () { return clone(g); });
  }
  function all() {
    if (cache) return Promise.resolve(cache);
    return AM.get('/api/v2/docs/goals').then(function (r) { cache = ((r && r.items) || []).map(function (g) { g.id = g.id || g._key; delete g._key; g.contribs = g.contribs || []; g.celebrated = g.celebrated || []; return g; }); return cache; });
  }
  function find(id) { return all().then(function (L) { var g = L.filter(function (x) { return x.id === id; })[0]; if (!g) throw { code: 'missing' }; return g; }); }
  X.api.push(function (API) {
    API.list = function () { return all().then(clone, function () { throw { code: 'network' }; }); };
    API.create = function (g) {
      return all().then(function (L) {
        var today = new Date().toISOString().slice(0, 10);
        var n = Object.assign({ id: uid(), status: 'active', contribs: [], celebrated: [], start: today, created: today, rem: { daily: false, weekly: false, monthly: true, target: true, milestone: true, time: '09:00', day: 'Sunday', dom: 1 } }, g);
        return put(n).then(function (x) { L.unshift(n); return x; });
      }).catch(function (e) { throw e && e.code ? e : { code: 'sync' }; });
    };
    API.update = function (id, patch) { return find(id).then(function (g) { Object.assign(g, patch); settle(g); return put(g); }).catch(function (e) { throw e && e.code ? e : { code: 'sync' }; }); };
    API.addContrib = function (id, c) {
      return find(id).then(function (g) {
        if (c.key && g.contribs.some(function (x) { return x.key === c.key; })) return clone(g);
        g.contribs.push(Object.assign({ id: uid() }, c)); settle(g); return put(g);
      }).catch(function (e) { throw e && e.code ? e : { code: 'sync' }; });
    };
    API.editContrib = function (id, cid, c) { return find(id).then(function (g) { var x = g.contribs.filter(function (y) { return y.id === cid; })[0]; if (!x) throw { code: 'missing' }; Object.assign(x, c); settle(g); return put(g); }); };
    API.delContrib = function (id, cid) { return find(id).then(function (g) { g.contribs = g.contribs.filter(function (y) { return y.id !== cid; }); settle(g); return put(g); }); };
    API.celebrated = function (id, pcts) { return find(id).then(function (g) { pcts.forEach(function (p) { if (g.celebrated.indexOf(p) < 0) g.celebrated.push(p); }); return put(g).then(function () {}); }); };
  });
  X.after.push(function (W) {
    // the prototype seeds sample goals into its local DB on load: real accounts never see them
    try { if (W.DB) { DB.goals = []; DB.alt = []; } localStorage.removeItem('gt_goals_v1'); } catch (e) {}
    try { W.persist = function () {}; } catch (e) {}
    // "New goal" always starts at step 1 (choose a category) with a fresh draft: never an empty "Step undefined" page
    try {
      var V = W.V, gt = W.__gt;
      var blank = function () { return { cat: null, name: '', target: 0, existing: 0, date: null, freq: 'monthly', img: null }; };
      var baseCats = V.cats, baseCreate = V.create;
      V.cats = function (p) { if (!gt.store.draft) gt.store.draft = blank(); return baseCats.apply(this, arguments); };
      V.cats.after = baseCats.after;
      V.create = function (p) {
        if (!p || !(p.step >= 2 && p.step <= 7) || !gt.store.draft) { setTimeout(function () { gt.store.draft = gt.store.draft || blank(); (gt.replace || gt.go)('cats'); }, 0); return '<div class="sk" aria-hidden="true"></div>'; }
        return baseCreate.apply(this, arguments);
      };
      V.create.after = function (root, p) { if (p && p.step >= 2 && p.step <= 7 && gt.store.draft && baseCreate.after) return baseCreate.after.apply(this, arguments); };
    } catch (e) {}
  });
})();
