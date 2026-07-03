'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Bell, BellOff, Radio } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useLiveScores, GoalEvent } from '@/hooks/useLiveScores';
import { celebrate } from '@/components/Confetti';

const LIVE_STATUSES = ['LIVE', 'HT', 'ET', 'P', '1H', '2H'];

function notificationsSupported() {
    return typeof window !== 'undefined' && 'Notification' in window;
}

export function LiveScoreTicker() {
    const { user } = useAuth();
    const favoriteTeamId = user?.favorite_team_id ?? null;
    const [notifyEnabled, setNotifyEnabled] = useState(false);

    useEffect(() => {
        if (notificationsSupported() && Notification.permission === 'granted') {
            setNotifyEnabled(true);
        }
    }, []);

    const handleGoal = useCallback(
        (goal: GoalEvent) => {
            const { match, side } = goal;
            const scorerName = side === 'home' ? match.home_team_name : match.away_team_name;
            const involvesFavorite =
                favoriteTeamId != null &&
                (match.home_team_id === favoriteTeamId || match.away_team_id === favoriteTeamId);

            if (involvesFavorite) {
                celebrate({ particleCount: 160 });
                toast.success(`⚽ GOAL! ${match.home_team_name} ${match.home_score}–${match.away_score} ${match.away_team_name}`);
                if (notifyEnabled && notificationsSupported() && Notification.permission === 'granted') {
                    try {
                        new Notification('⚽ GOAL!', {
                            body: `${scorerName} scored — ${match.home_team_name} ${match.home_score}–${match.away_score} ${match.away_team_name}`,
                            tag: `goal-${match.id}-${goal.newTotal}`,
                        });
                    } catch {
                        /* notification construction can throw on some platforms; ignore */
                    }
                }
            }
        },
        [favoriteTeamId, notifyEnabled]
    );

    const { matches } = useLiveScores(handleGoal);

    const liveMatches = matches.filter((m) => LIVE_STATUSES.includes((m.status || '').toUpperCase()));

    const toggleNotifications = async () => {
        if (!notificationsSupported()) {
            toast.error('Notifications are not supported in this browser.');
            return;
        }
        if (notifyEnabled) {
            setNotifyEnabled(false);
            toast('Goal alerts muted.');
            return;
        }
        const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
        if (permission === 'granted') {
            setNotifyEnabled(true);
            toast.success(favoriteTeamId ? 'Goal alerts on for your favorite team.' : 'Set a favorite team in your profile to get goal alerts.');
        } else {
            toast.error('Notification permission denied.');
        }
    };

    if (liveMatches.length === 0) return null;

    // Duplicate the list so the marquee scrolls seamlessly.
    const row = [...liveMatches, ...liveMatches];

    return (
        <div className="flex items-center gap-3 border-b border-border bg-surface-2/80 px-3 py-1.5 backdrop-blur-sm">
            <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-live/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-live">
                <Radio className="h-3 w-3" />
                Live
            </span>

            <div className="group relative flex-1 overflow-hidden">
                <div className="animate-marquee flex w-max items-center gap-6 group-hover:[animation-play-state:paused]">
                    {row.map((m, i) => {
                        const fav =
                            favoriteTeamId != null &&
                            (m.home_team_id === favoriteTeamId || m.away_team_id === favoriteTeamId);
                        return (
                            <Link
                                key={`${m.id}-${i}`}
                                href={`/match/${m.id}`}
                                className={`flex shrink-0 items-center gap-2 text-xs ${fav ? 'font-bold text-foreground' : 'text-muted hover:text-foreground'}`}
                            >
                                {fav && <span className="text-[10px]">⭐</span>}
                                {m.home_team_logo && <img src={m.home_team_logo} alt="" className="h-4 w-4 object-contain" />}
                                <span className="max-w-[120px] truncate">{m.home_team_name}</span>
                                <span className="font-mono font-bold text-foreground">
                                    {m.home_score ?? 0}–{m.away_score ?? 0}
                                </span>
                                <span className="max-w-[120px] truncate">{m.away_team_name}</span>
                                {m.away_team_logo && <img src={m.away_team_logo} alt="" className="h-4 w-4 object-contain" />}
                                <span className="text-[10px] text-live">{(m.status || '').toUpperCase()}</span>
                                <span className="mx-1 text-border">|</span>
                            </Link>
                        );
                    })}
                </div>
            </div>

            <button
                onClick={toggleNotifications}
                aria-label={notifyEnabled ? 'Mute goal alerts' : 'Enable goal alerts'}
                title={notifyEnabled ? 'Goal alerts on' : 'Enable goal alerts for your favorite team'}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-[11px] text-muted transition hover:text-foreground"
            >
                {notifyEnabled ? <Bell className="h-3.5 w-3.5 text-brand" /> : <BellOff className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">Alerts</span>
            </button>
        </div>
    );
}
