import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, parseCsv, indicators, evaluate, statistics, paper } from '../src/engine.js';

const time = 1700000040;
const candle = (i, open, close) => ({ time: time + i * 60, open, close, high: Math.max(open,close)+1, low: Math.min(open,close)-1 });
const context = {market:'otc',asset:'EUR/USD OTC',interval:60};
const fixtureRules = {
  cooldown: 4,
  signal: ({open}) => open === 100 ? 'BUY' : open === 200 ? 'SELL' : null,
  wins: (direction, {open,close}) => direction === 'BUY' ? close > open : close < open,
};

test('OHLC files normalize duplicate candles, preserve UTC and reject unfinished or misaligned bars', () => {
  const input = 'time,open,high,low,close\n' + time + ',10,12,9,11\n' + (time+60) + ',11,13,10,12\n' + time + ',10,13,9,12';
  assert.deepEqual(parseCsv(input,60,time+120).map(bar=>bar.close),[12,12]);
  assert.throws(()=>parseCsv(input,60,time+61));
  assert.throws(()=>parseCsv(input,300,time+600));
  assert.throws(()=>normalize([{...candle(0,5,6),high:4}]));
  assert.equal(parseCsv('time,open,high,low,close\n' + new Date(time*1000).toISOString() + ',10,12,9,11',60,time+60)[0].time,time);
});

test('EMA, SMA, Momentum and Wilder ATR warm-up and price gaps', () => {
  const bars = Array.from({length:22}, (_,i)=>candle(i,20+i,20+i));
  bars[14] = candle(14,40,40);
  const s = indicators(bars);
  assert.equal(s.ema[0],20);
  assert.ok(Math.abs(s.ema[1]-(20+2/51))<1e-12);
  assert.equal(s.sma[18],null);
  assert.equal(s.sma[19],29.8);
  assert.equal(s.atr10[8],null);
  assert.equal(s.atr10[9],2);
  assert.equal(s.atr14[12],null);
  assert.equal(s.atr14[13],2);
  assert.ok(Math.abs(s.atr10[14] - 2.6) < 1e-12);
  assert.ok(Math.abs(s.atr14[14] - (2*13+8)/14) < 1e-12);
  assert.equal(s.momentum[4],null);
  assert.equal(s.momentum[5],125);
});

test('production strategy cannot signal during ATR warm-up', ()=>{
  assert.deepEqual(evaluate([candle(0,100,101)],context),[]);
});

test('injected fixture exercises both directions, cooldown, doji, closed bars and the MG1 limit', ()=>{
  const bars = [
    [100,101],[9,10],[100,101],[100,101],[100,101],
    [200,199],[10,10],[10,9],[100,101],[100,101],
    [100,101],[10,9],[10,10],[10,11],
    [100,101],[200,199],
  ].map(([open,close],i)=>candle(i,open,close));
  const all = evaluate(bars,context,fixtureRules);
  assert.deepEqual(all.map(s=>s.result),['direct','recovery','loss','pending']);
  assert.deepEqual(all.map(s=>s.direction),['BUY','SELL','BUY','SELL']);
  assert.equal(evaluate(bars.slice(0,6),context,fixtureRules).at(-1).result,'pending');
  assert.equal(evaluate(bars.slice(0,7),context,fixtureRules).at(-1).result,'mg1');
  assert.equal(all[2].endTime,bars[12].time);
  assert.equal(new Set(all.map(s=>s.id)).size,all.length);
  assert.notEqual(all[0].id,evaluate(bars,{...context,market:'global'},fixtureRules)[0].id);
  assert.deepEqual(statistics(all),{
    total:4,direct:1,recovery:1,losses:1,wins:2,completed:3,pending:1,maxWins:2,maxLosses:1,directRate:1/3,recoveryRate:.5,rate:2/3,
  });
});

test('paper payout accounts for the first stake, both losses, insufficient balance and pending trades', ()=>{
  const list = ['direct','recovery','loss','pending','mg1'].map(result=>({result}));
  const s = paper(list,100,1,.8);
  assert.deepEqual(s.trades.map(t=>t.pnl),[.8,.6,-3]);
  assert.equal(s.balance,98.4);
  assert.equal(s.pnl,-1.6);
  assert.equal(s.drawdown,3);
  assert.equal(paper(list,2,1,.8).trades.length,0);
  assert.equal(paper([{result:'recovery'}],10,1,.4).balance,9.8);
});

test('Ahmed SAL production rules reproduce hand-derived Pine outcomes on fixed OHLC', () => {
  const bars = Array.from({length:34}, (_,index)=>candle(index,100,100));
  const replace = (i, open, high, low, close) => {
    bars[i] = {time:time+i*60,open,high,low,close};
  };
  replace(14,100,112,98,110);
  replace(15,109,110,108,109);
  replace(16,109,114,108,113);
  replace(19,104,118,101,116); // Qualifies but is the last skipped candle.
  replace(20,115,117,88,90);
  replace(21,90,91,89,90);
  replace(22,90,91,89,90);
  replace(26,100,122,97,120);
  replace(27,120,122,119,121);
  replace(32,100,102,78,80);
  replace(33,80,81,77,79);
  const index = stamp => (stamp-time)/60;
  const actual = evaluate(bars,context);
  assert.deepEqual(actual.map(s=>[index(s.time),s.direction,s.result,index(s.endTime)]),[
    [14,'BUY','recovery',16],[20,'SELL','loss',22],[26,'BUY','direct',27],[32,'SELL','direct',33],
  ]);
  assert.equal(evaluate(bars.slice(0,15),context)[0].result,'pending');
  assert.equal(evaluate(bars.slice(0,16),context)[0].result,'mg1');
  assert.equal(statistics(actual).rate,.75);
});

test('Ahmed SAL triggers at 70 percent and uses strict ATR, momentum and candle direction', async () => {
  const { strategy } = await import('../src/engine.js');
  const buy = {open:2,high:10,low:0,close:7};
  const sell = {open:6,high:10,low:0,close:3};
  const up = {atr10:9,momentum:101}, down = {atr10:9,momentum:99};
  assert.equal(strategy.signal(buy,up),'BUY');
  assert.equal(strategy.signal(sell,down),'SELL');
  assert.equal(strategy.signal({...buy,close:6.99},up),null);
  assert.equal(strategy.signal({...sell,close:3.01},down),null);
  assert.equal(strategy.signal(buy,{...up,atr10:10}),null);
  assert.equal(strategy.signal(buy,{...up,momentum:100}),null);
  assert.equal(strategy.signal({...buy,open:7},up),null);
  assert.equal(strategy.signal(buy,{...up,momentum:null}),null);
});
