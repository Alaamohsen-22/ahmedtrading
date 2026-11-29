// Cloudflare Worker - OTCharts Quotex read-only proxy. Store OTCHARTS_API_KEY as a Worker secret.
// Configure ALLOWED_ORIGIN to https://alaamohsen-22.github.io (without path).
const ALLOWED = new Set(['EURUSD_otc','GBPUSD_otc','USDJPY_otc','BTCUSD_otc','AUDUSD_otc']);
const FRAMES = new Set([60,120,180,300,600,900,1800,3600,14400,86400]);
export default {
  async fetch(request, env) {
    const origin=request.headers.get('Origin') || '';
    const allowedOrigin=(env.ALLOWED_ORIGIN || 'https://alaamohsen-22.github.io').replace(/\/$/,'');
    const cors={'Access-Control-Allow-Origin':allowedOrigin,'Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
    if(request.method==='OPTIONS') return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
    if(request.method!=='GET')return new Response('Method not allowed',{status:405,headers:cors});
    if(origin && origin!==allowedOrigin)return new Response('Origin forbidden',{status:403,headers:cors});
    if(!env.OTCHARTS_API_KEY)return new Response(JSON.stringify({error:'Worker OTCHARTS_API_KEY secret is not configured'}),{status:503,headers:{...cors,'Content-Type':'application/json'}});
    const url=new URL(request.url), symbol=url.searchParams.get('symbol')||'EURUSD_otc', tf=Number(url.searchParams.get('tf')||60);
    if(!ALLOWED.has(symbol)||!FRAMES.has(tf))return new Response('Unsupported instrument or timeframe',{status:400,headers:cors});
    const path=url.pathname.replace(/\/$/,'');
    if(!['/candles','/stream'].includes(path))return new Response('Not found',{status:404,headers:cors});
    const endpoint=new URL('https://otcharts.com/v1/'+(path==='/stream'?'stream':'candles'));
    endpoint.searchParams.set('venue','quotex');endpoint.searchParams.set('symbol',symbol);
    if(path==='/candles'){endpoint.searchParams.set('tf',String(tf));endpoint.searchParams.set('limit','300');}
    try {
      const upstream=await fetch(endpoint.toString(),{headers:{Authorization:'Bearer '+env.OTCHARTS_API_KEY,Accept:path==='/stream'?'text/event-stream':'application/json'},cf:{cacheTtl:0}});
      const headers={...cors,'Content-Type':upstream.headers.get('Content-Type')||(path==='/stream'?'text/event-stream':'application/json')};
      if(path==='/stream'){headers['X-Accel-Buffering']='no';headers['Connection']='keep-alive';}
      const retry=upstream.headers.get('Retry-After');if(retry)headers['Retry-After']=retry;
      return new Response(upstream.body,{status:upstream.status,headers});
    }catch(err){return new Response(JSON.stringify({error:'OTCharts provider not reachable'}),{status:502,headers:{...cors,'Content-Type':'application/json'}});}
  }
};