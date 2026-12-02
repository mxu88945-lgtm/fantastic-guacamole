import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'

// 1.0.62 读图 / 文生图「渠道」选择：按 id 实时取渠道 baseUrl + apiKey，渠道被删回到手动字段。
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8')
const slice = (start, end) => {
  const a = html.indexOf(start), b = html.indexOf(end, a)
  assert.ok(a >= 0 && b > a, `missing source section ${start}`)
  return html.slice(a, b)
}
assert.ok(sw.includes('const CACHE = "role-chat-cache-v463";'))
assert.ok(html.includes('const APP_VERSION = "1.0.62"'))
assert.ok(html.includes('id="visionProvider"') && html.includes('id="imageProvider"'), 'provider selects missing')
assert.ok(html.includes('visionProviderId: "",') && html.includes('imageProviderId: "",'), 'defaults missing')
assert.ok(html.includes('"visionProviderId","imageProviderId"'), 'provider ids not synced')
assert.ok(!/(vision|image)ProviderKey/.test(html), 'must not store a copied key')
const fnBody = name => slice(`async function ${name}(`, '\n}\n')
assert.ok(fnBody('describeImage').includes('resolveAuxEndpoint("vision")'), 'describeImage bypasses resolver')
assert.ok(fnBody('generateImage').includes('resolveAuxEndpoint("image")'), 'generateImage bypasses resolver')
assert.ok(!/settings\.(vision|image)(BaseUrl|ApiKey) \|\| settings\.(baseUrl|apiKey)/.test(fnBody('describeImage') + fnBody('generateImage')))

const code = slice('function auxProviderProfile(', 'function renderAuxProviderControls(')
const ctx = { DEFAULTS: { openai: { baseUrl: 'https://api.openai.com/v1' }, anthropic: { baseUrl: 'https://api.anthropic.com/v1' } } }
vm.createContext(ctx)
vm.runInContext(code + '\nthis.resolveAuxEndpoint = resolveAuxEndpoint;', ctx)
const s = ctx.settings = {
  provider: 'openai', baseUrl: 'https://main.example/v1', apiKey: 'MAIN',
  visionBaseUrl: '', visionApiKey: '', imageBaseUrl: 'https://img.example/', imageApiKey: 'IMG',
  visionProviderId: '', imageProviderId: '',
  providers: [{ id: 'p1', provider: 'openai', baseUrl: 'https://relay.example/v1/', apiKey: 'K1' },
              { id: 'p2', provider: 'anthropic', baseUrl: '', apiKey: 'K2' }],
}
let e = ctx.resolveAuxEndpoint('vision')
assert.equal(e.profile, null); assert.equal(e.own, false); assert.equal(e.base, 'https://main.example/v1'); assert.equal(e.key, 'MAIN')
e = ctx.resolveAuxEndpoint('image')
assert.equal(e.profile, null); assert.equal(e.own, true); assert.equal(e.base, 'https://img.example'); assert.equal(e.key, 'IMG')
s.visionProviderId = 'p1'; s.imageProviderId = 'p2'
e = ctx.resolveAuxEndpoint('vision')
assert.equal(e.profile.id, 'p1'); assert.equal(e.base, 'https://relay.example/v1'); assert.equal(e.key, 'K1')
s.providers[0].apiKey = 'K1-new'                       // live by id
assert.equal(ctx.resolveAuxEndpoint('vision').key, 'K1-new')
e = ctx.resolveAuxEndpoint('image')
assert.equal(e.format, 'anthropic'); assert.equal(e.base, 'https://api.anthropic.com/v1'); assert.equal(e.key, 'K2')
s.providers = s.providers.filter(p => p.id !== 'p1')    // deleted → manual
e = ctx.resolveAuxEndpoint('vision')
assert.equal(e.profile, null); assert.equal(e.base, 'https://main.example/v1'); assert.equal(e.key, 'MAIN')
console.log('aux-provider regression passed')
