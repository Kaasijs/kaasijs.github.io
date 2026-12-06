// The card's background (exactly 754 x 754), the pricesheet and the blocks (their order, repeats and headings).
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import sharp from 'sharp'
import { ADMIN, LUNA, MOCHI, login, startApp } from './helpers.mjs'

let ctx
let admin
let luna
before(async () => {
  ctx = await startApp({ people: [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }], writeToBox: true })
  admin = (await login(ctx, ADMIN)).cookie
  luna = (await login(ctx, LUNA)).cookie
})
after(() => ctx.close())

const picture = (width, height, format = 'png') => sharp({ create: { width, height, channels: 3, background: '#cc3366' } })[format]().toBuffer()
const upload = (name, body, { cookie = luna, kind = 'price', type = 'image/png' } = {}) =>
  fetch(`${ctx.url}/api/admin/cards/${name}/image?kind=${kind}`, { method: 'POST', headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': type }, body })
const save = (name, card, cookie = luna) =>
  fetch(`${ctx.url}/api/admin/cards/${name}`, { method: 'PUT', headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(card) })
const publicCard = async (name) => (await (await fetch(`${ctx.url}/api/cards/${name}`)).json()).card

test('a background has to be exactly 754 x 754; it is stored as WebP and served once a card uses it', async () => {
  assert.equal((await upload('luna', await picture(800, 754), { kind: 'background' })).status, 422)
  const ok = await upload('luna', await picture(754, 754), { kind: 'background' })
  assert.equal(ok.status, 200)
  const { image } = await ok.json()
  assert.match(image, /^[0-9a-f]{16}\.webp$/)

  assert.equal((await fetch(`${ctx.url}/card-images/${image}`)).status, 404, 'not public until a card uses it')
  assert.equal((await save('luna', { background: image })).status, 200)
  const res = await fetch(`${ctx.url}/card-images/${image}`)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/webp')
  assert.deepEqual([(await sharp(Buffer.from(await res.arrayBuffer())).metadata()).width], [754])
  assert.equal((await publicCard('luna')).background, image)

  assert.equal((await save('luna', { background: '#ffd6e8' })).status, 400, 'a colour is not a background any more')
  assert.equal((await save('luna', { background: '' })).status, 200)
  assert.equal((await publicCard('luna')).background, '')
})

test('a pricesheet picture is shrunk to fit, and only a person (or an admin) uploads to their own card', async () => {
  const big = await upload('luna', await picture(2000, 1000, 'jpeg'), { type: 'image/jpeg' })
  const { image } = await big.json()
  assert.equal(big.status, 200)
  await save('luna', { blocks: [{ type: 'pricesheet', items: [{ title: 'fullbody', price: '€25', image }] }] })
  const stored = await fetch(`${ctx.url}/card-images/${image}`)
  assert.equal((await sharp(Buffer.from(await stored.arrayBuffer())).metadata()).width, 800)

  assert.equal((await upload('mochi', await picture(10, 10))).status, 403, 'luna is not mochi')
  assert.equal((await upload('mochi', await picture(10, 10), { cookie: admin })).status, 200, 'an admin may')
  assert.equal((await upload('luna', Buffer.from('not a picture'))).status, 415)
  assert.equal((await upload('luna', await picture(10, 10), { type: 'text/plain' })).status, 415)
})

test('blocks are kept in the order chosen and can repeat: headings, spacers, plain text and the rest', async () => {
  assert.deepEqual((await publicCard('mochi')).blocks, [])
  const blocks = [
    { type: 'heading', text: ' Commissions ' },
    { type: 'pricesheet', items: [{ title: 'headshot' }] },
    { type: 'spacer', size: 'large' },
    { type: 'heading', text: 'Programming' },
    { type: 'text', text: 'plain writing' },
    { type: 'socials', links: [{ platform: 'github', url: 'https://github.com/mochi' }] },
    { type: 'spacer' },
    { type: 'socials', links: [{ platform: 'x', url: 'https://x.com/mochi' }] },
    { type: 'bio', text: '' },
  ]
  assert.equal((await save('mochi', { blocks }, admin)).status, 200)
  const saved = (await publicCard('mochi')).blocks
  assert.deepEqual(saved.map((one) => one.type), ['heading', 'pricesheet', 'spacer', 'heading', 'text', 'socials', 'spacer', 'socials', 'bio'])
  assert.equal(saved[0].text, 'Commissions')
  assert.deepEqual([saved[2].size, saved[6].size], ['large', 'medium'], 'a spacer without a size is medium')
  assert.equal((await save('mochi', { blocks: [] }, admin)).status, 200)
  assert.deepEqual((await publicCard('mochi')).blocks, [], 'no blocks is a choice too')
})

test('a block saved with a title of its own (the old way) gets a heading block in front of it', async () => {
  assert.equal((await save('mochi', { blocks: [{ type: 'socials', title: 'Art', links: [{ platform: 'x', url: 'https://x.com/mochi' }] }] }, admin)).status, 200)
  const saved = (await publicCard('mochi')).blocks
  assert.deepEqual(saved.map((one) => [one.type, one.text, one.title]), [['heading', 'Art', undefined], ['socials', undefined, undefined]])
})

test('a card that still has the old fields is read as blocks', async () => {
  assert.equal((await save('mochi', { bio: 'hello', links: [{ platform: 'github', url: 'https://github.com/mochi' }], sections: ['socials', 'bio'] }, admin)).status, 200)
  assert.deepEqual((await publicCard('mochi')).blocks.map((one) => one.type), ['socials', 'bio'])
})

test('a bad block is refused', async () => {
  const items = Array(25).fill({ title: 'x' })
  for (const bad of [{ blocks: [{ type: 'gallery' }] }, { blocks: 'bio' }, { blocks: Array(2049).fill({ type: 'spacer' }) }, { blocks: [{ type: 'heading', text: 'two' + String.fromCharCode(10) + 'lines' }] }, { blocks: [{ type: 'heading', text: 'x'.repeat(81) }] }, { blocks: [{ type: 'spacer', size: 'huge' }] }, { blocks: [{ type: 'text', text: 'x'.repeat(3201) }] },
    { blocks: [{ type: 'pricesheet', items: [{ title: '' }] }] }, { blocks: [{ type: 'pricesheet', items: [{ title: 'x', price: 5 }] }] }, { blocks: [{ type: 'pricesheet', items: [{ title: 'x', image: '../x.webp' }] }] }, { blocks: [{ type: 'pricesheet', items }] }]) {
    assert.equal((await save('mochi', bad, admin)).status, 400, JSON.stringify(bad).slice(0, 60))
  }
})

test('a projects block holds a title, a link and optionally a chip, text, button text and an icon', async () => {
  const project = { title: ' Devils Resort ', text: 'A roguelike', tag: 'in development', url: 'https://store.steampowered.com/app/1', label: 'View on Steam', platform: 'steam' }
  assert.equal((await save('mochi', { blocks: [{ type: 'projects', items: [project, { title: 'Bare', url: 'https://example.com/' }] }] }, admin)).status, 200)
  const [block] = (await publicCard('mochi')).blocks
  assert.deepEqual(block.items, [{ ...project, title: 'Devils Resort' }, { title: 'Bare', url: 'https://example.com/' }])

  for (const bad of [{ title: '', url: 'https://example.com/' }, { title: 'x' }, { title: 'x', url: 'javascript:alert(1)' }, { title: 'x', url: 'https://example.com/', platform: 'myspace' }, { title: 'x', url: 'https://example.com/', tag: 'y'.repeat(31) }]) {
    assert.equal((await save('mochi', { blocks: [{ type: 'projects', items: [bad] }] }, admin)).status, 400, JSON.stringify(bad))
  }
  assert.equal((await save('mochi', { blocks: [{ type: 'projects', items: Array(13).fill({ title: 'x', url: 'https://example.com/' }) }] }, admin)).status, 400)
})

test('the photo list says who has a card, so the photo popup can link to it', async () => {
  const body = await (await fetch(`${ctx.url}/api/photos`)).json()
  assert.deepEqual([...body.cards].sort(), ['luna', 'mochi'])
})

test('a card can hold 2048 blocks, and a big card is not refused for its size', async () => {
  const spacers = Array(2048).fill({ type: 'spacer' })
  assert.equal((await save('mochi', { blocks: spacers }, admin)).status, 200)
  assert.equal((await publicCard('mochi')).blocks.length, 2048)
  const long = Array(300).fill({ type: 'text', text: 'x'.repeat(3000) }) // about 900 kB of JSON
  assert.equal((await save('mochi', { blocks: long }, admin)).status, 200)
  assert.equal((await save('mochi', { blocks: [] }, admin)).status, 200)
})

test('too many blocks and an unknown kind of block are told apart', async () => {
  const body = (blocks) => save('mochi', { blocks }, admin).then(async (res) => [res.status, (await res.json()).error])
  assert.deepEqual(await body(Array(2049).fill({ type: 'spacer' })), [400, 'too_many_blocks'])
  assert.deepEqual(await body([{ type: 'gallery' }]), [400, 'bad_blocks'])
})
