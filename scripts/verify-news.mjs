import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

const [site, ...slugs] = process.argv.slice(2)
assert(site && slugs.length, "Usage: node scripts/verify-news.mjs <site-url> <slug> [...]")

const baseUrl = new URL(site)
const source = new URL("../data/news.json", import.meta.url)
const { articles } = JSON.parse(await readFile(source, "utf8"))
assert.equal(new Set(articles.map(({ slug }) => slug)).size, articles.length, "Duplicate news slug")

const selected = slugs.map((slug) => {
  const article = articles.find((entry) => entry.slug === slug)
  assert(article, `Unknown article: ${slug}`)
  return article
})

async function request(path, method = "GET") {
  const response = await fetch(new URL(path, baseUrl), { method, signal: AbortSignal.timeout(15000) })
    .catch((cause) => { throw new Error(`${method} ${path} failed`, { cause }) })
  assert.equal(response.status, 200, `${method} ${path}`)
  return response
}

const [home, news, sitemap] = await Promise.all(["/", "/tin-tuc", "/sitemap.xml"]
  .map(async (path) => (await request(path)).text()))
assert(home.includes('id="contact-form"'), "Homepage quote form is missing")

for (const article of selected) {
  const path = `/tin-tuc/${article.slug}`
  const canonical = `https://luxthumua.com${path}`
  const [html, image] = await Promise.all([
    request(path).then((response) => response.text()),
    request(article.image, "HEAD"),
  ])

  assert(news.includes(`href="${path}"`), `${path}: missing from news index`)
  assert(sitemap.includes(`<loc>${canonical}</loc>`), `${path}: missing from sitemap`)
  assert(html.includes(`<link rel="canonical" href="${canonical}"`), `${path}: incorrect canonical`)
  assert.match(html, /<meta name="description" content="[^"]+"/, `${path}: missing meta description`)
  assert.match(html, /<title>[^<]+\| Luxthumua<\/title>/, `${path}: missing brand in page title`)
  assert.doesNotMatch(html, /<meta name="robots" content="[^"]*noindex/i, `${path}: excluded from indexing`)
  assert.match(image.headers.get("content-type") ?? "", /^image\//, `${path}: invalid cover image`)
  const cover = html.match(/<img\b[^>]*>/g)?.find((tag) => tag.includes(`src="${article.image}"`))
  assert(cover, `${path}: cover image absent from the page`)
  assert.match(cover, /\balt="[^"]+"/, `${path}: cover image is missing a description`)
  assert(html.includes('id="contact-form"') || html.includes('href="/#contact-form"') ||
    html.includes('href="https://zalo.me/0839600000"'), `${path}: missing way to request a quote`)

  for (const { id } of article.toc ?? []) {
    assert(html.includes(`href="#${id}"`), `${path}: missing contents link #${id}`)
    assert(html.includes(`id="${id}"`), `${path}: missing section #${id}`)
  }

  console.log(`OK ${path}`)
}
