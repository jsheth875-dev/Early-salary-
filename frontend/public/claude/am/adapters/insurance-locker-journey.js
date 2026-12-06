/* Insurance Locker (Claude) <-> Advance Money backend.
 * Policies: GET /api/insurance/policies/{eid}; new policies with a document are also created with
 * POST /api/insurance/policies (so HR/admin and existing screens see them). The full Claude record (product,
 * holder, nominee, reminders, renewal and claim-assistance requests, extra documents) is the user's record in
 * /api/v2/docs/insurance_meta. Files are stored with the existing locker API (POST /api/locker/documents) and
 * opened with GET /api/locker/documents/{id}/download or /api/insurance/policies/{id}/download.
 * Document access uses the signed-in session (OTP / biometric + app lock); no PIN is simulated.
 * Renewal and claim requests become support tickets. OCR is not connected (manual entry). */
(function () {
  var X = window.AMX, AM = window.AM;
  if (!X || !X.live) return;
  var cache = null, eid = function () { return AM.eid(); };
  var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
  var uid = function () { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  var toBackend = { life: 'life', health: 'health', motor: 'vehicle' };
  var fromBackend = { life: 'life', health: 'health', vehicle: 'motor', personal_accident: 'health' };
  var freqTo = { yearly: 'annually', 'half-yearly': 'half_yearly', quarterly: 'quarterly', monthly: 'monthly', single: 'annually' };
  var iso = function (v) { return v ? String(v).slice(0, 10) : ''; };
  function b64(blob) {
    return fetch(blob.url).then(function (r) { return r.blob(); }).then(function (b) {
      return new Promise(function (res, rej) { var f = new FileReader(); f.onload = function () { res(String(f.result).split(',')[1] || ''); }; f.onerror = rej; f.readAsDataURL(b); });
    });
  }
  function storeFile(p, blob) {
    return b64(blob).then(function (data) {
      return AM.post('/api/locker/documents', { employee_id: eid(), category: 'other', title: 'Insurance: ' + (p.insurer || '') + ' ' + (p.number || ''), document_number: p.number || '', expiry_date: p.expiry || '', document_name: blob.name || 'policy.pdf', document_type: blob.type || 'application/pdf', document_base64: data })
        .then(function (r) { var d = r.document || {}; return { id: 'L' + d.id, lockerId: d.id, name: blob.name, type: blob.type, size: blob.size, data: data }; });
    });
  }
  function saveMeta(p) { var d = clone(p); d.docs = (d.docs || []).map(function (x) { delete x.data; return x; }); return AM.put('/api/v2/docs/insurance_meta/' + encodeURIComponent(p.id), { data: d }).then(function () { return clone(p); }); }
  function all() {
    if (cache) return Promise.resolve(cache);
    return Promise.all([AM.get('/api/insurance/policies/' + eid()).catch(function () { return {}; }), AM.get('/api/v2/docs/insurance_meta').catch(function () { return {}; })]).then(function (r) {
      var meta = ((r[1] && r[1].items) || []).map(function (m) { m.id = m.id || m._key; delete m._key; return m; });
      var byBackend = {}; meta.forEach(function (m) { if (m.backendId) byBackend[m.backendId] = m; });
      var fromServer = ((r[0] && r[0].policies) || []).filter(function (b) { return !byBackend[b.id]; }).map(function (b) {
        return { id: 'b-' + b.id, backendId: b.id, cat: fromBackend[b.category] || 'health', insurer: b.provider_name || 'Insurer', product: '', number: b.policy_number || '', holder: AM.user().name || '',
          start: iso(b.created_at), expiry: iso(b.expiry_date || b.maturity_date || b.renewal_date), sum: Number(b.coverage_amount || 0), premium: Number(b.premium_amount || 0),
          freq: ({ annually: 'yearly', half_yearly: 'half-yearly', quarterly: 'quarterly' })[b.payment_frequency] || 'yearly', nextDue: iso(b.renewal_date) || null,
          verified: false, docs: b.document_name ? [{ id: 'B' + b.id, backend: b.id, name: b.document_name, type: b.document_type, size: 0 }] : [], rem: { d30: true, d15: false, d7: true, d1: true, d0: true }, claims: [], renewal: null, created: iso(b.created_at) };
      });
      cache = meta.concat(fromServer);
      return cache;
    });
  }
  function fnd(id) { return all().then(function (L) { var p = L.filter(function (x) { return x.id === id; })[0]; if (!p) throw { code: 'missing' }; return p; }); }
  function ticket(subject, cat, text, ref) { return AM.post('/api/v2/support/tickets', { subject: subject, category: cat, description: text, related_ref: ref || '' }).then(function (r) { return (r.ticket && r.ticket.number) || ''; }); }

  X.api.push(function (API) {
    API.list = function () { return all().then(clone, function () { throw { code: 'network' }; }); };
    API.ocr = function () { return Promise.reject({ code: 'ocr' }); }; // not connected: the form is filled by hand
    API.save = function (p, blob) {
      return all().then(function (L) {
        if (L.some(function (x) { return x.insurer.toLowerCase() === String(p.insurer).toLowerCase() && String(x.number).toLowerCase() === String(p.number).toLowerCase() && x.id !== p.id; })) throw { code: 'dup' };
        var isNew = !p.id, n;
        if (isNew) { n = Object.assign({ id: uid(), verified: false, docs: [], rem: { d30: true, d15: false, d7: true, d1: true, d0: true }, claims: [], renewal: null, created: new Date().toISOString().slice(0, 10) }, p); L.unshift(n); }
        else { var i = L.findIndex(function (x) { return x.id === p.id; }); n = Object.assign({}, L[i], p, { docs: L[i].docs, claims: L[i].claims, renewal: L[i].renewal, rem: L[i].rem }); L[i] = n; }
        var chain = Promise.resolve();
        if (blob) chain = storeFile(n, blob).then(function (d) {
          var data = d.data; delete d.data; n.docs.push(d);
          if (!n.backendId && toBackend[n.cat] && Number(n.sum) > 0) {
            return AM.post('/api/insurance/policies', { employee_id: eid(), category: toBackend[n.cat], provider_name: n.insurer, policy_number: n.number || '', coverage_amount: Number(n.sum), premium_amount: Number(n.premium || 0), payment_frequency: freqTo[n.freq] || 'annually', premium_paying_term: n.ppt || '', renewal_date: iso(n.nextDue), expiry_date: n.cat === 'life' ? '' : iso(n.expiry), maturity_date: n.cat === 'life' ? iso(n.expiry) : '', document_name: d.name || 'policy.pdf', document_type: d.type || 'application/pdf', document_base64: data })
              .then(function (r) { if (r && r.policy) n.backendId = r.policy.id; }, function () {});
          }
        });
        return chain.then(function () { return saveMeta(n); });
      }).catch(function (e) { throw e && e.code ? e : { code: 'network' }; });
    };
    API.patch = function (id, patch) { return fnd(id).then(function (p) { Object.assign(p, patch); return saveMeta(p); }); };
    API.addDoc = function (id, blob, replaceId) {
      return fnd(id).then(function (p) {
        return storeFile(p, blob).then(function (d) {
          delete d.data; d.replaced = !!replaceId;
          if (replaceId) { var i = p.docs.findIndex(function (x) { return x.id === replaceId; }); var old = p.docs[i]; p.docs[i] = d; if (old && old.lockerId) AM.del('/api/locker/documents/' + old.lockerId + '?employee_id=' + encodeURIComponent(eid())).catch(function () {}); }
          else p.docs.push(d);
          return saveMeta(p);
        });
      });
    };
    API.delDoc = function (id, did) {
      return fnd(id).then(function (p) {
        var d = p.docs.filter(function (x) { return x.id === did; })[0];
        if (d && d.lockerId) AM.del('/api/locker/documents/' + d.lockerId + '?employee_id=' + encodeURIComponent(eid())).catch(function () {});
        p.docs = p.docs.filter(function (x) { return x.id !== did; }); return saveMeta(p);
      });
    };
    // the app PIN created at first sign-in (am/lock.js); checked on this device, never simulated
    API.auth = function (pin) {
      var LK = AM.lock;
      if (!LK || !LK.supported) return LK && LK.native ? LK.verify('Open your insurance locker').then(function () { return { until: Date.now() + 300000 }; }, function () { throw { code: 'auth' }; }) : Promise.reject({ code: 'auth' });
      if (!LK.hasPin()) return LK.setup({ reason: 'Create your 4-digit app PIN to protect your insurance locker.', cancel: true }).then(function (ok) { if (!ok) throw { code: 'auth' }; return { until: Date.now() + 300000 }; });
      return LK.check(pin).then(function (ok) { if (!ok) throw { code: 'auth' }; return { until: Date.now() + 300000 }; }, function () { throw { code: 'auth' }; });
    };
    API.link = function (did, mins) {
      return all().then(function (L) {
        var d = null; L.forEach(function (p) { p.docs.forEach(function (x) { if (x.id === did) d = x; }); });
        if (!d) throw { code: 'missing' };
        var req = d.lockerId ? AM.get('/api/locker/documents/' + d.lockerId + '/download?format=json') : AM.get('/api/insurance/policies/' + d.backend + '/download?format=json');
        return req.then(function (r) {
          var data = r.file_base64 || r.document_base64 || '', type = r.document_type || d.type || 'application/pdf';
          var bin = atob(data), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
          var url = URL.createObjectURL(new Blob([u], { type: type }));
          window.open(url, '_blank');
          return { url: 'Opened ' + (d.name || 'document') + ' on this device. Share it from there.', exp: Date.now() + mins * 60000 };
        });
      });
    };
    API.renew = function (id, r) { return fnd(id).then(function (p) { return ticket('Insurance renewal: ' + p.insurer, 'Insurance', 'Renewal advice requested for policy ' + (p.number || '') + '. Call ' + (r.phone || '') + ' at ' + (r.slot || 'any time') + '.', p.number).then(function (ref) { p.renewal = { ref: ref, at: new Date().toISOString().slice(0, 10), phone: r.phone, slot: r.slot, status: 'Request received' }; return saveMeta(p); }); }); };
    API.claim = function (id, c) { return fnd(id).then(function (p) { if (c.key && p.claims.some(function (x) { return x.key === c.key; })) return clone(p); return ticket('Insurance claim assistance: ' + p.insurer, 'Insurance', JSON.stringify(c).slice(0, 1500), p.number).then(function (ref) { p.claims.unshift(Object.assign({ ref: ref, status: 'Assistance request received', at: new Date().toISOString().slice(0, 10) }, c)); return saveMeta(p); }); }); };
  });
  X.after.push(function (W) {
    try { DB.pol = []; DB.alt = []; localStorage.removeItem('il_policies_v1'); W.persist = function () {}; } catch (e) {}
    try { store.unlocked = (AM.lock && (AM.lock.supported || AM.lock.native)) ? 0 : Date.now() + 12 * 3600e3; } catch (e) {} // locked until the app PIN is entered
    // the app keypad (4-digit PIN or fingerprint / face) replaces this module's own PIN sheet
    if (AM.lock && (AM.lock.supported || AM.lock.native)) W.needAuth = function (then) { if (Date.now() < store.unlocked) return then(); AM.lock.verify('Policy documents are confidential. Enter your app PIN.').then(function () { store.unlocked = Date.now() + 300000; then(); }, function () {}); };
    // Real view / download / share of stored policy files (fetched from the locker on demand, kept for this visit)
    var FILES = {};
    function fileOf(d) {
      if (FILES[d.id]) return Promise.resolve(FILES[d.id]);
      if (!d.lockerId && !d.backend) return Promise.reject({ code: 'missing' });
      var req = d.lockerId ? AM.get('/api/locker/documents/' + d.lockerId + '/download?format=json') : AM.get('/api/insurance/policies/' + d.backend + '/download?format=json');
      return req.then(function (r) {
        var data = r.file_base64 || r.document_base64 || '', type = r.document_type || r.file_type || d.type || 'application/pdf';
        if (!data) throw { code: 'missing' };
        var bin = atob(String(data).replace(/^data:[^,]*,/, '')), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        var b = new Blob([u], { type: type }); FILES[d.id] = b; W.DB.blobs[d.id] = URL.createObjectURL(b); return b;
      });
    }
    function fname(x, d) { var n = d.name || ((x.insurer || 'policy') + '-' + (x.number || '')); if (!/\.\w{2,4}$/.test(n)) n += /pdf/.test(d.type || '') ? '.pdf' : '.jpg'; return n.replace(/[^\w.\- ]+/g, '_'); }
    function blobFor(x, d) {
      if (FILES[d.id]) return Promise.resolve(FILES[d.id]);
      var u = W.DB.blobs[d.id];
      if (u) return fetch(u).then(function (r) { return r.blob(); }).then(function (b) { FILES[d.id] = b; return b; });
      return fileOf(d);
    }
    var oldView = W.viewDoc;
    W.viewDoc = function (x, d) {
      if (W.DB.blobs[d.id] || d.sample) return oldView(x, d);
      W.toast('Opening document…');
      fileOf(d).then(function () { oldView(x, d); }, function () { W.toast('Could not open this document. Check your connection and try again.'); });
    };
    W.dlDoc = function (x, d) {
      blobFor(x, d).then(function (b) {
        var a = W.document.createElement('a'); a.href = URL.createObjectURL(b); a.download = fname(x, d); W.document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
        W.toast('Downloaded ' + fname(x, d));
      }, function () { W.toast('Could not download this document. Check your connection and try again.'); });
    };
    W.shareDoc = function (x, d) {
      blobFor(x, d).then(function (b) {
        var f = new File([b], fname(x, d), { type: b.type || d.type || 'application/pdf' });
        var nav = W.navigator;
        if (nav.canShare && nav.canShare({ files: [f] })) return nav.share({ files: [f], title: (x.insurer || 'Policy') + ' policy document' }).catch(function () {});
        W.dlDoc(x, d); W.toast('Sharing is not available here, so the file was downloaded. Share it from your downloads.');
      }, function () { W.toast('Could not share this document. Check your connection and try again.'); });
    };
    // stored documents are not "unavailable": they load from the locker when opened
    try {
      var oldDocs = W.V.docs, oldAfter = oldDocs.after;
      W.V.docs = function (p) {
        var x = W.pget(p.id), h = oldDocs(p);
        (x && x.docs || []).forEach(function (d) { if (!d.sample && !W.DB.blobs[d.id] && (d.lockerId || d.backend)) h = h.replace('Unavailable in this session', 'Stored securely'); });
        return h;
      };
      W.V.docs.after = oldAfter;
    } catch (e) {}
  });
})();
