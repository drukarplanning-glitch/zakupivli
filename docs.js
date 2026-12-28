/* Файли: читання рахунків і КП, бланк замовлення в PDF */
const loadJs = src => loadJs[src] || (loadJs[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete loadJs[src]; no(Error('Не вдалося завантажити модуль. Перевірте зʼєднання.')); }; document.head.append(s); }));

async function readPdf(file, wantImg) {
  await loadJs('lib/pdf.min.js');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.js', location.href).href;
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  let text = ''; const images = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) {
    const page = await pdf.getPage(i), rows = [];
    for (const t of (await page.getTextContent()).items) {
      if (!t.str.trim()) continue;
      const x = t.transform[4], y = t.transform[5]; let row = rows.find(r => Math.abs(r.y - y) < 4);
      if (!row) rows.push(row = { y, c: [] }); row.c.push({ x, w: t.width, s: t.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) { r.c.sort((a, b) => a.x - b.x); let end = null; for (const c of r.c) { text += (end === null ? '' : c.x - end > 7 ? '\t' : c.x - end > 1 ? ' ' : '') + c.s; end = c.x + c.w; } text += '\n'; }
  }
  if (text.replace(/\s/g, '').length < 150 && wantImg) for (let i = 1; i <= Math.min(pdf.numPages, 3); i++) {
    const page = await pdf.getPage(i), v = page.getViewport({ scale: 1.8 }), cv = document.createElement('canvas'); cv.width = v.width; cv.height = v.height;
    await page.render({ canvasContext: cv.getContext('2d'), viewport: v }).promise; images.push(await new Promise(r => cv.toBlob(r, 'image/jpeg', .88)));
  }
  return { text, images };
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
  let text = pasted || '', images = [];
  if (file) {
    const n = file.name.toLowerCase();
    if (file.size > 20e6) throw Error('Файл більший за 20 МБ.');
    if (/\.pdf$/.test(n)) ({ text, images } = await readPdf(file, true));
    else if (/\.(xlsx|xls|csv)$/.test(n)) text = (await readSheet(file)).flat().map(r => r.join('\t')).join('\n');
    else if (/\.(png|jpe?g|webp)$/.test(n)) images = [file];
    else throw Error('Підтримуються PDF, фото (JPG, PNG) та Excel.');
  }
  const local = why => { const lines = images.length ? [] : Core.parseTable(text); if (!lines.length) throw Error((why ? why + ' ' : '') + 'Вставте рядки з Excel: назва, кількість, ціна.'); return { supplier: {}, currency: 'UAH', lines, local: true }; };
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
