'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Star, ArrowRight, BarChart3, UserRound } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { getTeamDetails, getPlayerEnhanced } from '@/lib/api';
import { getTeamColor, withAlpha } from '@/lib/teamColors';

/**
 * Personalized "My Teams" panel driven by the user's saved favorites
 * (favorite_team_id / favorite_player_id). Renders only for authenticated
 * users; nudges them to set favorites when none are chosen.
 */
export function MyTeams() {
    const { user, isAuthenticated } = useAuth();
    const router = useRouter();
    const favoriteTeamId = user?.favorite_team_id ?? null;
    const favoritePlayerId = user?.favorite_player_id ?? null;

    const teamQuery = useQuery({
        queryKey: ['fav-team', favoriteTeamId],
        queryFn: () => getTeamDetails(favoriteTeamId as number),
        enabled: !!favoriteTeamId,
        retry: false,
        staleTime: 60_000,
    });

    const playerQuery = useQuery({
        queryKey: ['fav-player', favoritePlayerId],
        queryFn: () => getPlayerEnhanced(favoritePlayerId as number),
        enabled: !!favoritePlayerId,
        retry: false,
        staleTime: 60_000,
    });

    if (!isAuthenticated) return null;

    // No favorites set yet — gentle nudge.
    if (!favoriteTeamId && !favoritePlayerId) {
        return (
            <div className="mb-8 flex flex-col items-center justify-between gap-3 rounded-2xl border border-dashed border-border bg-surface/50 p-5 sm:flex-row">
                <div className="flex items-center gap-3">
                    <Star className="h-5 w-5 text-brand" />
                    <p className="text-sm text-muted">
                        Pick a favorite team and player to get a personalized dashboard and goal alerts.
                    </p>
                </div>
                <Link
                    href="/profile"
                    className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-brand to-accent px-4 py-2 text-sm font-semibold text-white"
                >
                    Set favorites <ArrowRight className="h-4 w-4" />
                </Link>
            </div>
        );
    }

    const team = teamQuery.data;
    const player = playerQuery.data;
    const teamColor = getTeamColor(team?.name);

    return (
        <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="mb-8"
        >
            <div className="mb-3 flex items-center gap-2">
                <Star className="h-5 w-5 text-brand" fill="currentColor" />
                <h2 className="text-lg font-bold text-foreground">My Teams</h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                {/* Favorite team — clickable card (div, not an anchor) so the
                    inner "Stats" link isn't nested inside another <a>. */}
                {favoriteTeamId && (
                    <div
                        role="link"
                        tabIndex={0}
                        onClick={() => team && router.push(`/team/${team.id}`)}
                        onKeyDown={(e) => { if (team && (e.key === 'Enter' || e.key === ' ')) router.push(`/team/${team.id}`); }}
                        className="group block cursor-pointer"
                    >
                        <div
                            className="relative h-full overflow-hidden rounded-2xl border border-border p-5"
                            style={{ background: `linear-gradient(120deg, ${withAlpha(teamColor.primary, 0.9)}, ${withAlpha(teamColor.primary, 0.55)})`, color: teamColor.onPrimary }}
                        >
                            <div className="flex items-center gap-4">
                                <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-white/15 p-2">
                                    {team?.logo_url ? (
                                        <img src={team.logo_url} alt={team.name} className="h-full w-full object-contain" />
                                    ) : (
                                        <Star className="h-7 w-7" />
                                    )}
                                </div>
                                <div className="min-w-0">
                                    <p className="text-xs uppercase tracking-wide opacity-80">Favorite team</p>
                                    <h3 className="truncate text-xl font-black">
                                        {team?.name ?? (teamQuery.isError ? 'Team unavailable' : 'Loading…')}
                                    </h3>
                                    {team?.league && <p className="truncate text-sm opacity-90">{team.league.name}</p>}
                                </div>
                            </div>
                            <div className="mt-4 flex gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold">
                                    View squad <ArrowRight className="h-3.5 w-3.5" />
                                </span>
                                {team && (
                                    <Link
                                        href={`/team/${team.id}/statistics`}
                                        onClick={(e) => e.stopPropagation()}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
                                    >
                                        <BarChart3 className="h-3.5 w-3.5" /> Stats
                                    </Link>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* Favorite player */}
                {favoritePlayerId && (
                    <Link href={player ? `/player/${player.id}` : '#'} className="group block">
                        <div className="flex h-full items-center gap-4 rounded-2xl border border-border bg-surface p-5 transition group-hover:border-accent">
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2">
                                {player?.photo_url ? (
                                    <img src={player.photo_url} alt={player.name} className="h-full w-full object-cover" />
                                ) : (
                                    <UserRound className="h-7 w-7 text-muted" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-xs uppercase tracking-wide text-muted">Favorite player</p>
                                <h3 className="truncate text-xl font-black text-foreground">
                                    {player?.name ?? (playerQuery.isError ? 'Player unavailable' : 'Loading…')}
                                </h3>
                                <p className="truncate text-sm text-muted">
                                    {player?.position}
                                    {player?.team ? ` · ${player.team.name}` : ''}
                                </p>
                            </div>
                            {player?.stats && (
                                <div className="hidden shrink-0 gap-3 sm:flex">
                                    <div className="text-center">
                                        <p className="text-lg font-black text-foreground">{player.stats.goals ?? 0}</p>
                                        <p className="text-[10px] uppercase text-muted">Goals</p>
                                    </div>
                                    <div className="text-center">
                                        <p className="text-lg font-black text-foreground">{player.stats.assists ?? 0}</p>
                                        <p className="text-[10px] uppercase text-muted">Assists</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    </Link>
                )}
            </div>
        </motion.section>
    );
}
