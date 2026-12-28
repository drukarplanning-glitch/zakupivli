/* Правила закупівель: чисті функції без інтерфейсу. Працюють і в браузері, і в Node. */
(function (root) {
const r2 = n => Math.round((+n || 0) * 100) / 100;
const uid = p => p + Math.random().toString(36).slice(2, 8);
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- процедура за сумою ---------- */
const procIndex = (policy, sum) => {
  const i = policy.procedures.findIndex(p => p.upTo == null || sum <= p.upTo);
  return i < 0 ? policy.procedures.length - 1 : i;
};
const procBySum = (policy, sum) => policy.procedures[procIndex(policy, sum)];
const estimate = lines => r2(lines.reduce((t, l) => t + r2((+l.qty || 0) * (+l.price || 0)), 0));

/* ---------- маршрути ---------- */
function buildRoute(steps, r, users, skipOwn) {
  if (!steps || !steps.length) throw Error('Для цього маршруту не задано жодного кроку. Додайте кроки в розділі «Політика».');
  return steps.map(s => {
    let who = [];
    for (const w of s.who || []) {
      if (w === '$head') {
        const h = users[r.initiator] && users[r.initiator].headId;
        if (!h || !users[h] || users[h].off) throw Error('В ініціатора не вказано чинного керівника. Додайте його в розділі «Політика», «Люди».');
        who.push(h);
      } else if (users[w] && !users[w].off) who.push(w);
    }
    who = [...new Set(who)];
    if (!who.length) throw Error('На кроці «' + s.title + '» немає жодної особи. Перевірте маршрут у розділі «Політика».');
    const step = { title: s.title, who, state: 'wait' };
    if (skipOwn && who.includes(r.initiator)) {
      if (who.length === 1) step.state = 'skip';
      else step.who = who.filter(w => w !== r.initiator);
    }
    return step;
  });
}
const curStep = route => (route || []).find(s => s.state === 'wait') || null;
/* хто може діяти за крок: сама особа або її заступник на час відсутності */
function actsFor(step, me, users) {
  if (!step) return null;
  if (step.who.includes(me)) return me;
  return step.who.find(w => users[w] && users[w].away && users[w].deputyId === me) || null;
}

/* ---------- пропозиції ---------- */
const offerFull = (r, o) => r.lines.every(l => +o.prices[l.id] > 0);
const offerSum = (r, o) => r2(r.lines.reduce((t, l) => t + r2((+o.prices[l.id] || 0) * l.qty), 0));
const offerUah = (r, o) => r2(offerSum(r, o) * (o.cur === 'UAH' ? 1 : +o.rate || 0));
const cheapest = r => (r.offers || []).filter(o => offerFull(r, o)).sort((a, b) => offerUah(r, a) - offerUah(r, b))[0] || null;
const winner = r => (r.offers || []).find(o => o.id === r.winner) || null;
const pendingDev = r => (r.devs || []).find(d => d.state === 'wait') || null;
const okDev = (r, type) => (r.devs || []).find(d => d.type === type && d.state === 'ok' &&
  (type === 'count' ? (r.offers || []).length >= d.have : d.offerId === r.winner)) || null;

/* що ще заважає створити замовлення */
function blockers(r, policy) {
  const out = [], n = (r.offers || []).length, w = winner(r), best = cheapest(r), p = r.proc;
  const noIdx = r.lines.filter(l => !l.itemId).length;
  if (n < p.minOffers) {
    if (!okDev(r, 'count')) out.push({ k: 'count', need: p.minOffers, have: n });
  }
  if (!w) out.push({ k: 'winner' });
  else {
    if (best && best.id !== w.id && offerUah(r, w) > offerUah(r, best) && !okDev(r, 'supplier')) out.push({ k: 'supplier' });
    const now = procIndex(policy, offerUah(r, w)), was = policy.procedures.findIndex(x => x.id === p.id);
    if (now > was) out.push({ k: 'raise', to: policy.procedures[now], sum: offerUah(r, w) });
  }
  if (noIdx) out.push({ k: 'index', n: noIdx });
  if (p.tender && !r.protocolNo) out.push({ k: 'protocol' });
  if (p.contract && !r.contractNo) out.push({ k: 'contract' });
  return out;
}

/* ---------- дії над заявкою (змінюють переданий обʼєкт) ---------- */
const log = (r, by, act, note, t) => { (r.log = r.log || []).push({ t: t || Date.now(), by, act, note: note || '' }); r.updated = t || Date.now(); };

const freezeProc = p => ({ id: p.id, name: p.name, minOffers: +p.minOffers || 1, contract: !!p.contract, tender: !!p.tender });
function sendForApproval(r, c, sum, word) {
  const p = procBySum(c.policy, sum);
  const route = buildRoute(p.route, r, c.users, true);
  r.est = sum; r.proc = freezeProc(p); r.route = route; r.stage = 'approval';
  log(r, c.me, word, p.name + ', ' + fmt(sum) + ' грн', c.now);
  if (!curStep(route)) { r.stage = 'sourcing'; log(r, c.me, 'Погодження не потрібне', 'Ініціатор сам є погоджувачем на всіх кроках', c.now); }
}
function submit(r, c) {
  if (!r.title) throw Error('Вкажіть, що закуповуємо.');
  if (!r.lines.length) throw Error('Додайте хоча б одну позицію.');
  const bad = r.lines.find(l => !l.name || !(+l.qty > 0) || !(+l.price > 0));
  if (bad) throw Error('Вкажіть кількість і орієнтовну ціну: «' + (bad.name || 'позиція без назви') + '».');
  if (!r.buyer) throw Error('Оберіть менеджера із закупівель.');
  sendForApproval(r, c, estimate(r.lines), r.stage === 'returned' ? 'Подано повторно' : 'Подано на погодження');
}
/* сума вибраної пропозиції вийшла за межі погодженої процедури */
function raise(r, c) {
  const w = winner(r); if (!w) throw Error('Спершу оберіть пропозицію.');
  sendForApproval(r, c, offerUah(r, w), 'Процедуру перераховано');
}
function decide(r, verdict, note, c) {
  if (r.stage !== 'approval') throw Error('Заявка вже не на погодженні.');
  const s = curStep(r.route), as = actsFor(s, c.me, c.users);
  if (!as) throw Error('Цей крок уже погоджує інша особа.');
  if (as !== c.me && r.initiator === c.me) throw Error('Власну заявку не можна погодити за іншу особу. Дочекайтеся її або змініть заступника.');
  if (verdict !== 'ok' && !note) throw Error('Напишіть причину: її побачить ініціатор.');
  Object.assign(s, { state: verdict, by: c.me, forId: as === c.me ? null : as, at: c.now || Date.now(), note: note || '' });
  const words = { ok: 'Погоджено', back: 'Повернуто на доопрацювання', no: 'Відхилено' };
  log(r, c.me, words[verdict] + ': ' + s.title, note, c.now);
  if (verdict === 'back') r.stage = 'returned';
  else if (verdict === 'no') r.stage = 'rejected';
  else if (!curStep(r.route)) r.stage = 'sourcing';
}
function openDev(r, type, d, c) {
  if (r.stage !== 'sourcing') throw Error('Відступлення можливе лише на етапі закупівлі.');
  if (pendingDev(r)) throw Error('Попереднє відступлення ще на погодженні.');
  if (!d.reason) throw Error('Оберіть причину.');
  if (!d.text || d.text.trim().length < 10) throw Error('Додайте обґрунтування: хоча б одне речення.');
  const dev = { id: uid('d'), type, reason: d.reason, text: d.text.trim(), by: d.by || c.me, createdBy: c.me, at: c.now || Date.now(), state: 'wait' };
  if (type === 'count') {
    if (!(r.offers || []).length) throw Error('Додайте хоча б одну отриману пропозицію.');
    Object.assign(dev, { need: r.proc.minOffers, have: r.offers.length });
  } else {
    const o = r.offers.find(x => x.id === d.offerId), b = cheapest(r);
    if (!o || !offerFull(r, o)) throw Error('Оберіть постачальника, який дав ціну на всі позиції.');
    if (o.id === b.id) throw Error('Це і є найдешевша пропозиція, відступлення не потрібне.');
    const a = offerUah(r, o), z = offerUah(r, b);
    r.winner = o.id;
    Object.assign(dev, { offerId: o.id, supplierId: o.supplierId, bestOfferId: b.id, bestSupplierId: b.supplierId, sum: a, bestSum: z, diff: r2(a - z), pct: r2((a - z) / z * 100) });
  }
  dev.route = buildRoute(c.policy.devRoutes[type], r, c.users, false);
  (r.devs = r.devs || []).push(dev);
  log(r, c.me, type === 'count' ? 'Відступлення: кількість пропозицій' : 'Відступлення: визначений постачальник', dev.reason, c.now);
  return dev;
}
function decideDev(r, devId, verdict, note, c) {
  const d = (r.devs || []).find(x => x.id === devId);
  if (!d || d.state !== 'wait') throw Error('Рішення щодо цього відступлення вже ухвалено.');
  const s = curStep(d.route), as = actsFor(s, c.me, c.users);
  if (!as) throw Error('Цей крок погоджує інша особа.');
  if (as !== c.me && (r.initiator === c.me || d.by === c.me)) throw Error('Власне відступлення не можна погодити за іншу особу.');
  if (verdict !== 'ok' && !note) throw Error('Напишіть причину відмови.');
  Object.assign(s, { state: verdict, by: c.me, forId: as === c.me ? null : as, at: c.now || Date.now(), note: note || '' });
  if (verdict === 'no') d.state = 'no'; else if (!curStep(d.route)) d.state = 'ok';
  log(r, c.me, (verdict === 'ok' ? 'Відступлення погоджено: ' : 'Відступлення відхилено: ') + s.title, note, c.now);
}
function makeOrder(r, c, num, id) {
  if (r.stage !== 'sourcing') throw Error('Замовлення вже створено.');
  if (pendingDev(r)) throw Error('Дочекайтеся рішення щодо відступлення.');
  if (blockers(r, c.policy).length) throw Error('Ще не всі умови процедури виконано.');
  const w = winner(r), s = c.suppliers[w.supplierId], b = c.users[r.buyer] || {}, t = c.now || Date.now();
  const o = {
    id, num, date: t, requestId: r.id, requestNum: r.num, supplierId: s.id,
    supplier: { name: s.name, edrpou: s.edrpou || '', ipn: s.ipn || '', iban: s.iban || '', bank: s.bank || '', address: s.address || '', contact: s.contact || '', email: s.email || '', phone: s.phone || '' },
    lines: r.lines.map(l => ({ itemId: l.itemId, code: (c.items[l.itemId] || {}).code || '', name: l.name, unit: l.unit, qty: l.qty, price: +w.prices[l.id] })),
    cur: w.cur, rate: w.cur === 'UAH' ? 1 : +w.rate, vat: !!w.vat, pay: w.pay || '', terms: w.delivery || '', term: w.term || '',
    address: (c.company || {}).delivery || '', contractNo: r.contractNo || '', contractDate: r.contractDate || '',
    buyer: r.buyer, buyerName: b.name || '', buyerPhone: b.phone || '', buyerEmail: b.email || '', note: '', state: 'new',
    log: [{ t, by: c.me, act: 'Замовлення сформовано', note: '' }]
  };
  o.sum = r2(o.lines.reduce((x, l) => x + r2(l.qty * l.price), 0));
  r.stage = 'ordered'; r.orderId = id;
  log(r, c.me, 'Створено замовлення ' + num, s.name, c.now);
  return o;
}

/* ---------- оплата й доставка замовлення ---------- */
const CARRIERS = ['Нова пошта', 'Укрпошта', 'Meest', 'Делівері', 'САТ', 'Кур’єр постачальника', 'Самовивіз', 'Інше'];
/* «50% передоплата, 50% за фактом» починається з рахунка, а «післяплата, 10 днів» з отримання товару */
const laterOf = t => /відтермін|відстроч|післяо?плат|за фактом|по факту|після (отрим|постач|постав)/i.test(t || '') && !/передо?плат|аванс/i.test(t || '');
const isLater = o => o.payLater == null ? laterOf(o.pay) : o.payLater;
function paying(o) {
  const b = o.bills || [], s = k => r2(b.filter(x => !k || x.state === k).reduce((t, x) => t + x.sum, 0)), paid = s('paid'), full = !!o.payClosed || paid >= o.sum - .005;
  const state = s('asked') ? 'asked' : s('got') ? 'got' : full ? 'paid' : paid ? 'part' : 'none', early = isLater(o) && o.state !== 'done';
  const text = { asked: 'Подано на оплату', got: 'Рахунок отримано', paid: 'Оплачено', part: 'Оплачено ' + Math.min(99, Math.floor(paid / o.sum * 100)) + '%', none: early ? 'Оплата після отримання' : 'Очікуємо рахунок' }[state];
  return { state, text, paid, asked: s('asked'), rest: full ? 0 : r2(o.sum - paid), unbilled: full ? 0 : Math.max(0, r2(o.sum - s())), due: ['sent', 'done'].includes(o.state) && state !== 'paid' && !(early && state === 'none') };
}
/* оплату відмічає призначена особа, а якщо її немає, то менеджер замовлення */
const payPeople = (users, buyer) => { const p = Object.values(users || {}).filter(u => u.payer && !u.off).map(u => u.id); return p.length ? p : buyer ? [buyer] : []; };
const isPayer = (u, users) => !!(u.payer || u.admin) || (!!u.buyer && !Object.values(users).some(x => x.payer && !x.off));
const eta = o => (o.ships || []).map(s => s.eta).filter(Boolean).sort().pop() || '';

/* на кому зараз заявка: список осіб і пояснення */
function waitingOn(r, orders, users) {
  const d = pendingDev(r);
  if (r.stage === 'draft') return { who: [r.initiator], text: 'Чернетка' };
  if (r.stage === 'returned') return { who: [r.initiator], text: 'Доопрацювати' };
  if (r.stage === 'approval') { const s = curStep(r.route); return { who: s.who, step: s, text: s.title, n: r.route.indexOf(s) + 1, of: r.route.length }; }
  if (r.stage === 'sourcing' && d) { const s = curStep(d.route); return { who: s.who, step: s, dev: d, text: 'Відступлення: ' + s.title, n: d.route.indexOf(s) + 1, of: d.route.length }; }
  if (r.stage === 'sourcing') return { who: [r.buyer], text: 'Збір пропозицій' };
  const o = orders && orders[r.orderId];
  if (r.stage === 'ordered') {
    if (!o || o.state !== 'sent') return { who: [r.buyer], text: 'Надіслати замовлення' };
    const p = paying(o), get = [r.receiver || r.initiator];
    if ((o.ships || []).length) return { who: get, text: 'В дорозі', sub: p.text };
    if (p.state === 'asked') return { who: payPeople(users, o.buyer), text: p.text };
    if (p.state === 'got' || (p.state === 'none' && !isLater(o))) return { who: [o.buyer], text: p.text };
    return { who: get, text: 'Очікуємо постачання', sub: p.text };
  }
  if (r.stage === 'done' && o) return { who: [], text: 'Отримано', sub: paying(o).text };
  return { who: [], text: { done: 'Отримано', rejected: 'Відхилено', cancelled: 'Скасовано' }[r.stage] || '' };
}
/* рахунок на оплату чекає на платника, навіть якщо товар уже в дорозі або отримано */
const toPay = (o, me, users) => !!o && o.state !== 'cancelled' && (o.bills || []).some(b => b.state === 'asked') && payPeople(users, o.buyer).includes(me);
const isMine = (r, me, users, orders) => { const w = waitingOn(r, orders, users); return toPay((orders || {})[r.orderId], me, users) || !!actsFor({ who: w.who }, me, users) && (!!w.step || w.who.includes(me)); };

/* ---------- розпізнані рядки проти довідника ---------- */
const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[’'ʼ`"«»]/g, '').replace(/(\d),(\d)/g, '$1.$2')
  .replace(/(\d)([a-zа-яіїєґ])/g, '$1 $2').replace(/([a-zа-яіїєґ])(\d)/g, '$1 $2').replace(/(\d)\s*[xх×*]\s*(?=\d)/g, '$1 ')
  .replace(/[^a-z0-9а-яіїєґ.]+/g, ' ').replace(/\.(?!\d)/g, ' ').trim();
const STOP = new Set(['для', 'та', 'і', 'з', 'із', 'на', 'в', 'у', 'мм', 'шт', 'см', 'the', 'гост', 'дсту']);
const toks = s => [...new Set(norm(s).split(/\s+/).filter(t => t && !STOP.has(t)).map(t => /^\d/.test(t) ? String(+t || t) : t.slice(0, 5)))];
function similar(a, b) {
  const A = toks(a), B = toks(b); if (!A.length || !B.length) return 0;
  const hit = A.filter(t => B.includes(t)), isN = t => /^\d/.test(t);
  let s = 2 * hit.length / (A.length + B.length);
  const nA = A.filter(isN), nB = B.filter(isN);
  if (nA.length && nB.length) { const same = nA.filter(t => nB.includes(t)).length; s *= .55 + .45 * same / Math.min(nA.length, nB.length); }
  if (!hit.some(t => !isN(t))) s *= .3;
  return s;
}
/* чернетка (draft) чекає на затвердження, no означає відхилену або обʼєднану */
const usable = i => !i.off && !i.state;
/* схожі індекси, разом із чернетками: щоб не завести дубль */
const near = (name, items, except) => Object.values(items).filter(i => i.id !== except && i.state !== 'no')
  .map(i => ({ item: i, score: norm(i.name) === norm(name) || (i.aliases || []).some(a => norm(a) === norm(name)) ? 1 : Math.min(.99, Math.max(similar(name, i.name), ...(i.aliases || []).map(a => similar(name, a)))) }))
  .filter(x => x.score >= .5).sort((a, b) => b.score - a.score).slice(0, 5);
/* sure: той самий індекс; maybe: схожий, треба глянути; new: немає */
function matchItem(line, items) {
  const code = String(line.code || '').trim().toLowerCase(), nm = norm(line.name);
  let best = null, score = 0;
  for (const it of Object.values(items)) {
    if (!usable(it)) continue;
    const al = it.aliases || [];
    if ((code && (it.code.toLowerCase() === code || al.some(a => a.toLowerCase() === code))) || norm(it.name) === nm || al.some(a => norm(a) === nm))
      return { kind: 'sure', item: it, score: 1 };
    const s = Math.max(similar(line.name, it.name), ...al.map(a => similar(line.name, a)));
    if (s > score) { score = s; best = it; }
  }
  if (score >= .8) return { kind: 'sure', item: best, score };
  if (score >= .5) return { kind: 'maybe', item: best, score };
  return { kind: 'new', item: null, score, near: best };
}
function nextCode(cat, items, taken) {
  const re = new RegExp('^' + cat + '-(\\d+)$'); let m = 0, w = 0;
  for (const c of [...Object.values(items).map(i => i.code), ...(taken || [])]) { const x = re.exec(c); if (x) { if (+x[1] > m) m = +x[1]; w = Math.max(w, x[1].length); } }
  return cat + '-' + String(m + 1).padStart(w || 4, '0');
}
function nextNum(prefix, docs, year) {
  let m = 0; for (const d of Object.values(docs)) { const x = new RegExp('^' + prefix + '-' + year + '-(\\d+)$').exec(d.num || ''); if (x) m = Math.max(m, +x[1]); }
  return prefix + '-' + year + '-' + String(m + 1).padStart(4, '0');
}
/* рядки, вставлені з Excel: назва, кількість, одиниця, ціна у будь-якому порядку числових колонок */
const toNum = s => { const t = String(s ?? '').replace(/[\s\u00a0₴$€]|грн\.?/g, '').replace(/,(?=\d{3}(\D|$))(?=.*\.)/g, '').replace(',', '.'); return /^-?\d*\.?\d+$/.test(t) ? +t : NaN; };
function parseTable(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const c = raw.split(/\t|;|\s{3,}|\s\|\s/).map(x => x.trim()).filter(Boolean);
    if (c.length < 2) continue;
    const nums = [], txt = [];
    c.forEach((x, i) => { const n = toNum(x); isNaN(n) ? txt.push(x) : nums.push({ n, i }); });
    if (nums.length && nums[0].i === 0 && nums.length > 1) nums.shift();
    if (!txt.length || !nums.length) continue;
    txt.sort((a, b) => b.length - a.length);
    const unit = txt.find(x => /^(шт|кг|г|л|м|м2|м²|уп|упак|компл|пач|рул|т|посл)\.?$/i.test(x));
    out.push({ code: txt.find(x => /^[A-ZА-ЯІЇЄҐ]{2,5}-?\d{2,}$/i.test(x)) || '', name: txt[0], unit: unit ? unit.replace('.', '') : 'шт', qty: nums[0].n, price: nums[1] ? nums[1].n : 0 });
  }
  return out;
}
const fmt = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('uk-UA', { minimumFractionDigits: (+n % 1) ? 2 : 0, maximumFractionDigits: 2 });

const api = { r2, uid, clone, procIndex, procBySum, estimate, buildRoute, curStep, actsFor, offerFull, offerSum, offerUah, cheapest, winner, pendingDev, okDev, blockers, log, submit, raise, decide, openDev, decideDev, makeOrder, CARRIERS, isLater, paying, payPeople, isPayer, toPay, eta, waitingOn, isMine, norm, similar, usable, near, matchItem, nextCode, nextNum, toNum, parseTable, fmt };
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
