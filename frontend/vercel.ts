// Evaluated at deploy time. No credentials are needed by the frontend.
const backend = new URL(process.env.TRIAGEKITE_API_ORIGIN || 'about:blank')
if (backend.protocol !== 'https:' || backend.href !== backend.origin + '/') {
  throw new Error('Set TRIAGEKITE_API_ORIGIN to the HTTPS origin of the FastAPI service')
}

export const config = {
  framework: 'vite',
  buildCommand: 'VITE_LIVE_ONLY=true npm run build',
  outputDirectory: 'dist',
  rewrites: [
    { source: '/api/:path*', destination: backend.origin + '/api/:path*' },
    { source: '/(.*)', destination: '/index.html' },
  ],
}
