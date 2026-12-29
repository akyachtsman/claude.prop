// signed-in.mjs — is this caller a signed-in person? The gateway's own check
// (verify_jwt) also lets the app's public key through, and every visitor to the site
// has that. So the sign-in service is asked who the token belongs to. Plain
// JavaScript, so Node tests it (tests/import-listing.test.mjs).

/** 'yes', 'no', or 'unknown' when the sign-in service could not answer. */
export async function signedIn({ authorization, apikey, url, fetch }) {
  if (!authorization) return 'no';
  try {
    const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: authorization, apikey } });
    if (r.status >= 500 || r.status === 429) return 'unknown';
    return r.ok && (await r.json()).id ? 'yes' : 'no';
  } catch { return 'unknown'; }
}
