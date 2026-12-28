/* Затвердження індексів, звʼязок зі Складом, рекламації й акти послуг. Працює на сервері й у браузері (демо), як і actions.js. */
(function (root) {
const mod = typeof module !== 'undefined' && typeof require === 'function';
const C = mod ? require('./core.js') : root.Core, Z = mod ? require('./actions.js') : root.Zak, { Actions, h, isNom, isBuyer } = Z;
const { need, str, num, day, okId, who, buyer, admin, person, request, order, newSupplier, newItem, cleanFile, log, CURS, dropDraft } = h;
const COST = 'Собівартість товару', DAY = 864e5;
const CST = { new: 'Створена', work: 'У роботі', sent: 'Передана постачальнику', wait: 'Очікується рішення постачальника', ok: 'Погоджена', no: 'Відхилена', closed: 'Закрита' };
const CRES = { swap: 'Заміна товару', back: 'Повернення товару постачальнику', money: 'Фінансова компенсація', fix: 'Усунення недоліків', other: 'Інше рішення' };
const PAYER = { own: 'Підприємство', supplier: 'Постачальник', client: 'Клієнт', other: 'Інша сторона' };
const HOW = { value: 'За вартістю', qty: 'За кількістю', weight: 'За вагою', vol: 'За обʼємом', manual: 'Вручну' };
const SKT = { receipt: 'Прибуткова накладна', expected: 'Очікуваний прихід', shipment: 'Видаткова накладна', transfer: 'Переміщення', production: 'Випуск з локації', writeoff: 'Списання', convert: 'Переведення товару', count: 'Переоблік' };
const DEF = {
  id: 'more', claimDays: 14, itemReq: ['weight', 'vol'],
  claimWhy: ['Брак або пошкодження', 'Не відповідає замовленню', 'Недостача', 'Немає документів якості', 'Не підходить у використанні', 'Інше'],
  kinds: ['Транспортні послуги', 'Експедиторські послуги', 'Послуги митного брокера', 'Мито', 'Страхування вантажу', 'Вантажно-розвантажувальні роботи', 'Інші витрати на доставку'],
  articles: { receipt: COST, expected: COST, order: COST, shipment: 'Витрати на збут', transfer: 'Загальновиробничі витрати', production: 'Загальновиробничі витрати', writeoff: 'Інші операційні витрати', other: 'Адміністративні витрати' }
};
const conf = s => ({ ...DEF, ...(s || {}), articles: { ...DEF.articles, ...((s || {}).articles || {}) } });
const cfg = async tx => conf(await tx.get('settings', 'more'));
/* група передається у Склад, якщо адміністратор не вимкнув; послуги не передаються */
const toStock = (cats, cat) => { const c = ((cats || {}).list || []).find(x => x.code === cat); return c && c.sk != null ? c.sk : cat !== 'ПОС'; };
const skKind = cat => ({ GR: 'granule', СИР: 'granule', BR: 'additive', UP: 'packaging', ПАК: 'packaging', GP: 'product', ГП: 'product' }[cat] || 'other');
const kyiv = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/Kyiv' });
const files = f => (Array.isArray(f) ? f : []).slice(0, 10).map(cleanFile).filter(Boolean);
const isLogist = u => !!(u.logist || isBuyer(u));
async function some(tx, coll, id, msg) { const x = okId(id) && await tx.get(coll, id); need(x, msg); return x; }
const stopped = c => ['no', 'closed'].includes(c.state), overdue = (c, today) => !stopped(c) && c.due < today;

/* поділ суми до копійки пропорційно вагам */
function split(sum, w) {
  const cents = Math.round(sum * 100), all = w.reduce((a, b) => a + b, 0); if (!(all > 0)) return null;
  const raw = w.map(x => cents * x / all), out = raw.map(Math.floor); let left = cents - out.reduce((a, b) => a + b, 0);
  raw.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left-- > 0) out[i]++; });
  return out.map(x => x / 100);
}
const allocated = a => C.r2(a.alloc.reduce((t, x) => t + x.sum, 0));

