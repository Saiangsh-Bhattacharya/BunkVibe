let deferredInstallPrompt = null;

function getInstallButtons() {
    return [
        document.getElementById('install-app-auth-button'),
        document.getElementById('install-app-button')
    ].filter(Boolean);
}

function hideInstallButtons() {
    getInstallButtons().forEach(button => button.classList.add('hidden'));
}

function isRunningAsInstalledApp() {
    return window.matchMedia('(display-mode: standalone)').matches
        || window.navigator.standalone === true;
}

async function installBunkVibe() {
    if (isRunningAsInstalledApp()) {
        hideInstallButtons();
        return;
    }

    if (!deferredInstallPrompt) {
        const instructions = /iphone|ipad|ipod/i.test(window.navigator.userAgent)
            ? 'To install BunkVibe, tap Share, then Add to Home Screen.'
            : 'To install BunkVibe, open your browser menu and choose Install app or Add to Home screen.';
        showToast(instructions, 'info');
        return;
    }

    const prompt = deferredInstallPrompt;
    deferredInstallPrompt = null;
    const buttons = getInstallButtons();
    buttons.forEach(button => {
        button.disabled = true;
    });

    try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') {
            hideInstallButtons();
        }
    } catch (error) {
        console.error('Could not open the BunkVibe install prompt:', error);
        showToast('The install prompt could not be opened. Try your browser menu instead.', 'info');
    } finally {
        buttons.forEach(button => {
            button.disabled = false;
        });
    }
}

window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
});

window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    hideInstallButtons();
    showToast('BunkVibe was installed successfully.', 'success');
});

if (isRunningAsInstalledApp()) {
    hideInstallButtons();
}

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/service-worker.js')
            .catch(error => {
                console.error('Could not register the BunkVibe service worker:', error);
            });
    });
}
