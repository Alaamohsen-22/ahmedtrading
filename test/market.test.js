import test from 'node:test';
import assert from 'node:assert/strict';
import { assetGroups, history, connect, datasetKey } from '../src/market.js';

test('Kraken REST isolates the running candle and rejects unsupported timeframes', async t => {
  const fetch = t.mock.method(globalThis,'fetch',async url => {
    assert.equal(url.origin, 'https://api.kraken.com');
    assert.equal(url.searchParams.get('pair'),'XBTUSD');
    assert.equal(url.searchParams.get('interval'),'1');
    return {ok:true,json:async()=>({error:[],result:{XXBTZUSD:[
      [1700000040,'10','14','9','12'],[1700000100,'12','15','11','13'],
    ],last:1700000100}})};
  });
  const { candles,current } = await history('BTC/USD',60);
  assert.equal(candles.length,1);
  assert.equal(candles[0].close,12);
  assert.equal(current.close,13);
  await assert.rejects(history('BTC/USD',15));
  assert.equal(fetch.mock.callCount(),1);
  assert.notEqual(datasetKey('otc','BTC/USD',60),datasetKey('global','BTC/USD',60));
});

test('WebSocket subscribes, forwards OHLC, and suppresses reconnect after stop', t => {
  let socket;
  class Socket {
    constructor(url) { socket=this; assert.equal(url,'wss://ws.kraken.com/v2'); }
    send(message) { this.request=JSON.parse(message); }
    close() { this.onclose(); }
  }
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Socket;
  t.after(() => { globalThis.WebSocket = original; });
  const states=[], closed=[], updates=[];
  const stop=connect('EUR/JPY',300,{state:value=>states.push(value),snapshot:()=>closed.push(true),update:bar=>updates.push(bar)});
  t.after(stop);
  socket.onopen();
  assert.deepEqual(socket.request.params,{channel:'ohlc',symbol:['EUR/JPY'],interval:5,snapshot:true});
  socket.onmessage({data:JSON.stringify({method:'subscribe',success:true})});
  socket.onmessage({data:JSON.stringify({channel:'ohlc',data:[{interval_begin:'2023-11-14T22:15:00Z',open:4,high:7,low:3,close:5}]})});
  stop();
  assert.deepEqual(states,['live']);
  assert.equal(closed.length,1);
  assert.equal(updates[0].time,1700000100);
  assert.equal(updates[0].close,5);
});

test('Forex pairs request Kraken OHLC under their own identifiers', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    const pair = url.searchParams.get('pair');
    return { ok: true, json: async () => ({ error: [], result: {
      [pair]: [[1700000040, '1.06', '1.08', '1.05', '1.07'], [1700000100, '1.07', '1.09', '1.06', '1.08']],
      last: 1700000100,
    } }) };
  });
  const pairs = Object.keys(assetGroups.Forex);
  assert.equal(pairs.length, 12);
  for (const pair of pairs) {
    const { candles, current } = await history(pair, 60);
    const url = fetch.mock.calls.at(-1).arguments[0];
    assert.equal(url.searchParams.get('pair'), pair.replace('/', ''));
    assert.equal(candles[0].close, 1.07);
    assert.equal(current.close, 1.08);
  }
  await assert.rejects(history('EUR/USD OTC', 60));
});
