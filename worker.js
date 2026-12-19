// Cloudflare loads the module Worker's fetch handler from its default export.
// eslint-disable-next-line import/no-default-export
export default {
  fetch(request, env) {
    const url = new URL(request.url)
    if (url.protocol === 'http:') {
      url.protocol = 'https:'
      return Response.redirect(url.href, 308)
    }

    // The public site has no server-managed providers or API proxy.
    if (url.pathname === '/_hm/profiles' && request.method === 'GET') {
      return Response.json([])
    }
    return env.ASSETS.fetch(request)
  },
}
