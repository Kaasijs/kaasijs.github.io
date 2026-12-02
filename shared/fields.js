// The photo fields an admin can change. Pure data, so the server (which also knows how to read and write each one in the
// photo file) and the /edit page share one list: adding a field starts here.
//   type    text | date | bool | list   (a list takes the modes set, add and remove, everything else only set)
//   source  'people': the editor offers the known people while you type
export const FIELDS = [
  { key: 'title', label: 'Title', type: 'text', max: 200 },
  { key: 'description', label: 'Description', type: 'text', max: 1000, multiline: true },
  { key: 'photographer', label: 'Photographer', type: 'text', max: 100 },
  { key: 'taken', label: 'Date taken', type: 'date' },
  { key: 'event', label: 'Event', type: 'text', max: 100 },
  { key: 'copyright', label: 'Copyright', type: 'text', max: 200 },
  { key: 'people', label: 'People', type: 'list', max: 50, itemMax: 100, source: 'people' },
  { key: 'tags', label: 'Keywords', type: 'list', max: 50, itemMax: 64 },
  { key: 'city', label: 'City', type: 'text', max: 100 },
  { key: 'country', label: 'Country', type: 'text', max: 100 },
  { key: 'private', label: 'Private', type: 'bool' },
  { key: 'access', label: 'Also allowed to see it', type: 'list', max: 100, itemMax: 100, source: 'people' },
]

export const modesOf = (field) => (field.type === 'list' ? ['set', 'add', 'remove'] : ['set'])
