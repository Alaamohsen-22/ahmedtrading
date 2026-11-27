export const strategy = Object.freeze({
  cooldown: 5,
  signal({ open, high, low, close }, { atr10, momentum }) {
    const range = high - low;
    if (atr10 === null || momentum === null || range <= atr10 || range <= 0) return null;
    if (close > open && momentum > 100 && (close - low) / range >= 0.7) return 'BUY';
    if (close < open && momentum < 100 && (high - close) / range >= 0.7) return 'SELL';
    return null;
  },
  wins(direction, { open, close }) {
    return direction === 'BUY' ? close > open : close < open;
  },
});

export function normalize(candles) {
  const unique = new Map();
  for (const candle of candles) {
    const { time, open, high, low, close } = candle;
    if (!Number.isSafeInteger(time) || time <= 0 ||
        ![open, high, low, close].every(Number.isFinite) ||
        high < Math.max(open, close, low) || low > Math.min(open, close)) {
      throw new Error('Invalid OHLC row');
    }
    unique.set(time, { time, open, high, low, close });
  }
  return [...unique.values()].sort((a, b) => a.time - b.time);
}

export function parseCsv(csv, interval, now = Date.now() / 1000) {
  const [header, ...rows] = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const cols = header.toLowerCase().split(',').map(value => value.trim());
  const keys = ['time', 'open', 'high', 'low', 'close'];
  if (keys.some(key => !cols.includes(key)) || !rows.length || rows.length > 50000) {
    throw new Error('Expected time,open,high,low,close and 1–50,000 rows');
  }
  const candles = normalize(rows.map((line, index) => {
    const fields = line.split(',').map(value => value.trim().replace(/^"|"$/g, ''));
    const values = keys.map(key => fields[cols.indexOf(key)]);
    if (values.some(value => !value)) throw new Error('Missing value on row ' + (index + 2));
    const stamp = values.shift();
    const time = /^\d{10}$/.test(stamp) ? Number(stamp) :
      /^\d{13}$/.test(stamp) ? Number(stamp) / 1000 :
      /(?:Z|[+-]\d{2}:\d{2})$/i.test(stamp) ? Date.parse(stamp) / 1000 : NaN;
    const [open, high, low, close] = values.map(Number);
    return { time, open, high, low, close };
  }));
  const start = candles[0].time;
  if (candles.some(({ time }) => (time - start) % interval || time + interval > now)) {
    throw new Error('Candle alignment or closing time does not match the selected interval');
  }
  return candles;
}

function moving(values, length, type) {
  let sum = 0;
  let previous;
  return values.map((value, i) => {
    if (type === 'ema') {
      const alpha = 2 / (length + 1);
      previous = previous === undefined ? value : alpha * value + (1 - alpha) * previous;
      return previous;
    }
    if (type === 'rma' && i >= length) {
      const alpha = 1 / length;
      previous = alpha * value + (1 - alpha) * previous;
      return previous;
    }
    sum += value;
    if (i >= length) sum -= values[i - length];
    if (i < length - 1) return null;
    previous = sum / length;
    return previous;
  });
}

export function indicators(candles) {
  const close = candles.map(candle => candle.close);
  const tr = candles.map(({ high, low }, i) => i
    ? Math.max(high - low, Math.abs(high - close[i - 1]), Math.abs(low - close[i - 1]))
    : high - low);
  return {
    ema: moving(close, 50, 'ema'),
    sma: moving(close, 20, 'sma'),
    atr10: moving(tr, 10, 'rma'),
    atr14: moving(tr, 14, 'rma'),
    momentum: close.map((value, i) => i < 5 || close[i - 5] === 0 ? null : (value / close[i - 5]) * 100),
  };
}

export function evaluate(candles, context, rules = strategy) {
  const series = indicators(candles);
  const signals = [];
  let active;
  let lastIndex = -Infinity;
  for (const [i, candle] of candles.entries()) {
    if (active) {
      const win = rules.wins(active.direction, candle);
      if (active.result === 'pending') {
        active.firstTime = candle.time;
        active.first = win ? 'win' : 'loss';
        active.result = win ? 'direct' : 'mg1';
      } else {
        active.result = win ? 'recovery' : 'loss';
      }
      if (active.result !== 'mg1') {
        active.endTime = candle.time;
        active = undefined;
      }
    }
    if (active || i - lastIndex <= rules.cooldown) continue;
    const values = { atr10: series.atr10[i], momentum: series.momentum[i] };
    const direction = rules.signal(candle, values);
    if (direction !== 'BUY' && direction !== 'SELL') continue;
    lastIndex = i;
    active = {
      ...context, id: JSON.stringify([context.market, context.asset, context.interval, candle.time]),
      time: candle.time, price: candle.close, direction, result: 'pending',
    };
    signals.push(active);
  }
  return signals;
}

export function statistics(signals) {
  let direct = 0, recovery = 0, losses = 0, winRun = 0, lossRun = 0, maxWins = 0, maxLosses = 0;
  for (const { result } of signals) {
    if (result === 'direct') direct++;
    else if (result === 'recovery') recovery++;
    else if (result === 'loss') losses++;
    else continue;
    winRun = result === 'loss' ? 0 : winRun + 1;
    lossRun = result === 'loss' ? lossRun + 1 : 0;
    maxWins = Math.max(maxWins, winRun);
    maxLosses = Math.max(maxLosses, lossRun);
  }
  const wins = direct + recovery;
  const completed = wins + losses;
  return { total: signals.length, direct, recovery, losses, wins, completed,
    pending: signals.length - completed, maxWins, maxLosses,
    directRate: completed ? direct / completed : null,
    recoveryRate: recovery + losses ? recovery / (recovery + losses) : null,
    rate: completed ? wins / completed : null };
}

export function paper(signals, initial, stake, payout) {
  let balance = initial, peak = initial, drawdown = 0;
  const trades = [];
  for (const signal of signals) {
    const { result } = signal;
    if (!['direct', 'recovery', 'loss'].includes(result)) continue;
    // Reserve both attempts up front for each simulated historical cycle.
    if (balance < 3 * stake) continue;
    const raw = result === 'direct' ? stake * payout : result === 'recovery' ? stake * (2 * payout - 1) : -3 * stake;
    const pnl = Math.round(raw * 100) / 100;
    balance = Math.round((balance + pnl) * 100) / 100;
    peak = Math.max(peak, balance);
    drawdown = Math.max(drawdown, peak - balance);
    trades.push({ ...signal, pnl, balance });
  }
  return { balance, drawdown, trades, pnl: Math.round((balance - initial) * 100) / 100 };
}
