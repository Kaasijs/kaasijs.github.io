// The photo fields an admin can change. Pure data, so the server (which also knows how to read and write each one in the
// photo file) and the admin gallery share one list: adding a field starts here.
//   type    text | date | bool | enum | list   (a list takes the modes set, add and remove, everything else only set; an enum has `options`)
//   source  'people': the editor offers the known people while you type
//   lower   names: they are always lowercase (typed, stored and shown that way)
export const FIELDS = [
  { key: 'title', label: 'Title', type: 'text', max: 200 },
  { key: 'description', label: 'Description', type: 'text', max: 1000, multiline: true },
  { key: 'photographer', label: 'Photographer', type: 'text', max: 100 },
  { key: 'taken', label: 'Date taken', type: 'date' },
  { key: 'event', label: 'Event', type: 'text', max: 100 },
  { key: 'copyright', label: 'Copyright', type: 'text', max: 200 },
  { key: 'people', label: 'People', type: 'list', max: 50, itemMax: 100, source: 'people', lower: true },
  { key: 'tags', label: 'Keywords', type: 'list', max: 50, itemMax: 64 },
  { key: 'city', label: 'City', type: 'text', max: 100 },
  { key: 'country', label: 'Country', type: 'text', max: 100 },
  { key: 'favorite', label: 'Favorite', type: 'bool' }, // favorites are what the home page shows
  { key: 'visibility', label: 'Visibility', type: 'enum', options: ['public', 'unlisted', 'private'] }, // unlisted: in no list, but anyone with the link sees it
  { key: 'access', label: 'Also allowed to see it', type: 'list', max: 100, itemMax: 100, source: 'people', lower: true },
]

export const modesOf = (field) => (field.type === 'list' ? ['set', 'add', 'remove'] : ['set'])
