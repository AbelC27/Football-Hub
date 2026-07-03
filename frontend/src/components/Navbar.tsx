"use client";

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Small inline logo mark — a stylized football inside a rounded badge. */
function LogoMark() {
    return (
        <span className="relative inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-brand to-accent shadow-[0_4px_14px_-4px_var(--accent)]">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7.5l3.2 2.3-1.2 3.7h-4l-1.2-3.7L12 7.5z" fill="currentColor" stroke="none" />
                <path d="M12 3v4.5M19.5 9.8l-4 .0M8.5 9.8l-4 0M14 17l1.8 3M10 17l-1.8 3" />
            </svg>
        </span>
    );
}

const NAV_LINKS = [
    { href: '/', label: 'Live Matches' },
    { href: '/teams', label: 'Teams' },
    { href: '/search', label: 'Search' },
    { href: '/compare', label: 'Compare' },
];

export const Navbar = () => {
    const { user, logout, isAuthenticated, loading } = useAuth();
    const pathname = usePathname();

    const openPalette = () => {
        window.dispatchEvent(new CustomEvent('terraball:open-command-palette'));
    };

    const linkClass = (href: string) =>
        cn(
            'relative text-sm font-medium transition-colors hover:text-foreground',
            pathname === href ? 'text-foreground' : 'text-muted'
        );

    return (
        <nav className="glass sticky top-0 z-50 px-4 py-2.5">
            <div className="container mx-auto flex flex-wrap items-center justify-between gap-3">
                <Link href="/" className="flex items-center gap-2.5">
                    <LogoMark />
                    <span className="whitespace-nowrap bg-gradient-to-r from-brand to-accent bg-clip-text text-xl font-extrabold tracking-tight text-transparent">
                        TerraBall
                    </span>
                </Link>

                <div className="flex items-center gap-5">
                    <ul className="hidden flex-row items-center space-x-5 md:flex">
                        {NAV_LINKS.map((link) => (
                            <li key={link.href}>
                                <Link href={link.href} className={linkClass(link.href)}>
                                    {link.label}
                                </Link>
                            </li>
                        ))}
                        {isAuthenticated && (
                            <>
                                <li>
                                    <Link href="/fantasy" className={linkClass('/fantasy')}>
                                        Fantasy League
                                    </Link>
                                </li>
                                <li>
                                    <Link href="/profile" className={linkClass('/profile')}>
                                        Profile
                                    </Link>
                                </li>
                            </>
                        )}
                    </ul>

                    <div className="flex items-center gap-3">
                        {/* Command palette trigger */}
                        <button
                            onClick={openPalette}
                            aria-label="Open search (Command or Control + K)"
                            className="hidden items-center gap-2 rounded-lg border border-border bg-surface-2/70 px-3 py-1.5 text-xs text-muted transition hover:text-foreground sm:flex"
                        >
                            <Search className="h-3.5 w-3.5" />
                            <span>Search</span>
                            <kbd className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] text-muted">⌘K</kbd>
                        </button>

                        <ThemeToggle />

                        {loading ? (
                            <span className="text-sm text-muted">Loading...</span>
                        ) : isAuthenticated ? (
                            <>
                                <span className="hidden text-sm font-medium text-foreground sm:inline">
                                    {user?.username}
                                </span>
                                <button
                                    onClick={logout}
                                    className="rounded-lg bg-loss px-4 py-2 text-sm font-medium text-white transition hover:opacity-90"
                                >
                                    Logout
                                </button>
                            </>
                        ) : (
                            <>
                                <Link
                                    href="/login"
                                    className="px-2 py-2 text-sm font-medium text-muted transition hover:text-foreground"
                                >
                                    Login
                                </Link>
                                <Link
                                    href="/register"
                                    className="rounded-lg bg-gradient-to-r from-brand to-accent px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:opacity-90"
                                >
                                    Register
                                </Link>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </nav>
    );
};
