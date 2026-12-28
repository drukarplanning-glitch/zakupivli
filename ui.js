/* Інтерфейс: рядкові шаблони, один обробник подій, дії в ACT */
{
const C = Core, $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const D = () => Store.data;
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('zak2-' + k)) ?? d; } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem('zak2-' + k, JSON.stringify(v)); } catch (e) {} } };
let me = null;
const V = { tab: ls.get('tab', 'open'), q: '', proc: '', grp: '', sel: new Set(), sub: 'limits' };
const user = id => D().users[id] || { name: 'Невідома особа' }, I = () => user(me), admin = () => !!I().admin, buyer = () => !!I().buyer || admin(), nom = () => Zak.isNom(I(), D().users);
const pol = () => D().settings.policy, comp = () => D().settings.company || { id: 'company' }, cats = () => (D().settings.cats || { list: [] }).list;
const ctx = () => ({ policy: pol(), users: D().users, items: D().items, suppliers: D().suppliers, company: comp(), me });
const uah = n => C.fmt(n) + ' грн', cur = (n, c) => money2(n) + ' ' + CUR[c];
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
const when = t => new Date(t).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const plural = (n, a, b, c) => n + ' ' + (n % 100 > 10 && n % 100 < 20 ? c : n % 10 === 1 ? a : n % 10 > 1 && n % 10 < 5 ? b : c);
const opts = (l, v) => l.map(([k, t]) => `<option value="${esc(k)}"${String(k) === String(v ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');
const people = f => Object.values(D().users).filter(u => !u.off && (!f || f(u))).sort((a, b) => a.name.localeCompare(b.name, 'uk')).map(u => [u.id, u.name]);
const sups = () => Object.values(D().suppliers).sort((a, b) => a.name.localeCompare(b.name, 'uk')).map(s => [s.id, s.name]);
const F = (label, html, hint) => `<label class="f"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ''}</label>`;
const inp = (name, v, a = '') => `<input name="${name}" id="f-${name}" value="${esc(v)}" ${a}>`;
const fd = f => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3400); };
const nice = e => e.message || 'Щось пішло не так.', act = (n, a) => Store.act(n, a);
const go = h => { if (location.hash === '#' + h) render(); else location.hash = h; };

/* ---------- вікно ---------- */
function dlg(title, body, onok, okText, o = {}) {
  const d = $('#dlg'); d.className = o.wide ? 'wide' : '';
  d.innerHTML = `<form novalidate><button type="button" class="x" data-a="close" aria-label="Закрити">×</button><h2>${esc(title)}</h2><div class="stackf">${body}</div><p class="err" role="alert"></p><div class="acts">${okText ? `<button class="btn ${o.bad ? 'bad' : 'go'}">${esc(okText)}</button>` : ''}<button type="button" class="btn" data-a="close">${okText ? 'Скасувати' : 'Закрити'}</button>${o.extra || ''}</div></form>`;
  const f = d.firstChild;
  f.onsubmit = async e => { e.preventDefault(); const b = f.querySelector('.acts .btn'), er = f.querySelector('.err'); er.textContent = ''; b.disabled = true; try { await onok(fd(f), f); d.close(); render(); } catch (x) { er.textContent = nice(x); b.disabled = false; } };
  if (!d.open) d.showModal(); const a = f.querySelector('input:not([type=file]),select,textarea'); if (a) a.focus();
  return f;
}

/* ---------- спільні шматки ---------- */
function scale(sum, o = {}) {
  const ps = pol().procedures, k = ps.length, i = C.procIndex(pol(), sum), lo = i ? ps[i - 1].upTo : 0, hi = ps[i].upTo;
  const part = !sum ? 0 : hi == null ? Math.min(.92, .12 + Math.log10(sum / (lo || 1)) * .6) : Math.max(.02, (sum - lo) / (hi - lo));
  return `<div class="scale" style="--k:${k}"><div class="bar">${ps.map((p, j) => `<i class="${sum && j === i ? 'on' : sum && j < i ? 'p' : ''}"></i>`).join('')}${sum ? `<u style="left:${((i + part) / k * 100).toFixed(2)}%"></u>` : ''}</div>
  <ul>${ps.map((p, j) => `<li class="${sum && j === i ? 'on' : ''}"><b>${p.upTo == null ? 'понад ' + C.fmt(ps[j - 1] ? ps[j - 1].upTo : 0) : 'до ' + C.fmt(p.upTo)}</b><span>${esc(p.name)}</span></li>`).join('')}</ul></div>`;
}
function track(r) {
  const n = { draft: 0, returned: 0, approval: 0, rejected: 0, cancelled: 0, sourcing: 1, ordered: 2, done: 4 }[r.stage], o = D().orders[r.orderId], at = r.stage === 'ordered' && o && o.state === 'sent' ? 3 : n;
  const bad = ['returned', 'rejected', 'cancelled'].includes(r.stage) || C.pendingDev(r);
  return `<div class="track" aria-hidden="true">${[0, 1, 2, 3].map(i => `<i class="${i < at ? 'd' : i === at ? (bad ? 'x' : 'c') : ''}"></i>`).join('')}</div>`;
}
const groups = () => (D().settings.groups || { list: [] }).list, grpName = id => (groups().find(g => g.id === id) || {}).name || '';
const site = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const linkOf = l => l && l.link && site(l.link) ? `<a class="ext" href="${esc(l.link)}" target="_blank" rel="noopener noreferrer">${esc(site(l.link))}</a>` : '';
const where = r => { const w = C.waitingOn(r, D().orders, D().users); return { ...w, names: w.who.map(x => user(x).name).join(' або ') }; };
function sheet(route) {
  const c = C.curStep(route);
  return `<ol class="sheet">${route.map(s => { const st = { ok: ['', 'Погоджено'], no: ['no', 'Відхилено'], back: ['no', 'Повернуто'], skip: ['q', 'Ініціатор'], wait: ['q', s === c ? 'Очікуємо' : 'Далі'] }[s.state];
    return `<li class="${s.state === 'wait' ? 'w' : ''} ${s === c ? 'now1' : ''}"><b>${esc(s.by ? user(s.by).name : s.who.map(x => user(x).name).join(' або '))}</b><span class="stamp ${st[0]}">${st[1]}${s.at ? ' ' + dOnly(s.at).slice(0, 5) : ''}</span><small>${esc(s.title)}${s.forId ? ', за ' + esc(user(s.forId).name) : ''}${s.note ? '. «' + esc(s.note) + '»' : ''}</small></li>`; }).join('')}</ol>`;
}
const devName = t => t === 'count' ? 'Відступлення щодо кількості пропозицій' : 'Визначений постачальник';
const supName = id => (D().suppliers[id] || { name: 'Видалений постачальник' }).name;
function devCard(r, d) {
  return `<article class="dev"><div class="row" style="justify-content:space-between"><h3>${devName(d.type)}</h3><span class="stamp ${d.state === 'no' ? 'no' : d.state === 'wait' ? 'q' : ''}">${{ ok: 'Погоджено', no: 'Відхилено', wait: 'На погодженні' }[d.state]}</span></div>
  ${d.type === 'count' ? `<div class="diff"><div><b>${d.have} з ${d.need}</b>отримано пропозицій</div></div>` : `<div class="diff"><div><b>+${uah(d.diff)}</b>дорожче на ${C.fmt(d.pct)}%</div><div><b>${uah(d.sum)}</b>${esc(supName(d.supplierId))}, обрано</div><div><b>${uah(d.bestSum)}</b>${esc(supName(d.bestSupplierId))}, найнижча ціна</div></div>`}
  <p><b>${esc(d.reason)}.</b> ${esc(d.text)}</p><p class="m s" style="margin-top:6px">Ініціатор рішення: ${esc(user(d.by).name)}. Оформлено ${when(d.at)}, ${esc(user(d.createdBy).name)}.</p>${sheet(d.route)}</article>`;
}

/* ---------- реєстр ---------- */
function vRequests() {
  const all = Object.values(D().requests), mine = r => C.isMine(r, me, D().users, D().orders), open = r => !['done', 'rejected', 'cancelled'].includes(r.stage);
  const vis = r => r.stage !== 'draft' || r.initiator === me;
  const T = { mine: ['Чекають на мене', mine], own: ['Мої заявки', r => r.initiator === me], open: ['Усі в роботі', r => open(r) && vis(r)], closed: ['Завершені', r => !open(r)] };
  const n = all.filter(mine).length, q = V.q.toLowerCase();
  const list = all.filter(T[V.tab][1]).filter(r => !V.proc || (r.proc || C.procBySum(pol(), r.est)).id === V.proc).filter(r => !V.grp || (V.grp === '-' ? !grpName(r.group) : r.group === V.grp))
    .filter(r => !q || [r.num, r.title, user(r.initiator).name, r.dept, ...r.lines.map(l => l.name + ' ' + ((D().items[l.itemId] || {}).code || '')), ...r.offers.map(o => supName(o.supplierId)), grpName(r.group), ...payWords(D().orders[r.orderId])].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.urgent && open(b)) - (a.urgent && open(a)) || b.updated - a.updated);
  const by = buyer(), seen = new Set(list.map(r => r.id)); for (const id of V.sel) if (!by || !seen.has(id)) V.sel.delete(id);
  return `<div class="head"><h1>${n ? plural(n, 'заявка чекає', 'заявки чекають', 'заявок чекають') + ' на вас' : 'На вас нічого не чекає'}</h1><a class="btn go" href="#new">Нова заявка</a></div>
  <div class="tools"><div class="tabs">${Object.entries(T).map(([k, [t, f]]) => `<button data-a="tab" data-v="${k}" aria-pressed="${V.tab === k}">${t} <span class="n m">${all.filter(f).length}</span></button>`).join('')}</div>
  <select id="fproc" aria-label="Процедура">${opts([['', 'Усі процедури'], ...pol().procedures.map(p => [p.id, p.name])], V.proc)}</select>${groups().length || by ? `<select id="fgrp" aria-label="Група заявок">${opts([['', 'Усі групи'], ...groups().map(g => [g.id, g.name]), ...(groups().length ? [['-', 'Без групи']] : []), ...(by ? [['+', 'Налаштувати групи…']] : [])], V.grp)}</select>` : ''}<input type="search" id="q" placeholder="Номер, предмет, рахунок, ТТН" aria-label="Пошук" value="${esc(V.q)}"></div>
  ${V.sel.size ? VIEWS.bulkBar() : ''}${list.length ? `<table class="stack${by ? ' picks' : ''}"><thead><tr>${by ? `<th class="pk"><input type="checkbox" data-all aria-label="Вибрати всі" ${list.every(r => V.sel.has(r.id)) ? 'checked' : ''}></th>` : ''}<th>Заявка</th><th>Предмет закупівлі</th><th>Процедура</th><th class="r">Сума, грн</th><th>Де зараз</th><th class="r">Потрібно до</th></tr></thead><tbody>${list.map(r => { const w = where(r), late = r.needBy && r.needBy < today() && open(r);
    return `<tr class="go${V.sel.has(r.id) ? ' on' : ''}" data-go="r-${r.id}">${by ? `<td class="pk" data-l="Вибрати"><label><input type="checkbox" data-pick="${r.id}" aria-label="Вибрати ${esc(r.num)}" ${V.sel.has(r.id) ? 'checked' : ''}></label></td>` : ''}<td data-l="Заявка" class="n"><div>${esc(r.num)}<small>${dOnly(r.created)}</small></div></td><td data-l=""><a class="t" href="#r-${r.id}">${esc(r.title || 'Без назви')}</a>${r.urgent ? ' <span class="urg">терміново</span>' : ''}<small>${esc(user(r.initiator).name)}, ${plural(r.lines.length, 'позиція', 'позиції', 'позицій')}${grpName(r.group) ? `, <span class="gr">${esc(grpName(r.group))}</span>` : ''}</small></td>
    <td data-l="Процедура">${esc((r.proc || C.procBySum(pol(), r.est)).name)}</td><td data-l="Сума" class="r n">${C.fmt(r.est)}</td><td data-l="Де зараз"><div><span${C.pendingDev(r) ? ' class="red"' : ''}>${esc(w.text)}</span>${track(r)}<small>${w.of ? 'крок ' + w.n + ' з ' + w.of + ', ' : ''}${esc([w.names, w.sub && low1(w.sub)].filter(Boolean).join(', '))}</small></div></td><td data-l="Потрібно до" class="r n ${late ? 'red' : ''}">${r.needBy ? dOnly(r.needBy) : ''}</td></tr>`; }).join('')}</tbody></table>`
    : `<div class="none"><b>${V.q || V.proc ? 'За цим фільтром нічого немає' : V.tab === 'mine' ? 'Усе зроблено' : 'Тут поки порожньо'}</b>${V.q || V.proc ? 'Змініть пошук або процедуру.' : V.tab === 'mine' ? 'Коли хтось надішле заявку на погодження, вона зʼявиться тут.' : 'Створіть заявку, і вона зʼявиться в цьому списку.'}</div>`}`;
}

/* ---------- картка заявки ---------- */
function vRequest(id) {
  const r = D().requests[id]; if (!r) return gone('Заявку не знайдено', 'requests', 'До реєстру');
  const o = D().orders[r.orderId], proc = r.proc || C.procBySum(pol(), r.est);
  return `<a class="crumb" href="#requests">Усі заявки</a><div class="head" style="margin:0"><div><p class="m">${esc(r.num)} від ${dOnly(r.created)}${r.urgent ? ' <span class="urg">терміново</span>' : ''}</p><h1>${esc(r.title || 'Без назви')}</h1></div><div class="r"><p class="sum">${C.fmt(r.est)} <small>грн</small></p><p class="m">${r.stage === 'draft' ? 'орієнтовно' : 'погоджувана сума'}</p></div></div>
  ${scale(r.est)}${nowBand(r, o)}
  <div class="two"><div>
    ${o && ['sent', 'done'].includes(o.state) ? `<div class="money">${VIEWS.pay(o)}${VIEWS.ship(o)}</div>` : ''}<section class="sec"><h2>Позиції</h2><table class="stack"><thead><tr><th>Індекс</th><th>Найменування</th><th class="r">Кількість</th><th class="r">Орієнтовна ціна</th><th class="r">Сума, грн</th></tr></thead><tbody>${r.lines.map(l => { const it = D().items[l.itemId]; return `<tr><td data-l="Індекс" class="n">${it ? esc(it.code) : draftTag(r, l)}</td><td data-l="Назва"><div>${esc(l.name)}${linkOf(l) || linkOf(it) ? `<small>${linkOf(l) || linkOf(it)}</small>` : ''}</div></td><td data-l="Кількість" class="r n">${C.fmt(l.qty)} ${esc(l.unit)}</td><td data-l="Ціна" class="r n">${money2(l.price)}</td><td data-l="Сума" class="r n">${money2(l.qty * l.price)}</td></tr>`; }).join('')}</tbody></table></section>
    ${['sourcing', 'ordered', 'done'].includes(r.stage) || r.offers.length ? offersSec(r) : ''}
    ${r.devs.length ? `<section class="sec"><h2>Відступлення від процедури</h2>${r.devs.map(d => devCard(r, d)).join('')}</section>` : ''}
  </div><div>
    ${r.route.length ? `<section class="sec"><h2>Аркуш погодження</h2><p class="m s">Маршрут: ${esc(proc.name)}</p>${sheet(r.route)}</section>` : ''}
    <section class="sec"><h2>Учасники й дані</h2><dl class="facts">${[['Ініціатор', user(r.initiator).name + (r.dept ? ', ' + r.dept : '')], ['Менеджер', user(r.buyer).name], ['Отримує товар', user(r.receiver).name], ['Потрібно до', r.needBy ? dOnly(r.needBy) : ''], ['Для чого', r.purpose], ['Група', grpName(r.group)], ['Договір', r.contractNo ? '№ ' + r.contractNo + (r.contractDate ? ' від ' + dOnly(r.contractDate) : '') : ''], ['Протокол', r.protocolNo ? '№ ' + r.protocolNo : '']].filter(x => x[1]).map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}${o ? `<div><dt>Замовлення</dt><dd><a href="#o-${o.id}">${esc(o.num)}</a></dd></div>` : ''}${r.files.map(f => `<div><dt>Файл</dt><dd>${fileLink(f)}</dd></div>`).join('')}</dl>${buyer() && ['approval', 'sourcing'].includes(r.stage) ? `<button class="lk s" data-a="team" data-id="${r.id}">Змінити відповідальних</button> ` : ''}${buyer() ? `<button class="lk s" data-a="setgrp" data-id="${r.id}">${grpName(r.group) ? 'Змінити групу' : 'Додати в групу'}</button>` : ''}</section>
    <section class="sec"><div class="head"><h2>Історія</h2><button class="lk s" data-a="note" data-id="${r.id}">Додати коментар</button></div><ol class="hist">${r.log.slice().reverse().map(h => `<li>${esc(h.act)}${h.note ? `<br><span class="m">${esc(h.note)}</span>` : ''}<small>${when(h.t)}, ${esc(user(h.by).name)}</small></li>`).join('')}</ol></section>
  </div></div>`;
}
function nowBand(r, o) {
  const w = where(r), c = ctx(), b = (a, t, k = '', x = '') => `<button class="btn ${k}" data-a="${a}" data-id="${r.id}" ${x}>${t}</button>`;
  const canStop = (r.initiator === me || buyer()) && ['draft', 'returned', 'approval', 'sourcing'].includes(r.stage) ? `<button class="lk red" data-a="cancel" data-id="${r.id}">Скасувати заявку</button>` : '';
  const box = (cls, h, p, btn, more = '') => `<section class="now ${cls}"><div><h2>${h}</h2><p>${p}</p></div><div class="row">${btn}</div>${more}</section>`;
  if (w.step && C.actsFor(w.step, me, D().users)) {
    if (w.dev) return box('dev', 'Ваше рішення щодо відступлення', esc(devName(w.dev.type)) + '. ' + esc(w.dev.reason) + (w.dev.diff ? '. Різниця: <b>' + uah(w.dev.diff) + '</b>' : ''), b('devok', 'Погодити відступлення', 'go', `data-d="${w.dev.id}"`) + b('devno', 'Відхилити', 'bad', `data-d="${w.dev.id}"`));
    return box('', 'Ваше рішення: ' + esc(w.text), 'Крок ' + w.n + ' з ' + w.of + '. ' + (r.purpose ? esc(r.purpose) : 'Ініціатор не залишив пояснення.'), b('ok', 'Погодити', 'go') + b('back', 'Повернути') + b('no', 'Відхилити', 'bad'));
  }
  if (r.stage === 'approval') return box('idle', 'На погодженні: ' + esc(w.names), esc(w.text) + ', крок ' + w.n + ' з ' + w.of, canStop);
  if (w.dev) return box('idle', 'Відступлення погоджує ' + esc(w.names), 'Замовлення можна створити після рішення.', canStop);
  if (r.stage === 'draft' || r.stage === 'returned') { const s = r.route.find(x => x.state === 'back'); return box(r.stage === 'returned' ? 'dev' : 'idle', r.stage === 'draft' ? 'Чернетка' : 'Заявку повернули на доопрацювання', s ? esc(user(s.by).name) + ': «' + esc(s.note) + '»' : 'Заявку ще не подано на погодження.', r.initiator === me ? `<a class="btn go" href="#edit-${r.id}">Редагувати й подати</a>` + canStop : 'Чекаємо на ' + esc(user(r.initiator).name)); }
  if (r.stage === 'rejected') { const s = r.route.find(x => x.state === 'no'); return box('dev', 'Заявку відхилено', s ? esc(user(s.by).name) + ': «' + esc(s.note) + '»' : '', `<button class="btn" data-a="copy" data-id="${r.id}">Створити копію</button>`); }
  if (r.stage === 'cancelled') return box('idle', 'Заявку скасовано', 'Її збережено в історії.', `<button class="btn" data-a="copy" data-id="${r.id}">Створити копію</button>`);
  if (r.stage === 'ordered' || r.stage === 'done') return box(r.stage === 'done' ? 'idle' : '', r.stage === 'done' ? 'Товар отримано, заявку закрито' : esc(w.text) + (w.sub ? ', ' + esc(low1(w.sub)) : ''), o ? 'Замовлення ' + esc(o.num) + ', ' + esc(o.supplier.name) + ', ' + cur(o.sum, o.cur) + (w.names ? '. Зараз діє ' + esc(w.names) : '') : '', o ? `<a class="btn ${r.stage === 'done' ? '' : 'go'}" href="#o-${o.id}">Відкрити замовлення</a>` : '');
  const bl = C.blockers(r, pol()), can = buyer();
  const t = {
    count: x => [`Отримано ${x.have} з ${plural(x.need, 'обовʼязкової пропозиції', 'обовʼязкових пропозицій', 'обовʼязкових пропозицій')}`, b('offer', 'Додати пропозицію', 'sm go') + (x.have ? b('dev', 'Відступлення', 'sm bad', 'data-t="count"') : '')],
    winner: () => [r.offers.length ? 'Оберіть постачальника в порівнянні пропозицій' : 'Постачальника ще не обрано', ''],
    supplier: () => ['Обрано не найнижчу ціну, потрібне погодження', b('dev', 'Визначений постачальник', 'sm bad', 'data-t="supplier"')],
    raise: x => [`Пропозиція на ${uah(x.sum)} виходить за межі погодженої процедури. Тепер потрібно: ${esc(x.to.name)}`, b('raise', 'Погодити повторно', 'sm bad')],
    index: x => { const d = r.lines.filter(l => !l.itemId), w = d.filter(l => l.draft); return [w.length ? `Чекають затвердження індексу: ${plural(w.length, 'позиція', 'позиції', 'позицій')}` : `Без індексу: ${plural(x.n, 'позиція', 'позиції', 'позицій')}`, w.length < d.length ? b('mkdrafts', 'Подати на затвердження', 'sm') : nom() ? b('review', 'Перевірити індекс', 'sm', `data-i="${w[0].draft}"`) : '']; },
    protocol: () => ['Внесіть протокол тендера', b('papers', 'Внести', 'sm')], contract: () => ['Внесіть номер договору', b('papers', 'Внести', 'sm')]
  };
  if (!bl.length) return box('', 'Усе готово до замовлення', esc(supName(C.winner(r).supplierId)) + ', ' + uah(C.offerUah(r, C.winner(r))), can ? b('order', 'Створити замовлення', 'go') : 'Замовлення створить ' + esc(user(r.buyer).name));
  return box(can ? '' : 'idle', can ? 'До замовлення залишилось' : 'Закупівлю веде ' + esc(user(r.buyer).name), esc(r.proc.name), canStop, `<ul class="todo">${bl.map(x => { const [a, z] = t[x.k](x); return `<li><span>${a}</span>${can || (x.k === 'index' && nom()) || (x.k === 'supplier' && r.initiator === me) ? z : ''}</li>`; }).join('')}</ul>`);
}
function offersSec(r) {
  const best = C.cheapest(r), ed = buyer() && r.stage === 'sourcing' && !C.pendingDev(r), os = r.offers;
  const top = `<div class="head"><h2>Комерційні пропозиції</h2><div class="row">${ed && os.length ? `<button class="btn sm" data-a="offer" data-id="${r.id}">Додати пропозицію</button>` : ''}${ed && os.length > 1 ? `<button class="btn sm bad" data-a="dev" data-t="supplier" data-id="${r.id}">Визначений постачальник</button>` : ''}</div></div>`;
  if (!os.length) return `<section class="sec">${top}<p class="m">Пропозицій ще немає. Потрібно щонайменше ${r.proc ? r.proc.minOffers : 1}.</p></section>`;
  const low = l => Math.min(...os.filter(o => +o.prices[l.id] > 0).map(o => o.prices[l.id] * (o.cur === 'UAH' ? 1 : o.rate)));
  const line = (t, f) => `<tr><td class="m">${t}</td>${os.map(o => `<td class="r ${o.id === r.winner ? 'win' : ''}">${f(o)}</td>`).join('')}</tr>`;
  return `<section class="sec">${top}<div class="scroll"><table class="cmp"><thead><tr><th>Ціна за одиницю</th>${os.map(o => `<th class="r ${o.id === r.winner ? 'win' : ''}"><strong>${esc(supName(o.supplierId))}</strong>${dOnly(o.date)}, ${o.vat ? 'з ПДВ' : 'без ПДВ'}</th>`).join('')}</tr></thead><tbody>
  ${r.lines.map(l => `<tr><td>${esc(l.name)}<small>${C.fmt(l.qty)} ${esc(l.unit)}</small></td>${os.map(o => { const p = +o.prices[l.id], u = p * (o.cur === 'UAH' ? 1 : o.rate); return `<td class="r n ${o.id === r.winner ? 'win' : ''}">${p > 0 ? `<span class="${os.length > 1 && u <= low(l) + .001 ? 'low' : ''}">${cur(p, o.cur)}</span>` : '<span class="red">немає ціни</span>'}</td>`; }).join('')}</tr>`).join('')}
  <tr class="tot"><td><b>Разом</b></td>${os.map(o => `<td class="r n ${o.id === r.winner ? 'win' : ''}"><b class="${best && o.id === best.id ? 'low' : ''}">${uah(C.offerUah(r, o))}</b>${o.cur !== 'UAH' ? `<small>${cur(C.offerSum(r, o), o.cur)}, курс ${C.fmt(o.rate)}</small>` : ''}${best && o.id !== best.id && C.offerFull(r, o) ? `<small>+${uah(C.offerUah(r, o) - C.offerUah(r, best))}</small>` : ''}</td>`).join('')}</tr>
  ${[['Оплата', 'pay'], ['Термін', 'term'], ['Доставка', 'delivery']].map(([t, k]) => os.some(o => o[k]) ? line(t, o => esc(o[k])) : '').join('')}
  ${os.some(o => o.file) ? line('Документ', o => o.file ? fileLink(o.file) : '') : ''}
  <tr><td></td>${os.map(o => `<td class="r ${o.id === r.winner ? 'win' : ''}">${o.id === r.winner ? '<span class="stamp">Обрано</span>' : ed && C.offerFull(r, o) ? `<button class="btn sm" data-a="pick" data-id="${r.id}" data-o="${o.id}">Обрати</button>` : ''}${ed ? `<br><button class="lk s" data-a="offer" data-id="${r.id}" data-o="${o.id}">Змінити</button>` : ''}</td>`).join('')}</tr></tbody></table></div></section>`;
}
const low1 = s => s[0].toLowerCase() + s.slice(1);
/* за номером рахунка, ТТН чи накладної заявку теж можна знайти */
const payWords = o => o ? [o.num, ...(o.bills || []).map(b => b.no), ...(o.ships || []).map(s => s.ttn + ' ' + s.carrier), (o.waybill || {}).no || ''] : [];
const draftTag = (r, l) => { const d = D().items[l.draft]; return d ? `${esc(d.code)}<br><span class="tag new">на затвердженні</span>${nom() ? `<br><button class="lk s" data-a="review" data-i="${d.id}">Перевірити</button>` : ''}` : '<span class="tag new">новий</span>'; };
const fileLink = f => f.path ? `<button class="lk" data-a="file" data-p="${esc(f.path)}" data-n="${esc(f.name)}">${esc(f.name)}</button>` : esc(f.name);
const gone = (t, h, l) => `<div class="none"><b>${t}</b><a href="#${h}">${l}</a></div>`;

/* ---------- нова заявка ---------- */
let N = null;
const blank = () => ({ id: null, title: '', purpose: '', needBy: '', urgent: false, buyer: pol().defaultBuyer || '', receiver: me, lines: [], mode: 'catalog', doc: null, q: '' });
const keepN = () => ls.set('draft', N && { ...N, busy: '' });
function lineRow(l) {
  const it = D().items[l.itemId], near = l.sug ? l.sug.map(i => D().items[i]).filter(Boolean) : [];
  return `<tr data-l="${l.id}"><td data-l="Індекс">${l.doc ? `<select data-k="itemId" aria-label="Індекс">${opts([...(l.kind === 'maybe' ? [['?', 'Оберіть індекс']] : []), ...near.map(i => [i.id, i.code + ' ' + i.name]), ['', 'Новий індекс']], l.kind === 'maybe' ? '?' : l.itemId || '')}</select><span class="tag ${it ? 'ok' : 'new'}">${it ? 'є в системі' : l.kind === 'maybe' ? 'є схожий, оберіть' : 'немає в системі'}</span>` : it ? `<span class="n">${esc(it.code)}</span>` : '<span class="tag new">новий</span>'}
  ${!it && l.kind !== 'maybe' ? `<select data-k="cat" aria-label="Група індексу" style="margin-top:5px">${opts(cats().map(c => [c.code, c.name]), l.cat)}</select>` : ''}</td>
  <td data-l="Назва">${it && !l.doc ? esc(l.name) : `<input data-k="name" value="${esc(l.name)}" aria-label="Назва">`}${it && !l.doc && !l.link ? (linkOf(it) ? `<small>${linkOf(it)}</small>` : '') : `<input class="lnk" data-k="link" type="url" value="${esc(l.link || '')}" placeholder="Посилання на товар" aria-label="Посилання на товар">`}</td><td data-l="Кількість"><input class="num" data-k="qty" inputmode="decimal" value="${l.qty || ''}" aria-label="Кількість"></td><td data-l="Од."><input class="un" data-k="unit" value="${esc(l.unit)}" aria-label="Одиниця"></td>
  <td data-l="Ціна, грн"><input class="num" data-k="price" inputmode="decimal" value="${l.price || ''}" aria-label="Орієнтовна ціна"></td><td data-l="Сума" class="r n" data-sum>${money2(l.qty * l.price)}</td><td data-l=""><button class="x" data-a="rmline" data-l="${l.id}" aria-label="Прибрати позицію">×</button></td></tr>`;
}
function hits() {
  const q = N.q.trim().toLowerCase(), have = new Set(N.lines.map(l => l.itemId));
  const l = Object.values(D().items).filter(i => C.usable(i) && !['GP', 'ГП'].includes(i.cat) && !have.has(i.id) && (!q || (i.code + ' ' + i.name + ' ' + (i.aliases || []).join(' ')).toLowerCase().includes(q))).sort((a, b) => a.code.localeCompare(b.code)).slice(0, 40);
  return l.map(i => `<button type="button" data-a="additem" data-i="${i.id}"><span class="n">${esc(i.code)}</span><span>${esc(i.name)}</span><span class="n m">${money2(i.price)} / ${esc(i.unit)}</span></button>`).join('') || `<p class="m" style="padding:14px">Такого індексу немає. Перейдіть на вкладку «Нова позиція».</p>`;
}
function routeOf(sum) {
  const p = C.procBySum(pol(), sum); let who;
  try { who = C.buildRoute(p.route, { initiator: N.id ? D().requests[N.id].initiator : me }, D().users, true).map(s => `<li><b>${esc(s.who.map(x => user(x).name).join(' або '))}</b>${s.state === 'skip' ? '<span class="stamp q">Ініціатор</span>' : ''}<small>${esc(s.title)}</small></li>`).join(''); } catch (e) { who = `<li class="red">${esc(e.message)}</li>`; }
  return `<h2>${esc(p.name)}</h2><p class="m">${[p.minOffers > 1 ? 'щонайменше ' + p.minOffers + ' пропозиції' : 'достатньо однієї пропозиції', p.contract ? 'з договором' : 'договір не обовʼязковий', p.tender ? 'з протоколом тендера' : ''].filter(Boolean).join(', ')}</p><h3 style="margin-top:16px">Погоджуватимуть</h3><ol class="sheet">${who}</ol>`;
}
function vNew() {
  const s = C.estimate(N.lines), d = N.doc;
  const tool = {
    catalog: () => `${F('Знайти індекс', `<input id="nq" type="search" value="${esc(N.q)}" placeholder="Код або назва" autocomplete="off">`)}<div class="hits" id="hits">${hits()}</div>`,
    fresh: () => `<form id="nl" class="stackf" novalidate><div class="g2">${F('Назва', inp('name', '', 'autocomplete="off"'))}${F('Група індексу', `<select name="cat" id="f-cat">${opts(cats().map(c => [c.code, c.name]))}</select>`)}</div><div class="g2">${F('Кількість', inp('qty', '', 'inputmode="decimal"'))}${F('Одиниця', inp('unit', 'шт'))}${F('Орієнтовна ціна, грн', inp('price', '', 'inputmode="decimal"'))}</div>${F('Посилання на товар', inp('link', '', 'type="url" placeholder="https://" autocomplete="off"'), 'Якщо знаєте, де це продається. Менеджеру буде простіше знайти саме те')}<p id="simil"></p><button class="btn">Додати позицію</button></form>`,
    doc: () => `${d ? `<div class="row" style="justify-content:space-between"><p><b>${esc(d.file ? d.file.name : 'Вставлені рядки')}</b><br><span class="m">${plural(N.lines.filter(l => l.doc && l.itemId).length, 'позиція', 'позиції', 'позицій')} є в системі, ${plural(N.lines.filter(l => l.doc && !l.itemId && l.kind !== 'maybe').length, 'нова', 'нові', 'нових')}${N.lines.some(l => l.kind === 'maybe') ? ', ' + N.lines.filter(l => l.kind === 'maybe').length + ' на перевірку' : ''}${d.grossed ? '. Ціни перераховано з ПДВ' : ''}${d.local ? (d.total && d.total.ok ? '. Сума збігається з документом: ' + cur(d.total.n, d.cur) : d.total ? '' : '. Підсумку в документі не знайдено, перевірте рядки') : ''}</span>${d.total && !d.total.ok ? `<br><b class="red">У документі разом ${cur(d.total.n, d.cur)}, а в рядках ${cur(d.total.got, d.cur)}. Перевірте позиції.</b>` : ''}</span></p><button class="btn sm" data-a="dropdoc">Інший документ</button></div>
      <div class="g2" style="margin-top:14px">${F('Постачальник', `<select id="docsup">${opts([['', d.sup.name ? 'Новий: ' + d.sup.name : 'Не визначено'], ...sups()], d.supplierId)}</select>`, 'Документ стане першою пропозицією в заявці')}${F('Валюта', `<select id="doccur">${opts([['UAH', 'Гривня'], ['USD', 'Долар'], ['EUR', 'Євро']], d.cur)}</select>`)}${d.cur !== 'UAH' ? F('Курс', `<input id="docrate" inputmode="decimal" value="${d.rate}">`) : ''}</div>`
      : `<label class="drop"><b>Перетягніть рахунок або комерційну пропозицію</b><br><span class="m">чи натисніть, щоб вибрати: PDF, фото або Excel</span><input type="file" id="docfile" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv"></label><details style="margin-top:12px"><summary>Вставити рядки з Excel</summary><textarea id="paste" style="margin:10px 0" placeholder="Назва, одиниця, кількість, ціна"></textarea><button class="btn sm" data-a="paste">Розібрати рядки</button></details>`}<p id="docst" class="${N.bad ? 'red' : 'm'}" role="status" style="margin-top:10px">${esc(N.busy || '')}</p>`
  }[N.mode]();
  return `<a class="crumb" href="#${N.id ? 'r-' + N.id : 'requests'}">${N.id ? 'До заявки' : 'Усі заявки'}</a><div class="head"><h1>${N.id ? 'Заявка ' + esc(D().requests[N.id].num) : 'Нова заявка'}</h1><p class="sum" id="nsum">${C.fmt(s)} <small>грн</small></p></div><div id="nscale">${scale(s)}</div>
  <div class="two"><div>
  <section class="sec stackf">${F('Що закуповуємо', `<input data-n="title" id="n-title" value="${esc(N.title)}" placeholder="Коротко, щоб упізнати в реєстрі">`)}${F('Для чого', `<textarea data-n="purpose" id="n-purpose" placeholder="Це прочитають усі, хто погоджує">${esc(N.purpose)}</textarea>`)}</section>
  <section class="sec"><h2>Позиції</h2><div class="modes" role="group" aria-label="Спосіб додавання">${[['catalog', 'З наявних індексів'], ['fresh', 'Нова позиція'], ['doc', 'З рахунку або КП']].map(([k, t]) => `<button data-a="mode" data-v="${k}" aria-pressed="${N.mode === k}">${t}</button>`).join('')}</div><div class="tool">${tool}</div>
  ${N.lines.length ? `<table class="stack edit"><thead><tr><th style="width:23%">Індекс</th><th>Найменування</th><th>К-сть</th><th>Од.</th><th>Ціна, грн</th><th class="r">Сума</th><th></th></tr></thead><tbody id="nlines">${N.lines.map(lineRow).join('')}</tbody></table>` : '<p class="none" style="padding:22px 0">Додайте першу позицію, і сума визначить процедуру.</p>'}</section>
  </div><aside class="stick"><section class="sec" id="nroute">${routeOf(s)}</section>
  <section class="sec stackf">${F('Потрібно до', `<input type="date" data-n="needBy" id="n-needBy" value="${esc(N.needBy)}">`)}${F('Менеджер із закупівель', `<select data-n="buyer" id="n-buyer">${opts([['', 'Оберіть'], ...people(u => u.buyer)], N.buyer)}</select>`)}${F('Хто отримує товар', `<select data-n="receiver" id="n-receiver">${opts(people(), N.receiver)}</select>`)}<label class="ck"><input type="checkbox" data-n="urgent" id="n-urgent" ${N.urgent ? 'checked' : ''}> Терміново</label></section>
  <p class="err" id="nerr" role="alert"></p><div class="row"><button class="btn go" data-a="send">Подати на погодження</button><button class="btn" data-a="draft">Зберегти чернетку</button></div></aside></div>`;
}
function totals() {
  const s = C.estimate(N.lines); $('#nsum').innerHTML = C.fmt(s) + ' <small>грн</small>'; $('#nscale').innerHTML = scale(s); $('#nroute').innerHTML = routeOf(s);
  for (const l of N.lines) { const c = $(`tr[data-l="${l.id}"] [data-sum]`); if (c) c.textContent = money2(l.qty * l.price); } keepN();
}
const suggest = l => Object.values(D().items).filter(i => !i.off).map(i => [i.id, C.similar(l.name, i.name)]).filter(x => x[1] > .15).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]);
const guessCat = n => { const s = suggest({ name: n })[0]; return s && C.similar(n, D().items[s].name) > .25 ? D().items[s].cat : (cats()[0] || {}).code; };
async function takeDoc(file, text) {
  const say = t => { N.busy = t; N.bad = false; const e = $('#docst'); if (e) { e.textContent = t; e.className = 'm'; } };
  say('Читаємо документ.');
  try {
    const d = await recognize(file, text, say), kept = file ? await keepFile(file) : null;
    const rate = d.currency === 'UAH' ? 1 : +pol().rates[d.currency] || 1, sup = Object.values(D().suppliers).find(s => d.supplier.edrpou && s.edrpou === d.supplier.edrpou) || Object.values(D().suppliers).find(s => d.supplier.name && C.norm(s.name) === C.norm(d.supplier.name));
    N.lines = N.lines.filter(l => !l.doc).concat(d.lines.map(x => { const m = C.matchItem(x, D().items), l = { id: C.uid('l'), doc: true, src: x, itemId: m.kind === 'sure' ? m.item.id : null, kind: m.kind, name: x.name, unit: x.unit, qty: x.qty, price: C.r2(x.price * rate), orig: x.price }; l.sug = [...new Set([...(m.item ? [m.item.id] : []), ...suggest(x)])]; if (!l.itemId) l.cat = guessCat(x.name); return l; }));
    N.doc = { file: kept, sup: d.supplier, supplierId: sup ? sup.id : '', cur: d.currency, rate, vat: d.vat ?? true, no: d.docNo, date: d.date, pay: d.pay || '', delivery: d.delivery || '', term: d.term || '', grossed: d.grossed, local: d.local, total: d.total };
    if (!N.title) N.title = d.lines[0].name.slice(0, 70) + (d.lines.length > 1 ? ' та ще ' + (d.lines.length - 1) : '');
    N.busy = ''; keepN(); if (page().v === 'new' || page().v === 'edit') render();
  } catch (e) { N.busy = nice(e); N.bad = true; const s = $('#docst'); if (s) { s.textContent = N.busy; s.className = 'red'; } }
}
async function saveNew(send) {
  const err = $('#nerr'), btns = $$('[data-a=send],[data-a=draft]'); err.textContent = ''; btns.forEach(b => b.disabled = true);
  try {
    if (!N.title) throw Error('Вкажіть, що закуповуємо.');
    const q = N.lines.find(l => l.kind === 'maybe'); if (q) throw Error('Оберіть індекс або «Новий індекс»: ' + q.name + '.');
    const d = N.doc, out = await act('saveRequest', {
      id: N.id, title: N.title, purpose: N.purpose, needBy: N.needBy, urgent: N.urgent, buyer: N.buyer, receiver: N.receiver, send,
      lines: N.lines.map(l => ({ id: l.id, itemId: l.itemId || null, doc: !!l.doc, name: l.name, unit: l.unit, qty: +l.qty || 0, price: +l.price || 0, cat: l.cat || '', link: l.link || '', src: l.src ? l.src.name : '' })),
      doc: d ? { supplierId: d.supplierId, sup: d.sup, cur: d.cur, rate: d.rate, vat: d.vat, no: d.no, date: d.date, pay: d.pay, delivery: d.delivery, term: d.term, file: d.file } : null });
    N = null; ls.set('draft', null); toast(send ? out.num + ' подано на погодження' : 'Чернетку ' + out.num + ' збережено'); go('r-' + out.id);
  } catch (e) { err.textContent = nice(e); btns.forEach(b => b.disabled = false); }
}

/* ---------- інші розділи ---------- */
function vDevs() {
  const l = Object.values(D().requests).flatMap(r => r.devs.map(d => ({ r, d }))).sort((a, b) => b.d.at - a.d.at), over = l.filter(x => x.d.type === 'supplier' && x.d.state === 'ok').reduce((s, x) => s + x.d.diff, 0);
  return `<div class="head"><div><h1>Відступлення від процедури</h1><p class="m" style="margin-top:6px">${l.length ? plural(l.length, 'рішення', 'рішення', 'рішень') + ' у журналі. Доплата за визначених постачальників: ' + uah(over) : ''}</p></div></div>${l.length ? `<table class="stack"><thead><tr><th>Дата</th><th>Вид</th><th>Заявка</th><th>Причина й обґрунтування</th><th>Ініціював</th><th class="r">Різниця</th><th class="r">Рішення</th></tr></thead><tbody>${l.map(({ r, d }) => `<tr class="go" data-go="r-${r.id}"><td data-l="Дата" class="n">${dOnly(d.at)}</td><td data-l="Вид">${d.type === 'count' ? 'Кількість пропозицій: ' + d.have + ' з ' + d.need : 'Визначений постачальник: ' + esc(supName(d.supplierId))}</td><td data-l="Заявка"><div><a class="t" href="#r-${r.id}">${esc(r.title)}</a><small>${esc(r.num)}</small></div></td><td data-l="Причина"><div>${esc(d.reason)}<small>${esc(d.text)}</small></div></td><td data-l="Ініціював">${esc(user(d.by).name)}</td><td data-l="Різниця" class="r n">${d.diff ? '+' + uah(d.diff) : ''}</td><td data-l="Рішення" class="r"><span class="stamp ${d.state === 'no' ? 'no' : d.state === 'wait' ? 'q' : ''}">${{ ok: 'Погоджено', no: 'Відхилено', wait: 'Крок ' + (d.route.indexOf(C.curStep(d.route)) + 1) + ' з ' + d.route.length }[d.state]}</span></td></tr>`).join('')}</tbody></table>` : '<div class="none"><b>Відступлень не було</b>Менеджер оформлює їх у картці заявки на етапі збору пропозицій.</div>'}`;
}
const OST = { new: 'Не надіслано', sent: 'Надіслано', done: 'Отримано', cancelled: 'Скасовано' };
function vOrders() {
  const all = Object.values(D().orders).sort((a, b) => b.date - a.date), T = { all: ['Усі', () => true], pay: ['До сплати', o => C.paying(o).due], road: ['В дорозі', o => o.state === 'sent' && (o.ships || []).length] }, tab = T[V.otab] ? V.otab : 'all', l = all.filter(T[tab][1]);
  const debt = {}; if (tab === 'pay') for (const o of l) debt[o.cur] = C.r2((debt[o.cur] || 0) + C.paying(o).rest);
  return `<div class="head"><div><h1>Замовлення постачальникам</h1>${l.length && tab === 'pay' ? `<p class="m" style="margin-top:6px">Лишилося сплатити: ${Object.entries(debt).map(([c, s]) => cur(s, c)).join(', ')}</p>` : ''}</div></div>${all.length ? `<div class="tools"><div class="tabs">${Object.entries(T).map(([k, [t, f]]) => `<button data-a="otab" data-v="${k}" aria-pressed="${tab === k}">${t} <span class="n m">${all.filter(f).length}</span></button>`).join('')}</div></div>` : ''}${l.length ? `<table class="stack"><thead><tr><th>Номер</th><th>Постачальник</th><th>Заявка</th><th class="r">Сума</th><th>Оплата</th><th>Доставка</th></tr></thead><tbody>${l.map(o => { const p = C.paying(o), s = (o.ships || []).at(-1), on = ['sent', 'done'].includes(o.state); return `<tr class="go" data-go="o-${o.id}"><td data-l="Номер" class="n"><div><a class="t" href="#o-${o.id}">${esc(o.num)}</a><small>${dOnly(o.date)}</small></div></td><td data-l="Постачальник">${esc(o.supplier.name)}</td><td data-l="Заявка"><div>${esc((D().requests[o.requestId] || {}).title)}<small>${esc(o.requestNum)}</small></div></td><td data-l="Сума" class="r n">${cur(o.sum, o.cur)}</td><td data-l="Оплата">${on ? `<div>${p.text}${p.rest && p.rest < o.sum ? `<small>лишилося ${cur(p.rest, o.cur)}</small>` : ''}</div>` : ''}</td><td data-l="Доставка"><div>${o.state === 'sent' ? (s ? 'В дорозі' : 'Очікуємо') : OST[o.state]}${s ? `<small>${esc([s.carrier, s.ttn].filter(Boolean).join(', '))}</small>` : ''}${o.state === 'sent' && C.eta(o) ? `<small class="${C.eta(o) < today() ? 'red' : ''}">до ${dOnly(C.eta(o))}</small>` : ''}</div></td></tr>`; }).join('')}</tbody></table>` : all.length ? '<div class="none"><b>Тут порожньо</b>У цьому списку зараз немає замовлень.</div>' : '<div class="none"><b>Замовлень ще немає</b>Замовлення створюють із погодженої заявки, коли обрано постачальника.</div>'}`;
}
function vOrder(id) {
  const o = D().orders[id]; if (!o) return gone('Замовлення не знайдено', 'orders', 'До замовлень');
  const v = orderView(o, comp()), b = (a, t, k = '') => `<button class="btn ${k}" data-a="${a}" data-id="${o.id}">${t}</button>`, r = D().requests[o.requestId] || {};
  const miss = [['pay', 'умови оплати'], ['term', 'термін'], ['terms', 'умови постачання'], ['address', 'адресу доставки']].filter(x => !o[x[0]]).map(x => x[1]).join(', ');
  return `<a class="crumb noprint" href="#orders">Усі замовлення</a><div class="two ord"><article class="paper"><h2>${esc(v.title)}</h2><p>${esc(v.date + '. ' + v.ref)}</p>
  <div class="par"><div><h3>Постачальник</h3>${v.supplier.map(x => `<p>${esc(x)}</p>`).join('')}</div><div><h3>Покупець</h3>${v.buyer.map(x => `<p>${esc(x)}</p>`).join('') || `<p class="m">Реквізити вашої компанії ще не внесено.</p>${admin() ? '<a class="noprint" href="#policy" data-a="tocomp">Внести реквізити</a>' : ''}`}</div></div>
  <div class="scroll"><table class="s"><thead><tr><th>№</th><th>Індекс</th><th>Найменування</th><th>Од.</th><th class="r">К-сть</th><th class="r">Ціна</th><th class="r">Сума</th></tr></thead><tbody>${o.lines.map((l, i) => `<tr><td>${i + 1}</td><td class="n">${esc(l.code)}</td><td>${esc(l.name)}</td><td>${esc(l.unit)}</td><td class="r n">${C.fmt(l.qty)}</td><td class="r n">${money2(l.price)}</td><td class="r n">${money2(l.qty * l.price)}</td></tr>`).join('')}</tbody></table></div>
  <div class="tot">${v.vat ? `<div><span>У тому числі ПДВ 20%</span><span class="n">${v.vat} ${CUR[o.cur]}</span></div>` : '<div><span>Без ПДВ</span></div>'}<div><span>Разом</span><span class="n">${cur(o.sum, o.cur)}</span></div></div>${v.words ? `<p style="margin-top:8px">${esc(v.words)}</p>` : ''}
  <dl class="facts" style="margin-top:22px">${v.terms.map(([a, z]) => `<div style="grid-template-columns:190px minmax(0,1fr)"><dt>${a}</dt><dd>${esc(z)}</dd></div>`).join('')}</dl><div class="sign"><div><b>Від покупця</b><br>${esc([comp().signerPost, comp().signer].filter(Boolean).join(' '))}<br><br><p>підпис, дата</p></div><div><b>Від постачальника</b><br><br><br><p>підпис, дата</p></div></div></article>
  <aside class="stick noprint"><h2>${OST[o.state]}</h2><p class="m">${{ new: 'Перевірте бланк і надішліть постачальнику.', sent: 'Постачальник має бланк замовлення.', done: 'Замовлення закрито.', cancelled: 'Замовлення скасовано.' }[o.state]}</p>${o.state === 'new' && miss ? `<p class="red" style="margin-top:8px">Не вказано: ${miss}. Натисніть «Змінити умови».</p>` : ''}
  ${['sent', 'done'].includes(o.state) ? VIEWS.pay(o) + VIEWS.ship(o) : ''}<div class="stackf" style="display:grid;margin:16px 0 26px">${b('pdf', 'Зберегти PDF')}${b('print', 'Друкувати')}${buyer() && o.state !== 'cancelled' ? b('mail', o.state === 'new' ? 'Надіслати постачальнику' : 'Надіслати ще раз', o.state === 'new' ? 'go' : '') : ''}${buyer() && o.state === 'new' ? b('oedit', 'Змінити умови') : ''}${['sent', 'done'].includes(o.state) ? b('claim', 'Оформити рекламацію') : ''}${buyer() && ['new', 'sent'].includes(o.state) ? `<button class="lk red" data-a="ocancel" data-id="${o.id}">Скасувати замовлення</button>` : ''}</div>
  ${VIEWS.orderMore(o)}<h2 style="margin:26px 0 8px">Історія</h2><ol class="hist">${o.log.slice().reverse().map(h => `<li>${esc(h.act)}${h.note ? '<br><span class="m">' + esc(h.note) + '</span>' : ''}<small>${when(h.t)}, ${esc(user(h.by).name)}</small></li>`).join('')}</ol></aside></div>`;
}
const vSups = () => { const n = Object.keys(D().suppliers).length; return `<div class="head"><h1>Постачальники</h1>${buyer() ? '<div class="row"><button class="btn" data-a="supimport">Завантажити з Excel</button><button class="btn go" data-a="sup">Новий постачальник</button></div>' : ''}</div>${n > 8 ? `<div class="filters"><input type="search" id="sq" placeholder="Назва, товар, контакт" aria-label="Пошук постачальника" value="${esc(V.sq || '')}"></div>` : ''}<table class="stack"><thead><tr><th>Назва</th><th>Що постачає</th><th>Контакти</th><th class="r">Замовлень</th><th class="r">На суму, грн</th><th></th></tr></thead><tbody id="srows">${supRows()}</tbody></table>`; };
const supRows = () => { const os = Object.values(D().orders).filter(o => o.state !== 'cancelled'), q = (V.sq || '').toLowerCase().trim(), l = sups().filter(([id]) => { const s = D().suppliers[id]; return !q || [s.name, s.goods, s.contact, s.phone, s.email, s.edrpou, s.note, s.terms, s.address, s.site].join(' ').toLowerCase().includes(q); });
  return l.map(([id]) => { const s = D().suppliers[id], my = os.filter(o => o.supplierId === id), more = [['Умови', s.terms], ['Примітка', s.note], ['Адреса', s.address], ['Сайт', s.site]].filter(x => x[1]);
    return `<tr><td data-l="Назва"><div><b>${esc(s.name)}</b><small>${[s.edrpou, s.vat ? 'Платник ПДВ' : s.vat === false ? 'Без ПДВ' : ''].filter(Boolean).map(esc).join(', ')}${s.fresh ? ' <span class="red">Новий, перевірте реквізити</span>' : ''}</small></div></td><td data-l="Що постачає"><div class="supg">${esc(s.goods)}${more.length ? `<details><summary>Умови й примітки</summary>${more.map(([k, v]) => `<p><span class="m">${k}:</span> ${esc(v)}</p>`).join('')}</details>` : ''}</div></td><td data-l="Контакти"><div>${esc([s.contact, s.phone].filter(Boolean).join(', '))}<small>${esc(s.email)}</small></div></td><td data-l="Замовлень" class="r n">${my.length || ''}</td><td data-l="Сума" class="r n">${my.length ? C.fmt(my.reduce((t, o) => t + o.sum * (o.rate || 1), 0)) : ''}</td><td data-l="" class="r">${buyer() ? `<button class="lk s" data-a="sup" data-s="${id}">Змінити</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="m">Нічого не знайдено</td></tr>'; };

/* ---------- політика ---------- */
let P = null;
const stepsEd = (key, steps, ro) => `<ol class="steps" data-key="${key}">${steps.map((s, i) => `<li><span class="n m">${i + 1}</span><input value="${esc(s.title)}" data-st="${i}" aria-label="Назва кроку" ${ro ? 'disabled' : ''}><div class="chips">${s.who.map(w => `<button data-a="pwho" data-i="${i}" data-w="${w}" title="Прибрати" ${ro ? 'disabled' : ''}>${w === '$head' ? 'Керівник ініціатора' : esc(user(w).name)}${ro ? '' : ' ×'}</button>`).join('')}${ro ? '' : `<select data-addwho="${i}" aria-label="Додати особу">${opts([['', s.who.length ? 'або ще' : 'Оберіть особу'], ['$head', 'Керівник ініціатора'], ...people()].filter(x => !s.who.includes(x[0])))}</select>`}</div>${ro ? '' : `<div class="row" style="flex-wrap:nowrap;gap:0"><button class="x" data-a="pup" data-i="${i}" aria-label="Вище" ${i ? '' : 'disabled'}>↑</button><button class="x" data-a="pdel" data-i="${i}" aria-label="Прибрати крок">×</button></div>`}</li>`).join('')}</ol>${ro ? '' : `<button class="lk s" data-a="padd" data-key="${key}">Додати крок</button>`}`;
function vPolicy() {
  const ro = !admin(); if (!P) P = C.clone(pol());
  const S = { limits: 'Ліміти', routes: 'Маршрути', people: 'Люди', company: 'Реквізити', other: 'Курси й групи', more: 'Рекламації й витрати' };
  const body = {
    limits: () => `<table class="stack edit"><thead><tr><th>Процедура</th><th>Сума до, грн включно</th><th>Мінімум пропозицій</th><th>Договір</th><th>Протокол тендера</th></tr></thead><tbody>${P.procedures.map((p, i) => `<tr><td data-l="Процедура"><input data-p="${i}" data-k="name" value="${esc(p.name)}" ${ro ? 'disabled' : ''} aria-label="Назва процедури"></td><td data-l="Сума до">${p.upTo == null ? `<span>понад ${C.fmt(P.procedures[i - 1] ? P.procedures[i - 1].upTo : 0)}</span>` : `<input class="num" style="width:150px" inputmode="decimal" data-p="${i}" data-k="upTo" value="${p.upTo}" ${ro ? 'disabled' : ''} aria-label="Ліміт">`}</td><td data-l="Пропозицій"><input class="num" inputmode="numeric" data-p="${i}" data-k="minOffers" value="${p.minOffers}" ${ro ? 'disabled' : ''} aria-label="Мінімум пропозицій"></td>${['contract', 'tender'].map(k => `<td data-l="${k === 'contract' ? 'Договір' : 'Протокол'}"><label class="ck"><input type="checkbox" data-p="${i}" data-k="${k}" ${p[k] ? 'checked' : ''} ${ro ? 'disabled' : ''}> потрібен</label></td>`).join('')}</tr>`).join('')}</tbody></table><p class="m s" style="margin-top:12px">Зміни діють для нових подань. Заявки, які вже погоджують, ідуть за своїм маршрутом.</p>`,
    routes: () => [...P.procedures.map((p, i) => ['p' + i, p.name, p.route]), ['count', 'Відступлення щодо кількості пропозицій', P.devRoutes.count], ['supplier', 'Визначений постачальник', P.devRoutes.supplier]].map(([k, t, s]) => `<section class="sec"><h2>${esc(t)}</h2>${stepsEd(k, s, ro)}</section>`).join('') + '<p class="m s">Якщо на кроці кілька осіб, достатньо рішення однієї.</p>',
    people: () => `${ro ? '' : '<div class="row" style="margin-bottom:12px"><button class="btn" data-a="person">Додати особу</button>' + (Store.mode === 'demo' ? '' : '<button class="btn" data-a="skladpeople">Взяти людей зі Складу</button>') + '</div><p class="m s" style="margin-bottom:12px">Пошта особи має збігатися з поштою, з якою вона входить. Нові облікові записи створюють у Supabase: Authentication, Users.</p>'}<table class="stack"><thead><tr><th>Імʼя</th><th>Посада</th><th>Керівник</th><th>Права</th><th>Заступник</th><th></th></tr></thead><tbody>${Object.values(D().users).sort((a, b) => a.name.localeCompare(b.name, 'uk')).map(u => `<tr${u.off ? ' class="m"' : ''}><td data-l="Імʼя"><b>${esc(u.name)}</b>${u.off ? ' (вимкнено)' : ''}</td><td data-l="Посада"><div>${esc(u.post)}<small>${esc(u.dept)}</small></div></td><td data-l="Керівник">${u.headId ? esc(user(u.headId).name) : ''}</td><td data-l="Права">${[u.admin && 'змінює політику', u.buyer && 'веде закупівлі', u.nom && 'затверджує індекси', u.logist && 'веде акти послуг', u.payer && 'оплачує рахунки'].filter(Boolean).join(', ')}</td><td data-l="Заступник">${u.deputyId ? esc(user(u.deputyId).name) + (u.away ? ', <b class="red">зараз заступає</b>' : '') : ''}</td><td data-l="" class="r">${ro ? '' : `<button class="lk s" data-a="person" data-u="${u.id}">Змінити</button>`}</td></tr>`).join('')}</tbody></table>`,
    company: () => `<form id="cform" class="stackf" style="max-width:760px" novalidate><p class="m">Ці дані друкуються на бланку замовлення.</p>${F('Назва компанії', inp('name', comp().name))}<div class="g2">${F('ЄДРПОУ', inp('edrpou', comp().edrpou))}${F('ІПН', inp('ipn', comp().ipn))}</div>${F('Юридична адреса', inp('address', comp().address))}<div class="g2">${F('IBAN', inp('iban', comp().iban))}${F('Банк', inp('bank', comp().bank))}</div><div class="g2">${F('Телефон', inp('phone', comp().phone))}${F('Пошта', inp('email', comp().email))}</div>${F('Адреса доставки', inp('delivery', comp().delivery))}<div class="g2">${F('Посада підписанта', inp('signerPost', comp().signerPost))}${F('Підписант', inp('signer', comp().signer))}</div><p class="err"></p>${ro ? '' : '<button class="btn go">Зберегти реквізити</button>'}</form>`,
    other: () => `<div class="g2" style="max-width:620px">${['USD', 'EUR'].map(k => F('Курс ' + k + ', грн', `<input data-rate="${k}" inputmode="decimal" value="${P.rates[k]}" ${ro ? 'disabled' : ''}>`)).join('')}${F('Менеджер за замовчуванням', `<select data-defbuyer ${ro ? 'disabled' : ''}>${opts(people(u => u.buyer), P.defaultBuyer)}</select>`)}</div><p class="m s" style="margin:8px 0 26px">Курс підставляється в нову пропозицію, менеджер може його змінити.</p><h2>Групи індексів</h2><table style="max-width:520px"><tbody>${cats().map(c => `<tr><td class="n"><b>${esc(c.code)}</b></td><td>${esc(c.name)}</td><td><label class="ck s"><input type="checkbox" data-catsk="${esc(c.code)}" ${Zak.toStock({ list: cats() }, c.code) ? 'checked' : ''} ${ro ? 'disabled' : ''}> передавати у Склад</label></td></tr>`).join('')}</tbody></table>${ro ? '' : '<button class="lk" data-a="cat">Додати групу</button>' + (Store.mode === 'demo' ? '<h2 style="margin-top:36px">Демо</h2><div class="row" style="margin-top:8px"><button class="btn" data-a="wipe">Повернути приклади</button></div>' : '')}`,
    more: () => VIEWS.policyMore(ro)
  }[V.sub]();
  return `<div class="head"><h1>Політика закупівель</h1></div><div class="sub tabs">${Object.entries(S).map(([k, t]) => `<button data-a="sub" data-v="${k}" aria-pressed="${V.sub === k}">${t}</button>`).join('')}</div>${ro ? '<p class="m" style="margin-bottom:16px">Змінювати політику може лише адміністратор.</p>' : ''}${body}${!ro && JSON.stringify(P) !== JSON.stringify(pol()) ? '<div class="save"><button class="btn go" data-a="psave">Зберегти зміни</button><button class="btn" data-a="preset">Скасувати</button><span class="err" id="perr"></span></div>' : ''}`;
}
const stepsOf = k => k[0] === 'p' ? P.procedures[+k.slice(1)].route : P.devRoutes[k];

/* ---------- дії ---------- */
const req = id => D().requests[id], stepNo = route => route.indexOf(C.curStep(route));
function ask(title, id, verdict, dev) {
  const r = req(id), step = stepNo(dev ? r.devs.find(d => d.id === dev).route : r.route), est = r.est;
  return dlg(title, F(verdict === 'ok' ? 'Коментар (не обовʼязково)' : 'Причина', '<textarea name="note" id="f-note"></textarea>'), v => act(dev ? 'decideDev' : 'decide', { id, dev, step, est, verdict, note: v.note }).then(() => toast({ ok: 'Погоджено', back: 'Повернуто ініціатору', no: 'Відхилено' }[verdict])), { ok: 'Погодити', back: 'Повернути', no: 'Відхилити' }[verdict], { bad: verdict !== 'ok' });
}
const supForm = s => `${F('Назва', inp('name', s.name))}${F('Що постачає', inp('goods', s.goods))}<div class="g2">${F('ЄДРПОУ або ІПН ФОП', inp('edrpou', s.edrpou, 'inputmode="numeric"'))}${F('ІПН платника ПДВ', inp('ipn', s.ipn))}</div>${F('Адреса', inp('address', s.address))}<div class="g2">${F('IBAN', inp('iban', s.iban))}${F('Банк', inp('bank', s.bank))}</div><div class="g2">${F('Контактна особа', inp('contact', s.contact))}${F('Телефон', inp('phone', s.phone))}${F('Пошта', inp('email', s.email, 'type="email"'))}${F('Сайт', inp('site', s.site, 'placeholder="example.com.ua"'), 'За ним сервіс упізнає постачальника в посиланнях на товар')}</div>${F('Умови й доставка', `<textarea name="terms">${esc(s.terms)}</textarea>`)}${F('Примітка', `<textarea name="note">${esc(s.note)}</textarea>`)}<label class="ck"><input type="checkbox" name="vat" ${s.vat !== false && s.vat !== null ? 'checked' : ''}> Платник ПДВ</label>`;
const ACT = {
  close: () => $('#dlg').close(), otab: e => { V.otab = e.v; render(); }, tab: e => { V.tab = e.v; ls.set('tab', e.v); render(); }, sub: e => { V.sub = e.v; render(); }, tocomp: () => { V.sub = 'company'; },
  ok: e => ask('Погодити заявку ' + req(e.id).num, e.id, 'ok'), back: e => ask('Повернути на доопрацювання', e.id, 'back'), no: e => ask('Відхилити заявку', e.id, 'no'),
  devok: e => ask('Погодити відступлення', e.id, 'ok', e.d), devno: e => ask('Відхилити відступлення', e.id, 'no', e.d),
  note: e => dlg('Коментар до заявки', F('Текст', '<textarea name="t" id="f-t"></textarea>'), v => act('note', { id: e.id, text: v.t }), 'Додати'),
  cancel: e => dlg('Скасувати заявку ' + req(e.id).num, F('Причина', '<textarea name="t" id="f-t"></textarea>'), v => act('cancel', { id: e.id, text: v.t }), 'Скасувати заявку', { bad: true }),
  copy: e => { const r = req(e.id); N = { ...blank(), title: r.title, purpose: r.purpose, lines: r.lines.map(l => ({ ...l, id: C.uid('l') })) }; keepN(); go('new'); },
  team: e => { const r = req(e.id); dlg('Відповідальні особи', F('Менеджер із закупівель', `<select name="b">${opts(people(u => u.buyer), r.buyer)}</select>`) + F('Хто отримує товар', `<select name="c">${opts(people(), r.receiver)}</select>`), v => act('team', { id: e.id, buyer: v.b, receiver: v.c }), 'Зберегти'); },
  offer: e => offerDlg(req(e.id), e.o),
  pick: e => run(() => act('pick', { id: e.id, offerId: e.o })),
  dev: e => devDlg(req(e.id), e.t),
  raise: e => run(() => act('raise', { id: e.id }), 'Заявку надіслано на повторне погодження'),
  papers: e => { const r = req(e.id); dlg('Документи процедури', (r.proc.tender ? F('Номер протоколу тендера', inp('p', r.protocolNo)) : '') + `<div class="g2">${F('Номер договору', inp('n', r.contractNo))}${F('Дата договору', inp('d', r.contractDate, 'type="date"'))}</div>`, v => act('papers', { id: e.id, contractNo: v.n, contractDate: v.d, protocolNo: v.p }), 'Зберегти'); },
  order: e => run(async () => { const o = await act('makeOrder', { id: e.id }); go('o-' + o.id); }, 'Замовлення створено'),
  pdf: e => run(async () => { const o = D().orders[e.id]; if (await saveFile(o.num + '.pdf', await orderPdf(o, comp()))) toast('PDF збережено'); }),
  print: () => window.print(),
  oedit: e => { const o = D().orders[e.id]; dlg('Умови замовлення', F('Умови оплати', inp('pay', o.pay)) + `<label class="ck"><input type="checkbox" name="later" ${C.isLater(o) ? 'checked' : ''}> Платимо після отримання товару</label>` + `<div class="g2">${F('Термін постачання', inp('term', o.term))}${F('Умови постачання', inp('terms', o.terms))}</div>` + F('Адреса доставки', inp('address', o.address)) + F('Примітка', `<textarea name="note">${esc(o.note)}</textarea>`), v => act('editOrder', { ...v, id: o.id, payLater: !!v.later }), 'Зберегти'); },
  got: e => dlg('Товар отримано', `<div class="g2">${F('Видаткова накладна, номер', inp('vn', ''))}${F('Дата накладної', inp('vnDate', today(), 'type="date"'))}</div>` + F('Примітка: розбіжності, пошкодження', '<textarea name="t" id="f-t"></textarea>'), async v => { await act('received', { id: e.id, vn: v.vn, vnDate: v.vnDate, text: v.t }); toast('Заявку закрито'); }, 'Підтвердити отримання'),
  ocancel: e => dlg('Скасувати замовлення', '<p>Заявка повернеться до етапу вибору постачальника.</p>' + F('Причина', '<textarea name="t" id="f-t"></textarea>'), async v => { const o = await act('cancelOrder', { id: e.id, text: v.t }); go('r-' + o.requestId); }, 'Скасувати замовлення', { bad: true }),
  mode: e => { N.mode = e.v; N.busy = ''; keepN(); render(); }, dropdoc: () => { N.doc = null; N.lines = N.lines.filter(l => !l.doc); keepN(); render(); }, paste: () => { const t = $('#paste').value; if (t.trim()) takeDoc(null, t); },
  additem: e => { const i = D().items[e.i]; N.lines.push({ id: C.uid('l'), itemId: i.id, name: i.name, unit: i.unit, qty: 1, price: i.price }); keepN(); render(); const q = $(`tr[data-l="${N.lines.at(-1).id}"] [data-k=qty]`); if (q) { q.focus(); q.select(); } },
  rmline: e => { N.lines = N.lines.filter(l => l.id !== e.l); keepN(); render(); }, send: () => saveNew(true), draft: () => saveNew(false),
  import: () => importDlg(), supimport: () => supImportDlg(),
  sup: e => { const s = D().suppliers[e.s] || {}; dlg(e.s ? s.name : 'Новий постачальник', supForm(s), v => act('saveSupplier', { ...v, id: s.id, vat: !!v.vat }), 'Зберегти'); },
  person: e => { const u = D().users[e.u] || {}, none = [['', 'Немає']]; dlg(e.u ? u.name : 'Нова особа', `<div class="g2">${F('Імʼя та прізвище', inp('name', u.name))}${F('Посада', inp('post', u.post))}${F('Підрозділ', inp('dept', u.dept))}</div><div class="g2">${F('Телефон', inp('phone', u.phone))}${F('Пошта для входу', inp('email', u.email, 'type="email"'))}</div><div class="g2">${F('Керівник', `<select name="headId">${opts([...none, ...people(x => x.id !== u.id)], u.headId)}</select>`)}${F('Заступник', `<select name="deputyId">${opts([...none, ...people(x => x.id !== u.id)], u.deputyId)}</select>`)}</div><label class="ck"><input type="checkbox" name="away" ${u.away ? 'checked' : ''}> Відсутній або відсутня, погоджує заступник</label><label class="ck"><input type="checkbox" name="buyer" ${u.buyer ? 'checked' : ''}> Веде закупівлі</label><label class="ck"><input type="checkbox" name="nom" ${u.nom ? 'checked' : ''}> Затверджує індекси</label><label class="ck"><input type="checkbox" name="logist" ${u.logist ? 'checked' : ''}> Веде акти послуг</label><label class="ck"><input type="checkbox" name="payer" ${u.payer ? 'checked' : ''}> Оплачує рахунки</label><label class="ck"><input type="checkbox" name="admin" ${u.admin ? 'checked' : ''}> Змінює політику закупівель</label><label class="ck"><input type="checkbox" name="off" ${u.off ? 'checked' : ''}> Вимкнути доступ</label>`, v => act('savePerson', { ...v, id: u.id }), 'Зберегти'); },
  cat: () => dlg('Нова група індексів', `<div class="g2">${F('Код, 2–4 літери', inp('code', ''))}${F('Назва', inp('name', ''))}</div>`, v => act('saveCat', v), 'Додати'),
  pwho: (e, b) => { const s = stepsOf(b.closest('.steps').dataset.key)[+e.i]; s.who = s.who.filter(w => w !== e.w); render(); }, pup: (e, b) => { const s = stepsOf(b.closest('.steps').dataset.key), i = +e.i; [s[i - 1], s[i]] = [s[i], s[i - 1]]; render(); }, pdel: (e, b) => { stepsOf(b.closest('.steps').dataset.key).splice(+e.i, 1); render(); }, padd: e => { stepsOf(e.key).push({ title: 'Новий крок', who: [] }); render(); },
  preset: () => { P = null; render(); },
  psave: () => run(async () => {
    let prev = 0; for (const p of P.procedures) { if (p.upTo != null) { if (!(p.upTo > prev)) throw Error('Ліміти мають зростати: перевірте «' + p.name + '».'); prev = p.upTo; } if (!(p.minOffers >= 1)) throw Error('Мінімум пропозицій має бути від 1.'); }
    for (const s of [...P.procedures.map(p => p.route), ...Object.values(P.devRoutes)]) { if (!s.length) throw Error('У кожному маршруті має бути хоча б один крок.'); const b = s.find(x => !x.who.length || !x.title.trim()); if (b) throw Error('Крок «' + b.title + '»: вкажіть назву й особу.'); }
    if (!(P.rates.USD > 0 && P.rates.EUR > 0)) throw Error('Вкажіть курси валют.');
    await act('savePolicy', { policy: P }); P = null; render();
  }, 'Політику збережено'),
  wipe: () => dlg('Повернути приклади?', '<p>Усі зміни, зроблені в демо, зникнуть.</p>', async () => { await Store.sample(); P = null; go('requests'); }, 'Повернути приклади'),
  file: e => { const w = window.open('', '_blank'); Store.fileUrl(e.p, e.n).then(u => { if (w) w.location = u; else location.href = u; }, x => { if (w) w.close(); toast(nice(x)); }); },
  skladitems: () => run(async () => { toast('Читаємо довідник Складу.'); const o = await act('skladItems'); dlg('Індекси зі Складу', `<p>Додано ${o.added}, оновлено ${o.updated}.</p>${o.clash.length ? `<p class="red">Не взято, бо код уже зайнятий іншою позицією:</p><p>${o.clash.map(esc).join('<br>')}</p>` : ''}${o.found ? '' : '<p>Довідник Складу порожній або його немає в цій базі.</p>'}`); }),
  skladpeople: () => run(async () => { const o = await act('skladPeople'); toast(o.added ? 'Додано людей: ' + o.added + '. Вкажіть їм керівників і права' : 'Усі люди зі Складу вже тут'); }),
  myself: () => { const u = I(); dlg('Мій профіль', `<p class="m">${esc([u.name, u.post].filter(Boolean).join(', '))}</p>${F('Телефон', inp('phone', u.phone))}${F('Заступник', `<select name="deputyId">${opts([['', 'Немає'], ...people(x => x.id !== u.id)], u.deputyId)}</select>`)}<label class="ck"><input type="checkbox" name="away" ${u.away ? 'checked' : ''}> Мене немає, погоджує заступник</label>`, v => act('saveMe', v), 'Зберегти', { extra: Store.mode === 'demo' ? '' : '<button type="button" class="lk" data-a="logout">Вийти</button>' }); },
  logout: async () => { $('#dlg').close(); N = null; ls.set('draft', null); await Store.sb.auth.signOut({ scope: 'local' }); },
  forgot: () => dlg('Відновити пароль', F('Пошта', inp('email', $('#f-email').value, 'type="email"')), async v => { if (!v.email) throw Error('Введіть пошту.'); const { error } = await Store.sb.auth.resetPasswordForEmail(v.email, { redirectTo: location.origin + location.pathname }); if (error) throw Error('Лист не надіслано. Спробуйте за кілька хвилин.'); toast('Якщо така пошта є, лист уже в дорозі'); }, 'Надіслати лист'),
  copytext: async () => { try { await navigator.clipboard.writeText($('#f-text').value); toast('Текст скопійовано'); } catch (e) { $('#f-text').select(); toast('Натисніть Ctrl+C, щоб скопіювати'); } }
};
async function run(fn, done) { try { await fn(); if (done) toast(done); render(); } catch (e) { toast(nice(e)); } }

function devDlg(r, type) {
  const os = r.offers.filter(o => C.offerFull(r, o)), b = C.cheapest(r), rest = os.filter(o => !b || o.id !== b.id);
  if (type === 'supplier' && !rest.length) return toast('Для порівняння потрібні щонайменше дві повні пропозиції.');
  const w = rest.find(o => o.id === r.winner) || rest[0];
  const f = dlg(devName(type), (type === 'count' ? `<p>За процедурою потрібно ${r.proc.minOffers}, отримано ${r.offers.length}. Рішення погоджують окремим маршрутом.</p>` : `${F('Визначений постачальник', `<select name="offerId" id="f-offerId">${opts(rest.map(o => [o.id, supName(o.supplierId) + ', ' + uah(C.offerUah(r, o))]), w.id)}</select>`)}<div class="diff" id="ddiff"></div>`)
    + F(type === 'count' ? 'Хто ініціює відступлення' : 'Хто наполягає на цьому постачальнику', `<select name="by">${opts(people(), type === 'count' ? me : r.initiator)}</select>`) + F('Причина', `<select name="reason">${opts([['', 'Оберіть'], ...pol().reasons[type].map(x => [x, x])])}</select>`) + F('Обґрунтування', '<textarea name="text"></textarea>', 'Його побачать усі, хто погоджує'),
    v => act('openDev', { ...v, id: r.id, type }).then(() => toast('Надіслано за окремим маршрутом')), 'Надіслати на погодження');
  if (type === 'supplier') { const s = f.querySelector('#f-offerId'), p = () => { const o = r.offers.find(x => x.id === s.value), d = C.offerUah(r, o) - C.offerUah(r, b); f.querySelector('#ddiff').innerHTML = `<div><b class="red">+${uah(d)}</b>дорожче на ${C.fmt(d / C.offerUah(r, b) * 100)}%</div><div><b>${uah(C.offerUah(r, b))}</b>${esc(supName(b.supplierId))}, найнижча ціна</div>`; }; s.onchange = p; p(); }
}
/* постачальника нової пропозиції підказує посилання на товар */
const guessSup = r => { const h = r.lines.map(l => site(l.link || (D().items[l.itemId] || {}).link)).filter(Boolean), s = Object.values(D().suppliers).find(s => { const d = String(s.site || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''); return d && h.some(x => x === d || x.endsWith('.' + d)); }); return s && !r.offers.some(o => o.supplierId === s.id) ? s.id : ''; };
function offerDlg(r, oid) {
  const o = r.offers.find(x => x.id === oid) || { date: today(), cur: 'UAH', rate: 1, vat: true, prices: {}, pay: '', delivery: '', term: '', supplierId: guessSup(r) }; let kept = o.file || null, newSup = null;
  const f = dlg(oid ? 'Змінити пропозицію' : 'Комерційна пропозиція', `<label class="drop" style="padding:14px 16px"><b>Заповнити з файлу</b> <span class="m">PDF, фото або Excel</span><input type="file" id="ofile" accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv"></label><p id="ost" class="m s" role="status">${kept ? esc(kept.name) : ''}</p>
  <div class="g2">${F('Постачальник', `<select name="supplierId" id="f-sup">${opts([['', 'Оберіть'], ...sups(), ['+', 'Новий постачальник']], o.supplierId)}</select>`)}${F('Дата', inp('date', o.date, 'type="date"'))}${F('Валюта', `<select name="cur" id="f-cur">${opts([['UAH', 'Гривня'], ['USD', 'Долар'], ['EUR', 'Євро']], o.cur)}</select>`)}<div id="frate" ${o.cur === 'UAH' ? 'hidden' : ''}>${F('Курс до гривні', inp('rate', o.rate, 'inputmode="decimal"'))}</div></div>
  <div id="fnew" hidden class="g2">${F('Назва нового постачальника', inp('nname', ''))}${F('ЄДРПОУ', inp('nedr', ''))}${F('Пошта', inp('nmail', ''))}</div>
  <table class="edit"><thead><tr><th>Позиція</th><th class="r">Кількість</th><th class="r">Ціна за одиницю</th></tr></thead><tbody>${r.lines.map(l => `<tr><td>${esc(l.name)}</td><td class="r n">${C.fmt(l.qty)} ${esc(l.unit)}</td><td class="r"><input class="num" name="p-${l.id}" inputmode="decimal" value="${o.prices[l.id] || ''}" aria-label="Ціна: ${esc(l.name)}"></td></tr>`).join('')}</tbody></table><p class="r">Разом: <b id="osum" class="n"></b></p>
  <label class="ck"><input type="checkbox" name="vat" ${o.vat ? 'checked' : ''}> Ціни з ПДВ</label><div class="g2">${F('Умови оплати', inp('pay', o.pay))}${F('Термін постачання', inp('term', o.term))}${F('Умови постачання', inp('delivery', o.delivery))}</div>`,
  async v => {
    if (!v.supplierId) throw Error('Оберіть постачальника.');
    const prices = Object.fromEntries(r.lines.map(l => [l.id, C.toNum(v['p-' + l.id]) || 0])); if (!Object.values(prices).some(x => x > 0)) throw Error('Вкажіть ціну хоча б на одну позицію.');
    const rate = v.cur === 'UAH' ? 1 : C.toNum(v.rate); if (!(rate > 0)) throw Error('Вкажіть курс.');
    await act('saveOffer', { id: r.id, offerId: oid, supplier: v.supplierId === '+' ? { ...(newSup || {}), name: v.nname, edrpou: v.nedr, email: v.nmail } : null,
      offer: { supplierId: v.supplierId, date: v.date, cur: v.cur, rate, vat: !!v.vat, prices, pay: v.pay, term: v.term, delivery: v.delivery, file: kept } });
  }, 'Зберегти пропозицію', { wide: true });
  const el = n => f.elements[n], sum = () => { const p = Object.fromEntries(r.lines.map(l => [l.id, C.toNum(el('p-' + l.id).value) || 0])); f.querySelector('#osum').textContent = cur(C.offerSum(r, { prices: p }), el('cur').value); };
  const upd = () => { f.querySelector('#fnew').hidden = el('supplierId').value !== '+'; f.querySelector('#frate').hidden = el('cur').value === 'UAH'; sum(); };
  f.oninput = e => { if (e.target.name === 'cur') el('rate').value = e.target.value === 'UAH' ? 1 : pol().rates[e.target.value]; if (e.target.name === 'supplierId' && D().suppliers[e.target.value]) el('vat').checked = !!D().suppliers[e.target.value].vat; upd(); }; upd();
  f.querySelector('#ofile').onchange = async e => {
    const file = e.target.files[0], st = f.querySelector('#ost'); if (!file) return; st.className = 'm s'; st.textContent = 'Читаємо документ.';
    try {
      const d = await recognize(file, '', t => { st.textContent = t; }); kept = await keepFile(file); let hit = 0; const used = new Set();
      for (const l of r.lines) { const it = D().items[l.itemId], c = d.lines.map((x, i) => [i, it && x.code && x.code.toLowerCase() === it.code.toLowerCase() ? 2 : Math.max(C.similar(x.name, l.name), ...((it && it.aliases) || []).map(a => C.similar(x.name, a)))]).filter(x => !used.has(x[0]) && x[1] >= .45).sort((a, b) => b[1] - a[1])[0]; if (c) { used.add(c[0]); hit++; el('p-' + l.id).value = d.lines[c[0]].price; } }
      const s = Object.values(D().suppliers).find(x => d.supplier.edrpou && x.edrpou === d.supplier.edrpou) || Object.values(D().suppliers).find(x => d.supplier.name && C.norm(x.name) === C.norm(d.supplier.name));
      if (s) el('supplierId').value = s.id; else if (d.supplier.name) { newSup = d.supplier; el('supplierId').value = '+'; el('nname').value = d.supplier.name; el('nedr').value = d.supplier.edrpou; el('nmail').value = d.supplier.email; }
      el('cur').value = d.currency; el('rate').value = d.currency === 'UAH' ? 1 : pol().rates[d.currency]; if (d.vat != null) el('vat').checked = d.vat; if (d.date) el('date').value = d.date; for (const k of ['pay', 'term', 'delivery']) if (d[k]) el(k).value = d[k]; upd();
      st.textContent = `${file.name}: знайдено ціни на ${hit} з ${r.lines.length}. ${hit < r.lines.length ? 'Решту внесіть вручну.' : 'Перевірте перед збереженням.'}`;
    } catch (x) { st.textContent = nice(x); st.className = 'red s'; }
  };
}
function supImportDlg() {
  let rows = [];
  const cols = [['name', /^назва|постачальник|найменув/i], ['goods', /що постач|товар|матеріал/i], ['contact', /контакт/i], ['phone', /тел/i], ['email', /пошт|mail/i], ['site', /сайт|site/i], ['address', /адрес/i], ['terms', /умов|достав/i], ['note', /приміт/i], ['edrpou', /єдрпоу/i], ['ipn', /іпн/i], ['iban', /iban|рахунок/i], ['bank', /банк/i], ['vat', /^пдв/i], ['check', /перевір/i]];
  const f = dlg('Постачальники з Excel', '<p>Перший рядок має містити заголовки, обовʼязковий лише «Назва». Нові постачальники додадуться, у наявних заповняться тільки порожні поля.</p><label class="drop"><b>Вибрати файл</b> <span class="m">XLSX, XLS або CSV</span><input type="file" id="sfile" accept=".xlsx,.xls,.csv"></label><p id="sst" role="status"></p>', async () => {
    if (!rows.length) throw Error('Виберіть файл із колонкою «Назва».'); const o = await act('importSuppliers', { rows }); toast(`Додано ${o.added}, доповнено ${o.updated}, без змін ${o.same}`);
  }, 'Завантажити');
  f.querySelector('#sfile').onchange = async e => { const st = f.querySelector('#sst'); rows = []; try {
    for (const s of await readSheet(e.target.files[0])) {
      const h = s.findIndex(r => r.some(c => /^(назва|постачальник)/i.test(String(c).trim()))); if (h < 0) continue; const at = {}; s[h].forEach((c, i) => { const m = cols.find(([k, re]) => !(k in at) && re.test(String(c).trim())); if (m) at[m[0]] = i; }); if (!('name' in at)) continue;
      for (const r of s.slice(h + 1)) { const x = Object.fromEntries(Object.entries(at).map(([k, i]) => [k, String(r[i] ?? '').trim()])); if (!x.name) continue; x.vat = /^(так|є|yes|\+)/i.test(x.vat || '') ? true : /^(ні|no|-)/i.test(x.vat || '') ? false : null; if (x.check) x.note = [x.note, 'Перевірити: ' + x.check].filter(Boolean).join('. '); delete x.check; rows.push(x); }
    }
    const old = rows.filter(x => Object.values(D().suppliers).some(s => (x.edrpou && s.edrpou === x.edrpou) || C.norm(s.name) === C.norm(x.name))).length;
    st.textContent = rows.length ? `У файлі ${rows.length}: нових ${rows.length - old}, уже є ${old}.` : 'Не знайшли колонки «Назва».'; } catch (x) { st.textContent = 'Файл не вдалося прочитати.'; } };
}
function importDlg() {
  let rows = [];
  const f = dlg('Індекси з Excel', '<p>Перший рядок має містити заголовки: код або індекс, назва, одиниця, ціна. Наявні коди оновляться, нові додадуться.</p><label class="drop"><b>Вибрати файл</b> <span class="m">XLSX, XLS або CSV</span><input type="file" id="ifile" accept=".xlsx,.xls,.csv"></label><p id="ist" role="status"></p>', async () => {
    if (!rows.length) throw Error('Виберіть файл із колонками «Код» і «Назва».'); f.querySelector('#ist').textContent = 'Зберігаємо.'; const o = await act('importItems', { rows }); toast('Завантажено індексів: ' + o.n);
  }, 'Завантажити');
  f.querySelector('#ifile').onchange = async e => { const st = f.querySelector('#ist'); try {
    const sh = await readSheet(e.target.files[0]); rows = [];
    for (const s of sh) { const h = s.findIndex(r => r.some(c => /назв|найменув|номенклат|name/i.test(c))); if (h < 0) continue; const col = re => s[h].findIndex(c => re.test(String(c))); const c = [col(/код|індекс|артикул|sku|code/i), col(/назв|найменув|номенклат|name/i), col(/^од|одиниц|unit/i), col(/цін|price|варт/i)]; if (c[0] < 0) continue;
      for (const r of s.slice(h + 1)) { const code = String(r[c[0]] ?? '').trim(), name = String(r[c[1]] ?? '').trim(); if (code && name) rows.push({ code, name, unit: c[2] < 0 ? '' : String(r[c[2]] ?? '').trim(), price: c[3] < 0 ? 0 : C.toNum(r[c[3]]) || 0 }); } }
    const m = {}; rows.forEach(r => m[r.code.toLowerCase()] = r); rows = Object.values(m); const old = rows.filter(r => Object.values(D().items).some(i => i.code.toLowerCase() === r.code.toLowerCase())).length;
    st.textContent = rows.length ? `У файлі ${rows.length}: нових ${rows.length - old}, оновиться ${old}. Наприклад: ${rows[0].code} ${rows[0].name}` : 'Не знайшли колонок із кодом і назвою.'; } catch (x) { st.textContent = 'Файл не вдалося прочитати.'; } };
}

/* ---------- маршрутизація і події ---------- */
const NAV = [['requests', 'Заявки'], ['orders', 'Замовлення'], ['claims', 'Рекламації'], ['acts', 'Акти послуг'], ['items', 'Індекси'], ['suppliers', 'Постачальники'], ['deviations', 'Відступлення'], ['policy', 'Політика']];
/* розділи й лічильники з ui-more.js */
const VIEWS = {}, COUNT = { requests: () => Object.values(D().requests).filter(r => C.isMine(r, me, D().users, D().orders)).length };
const page = () => { const h = location.hash.slice(1) || 'requests'; const m = /^(r|o|c|a|edit)-(.+)$/.exec(h); return m ? { v: m[1], id: m[2] } : { v: h }; };
let last = '';
const authForm = (h, p, body, ok, extra = '') => `<form class="gate stackf" id="gate" data-s="${Store.mode}" novalidate><h1>${h}</h1>${p ? `<p class="m">${p}</p>` : ''}${body}<p class="err" role="alert"></p><div class="row">${ok ? `<button class="btn go">${ok}</button>` : ''}${extra}</div></form>`;
function gate() {
  const out = '<button type="button" class="btn" data-a="logout">Увійти з іншою поштою</button>', re = '<button type="button" class="btn go" onclick="location.reload()">Спробувати ще раз</button>';
  $('#main').innerHTML = {
    load: () => '<p class="load">Відкриваємо базу заявок…</p>',
    login: () => authForm('Вхід', 'Та сама пошта й пароль, що у Плані та Складі.', F('Пошта', inp('email', ls.get('email', ''), 'type="email" autocomplete="username"')) + F('Пароль', inp('pass', '', 'type="password" autocomplete="current-password"')), 'Увійти', '<button type="button" class="lk" data-a="forgot">Забули пароль?</button>'),
    recovery: () => authForm('Новий пароль', 'Він діятиме також у Плані та Складі.', F('Пароль, щонайменше 8 символів', inp('pass', '', 'type="password" autocomplete="new-password"')) + F('Ще раз', inp('pass2', '', 'type="password" autocomplete="new-password"')), 'Зберегти пароль'),
    denied: () => authForm('Доступу ще немає', `Ви увійшли як ${esc(Store.email)}, але цієї пошти немає в списку людей сервісу закупівель. Попросіть адміністратора додати її в розділі «Політика», «Люди».`, '', '', re + out),
    setup: () => authForm('Базу ще не підготовлено', 'Виконайте файл 1-baza.sql у Supabase, SQL Editor, і відкрийте сторінку знову.', '', '', re),
    offline: () => authForm('База не відповідає', 'Перевірте зʼєднання.', '', '', re)
  }[Store.mode]();
}
function render() {
  const open = Store.mode === 'ready' || Store.mode === 'demo';
  document.body.classList.toggle('out', !open); if (!open) { last = ''; $('#strip').hidden = true; if ($('#dlg').open) $('#dlg').close(); return gate(); }
  me = Store.me; const p = page(), m = $('#main'), key = p.v + (p.id || '');
  const sec = { r: 'requests', new: 'requests', edit: 'requests', o: 'orders', c: 'claims', a: 'acts' }[p.v] || p.v;
  $('#nav').innerHTML = NAV.map(([k, t]) => `<a href="#${k}" ${sec === k ? 'aria-current="page"' : ''}>${t}${COUNT[k] && COUNT[k]() ? `<b>${COUNT[k]()}</b>` : ''}</a>`).join('');
  $('#who').innerHTML = Store.mode === 'demo' ? `<label><span>Дивитися як</span> <select id="me">${opts(people(), me)}</select></label>` : `<button class="lk" data-a="myself">${esc(I().name)}</button>`;
  const st = $('#strip'), msg = Store.dead ? 'Звʼязок із базою втрачено, дані можуть бути застарілі.' : Store.mode === 'demo' ? 'Це демо з вигаданими прикладами. Зміни залишаються лише в цьому браузері.' : pol().setup && admin() ? 'У всіх маршрутах поки лише адміністратор. Додайте людей і призначте погоджувачів у розділі «Політика».' : I().away ? 'Ви позначили, що вас немає. Замість вас погоджує ' + user(I().deputyId).name + '.' : ''; st.hidden = !msg; st.textContent = msg;
  if (p.v === 'new' && (!N || N.id)) { const d = ls.get('draft'); N = d && !d.id ? d : blank(); }
  if (p.v === 'edit') { const r = req(p.id); if (r && (!N || N.id !== p.id)) N = { ...blank(), id: r.id, title: r.title, purpose: r.purpose, needBy: r.needBy, urgent: r.urgent, buyer: r.buyer, receiver: r.receiver, lines: C.clone(r.lines) }; if (!r || !['draft', 'returned'].includes(r.stage) || r.initiator !== me) { m.innerHTML = gone('Цю заявку редагувати не можна', 'r-' + p.id, 'Відкрити заявку'); return; } }
  const y = scrollY, a = document.activeElement, fid = a && m.contains(a) && a.id, pos = fid && a.selectionStart;
  m.innerHTML = ({ requests: vRequests, r: () => vRequest(p.id), new: vNew, edit: vNew, deviations: vDevs, orders: vOrders, o: () => vOrder(p.id), suppliers: vSups, policy: vPolicy }[p.v] || (VIEWS[p.v] ? () => VIEWS[p.v](p.id) : vRequests))();
  if (key !== last) { scrollTo(0, 0); last = key; } else { scrollTo(0, y); const e = fid && document.getElementById(fid); if (e) { e.focus(); try { e.setSelectionRange(pos, pos); } catch (x) {} } }
}
let wait = 0;
const soft = () => { if (!['ready', 'demo'].includes(Store.mode) || wait) return; wait = setTimeout(() => { wait = 0; const a = document.activeElement, v = page().v; if ($('#dlg').open || v === 'new' || v === 'edit' || (v === 'policy' && P && JSON.stringify(P) !== JSON.stringify(pol())) || (a && $('#main').contains(a) && a.matches('input,textarea,select'))) return void (stale = true); if (v === 'policy') P = null; render(); }, 60); };
let stale = false;
Store.onchange = soft; Store.onauth = render;
document.addEventListener('focusout', () => setTimeout(() => { if (stale) { stale = false; soft(); } }, 200));
$('#dlg').addEventListener('close', () => { $('#dlg').innerHTML = ''; if (stale) { stale = false; soft(); } });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (b) { if (b.disabled) return; const f = ACT[b.dataset.a]; if (f) f(b.dataset, b); return; }
  const g = e.target.closest('tr[data-go]'); if (g && !e.target.closest('a,button,input,label') && !String(getSelection())) go(g.dataset.go);
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { V.q = t.value; render(); }
  if (t.id === 'nq') { N.q = t.value; $('#hits').innerHTML = hits(); }
  if (t.dataset.n) { N[t.dataset.n] = t.type === 'checkbox' ? t.checked : t.value; keepN(); }
  const tr = t.closest('#nlines tr'); if (tr && t.dataset.k && t.tagName === 'INPUT') { const l = N.lines.find(x => x.id === tr.dataset.l), k = t.dataset.k; l[k] = k === 'qty' || k === 'price' ? C.toNum(t.value) || 0 : t.value; totals(); }
  if (t.id === 'f-name' && t.form && t.form.id === 'nl') { const m = t.value.length > 3 ? C.matchItem({ name: t.value }, D().items) : {}; $('#simil').innerHTML = m.item ? `Схоже, це вже є: <button type="button" class="lk" data-a="additem" data-i="${m.item.id}">${esc(m.item.code + ' ' + m.item.name)}</button>` : ''; }
  if (page().v === 'policy' && P) { if (t.dataset.st != null) stepsOf(t.closest('.steps').dataset.key)[+t.dataset.st].title = t.value; if (t.dataset.rate) P.rates[t.dataset.rate] = C.toNum(t.value) || 0; if (t.dataset.p != null && t.type !== 'checkbox') { const k = t.dataset.k; P.procedures[+t.dataset.p][k] = k === 'name' ? t.value : C.toNum(t.value) || 0; } }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'me') { me = Store.me = t.value; if (page().v === 'edit') N = null; render(); return; }
  if (t.id === 'fgrp') { if (t.value === '+') { t.value = V.grp; ACT.groups(); } else { V.grp = t.value; render(); } }
  if (t.dataset.pick) { t.checked ? V.sel.add(t.dataset.pick) : V.sel.delete(t.dataset.pick); render(); }
  if ('all' in t.dataset) { $$('[data-pick]').forEach(x => t.checked ? V.sel.add(x.dataset.pick) : V.sel.delete(x.dataset.pick)); render(); }
  if (t.id === 'fproc') { V.proc = t.value; render(); }
  if (t.dataset.catsk) run(() => act('catStock', { code: t.dataset.catsk, sk: t.checked }), 'Збережено');
  if (t.id === 'docfile' && t.files[0]) takeDoc(t.files[0]);
  if (t.id === 'docsup') { N.doc.supplierId = t.value; keepN(); }
  if (t.id === 'doccur' || t.id === 'docrate') { const d = N.doc; if (t.id === 'doccur') { d.cur = t.value; d.rate = d.cur === 'UAH' ? 1 : pol().rates[d.cur]; } else d.rate = C.toNum(t.value) || d.rate; N.lines.forEach(l => { if (l.doc) l.price = C.r2(l.orig * d.rate); }); keepN(); render(); }
  const tr = t.closest('#nlines tr'); if (tr && t.tagName === 'SELECT') { const l = N.lines.find(x => x.id === tr.dataset.l); if (t.dataset.k === 'cat') l.cat = t.value; else { l.itemId = t.value || null; l.kind = 'sure'; if (!l.itemId && !l.cat) l.cat = guessCat(l.name); } keepN(); render(); }
  if (page().v === 'policy' && P) { if (t.dataset.addwho != null && t.value) { stepsOf(t.closest('.steps').dataset.key)[+t.dataset.addwho].who.push(t.value); render(); } else if (t.dataset.p != null && t.type === 'checkbox') { P.procedures[+t.dataset.p][t.dataset.k] = t.checked; render(); } else if ('defbuyer' in t.dataset) { P.defaultBuyer = t.value; render(); } else if (t.dataset.p != null || t.dataset.st != null || t.dataset.rate) setTimeout(render, 150); }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'gate') {
    e.preventDefault(); const f = e.target, v = fd(f), er = f.querySelector('.err'), b = f.querySelector('.go'); er.textContent = ''; b.disabled = true;
    (async () => {
      if (Store.mode === 'login') {
        if (!v.email || !f.elements.pass.value) throw Error('Введіть пошту й пароль.'); ls.set('email', v.email);
        const { error } = await Store.sb.auth.signInWithPassword({ email: v.email, password: f.elements.pass.value }); if (error) throw Error(/invalid login/i.test(error.message) ? 'Пошта або пароль не підходять.' : 'Не вдалося увійти. Перевірте зʼєднання і спробуйте ще раз.');
      } else {
        const p = f.elements.pass.value; if (p.length < 8) throw Error('Пароль закороткий.'); if (p !== f.elements.pass2.value) throw Error('Паролі не збігаються.');
        const { data, error } = await Store.sb.auth.updateUser({ password: p }); if (error) throw Error('Пароль не збережено. Запросіть новий лист для відновлення.'); toast('Пароль змінено'); await Store.enter({ user: data.user });
      }
    })().catch(x => { er.textContent = nice(x); b.disabled = false; }); return;
  }
  if (e.target.id === 'nl') { e.preventDefault(); const v = fd(e.target), q = C.toNum(v.qty), p = C.toNum(v.price); if (!v.name || !(q > 0) || !(p > 0)) return toast('Вкажіть назву, кількість і ціну.'); if (v.link && !/^https?:/i.test(v.link)) v.link = 'https://' + v.link; if (v.link && !site(v.link).includes('.')) return toast('Перевірте посилання на товар.'); N.lines.push({ id: C.uid('l'), itemId: null, ...(v.link ? { link: v.link } : {}), cat: v.cat, name: v.name, unit: v.unit || 'шт', qty: q, price: p }); keepN(); render(); $('#f-name').focus(); }
  if (e.target.id === 'mform') { e.preventDefault(); VIEWS.savePolicyMore(fd(e.target)); }
  if (e.target.id === 'cform') { e.preventDefault(); const v = fd(e.target); run(() => act('saveCompany', v), 'Реквізити збережено'); }
});
for (const ev of ['dragover', 'dragleave', 'drop']) document.addEventListener(ev, e => { const d = e.target.closest && e.target.closest('.drop'); if (ev !== 'dragleave') e.preventDefault(); if (!d) return; d.classList.toggle('over', ev === 'dragover'); if (ev === 'drop' && e.dataTransfer.files[0]) { const i = d.querySelector('input'); i.files = e.dataTransfer.files; i.dispatchEvent(new Event('change', { bubbles: true })); } });
addEventListener('hashchange', render);
document.addEventListener('input', e => { if (e.target.id === 'sq') { V.sq = e.target.value; $('#srows').innerHTML = supRows(); } });
window.UI = { groups, grpName, linkOf, C, $, $$, esc, D, V, ACT, VIEWS, COUNT, F, inp, fd, opts, people, sups, user, I, admin, buyer, nom, pol, comp, cats, uah, cur, today, when, plural, toast, nice, act, go, dlg, run, render, fileLink, gone, supName, page, me: () => me };
}
