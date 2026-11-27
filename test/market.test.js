import test from 'node:test';
import assert from 'node:assert/strict';
import { history, connect, datasetKey } from '../src/market.js';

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
  const stop=connect('ETH/USD',300,{state:value=>states.push(value),snapshot:()=>closed.push(true),update:bar=>updates.push(bar)});
  t.after(stop);
  socket.onopen();
  assert.deepEqual(socket.request.params,{channel:'ohlc',symbol:['ETH/USD'],interval:5,snapshot:true});
  socket.onmessage({data:JSON.stringify({method:'subscribe',success:true})});
  socket.onmessage({data:JSON.stringify({channel:'ohlc',data:[{interval_begin:'2023-11-14T22:15:00Z',open:4,high:7,low:3,close:5}]})});
  stop();
  assert.deepEqual(states,['live']);
  assert.equal(closed.length,1);
  assert.equal(updates[0].time,1700000100);
  assert.equal(updates[0].close,5);
});
