// Pages that still show sample data because their API is not built yet. The development server shows them
// with a "Sample data" notice; a production build hides them (like the live-alerts branch), so a demo only
// shows real data. Set VITE_SHOW_SAMPLES=true at build time to include them anyway.
export const SHOW_SAMPLES = import.meta.env.DEV || import.meta.env.VITE_SHOW_SAMPLES === 'true'

export const samplePaths = ['/override-refusals', '/system-states']

const matches = (path, target) => path === target || path.startsWith(target + '/')

export function isSamplePath(path) {
  return samplePaths.some((target) => matches(path, target))
}
