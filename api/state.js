import { createClient } from '@supabase/supabase-js';

const MAX_STATE_BYTES = 1024 * 1024;

function sendError(response, status, message) {
    response.status(status).json({ error: message });
}

export default async function handler(request, response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Authorization');

    if (request.method !== 'GET' && request.method !== 'PUT') {
        response.setHeader('Allow', 'GET, PUT');
        return sendError(response, 405, 'Method not allowed.');
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !anonKey) {
        return sendError(response, 503, 'Cloud storage is not configured.');
    }

    const authorization = request.headers.authorization || '';
    const tokenMatch = /^Bearer\s+(.+)$/i.exec(authorization);
    if (!tokenMatch) return sendError(response, 401, 'Sign in to access cloud data.');

    const token = tokenMatch[1];
    const userClient = createClient(supabaseUrl, anonKey, {
        auth: {
            autoRefreshToken: false,
            detectSessionInUrl: false,
            persistSession: false
        },
        global: {
            headers: { Authorization: `Bearer ${token}` }
        }
    });

    try {
        const { data: userData, error: authError } = await userClient.auth.getUser(token);
        if (authError || !userData.user) {
            return sendError(response, 401, 'Your session is invalid or expired. Sign in again.');
        }

        if (request.method === 'GET') {
            const { data, error } = await userClient
                .from('user_app_state')
                .select('state, updated_at')
                .eq('user_id', userData.user.id)
                .maybeSingle();

            if (error) {
                console.error('Could not load cloud state:', error);
                return sendError(response, 500, 'Could not load cloud data.');
            }
            return response.status(200).json({ state: data?.state ?? null, updatedAt: data?.updated_at ?? null });
        }

        const state = request.body?.state;
        if (!state || typeof state !== 'object' || Array.isArray(state)) {
            return sendError(response, 400, 'A valid app state object is required.');
        }
        if (Buffer.byteLength(JSON.stringify(state), 'utf8') > MAX_STATE_BYTES) {
            return sendError(response, 413, 'App state exceeds the 1 MB limit.');
        }

        const { data, error } = await userClient
            .from('user_app_state')
            .upsert({
                user_id: userData.user.id,
                state,
                updated_at: new Date().toISOString()
            }, { onConflict: 'user_id' })
            .select('updated_at')
            .single();

        if (error) {
            console.error('Could not save cloud state:', error);
            return sendError(response, 500, 'Could not save cloud data.');
        }
        return response.status(200).json({ updatedAt: data.updated_at });
    } catch (error) {
        console.error('Cloud state API request failed:', error);
        return sendError(response, 500, 'Cloud storage request failed.');
    }
}
