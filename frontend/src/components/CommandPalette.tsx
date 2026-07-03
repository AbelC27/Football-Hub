"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Users2, User, Home, GitCompare, Trophy, Loader2 } from "lucide-react";
import { searchAll, SearchResults } from "@/lib/api";

/**
 * Global command palette. Opens on Cmd/Ctrl+K or the custom
 * "terraball:open-command-palette" event (dispatched by the navbar button).
 * Queries the backend search endpoint with debounce and offers static
 * navigation shortcuts, with full keyboard navigation.
 */

interface PaletteItem {
    id: string;
    label: string;
    sublabel?: string;
    icon: typeof Search;
    href: string;
}

const NAV_ITEMS: PaletteItem[] = [
    { id: "nav-home", label: "Live Matches", icon: Home, href: "/" },
    { id: "nav-teams", label: "Teams", icon: Users2, href: "/teams" },
    { id: "nav-search", label: "Search", icon: Search, href: "/search" },
    { id: "nav-compare", label: "Compare", icon: GitCompare, href: "/compare" },
    { id: "nav-fantasy", label: "Fantasy League", icon: Trophy, href: "/fantasy" },
];

export function CommandPalette() {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<SearchResults | null>(null);
    const [loading, setLoading] = useState(false);
    const [activeIndex, setActiveIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);

    const close = useCallback(() => {
        setOpen(false);
        setQuery("");
        setResults(null);
        setActiveIndex(0);
    }, []);

    // Open via shortcut + custom event.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((v) => !v);
            }
            if (e.key === "Escape") close();
        };
        const onOpenEvent = () => setOpen(true);
        window.addEventListener("keydown", onKey);
        window.addEventListener("terraball:open-command-palette", onOpenEvent);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("terraball:open-command-palette", onOpenEvent);
        };
    }, [close]);

    // Focus the input when opened.
    useEffect(() => {
        if (open) setTimeout(() => inputRef.current?.focus(), 30);
    }, [open]);

    // Debounced backend search.
    useEffect(() => {
        if (!open) return;
        const trimmed = query.trim();
        if (trimmed.length < 2) {
            setResults(null);
            setLoading(false);
            return;
        }
        setLoading(true);
        const handle = setTimeout(() => {
            searchAll(trimmed)
                .then((res) => setResults(res))
                .catch(() => setResults({ teams: [], players: [] }))
                .finally(() => setLoading(false));
        }, 250);
        return () => clearTimeout(handle);
    }, [query, open]);

    // Flatten everything into one ordered, navigable list.
    const items = useMemo<PaletteItem[]>(() => {
        const q = query.trim().toLowerCase();
        const nav = q
            ? NAV_ITEMS.filter((n) => n.label.toLowerCase().includes(q))
            : NAV_ITEMS;
        const teams: PaletteItem[] = (results?.teams ?? []).slice(0, 6).map((t) => ({
            id: `team-${t.id}`,
            label: t.name,
            sublabel: t.league?.name ?? "Team",
            icon: Users2,
            href: `/team/${t.id}`,
        }));
        const players: PaletteItem[] = (results?.players ?? []).slice(0, 6).map((p) => ({
            id: `player-${p.id}`,
            label: p.name,
            sublabel: p.team?.name ?? p.position ?? "Player",
            icon: User,
            href: `/player/${p.id}`,
        }));
        return [...nav, ...teams, ...players];
    }, [results, query]);

    useEffect(() => {
        setActiveIndex(0);
    }, [items.length]);

    const go = useCallback(
        (href: string) => {
            close();
            router.push(href);
        },
        [close, router]
    );

    const onListKey = (e: React.KeyboardEvent) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((i) => Math.min(i + 1, items.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((i) => Math.max(i - 1, 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            const item = items[activeIndex];
            if (item) go(item.href);
        }
    };

    if (!open) return null;

    return (
        <div
            className="fixed inset-0 z-[100] flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-sm"
            onClick={close}
        >
            <div
                className="w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-3 border-b border-border px-4">
                    <Search className="h-4 w-4 shrink-0 text-muted" />
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={onListKey}
                        placeholder="Search teams, players, or jump to a page…"
                        className="w-full bg-transparent py-4 text-sm text-foreground outline-none placeholder:text-muted"
                    />
                    {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted" />}
                    <kbd className="hidden shrink-0 rounded bg-surface-3 px-1.5 py-0.5 font-mono text-[10px] text-muted sm:block">
                        ESC
                    </kbd>
                </div>

                <div className="max-h-[50vh] overflow-y-auto p-2">
                    {items.length === 0 ? (
                        <p className="px-3 py-8 text-center text-sm text-muted">
                            {query.trim().length < 2 ? "Type to search…" : "No results found."}
                        </p>
                    ) : (
                        items.map((item, idx) => {
                            const Icon = item.icon;
                            const active = idx === activeIndex;
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => go(item.href)}
                                    onMouseEnter={() => setActiveIndex(idx)}
                                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition ${
                                        active ? "bg-accent-soft text-foreground" : "text-foreground hover:bg-surface-2"
                                    }`}
                                >
                                    <Icon className="h-4 w-4 shrink-0 text-muted" />
                                    <span className="flex-1 truncate text-sm font-medium">{item.label}</span>
                                    {item.sublabel && (
                                        <span className="shrink-0 truncate text-xs text-muted">{item.sublabel}</span>
                                    )}
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </div>
    );
}
