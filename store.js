/* Дані. Робочий режим: база Supabase, усі зміни через серверну функцію zakupivli.
   Демо (адреса з ?demo): приклади у цьому браузері, ті самі правила. */
const COLS = ['users', 'items', 'suppliers', 'requests', 'orders', 'claims', 'acts', 'settings'];
const Store = {
  mode: 'load', sb: null, me: null, email: '', ver: {}, data: null, onchange: () => {}, onauth: () => {}, live: false, dead: false,
  KEY: 'zakupivli-5-demo', FN: 'zakupivli', since: '',
  empty() { this.data = Object.fromEntries(COLS.map(c => [c, {}])); this.ver = {}; this.since = ''; },

  /* state: demo | login | recovery | denied | setup | ready */
  async start() {
    this.empty();
    if (new URLSearchParams(location.search).has('demo') || !CFG.url) return this.demo();
    this.sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true } });
    let recovery = false, uid = null;
    this.sb.auth.onAuthStateChange((ev, s) => {
      /* запити до бази всередині цього обробника блокують бібліотеку, тому відкладаємо */
      setTimeout(async () => {
        if (ev === 'PASSWORD_RECOVERY') { recovery = true; this.mode = 'recovery'; return this.onauth(); }
        const id = s && s.user ? s.user.id : null;
        if (ev === 'INITIAL_SESSION' || id !== uid) { uid = id; if (!recovery || !id) { recovery = false; await this.enter(s); } }
      }, 0);
    });
  },
  async enter(s) {
    clearInterval(this.timer); if (this.ch) { this.sb.removeChannel(this.ch); this.ch = null; }
    this.empty(); this.me = null; this.dead = false;
    if (!s) { this.mode = 'login'; return this.onauth(); }
    this.email = s.user.email; this.mode = 'load'; this.onauth();
    const { data, error } = await this.sb.rpc('zk_me');
    if (error) { this.mode = /zk_me|schema cache/.test(error.message) ? 'setup' : 'offline'; return this.onauth(); }
    if (!data) { this.mode = 'denied'; return this.onauth(); }
    try { await this.load(); } catch (e) { this.mode = 'offline'; return this.onauth(); }
    this.me = data; this.mode = 'ready'; this.onauth(); this.listen();
  },
  take(r) {
    const k = r.coll + '/' + r.id; if (r.updated_at && r.updated_at > this.since) this.since = r.updated_at;
    if (!this.data[r.coll] || (this.ver[k] || 0) >= r.ver) return false;
    this.ver[k] = r.ver; this.data[r.coll] = { ...this.data[r.coll], [r.id]: r.data }; return true;
  },
  async load(since) {
    const next = Object.fromEntries(COLS.map(c => [c, {}])); let any = false;
    for (let from = 0; ; from += 1000) {
      let q = this.sb.from('zk_docs').select('coll,id,ver,data,updated_at').order('coll').order('id').range(from, from + 999); if (since) q = q.gte('updated_at', since);
      const { data, error } = await q; if (error) throw Error('База не відповіла. Перевірте зʼєднання.');
      for (const r of data) {
        if (since) { if (this.take(r)) any = true; }
        else { next[r.coll][r.id] = r.data; this.ver[r.coll + '/' + r.id] = r.ver; if (r.updated_at > this.since) this.since = r.updated_at; }
      }
      if (data.length < 1000) break;
    }
    if (!since) this.data = next; return any;
  },
  /* живі зміни, а якщо канал недоступний, то перевірка щопівхвилини */
  listen() {
    this.ch = this.sb.channel('zk').on('postgres_changes', { event: '*', schema: 'public', table: 'zk_docs' }, p => { if (p.new && p.new.id && p.new.data) { if (this.take(p.new)) this.onchange(); } else this.sync(); })
      .subscribe(st => { const was = this.live; this.live = st === 'SUBSCRIBED'; if (this.live && !was) this.sync(); });
    this.timer = setInterval(() => { if (!this.live && !document.hidden) this.sync(); }, 30000);
    if (!this.focus) { this.focus = true; document.addEventListener('visibilitychange', () => { if (!document.hidden && this.mode === 'ready') this.sync(); }); }
  },
  async sync() {
    if (this.mode !== 'ready') return;
    /* невеликий запас часу: паралельний запис міг завершитися трохи пізніше */
    const from = this.since ? new Date(new Date(this.since).getTime() - 15000).toISOString() : '';
    try { const any = await this.load(from), was = this.dead; this.dead = false; if (any || was) this.onchange(); } catch (e) { if (!this.dead) { this.dead = true; this.onchange(); } }
  },

  async call(act, args) {
    const { data, error } = await this.sb.functions.invoke(this.FN, { body: { act, args } });
    if (!error) return data;
    const r = error.context; let b = null; try { b = await r.json(); } catch (e) {}
    if (r && r.status === 404) throw Error('Серверну функцію zakupivli ще не встановлено. Зверніться до адміністратора.');
    throw Object.assign(Error((b && b.error) || 'Сервер не відповів. Перевірте зʼєднання і подивіться, чи збереглася зміна.'), { why: b && b.code });
  },
  /* єдина точка запису */
  async act(act, args) {
    if (this.mode === 'demo') {
      const out = await Zak.runAction(act, args, { me: this.me, now: Date.now(), get: async (c, id) => this.data[c][id] || null, all: async c => this.data[c], ...this.demoSklad(),
        lastNum: async (c, p) => Object.values(this.data[c]).map(d => d.num || '').filter(n => n.startsWith(p)).sort().pop() || null });
      for (const p of out.puts) this.data[p.coll] = { ...this.data[p.coll], [p.id]: p.data };
      this.keep(); return out.result;
    }
    const d = await this.call(act, args); d.docs.forEach(r => this.take(r)); return d.result;
  },
  async mailReady() { return this.mode === 'demo' ? false : (await this.call('mailReady')).result.on; },
  async recognize(text, images) { return this.mode === 'demo' ? null : (await this.call('recognize', { text, images })).result; },
  async upload(file) {
    const ext = (/\.([a-z0-9]{1,5})$/i.exec(file.name) || [])[1] || 'bin', path = crypto.randomUUID() + '/file.' + ext.toLowerCase();
    const { error } = await this.sb.storage.from('zk-files').upload(path, file, { contentType: file.type || 'application/octet-stream' }); if (error) throw Error('Файл не вдалося зберегти: ' + error.message);
    return path;
  },
  async fileUrl(path, name) { const { data, error } = await this.sb.storage.from('zk-files').createSignedUrl(path, 300, /\.(pdf|png|jpe?g|webp)$/i.test(path) ? {} : { download: name }); if (error) throw Error('Файл не відкрився. Спробуйте ще раз.'); return data.signedUrl; },

  async demo() {
    this.mode = 'demo'; this.me = 'u1';
    try { const s = localStorage.getItem(this.KEY); if (s) this.data = JSON.parse(s); } catch (e) {}
    if (!this.data.settings.policy) await this.sample(); this.onauth();
  },
  /* у демо Склад вигаданий: очікувані приходи беремо з надісланих замовлень */
  demoSklad() {
    const d = this.data, day = t => new Date(t).toLocaleDateString('en-CA'), its = Object.values(d.items), pf = its.filter(i => !i.state).slice(0, 2);
    const os = Object.values(d.orders).filter(o => ['sent', 'done'].includes(o.state)), ln = o => o.lines.map(l => ({ item: (its.find(i => i.code === l.code) || {}).id, qty: l.qty }));
    return {
      sklad: async () => ({ people: [], items: its.map(i => ({ id: i.skladId || i.id, name: i.name, sku: i.code, unit: i.unit })), whs: [{ id: 'central', name: 'Центральний склад' }, { id: 'loc1', name: 'Локація 1' }] }),
      skladDocs: async () => [...os.filter(o => o.sklad).map(o => ({ id: o.sklad.id, type: 'expected', no: o.sklad.no, date: o.sklad.date, status: o.state === 'done' ? 'received' : 'expected', party: o.supplier.name, wh: o.sklad.wh, lines: ln(o) })), ...os.filter(o => o.state === 'done').map((o, i) => ({ id: 'r' + o.id, expected_id: 'zk_' + o.id, type: 'receipt', no: 'ПН-' + String(i + 1).padStart(4, '0'), date: day(o.date), status: 'posted', party: o.supplier.name, wh: 'central', lines: ln(o) })),
        { id: 't1', type: 'transfer', no: 'ПМ-0001', date: day(Date.now()), status: 'done', wh: 'central', wh_to: 'loc1', lines: pf.map((i, k) => ({ item: i.skladId || i.id, qty: 100 * (k + 1) })) }],
      skladItem: async () => null, unexpect: async () => 'cancelled',
      expect: async p => ({ no: 'ОП-' + String(os.filter(o => o.sklad).length + 1).padStart(4, '0'), items: [] })
    };
  },
  async sample() { this.data = { ...this.data, ...await (await fetch('seed.json')).json() }; this.keep(); },
  keep() { try { localStorage.setItem(this.KEY, JSON.stringify(this.data)); } catch (e) {} }
};
