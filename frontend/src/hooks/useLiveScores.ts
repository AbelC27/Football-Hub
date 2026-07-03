'use client';

import { useEffect, useRef, useState } from 'react';
import { getLiveMatches, Match } from '@/lib/api';
import { useWebSocket } from '@/hooks/useWebSocket';

const WS_URL = 'ws://localhost:8000/ws/live';
const POLL_MS = 30_000;

export interface GoalEvent {
    match: Match;
    side: 'home' | 'away';
    previousTotal: number;
    newTotal: number;
}

/**
 * Single source of truth for "what's live right now".
 *
 * REST gives us the full match objects (team names, logos, ids) which the
 * websocket payload lacks; the websocket then patches scores/status in real
 * time by match_id. When an aggregate score increases we surface a GoalEvent
 * so callers can notify / celebrate.
 */
export function useLiveScores(onGoal?: (goal: GoalEvent) => void) {
    const [matches, setMatches] = useState<Match[]>([]);
    const lastMessage = useWebSocket(WS_URL);

    // Track per-match aggregate score so we can detect increases (goals).
    const totalsRef = useRef<Record<number, number>>({});
    const onGoalRef = useRef(onGoal);
    useEffect(() => {
        onGoalRef.current = onGoal;
    }, [onGoal]);

    const recordTotals = (list: Match[]) => {
        for (const m of list) {
            totalsRef.current[m.id] = (m.home_score ?? 0) + (m.away_score ?? 0);
        }
    };

    // Poll the live list on an interval.
    useEffect(() => {
        let cancelled = false;
        const aborter = new AbortController();

        const load = async () => {
            try {
                const res = await getLiveMatches({ status: 'live', limit: 50, signal: aborter.signal });
                if (cancelled) return;
                // Seed baselines on first load so we don't fire for historical goals.
                if (Object.keys(totalsRef.current).length === 0) recordTotals(res.items);
                setMatches(res.items);
            } catch {
                /* transient; keep previous list */
            }
        };

        load();
        const interval = setInterval(load, POLL_MS);
        return () => {
            cancelled = true;
            aborter.abort();
            clearInterval(interval);
        };
    }, []);

    // Apply websocket score/status updates and detect goals.
    useEffect(() => {
        if (!lastMessage || lastMessage.type !== 'match_update' || !lastMessage.data) return;
        const data = lastMessage.data as {
            match_id: number;
            status?: string;
            current_minute?: number;
            home_score?: number;
            away_score?: number;
        };

        setMatches((prev) => {
            const idx = prev.findIndex((m) => m.id === Number(data.match_id));
            if (idx === -1) return prev;

            const current = prev[idx];
            const nextHome = typeof data.home_score === 'number' ? data.home_score : current.home_score ?? 0;
            const nextAway = typeof data.away_score === 'number' ? data.away_score : current.away_score ?? 0;
            const newTotal = nextHome + nextAway;
            const prevTotal = totalsRef.current[current.id] ?? (current.home_score ?? 0) + (current.away_score ?? 0);

            if (newTotal > prevTotal) {
                const side: 'home' | 'away' =
                    nextHome > (current.home_score ?? 0) ? 'home' : 'away';
                onGoalRef.current?.({ match: { ...current, home_score: nextHome, away_score: nextAway }, side, previousTotal: prevTotal, newTotal });
            }
            totalsRef.current[current.id] = newTotal;

            const updated = [...prev];
            updated[idx] = {
                ...current,
                home_score: nextHome,
                away_score: nextAway,
                status: data.status || current.status,
            };
            return updated;
        });
    }, [lastMessage]);

    return { matches };
}
