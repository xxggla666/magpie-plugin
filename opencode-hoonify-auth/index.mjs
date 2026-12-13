import { BASE, catalog, options, forward } from './src/hoonify.mjs'

const id = 'hoonify'
export const HoonifyAuthPlugin = async (_, settings) => {
  const opts = options(settings ?? {})
  return {
    async config(cfg) {
      cfg.provider ??= {}
      cfg.provider[id] ??= { name: 'Hoonify', api: BASE, npm: '@ai-sdk/openai-compatible', models: {} }
    },
    auth: {
      provider: id,
      methods: [{
        type: 'api', label: 'Hoonify API Key',
        prompts: [{ type: 'password', key: 'key', message: 'Hoonify API Key', placeholder: 'hooni_…' }],
        async authorize(inputs, { signal } = {}) {
          const key = inputs?.key?.trim()
          if (!/^hooni_\S+$/.test(key ?? '')) return { type: 'failed', error: '请输入以 hooni_ 开头的完整密钥' }
          try {
            await catalog(key, opts, signal)
            return { type: 'success', key }
          } catch (e) {
            return { type: 'failed', error: e.publicMessage ?? '获取模型失败，请检查网络和代理后重试' }
          }
        }
      }],
      async loader(getAuth) {
        const auth = await getAuth()
        if (auth?.type !== 'api' || !auth.key) return {}
        const key = auth.key
        return { baseURL: BASE, apiKey: key, fetch: (input, init) => forward(input, init, key, opts) }
      }
    },
    provider: {
      id,
      async models(provider, { auth } = {}) {
        if (auth?.type !== 'api' || !auth.key) return provider.models
        try { return await catalog(auth.key, opts) }
        catch (e) {
          if (e.signIn === 'expired') throw e
          const fallback = { ...provider.models }
          fallback[Symbol.for('magpie.fellBack')] = true
          fallback[Symbol.for('magpie.fellBackWhy')] = e.publicMessage ?? 'Hoonify 模型同步失败，请检查网络或代理'
          return fallback
        }
      }
    }
  }
}
