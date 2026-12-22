/**
 * /billing is the site's page, and the proxy takes every visitor there. The only
 * one to ask here is the app itself: when a save sends somebody to /billing,
 * Next reads that page from its own server first, and a page it did not have was
 * drawn as "not found". An answer that is no page makes the browser load the
 * address instead, which the proxy hands to the site.
 */
export function GET() {
  return new Response("The billing page belongs to the site, not the app.", {
    status: 404,
  });
}