/* документи Складу з назвами товарів і складів */
function joinSk(s, docs) {
  const it = Object.fromEntries((s.items || []).map(i => [i.id, i])), wh = Object.fromEntries((s.whs || []).map(w => [w.id, w.name]));
  return docs.map(d => ({ ...d, whName: wh[d.wh] || '', whTo: d.wh_to ? wh[d.wh_to] || '' : '', lines: (d.lines || []).filter(l => l.item).map(l => ({ item: l.item, name: (it[l.item] || {}).name || 'Невідомий товар', code: (it[l.item] || {}).sku || '', unit: (it[l.item] || {}).unit || '', qty: +(l.fact ?? l.qty) || 0 })) }));
}
/* на що ділимо: рядки документа з вартістю, вагою й обʼємом */
async function target(tx, ref, sk, items) {
  const all = Object.values(items);
  if (ref.t === 'order') {
    const o = await order(tx, ref.id); need(o.state !== 'cancelled', 'Замовлення ' + o.num + ' скасовано.');
    return { t: 'order', id2: o.id, kind: 'order', label: 'Замовлення ' + o.num, date: kyiv(o.date), lines: o.lines.map(l => ({ name: l.name, code: l.code, unit: l.unit, qty: l.qty, price: l.price * (o.rate || 1), it: items[l.itemId] || all.find(i => i.code === l.code) || {} })) };
  }
  if (ref.t === 'doc') {
    const d = sk.find(x => x.id === ref.id); need(d, 'Документ Складу не знайдено.'); need(!['draft', 'cancelled'].includes(d.status), d.no + ': документ не проведено.');
    const o = /^zk_/.test(d.expected_id || d.id) ? await tx.get('orders', (d.expected_id || d.id).slice(3)) : null;
    return { t: 'doc', id2: d.id, kind: d.type, label: (SKT[d.type] || 'Документ') + ' ' + d.no, date: d.date, lines: d.lines.map(l => { const i = all.find(x => x.skladId === l.item) || {}, ol = o && o.lines.find(x => x.itemId === i.id); return { name: l.name, code: l.code, unit: l.unit, qty: l.qty, price: ol ? ol.price * (o.rate || 1) : i.price || 0, it: i }; }) };
  }
  need(str(ref.label), 'Опишіть обʼєкт витрат.'); return { t: 'other', id2: '', kind: 'other', label: str(ref.label, 160), lines: [] };
}
const W = { value: l => l.qty * l.price, qty: l => l.qty, weight: l => l.qty * (l.it.weight || (/^кг$/i.test(l.unit) ? 1 : 0)), vol: l => l.qty * (l.it.vol || 0) };
const LACK = { value: 'ціни', qty: 'кількості', weight: 'ваги', vol: 'обʼєму' };
function weigh(how, t) {
  need(t.lines.length, t.label + ': немає позицій, тому поділити можна лише вручну.');
  return t.lines.map(l => { const w = W[how](l); need(w > 0, t.label + ', «' + l.name + '»: немає ' + LACK[how] + '. Внесіть у довідник індексів або оберіть інший спосіб.'); return w; });
}

/* ---------- оплата й доставка: спільне ---------- */
async function live(tx, id) { const o = await order(tx, id); need(o.state !== 'new', 'Замовлення ще не надіслано постачальнику.'); need(o.state !== 'cancelled', 'Замовлення скасовано.'); return o; }
/* подія потрапляє в історію і замовлення, і заявки, щоб її бачив підрозділ */
async function both(tx, o, act, note) { const r = await tx.get('requests', o.requestId); log(tx, o, act, note); log(tx, r, act, note); await tx.put('orders', o); await tx.put('requests', r); return r; }
const money = (n, o) => C.fmt(n) + ' ' + (o.cur === 'UAH' ? 'грн' : o.cur);
const billText = (b, o) => '№ ' + b.no + ' від ' + b.date.split('-').reverse().join('.') + ', ' + money(b.sum, o);
const askPay = (b, tx) => Object.assign(b, { state: 'asked', askedAt: tx.now, askedBy: tx.me });
async function mailPay(tx, o, l) { for (const id of C.payPeople(await tx.all('users'), o.buyer)) if (id !== tx.me) tx.mail(id, 'На оплату: ' + o.supplier.name, o.num + '\n' + l.map(b => 'Рахунок ' + billText(b, o)).join('\n'), 'o-' + o.id); }

