'use client';

import { useEffect } from 'react';

/**
 * Registers the service worker so the app is installable (PWA) and has a
 * basic offline shell. No-ops during development hot-reload churn and when
 * service workers are unsupported.
 */
export function PWARegister() {
    useEffect(() => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

        const register = () => {
            navigator.serviceWorker.register('/sw.js').catch(() => {
                /* registration is best-effort; ignore failures */
            });
        };

        if (document.readyState === 'complete') {
            register();
        } else {
            window.addEventListener('load', register, { once: true });
            return () => window.removeEventListener('load', register);
        }
    }, []);

    return null;
}
