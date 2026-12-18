const STORAGE_KEY = 'sarthis_telvanni_sheet_v2';
  const MODE_KEY = 'sarthis_telvanni_roll_mode';
  // Servidor (Node + MongoDB). Se abrir o arquivo direto do disco, aponta para o servidor local.
  const API = location.protocol === 'file:' ? 'https://sarthis-tau.vercel.app/' : '';
  const IMG_KEYS = ['sarthis', 'salamandra', 'devon', 'sylph', 'caos'];
  let ready = false, saveTimer = null;

  function openTab(evt, tabId) {
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    evt.currentTarget.classList.add('active');
  }

  function setStatus(s) {
    const el = document.getElementById('sync-status');
    const map = { saving: ['⏳ Salvando…', ''], ok: ['☁ Sincronizado com o banco', 'ok'], off: ['⚠ Sem conexão com o banco (salvo só neste navegador)', 'off'] };
    el.textContent = map[s][0];
    el.className = 'sync ' + map[s][1];
  }

  /* ---------- Fotos (coleção "fotos") ---------- */
  function isPhoto(src) { return src && src.startsWith('data:image/') && !src.startsWith('data:image/svg+xml;utf8,'); }

  async function pushFoto(key) {
    const src = document.getElementById('img-' + key).src;
    if (!isPhoto(src)) return;
    try {
      const r = await fetch(API + '/api/fotos/' + key, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: src }) });
      if (!r.ok) throw new Error(r.status);
      setStatus('ok');
    } catch (e) { setStatus('off'); }
  }

  function updateImage(event, imgId) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
      document.getElementById(imgId).src = e.target.result;
      cacheLocal();
      if (ready) { setStatus('saving'); pushFoto(imgId.replace('img-', '')); }
    };
    reader.readAsDataURL(file);
  }

  /* ---------- Coleta dos dados da ficha ---------- */
  const txt = el => (el ? el.textContent.trim() : '');

  function getCampos() {
    const vit = c => { const s = document.querySelectorAll('.vital-card.' + c + ' .vital-value span'); return { atual: txt(s[0]), max: txt(s[1]) }; };
    const atributos = Array.from(document.querySelectorAll('.attr-box')).map(b => ({
      nome: txt(b.querySelector('.attr-name')), valor: txt(b.querySelector('.attr-score')),
      modificador: txt(b.querySelector('.attr-mod')), vantagem: b.querySelector('.adv-btn').dataset.adv
    }));
    const pericias = Array.from(document.querySelectorAll('#tab-atributos td.rk')).map(td => ({
      nome: txt(td), bonus: txt(td.nextElementSibling), vantagem: td.parentElement.querySelector('.adv-btn').dataset.adv
    }));
    const invocacoes = Array.from(document.querySelectorAll('.summon-card')).map(c => ({
      nome: txt(c.querySelector('.summon-title')), descricao: txt(c.querySelector('.summon-tag')),
      campos: Array.from(c.querySelectorAll('.mini-box')).map(m => ({ nome: txt(m.querySelector('strong')), valor: txt(m.querySelector('span')) }))
    }));
    return {
      nome: txt(document.querySelector('.char-info h1')), subtitulo: txt(document.querySelector('.subtitle')),
      vida: vit('hp'), mana: vit('mp'), aura: vit('ap'), classe_armadura: txt(document.querySelector('.vital-card.ca .vital-value')),
      atributos, pericias, invocacoes
    };
  }

  function getSheetData() {
    return {
      campos: getCampos(),
      editables: Array.from(document.querySelectorAll('[contenteditable="true"]')).map(el => el.innerHTML),
      adv: getAdvList(),
      notas: document.getElementById('notes-field').value
    };
  }

  function applySheetData(data) {
    if (!data) return;
    if (data.editables) {
      const els = document.querySelectorAll('[contenteditable="true"]');
      data.editables.forEach((val, idx) => { if (els[idx]) els[idx].innerHTML = val; });
    }
    if (data.adv) applyAdvList(data.adv);
    if (data.notes !== undefined && data.notas === undefined) data.notas = data.notes; // formato antigo
    if (data.images && !data.fotos) { data.fotos = {}; IMG_KEYS.forEach(k => { if (isPhoto(data.images[k])) data.fotos[k] = data.images[k]; }); }
    if (data.notas !== undefined) document.getElementById('notes-field').value = data.notas;
    if (data.fotos) IMG_KEYS.forEach(k => { if (data.fotos[k]) document.getElementById('img-' + k).src = data.fotos[k]; });
  }

  /* ---------- Cache local (reserva caso o banco esteja fora do ar) ---------- */
  function cacheLocal() {
    const d = getSheetData(); delete d.campos;
    d.fotos = {};
    IMG_KEYS.forEach(k => { const s = document.getElementById('img-' + k).src; if (isPhoto(s)) d.fotos[k] = s; });
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); }
    catch (e) { delete d.fotos; try { localStorage.setItem(STORAGE_KEY, JSON.stringify(d)); } catch (e2) {} }
  }

  /* ---------- Sincronização com o MongoDB (via servidor) ---------- */
  async function pushToServer(notify) {
    if (!ready) return;
    try {
      const r = await fetch(API + '/api/ficha', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(getSheetData()) });
      if (!r.ok) throw new Error(r.status);
      setStatus('ok');
      if (notify) alert('Ficha salva no banco de dados!');
    } catch (e) {
      setStatus('off');
      if (notify) alert('Não foi possível salvar no banco. Confira se o servidor está rodando (npm start).');
    }
  }

  function saveData(notify = false) {
    cacheLocal();
    if (!ready) return;
    clearTimeout(saveTimer);
    setStatus('saving');
    if (notify) pushToServer(true);
    else saveTimer = setTimeout(() => pushToServer(false), 800);
  }

  async function loadAll() {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) {}
    try {
      const [fr, pr] = await Promise.all([fetch(API + '/api/ficha'), fetch(API + '/api/fotos')]);
      if (!fr.ok || !pr.ok) throw new Error('api');
      const doc = await fr.json();
      const fotos = await pr.json();
      if (doc && doc.editables) {
        applySheetData({ editables: doc.editables, adv: doc.adv, notas: doc.notas, fotos });
        ready = true;
        setStatus('ok');
      } else {
        // banco vazio: envia o que já existe neste navegador (ou o padrão)
        if (local) applySheetData(local);
        ready = true;
        await pushToServer(false);
        for (const k of IMG_KEYS) await pushFoto(k);
      }
      cacheLocal();
    } catch (e) {
      if (local) applySheetData(local);
      setStatus('off');
      // tenta reconectar a cada 15 s; ao voltar, o que estiver na tela é enviado ao banco
      setTimeout(loadAfterOffline, 15000);
    }
  }
  async function loadAfterOffline() {
    try {
      const r = await fetch(API + '/api/ficha');
      if (!r.ok) throw new Error('api');
      ready = true;
      await pushToServer(false);
      for (const k of IMG_KEYS) await pushFoto(k);
    } catch (e) { setTimeout(loadAfterOffline, 15000); }
  }

  async function resetSheet() {
    if (!confirm('Deseja apagar a ficha do banco de dados e restaurar os valores padrão?')) return;
    try { await fetch(API + '/api/ficha', { method: 'DELETE' }); } catch (e) {}
    localStorage.removeItem(STORAGE_KEY);
    location.reload();
  }

  document.querySelectorAll('[contenteditable="true"]').forEach(el => {
    el.addEventListener('input', () => saveData(false));
  });

  /* ================= ROLAGEM DE DADOS ================= */
  let rollMode = 'n';
  const rollHist = [];
  const $r = id => document.getElementById(id);
  const ADV_LABEL = { n: '— Normal', a: '▲ Vantagem', d: '▼ Desvantagem' };
  const ADV_NEXT = { n: 'a', a: 'd', d: 'n' };
  const ADV_VAL = { n: 0, a: 1, d: -1 };

  function setAdv(btn, m) { btn.dataset.adv = m; btn.textContent = ADV_LABEL[m]; }
  function getAdvList() { return Array.from(document.querySelectorAll('.adv-btn')).map(b => b.dataset.adv); }
  function applyAdvList(list) {
    if (!Array.isArray(list)) return;
    document.querySelectorAll('.adv-btn').forEach((b, i) => setAdv(b, list[i] || 'n'));
  }
  document.querySelectorAll('.adv-btn').forEach(b => {
    setAdv(b, b.dataset.adv || 'n');
    b.title = 'Clique para alternar: Normal → Vantagem → Desvantagem';
    b.addEventListener('click', () => { setAdv(b, ADV_NEXT[b.dataset.adv]); saveData(false); });
  });

  function setMode(m) {
    rollMode = m;
    document.querySelectorAll('.rm-btn').forEach(b => b.classList.toggle('on', b.dataset.m === m));
    try { localStorage.setItem(MODE_KEY, m); } catch (e) {}
  }

  function rnd(n) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return (a[0] % n) + 1;
  }

  // vantagem do atributo + situação do momento; opostas se anulam
  function effMode(stat) {
    const s = ADV_VAL[stat] + ADV_VAL[rollMode];
    return s > 0 ? 'a' : s < 0 ? 'd' : 'n';
  }

  // O modo se aplica ao primeiro 1d20 da expressão
  function evalDice(expr, mode) {
    const s = expr.replace(/\s+/g, '').toLowerCase();
    if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(s)) return null;
    const terms = s.match(/[+-]?(\d*d\d+|\d+)/g);
    let total = 0, nat = null, used = false;
    const parts = [];
    for (const t of terms) {
      const sign = t[0] === '-' ? -1 : 1;
      const body = t.replace(/^[+-]/, '');
      if (body.includes('d')) {
        let [n, d] = body.split('d');
        n = n === '' ? 1 : parseInt(n); d = parseInt(d);
        if (n < 1 || n > 100 || d < 2 || d > 1000) return null;
        let rolls = [], out = '';
        if (mode !== 'n' && n === 1 && d === 20 && sign === 1 && !used) {
          used = true;
          const r = [rnd(20), rnd(20)];
          const keep = mode === 'a' ? Math.max(r[0], r[1]) : Math.min(r[0], r[1]);
          const drop = r[0] === keep ? r[1] : r[0];
          rolls = [keep];
          out = keep + ' <s>' + drop + '</s>';
        } else {
          for (let i = 0; i < n; i++) rolls.push(rnd(d));
          out = rolls.join(', ');
        }
        if (n === 1 && d === 20 && nat === null) nat = rolls[0];
        total += sign * rolls.reduce((a, b) => a + b, 0);
        parts.push((sign < 0 ? '−' : (parts.length ? '+' : '')) + '[' + out + ']');
      } else {
        const v = parseInt(body);
        total += sign * v;
        parts.push((sign < 0 ? '−' : '+') + v);
      }
    }
    return { total, nat, detail: parts.join(' '), used };
  }

  function doRoll(expr, label, stat) {
    stat = stat || 'n';
    const mode = effMode(stat);
    const r = evalDice(expr, mode);
    const out = $r('roll-out');
    if (!r) { out.innerHTML = '<span class="rb-det" style="color:var(--accent-red)">Expressão inválida: ' + expr + '</span>'; return; }
    const cls = r.nat === 20 ? 'crit' : (r.nat === 1 ? 'fail' : '');
    let tag = '';
    if (r.used) {
      tag = mode === 'a' ? ' · vantagem' : mode === 'd' ? ' · desvantagem' : (stat !== 'n' ? ' · vant. e desv. se anulam' : '');
    }
    const note = r.nat === 20 ? ' 🌟' : r.nat === 1 ? ' 💀' : '';
    const txt = (label ? label + ' · ' : '') + expr + ' ' + r.detail + tag + note;
    out.innerHTML = '<b class="' + cls + '">' + r.total + '</b><span class="rb-det">' + txt + '</span>';
    rollHist.unshift('<div><b>' + r.total + '</b> ' + txt + '</div>');
    if (rollHist.length > 30) rollHist.pop();
    $r('roll-hist').innerHTML = rollHist.join('');
  }

  function bonusFrom(text) {
    const m = (text || '').match(/[+\-−]\s*\d+/) || (text || '').match(/\d+/);
    return m ? parseInt(m[0].replace('−', '-').replace(/\s+/g, '')) : 0;
  }

  document.querySelectorAll('.rm-btn').forEach(b => b.addEventListener('click', () => setMode(b.dataset.m)));
  document.querySelectorAll('.roll-bar [data-d]').forEach(b => b.addEventListener('click', () => doRoll(b.dataset.d, '', 'n')));
  $r('roll-go').addEventListener('click', () => doRoll($r('roll-expr').value, '', 'n'));
  $r('roll-expr').addEventListener('keydown', e => { if (e.key === 'Enter') doRoll($r('roll-expr').value, '', 'n'); });
  $r('hist-btn').addEventListener('click', () => $r('roll-hist').classList.toggle('open'));
  document.addEventListener('click', e => {
    if (!e.target.closest('#roll-bar')) $r('roll-hist').classList.remove('open');
  });

  // Atributos e Perícias: 1d20 + bônus, com a Vant./Desv. do próprio atributo/perícia
  document.querySelectorAll('.rk').forEach(el => {
    el.title = 'Clique para rolar 1d20 + bônus (usa a Vant./Desv. deste item)';
    el.addEventListener('click', () => {
      const isAttr = el.classList.contains('attr-name');
      const scope = isAttr ? el.parentElement : el.parentElement;
      const valEl = isAttr ? scope.querySelector('.attr-mod') : el.nextElementSibling;
      const advBtn = scope.querySelector('.adv-btn');
      const b = bonusFrom(valEl ? valEl.textContent : '');
      doRoll('1d20' + (b >= 0 ? '+' : '') + b, el.textContent.trim(), advBtn ? advBtn.dataset.adv : 'n');
    });
  });

  // Ctrl/Alt + clique sobre qualquer dado escrito (2d8, 6d10, 1d6+2...)
  const DICE_RE = /\d*d\d+(?:\s*[+-]\s*\d+)?/gi;
  document.addEventListener('click', e => {
    if (!(e.ctrlKey || e.metaKey || e.altKey)) return;
    let node = null, off = 0;
    if (document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(e.clientX, e.clientY);
      if (r) { node = r.startContainer; off = r.startOffset; }
    } else if (document.caretPositionFromPoint) {
      const p = document.caretPositionFromPoint(e.clientX, e.clientY);
      if (p) { node = p.offsetNode; off = p.offset; }
    }
    const text = node && node.nodeType === 3 ? node.textContent : (e.target.textContent || '');
    let chosen = null, first = null, mt;
    DICE_RE.lastIndex = 0;
    while ((mt = DICE_RE.exec(text))) {
      if (!first) first = mt[0];
      if (node && node.nodeType === 3 && off >= mt.index && off <= mt.index + mt[0].length) { chosen = mt[0]; break; }
    }
    chosen = chosen || first;
    if (!chosen) return;
    e.preventDefault();
    const block = e.target.closest('.spell-item,tr,.list-item,.summon-card');
    const st = block && block.querySelector('strong');
    doRoll(chosen.replace(/\s+/g, ''), st ? st.textContent.replace(/[—:]+$/, '').trim() : '', 'n');
  }, true);

  try { setMode(localStorage.getItem(MODE_KEY) || 'n'); } catch (e) { setMode('n'); }

  loadAll();