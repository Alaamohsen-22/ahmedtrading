import { parseCsv, evaluate, statistics, paper } from './engine.js';
import { assetGroups, assets, intervals, liveIntervals, history, connect, datasetKey } from './market.js';
import { CandleChart, equity } from './chart.js';

const $ = id => document.getElementById(id);
const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem('sal.' + key)) ?? fallback; }
  catch { return fallback; }
};
const save = (key, value) => localStorage.setItem('sal.' + key, JSON.stringify(value));
const defaults = { language:'ar', theme:'dark', zone:'UTC', volume:.4, marks:true, alerts:false, market:'otc', asset:'EURUSD_otc', interval:60, balance:1000, stake:1, payout:80 };
const prefs = { ...defaults, ...read('settings', {}) };
const archives = read('archives', {});
const otcSymbols = ['EURUSD_otc','GBPUSD_otc','USDJPY_otc','BTCUSD_otc','AUDUSD_otc'];
const otcIntervals=[60,120,180,300,600,900,1800,3600,14400,86400];
let otcProxy = read('otcProxy',''), otcEnabled = false;

const cache = new Map();
let market = prefs.market, asset = prefs.asset, interval = prefs.interval;
// Landing choice is intentionally OTC once after upgrading from a previous Global Market-first interface.
try { if (!localStorage.getItem('sal.otcLanding2026')) { market='otc';asset='EURUSD_otc';interval=60;localStorage.setItem('sal.otcLanding2026','1'); } } catch {}
let bars = [], forming, status = '', updated, stopFeed, epoch = 0, toastTimer, audio, overlays = false;
let signals = [], scanBusy = false, replayTimer, testBars = [], prefixBars = [], replayCount = null, tested = false;
const alerted = new Set(read('alerts', []));
const placeholder = '—';
const ar = {
  Terminal:'المنصة', Scanner:'المراقبة', Backtest:'الاختبار التاريخي', 'Paper Trading':'التداول التجريبي',
  'Trading terminal':'منصة التداول', 'Import OHLC':'استيراد الشموع', Asset:'الأصل', Interval:'الفاصل', Market:'السوق',
  'Global Market':'السوق العالمي', 'Quotex OTC':'كوتكس OTC', 'Latest signal':'آخر إشارة', Performance:'الأداء',
  Forex:'الفوركس', Crypto:'العملات الرقمية', 'Historical CSV':'ملفات CSV التاريخية',
  'Signal history':'سجل الإشارات', 'Market scanner':'مراقب الأسواق', Refresh:'تحديث', 'Historical test':'الاختبار التاريخي',
  'Paper trading':'التداول التجريبي', SIMULATION:'محاكاة', Period:'الفترة', From:'من', To:'إلى', 'Run test':'تشغيل الاختبار',
  'Start replay':'بدء الإعادة', 'Next candle':'الشمعة التالية', 'Play / pause':'تشغيل / إيقاف مؤقت', 'Stop replay':'إنهاء الإعادة',
  'Starting balance':'الرصيد الابتدائي', 'Base stake':'مبلغ الدخول', 'Simulated payout %':'العائد الافتراضي %',
  'Reset account':'إعادة ضبط الحساب', paperRisk:'المضاعفة التجريبية تساوي ضعفي مبلغ الدخول. خسارة المحاولتين تكلف ثلاثة أضعافه، وقد لا يعوّض عائد المضاعفة الخسارة الأولى.',
  authorized:'لدي إذن لاستخدام هذه البيانات.', Settings:'الإعدادات', Theme:'المظهر', 'Time zone':'المنطقة الزمنية', Volume:'الصوت',
  'Show markers':'إظهار العلامات', 'Use current market as default':'حفظ السوق والأصل والفاصل الحالي كافتراضي', 'Save settings':'حفظ الإعدادات',
  loading:'جارٍ الاتصال', live:'اتصال مباشر', reconnecting:'إعادة الاتصال', unavailable:'تعذّر جلب البيانات', offline:'غير متصل',
  archive:'ملف تاريخي', 'No candles loaded':'لا توجد شموع محمّلة',
  'Quotex OTC chart':'شارت كيوتكس OTC', 'Open official Quotex':'فتح منصة كيوتكس الرسمية',
  otcNote:'افتح صفحة التداول في كيوتكس وسجّل الدخول هناك عند الحاجة. لتحليل الشموع هنا، استورد ملف OTC مصرّحًا به.',
  globalNote:'بانتظار بيانات Kraken. يمكنك استيراد ملف تاريخي مصرح به.',
  'No signals':'لا توجد إشارات', Direction:'الاتجاه', Time:'الوقت', 'First attempt':'المحاولة الأولى', Result:'النتيجة',
  'Overall win rate':'نسبة النجاح الإجمالية', 'Total signals':'إجمالي الإشارات', 'Direct wins':'الفوز المباشر', 'MG1 wins':'الفوز بالمضاعفة',
  'Final losses':'الخسائر النهائية', 'Total wins':'إجمالي الفوز', Completed:'المحسومة', Pending:'المعلقة',
  'Direct win rate':'نسبة الفوز المباشر', 'MG1 recovery rate':'نسبة نجاح المضاعفة', 'Longest win streak':'أطول سلسلة نجاح',
  'Longest loss streak':'أطول سلسلة خسائر', Price:'السعر', 'Data status':'حالة البيانات', 'Open chart':'فتح الرسم',
  'No matching assets':'لا توجد أصول مطابقة', 'Current balance':'الرصيد الحالي', 'Net P/L':'صافي الربح والخسارة', 'Max drawdown':'أقصى تراجع',
  'Trade P/L':'نتيجة العملية', Balance:'الرصيد', 'All loaded data':'كامل البيانات المحملة', Today:'اليوم',
  'Last 7 days':'آخر 7 أيام', 'Last 30 days':'آخر 30 يومًا', Custom:'فترة مخصصة', Dark:'داكن', Light:'فاتح',
  'Newest':'الأحدث', 'Oldest':'الأقدم', 'All directions':'كل الاتجاهات', Search:'بحث', 'Search assets':'بحث عن أصل',
  'Alerts enabled':'تم تفعيل التنبيهات', 'Alerts disabled':'تم إيقاف التنبيهات', candles:'شمعة',
  'Historical data only':'بيانات تاريخية', 'Choose dates':'حدد تاريخي بداية ونهاية صالحين', 'Historical data imported':'تم استيراد البيانات',
  'No historical candles in range':'لا توجد شموع في الفترة', 'Win rate differs from financial return.':'نسبة نجاح الإشارات تختلف عن العائد المالي.',
  'No live feed for this asset':'لا توجد تغذية مباشرة لهذا الأصل', 'No supported assets':'لا توجد أصول متاحة', 'Waiting for data':'بانتظار البيانات',
  'Candle closes in':'إغلاق الشمعة خلال', 'Direct win':'فوز مباشر', 'Final loss':'خسارة نهائية', 'Confirmed':'مؤكدة',
  win:'فوز', loss:'خسارة', 'Run a test to export results':'شغّل الاختبار لتصدير النتائج', 'Historical results':'النتائج التاريخية',
  'No simulated trades':'لا توجد عمليات تجريبية', 'Browser fullscreen unavailable':'وضع ملء الشاشة غير متاح',
};
const t = key => prefs.language === 'ar' ? ar[key] ?? key : ({
  otcNote:'Open the Quotex trading page and sign in there if needed. To analyze OTC candles here, import an authorized file.',
  globalNote:'Waiting for Kraken data. You can import an authorized historical CSV.',
  authorized:'I have permission to use this data.',
  unavailable:'Data unavailable', offline:'Offline', loading:'Connecting', live:'Live connection',
  reconnecting:'Reconnecting', archive:'Historical CSV',
  paperRisk:'MG1 uses twice the base stake. Losing both attempts costs three times the base stake. A winning MG1 may still leave a net loss.',
}[key] ?? key);
const key = () => datasetKey(market, asset, interval);
const context = () => ({market, asset, interval});
const price = value => value == null ? placeholder : new Intl.NumberFormat('en', {maximumSignificantDigits:9}).format(value);
const clock = value => value == null ? placeholder : new Intl.DateTimeFormat(prefs.language, {timeZone:prefs.zone, dateStyle:'medium', timeStyle:'medium'}).format(value * 1000);
const rate = value => value == null ? placeholder : (value * 100).toFixed(1) + '%';
const text = (id, value) => { $(id).textContent = value; };
const element = (tag, value = '', className) => {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
};
const chart = new CandleChart($('chart'), bar => text('ohlc', bar ? ['open','high','low','close'].map(name => name[0].toUpperCase() + ' ' + price(bar[name])).join('   ') : ''));
const replayChart = new CandleChart($('replayChart'));
const options = (id, values, labels, current) => {
  $(id).replaceChildren(...values.map(value => new Option(labels(value), value)));
  $(id).value = current;
};
const resultNames = {pending:'Pending', mg1:'MG1', direct:'Direct win', recovery:'MG1 WIN', loss:'Final loss'};
const marketName = value => t(value === 'otc' ? 'Quotex OTC' : 'Global Market');
const marketType = value => value === 'otc' ? 'otc' : 'global';
const archiveKeys = () => Object.keys(archives).map(value => JSON.parse(value));
const chartOptions = list => ({zone:prefs.zone, overlays, marks:prefs.marks, signals:list});
function message(value) {
  text('toast', value);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4200);
}
function assetOptions() {
  const native = marketType(market) === 'global' ? Object.keys(assets).map(name => JSON.stringify(['global', name])) : otcSymbols.map(name=>JSON.stringify(['otc',name]));
  return [...new Set([...native, ...archiveKeys().filter(([m]) => marketType(m) === marketType(market)).map(([m, a]) => JSON.stringify([m,a]))])];
}
function controls() {
  for (const button of $('markets').children) {
    button.textContent = marketName(button.dataset.market);
    button.setAttribute('aria-pressed', String(button.dataset.market === marketType(market)));
  }
  const keys = assetOptions();
  if (!keys.includes(JSON.stringify([market, asset]))) {
    [market, asset] = keys.length ? JSON.parse(keys[0]) : [marketType(market), ''];
  }
  const select = $('asset');
  select.replaceChildren();
  if (marketType(market) === 'global') {
    for (const [label, pairs] of Object.entries(assetGroups)) {
      const group = document.createElement('optgroup');
      group.label = t(label);
      for (const pair of Object.keys(pairs)) group.append(new Option(pair, JSON.stringify(['global', pair])));
      select.append(group);
    }
    const archiveGroup = document.createElement('optgroup');
    archiveGroup.label = t('Historical CSV');
    for (const value of keys) {
      const [source, pair] = JSON.parse(value);
      if (source === 'archive') archiveGroup.append(new Option(pair + ' · CSV', value));
    }
    if (archiveGroup.children.length) select.append(archiveGroup);
  } else {
    for (const value of keys) select.append(new Option(JSON.parse(value)[1], value));
  }
  if (!keys.length) select.append(new Option(t('No supported assets'), ''));
  select.value = keys.length ? JSON.stringify([market, asset]) : '';
  const available = market === 'global' ? liveIntervals : market === 'otc' && otcSymbols.includes(asset) ? otcIntervals : archiveKeys().filter(([m,a]) => m === market && a === asset).map(([, ,i]) => i).sort((a,b) => a-b);
  if (available.length && !available.includes(interval)) interval = available.includes(60) ? 60 : available[0];
  options('interval', available.length ? available : [''], value => intervals[value] ?? placeholder, available.length ? interval : '');
  $('interval').disabled = !available.length;
}
function displayStatus() {
  $('dot').className = status === 'live' ? 'live' : '';
  text('connection', t(status));
  text('updated', updated ? clock(updated) : '');
}
function line(label, value) {
  const row = element('div', '', 'data-line');
  row.append(element('span', t(label)), element('b', String(value)));
  return row;
}
function table(id, headers, rows, empty = 'No signals') {
  if (!rows.length) {
    $(id).replaceChildren(element('div', t(empty), 'table-empty'));
    return;
  }
  const table = element('table'), head = table.createTHead().insertRow();
  for (const header of headers) head.append(element('th', t(header)));
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) {
      const cell = row.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? placeholder;
    }
  }
  $(id).replaceChildren(table);
}
const columns = ['#','Time','Market','Asset','Interval','Direction','Price','First attempt','MG1','Result'];
function signalRows(list) {
  return list.map(s => [s.time,clock(s.time + s.interval),marketName(s.market),s.asset,intervals[s.interval],s.direction,price(s.price),
    s.first ? t(s.first) : placeholder,s.first === 'loss' ? t(resultNames[s.result]) : placeholder,t(resultNames[s.result])]);
}
function metrics(id, pairs) {
  $(id).replaceChildren(...pairs.map(([label,value]) => {
    const item = element('div', t(label));
    item.append(element('b', String(value)));
    return item;
  }));
}
function refreshChart() {
  const visible = forming && forming.time > (bars.at(-1)?.time ?? 0) ? [...bars, forming] : bars;
  chart.set(visible, chartOptions(signals));
  text('chartAsset', asset || marketName(market));
  text('source', market === 'global' ? 'KRAKEN' : market==='otc' && otcEnabled && bars.length ? 'OTCHARTS · QUOTEX (UNVERIFIED)' : asset && bars.length ? 'CSV' : 'OTC · NOT CONNECTED');
  text('quote', price(visible.at(-1)?.close));
  text('chartCount', bars.length + ' ' + t('candles'));
  text('chartZone', prefs.zone);
  $('empty').hidden = Boolean(visible.length);
  const isOtc = market === 'otc';
  const notice = element('div', '', 'empty-notice');
  notice.append(element('strong',t(isOtc ? 'Quotex OTC chart' : 'No candles loaded')), element('span',t(isOtc ? 'otcNote' : 'globalNote')));
  if (isOtc && !visible.length) {
    const official = element('a', t('Open official Quotex'), 'gold-button');
    official.href = 'https://quotex.com/ar/trade';
    official.target = '_blank';
    official.rel = 'noopener noreferrer';
    const importButton = element('button', t('Import OHLC'));
    importButton.type = 'button';
    importButton.onclick = () => $('openImport').click();
    const actions = element('div', '', 'empty-actions');
    actions.append(official, importButton);
    notice.append(actions);
  }
  $('empty').replaceChildren(notice);
  countdown();
}
function countdown() {
  const remaining = forming?.time + interval - Math.floor(Date.now() / 1000);
  text('countdown', remaining > 0 && market === 'global' ? t('Candle closes in') + ' ' + Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2,'0') : '');
}
function logList() {
  const q = $('logSearch').value.trim().toLowerCase(), direction = $('logDirection').value;
  const list = signals.filter(s => (!direction || s.direction === direction) && signalRows([s])[0].join(' ').toLowerCase().includes(q));
  return $('logOrder').value === 'new' ? list.reverse() : list;
}
function renderLog() { table('log', columns, signalRows(logList())); }
function renderSignals() {
  const last = signals.at(-1);
  text('latest', last?.direction ?? placeholder);
  text('signalNote', last ? t('Confirmed') : t('No signals'));
  $('signalDetails').replaceChildren(...[['Time', last ? clock(last.time + interval) : placeholder],
    ['First attempt',last?.first ? t(last.first):placeholder],['MG1',last?.first === 'loss' ? t(resultNames[last.result]):placeholder],
    ['Result',last ? t(resultNames[last.result]):placeholder]].map(([label,value]) => line(label,value)));
  $('statsDates').hidden = $('statsPeriod').value !== 'custom';
  let range = [], rangeNote = '';
  try {
    const [start,end] = dateBounds('statsPeriod','statsFrom','statsTo');
    range = signals.filter(item => item.time >= start && item.time < end);
    const samples = bars.filter(item => item.time >= start && item.time < end);
    if (samples.length) rangeNote = samples.length + ' ' + t('candles') + ' · ' + clock(samples[0].time) + ' — ' + clock(samples.at(-1).time);
  } catch (error) { rangeNote = error.message; }
  const s = statistics(range);
  $('stats').replaceChildren(element('small',t('Overall win rate')), element('div',rate(s.rate),'rate'),
    ...[['Total signals',s.total],['Direct wins',s.direct],['MG1 wins',s.recovery],['Total wins',s.wins],
      ['Final losses',s.losses],['Completed',s.completed],['Pending',s.pending],
      ['Direct win rate',rate(s.directRate)],['MG1 recovery rate',rate(s.recoveryRate)]].map(([label,value]) => line(label,bars.length ? value : placeholder)),
    element('small',rangeNote), element('p',t('Win rate differs from financial return.')));
  renderLog();
}
function playAlert(event, signal) {
  if (!prefs.alerts || document.hidden && !('Notification' in window)) return;
  const id = signal.id + ':' + event;
  if (alerted.has(id)) return;
  alerted.add(id);
  save('alerts', [...alerted].slice(-5000));
  const note = signal.asset + ' · ' + t(resultNames[event] ?? event);
  message(note);
  if ('Notification' in window && Notification.permission === 'granted') {
    try { new Notification('Ahmed SAL Trading', { body:note, tag:id }); } catch {}
  }
  if (!audio || audio.state !== 'running' || prefs.volume === 0) return;
  const freq = {BUY:[600,820],SELL:[520,340],mg1:[460,460],direct:[580,760],recovery:[760,940],loss:[330,220]}[event];
  for (const [i,hz] of freq.entries()) {
    const node = audio.createOscillator(), gain = audio.createGain(), start = audio.currentTime + i * .115;
    node.frequency.value = hz; gain.gain.setValueAtTime(.12 * prefs.volume,start);
    gain.gain.exponentialRampToValueAtTime(.0001,start+.105);
    node.connect(gain).connect(audio.destination); node.start(start); node.stop(start+.11);
  }
}
function assignClosed(data, alert) {
  const last = bars.at(-1)?.time;
  bars = data;
  signals = evaluate(bars, context());
  if (alert && last != null) {
    for (const s of signals) {
      if (s.time > last) playAlert(s.direction,s);
      if (s.first === 'loss' && s.firstTime > last) playAlert('mg1',s);
      if (s.endTime > last) playAlert(s.result,s);
    }
  }
  renderSignals();
  if (!$('paper').hidden) renderPaper();
}
// Read-only Quotex feed. Worker hides OTCharts credential and forwards provider JSON / SSE.
// Never treat third-party candles as independently verified broker candles.
function startOtcFeed(version) {
  const base=otcProxy.replace(/\/$/,'');
  const controller=new AbortController();
  let stream, lastTick=0;
  stopFeed=()=>{controller.abort();stream?.close();};
  const hint=value=>{ if ($('otcFeedHint')) $('otcFeedHint').textContent=value; };
  const endpoint=(path)=>base+path+'?symbol='+encodeURIComponent(asset)+'&tf='+interval;
  status='loading';displayStatus();hint('جارٍ جلب الشموع التاريخية من خدمة OTCharts الخارجية…');
  (async()=>{
    try {
      const response=await fetch(endpoint('/candles'),{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw new Error('HTTP '+response.status+' — تأكد من Worker ومفتاح API والحصة');
      const result=await response.json();
      if(!Array.isArray(result.candles)||!result.candles.length)throw new Error('لا تتوفر شموع لهذا الزوج');
      const normalized=result.candles.map(bar=>({time:Number(bar.time),open:Number(bar.open),high:Number(bar.high),low:Number(bar.low),close:Number(bar.close)}))
        .filter(bar=>Number.isSafeInteger(bar.time)&&bar.time>0&&[bar.open,bar.high,bar.low,bar.close].every(Number.isFinite)&&bar.high>=Math.max(bar.open,bar.close,bar.low)&&bar.low<=Math.min(bar.open,bar.close))
        .sort((x,y)=>x.time-y.time).filter((bar,i,all)=>i===0||bar.time!==all[i-1].time);
      if(version!==epoch||controller.signal.aborted)return;
      const now=Math.floor(Date.now()/1000);
      const closed=normalized.filter(bar=>bar.time+interval<=now);
      forming=normalized.find(bar=>bar.time+interval>now);
      assignClosed(closed,false);
      updated=Date.now()/1000;status='archive';displayStatus();refreshChart();
      const gaps=Number(result.gaps?.missingBars)||0;
      hint('تم تحميل '+closed.length+' شمعة مغلقة من OTCharts؛ الفجوات المبلّغ عنها: '+gaps+'. المطابقة مع كوتكس غير مثبتة. محاولة بدء البث…');
      stream=new EventSource(endpoint('/stream'));
      stream.addEventListener('connected',()=>{if(version!==epoch)return;status='live';displayStatus();hint('بث أسعار OTCharts متصل (غير رسمي). تتم إشارات المؤشر بعد إغلاق الشمعة فقط.');});
      stream.addEventListener('tick',event=>{
        if(version!==epoch||controller.signal.aborted)return;
        let tick;try{tick=JSON.parse(event.data);}catch{return;}
        if(tick.symbol!==asset)return;
        const stamp=Number(tick.time),p=Number(tick.price);
        if(!Number.isFinite(stamp)||!Number.isFinite(p)||stamp<=0||p<=0||stamp<lastTick)return;
        lastTick=stamp;
        const time=Math.floor(stamp/interval)*interval;
        if(time<=(bars.at(-1)?.time??0))return;
        if(forming&&time>forming.time){
          // A candle is finalized only when the next interval gets a tick.
          assignClosed([...bars,forming].slice(-1500),true);
          forming=undefined;
        }
        if(!forming || time>forming.time)forming={time,open:p,high:p,low:p,close:p};
        else if(time===forming.time){forming.high=Math.max(forming.high,p);forming.low=Math.min(forming.low,p);forming.close=p;}
        updated=Date.now()/1000;status='live';displayStatus();refreshChart();
      });
      stream.addEventListener('replaced',()=>{status='reconnecting';displayStatus();hint('خدمة البيانات استبدلت اتصال البث؛ قد يكون هناك اتصال آخر بنفس الحساب.');});
      stream.onerror=()=>{if(version!==epoch||controller.signal.aborted)return;status='reconnecting';displayStatus();hint('تعذر استمرار بث OTCharts. قد لا تدعم خطتك SSE (الخطة المجانية لا تدعمه). لا يتم توليد شموع مصطنعة.');};
    }catch(error){
      if(controller.signal.aborted||version!==epoch)return;
      status='unavailable';displayStatus();hint('فشل الاتصال: '+error.message+'. تحقق من إعداد خدمة الشموع ثم أعد الاتصال.');
    }
  })();
}

function load() {
  $('otcLivePanel').hidden=market!=='otc';
  controls();
  const version = ++epoch;
  stopFeed?.();
  bars = []; forming = undefined; updated = undefined; tested = false; stopReplay();
  status = market === 'global' ? 'loading' : archives[key()] ? 'archive' : 'offline';
  updated = archives[key()]?.at(-1)?.time;
  displayStatus();
  assignClosed(archives[key()] ?? [],false);
  refreshChart();
  chart.fit();
  if (!$('backtest').hidden) renderTest();
  if (!$('scanner').hidden) {
    renderScanner();
    refreshScanner();
  }
  if (market === 'otc') {
    $('otcLivePanel').hidden=false;
    if (otcEnabled && otcProxy && otcSymbols.includes(asset)) startOtcFeed(version);
    else $('otcFeedHint').textContent='لم يتم اتصال شموع كوتكس بعد. أنشئ خدمة Worker بمفتاح OTCharts ثم أدخل رابطها أعلاه واضغط اتصال. يمكن أيضًا استيراد OHLC.';
    return;
  }
  const controller = new AbortController();
  let inFlight = false, periodic, stopSocket, socketLive = false;
  async function refresh() {
    if (inFlight || version !== epoch) return;
    inFlight = true;
    try {
      const data = await history(asset,interval,AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]));
      if (version !== epoch) return;
      cache.set(key(), { ...data, at: Date.now() / 1000 });
      if (!forming || !socketLive || data.current?.time > forming.time) forming = data.current;
      assignClosed(data.candles,true);
      updated = Date.now() / 1000;
      status = socketLive ? 'live' : 'reconnecting';
      displayStatus();
      refreshChart();
      if (!$('scanner').hidden) renderScanner();
    } catch {
      if (version !== epoch) return;
      status = socketLive ? 'live' : navigator.onLine ? 'unavailable' : 'offline';
      displayStatus();
    } finally { inFlight = false; }
  }
  stopFeed = () => { controller.abort(); stopSocket?.(); clearInterval(periodic); };
  refresh();
  periodic = setInterval(refresh, 30000);
  stopSocket = connect(asset, interval, {
    snapshot:refresh,
    state(value) { socketLive = value === 'live'; status = value; displayStatus(); },
    update(bar) {
      if (bar.time <= (bars.at(-1)?.time ?? 0) || bar.time < (forming?.time ?? 0)) return;
      const boundary = bar.time > (forming?.time ?? 0);
      forming = bar; updated = Date.now() / 1000;
      displayStatus(); refreshChart();
      if (boundary) refresh();
    },
  });
}
function renderScanner() {
  const filter = $('scanSearch').value.trim().toLowerCase(), direction = $('scanDirection').value;
  const records = assetOptions().map(value => JSON.parse(value)).filter(([,a]) => a.toLowerCase().includes(filter));
  const rows = [];
  for (const [m,a] of records) {
    const k = datasetKey(m,a,interval), data = cache.get(k), archive = archives[k];
    const active = m === market && a === asset;
    const list = active ? signals : evaluate(archive ?? data?.candles ?? [], {market:m,asset:a,interval});
    const last = list.at(-1), s = statistics(list);
    if (direction && last?.direction !== direction) continue;
    const button = element('button', a);
    button.onclick = () => { market=m; asset=a; location.hash='terminal'; load(); };
    rows.push([button,marketName(m),intervals[interval],price((active ? forming ?? bars.at(-1) : data?.current ?? archive?.at(-1))?.close),
      last?.direction,last ? clock(last.time+interval):placeholder,last?.first === 'loss' ? 'MG1' : placeholder,last ? t(resultNames[last.result]):placeholder,
      rate(s.rate),(active ? bars.length : archive?.length || data?.candles.length) ? s.completed : placeholder,active ? t(status) : archive ? t('archive') : data ? clock(data.at) : t('Waiting for data')]);
  }
  table('scan',['Asset','Market','Interval','Price','Direction','Time','MG1','Result','Overall win rate','Completed','Data status'],rows,'No matching assets');
}
async function refreshScanner() {
  if (scanBusy || marketType(market) !== 'global') return;
  scanBusy = true; $('scanRefresh').disabled = true;
  const selected = interval;
  try {
    if (!liveIntervals.includes(selected)) return;
    for (const name of Object.keys(assets)) {
      if ($('scanner').hidden || marketType(market) !== 'global' || interval !== selected) break;
      const id = datasetKey('global',name,selected);
      if (Date.now() / 1000 - (cache.get(id)?.at ?? 0) < 30) continue;
      try {
        cache.set(id, { ...(await history(name,selected,AbortSignal.timeout(6000))), at:Date.now()/1000 });
      } catch {}
      if (!$('scanner').hidden) renderScanner();
      await new Promise(resolve => setTimeout(resolve,1100));
    }
  } finally {
    scanBusy = false;
    $('scanRefresh').disabled = false;
    if (!$('scanner').hidden && interval !== selected) refreshScanner();
  }
}
function dateBounds(period = 'period', from = 'from', to = 'to') {
  const mode = $(period).value;
  if (mode === 'all') return [-Infinity,Infinity];
  if (mode === 'custom') {
    const start = Date.parse($(from).value)/1000, end = Date.parse($(to).value)/1000 + 86400;
    if (!(start < end)) throw new Error(t('Choose dates'));
    return [start,end];
  }
  const end = (Math.floor(Date.now()/86400000)+1)*86400;
  return [end - Number(mode)*86400,end];
}
function testList() {
  const visible = replayCount === null ? testBars : testBars.slice(0,replayCount);
  return evaluate([...prefixBars, ...visible],context()).filter(s => s.time >= (testBars[0]?.time ?? Infinity));
}
function runTest() {
  stopReplay();
  try {
    const [start,end] = dateBounds();
    testBars=bars.filter(bar=>bar.time>=start && bar.time<end);
    prefixBars=bars.filter(bar=>bar.time<start);
    tested=true; replayChart.fit(); renderTest();
  } catch(error) { message(error.message); }
}
function renderTest() {
  const visible = !tested ? [] : replayCount === null ? testBars : testBars.slice(0,replayCount);
  const list = tested ? testList() : [], s = statistics(list);
  const note = !tested ? '' : !testBars.length ? t('No historical candles in range') : clock(visible[0]?.time) + ' · ' + clock(visible.at(-1)?.time);
  text('testNote',note);
  metrics('testStats',[['Total signals',visible.length?s.total:placeholder],['Overall win rate',rate(s.rate)],['Direct wins',visible.length?s.direct:placeholder],
    ['MG1 wins',visible.length?s.recovery:placeholder],['Final losses',visible.length?s.losses:placeholder],
    ['Longest win streak',visible.length?s.maxWins:placeholder],['Longest loss streak',visible.length?s.maxLosses:placeholder]]);
  replayChart.set(visible,chartOptions(list));
  table('testLog',columns,signalRows(list));
  text('replayStatus',replayCount === null ? '' : replayCount + ' / ' + testBars.length);
  $('replayStart').disabled = !tested || !testBars.length || replayCount !== null;
  $('replayNext').disabled = $('replayPlay').disabled = replayCount === null || replayCount >= testBars.length;
  $('replayStop').disabled = replayCount === null;
}
function stopReplay() { clearInterval(replayTimer); replayTimer=undefined; replayCount=null; }
function nextBar() {
  if (replayCount === null) return;
  replayCount = Math.min(testBars.length,replayCount + 1);
  if (replayCount === testBars.length) { clearInterval(replayTimer); replayTimer=undefined; }
  renderTest();
}
function renderPaper() {
  const since = prefs.paperSince ?? 0;
  const s = paper(signals.filter(signal=>signal.time+interval>=since),prefs.balance,prefs.stake,prefs.payout/100);
  metrics('paperStats',[['Current balance',price(s.balance)],['Net P/L',price(s.pnl)],['Max drawdown',price(s.drawdown)],['MG1',price(prefs.stake*2)]]);
  equity($('equity'),[prefs.balance,...s.trades.map(row=>row.balance)]);
  table('paperLog',[...columns,'Trade P/L','Balance'],signalRows(s.trades).map((row,i)=>[...row,price(s.trades[i].pnl),price(s.trades[i].balance)]),'No simulated trades');
}
function csv(list) {
  const cell = input => '"' + String(input ?? '').replaceAll('"','""') + '"';
  const rows = list.map(s => [s.id,new Date((s.time+s.interval)*1000).toISOString(),s.market,s.asset,s.interval,s.direction,s.price,s.first,s.result]);
  const content = [['id','confirmed_at_utc','market','asset','interval_seconds','direction','close','first_attempt','result'],...rows].map(row=>row.map(cell).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const download=element('a'); download.href=url; download.download='ahmed-sal-signals.csv'; download.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const headings = {terminal:'Trading terminal',scanner:'Market scanner',backtest:'Historical test',paper:'Paper trading'};
function page() {
  const hash=location.hash.slice(1), name=Object.hasOwn(headings,hash) ? hash : 'terminal';
  for (const id of Object.keys(headings)) $(id).hidden=id!==name;
  for (const link of $('nav').children) {
    if(link.hash==='#'+name) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
  text('title',t(headings[name]));
  if(name==='scanner') { renderScanner(); refreshScanner(); }
  if(name==='backtest') renderTest(); else stopReplay();
  if(name==='paper') renderPaper();
}
function localize() {
  document.documentElement.lang=prefs.language; document.documentElement.dir=prefs.language==='ar'?'rtl':'ltr';
  document.documentElement.dataset.theme=prefs.theme;
  for (const item of document.querySelectorAll('[data-i]')) item.textContent=t(item.dataset.i);
  text('language',prefs.language==='ar'?'English':'العربية');
  $('logSearch').placeholder=t('Search'); $('scanSearch').placeholder=t('Search assets');
  for (const [id,labels] of Object.entries({statsPeriod:['All loaded data','Today','Last 7 days','Last 30 days','Custom'],period:['All loaded data','Today','Last 7 days','Last 30 days','Custom'],theme:['Dark','Light'],logOrder:['Newest','Oldest'],scanDirection:['All directions','BUY','SELL'],logDirection:['All directions','BUY','SELL']})) {
    [...$(id).options].forEach((opt,i)=>{opt.textContent=t(labels[i]);});
  }
  controls(); displayStatus(); refreshChart(); renderSignals(); page();
}
$('markets').onclick = event => {
  const next=event.target.dataset.market;
  if(!next || marketType(market)===next) return;
  market=next; asset=next==='global'?'BTC/USD':'EURUSD_otc'; interval=60; load();
};
$('asset').onchange=()=>{ [market,asset]=JSON.parse($('asset').value); load(); };
$('interval').onchange=()=>{ interval=Number($('interval').value); load(); };
$('language').onclick=()=>{prefs.language=prefs.language==='en'?'ar':'en';save('settings',prefs);localize();};
$('fit').onclick=()=>chart.fit();
$('overlays').onclick=()=>{overlays=!overlays;$('overlays').setAttribute('aria-pressed',String(overlays));refreshChart();};
$('fullscreen').onclick=async()=>{
  try { if(document.fullscreenElement) await document.exitFullscreen(); else await $('chartCard').requestFullscreen(); }
  catch { message(t('Browser fullscreen unavailable')); }
};
$('settings').onclick=()=>{
  $('marks').checked=prefs.marks; $('theme').value=prefs.theme; $('zone').value=prefs.zone; $('volume').value=prefs.volume;
  $('remember').checked=false; $('settingsDialog').showModal();
};
$('settingsForm').onsubmit=event=>{
  event.preventDefault();
  Object.assign(prefs,{marks:$('marks').checked,theme:$('theme').value,zone:$('zone').value,volume:Number($('volume').value)});
  if($('remember').checked) Object.assign(prefs,context());
  save('settings',prefs); $('settingsDialog').close(); localize();
};
$('alerts').setAttribute('aria-pressed',String(prefs.alerts));
$('alerts').onclick=async()=>{
  prefs.alerts=!prefs.alerts; save('settings',prefs); $('alerts').setAttribute('aria-pressed',String(prefs.alerts));
  if(prefs.alerts) {
    try { audio ??= new AudioContext(); await audio.resume(); } catch {}
    if('Notification' in window && Notification.permission==='default') {
      try { await Notification.requestPermission(); } catch {}
    }
  }
  message(t(prefs.alerts?'Alerts enabled':'Alerts disabled'));
};
document.addEventListener('pointerdown',()=>{
  if (!prefs.alerts) return;
  try { audio ??= new AudioContext(); void audio.resume().catch(()=>{}); } catch {}
}, {once:true});
options('importInterval',Object.keys(intervals),value=>intervals[value],60);
$('openImport').onclick=()=>{
  text('importError',''); $('importMarket').value=market==='otc'?'otc':'archive';
  $('importAsset').value=market==='global'?'':asset;
  $('importInterval').value=interval; $('importDialog').showModal();
};
$('importForm').onsubmit=async event=>{
  event.preventDefault();
  const m=$('importMarket').value,a=$('importAsset').value.trim().toUpperCase(),i=Number($('importInterval').value), file=$('importFile').files[0], pasted=$('importPaste').value.trim();
  try {
    if (!/^[A-Z0-9][A-Z0-9 ./_+-]{0,39}$/.test(a) || (!file && !pasted) || (file && file.size>8e6) || pasted.length>8e6) throw new Error('Enter a valid asset and provide CSV file or pasted OHLC rows (max 8 MB)');
    const candidate = {...archives,[datasetKey(m,a,i)]:parseCsv(pasted || await file.text(),i)};
    save('archives',candidate); Object.assign(archives,candidate);
    market=m;asset=a;interval=i; $('importForm').reset(); $('importDialog').close(); load();
    message(t('Historical data imported'));
  } catch(error) { text('importError',error.message); }
};
for (const button of document.querySelectorAll('[data-close]')) button.onclick=()=>$(button.dataset.close).close();
for (const id of ['statsPeriod','statsFrom','statsTo']) $(id).onchange=renderSignals;
$('logSearch').oninput=renderLog; $('logDirection').onchange=renderLog; $('logOrder').onchange=renderLog; $('exportLog').onclick=()=>csv(logList());
$('scanSearch').oninput=renderScanner; $('scanDirection').onchange=renderScanner; $('scanRefresh').onclick=refreshScanner;
$('runTest').onclick=runTest; $('exportTest').onclick=()=>tested?csv(testList()):message(t('Run a test to export results'));
$('replayStart').onclick=()=>{replayCount=1;replayChart.fit();renderTest();};
$('replayNext').onclick=nextBar;
$('replayPlay').onclick=()=>{if(replayTimer){clearInterval(replayTimer);replayTimer=undefined;}else replayTimer=setInterval(nextBar,500);};
$('replayStop').onclick=()=>{stopReplay();renderTest();};
for(const field of ['balance','stake','payout']) {
  $(field).value=prefs[field];
  $(field).onchange=()=>{
    if(!$(field).validity.valid || $(field).value==='') {$(field).value=prefs[field];return;}
    prefs[field]=Number($(field).value);save('settings',prefs);renderPaper();
  };
}
$('resetPaper').onclick=()=>{prefs.paperSince=Date.now()/1000;save('settings',prefs);renderPaper();};
new ResizeObserver(()=>{if(!$('paper').hidden)renderPaper();}).observe($('equity'));
$('otcProxy').value=otcProxy;
$('otcConnect').onclick=()=>{
  const value=$('otcProxy').value.trim().replace(/\/$/,'');
  try{
    const url=new URL(value);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error();
  }catch{message('أدخل رابط HTTPS صالحًا لخدمة Worker، دون مفاتيح أو معاملات');return;}
  otcProxy=value;save('otcProxy',value);otcEnabled=true;
  if(market!=='otc'){market='otc';asset='EURUSD_otc';interval=60;}
  load();
};
$('otcDisconnect').onclick=()=>{otcEnabled=false;stopFeed?.();stopFeed=undefined;status='offline';displayStatus();$('otcFeedHint').textContent='تم فصل البث. لا تظهر أي أسعار OTC حية.';};

window.addEventListener('hashchange',page);
window.addEventListener('online',()=>{if(market==='global')load();});
window.addEventListener('offline',()=>{if(market==='global'){status='offline';displayStatus();}});
setInterval(countdown,1000);
localize();
load();
