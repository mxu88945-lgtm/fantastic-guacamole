import { readFileSync } from 'node:fs'
import assert from 'node:assert'
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
assert.ok(html.includes('const TAVILY_RELAY = "https://search.zhouweiweihome.top/search"'), 'relay url')
assert.ok(html.includes('async function tavilyFetch(init)'), 'tavilyFetch helper')
assert.ok(!/await fetch\("https:\/\/api\.tavily\.com\/search", \{/.test(html), 'no direct tavily fetch left outside fallback')
assert.ok((html.match(/tavilyFetch\(\{/g) || []).length >= 2, 'both callers use relay')
console.log('tavily-relay-164 ok')
