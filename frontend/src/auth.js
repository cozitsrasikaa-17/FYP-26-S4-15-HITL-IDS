// Sign-in, sessions and passwords are handled by the backend (backend/app/routers/auth.py):
// Argon2id hashes, an HttpOnly session cookie, a 30-minute idle timeout and a per-account lockout.
// Nothing about passwords is stored in the browser. This file only describes which pages each role
// may open, so that the menu can hide the others; the API enforces the same rules on its side.

// Which roles may open each page. Mirrors wireframe 01 "Navigation and Roles".
const analyst = ['analyst', 'lead']
const lead = ['lead']
const admin = ['admin']
const everyone = ['analyst', 'lead', 'admin']

export const routeRoles = {
  '/': everyone,
  '/queue': analyst,
  '/alerts': analyst,
  '/override-refusals': analyst,
  '/status-history': analyst,
  '/feedback-history': analyst,
  '/analytics': analyst,
  '/analytics/before-after': lead,
  '/reports/round-quality': lead,
  '/evaluation': lead,
  '/ml-insights': lead,
  '/conflicts': lead,
  '/review': lead,
  '/audit-log': lead,
  '/admin/imports': admin,
  '/admin/network-zones': admin,
  '/admin/weights': admin,
  '/admin/models': admin,
  '/admin/rounds': admin,
  '/admin/users': admin,
  '/admin/audit-log': admin,
  '/profile': everyone,
  '/preferences': everyone,
  '/system-states': everyone,
}

export function allowedRoles(path) {
  const match = Object.keys(routeRoles)
    .filter((route) => path === route || (route !== '/' && path.startsWith(route + '/')))
    .sort((a, b) => b.length - a.length)[0]
  return match ? routeRoles[match] : everyone
}

export const canOpen = (role, path) => allowedRoles(path).includes(role)

// The menu for each role is defined in App.jsx (roleMenus); pages without a menu item stay reachable by link.
