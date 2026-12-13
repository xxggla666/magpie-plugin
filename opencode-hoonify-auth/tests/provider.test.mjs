import {test,expect,afterEach} from 'bun:test'
import {HoonifyAuthPlugin as make} from '../index.mjs'
const original=globalThis.fetch
const auth={type:'api',key:['hooni','fixture'].join('_')}
const url='https://api.hoonify.ai/v1/chat/completions'
const init={body:JSON.stringify({model:'a',messages:[]})}
const calls=[]
function stub(...responses){globalThis.fetch=async (u,i)=>{calls.push({u,...i});return responses.shift()}}
afterEach(()=>{globalThis.fetch=original; calls.length=0})
async function loader(o,key=auth.key){return (await make({},o)).auth.loader(async()=>({...auth,key}))}
const busy=()=>Response.json({error:{type:'no_capacity'}},{status:409})
test('registration',async()=>{const cfg={};await (await make()).config(cfg);expect(cfg.provider.hoonify.npm).toBe('@ai-sdk/openai-compatible')})
test('login validates catalog',async()=>{stub(Response.json({data:[]}));const m=(await make()).auth.methods[0];expect((await m.authorize({key:'bad'})).type).toBe('failed');expect((await m.authorize(auth)).type).toBe('success');expect(calls[0].u).toEndWith('/v1/models')})
test('401 expires login',async()=>{stub(new Response(null,{status:401}));await expect((await make()).provider.models({},{auth})).rejects.toMatchObject({signIn:'expired'})})
test('catalog preserves ID and filters',async()=>{
 stub(Response.json({data:[{id:'A/b',context_window:131072,quantizations:['fp8']},{id:'old',deprecation:{}},{id:'blocked'},{id:'other'}]}))
 const p=await make({},{modelAllowlist:['A/b','old','blocked'],modelBlocklist:['blocked']});const ms=await p.provider.models({},{auth});expect(Object.keys(ms)).toEqual(['A/b']);expect(ms['A/b'].limit.context).toBe(131072);expect(ms['A/b'].tag).toBe('fp8')
})
test('bad catalog preserves cache',async()=>{stub(Response.json({}));const ms=await (await make()).provider.models({models:{a:{}}},{auth});expect(ms[Symbol.for('magpie.fellBack')]).toBe(true);expect(ms.a).toEqual({})})
test('account isolation and defaults',async()=>{stub(new Response(),new Response());for(const key of ['a','b'])await (await loader({},key)).fetch(url,init);expect(calls.map(c=>c.headers.get('authorization'))).toEqual(['Bearer a','Bearer b']);expect(calls[0].body).toBe(init.body)})
test('SSE and tools pass through',async()=>{const s=new Response('data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});stub(s);const body={model:'a',tools:[{type:'function'}],stream:true,top_k:5};expect(await (await loader({quantization:'fp8',topK:20})).fetch(url,{body:JSON.stringify(body)})).toBe(s);expect(JSON.parse(calls[0].body)).toEqual({...body,quantization:'fp8'})})
test('409 retries with same idempotency key',async()=>{stub(busy(),new Response());expect((await (await loader({topK:20})).fetch(url,init)).status).toBe(200);const ids=calls.map(c=>c.headers.get('x-hoonify-idempotency-key'));expect(ids[0]).toBeTruthy();expect(ids[1]).toBe(ids[0]);expect(JSON.parse(calls[0].body).top_k).toBe(20)})
test('retry disabled',async()=>{stub(busy());expect((await (await loader({capacityRetries:0})).fetch(url,init)).status).toBe(409)})
for(const status of [400,401,404,409,429,503])test(`preserve ${status}`,async()=>{const r=Response.json({error:{type:'other'}},{status});stub(r);expect(await (await loader()).fetch(url,init)).toBe(r);expect(calls.length).toBe(1)})
test('origin and model filters',async()=>{stub();const l=await loader({modelBlocklist:['a']});expect((await l.fetch('https://example.org/',init)).status).toBe(400);expect((await l.fetch(url,init)).status).toBe(404);expect(calls.length).toBe(0)})
test('cancel on abort',async()=>{stub();await expect((await loader()).fetch(url,{...init,signal:AbortSignal.abort()})).rejects.toThrow();expect(calls.length).toBe(0)})
