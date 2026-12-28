/* Дії сервісу: перевірка прав і зміна даних. Той самий файл виконує сервер (робочий режим) і браузер (демо).
   tx: { me, now, get(coll, id), all(coll), put(coll, doc), number(prefix, coll, idp), sklad() } */
(function (root) {
const C = typeof module !== 'undefined' && typeof require === 'function' ? require('./core.js') : root.Core;
const need = (ok, msg) => { if (!ok) throw Error(msg); };
const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const num = v => { const n = typeof v === 'number' ? v : C.toNum(v); return Number.isFinite(n) && n > 0 && n < 1e12 ? n : 0; };
const day = v => /^\d{4}-\d\d-\d\d$/.test(v || '') ? v : '';
const okId = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const pick = (o, keys, n) => Object.fromEntries(keys.map(k => [k, str((o || {})[k], n)]));
const CURS = ['UAH', 'USD', 'EUR'], SUP = ['name', 'edrpou', 'ipn', 'iban', 'bank', 'address', 'contact', 'phone', 'email', 'site', 'goods', 'terms', 'note'];
/* посилання на товар: лише звичайна вебадреса */
const link = v => { v = str(v, 1500); if (!v) return ''; let u = null; try { u = new URL(v); } catch (e) {} need(u && /^https?:$/.test(u.protocol) && u.hostname.includes('.'), 'Посилання має починатися з https://'); return u.href; };
const cleanFile = f => f && f.name ? { name: str(f.name, 120), at: +f.at || 0, ...(typeof f.path === 'string' && /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+$/.test(f.path) ? { path: f.path } : {}) } : null;
const uah = n => C.fmt(n) + ' грн';

async function who(tx) { const u = await tx.get('users', tx.me); need(u && !u.off, 'Ваш доступ вимкнено.'); return u; }
const isBuyer = u => !!(u.buyer || u.admin);
async function buyer(tx) { const u = await who(tx); need(isBuyer(u), 'Це може зробити лише менеджер із закупівель.'); return u; }
async function admin(tx) { const u = await who(tx); need(u.admin, 'Це може зробити лише адміністратор.'); return u; }
async function ctx(tx, items) {
  const [users, suppliers, policy, company] = [await tx.all('users'), await tx.all('suppliers'), await tx.get('settings', 'policy'), await tx.get('settings', 'company')];
  return { users, suppliers, policy, company: company || {}, items: items ? await tx.all('items') : {}, me: tx.me, now: tx.now };
}
async function request(tx, id) { const r = okId(id) && await tx.get('requests', id); need(r && (r.stage !== 'draft' || r.initiator === tx.me), 'Заявку не знайдено.'); return r; }
async function order(tx, id) { const o = okId(id) && await tx.get('orders', id); need(o, 'Замовлення не знайдено.'); return o; }
const log = (tx, x, act, note) => C.log(x, tx.me, act, note, tx.now);
const sourcing = r => { need(r.stage === 'sourcing', 'Заявка вже не на етапі збору пропозицій.'); need(!C.pendingDev(r), 'Дочекайтеся рішення щодо відступлення.'); };
const voidDevs = (tx, r, why, test) => (r.devs || []).forEach(d => { if (d.type === 'supplier' && d.state === 'ok' && (!test || test(d))) { d.state = 'no'; log(tx, r, 'Відступлення втратило чинність', why); } });
async function person(tx, id, msg) { const u = okId(id) && await tx.get('users', id); need(u && !u.off, msg); return u; }
async function newSupplier(tx, s, vat, fresh) {
  const v = pick(s, SUP); need(v.name, 'Вкажіть назву постачальника.');
  const all = Object.values(await tx.all('suppliers')), ex = (v.edrpou && all.find(x => x.edrpou === v.edrpou)) || all.find(x => C.norm(x.name) === C.norm(v.name));
  if (ex) return ex.id;
  const id = C.uid('s'); await tx.put('suppliers', { ...v, id, vat: !!vat, ...(fresh ? { fresh: true } : {}) }); return id;
}
async function newItem(tx, it) {
  const all = await tx.all('items'), code = str(it.code, 40) || C.nextCode(it.cat || 'ПОЗ', all);
  need(/^[^\s<>"'&-]+-[^\s<>"'&]+$/.test(code), 'Код має вигляд ГРУПА-0001.');
  need(!Object.values(all).some(i => i.id !== it.id && i.code.toLowerCase() === code.toLowerCase()), 'Індекс ' + code + ' уже існує.');
  const name = str(it.name); need(name, 'Вкажіть найменування.');
  const old = it.id ? all[it.id] : null;
  const doc = { ...(old || {}), id: old ? old.id : C.uid('i'), weight: num(it.weight), vol: num(it.vol), note: str(it.note, 1000), link: link(it.link ?? (old || {}).link), code, cat: str(it.cat, 20) || code.split('-')[0], name, unit: str(it.unit, 20) || 'шт', price: num(it.price), aliases: (it.aliases || []).map(x => str(x)).filter(Boolean).slice(0, 30), off: !!it.off };
  await tx.put('items', doc); return doc;
}

/* ---------- чернетки індексів ---------- */
const isNom = (u, users) => !!(u.nom || u.admin) || (!!u.buyer && !Object.values(users).some(x => x.nom && !x.off));
const nomPeople = (users, buyerId) => { const n = Object.values(users).filter(x => x.nom && !x.off).map(x => x.id); return n.length ? n : buyerId ? [buyerId] : []; };
async function dropDraft(tx, id, why) { const it = id && await tx.get('items', id); if (it && it.state === 'draft') { Object.assign(it, { state: 'no', off: true, was: it.code, code: 'X-' + it.id, why }); await tx.put('items', it); } }
/* кожна позиція без індексу отримує чернетку із запропонованим кодом */
async function makeDrafts(tx, r) {
  let n = 0;
  for (const l of r.lines) {
    if (l.itemId) { delete l.draft; continue; }
    const all = await tx.all('items'), cat = l.cat || 'ПОЗ', old = l.draft && all[l.draft];
    if (old && old.state === 'draft') { if (old.name !== l.name || old.unit !== l.unit || old.cat !== cat || (old.link || '') !== (l.link || '')) await tx.put('items', { ...old, link: l.link || '', name: l.name, unit: l.unit, cat, code: old.cat === cat ? old.code : C.nextCode(cat, all) }); continue; }
    const same = Object.values(all).find(i => i.state === 'draft' && C.norm(i.name) === C.norm(l.name)); if (same) { l.draft = same.id; continue; }
    const id = C.uid('i'); n++; l.draft = id;
    await tx.put('items', { id, code: C.nextCode(cat, all), cat, name: l.name, unit: l.unit, price: l.price, aliases: [], weight: 0, vol: 0, note: '', link: l.link || '', off: false, state: 'draft', by: tx.me, at: tx.now, reqId: r.id, reqNum: r.num });
  }
  if (n) for (const id of nomPeople(await tx.all('users'), r.buyer)) if (id !== tx.me) tx.mail(id, 'Нові індекси на затвердження: ' + r.num, 'Заявка ' + r.num + ' «' + r.title + '»: нових позицій без індексу ' + n + '. Перевірте й затвердьте їх.', 'items');
  return n;
}
/* чернетку, на яку більше не посилається жодна заявка, прибираємо */
async function freeDrafts(tx, r, ids, why) {
  if (!(ids = ids.filter(Boolean)).length) return;
  const used = new Set(Object.values(await tx.all('requests')).filter(x => x.id !== r.id && !['rejected', 'cancelled'].includes(x.stage)).flatMap(x => x.lines.map(l => l.draft)));
  for (const id of ids) if (!used.has(id)) await dropDraft(tx, id, why);
}

const Actions = {
  /* ---------- заявка ---------- */
  async saveRequest(tx, a) {
    const u = await who(tx), items = await tx.all('items'), today = new Date(tx.now).toISOString().slice(0, 10);
    need(str(a.title), 'Вкажіть, що закуповуємо.'); need(Array.isArray(a.lines) && a.lines.length <= 500, 'Перевірте позиції.');
    const ids = new Set(), lines = a.lines.map(l => {
      need(okId(l.id) && !ids.has(l.id), 'Перевірте позиції.'); ids.add(l.id);
      const it = l.itemId ? items[l.itemId] : null; need(!l.itemId || (it && !it.state), 'Індекс ще не затверджено або вже видалено: ' + str(l.name));
      return { id: l.id, itemId: it ? it.id : null, name: it && !l.doc ? it.name : str(l.name), unit: str(l.unit, 20) || 'шт', qty: num(l.qty), price: num(l.price), ...(it ? {} : { cat: str(l.cat, 20) }), ...(str(l.link) ? { link: link(l.link) } : {}) };
    });
    let r, was = []; const fresh = !a.id;
    if (fresh) r = { stage: 'draft', initiator: tx.me, dept: u.dept || '', route: [], offers: [], winner: null, devs: [], files: [], contractNo: '', contractDate: '', protocolNo: '', created: tx.now, log: [] };
    else {
      r = await request(tx, a.id); need(r.initiator === tx.me, 'Редагувати заявку може лише ініціатор.'); need(['draft', 'returned'].includes(r.stage), 'Цю заявку вже подано, редагувати її не можна.');
      if (JSON.stringify(r.lines.map(l => [l.id, l.qty])) !== JSON.stringify(lines.map(l => [l.id, l.qty]))) voidDevs(tx, r, 'Змінено позиції заявки');
      was = r.lines.map(l => l.draft).filter(Boolean); for (const l of lines) { const o = r.lines.find(x => x.id === l.id); if (o && o.draft && !l.itemId) l.draft = o.draft; }
    }
    if (a.buyer) { const b = await person(tx, a.buyer, 'Оберіть чинного менеджера із закупівель.'); need(isBuyer(b), 'Оберіть чинного менеджера із закупівель.'); }
    if (a.receiver) await person(tx, a.receiver, 'Оберіть, хто отримує товар.');
    Object.assign(r, { title: str(a.title), purpose: str(a.purpose, 3000), needBy: day(a.needBy), urgent: !!a.urgent, buyer: a.buyer || '', receiver: a.receiver || tx.me, source: a.doc ? 'doc' : lines.some(l => !l.itemId) ? 'new' : 'catalog', lines, est: C.estimate(lines), updated: tx.now });
    r.offers = r.offers.map(o => ({ ...o, prices: Object.fromEntries(lines.map(l => [l.id, o.prices[l.id] || 0])) }));
    if (r.winner && !(C.winner(r) && C.offerFull(r, C.winner(r)))) r.winner = null;
    if (a.doc) {
      const d = a.doc, cur = CURS.includes(d.cur) ? d.cur : 'UAH', rate = cur === 'UAH' ? 1 : num(d.rate); need(rate, 'Вкажіть курс.');
      let sid = d.supplierId; if (sid) need(okId(sid) && await tx.get('suppliers', sid), 'Постачальника вже видалено.');
      else if (d.sup && d.sup.name) sid = await newSupplier(tx, d.sup, d.vat, !isBuyer(u));
      const file = cleanFile(d.file); if (file) r.files.push(file);
      if (sid && !r.offers.some(o => o.supplierId === sid)) r.offers.push({ id: C.uid('o'), supplierId: sid, date: day(d.date) || today, cur, rate, vat: !!d.vat, prices: Object.fromEntries(lines.map((l, i) => [l.id, a.lines[i].doc ? C.r2(l.price / rate) : 0])), pay: str(d.pay), delivery: str(d.delivery), term: str(d.term), note: d.no ? '№ ' + str(d.no, 60) : '', file });
      /* назви з рахунка запамʼятовуємо, щоб наступного разу впізнати одразу */
      if (isBuyer(u)) for (const l of a.lines) if (l.doc && l.itemId && l.src && C.norm(l.src) !== C.norm(items[l.itemId].name)) { const it = await tx.get('items', l.itemId); it.aliases = [...new Set([...(it.aliases || []), str(l.src)])].slice(-12); await tx.put('items', it); }
    }
    if (fresh) { Object.assign(r, await tx.number('ЗК', 'requests', 'zk')); log(tx, r, 'Заявку створено', a.doc ? 'З документа постачальника' : ''); }
    if (a.send) { C.submit(r, await ctx(tx)); await makeDrafts(tx, r); }
    await freeDrafts(tx, r, was.filter(id => !r.lines.some(l => l.draft === id)), 'Позицію прибрано із заявки');
    await tx.put('requests', r); return { id: r.id, num: r.num };
  },
  async decide(tx, a) {
    await who(tx); const r = await request(tx, a.id); need(['ok', 'back', 'no'].includes(a.verdict), 'Невідоме рішення.');
    need(r.stage === 'approval' && r.route.indexOf(C.curStep(r.route)) === a.step && r.est === a.est, 'Заявка змінилася, поки ви її дивилися. Перегляньте її ще раз.');
    C.decide(r, a.verdict, str(a.note, 2000), await ctx(tx)); if (r.stage === 'rejected') await freeDrafts(tx, r, r.lines.map(l => l.draft), 'Заявку відхилено'); await tx.put('requests', r);
  },
  async decideDev(tx, a) {
    await who(tx); const r = await request(tx, a.id); need(['ok', 'no'].includes(a.verdict), 'Невідоме рішення.');
    const d = (r.devs || []).find(x => x.id === a.dev); need(d && d.state === 'wait' && d.route.indexOf(C.curStep(d.route)) === a.step, 'Рішення щодо цього кроку вже ухвалено.');
    C.decideDev(r, a.dev, a.verdict, str(a.note, 2000), await ctx(tx)); await tx.put('requests', r);
  },
  async note(tx, a) { await who(tx); const r = await request(tx, a.id), t = str(a.text, 2000); need(t, 'Напишіть коментар.'); log(tx, r, 'Коментар', t); await tx.put('requests', r); },
  async cancel(tx, a) {
    const u = await who(tx), r = await request(tx, a.id), t = str(a.text, 2000); need(r.initiator === tx.me || isBuyer(u), 'Скасувати може ініціатор або менеджер.');
    need(['draft', 'returned', 'approval', 'sourcing'].includes(r.stage), 'Спершу скасуйте замовлення.'); need(t, 'Напишіть причину.');
    r.stage = 'cancelled'; log(tx, r, 'Заявку скасовано', t); await freeDrafts(tx, r, r.lines.map(l => l.draft), 'Заявку скасовано'); await tx.put('requests', r);
  },
  async team(tx, a) {
    await buyer(tx); const r = await request(tx, a.id); need(['approval', 'sourcing'].includes(r.stage), 'На цьому етапі відповідальних не змінюють.');
    const b = await person(tx, a.buyer, 'Оберіть менеджера.'), c = await person(tx, a.receiver, 'Оберіть, хто отримує товар.'); need(isBuyer(b), 'Ця особа не веде закупівлі.');
    r.buyer = b.id; r.receiver = c.id; log(tx, r, 'Змінено відповідальних', b.name + ', ' + c.name); await tx.put('requests', r);
  },
  async saveOffer(tx, a) {
    await buyer(tx); const r = await request(tx, a.id), v = a.offer || {}; sourcing(r);
    const old = a.offerId ? r.offers.find(o => o.id === a.offerId) : null; need(!a.offerId || old, 'Пропозицію не знайдено.');
    const prices = Object.fromEntries(r.lines.map(l => [l.id, num((v.prices || {})[l.id])])); need(Object.values(prices).some(x => x > 0), 'Вкажіть ціну хоча б на одну позицію.');
    const cur = CURS.includes(v.cur) ? v.cur : 'UAH', rate = cur === 'UAH' ? 1 : num(v.rate); need(rate, 'Вкажіть курс.');
    const sid = a.supplier ? await newSupplier(tx, a.supplier, v.vat) : v.supplierId, s = okId(sid) && await tx.get('suppliers', sid); need(s, 'Оберіть постачальника.');
    need(!r.offers.some(o => o.id !== a.offerId && o.supplierId === sid), 'Пропозиція від цього постачальника вже є. Змініть її.');
    const n = { id: old ? old.id : C.uid('o'), supplierId: sid, date: day(v.date) || new Date(tx.now).toISOString().slice(0, 10), cur, rate, vat: !!v.vat, prices, pay: str(v.pay), term: str(v.term), delivery: str(v.delivery), note: old ? old.note || '' : '', file: cleanFile(v.file) };
    if (old) { r.offers = r.offers.map(o => o.id === n.id ? n : o); voidDevs(tx, r, 'Змінено умови пропозиції'); if (r.winner === n.id && !C.offerFull(r, n)) r.winner = null; }
    else { r.offers.push(n); const ch = C.cheapest(r); if (ch && ch.id === n.id) voidDevs(tx, r, 'Зʼявилася дешевша пропозиція'); }
    log(tx, r, old ? 'Змінено пропозицію' : 'Додано пропозицію', s.name + ', ' + uah(C.offerUah(r, n))); await tx.put('requests', r);
  },
  async pick(tx, a) {
    await buyer(tx); const r = await request(tx, a.id); sourcing(r); const o = r.offers.find(x => x.id === a.offerId); need(o && C.offerFull(r, o), 'У цій пропозиції є ціна не на всі позиції.');
    r.winner = o.id; log(tx, r, 'Обрано пропозицію', (await tx.get('suppliers', o.supplierId) || {}).name + ', ' + uah(C.offerUah(r, o))); await tx.put('requests', r);
  },
  async openDev(tx, a) {
    const u = await who(tx), r = await request(tx, a.id); need(['count', 'supplier'].includes(a.type), 'Невідомий вид відступлення.');
    need(isBuyer(u) || (a.type === 'supplier' && r.initiator === tx.me), 'Відступлення оформлює менеджер, а визначеного постачальника ще й ініціатор.');
    const by = await person(tx, a.by, 'Оберіть, хто ініціює відступлення.');
    C.openDev(r, a.type, { by: by.id, reason: str(a.reason), text: str(a.text, 3000), offerId: a.offerId }, await ctx(tx)); await tx.put('requests', r);
  },
  async raise(tx, a) {
    await buyer(tx); const r = await request(tx, a.id), c = await ctx(tx); sourcing(r); need(C.blockers(r, c.policy).some(b => b.k === 'raise'), 'Повторне погодження не потрібне.');
    C.raise(r, c); await tx.put('requests', r);
  },
  async papers(tx, a) {
    await buyer(tx); const r = await request(tx, a.id); need(r.stage === 'sourcing', 'Замовлення вже створено.');
    r.contractNo = str(a.contractNo, 80); r.contractDate = day(a.contractDate); if (r.proc.tender) r.protocolNo = str(a.protocolNo, 80);
    log(tx, r, 'Внесено документи', [r.protocolNo && 'протокол № ' + r.protocolNo, r.contractNo && 'договір № ' + r.contractNo].filter(Boolean).join(', ')); await tx.put('requests', r);
  },
  async index(tx, a) {
    const u = await who(tx), r = await request(tx, a.id); need(isBuyer(u) || isNom(u, await tx.all('users')), 'Це може зробити лише менеджер із закупівель.');
    need(['returned', 'approval', 'sourcing'].includes(r.stage), 'На цьому етапі індекси не створюють.'); const n = await makeDrafts(tx, r); await tx.put('requests', r); return { n };
  },
  /* ---------- замовлення ---------- */
  async makeOrder(tx, a) {
    await buyer(tx); const r = await request(tx, a.id), c = await ctx(tx, true), { num: n, id } = await tx.number('ЗП', 'orders', 'zp');
    const o = C.makeOrder(r, c, n, id), w = C.winner(r); await tx.put('orders', o); await tx.put('requests', r);
    /* остання ціна закупівлі стає орієнтовною для наступних заявок */
    for (const l of r.lines) { const it = l.itemId && await tx.get('items', l.itemId); if (it) { it.price = C.r2(w.prices[l.id] * (w.cur === 'UAH' ? 1 : w.rate)); await tx.put('items', it); } }
    return { id };
  },
  async editOrder(tx, a) { await buyer(tx); const o = await order(tx, a.id); need(o.state === 'new', 'Замовлення вже надіслано.'); Object.assign(o, pick(a, ['pay', 'term', 'terms', 'address']), { note: str(a.note, 1000) }); if (a.payLater != null) o.payLater = !!a.payLater; log(tx, o, 'Змінено умови'); await tx.put('orders', o); },
  async sent(tx, a) {
    await buyer(tx); const o = await order(tx, a.id); need(o.state === 'new', 'Замовлення вже позначено надісланим.'); o.state = 'sent'; log(tx, o, 'Надіслано постачальнику', str(a.to)); await tx.put('orders', o);
    const r = await tx.get('requests', o.requestId); log(tx, r, 'Замовлення надіслано', o.supplier.name); await tx.put('requests', r);
    /* лист уже пішов, тому помилка Складу не скасовує надсилання: передати можна ще раз із картки замовлення */
    if (!a.sk) return; try { await Actions.toSklad(tx, { ...a.sk, id: o.id }); return { sk: true }; } catch (e) { return { skError: e.db ? 'Склад не відповів' : e.message }; }
  },
  async mailed(tx, a) { await buyer(tx); const o = await order(tx, a.id); log(tx, o, 'Лист надіслано ще раз', str(a.to)); await tx.put('orders', o); },
  async received(tx, a) {
    const u = await who(tx), o = await order(tx, a.id), r = await tx.get('requests', o.requestId); need(isBuyer(u) || r.receiver === tx.me || r.initiator === tx.me, 'Отримання підтверджує отримувач, ініціатор або менеджер.');
    need(o.state === 'sent', 'Замовлення не очікує на отримання.'); const no = str(a.vn, 60), date = day(a.vnDate); o.state = 'done'; r.stage = 'done'; if (no) o.waybill = { no, date };
    for (const x of [o, r]) log(tx, x, 'Товар отримано', [no && 'Видаткова накладна № ' + no + (date ? ' від ' + date.split('-').reverse().join('.') : ''), str(a.text, 2000)].filter(Boolean).join('. ')); await tx.put('orders', o); await tx.put('requests', r);
    const p = C.paying(o); if (p.due && p.state !== 'asked' && o.buyer !== tx.me) tx.mail(o.buyer, 'Товар отримано, лишилося оплатити: ' + o.num, o.supplier.name + '. До сплати ' + C.fmt(p.rest) + ' ' + (o.cur === 'UAH' ? 'грн' : o.cur) + '.', 'o-' + o.id);
  },
  async cancelOrder(tx, a) {
    await buyer(tx); const o = await order(tx, a.id), t = str(a.text, 2000); need(['new', 'sent'].includes(o.state), 'Це замовлення вже закрито.'); need(t, 'Напишіть причину.'); const pay = C.paying(o); need(!pay.asked, 'Рахунок уже подано на оплату. Спершу відкличте його.');
    if (o.sklad) { need(await tx.unexpect(o.sklad.id, t) !== 'received', 'Склад уже оприбуткував товар за цим замовленням. Оформіть рекламацію або повернення.'); o.sklad.off = true; }
    o.state = 'cancelled'; log(tx, o, 'Замовлення скасовано', t + (pay.paid ? '. Уже сплачено ' + C.fmt(pay.paid) + ' ' + (o.cur === 'UAH' ? 'грн' : o.cur) + ', потрібне повернення коштів' : '')); await tx.put('orders', o);
    const r = await tx.get('requests', o.requestId); r.stage = 'sourcing'; r.orderId = null; log(tx, r, 'Замовлення ' + o.num + ' скасовано', t); await tx.put('requests', r); return { requestId: r.id };
  },
  /* ---------- довідники ---------- */
  async importItems(tx, a) {
    const u = await who(tx); need(isNom(u, await tx.all('users')), 'Завантажує індекси той, хто їх затверджує.'); need(Array.isArray(a.rows) && a.rows.length && a.rows.length <= 10000, 'У файлі немає рядків або їх понад 10 000.');
    const by = {}; for (const i of Object.values(await tx.all('items'))) by[i.code.toLowerCase()] = i;
    for (const x of a.rows) {
      const code = str(x.code, 40), name = str(x.name), ex = by[code.toLowerCase()]; need(!ex || !ex.state, 'Індекс ' + code + ' ще на затвердженні.'); need(name && code && !/[\s<>"'&]/.test(code), 'Перевірте код і назву: ' + code + ' ' + name);
      const d = { aliases: [], cat: code.split('-')[0].slice(0, 20), ...(ex || { id: C.uid('i') }), code: ex ? ex.code : code, name, unit: str(x.unit, 20) || (ex || {}).unit || 'шт', price: num(x.price) || (ex || {}).price || 0 };
      by[code.toLowerCase()] = d; await tx.put('items', d);
    }
    return { n: a.rows.length };
  },
  /* довідник Складу: лише читаємо, брак і некондицію не беремо */
  async skladItems(tx) {
    await buyer(tx); const src = (await tx.sklad()).items || [], K = { granule: ['GR', 'Гранула'], additive: ['BR', 'Барвники'], packaging: ['UP', 'Пакування'], product: ['GP', 'Готова продукція'], other: ['IN', 'Інше'] };
    const mine = Object.values(await tx.all('items')), byS = {}, by = {}; for (const i of mine) { if (i.skladId) byS[i.skladId] = i; by[i.code.toLowerCase()] = i; }
    let added = 0, updated = 0; const clash = [], cats = await tx.get('settings', 'cats'); let newCats = false;
    for (const x of src) {
      const k = K[x.kind], code = str(x.sku, 40), name = str(x.name); if (!k || !name || !code || /[\s<>"'&]/.test(code)) continue;
      const cat = code.includes('-') ? code.split('-')[0] : k[0], ex = byS[x.id], same = by[code.toLowerCase()];
      if (same && same !== ex && (same.skladId || C.norm(same.name) !== C.norm(name))) { clash.push(code + ' ' + name); continue; }
      const old = ex || same, d = { price: 0, aliases: [], ...(old || { id: C.uid('i') }), code, cat, name, unit: str(x.unit, 20) || 'шт', skladId: str(x.id, 80), off: x.active === false };
      if (!cats.list.some(c => c.code === cat)) { cats.list.push({ code: cat, name: k[1] }); newCats = true; }
      if (old && JSON.stringify(old) === JSON.stringify({ ...old, ...d })) continue;
      old ? updated++ : added++; byS[x.id] = by[code.toLowerCase()] = d; await tx.put('items', d);
    }
    if (newCats) await tx.put('settings', cats); return { added, updated, clash: clash.slice(0, 20), found: src.length };
  },
  async saveSupplier(tx, a) {
    await buyer(tx); const v = pick(a, SUP, 1000), old = a.id ? okId(a.id) && await tx.get('suppliers', a.id) : null; need(!a.id || old, 'Постачальника не знайдено.'); need(v.name, 'Вкажіть назву.');
    need(!v.edrpou || !Object.values(await tx.all('suppliers')).some(s => s.id !== a.id && s.edrpou === v.edrpou), 'Постачальник із таким ЄДРПОУ вже є.');
    const d = { ...(old || { id: C.uid('s') }), ...v, vat: !!a.vat }; delete d.fresh; await tx.put('suppliers', d);
  },
  /* список з Excel: нових додаємо, у наявних заповнюємо лише порожнє, нічого не затираємо */
  async importSuppliers(tx, a) {
    await buyer(tx); need(Array.isArray(a.rows) && a.rows.length && a.rows.length <= 2000, 'У файлі немає рядків або їх понад 2 000.');
    const all = Object.values(await tx.all('suppliers')); let added = 0, updated = 0, same = 0;
    for (const x of a.rows) {
      const v = pick(x, SUP, 1000); need(v.name, 'Є рядок без назви постачальника.'); const vat = x.vat === true || x.vat === false ? x.vat : null;
      const old = (v.edrpou && all.find(s => s.edrpou === v.edrpou)) || all.find(s => C.norm(s.name) === C.norm(v.name) && !(v.edrpou && s.edrpou));
      if (!old) { const d = { id: C.uid('s'), ...v, vat }; all.push(d); await tx.put('suppliers', d); added++; continue; }
      let ch = false; for (const k of SUP) if (v[k] && !old[k]) { old[k] = v[k]; ch = true; } if (vat !== null && (old.vat === null || old.vat === undefined)) { old.vat = vat; ch = true; }
      if (ch) { await tx.put('suppliers', old); updated++; } else same++;
    }
    return { added, updated, same };
  },
  /* ---------- адміністрування ---------- */
  async savePerson(tx, a) {
    await admin(tx); const all = await tx.all('users'), old = a.id ? all[a.id] : null; need(!a.id || old, 'Особу не знайдено.');
    const v = { ...pick(a, ['name', 'post', 'dept', 'phone', 'email']), headId: '', deputyId: '' }; v.email = v.email.toLowerCase(); need(v.name, 'Вкажіть імʼя.');
    need(!v.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email), 'Перевірте адресу пошти.'); need(!v.email || !Object.values(all).some(u => u.id !== a.id && u.email === v.email), 'Ця пошта вже належить іншій особі.');
    for (const k of ['headId', 'deputyId']) if (a[k]) { need(all[a[k]] && a[k] !== a.id, 'Перевірте керівника й заступника.'); v[k] = a[k]; }
    for (const k of ['away', 'buyer', 'admin', 'off', 'nom', 'logist', 'payer']) v[k] = !!a[k]; need(!v.away || v.deputyId, 'Оберіть заступника.');
    need(!(old && old.admin && (!v.admin || v.off)) || Object.values(all).some(u => u.id !== a.id && u.admin && !u.off), 'Має лишитися хоча б один адміністратор.');
    await tx.put('users', { ...(old || { id: C.uid('u') }), ...v });
  },
  async saveMe(tx, a) {
    const u = await who(tx); u.phone = str(a.phone, 60); u.deputyId = ''; if (a.deputyId) { need(a.deputyId !== tx.me, 'Оберіть іншу особу.'); u.deputyId = (await person(tx, a.deputyId, 'Оберіть заступника.')).id; }
    u.away = !!a.away; need(!u.away || u.deputyId, 'Оберіть заступника.'); await tx.put('users', u);
  },
  async skladPeople(tx) {
    await admin(tx); const R = { admin: 'Адміністратор', ops: 'Операційний директор', planner: 'Менеджер з планування', wh_head: 'Керівник складу', loc_head: 'Керівник локації', buyer: 'Менеджер з закупівель', sales: 'Менеджер з продажу', commercial: 'Комерційний директор', view: '', security: 'Економічна безпека' };
    const have = new Set(Object.values(await tx.all('users')).map(u => u.email).filter(Boolean)); let added = 0;
    for (const p of (await tx.sklad()).people || []) {
      const email = str(p.email).toLowerCase(); if (!email || have.has(email) || !(p.role in R)) continue; have.add(email); added++;
      await tx.put('users', { id: C.uid('u'), name: str(p.fio) || email, post: R[p.role], dept: '', phone: '', email, headId: '', deputyId: '', away: false, buyer: p.role === 'buyer', admin: false, off: false });
    }
    return { added };
  },
  async saveCat(tx, a) {
    await admin(tx); const code = str(a.code, 4).toUpperCase(), name = str(a.name, 80), c = await tx.get('settings', 'cats'); need(/^[A-ZА-ЯІЇЄҐ]{2,4}$/.test(code) && name, 'Вкажіть код із 2–4 літер і назву.');
    need(!c.list.some(x => x.code === code), 'Така група вже є.'); c.list.push({ code, name }); await tx.put('settings', c);
  },
  async saveCompany(tx, a) { await admin(tx); await tx.put('settings', { id: 'company', ...pick(a, ['name', 'edrpou', 'ipn', 'address', 'iban', 'bank', 'phone', 'email', 'delivery', 'signerPost', 'signer']) }); },
  async savePolicy(tx, a) {
    await admin(tx); const old = await tx.get('settings', 'policy'), users = await tx.all('users'), p = a.policy || {}; let prev = 0;
    const route = s => { need(Array.isArray(s) && s.length && s.length <= 20, 'У кожному маршруті має бути хоча б один крок.'); return s.map(x => { const w = [...new Set(x.who || [])].filter(i => i === '$head' || (users[i] && !users[i].off)); need(str(x.title) && w.length, 'Крок «' + str(x.title) + '»: вкажіть назву й особу.'); return { title: str(x.title), who: w }; }); };
    need(Array.isArray(p.procedures) && p.procedures.length === old.procedures.length, 'Перевірте процедури.');
    const procedures = p.procedures.map((x, i) => {
      const o = old.procedures[i], last = i === old.procedures.length - 1, upTo = last ? null : num(x.upTo); need(last || upTo > prev, 'Ліміти мають зростати: перевірте «' + str(x.name) + '».'); prev = upTo;
      const min = Math.floor(num(x.minOffers)); need(min >= 1 && min <= 20, 'Мінімум пропозицій має бути від 1.'); need(str(x.name), 'Вкажіть назву процедури.');
      return { id: o.id, name: str(x.name), upTo, minOffers: min, contract: !!x.contract, tender: !!x.tender, route: route(x.route) };
    });
    const rates = { USD: num((p.rates || {}).USD), EUR: num((p.rates || {}).EUR) }; need(rates.USD && rates.EUR, 'Вкажіть курси валют.');
    const d = { ...old, procedures, devRoutes: { count: route((p.devRoutes || {}).count), supplier: route((p.devRoutes || {}).supplier) }, rates, defaultBuyer: users[p.defaultBuyer] ? p.defaultBuyer : '' }; delete d.sample; delete d.setup; await tx.put('settings', d);
  }
};

/* спільна обгортка: зміни накопичуються й записуються разом або не записуються зовсім */
async function runAction(name, args, src) {
  need(Object.prototype.hasOwnProperty.call(Actions, name), 'Невідома дія.');
  const mails = [], puts = new Map(), one = new Map(), full = {}, key = (c, id) => c + '/' + id;
  const tx = {
    me: src.me, now: src.now, sklad: src.sklad, skladDocs: src.skladDocs, skladItem: src.skladItem, expect: src.expect, unexpect: src.unexpect,
    mail: (to, subject, text, page) => mails.push({ to, subject, text, page }),
    async get(c, id) { const k = key(c, id); if (puts.has(k)) return C.clone(puts.get(k).data); if (full[c]) return full[c][id] ? C.clone(full[c][id]) : null; if (!one.has(k)) one.set(k, await src.get(c, id)); const v = one.get(k); return v ? C.clone(v) : null; },
    async all(c) { if (!full[c]) full[c] = { ...(await src.all(c)) }; return full[c]; },
    async put(c, v) { v = C.clone(v); puts.set(key(c, v.id), { coll: c, id: v.id, data: v }); if (full[c]) full[c][v.id] = v; },
    async number(prefix, c, idp) { const y = +new Date(src.now).toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' }).slice(0, 4), last = await src.lastNum(c, prefix + '-' + y + '-'), n = C.nextNum(prefix, last ? { x: { num: last } } : {}, y); return { num: n, id: idp + n.slice(prefix.length) }; }
  };
  const result = await Actions[name](tx, args || {});
  return { result: result || {}, puts: [...puts.values()], mails };
}
const api = { Actions, runAction, isNom, isBuyer, h: { need, str, num, day, okId, pick, who, buyer, admin, person, request, order, newSupplier, newItem, cleanFile, link, log, uah, CURS, isNom, isBuyer, nomPeople, makeDrafts, dropDraft } };
if (typeof module !== 'undefined') module.exports = api; else root.Zak = api;
})(typeof self !== 'undefined' ? self : this);
