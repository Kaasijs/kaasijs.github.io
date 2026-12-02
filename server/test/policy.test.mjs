import assert from 'node:assert/strict'
import test from 'node:test'
import { canView, normName, peopleFacets, visibleTo } from '../policy.mjs'

const photo = (over = {}) => ({ id: 'p1', status: 'ok', private: false, people: [], ...over })
const person = (...keys) => ({ id: '1', admin: false, keys: new Set(keys) })
// Mochi is on the access list of two private photos: one that works and one that cannot be read
const access = new Map([['priv-nobody', new Set(['mochi'])], ['priv-unreadable', new Set(['mochi'])]])

const viewers = {
  anonymous: null,
  'signed in, not in the registry': person(),
  'tagged person (Luna)': person('luna'),
  'person with access (Mochi)': person('mochi'),
  'other registered person (Rooni)': person('rooni'),
  admin: { id: '9', admin: true, keys: new Set() },
}
const photos = {
  'public': photo({ id: 'pub', people: ['Luna'] }),
  'private, tags Luna': photo({ id: 'priv-luna', private: true, people: ['Luna'] }),
  'private, nobody tagged': photo({ id: 'priv-nobody', private: true }),
  'private but unreadable': photo({ id: 'priv-unreadable', private: true, people: ['Luna'], status: 'unreadable' }),
  'public but missing': photo({ id: 'pub-missing', status: 'missing' }),
}

// the table: [viewer, photo] -> may they see it
const expected = {
  anonymous: [true, false, false, false, false],
  'signed in, not in the registry': [true, false, false, false, false],
  'tagged person (Luna)': [true, true, false, false, false],
  'person with access (Mochi)': [true, false, true, false, false],
  'other registered person (Rooni)': [true, false, false, false, false],
  admin: [true, true, true, true, true],
}

for (const [who, viewer] of Object.entries(viewers)) {
  test(`policy: ${who}`, () => {
    const got = Object.values(photos).map((p) => canView(p, viewer, access))
    assert.deepEqual(got, expected[who], Object.keys(photos).map((name, i) => `${name}: ${got[i]}`).join('; '))
  })
}

test('policy: names match ignoring case, spacing and look-alike characters', () => {
  assert.equal(normName('  Ｌuna   Moon '), 'luna moon')
  assert.equal(canView(photo({ private: true, people: ['LUNA'] }), person('luna'), new Map()), true)
})

test('policy: an access list only counts for the photo it belongs to', () => {
  assert.equal(canView(photo({ id: 'priv-nobody', private: true }), person('mochi'), access), true)
  assert.equal(canView(photo({ id: 'other', private: true }), person('mochi'), access), false)
})

test('policy: the people list and counts come only from the photos the viewer may see', () => {
  const everything = [photo({ id: 'a', people: ['Luna', 'Rooni'] }), photo({ id: 'b', private: true, people: ['Secret'] }), photo({ id: 'c', people: ['luna'] })]
  const anonymous = peopleFacets(visibleTo(everything, null, new Map()))
  assert.deepEqual(anonymous, [{ name: 'Luna', count: 2 }, { name: 'Rooni', count: 1 }]) // "Secret" never shows up
  assert.equal(peopleFacets(visibleTo(everything, viewers.admin, new Map())).some((entry) => entry.name === 'Secret'), true)
})
