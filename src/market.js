import { normalize } from './engine.js';
export const assetGroups = {
  Forex: {
    'EUR/USD': 'EURUSD',
    'GBP/USD': 'GBPUSD',
    'USD/JPY': 'USDJPY',
    'AUD/USD': 'AUDUSD',
    'USD/CAD': 'USDCAD',
    'USD/CHF': 'USDCHF',
    'EUR/GBP': 'EURGBP',
    'EUR/JPY': 'EURJPY',
    'EUR/AUD': 'EURAUD',
    'EUR/CAD': 'EURCAD',
    'EUR/CHF': 'EURCHF',
    'AUD/JPY': 'AUDJPY',
  },
  Crypto: { 'BTC/USD': 'XBTUSD', 'ETH/USD': 'ETHUSD', 'SOL/USD': 'SOLUSD', 'XRP/USD': 'XRPUSD' },
};
export const assets = { ...assetGroups.Forex, ...assetGroups.Crypto };
export const intervals = { 5:'5s', 15:'15s', 30:'30s', 60:'1m', 180:'3m', 300:'5m', 900:'15m', 1800:'30m', 3600:'1h', 14400:'4h', 86400:'1D' };
export const liveIntervals = [60, 300, 900, 1800, 3600, 14400, 86400];
export const datasetKey = (market, asset, interval) => JSON.stringify([market, asset, Number(interval)]);
export async function history(asset, interval, signal) {
  if (!Object.hasOwn(assets, asset) || !liveIntervals.includes(interval)) throw new Error('Unsupported Kraken feed');
  const url = new URL('https://api.kraken.com/0/public/OHLC');
  url.search = new URLSearchParams({ pair: assets[asset], interval: interval / 60 });
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Kraken HTTP ' + response.status);
  const json = await response.json();
  if (json.error?.length) throw new Error(json.error.join(', '));
  const rows = Object.entries(json.result).find(([key]) => key !== 'last')[1];
  const candles = normalize(rows.map(([time, open, high, low, close]) =>
    ({ time, open: +open, high: +high, low: +low, close: +close })));
  return { candles: candles.slice(0, -1), current: candles.at(-1) };
}

export function connect(asset, interval, { update, state, snapshot }) {
  let stopped = false, timer, watchdog, socket, delay = 1000;
  function open() {
    socket = new WebSocket('wss://ws.kraken.com/v2');
    const ping = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => socket.close(), 20000);
    };
    ping();
    socket.onopen = () => socket.send(JSON.stringify({
      method: 'subscribe', params: { channel: 'ohlc', symbol: [asset], interval: interval / 60, snapshot: true },
    }));
    socket.onmessage = event => {
      ping();
      const message = JSON.parse(event.data);
      if (message.method === 'subscribe') {
        if (!message.success) { socket.close(); return; }
        delay = 1000;
        state('live');
        snapshot();
      }
      if (message.channel !== 'ohlc') return;
      for (const row of message.data) {
        const time = Date.parse(row.interval_begin) / 1000;
        const { open, high, low, close } = row;
        const [bar] = normalize([{ time, open, high, low, close }]);
        update(bar);
      }
    };
    socket.onerror = () => socket.close();
    socket.onclose = () => {
      clearTimeout(watchdog);
      if (stopped) return;
      state('reconnecting');
      timer = setTimeout(open, delay);
      delay = Math.min(delay * 2, 30000);
    };
  }
  open();
  return () => { stopped = true; clearTimeout(timer); clearTimeout(watchdog); socket.close(); };
}
