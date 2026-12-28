/* Файли: читання рахунків і КП, бланк замовлення в PDF */
const loadJs = src => loadJs[src] || (loadJs[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete loadJs[src]; no(Error('Не вдалося завантажити модуль. Перевірте зʼєднання.')); }; document.head.append(s); }));

async function readPdf(file, wantImg) {
  await loadJs('lib/pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.js', location.href).href;
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  let text = ''; const images = [], grid = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) {
    const page = await pdf.getPage(i), rows = [];
    for (const t of (await page.getTextContent()).items) {
      if (!t.str.trim()) continue;
      const x = t.transform[4], y = t.transform[5]; let row = rows.find(r => Math.abs(r.y - y) < 4);
      if (!row) rows.push(row = { y, c: [] }); row.c.push({ x, w: t.width, s: t.str }); row.h = Math.max(row.h || 0, t.height || 8);
    }
    rows.sort((a, b) => b.y - a.y); for (const r of rows) grid.push({ y: r.y - i * 5000, h: r.h, c: r.c.slice().sort((a, b) => a.x - b.x).map(c => ({ a: c.x, b: c.x + c.w, s: c.s })) });
    for (const r of rows) { r.c.sort((a, b) => a.x - b.x); let end = null; for (const c of r.c) { text += (end === null ? '' : c.x - end > 7 ? '\t' : c.x - end > 1 ? ' ' : '') + c.s; end = c.x + c.w; } text += '\n'; }
  }
  if (text.replace(/\s/g, '').length < 150 && wantImg) for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
    const page = await pdf.getPage(i), v = page.getViewport({ scale: 1.8 }), cv = document.createElement('canvas'); cv.width = v.width; cv.height = v.height;
    await page.render({ canvasContext: cv.getContext('2d'), viewport: v }).promise; images.push(await new Promise(r => cv.toBlob(r, 'image/jpeg', .88)));
  }
  return { text, images, grid };
}
async function readSheet(file) {
  await loadJs('lib/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return wb.SheetNames.slice(0, 3).map(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }));
}
/* зображення зменшуємо до читабельного розміру й кодуємо для сервера */
async function forServer(blob) {
  const im = await createImageBitmap(blob).catch(() => { throw Error('Фото не вдалося прочитати. Спробуйте JPG або PNG.'); }), k = Math.min(1, 2200 / Math.max(im.width, im.height)), cv = document.createElement('canvas');
  cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
  return { type: 'image/jpeg', data: cv.toDataURL('image/jpeg', .86).split(',')[1] };
}
const WHY = { no_key: 'Розпізнавання ще не ввімкнено: адміністратор має додати ключ Claude на сервері.', bad_key: 'Ключ Claude на сервері не діє. Зверніться до адміністратора.', rate_limited: 'Забагато запитів. Спробуйте за хвилину.', too_long: 'Документ завеликий. Залиште лише аркуш із позиціями.', empty: 'У документі немає тексту.' };
/* файл або вставлений текст перетворюємо на {supplier, lines, ...}; ціни вже з ПДВ */
async function recognize(file, pasted, say) {
  let text = pasted || '', images = [], grid = null;
  if (file) {
    const n = file.name.toLowerCase();
    if (file.size > 20e6) throw Error('Файл більший за 20 МБ.');
    if (/\.pdf$/.test(n)) ({ text, images, grid } = await readPdf(file, true));
    else if (/\.(xlsx|xls|csv)$/.test(n)) { const all = (await readSheet(file)).flat(); grid = gridRows(all); text = all.map(r => r.join('\t')).join('\n'); }
    else if (/\.(png|jpe?g|webp)$/.test(n)) images = [file];
    else throw Error('Підтримуються PDF, фото (JPG, PNG) та Excel.');
  }
  const local = why => { const d = images.length ? null : parseInvoice(grid || textRows(text)); if (!d || !d.lines.length) throw Error((why ? why + ' ' : '') + 'Вставте рядки з Excel: назва, кількість, ціна.'); return d; };
  if (Store.mode === 'demo') return local('У демо немає розпізнавання.');
  say('Розпізнаємо позиції. Зазвичай до хвилини.');
  let d;
  try { d = await Store.recognize(images.length ? '' : text.slice(0, 100000), await Promise.all(images.slice(0, 4).map(forServer))); }
  catch (e) { return local(WHY[e.why] || (e.why ? 'Документ не вдалося розпізнати.' : e.message)); }
  const str = v => String(v ?? '').trim().slice(0, 300), s = d.supplier || {}, k = d.pricesIncludeVat === false && d.vatPayer !== false ? 1.2 : 1;
  const lines = (Array.isArray(d.lines) ? d.lines : []).map(l => ({ code: str(l.code), name: str(l.name), unit: str(l.unit) || 'шт', qty: +l.qty || 1, price: Core.r2((+l.price || 0) * k) })).filter(l => l.name);
  if (!lines.length) throw Error('У документі не знайшли жодної позиції.');
  return { supplier: Object.fromEntries(['name', 'edrpou', 'ipn', 'iban', 'bank', 'address', 'phone', 'email'].map(f => [f, str(s[f])])), docNo: str(d.docNo), date: /^\d{4}-\d\d-\d\d$/.test(d.date) ? d.date : '', currency: ['UAH', 'USD', 'EUR'].includes(d.currency) ? d.currency : 'UAH', vat: d.vatPayer !== false, grossed: k > 1, pay: str(d.payment), delivery: str(d.delivery), term: str(d.term), lines };
}
/* ---------- рахунок без Claude: шукаємо рядок, де кількість × ціна = сума ---------- */
const INV = {
  unit: /^(шт|штук[аи]?|кг|г|гр|л|м|мп|пог\.? ?м|м2|м²|м3|м³|кв\.? ?м|куб\.? ?м|см|мм|км|т|тн|тонн?а?|уп|упак|компл|комплект|к-т|пач|пачка|рул|рулон|бухта|кот|пар[аи]?|наб[оі]?р?|ящ|кор|міш|мішок|пал|посл|послуга|год|тис\.? ?шт|тис|од|pcs|pc|kg|m|l|set)\.?$/i,
  total: /^(всього|усього|разом|итого|підсумок|загальн\S* (сума|вартість)|у т\.? ?ч|у тому числі|в т\.? ?ч|в тому числі|пдв|сума|знижка|до сплати|до оплати|total|vat)(?![а-яіїєґa-z])/i,
  buyer: /^(покупець|платник|замовник|одержувач|отримувач|вантажоодержувач|договір|підстава|умов[аи]|призначення)(?![а-яіїєґ])/i,
  seller: /^(постачальник|продавець|виконавець)(?![а-яіїєґ])/i,
  months: ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'],
  cols: [['name', /назв|найменув|товар|номенклат|опис|description/i], ['qty', /к[іi]л[ьі]?[-.\s]*к?[іi]?сть|кількість|к-сть|к-ть|qty/i], ['unit', /^од|одиниц|^вим|unit/i], ['price', /ціна|price|тариф/i], ['sum', /сума|вартість|всього|amount/i], ['code', /артикул|^код$|sku/i], ['no', /^(№|n|#|п\/п|№ ?п\/?п)\.?$/i]]
};
const invNum = s => { s = String(s).trim(); return /^-?\d{1,3}([\s\u00a0\u202f'’]\d{3})+([.,]\d+)?$|^-?\d+([.,]\d+)?$|^\d{1,3}(,\d{3})+\.\d+$/.test(s.replace(/\s*(грн\.?|₴|\$|€|uah|usd|eur)$/i, '')) ? Core.toNum(s.replace(/\s*(грн\.?|₴|\$|€|uah|usd|eur)$/i, '').replace(/[\u202f'’]/g, '')) : NaN; };
/* «22 000 кг» або «10шт» в одній клітинці розділяємо на число й одиницю */
const cutUnit = c => { const m = /^([\d\s\u00a0.,]+?)\s*([^\d\s.,][^\d]*)$/.exec(c.s); return m && !isNaN(invNum(m[1])) && INV.unit.test(m[2].trim()) ? [{ ...c, s: m[1].trim(), b: c.a + (c.b - c.a) * .7 }, { ...c, s: m[2].trim(), a: c.a + (c.b - c.a) * .7 }] : [c]; };
/* сусідні шматки тексту: 0 лише пробіл між ними, інакше числа або число після тексту стоять окремо */
function invCells(row, mode) {
  const out = [];
  for (const c of row.c) {
    const p = out[out.length - 1], isN = x => !isNaN(invNum(x)), gap = p ? c.a - p.b : 99, near = gap <= (row.h || 8) * .5;
    const apart = p && gap > .8 && ((isN(p.s) && (isN(c.s) || INV.unit.test(c.s.trim())) && mode !== 0) || (mode === 2 && isN(c.s) && !isN(p.s)));
    if (p && near && !apart) { p.s += (gap > (row.h || 8) * .12 ? ' ' : '') + c.s; p.b = c.b; } else out.push({ ...c });
  }
  return out.flatMap(c => cutUnit({ ...c, s: c.s.replace(/\s+/g, ' ').trim() })).filter(c => c.s);
}
/* мінімальна похибка: ціна в рахунку округлена до копійок */
const fits = (q, p, s) => Math.abs(q * p - s) <= Math.max(.011, Math.min(q * .0051, s * .004)) + 1e-6;
function invLine(row, head) {
  const col = c => { if (!head) return ''; let best = '', d = 1e9; for (const h of head) { const x = Math.max(0, h.a - c.b, c.a - h.b) * 10 + Math.abs((h.a + h.b) / 2 - (c.a + c.b) / 2); if (x < d) { d = x; best = h.k; } } return best; };
  let alt = null;
  for (const mode of [1, 0, 2]) {
    const cs = invCells(row, mode).map((c, i) => ({ ...c, i, n: invNum(c.s), k: col(c) })).map(c => c.k === 'no' && isNaN(c.n) && /[a-zа-яіїєґ]/i.test(c.s) ? { ...c, k: 'name' } : c), nums = cs.filter(c => !isNaN(c.n) && !(c.i === 0 && Number.isInteger(c.n) && cs.length > 3 && (c.k === 'no' || c.k === '' || !cs.slice(1, 2).some(x => isNaN(x.n) && INV.unit.test(x.s)))) && c.k !== 'code');
    const words = cs.filter(c => isNaN(c.n)), unit = words.find(c => INV.unit.test(c.s)), texts = words.filter(c => c !== unit && /[a-zа-яіїєґ]/i.test(c.s));
    let hit = null;
    for (const s of nums) for (const q of nums) for (const p of nums) {
      if (q === p || p === s || q === s || !(q.n > 0 && p.n > 0 && s.n > 0) || s.i < Math.max(q.i, p.i) || !fits(q.n, p.n, s.n)) continue;
      const w = (q.k === 'qty' ? 4 : 0) + (p.k === 'price' ? 4 : 0) + (s.k === 'sum' ? 3 : 0) - (q.k === 'price' ? 4 : 0) - (p.k === 'qty' ? 4 : 0) + (unit && Math.abs(unit.i - q.i) === 1 ? 2 : 0) + (q.i < p.i ? 1 : 0) + (s.n > 1 ? .5 : 0) + s.n / 1e13;
      if (!hit || w > hit.w) hit = { w, q, p, s };
    }
    const name = used => {
      const rest = cs.filter(c => !used.includes(c) && c !== unit && !(c.i === 0 && !isNaN(c.n))), inName = rest.filter(c => c.k === 'name');
      if (inName.some(c => isNaN(c.n))) return inName.map(c => c.s).join(' ');
      const free = texts.filter(c => !['unit', 'no', 'code', 'qty', 'price', 'sum'].includes(c.k)), t = (free.length ? free : texts).slice().sort((a, b) => b.s.length - a.s.length)[0]; return t ? t.s : '';
    };
    const code = (cs.find(c => c.k === 'code' && !(c.i === 0 && /^\d{1,3}$/.test(c.s) && cs.some(x => x !== c && x.k === 'code'))) || cs.find(c => /^[A-ZА-ЯІЇЄҐ]{2,5}-?\d{2,}$/i.test(c.s)) || { s: '' }).s;
    const make = (q, p, s, used, sure) => ({ code, name: name(used), unit: unit ? unit.s.replace(/\.$/, '') : (cs.find(c => c.k === 'unit' && isNaN(c.n)) || { s: 'шт' }).s, qty: q, price: p, sum: s, sure });
    if (hit) return make(hit.q.n, hit.p.n, hit.s.n, [hit.q, hit.p, hit.s], true);
    if (alt || !nums.length || !texts.length) continue;
    /* знижка або неповна таблиця: беремо за заголовками, а ціну рахуємо із суми */
    const at = k => { const l = nums.filter(c => c.k === k); return l[l.length - 1]; };
    if (head) { const q = at('qty'), p = at('price'), s = at('sum'); if (q && q.n > 0 && (p || s)) alt = make(q.n, s && s.n > 0 ? Core.r2(s.n / q.n) : p.n, s ? s.n : 0, [q, p, s], false); }
    else { const l = cs[0].n > 0 && nums[0] === cs[0] && nums.length > 1 ? nums.slice(1) : nums; if (l[0].n > 0) alt = make(l[0].n, l[1] ? l[1].n : 0, 0, l, false); }
  }
  return alt;
}
/* rows: [{ y, h, c: [{ a, b, s }] }] згори вниз; a і b це лівий і правий край клітинки */
function parseInvoice(rows) {
  const line = r => invCells(r, 0).map(c => c.s).join(' ').replace(/\s+/g, ' ').trim(), T = rows.map(line), all = T.join('\n');
  const kinds = r => { const l = []; for (const c of invCells(r, 0)) { const m = INV.cols.find(([, re]) => re.test(c.s)); if (m && c.s.length < 60) l.push({ k: m[0], a: c.a, b: c.b, s: c.s }); } return l; };
  let hi = -1, head = null; rows.forEach((r, i) => { if (hi >= 0) return; const l = kinds(r), ks = new Set(l.map(x => x.k)); if (l.length > 1 && !ks.has('name') && r.h) rows.forEach((z, j) => { if (j !== i && Math.abs(z.y - r.y) < r.h * 1.3) for (const x of kinds(z)) if (x.k === 'name' && !l.some(q => q.a < x.b && x.a < q.b)) { l.push(x); ks.add('name'); } }); if (ks.has('name') && (ks.has('qty') || ks.has('price') || ks.has('sum')) && l.length >= 2 && !l.some(x => !isNaN(invNum(x.s)))) { hi = i; head = l; } });
  /* заголовок буває у кілька рядків: добираємо «Ціна з» зверху і «ПДВ» знизу */
  let htext = '', start = hi + 1;
  if (hi >= 0) {
    const y = rows[hi].y, h = rows[hi].h || 0, H = [hi]; if (h) rows.forEach((r, i) => { if (i !== hi && Math.abs(r.y - y) < h * 2.2 && invCells(r, 0).every(c => isNaN(invNum(c.s)) && c.s.length < 22) && (/пдв|ціна|сума|грн|к[іі]л|^од|вим|вартість|без|\sз$|сть$/i.test(T[i]))) H.push(i); });
    for (const i of H.slice(1)) for (const x of kinds(rows[i])) if (!head.some(z => z.a < x.b && x.a < z.b) && !head.some(z => z.k === x.k)) head.push(x);
    start = Math.max(...H) + 1; htext = H.sort((a, b) => a - b).map(i => T[i]).join(' ');
  }
  const items = [], loose = [], sums = []; let done = false;
  for (let i = hi < 0 ? 0 : start; i < rows.length; i++) {
    const t = T[i], r = rows[i]; if (!t) continue;
    if (hi >= 0 && i > hi && kinds(r).filter(x => ['name', 'qty', 'price', 'sum'].includes(x.k)).length >= 3 && invCells(r, 0).every(c => isNaN(invNum(c.s)))) { done = false; continue; }
    const first = invCells(r, 0).filter(c => isNaN(invNum(c.s))).map(c => c.s)[0] || '';
    if (INV.total.test(first) || INV.total.test(t)) { const m = /(\d[\d\s\u00a0'’]*(?:,\d{3})*(?:[.,]\d{1,2})?)[^\d%]*$/.exec(t), n = invCells(r, 1).map(c => invNum(c.s)).filter(x => x > 0).pop() || (m && invNum(m[1])); if (n > 0) sums.push({ t, n }); if (items.length) done = true; continue; }
    if (done || (/^[\d\s№.]+$/.test(t) && invCells(r, 0).every((c, k) => c.s === String(k + 1)))) continue;
    const l = invLine(r, head);
    if (l && (l.sure || hi >= 0 || /\d/.test(t)) && l.qty > 0) items.push({ ...l, y: r.y, i });
    else if (hi >= 0 && r.h && (/[a-zа-яіїєґ]/i.test(t) || (loose.length && r.c.length === 1 && rows[i - 1] && Math.abs(r.y - rows[i - 1].y) < r.h * 1.5))) { const nm = head.find(h => h.k === 'name'), c = invCells(r, 0).sort((a, b) => b.s.length - a.s.length)[0]; if (nm && c.a < nm.b + 90) loose.push({ s: c.s, y: r.y, i, h: r.h }); }
  }
  /* довга назва в кілька рядків: приєднуємо до своєї позиції */
  if (items.length) { const own = new Map(), put = (x, l) => own.set(x, [...(own.get(x) || []), ...l]);
    for (let k = 0; k <= items.length; k++) {
      const prev = items[k - 1], next = items[k], run = loose.filter(l => (!prev || l.i > prev.i) && (!next || l.i < next.i)); if (!run.length) continue;
      /* межа між позиціями там, де найбільший проміжок між рядками */
      const pts = [prev, ...run, next], gaps = pts.slice(1).map((p, j) => p && pts[j] ? pts[j].y - p.y : 1e9); let cutAt = 0; gaps.forEach((v, j) => { if (v >= gaps[cutAt] - .5) cutAt = j; });
      if (!next) { cutAt = 0; while (cutAt < run.length && gaps[cutAt] <= run[cutAt].h * 2.2) cutAt++; } else if (!prev) { cutAt = run.length; while (cutAt > 0 && gaps[cutAt] <= run[cutAt - 1].h * 2.2) cutAt--; }
      if (prev) put(prev, run.slice(0, cutAt)); if (next) put(next, run.slice(cutAt));
    }
    for (const [x, l] of own) x.name = [...l.map(z => ({ y: z.i, s: z.s })), { y: x.i, s: x.name }].filter(z => z.s).sort((a, b) => a.y - b.y).map(z => z.s).join(' ').replace(/- (?=[а-яіїєґ])/g, '-'); }
  items.forEach((x, k) => { x.name = x.name.replace(new RegExp('^' + (k + 1) + '[.)]?\\s+(?=\\S*[a-zа-яіїєґ])', 'i'), ''); x.code = x.code.replace(new RegExp('^' + (k + 1) + '\\s+'), ''); if (x.code && x.name.startsWith(x.code + ' ')) x.name = x.name.slice(x.code.length + 1); });
  const lines = items.filter(x => x.name && !INV.total.test(x.name)), S = Core.r2(lines.reduce((t, l) => t + (l.sum || l.qty * l.price), 0)), eq = (a, b) => Math.abs(a - b) <= Math.max(.02, lines.length * .01);
  /* ПДВ: підсумок удвічі точніше за слова в заголовку */
  const near20 = sums.some(x => Math.abs(x.n - S * 1.2) <= Math.max(.05, S * .0002)) && S > 0, taxed = sums.some(x => /пдв|vat/i.test(x.t) && !/без пдв/i.test(x.t) && x.n < S * .5), none = /без (пдв|податку на додану)|не є платником пдв|неплатник пдв/i.test(all.replace(htext, ''));
  const gross = near20, vat = gross || taxed || /з пдв/i.test(htext) ? true : none || /без пдв/i.test(htext) ? false : null, want = gross ? S * 1.2 : S, tot = sums.filter(x => !/^(у т|в т|пдв|знижка)/i.test(x.t)).map(x => x.n);
  const cur = /\bUSD\b|долар|\$/i.test(all) && !/грн|гривн|\bUAH\b/i.test(all) ? 'USD' : /\bEUR\b|євро|€/i.test(all) && !/грн|гривн|\bUAH\b/i.test(all) ? 'EUR' : 'UAH';
  const m = /(?:рахун\S*|пропозиц\S*|invoice|специфікац\S*)[^\n№]{0,60}№\s*(\S+)(?:\s+від\s+([^\n]{6,30}))?/i.exec(all), dm = m && (/(\d{1,2})[.\/](\d\d)[.\/](\d{4})/.exec(m[2] || '') || /[«"]?(\d{1,2})[»"]?\s+([а-яіїєґ]{3})\S*\s+(\d{4})/i.exec(m[2] || '')), mo = dm && (/^\d/.test(dm[2]) ? +dm[2] : INV.months.indexOf(dm[2].toLowerCase()) + 1);
  return { supplier: invSupplier(rows, T, hi), docNo: m ? m[1].replace(/[,;]$/, '') : '', date: dm && mo > 0 && mo < 13 ? `${dm[3]}-${String(mo).padStart(2, '0')}-${dm[1].padStart(2, '0')}` : '', currency: cur, vat, grossed: gross, local: true,
    total: tot.length ? (tot.some(n => eq(n, want)) ? { ok: true, n: Core.r2(want) } : { ok: false, n: Math.max(...tot), got: Core.r2(want) }) : null,
    lines: lines.map(l => ({ code: l.code, name: l.name.slice(0, 300), unit: l.unit, qty: l.qty, price: Core.r2(l.price * (gross ? 1.2 : 1)) })) };
}
function invSupplier(rows, T, hi) {
  const cells = rows.map(r => invCells(r, 0)); let at = -1, label = null;
  for (let i = 0; i < rows.length && at < 0; i++) { const c = cells[i].find(c => INV.seller.test(c.s)); if (c) { at = i; label = c; } }
  if (at < 0) return {};
  /* постачальник ліворуч, покупець праворуч: беремо лише свою половину */
  const side = cells[at].find(c => c.a > label.a && INV.buyer.test(c.s)), out = [];
  for (let i = at; i < Math.min(rows.length, at + 12) && (hi < 0 || i < hi); i++) { const l = cells[i].filter(c => !side || c.a < side.a - 2); if (i > at && l.some(c => INV.buyer.test(c.s))) break; const s = l.map(c => c.s).join(' ').replace(INV.seller, '').replace(/^[\s:]+/, '').trim(); if (s) out.push(s); }
  if (!out.length) return {};
  const all = out.join('\n'), get = re => ((re.exec(all) || [])[1] || '').trim();
  const cut = out[0].split(/,?\s*(?:п\/р|р\/р|код|єдрпоу|ідентиф|iban|тел)/i)[0].replace(/[,;]$/, '');
  const name = cut.replace(/товариство з обмеженою відповідальністю/i, 'ТОВ').replace(/фізична особа[\s-–]*підприємець/i, 'ФОП').replace(/приватне підприємство/i, 'ПП').replace(/["“”„«]([^"“”„«»]+)["“”»]/g, '«$1»').replace(/\s+/g, ' ').trim();
  const flat = all.replace(/\n/g, ' '), addr = /(?<!\d)(\d{5},\s*(?:[^,\n]+,?\s*){1,6}?)(?=,?\s*(?:тел|код|єдрпоу|іпн|п\/р|р\/р|iban|e-?mail|\S+@|банк|$))/i.exec(flat) || /адреса:\s*([^\n]+)/i.exec(all);
  return { name, edrpou: get(/(?:ЄДРПОУ|ДРФО|РНОКПП)[^\d\n]{0,12}(\d{8,10})(?!\d)/i), ipn: get(/ІПН[^\d\n]{0,8}(\d{10,12})(?!\d)/i), iban: get(/(UA\s?(?:\d\s?){27})/i).replace(/\s/g, ''), bank: get(/(?:у банку|в банку|(?<!\S)банк:?|(?:^|\n)[ву](?=\s+(?:АТ|ПАТ)))\s+([^\n]+?)(?=,?\s*м\.|,|\n|\s+МФО|$)/i).replace(/["“”„]([^"“”„]+)["“”]/g, '«$1»'), address: addr ? addr[1].replace(/[,\s]+$/, '') : '', phone: get(/тел[^\d+\n]{0,8}(\+?[\d()\s-]{9,20}\d)/i), email: get(/([\w.+-]+@[\w-]+\.[\w.-]*\w)/) };
}
const gridRows = a => a.map((r, i) => ({ y: -i, h: 0, c: r.map((v, k) => ({ a: k * 10, b: k * 10 + 1, s: String(v ?? '') })).filter(c => c.s.trim()) }));
const textRows = t => gridRows(t.split(/\r?\n/).map(l => l.split(/\t|;|\s{3,}|\s\|\s/)));

async function keepFile(file) {
  const out = { name: file.name.slice(0, 120), at: Date.now() };
  if (Store.mode !== 'demo') out.path = await Store.upload(file);
  return out;
}

/* ---------- сума прописом ---------- */
function words(n) {
  const h = ['', 'сто', 'двісті', 'триста', 'чотириста', 'пʼятсот', 'шістсот', 'сімсот', 'вісімсот', 'девʼятсот'], t = ['', '', 'двадцять', 'тридцять', 'сорок', 'пʼятдесят', 'шістдесят', 'сімдесят', 'вісімдесят', 'девʼяносто'],
    e = ['десять', 'одинадцять', 'дванадцять', 'тринадцять', 'чотирнадцять', 'пʼятнадцять', 'шістнадцять', 'сімнадцять', 'вісімнадцять', 'девʼятнадцять'], u = ['', 'одна', 'дві', 'три', 'чотири', 'пʼять', 'шість', 'сім', 'вісім', 'девʼять'];
  const pl = (x, a) => a[x % 100 > 10 && x % 100 < 20 ? 2 : x % 10 === 1 ? 0 : x % 10 > 1 && x % 10 < 5 ? 1 : 2];
  const tri = (x, m) => [h[x / 100 | 0], x % 100 > 9 && x % 100 < 20 ? e[x % 10] : t[x % 100 / 10 | 0], x % 100 > 9 && x % 100 < 20 ? '' : m && x % 10 === 1 ? 'один' : m && x % 10 === 2 ? 'два' : u[x % 10]].filter(Boolean).join(' ');
  const kop = Math.round(n * 100), g = Math.floor(kop / 100), k = kop % 100, a = [];
  const b = g / 1e6 | 0, c = (g % 1e6) / 1e3 | 0, d = g % 1e3;
  if (b) a.push(tri(b, 1), pl(b, ['мільйон', 'мільйони', 'мільйонів'])); if (c) a.push(tri(c), pl(c, ['тисяча', 'тисячі', 'тисяч'])); if (d) a.push(tri(d));
  const s = (a.join(' ') || 'нуль') + ' ' + pl(g, ['гривня', 'гривні', 'гривень']) + ' ' + String(k).padStart(2, '0') + ' ' + pl(k, ['копійка', 'копійки', 'копійок']);
  return s[0].toUpperCase() + s.slice(1);
}
const CUR = { UAH: 'грн', USD: 'USD', EUR: 'EUR' };
const money2 = n => (+n || 0).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u202f/g, '\u00a0');
const dOnly = t => typeof t === 'string' ? t.split('-').reverse().join('.') : new Date(t).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' });
/* спільний зміст бланка для екрана і PDF */
function orderView(o, co) {
  const s = o.supplier, by = (co.name ? [co.name, co.edrpou && 'ЄДРПОУ ' + co.edrpou, co.ipn && 'ІПН ' + co.ipn, co.address, co.iban && 'IBAN ' + co.iban, co.bank, [co.phone, co.email].filter(Boolean).join(', ')] : []).filter(Boolean);
  return {
    title: 'Замовлення постачальнику № ' + o.num, date: 'від ' + dOnly(o.date), ref: 'Заявка № ' + o.requestNum + (o.contractNo ? '. Договір № ' + o.contractNo + (o.contractDate ? ' від ' + dOnly(o.contractDate) : '') : ''),
    supplier: [s.name, s.edrpou && 'ЄДРПОУ ' + s.edrpou, s.ipn && 'ІПН ' + s.ipn, s.address, s.iban && 'IBAN ' + s.iban, s.bank, [s.phone, s.email].filter(Boolean).join(', ')].filter(Boolean), buyer: by,
    terms: [['Валюта', o.cur === 'UAH' ? 'Гривня (UAH)' : o.cur], ...[['Умови оплати', o.pay], ['Термін постачання', o.term], ['Умови постачання', o.terms], ['Адреса доставки', o.address]].map(([a, b]) => [a, b || 'не вказано']), ['Менеджер із закупівель', [o.buyerName, o.buyerPhone, o.buyerEmail].filter(Boolean).join(', ')], ['Примітка', o.note]].filter(x => x[1]),
    vat: o.vat ? money2(o.sum / 6) : null, words: o.cur === 'UAH' ? words(o.sum) : ''
  };
}
async function orderPdf(o, co) {
  await loadJs('lib/pdfmake.min.js'); await loadJs('lib/vfs_fonts.js');
  const v = orderView(o, co), c = CUR[o.cur], R = t => ({ text: t, alignment: 'right' }), th = (t, r) => ({ text: t, bold: true, fontSize: 9, alignment: r ? 'right' : 'left' });
  const def = {
    pageSize: 'A4', pageMargins: [42, 42, 42, 48], defaultStyle: { fontSize: 10, lineHeight: 1.15 }, info: { title: v.title },
    footer: (p, n) => ({ text: o.num + ', сторінка ' + p + ' з ' + n, alignment: 'right', margin: [0, 12, 42, 0], fontSize: 8, color: '#555' }),
    content: [
      { text: v.title, fontSize: 17, bold: true }, { text: v.date + '. ' + v.ref, margin: [0, 3, 0, 16] },
      { columns: [['Постачальник', v.supplier], ['Покупець', v.buyer.length ? v.buyer : ['_______________________________']]].map(([h, a]) => ({ stack: [{ text: h, bold: true, margin: [0, 0, 0, 3] }, ...a.map(t => ({ text: t }))] })), columnGap: 24, margin: [0, 0, 0, 16] },
      { table: { headerRows: 1, dontBreakRows: true, widths: [18, 54, '*', 30, 44, 62, 72], body: [[th('№'), th('Індекс'), th('Найменування'), th('Од.'), th('К-сть', 1), th('Ціна, ' + c, 1), th('Сума, ' + c, 1)], ...o.lines.map((l, i) => [i + 1 + '', l.code, l.name, l.unit, R(Core.fmt(l.qty)), R(money2(l.price)), R(money2(l.qty * l.price))])] },
        layout: { hLineWidth: (i, n) => i < 2 || i === n.table.body.length ? 1 : .4, vLineWidth: () => 0, hLineColor: i => i < 2 ? '#15161c' : '#bbb', paddingTop: () => 5, paddingBottom: () => 5 } },
      { stack: [{ text: 'Разом: ' + money2(o.sum) + ' ' + c, bold: true, fontSize: 13 }, { text: v.vat ? 'у тому числі ПДВ 20%: ' + v.vat + ' ' + c : 'Без ПДВ' }], alignment: 'right', margin: [0, 10, 0, 4] },
      v.words ? { text: v.words, margin: [0, 0, 0, 12] } : '',
      { table: { widths: [130, '*'], body: v.terms.map(([a, b]) => [{ text: a, color: '#444' }, b]) }, layout: { hLineWidth: () => .4, vLineWidth: () => 0, hLineColor: () => '#bbb', paddingTop: () => 4, paddingBottom: () => 4 }, margin: [0, 6, 0, 34] },
      { unbreakable: true, columns: [['Від покупця', [co.signerPost, co.signer].filter(Boolean).join(' ')], ['Від постачальника', '']].map(([h, n]) => ({ stack: [{ text: h, bold: true }, { text: n || ' ' }, { text: '____________________________', margin: [0, 20, 0, 0] }, { text: 'підпис, дата, печатка за наявності', fontSize: 8, color: '#555' }] })), columnGap: 24 }
    ]
  };
  return new Promise((ok, no) => { try { pdfMake.createPdf(def).getBlob(ok); } catch (e) { no(e); } });
}
async function saveFile(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
}
