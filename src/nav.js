// Links shared by every page's navbar. The link to the page you are on is left out (see Navbar).
export default [
  { id: 'home', label: 'home', to: '/' },
  { id: 'socials', label: 'socials', to: '/#socials' },
  { id: 'projects', label: 'projects', to: '/#projects' },
  { id: 'photos', label: 'photos', to: '/gallery' },
]

// The navbar inside /admin: the ids are route names.
// (card: only for someone who is in the people list; people: admins only, see Navbar)
export const adminLinks = [
  { id: 'admin-card', label: 'card', to: '/admin/card' },
  { id: 'admin-gallery', label: 'gallery', to: '/admin/gallery' },
  { id: 'admin-people', label: 'people', to: '/admin/people' },
]
