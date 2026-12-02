(function initializeBunkVibeSupabase() {
    const config = window.BUNKVIBE_CONFIG;
    if (!window.supabase?.createClient || !config?.url || !config?.anonKey) {
        window.bunkvibeSupabase = null;
        return;
    }

    window.bunkvibeSupabase = window.supabase.createClient(config.url, config.anonKey, {
        auth: {
            autoRefreshToken: true,
            detectSessionInUrl: true,
            persistSession: true
        }
    });
})();
