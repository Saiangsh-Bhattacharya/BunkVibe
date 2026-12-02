export default function handler(_request, response) {
    const url = process.env.SUPABASE_URL || '';
    const anonKey = process.env.SUPABASE_ANON_KEY || '';

    response.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).send(
        `window.BUNKVIBE_CONFIG = ${JSON.stringify(url && anonKey ? { url, anonKey } : null)};`
    );
}
