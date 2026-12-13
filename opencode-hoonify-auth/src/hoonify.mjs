import { setTimeout as wait } from 'node:timers/promises'
export const BASE = 'https://api.hoonify.ai/v1'
const positive = n => Number.isSafeInteger(n) && n > 0
const text = s => typeof s === 'string' && s.trim().length > 0

export function options(raw) {
  const o = { quantization:'auto', topK:0, modelAllowlist:[], modelBlocklist:[], hideDeprecated:true, capacityRetries:1, ...raw }
  for (const k of ['modelAllowlist','modelBlocklist']) {
    if (!Array.isArray(o[k]) || !o[k].every(text)) throw Error(`${k} 应为模型 ID 数组`)
  }
  if (typeof o.hideDeprecated !== 'boolean') throw Error('hideDeprecated 应为布尔值')
  if (!text(o.quantization)) throw Error('quantization 应为字符串')
  if (!positive(o.topK) && o.topK !== 0) throw Error('topK 应为非负整数')
  if (![0,1,2,3].includes(o.capacityRetries)) throw Error('capacityRetries 范围为 0–3')
  return o
}
function allowed(id,o) {
  return (!o.modelAllowlist.length || o.modelAllowlist.includes(id)) && !o.modelBlocklist.includes(id)
}
function failure(publicMessage, expired = false) {
  return Object.assign(Error(publicMessage), { publicMessage, ...(expired ? {signIn:'expired'} : {}) })
}
export async function catalog(key,o,signal) {
  const timeout = AbortSignal.timeout(15000)
  const res = await fetch(`${BASE}/models`, {
    headers:{authorization:`Bearer ${key}`}, redirect:'error',
    signal:signal ? AbortSignal.any([signal,timeout]) : timeout
  })
  if (res.status === 401) throw failure('Hoonify 密钥无效或已撤销，请重新登录',true)
  if (!res.ok) throw failure(`Hoonify 模型查询失败 (HTTP ${res.status})`)
  const {data} = await res.json()
  if (!Array.isArray(data) || data.some(m=>!text(m?.id))) throw failure('Hoonify 模型列表格式异常')
  const models = Object.create(null)
  for (const m of data) {
    const id = m.id
    if (!allowed(id,o) || (o.hideDeprecated && (m.deprecation || m.deprecated || m.status==='deprecated'))) continue
    const context = positive(m.context_window) ? m.context_window : 8192
    const output = Math.min(context,positive(m.max_output_tokens) ? m.max_output_tokens : 4096)
    const quants = Array.isArray(m.quantizations) ? m.quantizations.filter(text) : []
    const toolcall = m.tool_call !== false && m.supports_tools !== false
    models[id] = {
      id, name: text(m.name) ? m.name : id, providerID:'hoonify',
      api:{ id,url:BASE,npm:'@ai-sdk/openai-compatible' },
      limit:{ context,output }, capabilities:{ toolcall, reasoning:false, attachment:false,
        input:{text:true,image:false},output:{text:true} },
      tag:(quants.join('/') || (text(m.family) ? m.family : '')).slice(0,16)
    }
  }
  return models
}

function bad(message,status=400) {
  return Response.json({error:{type:status===404?'model_not_found':'invalid_request',message}},{status})
}
export async function forward(input,init={},key,o) {
  const req = input instanceof Request ? input : null
  const url = new URL(req?.url ?? input)
  if (url.origin !== new URL(BASE).origin || url.pathname !== '/v1/chat/completions' || url.username || url.password)
    return bad('仅支持 Hoonify Chat Completions')
  if ((init.method ?? req?.method ?? 'POST').toUpperCase() !== 'POST') return bad('需要 POST')
  const headers = new Headers(init.headers ?? req?.headers)
  const signal = init.signal ?? req?.signal
  let json
  try {
    const raw = init.body ?? (req && await req.text())
    json = JSON.parse(typeof raw === 'string' ? raw : await new Response(raw).text())
  } catch { return bad('请求体需要 JSON') }
  if (!text(json?.model)) return bad('缺少模型 ID')
  if (!allowed(json.model,o)) return bad('模型已被插件选项过滤',404)
  if (json.quantization == null && o.quantization.toLowerCase() !== 'auto') json.quantization=o.quantization
  if (json.top_k == null && o.topK > 0) json.top_k=o.topK
  const body = JSON.stringify(json)
  for (const name of ['content-length','host','cookie','x-api-key','x-goog-api-key','content-encoding']) headers.delete(name)
  headers.set('authorization',`Bearer ${key}`)
  headers.set('content-type','application/json')
  headers.set('X-Hoonify-Idempotency-Key',crypto.randomUUID())
  // Only retry explicit pre-generation capacity failures. Never read success streams.
  for (let attempt=0; ;attempt++) {
    signal?.throwIfAborted()
    const res = await fetch(url.href,{method:'POST',body,headers,signal,redirect:'error'})
    if (res.status !== 409 || attempt >= o.capacityRetries) return res
    const error = (await res.clone().json().catch(()=>null))?.error
    if (error?.type !== 'no_capacity' && error?.code !== 'no_capacity') return res
    const retryAfter = res.headers.get('retry-after')
    const delay = Math.max(300 * 2**attempt + Math.random()*150, Number(retryAfter)*1000)
    if (!Number.isFinite(delay) || delay > 5000) return res
    await res.body?.cancel()
    await wait(delay,undefined,{signal})
  }
}
