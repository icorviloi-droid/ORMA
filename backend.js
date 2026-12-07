/* ORMA: prijava (email + lozinka) i sloj baze (Supabase).
   Stranica ispod očekuje isto sučelje kao u Claudeu (claude.use('db'|'user'|'sample')),
   pa ovdje isto sučelje ostvarujemo preko Supabasea. */
(function () {
  'use strict';
  var CFG = window.ORMA_CONFIG;
  var LANG = 'hr';
  try { LANG = localStorage.getItem('lang') === 'en' ? 'en' : 'hr'; } catch (e) {}
  var T = function (hr, en) { return LANG === 'en' ? en : hr; };

  if (!window.supabase || !CFG) {
    window.claude = { use: function () { return Promise.resolve(null); } };
    return;
  }
  var sb = window.supabase.createClient(CFG.url, CFG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  var session = null;
  var listeners = {};
  var poke = function (c) { (listeners[c] || []).forEach(function (f) { f(); }); };
  var pokeAll = function () { Object.keys(listeners).forEach(poke); };
  var errOf = function (e) { var x = new Error(e && e.message || 'error'); x.code = e && (e.code || e.status) || 'error'; return x; };

  /* ---------- prijava ---------- */
  var css = document.createElement('style');
  css.textContent =
    '#auth{position:fixed;inset:0;z-index:100;background:var(--bg,#fff);color:var(--ink,#111);overflow-y:auto;display:flex;justify-content:center;padding:max(24px,env(safe-area-inset-top,0px)) 20px 40px}' +
    '#auth .box{width:100%;max-width:380px;display:flex;flex-direction:column;gap:16px;margin-top:8vh}' +
    '#auth h1{font-family:var(--font-display,sans-serif);font-weight:500;font-size:26px;letter-spacing:.4em;text-transform:uppercase;margin:0;padding-left:.1em}' +
    '#auth p{margin:0}#auth .tabsx{display:flex;gap:22px;border-bottom:1px solid var(--line,#e4e4e0)}' +
    '#auth .tabsx button{background:none;border:0;border-bottom:1px solid transparent;padding:8px 0;font-family:var(--font-display,sans-serif);font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted,#76766f);margin-bottom:-1px}' +
    '#auth .tabsx button[aria-pressed="true"]{color:var(--ink,#111);border-bottom-color:var(--ink,#111)}' +
    '#auth form{display:flex;flex-direction:column;gap:14px}' +
    '#auth .linkb{background:none;border:0;padding:0;text-align:left;color:var(--muted,#76766f);font-size:12px;text-decoration:underline;width:fit-content}' +
    '#auth .am{min-height:1.3em;font-size:12px;color:var(--warn,#b3261e)}#auth .am.ok{color:var(--ink,#111)}' +
    '#auth .fine{font-size:11px;color:var(--muted,#76766f);line-height:1.5}' +
    '#auth .lg{align-self:flex-end;font-size:11px}' +
    '#auth .pwt{position:absolute;right:0;bottom:8px;background:none;border:0;padding:4px;color:var(--muted,#76766f);display:flex;align-items:center}';
  document.head.appendChild(css);

  var authEl = null, inRecovery = false;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function msgOf(e) {
    var m = String(e && e.message || '');
    if (/invalid login/i.test(m)) return T('Pogrešan email ili lozinka.', 'Wrong email or password.');
    if (/already registered|already been registered/i.test(m)) return T('Taj email već ima račun. Prijavi se.', 'That email already has an account. Sign in.');
    if (/not confirmed/i.test(m)) return T('Potvrdi email: provjeri inbox i klikni link.', 'Confirm your email: check your inbox and click the link.');
    if (/password/i.test(m) && /(6|least|short|weak)/i.test(m)) return T('Lozinka mora imati barem 6 znakova.', 'Password must be at least 6 characters.');
    if (/rate|too many|seconds/i.test(m)) return T('Previše pokušaja, pričekaj malo.', 'Too many attempts, wait a bit.');
    if (/fetch|network/i.test(m)) return T('Ne mogu se spojiti. Provjeri vezu.', 'Can’t connect. Check your connection.');
    return T('Nije uspjelo, pokušaj ponovo.', 'Something went wrong, try again.');
  }
  function openAuth(mode, done) {
    if (authEl) authEl.remove();
    authEl = document.createElement('div'); authEl.id = 'auth';
    inRecovery = mode === 'recovery';
    var recovery = mode === 'recovery', signup = mode === 'signup', forgot = mode === 'forgot';
    var title = recovery ? T('Nova lozinka', 'New password') : '';
    var h = '<div class="box">' + (recovery ? '' : '<button type="button" class="linkb" data-close="1" style="align-self:flex-end;text-decoration:none;font-size:22px;line-height:1" aria-label="' + T('Zatvori', 'Close') + '">\u00d7</button>') + '<h1>ORMA</h1>';
    if (!recovery) {
      h += '<div class="tabsx"><button data-m="login" aria-pressed="' + (mode === 'login') + '">' + T('Prijava', 'Sign in') + '</button><button data-m="signup" aria-pressed="' + signup + '">' + T('Registracija', 'Sign up') + '</button>' +
        '<button class="lg" data-m="lang" aria-label="Language" style="margin-left:auto">' + (LANG === 'en' ? 'HR' : 'EN') + '</button></div>';
    } else h += '<p>' + title + '</p>';
    h += '<form id="af" novalidate>';
    if (signup) h += '<label>' + T('Ime', 'Name') + '<input type="text" id="a-name" autocomplete="given-name" maxlength="40"></label>';
    if (!recovery) h += '<label>Email<input type="email" id="a-email" autocomplete="email" inputmode="email" autocapitalize="off"></label>';
    if (!forgot) h += '<label>' + (recovery ? T('Nova lozinka', 'New password') : T('Lozinka', 'Password')) + '<input type="password" id="a-pass" autocomplete="' + (login(mode) ? 'current-password' : 'new-password') + '"></label>';
    h += '<p class="am" id="am" role="status"></p>';
    h += '<button class="btn primary" id="a-go" type="submit">' + (recovery ? T('Spremi lozinku', 'Save password') : forgot ? T('Pošalji link za novu lozinku', 'Send reset link') : signup ? T('Napravi račun', 'Create account') : T('Prijavi se', 'Sign in')) + '</button>';
    if (mode === 'login') h += '<button type="button" class="linkb" data-m="forgot">' + T('Zaboravila sam lozinku', 'Forgot password') + '</button>';
    if (forgot) h += '<button type="button" class="linkb" data-m="login">' + T('Natrag na prijavu', 'Back to sign in') + '</button>';
    h += '</form>';
    if (signup) h += '<p class="fine">' + T('Vlasnica aplikacije vidi tvoje ime, email i koliko komada i rezervacija imaš. Sadržaj komada koje ne dijeliš ne vidi.', 'The app owner sees your name, email and how many items and bookings you have. They can’t see the content of items you don’t share.') + '</p>';
    h += '</div>';
    authEl.innerHTML = h; document.body.appendChild(authEl);
    var am = authEl.querySelector('#am');
    var say = function (t, ok) { am.textContent = t || ''; am.className = 'am' + (ok ? ' ok' : ''); };
    var cl = authEl.querySelector('[data-close]'); if (cl) cl.addEventListener('click', closeAuth);
    authEl.querySelectorAll('[data-m]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = b.getAttribute('data-m');
        if (m === 'lang') { LANG = LANG === 'en' ? 'hr' : 'en'; try { localStorage.setItem('lang', LANG); } catch (e) {} document.documentElement.lang = LANG; openAuth(mode, done); return; }
        openAuth(m, done);
      });
    });
    authEl.querySelector('#af').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var go = authEl.querySelector('#a-go'); go.disabled = true; say('');
      var val = function (id) { var e = authEl.querySelector(id); return e ? e.value.trim() : ''; };
      try {
        if (recovery) {
          var np = authEl.querySelector('#a-pass').value;
          if (np.length < 6) { say(T('Lozinka mora imati barem 6 znakova.', 'Password must be at least 6 characters.')); go.disabled = false; return; }
          var r0 = await sb.auth.updateUser({ password: np });
          if (r0.error) throw r0.error;
          say(T('Lozinka je spremljena.', 'Password saved.'), true);
          setTimeout(function () { closeAuth(); }, 800);
          return;
        }
        var email = val('#a-email');
        if (!/^\S+@\S+\.\S+$/.test(email)) { say(T('Upiši ispravan email.', 'Enter a valid email.')); go.disabled = false; return; }
        if (forgot) {
          var rf = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
          if (rf.error) throw rf.error;
          say(T('Poslali smo link na email. Provjeri i spam.', 'We sent a link to your email. Check spam too.'), true); go.disabled = false; return;
        }
        var pass = authEl.querySelector('#a-pass').value;
        if (pass.length < 6) { say(T('Lozinka mora imati barem 6 znakova.', 'Password must be at least 6 characters.')); go.disabled = false; return; }
        if (signup) {
          var nm = val('#a-name');
          if (!nm) { say(T('Upiši svoje ime.', 'Enter your name.')); go.disabled = false; return; }
          var rs = await sb.auth.signUp({ email: email, password: pass, options: { data: { name: nm }, emailRedirectTo: location.origin + location.pathname } });
          if (rs.error) throw rs.error;
          if (!rs.data.session) { say(T('Račun je napravljen. Potvrdi email (link u inboxu), pa se prijavi.', 'Account created. Confirm your email (link in your inbox), then sign in.'), true); go.disabled = false; return; }
        } else {
          var rl = await sb.auth.signInWithPassword({ email: email, password: pass });
          if (rl.error) throw rl.error;
        }
      } catch (e) { say(msgOf(e)); go.disabled = false; }
    });
    authEl.querySelectorAll('input[type=password]').forEach(function (inp) {
      var lab = inp.parentNode; lab.style.position = 'relative'; inp.style.paddingRight = '36px';
      var EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
      var EYEOFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7c2 0 3.8.7 5.3 1.6M22 12s-3.6 7-10 7c-2 0-3.8-.7-5.3-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';
      var t = document.createElement('button'); t.type = 'button'; t.className = 'pwt'; t.innerHTML = EYE;
      t.setAttribute('aria-label', T('Prikaži lozinku', 'Show password'));
      t.addEventListener('click', function () {
        var show = inp.type === 'password'; inp.type = show ? 'text' : 'password';
        t.innerHTML = show ? EYEOFF : EYE;
        t.setAttribute('aria-label', show ? T('Sakrij lozinku', 'Hide password') : T('Prikaži lozinku', 'Show password')); inp.focus();
      });
      lab.appendChild(t);
    });
    var first = authEl.querySelector('input'); if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 30);
  }
  function login(m) { return m === 'login'; }
  function closeAuth() { inRecovery = false; if (authEl) { authEl.remove(); authEl = null; } }

  var guestBoot = false, checkedRes, checked = new Promise(function (r) { checkedRes = r; });
  var readyRes;
  var ready = new Promise(function (res) { readyRes = res; });
  sb.auth.onAuthStateChange(function (ev, s) {
    session = s;
    if (ev === 'PASSWORD_RECOVERY') { openAuth('recovery'); }
    if (s && ev !== 'PASSWORD_RECOVERY') { if (!inRecovery) closeAuth(); readyRes(); if (guestBoot && ev === 'SIGNED_IN') location.reload(); }
    if (ev === 'SIGNED_OUT') { location.reload(); }
  });
  sb.auth.getSession().then(function (r) {
    session = r.data && r.data.session;
    if (session) readyRes(); else guestBoot = true;
    checkedRes();
  }).catch(function () { guestBoot = true; checkedRes(); });

  /* ---------- baza ---------- */
  var ALPHA = 'abcdefghijklmnopqrstuvwxyz0123456789';
  function genId() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ALPHA[b % 36]; }).join(''); }
  function ownerOf(d) { return d.owner || d.by || d.createdBy || session.user.id; }
  function ref(c, id) {
    return {
      id: id,
      get: async function () {
        var r = await sb.from('docs').select('data').eq('collection', c).eq('id', id).maybeSingle();
        if (r.error) throw errOf(r.error);
        return { exists: !!r.data, id: id, data: function () { return r.data ? r.data.data : undefined; } };
      },
      set: async function (d) {
        var r = await sb.from('docs').upsert({ collection: c, id: id, owner: ownerOf(d), data: d, updated_at: new Date().toISOString() });
        if (r.error) throw errOf(r.error); poke(c);
      },
      update: async function (p) {
        var r = await sb.rpc('doc_update', { p_collection: c, p_id: id, p_patch: p });
        if (r.error) throw errOf(r.error); poke(c);
      },
      delete: async function () {
        var r = await sb.from('docs').delete().eq('collection', c).eq('id', id);
        if (r.error) throw errOf(r.error); poke(c);
      }
    };
  }
  function query(c, filter) {
    return {
      onSnapshot: function (cb, eb) {
        var alive = true, t = null;
        var load = async function () {
          try {
            var r = await sb.from('docs').select('id,data').eq('collection', c).order('created_at', { ascending: false }).limit(2000);
            if (r.error) throw r.error;
            var rows = r.data.map(function (x) { return { id: x.id, data: function () { return x.data; } }; });
            if (filter) rows = rows.filter(function (x) { return filter(x.data()); });
            if (alive) cb({ docs: rows });
          } catch (e) { if (alive && eb) eb({ code: e && (e.code || e.status) || 'greška' }); }
        };
        var kick = function () { clearTimeout(t); t = setTimeout(load, 250); };
        (listeners[c] = listeners[c] || new Set()).add(kick);
        load();
        return function () { alive = false; listeners[c].delete(kick); };
      }
    };
  }
  var db = {
    collection: function (c) {
      return {
        doc: function (id) { return ref(c, id || genId()); },
        add: async function (d) { var r = ref(c, genId()); await r.set(d); return r; },
        where: function (f, op, v) { return query(c, function (d) { return op === 'array-contains' ? (d[f] || []).indexOf(v) >= 0 : true; }); },
        onSnapshot: function (cb, eb) { return query(c).onSnapshot(cb, eb); }
      };
    },
    doc: function (path) { var p = String(path).split('/'); return ref(p[0], p.slice(1).join('/')); },
    join: async function (code) {
      var r = await sb.rpc('join_closet', { p_code: code });
      if (r.error) throw errOf(r.error); poke('closets'); return r.data;
    }
  };

  /* zivo osvjezavanje */
  var chan = null;
  function startRealtime() {
    if (chan) return;
    try {
      chan = sb.channel('docs-changes').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, function (p) {
        var c = (p.new && p.new.collection) || (p.old && p.old.collection);
        if (c) poke(c); else pokeAll();
      }).subscribe();
    } catch (e) {}
  }

  /* ---------- korisnik ---------- */
  var user = {
    id: async function () { return session && session.user ? session.user.id : null; },
    me: async function () { return { id: session.user.id, name: (session.user.user_metadata && session.user.user_metadata.name) || '' }; },
    can: async function () { return true; },
    canEdit: async function () { return true; },
    isOwner: async function () { try { var r = await sb.rpc('is_admin'); return !!r.data; } catch (e) { return false; } },
    profiles: async function (ids) {
      var out = {}; if (!ids || !ids.length) return out;
      var r = await sb.from('profiles').select('id,name').in('id', ids);
      if (r.error) throw errOf(r.error);
      r.data.forEach(function (p) { out[p.id] = { name: p.name || '' }; });
      return out;
    }
  };

  window.claude = {
    use: async function (name) {
      await checked;
      if (!session) return null;
      await ready;
      if (name === 'db') { startRealtime(); return db; }
      if (name === 'user') return user;
      return null; /* 'sample' (AI) nije dostupan u ovoj verziji */
    }
  };
  window.ORMA = {
    openAuth: function (m) { openAuth(m || 'login'); },
    signOut: async function () { await sb.auth.signOut(); },
    adminUsers: async function () {
      var r = await sb.rpc('admin_users');
      if (r.error) return null;
      return r.data;
    }
  };
})();
