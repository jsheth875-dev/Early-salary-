/* Document Locker (Claude) <-> Advance Money backend.
 * Files: POST /api/locker/documents (one stored file per page, max 2 MB), GET /api/locker/documents/{id}/download,
 * DELETE /api/locker/documents/{id}. Listing: GET /api/locker/documents/{eid} + KYC-verified PAN / Aadhaar
 * (GET /api/locker/kyc/{eid}). The Claude record (fields, tags, folder, reminders, consents) is the user's record
 * in /api/v2/docs/documents_meta. Access uses the signed-in session (OTP / biometric + app lock): no PIN or
 * biometric is simulated. Secure share links need a link service that is not connected yet: the document is
 * opened on the device to share instead. */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var eid = function () { return AM.eid(); };
  var cache = null;
  var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
  var TO = { pan: 'pan', aadhaar: 'aadhaar', passport: 'passport', dl: 'licence', grad: 'education', marksheet: 'education', degree: 'education' };
  var FROM = { pan: ['pan', 'identity', 'PAN Card'], aadhaar: ['aadhaar', 'identity', 'Aadhaar Card'], passport: ['passport', 'travel', 'Passport'], licence: ['dl', 'identity', 'Driving Licence'], education: ['grad', 'education', 'Education certificate'], other: ['other', 'other', 'Document'] };
  var today = function () { return new Date().toISOString().slice(0, 10); };
  function saveMeta(d) { var x = clone(d); return AM.put('/api/v2/docs/documents_meta/' + encodeURIComponent(d.id), { data: x }).then(function () { return x; }); }
  function upload(d, url, i) {
    var m = /^data:([^;]+);base64,(.*)$/.exec(url || ''); if (!m) return Promise.reject({ code: 'file' });
    return AM.post('/api/locker/documents', { employee_id: eid(), category: TO[d.type] || 'other', title: d.name + (d.pages && d.pages.length > 1 ? ' (page ' + (i + 1) + ')' : ''), document_number: '', expiry_date: d.expiry || '', document_name: (d.name || 'document').replace(/[^\w.\- ]/g, '_') + (m[1] === 'application/pdf' ? '.pdf' : m[1] === 'image/png' ? '.png' : '.jpg'), document_type: m[1], document_base64: m[2] })
      .then(function (r) { return (r.document || {}).id; }, function (e) { throw { code: e && e.status === 413 ? 'size' : 'network', message: AM.errText(e) }; });
  }
  function all() {
    if (cache) return Promise.resolve(cache);
    return Promise.all([
      AM.get('/api/locker/documents/' + eid()).catch(function () { return {}; }),
      AM.get('/api/locker/kyc/' + eid()).catch(function () { return {}; }),
      AM.get('/api/v2/docs/documents_meta').catch(function () { return {}; }),
    ]).then(function (r) {
      var files = (r[0] && r[0].documents) || [], kyc = (r[1] && r[1].cards) || {}, meta = ((r[2] && r[2].items) || []).filter(function (m) { return m._key !== '_consents'; });
      var cons = ((r[2] && r[2].items) || []).filter(function (m) { return m._key === '_consents'; })[0];
      DB.consents = (cons && cons.list) || [];
      var used = {}; meta.forEach(function (m) { m.id = m.id || m._key; delete m._key; (m.pages || []).forEach(function (p) { if (p.lockerId) used[p.lockerId] = 1; }); m.owner = USER; });
      var docs = meta.slice();
      files.filter(function (f) { return !used[f.id] && !/^Insurance:/.test(f.title || ''); }).forEach(function (f) {
        var t = FROM[f.category] || FROM.other;
        docs.push({ id: 'L' + f.id, owner: USER, type: t[0], cat: t[1], name: f.title ? String(f.title).replace(/ — .*$/, '') : t[2], f: {}, fav: false, tags: [], folder: null, alsoIn: [], uploaded: String(f.created_at || today()).slice(0, 10), modified: String(f.updated_at || f.created_at || today()).slice(0, 10), accessed: null, verif: 'user', source: 'file', size: Number(f.size || 0), expiry: f.expiry_date || null, rem: { d90: true, d60: false, d30: true, d15: false, d7: true }, pages: [{ id: 'P' + f.id, type: f.document_type || 'application/pdf', size: Number(f.size || 0), lockerId: f.id }] });
      });
      if (kyc.pan) docs.unshift({ id: 'KYC-pan', owner: USER, type: 'pan', cat: 'identity', name: 'PAN Card', idMasked: kyc.pan.number || '', f: { name: kyc.pan.name || '' }, fav: false, tags: ['kyc'], folder: null, alsoIn: [], uploaded: today(), modified: today(), accessed: null, verif: 'kyc', source: 'kyc', size: 0, rem: {}, pages: [] });
      if (kyc.aadhaar) docs.unshift({ id: 'KYC-aadhaar', owner: USER, type: 'aadhaar', cat: 'identity', name: 'Aadhaar Card', idMasked: kyc.aadhaar.number || '', f: { name: kyc.aadhaar.name || '' }, fav: false, tags: ['kyc'], folder: null, alsoIn: [], uploaded: today(), modified: today(), accessed: null, verif: 'kyc', source: 'kyc', size: 0, rem: {}, pages: [] });
      if (kyc.bank) docs.push({ id: 'KYC-bank', owner: USER, type: 'bank', cat: 'financial', name: kyc.bank.bank_name ? kyc.bank.bank_name + ' passbook / cheque' : 'Bank passbook / cheque', idMasked: kyc.bank.number || '', f: { issuer: kyc.bank.bank_name || '', name: kyc.bank.name || '', ifsc: kyc.bank.ifsc || '' }, fav: false, tags: ['kyc'], folder: null, alsoIn: [], uploaded: String(kyc.bank.verified_at || today()).slice(0, 10), modified: today(), accessed: null, verif: 'kyc', source: 'kyc', size: 0, rem: {}, pages: kyc.bank.has_file ? [{ id: 'KYC-bank-p1', type: 'image/jpeg', size: 0, kycDoc: 'bank', name: kyc.bank.file_name || 'passbook.jpg' }] : [] });
      if (kyc.pan && kyc.pan.verified_at) docs.forEach(function (d) { if (d.id === 'KYC-pan') d.uploaded = String(kyc.pan.verified_at).slice(0, 10); });
      if (kyc.aadhaar && kyc.aadhaar.verified_at) docs.forEach(function (d) { if (d.id === 'KYC-aadhaar') d.uploaded = String(kyc.aadhaar.verified_at).slice(0, 10); });
      cache = docs; DB.docs = docs;
      return docs;
    });
  }
  function owned(id) { return all().then(function (L) { var d = L.filter(function (x) { return x.id === id; })[0]; if (!d) throw { code: 'denied' }; return d; }); }
  function fromStore(d) { return String(d.id).indexOf('L') === 0 || String(d.id).indexOf('KYC-') === 0; }

  X.api.push(function (API) {
    API.list = function () { return all().then(clone, function () { throw { code: 'network' }; }); };
    // unlock with the app PIN / device biometric (am/lock.js). Nothing is simulated.
    API.bio = function () { var LK = AM.lock; if (LK && LK.native) return LK.verify('Open your document locker').then(function () { return true; }, function () { throw { code: 'bio' }; }); return LK && LK.bioOn() ? LK.bioCheck() : Promise.reject({ code: 'bio' }); };
    API.pin = function (p) {
      var LK = AM.lock; if (!LK || !LK.supported) return Promise.reject({ code: 'pin' });
      if (!LK.hasPin()) return LK.setup({ reason: 'Create your 4-digit app PIN to protect your documents.', cancel: true }).then(function (ok) { if (!ok) throw { code: 'pin' }; return true; });
      return LK.check(p).then(function (ok) { if (!ok) throw { code: 'pin' }; return true; }, function () { throw { code: 'locked' }; });
    };
    API.ocr = function () { return Promise.reject({ code: 'ocr' }); }; // not connected: details are entered by hand
    API.save = function (d) {
      return all().then(function (L) {
        var n = Object.assign({ owner: USER, fav: false, tags: [], folder: null, alsoIn: [], uploaded: today(), modified: today(), accessed: null, verif: 'user', rem: { d90: true, d60: false, d30: true, d15: false, d7: true } }, d);
        var isNew = !n.id;
        if (isNew) n.id = 'D' + Date.now().toString(36);
        else { var o = L.filter(function (x) { return x.id === n.id; })[0]; if (o) { n = Object.assign({}, o, n, { modified: today() }); } }
        var pend = (n.pages || []).map(function (p, i) { if (p.lockerId) return Promise.resolve(p); return upload(n, DB.blobs[p.id], i).then(function (lid) { p.lockerId = lid; return p; }); });
        return Promise.all(pend).then(function () {
          if (fromStore(n) && n.id.indexOf('KYC-') === 0) return clone(n); // KYC records are read-only
          if (fromStore(n)) { var old = n.id; n.id = 'D' + Date.now().toString(36); L.splice(L.findIndex(function (x) { return x.id === old; }), 1); }
          var i = L.findIndex(function (x) { return x.id === n.id; }); if (i < 0) L.unshift(n); else L[i] = n;
          return saveMeta(n);
        });
      });
    };
    API.patch = function (id, p) { return owned(id).then(function (d) { Object.assign(d, p, { modified: today() }); return fromStore(d) && id.indexOf('KYC-') === 0 ? clone(d) : saveMeta(d); }); };
    API.touch = function (id) { (cache || []).forEach(function (d) { if (d.id === id) d.accessed = today(); }); };
    API.del = function (id) {
      if (String(id).indexOf('KYC-') === 0) return Promise.reject({ code: 'denied' });
      return owned(id).then(function (d) {
        return Promise.all((d.pages || []).filter(function (p) { return p.lockerId; }).map(function (p) { return AM.del('/api/locker/documents/' + p.lockerId + '?employee_id=' + encodeURIComponent(eid())); }))
          .then(function () { return fromStore(d) ? null : AM.del('/api/v2/docs/documents_meta/' + encodeURIComponent(d.id)); })
          .then(function () { cache = cache.filter(function (x) { return x.id !== id; }); DB.docs = cache; return true; });
      });
    };
    API.replace = function (id, pages) {
      return owned(id).then(function (d) {
        var olds = (d.pages || []).filter(function (p) { return p.lockerId; });
        d.pages = pages.map(function (p) { var pid = 'p' + Math.random().toString(36).slice(2); DB.blobs[pid] = p.url; return { id: pid, type: p.type, size: p.size }; });
        d.size = pages.reduce(function (a, p) { return a + p.size; }, 0);
        return API.save(d).then(function (n) { olds.forEach(function (p) { AM.del('/api/locker/documents/' + p.lockerId + '?employee_id=' + encodeURIComponent(eid())).catch(function () {}); }); return n; });
      });
    };
    API.link = function () { return Promise.reject({ code: 'share', message: 'Secure share links are not available yet. Open the document and share it from your device.' }); };
    API.revoke = function () { return Promise.reject({ code: 'denied' }); };
    API.links = function () { return Promise.resolve([]); };
    API.resolve = function () { return Promise.reject({ code: 'denied' }); };
    API.consent = function (c) { var n = Object.assign({ id: 'c' + Date.now().toString(36), owner: USER, at: Date.now(), revoked: false }, c); DB.consents.unshift(n); return AM.put('/api/v2/docs/documents_meta/_consents', { data: { list: DB.consents } }).then(function () { return clone(n); }); };
    API.revokeConsent = function (id) { var c = DB.consents.filter(function (x) { return x.id === id; })[0]; if (!c) return Promise.reject({ code: 'denied' }); c.revoked = true; return AM.put('/api/v2/docs/documents_meta/_consents', { data: { list: DB.consents } }).then(function () { return clone(c); }); };
    API.wipe = function () { return all().then(function (L) { return Promise.all(L.filter(function (d) { return d.id.indexOf('KYC-') !== 0; }).map(function (d) { return API.del(d.id).catch(function () {}); })); }).then(function () { return true; }); };
  });

  X.after.push(function (W) {
    DB.docs = []; DB.links = []; DB.audit = []; DB.blobs = {};
    // the app keypad (4-digit PIN or fingerprint / face) replaces this module's own PIN and re-check sheets
    if (AM.lock && (AM.lock.supported || AM.lock.native)) {
      W.pinSheet = function (then) { AM.lock.verify('Open your document locker').then(function () { then(); }, function () {}); };
      W.reauth = function (reason, then) { if (Date.now() < store.reauth) return then(); AM.lock.verify(reason).then(function () { store.reauth = Date.now() + 120000; then(); }, function () {}); };
    }
    try { if (!(AM.lock && (AM.lock.supported || AM.lock.native))) { store.locked = false; store.reauth = Date.now() + 12 * 3600e3; } } catch (e) {}
    // phone photos are made smaller (longest side 1800 px) as soon as they are picked: full camera photos
    // (12 MP, several MB each) made the locker slow after an upload and could pass the 2 MB file limit
    var baseCheck = W.checkFile;
    if (typeof baseCheck === 'function') W.checkFile = function (f) {
      return baseCheck(f).then(function (r) {
        if (!r || !r.ok || !/^image\/(jpeg|png)$/.test(r.type) || r.size < 350 * 1024) return r;
        return new Promise(function (res) {
          var im = new Image();
          im.onload = function () {
            try {
              var k = Math.min(1, 1800 / Math.max(im.naturalWidth, im.naturalHeight));
              if (k === 1 && r.size < 1.4 * 1048576) return res(r);
              var c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
              var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
              var u = c.toDataURL('image/jpeg', 0.85); c.width = c.height = 0;
              res(Object.assign({}, r, { type: 'image/jpeg', url: u, size: Math.round((u.length - 23) * 0.75), name: String(r.name || 'photo').replace(/\.png$/i, '.jpg') }));
            } catch (e) { res(r); }
          };
          im.onerror = function () { res(r); };
          im.src = r.url;
        });
      });
    };
    // file pages are fetched from the server the first time they are opened
    var baseView = W.viewDoc;
    W.viewDoc = function (d) {
      var need = (d.pages || []).filter(function (p) { return (p.lockerId || p.kycDoc) && !DB.blobs[p.id]; });
      if (!need.length) return baseView(d);
      Promise.all(need.map(function (p) {
        if (p.kycDoc) return AM.get('/api/kyc/' + eid() + '/document/' + p.kycDoc).then(function (r) { var b = String(r.file_base64 || ''); DB.blobs[p.id] = /^data:/.test(b) ? b : 'data:' + (r.mime_type || p.type) + ';base64,' + b; p.type = r.mime_type || p.type; });
        return AM.get('/api/locker/documents/' + p.lockerId + '/download?format=json').then(function (r) { DB.blobs[p.id] = 'data:' + (r.document_type || p.type) + ';base64,' + (r.file_base64 || ''); });
      }))
        .then(function () { baseView(d); }, function () { toast('Could not open the document. Check your connection.'); });
    };
    if (!(AM.lock && (AM.lock.supported || AM.lock.native))) setTimeout(function () { try { if (cur && cur.name === 'lock') { stack = []; go('dash'); } } catch (e) {} }, 0);
    /* The app opens the Locker straight on its documents (Locker tab, Home tiles). While the Locker is locked it now
       always shows the unlock screen first and asks for the PIN / fingerprint at once; after unlocking it opens. */
    if (AM.lock && (AM.lock.supported || AM.lock.native) && W.__dl) {
      var dl = W.__dl, baseGo = dl.go, asking = false;
      var ask = function () {
        if (asking) return; asking = true;
        AM.lock.verify('Open your document locker').then(function () {
          asking = false; store.locked = false; store.reauth = Date.now() + 120000;
          try { resetIdle(); } catch (e) {}
          if (dl.cur() === 'lock') toDash();
        }, function () { asking = false; if (dl.cur() === 'lock') { stack = [{ name: 'lock', p: {} }]; cur = stack[0]; back(); } });
      };
      dl.go = function (n, p) {
        if (store.locked && n !== 'lock') { if (dl.cur() !== 'lock') { stack = []; baseGo('lock'); } ask(); return; }
        return baseGo(n, p);
      };
    }
  });
})();