/* ---------- індекси ---------- */
const nom = async tx => { const u = await who(tx); need(isNom(u, await tx.all('users')), 'Індекси затверджує призначена особа.'); return u; };
async function checkItem(tx, a, except) {
  const cats = await tx.get('settings', 'cats'), c = await cfg(tx), cat = str(a.cat, 20); need(cats.list.some(x => x.code === cat), 'Оберіть групу.');
  need(str(a.name), 'Вкажіть найменування.'); need(str(a.unit, 20), 'Вкажіть одиницю виміру.');
  if (toStock(cats, cat)) { need(!c.itemReq.includes('weight') || num(a.weight), 'Вкажіть вагу одиниці, кг.'); need(!c.itemReq.includes('vol') || num(a.vol), 'Вкажіть обʼєм одиниці, м³.'); }
  const n = C.near(str(a.name), await tx.all('items'), except)[0];
  need(!n || n.score < 1, 'Така назва вже є: ' + (n && n.item.code + ' ' + n.item.name) + '.');
  need(!n || n.score < .8 || a.sure, 'Дуже схожий індекс уже є: ' + (n && n.item.code + ' ' + n.item.name) + '. Якщо це інша позиція, поставте позначку про перевірку.');
  return cats;
}
/* новий індекс одразу зʼявляється у Складі; якщо Склад не відповів, він створиться разом із першим очікуваним приходом */
async function pushItem(tx, it, cats) {
  if (it.skladId || !toStock(cats, it.cat)) return;
  try { const id = await tx.skladItem({ sku: it.code, name: it.name, unit: it.unit, kind: skKind(it.cat), kg: it.weight || 0, by: tx.me }); if (id) { it.skladId = id; await tx.put('items', it); } } catch (e) {}
}
async function linkDraft(tx, draft, it, word) {
  for (const r of Object.values(await tx.all('requests'))) {
    const ls = r.lines.filter(l => l.draft === draft); if (!ls.length) continue;
    const n = C.clone(r); for (const l of n.lines) if (l.draft === draft) { delete l.draft; if (it) { l.itemId = it.id; delete l.cat; } }
    log(tx, n, word + (it ? ' ' + it.code : ''), ls[0].name); await tx.put('requests', n);
  }
}
Object.assign(Actions, {
  /* менеджер, який не затверджує індекси, створює чернетку */
  async saveItem(tx, a) {
    const u = await buyer(tx).catch(() => nom(tx)), ok = isNom(u, await tx.all('users'));
    if (a.id) { const old = await some(tx, 'items', a.id, 'Індекс не знайдено.'); need(!old.state, 'Цей індекс ще на затвердженні.'); need(ok, 'Змінює індекси той, хто їх затверджує.'); await newItem(tx, a); return { id: a.id }; }
    if (!ok) { need(str(a.name), 'Вкажіть найменування.'); const it = await newItem(tx, a); await tx.put('items', { ...it, state: 'draft', by: tx.me, at: tx.now }); return { id: it.id, draft: true }; }
    const cats = await checkItem(tx, a), it = await newItem(tx, a); Object.assign(it, { by: tx.me, at: tx.now, okBy: tx.me }); await tx.put('items', it); await pushItem(tx, it, cats); return { id: it.id };
  },
  async approveItem(tx, a) {
    await nom(tx); const old = await some(tx, 'items', a.id, 'Індекс не знайдено.'); need(old.state === 'draft', 'Рішення щодо цього індексу вже ухвалено.');
    const cats = await checkItem(tx, a, a.id), al = [...(a.aliases || []), ...(C.norm(old.name) !== C.norm(a.name) ? [old.name] : [])];
    const it = await newItem(tx, { ...a, aliases: [...new Set(al)] }); delete it.state; Object.assign(it, { okBy: tx.me, okAt: tx.now }); await tx.put('items', it);
    await pushItem(tx, it, cats); await linkDraft(tx, a.id, it, 'Затверджено індекс'); if (old.by && old.by !== tx.me) tx.mail(old.by, 'Індекс затверджено: ' + it.code, it.code + ' ' + it.name, 'items');
    return { id: it.id, sklad: !!it.skladId };
  },
  async mergeItem(tx, a) {
    await nom(tx); const old = await some(tx, 'items', a.id, 'Індекс не знайдено.'); need(old.state === 'draft', 'Рішення щодо цього індексу вже ухвалено.');
    const it = await some(tx, 'items', a.into, 'Оберіть наявний індекс.'); need(C.usable(it), 'Цей індекс не використовується.');
    it.aliases = [...new Set([...(it.aliases || []), old.name])].filter(x => C.norm(x) !== C.norm(it.name)).slice(-30); await tx.put('items', it);
    await dropDraft(tx, a.id, 'Уже є: ' + it.code); await linkDraft(tx, a.id, it, 'Використано наявний індекс');
  },
  async rejectItem(tx, a) {
    await nom(tx); const old = await some(tx, 'items', a.id, 'Індекс не знайдено.'), t = str(a.text, 1000); need(old.state === 'draft', 'Рішення щодо цього індексу вже ухвалено.'); need(t, 'Напишіть причину.');
    await dropDraft(tx, a.id, t); await linkDraft(tx, a.id, null, 'Індекс відхилено: ' + t); if (old.by && old.by !== tx.me) tx.mail(old.by, 'Індекс відхилено: ' + old.name, t, 'items');
  },
  async catStock(tx, a) { await admin(tx); const c = await tx.get('settings', 'cats'), x = c.list.find(y => y.code === a.code); need(x, 'Групу не знайдено.'); x.sk = !!a.sk; await tx.put('settings', c); },
  async saveMore(tx, a) {
    await admin(tx); const c = await cfg(tx), list = (v, n) => { const l = [...new Set((v || []).map(x => str(x, 120)).filter(Boolean))].slice(0, 50); need(l.length, n); return l; };
    c.claimDays = Math.floor(num(a.claimDays)); need(c.claimDays >= 1 && c.claimDays <= 365, 'Термін рекламації має бути від 1 до 365 днів.');
    c.claimWhy = list(a.claimWhy, 'Додайте хоча б одну причину рекламації.'); c.kinds = list(a.kinds, 'Додайте хоча б один вид послуг.'); c.itemReq = ['weight', 'vol'].filter(k => (a.itemReq || []).includes(k));
    for (const k of Object.keys(DEF.articles)) c.articles[k] = str((a.articles || {})[k], 80) || DEF.articles[k]; await tx.put('settings', c);
  },

  /* ---------- Склад ---------- */
  async skladDocs(tx) {
    const u = await who(tx), s = await tx.sklad(), l = joinSk(s, await tx.skladDocs() || []);
    return { docs: isLogist(u) ? l : l.filter(d => ['receipt', 'expected'].includes(d.type)), whs: (s.whs || []).filter(w => w.active !== false) };
  },
  /* надіслане замовлення стає у Складі очікуваним приходом; повторний виклик другого документа не створить */
  async toSklad(tx, a) {
    await buyer(tx); const o = await order(tx, a.id); need(o.state === 'sent', 'Передати можна лише надіслане замовлення.'); need(!o.sklad, 'Замовлення вже передано у Склад.');
    const items = await tx.all('items'), cats = await tx.get('settings', 'cats'), date = day(a.date); need(str(a.wh, 80), 'Оберіть склад.'); need(date, 'Вкажіть, коли чекати на товар.');
    const ls = o.lines.map((l, i) => ({ l, i, it: items[l.itemId] || Object.values(items).find(x => x.code === l.code) })).filter(x => x.it && toStock(cats, x.it.cat)); need(ls.length, 'У замовленні лише послуги, у Склад передавати нічого.');
    const lines = ls.map(({ l, i, it }) => { const same = l.unit.toLowerCase().replace('.', '') === it.unit.toLowerCase().replace('.', ''), q = same ? l.qty : num((a.qty || {})[i]); need(q, `«${l.name}»: у замовленні ${l.unit}, у Складі ${it.unit}. Вкажіть кількість у ${it.unit}.`); return { item: it.skladId || '', sku: it.code, name: it.name, unit: it.unit, kind: skKind(it.cat), kg: it.weight || 0, qty: q }; });
    const d = await tx.expect({ id: 'zk_' + o.id, by: tx.me, buyer: o.buyer, wh: str(a.wh, 80), date, party: o.supplier.name, note: 'Замовлення ' + o.num + ' із сервісу закупівель', order: o.num, lines });
    for (const [k, x] of ls.entries()) if (!x.it.skladId && d.items[k]) { const it = await tx.get('items', x.it.id); it.skladId = d.items[k]; await tx.put('items', it); }
    o.sklad = { id: 'zk_' + o.id, no: d.no, wh: str(a.wh, 80), date }; log(tx, o, 'Передано у Склад: очікуваний прихід ' + d.no, 'Чекаємо ' + date.split('-').reverse().join('.')); await tx.put('orders', o); return { no: d.no };
  },

  /* ---------- оплата й доставка ---------- */
  async payPlan(tx, a) { await buyer(tx); const o = await live(tx, a.id), later = !!a.later; need(C.isLater(o) !== later, 'Уже так.'); o.payLater = later; await both(tx, o, later ? 'Оплата після отримання' : 'Оплата до отримання', ''); },
  async saveBill(tx, a) {
    await buyer(tx); const o = await live(tx, a.id), all = o.bills || [], old = a.bill ? all.find(b => b.id === a.bill) : null; need(!a.bill || old, 'Рахунок не знайдено.'); need(!old || old.state === 'got', 'Рахунок уже подано на оплату. Спершу відкличте його.');
    const no = str(a.no, 60), date = day(a.date), sum = C.r2(num(a.sum)), f = cleanFile(a.file); need(no, 'Вкажіть номер рахунка.'); need(date, 'Вкажіть дату рахунка.'); need(sum, 'Вкажіть суму.');
    const same = Object.values(await tx.all('orders')).find(x => x.supplierId === o.supplierId && x.state !== 'cancelled' && (x.id === o.id || !a.shared) && (x.bills || []).some(b => b !== old && b.id !== a.bill && C.norm(b.no) === C.norm(no) && b.date === date)); need(!same || (same.id !== o.id && a.sure), 'Рахунок № ' + no + ' від цього постачальника вже внесено' + (same && same.id !== o.id ? ' у замовленні ' + same.num + '. Якщо він спільний, поставте позначку.' : '.'));
    const total = C.r2(all.filter(b => b !== old).reduce((t, b) => t + b.sum, sum)); need(total <= o.sum + .005 || a.sure, `Разом рахунків на ${money(total, o)}, а замовлення на ${money(o.sum, o)}. Якщо все правильно, поставте позначку.`);
    const b = { ...(old || { id: C.uid('b'), state: 'got', by: tx.me, at: tx.now }), no, date, sum, file: f || (old || {}).file || null }; o.bills = old ? all.map(x => x === old ? b : x) : [...all, b]; delete o.payClosed;
    if (a.ask) askPay(b, tx); await both(tx, o, a.ask ? 'Рахунок подано на оплату' : old ? 'Рахунок змінено' : 'Отримано рахунок', billText(b, o)); if (a.ask) await mailPay(tx, o, [b]); return { bill: b.id };
  },
  async dropBill(tx, a) { await buyer(tx); const o = await live(tx, a.id), b = (o.bills || []).find(x => x.id === a.bill); need(b, 'Рахунок уже прибрано.'); need(b.state === 'got', 'Рахунок уже подано на оплату. Спершу відкличте його.'); o.bills = o.bills.filter(x => x !== b); await both(tx, o, 'Рахунок прибрано', billText(b, o)); },
  /* без bill крок проходять усі рахунки замовлення, які до нього готові */
  async billStep(tx, a) {
    const u = await who(tx), o = await live(tx, a.id), pays = C.isPayer(u, await tx.all('users')), note = str(a.note, 1000), F = { asked: ['got'], paid: pays && isBuyer(u) ? ['got', 'asked'] : ['asked'], got: ['asked'], undo: ['paid'] }[a.to]; need(F, 'Невідомий крок.');
    need(a.to === 'asked' ? isBuyer(u) : a.to === 'got' ? isBuyer(u) || pays : pays, a.to === 'asked' ? 'На оплату подає менеджер із закупівель.' : 'Оплату відмічає призначена особа.');
    const l = (o.bills || []).filter(b => (!a.bill || b.id === a.bill) && F.includes(b.state)); need(l.length, a.to === 'asked' ? 'Немає рахунка, який треба подати на оплату.' : a.to === 'paid' ? 'Немає рахунка, поданого на оплату.' : 'Статус рахунка вже змінився.');
    need(['asked', 'paid'].includes(a.to) || note, 'Напишіть причину.'); const date = a.to === 'paid' ? day(a.date) || kyiv(tx.now) : ''; need(!date || date <= kyiv(tx.now), 'Дата оплати ще не настала.');
    for (const b of l) { if (a.to === 'asked') askPay(b, tx); else if (a.to === 'paid') Object.assign(b, { state: 'paid', paidAt: date, paidBy: tx.me }); else if (a.to === 'got') b.state = 'got'; else { b.state = 'asked'; delete b.paidAt; delete b.paidBy; } }
    const p = C.paying(o); await both(tx, o, { asked: 'Рахунок подано на оплату', paid: p.state === 'paid' ? 'Оплачено повністю' : 'Рахунок оплачено', got: 'Рахунок знято з оплати', undo: 'Позначку про оплату знято' }[a.to], [l.map(b => billText(b, o)).join('; '), date && date.split('-').reverse().join('.'), note].filter(Boolean).join('. '));
    if (a.to === 'asked') await mailPay(tx, o, l); else if (o.buyer !== tx.me) tx.mail(o.buyer, { paid: 'Оплачено: ', got: 'Рахунок повернуто: ', undo: 'Оплату знято: ' }[a.to] + o.num, [o.supplier.name, l.map(b => billText(b, o)).join('; '), note].filter(Boolean).join('\n'), 'o-' + o.id);
  },
  /* знижка або взаємозалік: сплачено менше за суму замовлення, і більше платити не треба */
  async closePay(tx, a) { await buyer(tx); const o = await live(tx, a.id), t = str(a.text, 1000), p = C.paying(o); need(['part', 'none'].includes(p.state), 'Спершу завершіть оплату внесених рахунків.'); need(t, 'Поясніть, чому решту не сплачуємо.'); o.payClosed = true; await both(tx, o, 'Оплату завершено, решту не сплачуємо: ' + money(p.rest, o), t); },
  async saveShip(tx, a) {
    await buyer(tx); const o = await live(tx, a.id), all = o.ships || [], old = a.ship ? all.find(s => s.id === a.ship) : null; need(!a.ship || old, 'Відправлення не знайдено.'); need(o.state === 'sent', 'Товар за цим замовленням уже отримано.'); need(C.CARRIERS.includes(a.carrier), 'Оберіть перевізника.');
    const ttn = str(a.ttn, 60).replace(/\s+/g, ''), date = day(a.date), eta = day(a.eta); need(!date || !eta || eta >= date, 'Товар не може прибути раніше, ніж його відправили.'); need(!ttn || !all.some(s => s !== old && s.ttn === ttn), 'Цю ТТН уже внесено.');
    const s = { id: old ? old.id : C.uid('t'), carrier: a.carrier, ttn, date, eta }; o.ships = old ? all.map(x => x === old ? s : x) : [...all, s]; const t = [s.carrier, ttn && 'ТТН ' + ttn, eta && 'чекаємо ' + eta.split('-').reverse().join('.')].filter(Boolean).join(', ');
    const r = await both(tx, o, old ? 'Доставку змінено' : 'Товар у дорозі', t); if (!old) for (const id of new Set([r.receiver, r.initiator])) if (id && id !== tx.me) tx.mail(id, 'Товар у дорозі: ' + r.title, r.num + '. ' + t, 'r-' + r.id);
  },
  async dropShip(tx, a) { await buyer(tx); const o = await live(tx, a.id), s = (o.ships || []).find(x => x.id === a.ship); need(s && o.state === 'sent', 'Відправлення вже прибрано.'); o.ships = o.ships.filter(x => x !== s); await both(tx, o, 'Відправлення прибрано', [s.carrier, s.ttn].filter(Boolean).join(', ')); },

  /* ---------- групи заявок і дії для кількох ---------- */
  async saveGroup(tx, a) {
    await buyer(tx); const g = await tx.get('settings', 'groups') || { id: 'groups', list: [] }, name = str(a.name, 80); need(name, 'Вкажіть назву групи.'); need(!g.list.some(x => x.id !== a.id && C.norm(x.name) === C.norm(name)), 'Така група вже є.');
    let x = a.id ? g.list.find(y => y.id === a.id) : null; need(!a.id || x, 'Групу не знайдено.'); if (x) x.name = name; else g.list.push(x = { id: C.uid('g'), name }); await tx.put('settings', g); return { id: x.id };
  },
  /* заявки лишаються, просто стають без групи */
  async dropGroup(tx, a) { await buyer(tx); const g = await tx.get('settings', 'groups'); need(g && g.list.some(x => x.id === a.id), 'Групу вже видалено.'); g.list = g.list.filter(x => x.id !== a.id); await tx.put('settings', g); },
  async setGroup(tx, a) {
    await buyer(tx); const r = await request(tx, a.id), g = ((await tx.get('settings', 'groups') || {}).list || []).find(x => x.id === a.group); need(!a.group || g, 'Групу не знайдено.'); need((r.group || '') !== (a.group || ''), 'Заявка вже там.');
    r.group = a.group || ''; log(tx, r, g ? 'Група: ' + g.name : 'Прибрано з групи'); await tx.put('requests', r);
  },
  /* кожна заявка проходить ті самі перевірки, що й окремо; які не пройшли, повертаємо з причиною */
  async bulk(tx, a) {
    await who(tx); const ids = [...new Set(Array.isArray(a.ids) ? a.ids : [])], v = a.v || {}, name = { group: 'setGroup', bill: 'saveBill', ask: 'billStep', paid: 'billStep', ship: 'saveShip', got: 'received' }[a.what]; need(name, 'Невідома дія.'); need(ids.length && ids.length <= 200, 'Оберіть від 1 до 200 заявок.');
    if (a.what === 'bill') { const s = new Set(); for (const id of ids) { const r = await request(tx, id), o = r.orderId && await tx.get('orders', r.orderId); if (o) s.add(o.supplierId); } need(s.size === 1, 'Спільний рахунок можливий лише від одного постачальника.'); }
    const mails = [], sub = { ...tx, mail: (to, subject, text, page) => mails.push({ to, subject, text, page }) }, skipped = []; let done = 0;
    for (const id of ids) {
      let r; try {
        r = await request(tx, id); const o = r.orderId && await tx.get('orders', r.orderId); need(a.what === 'group' || o, 'Замовлення ще не створено.');
        const args = { group: { id, group: v.group }, ask: { to: 'asked' }, paid: { to: 'paid', date: v.date }, ship: { carrier: v.carrier, ttn: v.ttn, date: v.date, eta: v.eta }, got: { vn: v.vn, vnDate: v.vnDate, text: v.text } }[a.what] || { no: v.no, date: v.date, file: v.file, ask: v.ask, shared: true, sum: C.paying(o).unbilled };
        if (a.what === 'bill') need(args.sum, 'Рахунки вже внесено на всю суму.'); await Actions[name](sub, a.what === 'group' ? args : { ...args, id: o.id }); done++;
      } catch (e) { if (e.db) throw e; skipped.push({ num: r ? r.num : '', why: e.message }); }
    }
    for (const to of new Set(mails.map(m => m.to))) { const l = mails.filter(m => m.to === to); if (l.length === 1) tx.mail(to, l[0].subject, l[0].text, l[0].page); else tx.mail(to, l[0].subject + ' та ще ' + (l.length - 1), l.map(m => m.subject + '\n' + m.text).join('\n\n'), 'orders'); }
    return { done, skipped };
  },

  /* ---------- рекламації ---------- */
  async claimNew(tx, a) {
    await who(tx); const c = await cfg(tx), o = a.orderId ? await order(tx, a.orderId) : null; need(!o || ['sent', 'done'].includes(o.state), 'Замовлення ще не надіслано постачальнику.');
    const s = await some(tx, 'suppliers', o ? o.supplierId : a.supplierId, 'Оберіть постачальника.'), l = o ? o.lines[a.line] : null, it = l ? null : a.itemId ? await some(tx, 'items', a.itemId, 'Індекс не знайдено.') : null; need(l || it, 'Оберіть товар.');
    const q = num(a.qty), text = str(a.text, 3000); need(q, 'Вкажіть кількість.'); need(!l || q <= l.qty * 1.1, `У замовленні ${l && C.fmt(l.qty)} ${l && l.unit}. Перевірте кількість.`); need(c.claimWhy.includes(a.reason), 'Оберіть причину.'); need(text, 'Опишіть, що не так.');
    const pol = await tx.get('settings', 'policy'), users = await tx.all('users'), m = [a.manager, o && o.buyer, pol.defaultBuyer, ...Object.keys(users)].find(id => users[id] && !users[id].off && isBuyer(users[id])); need(m, 'Немає менеджера, який вестиме рекламацію.');
    const r = { ...(await tx.number('РК', 'claims', 'rk')), created: tx.now, by: tx.me, state: 'new', supplierId: s.id, orderId: o ? o.id : '', orderNum: o ? o.num : '', receiptNo: str(a.receiptNo, 60), receiptDate: day(a.receiptDate), itemId: l ? l.itemId || '' : it.id, code: l ? l.code : it.code, name: l ? l.name : it.name, unit: l ? l.unit : it.unit, qty: q, reason: a.reason, text, files: files(a.files), manager: m, result: '', resultText: '', money: 0, due: kyiv(tx.now + c.claimDays * DAY), log: [] };
    log(tx, r, 'Рекламацію створено', a.reason); await tx.put('claims', r); if (o) { log(tx, o, 'Створено рекламацію ' + r.num, a.reason); await tx.put('orders', o); }
    if (m !== tx.me) tx.mail(m, 'Нова рекламація ' + r.num + ': ' + s.name, `${r.code} ${r.name}, ${C.fmt(q)} ${r.unit}. ${a.reason}.\n${text}\nРозглянути до ${r.due.split('-').reverse().join('.')}.`, 'c-' + r.id);
    return { id: r.id, num: r.num };
  },
  async claimWork(tx, a) {
    await buyer(tx); const r = await some(tx, 'claims', a.id, 'Рекламацію не знайдено.'), n = str(a.note, 3000), f = files(a.files), was = r.state, due = day(a.due);
    need(CST[a.state] && (a.state !== 'new' || was === 'new'), 'Оберіть статус.'); need(!a.result || CRES[a.result], 'Оберіть результат.'); need(due, 'Вкажіть термін розгляду.'); need(!stopped(r) || a.state === was || n, 'Напишіть, чому повертаєте рекламацію в роботу.');
    need(a.state !== 'closed' || a.result, 'Перед закриттям вкажіть результат розгляду.'); need(a.state !== 'no' || n, 'Напишіть причину відмови.'); need(a.result !== 'other' || str(a.resultText), 'Опишіть рішення.');
    const m = await person(tx, a.manager, 'Оберіть менеджера.'); need(isBuyer(m), 'Ця особа не веде закупівлі.'); const ch = [];
    if (r.manager !== m.id) ch.push('менеджер: ' + m.name); if (r.due !== due) { ch.push('термін: ' + due.split('-').reverse().join('.')); r.reminded = ''; } if (a.result && a.result !== r.result) ch.push('результат: ' + CRES[a.result]);
    if (r.resultText !== str(a.resultText, 1000)) ch.push(str(a.resultText, 1000)); if (a.result === 'money' && num(a.money) !== r.money) ch.push('компенсація ' + C.fmt(num(a.money)) + ' грн');
    const newM = r.manager !== m.id; Object.assign(r, { state: a.state, result: a.result || '', resultText: str(a.resultText, 1000), money: a.result === 'money' ? num(a.money) : 0, due, manager: m.id }); r.files.push(...f); r.closed = stopped(r) ? r.closed || tx.now : 0;
    need(was !== a.state || ch.length || n || f.length, 'Змін немає.');
    log(tx, r, was === a.state ? 'Оновлено' : 'Статус: ' + CST[a.state], [ch.join(', '), n, f.map(x => x.name).join(', ')].filter(Boolean).join('. ')); await tx.put('claims', r);
    if (was !== a.state && r.by !== tx.me) tx.mail(r.by, 'Рекламація ' + r.num + ': ' + CST[a.state], [r.name, r.result && CRES[r.result], n].filter(Boolean).join('\n'), 'c-' + r.id);
    if (newM && m.id !== tx.me) tx.mail(m.id, 'Вам передано рекламацію ' + r.num, r.name + '. ' + r.reason, 'c-' + r.id);
  },
  async claimNote(tx, a) {
    await who(tx); const r = await some(tx, 'claims', a.id, 'Рекламацію не знайдено.'), t = str(a.text, 3000), f = files(a.files); need(t || f.length, 'Напишіть коментар або додайте файл.');
    r.files.push(...f); log(tx, r, t ? 'Коментар' : 'Додано файл', [t, f.map(x => x.name).join(', ')].filter(Boolean).join('. ')); await tx.put('claims', r); if (r.manager !== tx.me) tx.mail(r.manager, 'Коментар до рекламації ' + r.num, t || 'Додано файл.', 'c-' + r.id);
  },
  /* сторінка викликає це раз на день; нагадуємо про прострочене не частіше ніж раз на три дні */
  async remind(tx) {
    await who(tx); const t = kyiv(tx.now), old = kyiv(tx.now - 3 * DAY); let n = 0;
    for (const r of Object.values(await tx.all('claims'))) if (overdue(r, t) && !(r.reminded > old)) { n++; await tx.put('claims', { ...r, reminded: t }); tx.mail(r.manager, 'Прострочено рекламацію ' + r.num, `${r.name}. Термін був ${r.due.split('-').reverse().join('.')}, статус: ${CST[r.state]}.`, 'c-' + r.id); }
    return { n };
  },

  /* ---------- акти послуг ---------- */
  async saveAct(tx, a) {
    const u = await who(tx); need(isLogist(u), 'Акти послуг вносить логіст або менеджер із закупівель.'); const c = await cfg(tx), old = a.id ? await some(tx, 'acts', a.id, 'Акт не знайдено.') : null; need(!old || old.state !== 'void', 'Акт скасовано.');
    const sum = C.r2(num(a.sum)), cur = CURS.includes(a.cur) ? a.cur : 'UAH', rate = cur === 'UAH' ? 1 : num(a.rate), ext = str(a.extNo, 60), dt = day(a.date), f = cleanFile(a.file);
    need(c.kinds.includes(a.kind) || (old && old.kind === a.kind), 'Оберіть вид послуги.'); need(ext, 'Вкажіть номер акта виконавця.'); need(dt, 'Вкажіть дату акта.'); need(sum, 'Вкажіть суму.'); need(rate, 'Вкажіть курс.'); need(PAYER[a.payer], 'Оберіть, хто оплачує.');
    const sid = a.supplier ? await newSupplier(tx, a.supplier, a.vat, !isBuyer(u)) : a.supplierId; await some(tx, 'suppliers', sid, 'Оберіть виконавця послуг.');
    const same = Object.values(await tx.all('acts')).find(x => x.id !== a.id && x.state !== 'void' && x.supplierId === sid && C.norm(x.extNo) === C.norm(ext) && x.date.slice(0, 4) === dt.slice(0, 4)); need(!same, 'Цей акт уже внесено: ' + (same || {}).num + '.');
    need(!old || !old.alloc.length || (old.sum === sum && old.cur === cur && old.rate === rate), 'Суму вже розподілено. Спершу приберіть розподіл.');
    const x = { ...(old || { ...(await tx.number('АП', 'acts', 'ap')), created: tx.now, by: tx.me, state: 'open', alloc: [], log: [] }), kind: a.kind, supplierId: sid, extNo: ext, date: dt, sum, cur, rate, vat: !!a.vat, payer: a.payer, note: str(a.note, 1000), file: f || (old || {}).file || null };
    log(tx, x, old ? 'Акт змінено' : 'Акт внесено', C.fmt(sum) + ' ' + cur); await tx.put('acts', x); return { id: x.id, num: x.num };
  },
  async allocate(tx, a) {
    const u = await who(tx); need(isLogist(u), 'Витрати розподіляє логіст або менеджер із закупівель.'); const c = await cfg(tx), x = await some(tx, 'acts', a.id, 'Акт не знайдено.'), rest = C.r2(x.sum - allocated(x)); need(x.state !== 'void', 'Акт скасовано.'); need(HOW[a.how], 'Оберіть спосіб розподілу.');
    const refs = Array.isArray(a.refs) ? a.refs : [], manual = a.how === 'manual'; need(refs.length && refs.length <= 50, 'Оберіть, на що віднести витрати.');
    const items = await tx.all('items'), sk = refs.some(r => r.t === 'doc') ? joinSk(await tx.sklad(), await tx.skladDocs() || []) : [], T = [];
    for (const r of refs) { const t = await target(tx, r, sk, items); need(!t.id2 || !T.concat(x.alloc).some(y => y.t === t.t && y.id2 === t.id2), t.label + ': цей акт уже віднесено на нього. Приберіть попередній розподіл, щоб змінити суму.'); T.push(t); }
    let parts, ws;
    if (manual) { parts = refs.map(r => C.r2(num(r.sum))); need(parts.every(p => p > 0), 'Вкажіть суму для кожного рядка.'); }
    else { const sum = C.r2(num(a.sum)); need(sum, 'Вкажіть суму.'); ws = T.map(t => T.length === 1 && !t.lines.length ? [] : weigh(a.how, t)); parts = T.length === 1 ? [sum] : split(sum, ws.map(w => w.reduce((p, q) => p + q, 0))); need(parts.every(p => p > 0), 'Сума замала для такого поділу.'); }
    const total = C.r2(parts.reduce((p, q) => p + q, 0)); need(total <= rest, `Нерозподіленими лишилося ${C.fmt(rest)} ${x.cur}. Більше віднести не можна.`);
    const place = Object.fromEntries(['dept', 'loc', 'client'].map(k => [k, str((a.place || {})[k], 120)]));
    T.forEach((t, i) => {
      const w = manual ? [W.value, W.qty].map(f => t.lines.map(f)).find(v => v.length && v.every(n => n > 0)) : ws[i], p = w && w.length ? split(parts[i], w) : [];
      const article = x.payer === 'own' ? str(a.article, 80) || c.articles[t.kind] || c.articles.other : 'Не наші витрати, платить ' + PAYER[x.payer].toLowerCase();
      x.alloc.push({ id: C.uid('a'), t: t.t, id2: t.id2, kind: t.kind, label: t.label, date: t.date || '', sum: parts[i], how: a.how, article, cost: article === c.articles.receipt || article === COST, place, at: tx.now, by: tx.me, lines: p.map((s, k) => ({ code: t.lines[k].code, name: t.lines[k].name, qty: t.lines[k].qty, unit: t.lines[k].unit, sum: s })) });
      log(tx, x, 'Віднесено на: ' + t.label, C.fmt(parts[i]) + ' ' + x.cur + ', ' + article);
    });
    await tx.put('acts', x);
  },
  async unallocate(tx, a) { const u = await who(tx); need(isLogist(u), 'Витрати розподіляє логіст або менеджер із закупівель.'); const x = await some(tx, 'acts', a.id, 'Акт не знайдено.'), e = x.alloc.find(y => y.id === a.alloc); need(e, 'Розподіл уже прибрано.'); x.alloc = x.alloc.filter(y => y !== e); log(tx, x, 'Прибрано розподіл: ' + e.label, C.fmt(e.sum) + ' ' + x.cur); await tx.put('acts', x); },
  async voidAct(tx, a) { const u = await who(tx); need(isLogist(u), 'Акти послуг веде логіст або менеджер із закупівель.'); const x = await some(tx, 'acts', a.id, 'Акт не знайдено.'), t = str(a.text, 1000); need(x.state !== 'void', 'Акт уже скасовано.'); need(t, 'Напишіть причину.'); need(!x.alloc.length, 'Спершу приберіть розподіл витрат.'); x.state = 'void'; log(tx, x, 'Акт скасовано', t); await tx.put('acts', x); }
});
Object.assign(Z, { CST, CRES, PAYER, HOW, SKT, COST, conf, toStock, isLogist, stopped, overdue, allocated, split, joinSk });
if (mod) module.exports = Z;
})(typeof self !== 'undefined' ? self : this);
