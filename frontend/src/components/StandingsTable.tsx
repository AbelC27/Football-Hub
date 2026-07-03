'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Trophy, Medal, ChevronRight } from 'lucide-react';
import { motion } from 'framer-motion';
import { LoadingSpinner } from './LoadingSpinner';

const API_BASE_URL = "http://localhost:8000/api/v1";

export interface TeamStanding {
    rank: number;
    team_id: number;
    team_name: string;
    team_logo?: string;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    goals_for: number;
    goals_against: number;
    goal_difference: number;
    points: number;
    form: string;
}

async function getStandings(leagueId: number): Promise<TeamStanding[]> {
    const res = await fetch(`${API_BASE_URL}/league/${leagueId}/standings`);
    if (!res.ok) throw new Error("Failed to fetch standings");
    const payload = await res.json();
    // Tournament leagues return a grouped object; this flat table only renders
    // regular leagues, so guard against the non-array shape.
    return Array.isArray(payload) ? payload : [];
}

type Zone = 'champions' | 'europa' | 'relegation' | null;

function getZone(rank: number, total: number): Zone {
    if (rank <= 4) return 'champions';
    if (rank <= 6) return 'europa';
    if (total > 6 && rank >= total - 2) return 'relegation';
    return null;
}

const ZONE_BAR: Record<Exclude<Zone, null>, string> = {
    champions: 'var(--accent)',
    europa: 'var(--brand)',
    relegation: 'var(--loss)',
};

const FormPills = ({ form }: { form: string }) => {
    if (!form) return <span className="text-xs text-muted">—</span>;
    return (
        <div className="flex gap-1">
            {form.split('').slice(-5).map((result, idx) => (
                <span
                    key={idx}
                    title={result === 'W' ? 'Win' : result === 'D' ? 'Draw' : 'Loss'}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-xs font-bold text-white"
                    style={{ background: result === 'W' ? 'var(--win)' : result === 'D' ? 'var(--draw)' : 'var(--loss)' }}
                >
                    {result}
                </span>
            ))}
        </div>
    );
};

export function StandingsTable({ leagueId = 2021, leagueName = "Premier League" }: { leagueId?: number, leagueName?: string }) {
    const [standings, setStandings] = useState<TeamStanding[]>([]);
    const [loading, setLoading] = useState(true);
    const [trackedLeagueId, setTrackedLeagueId] = useState(leagueId);

    if (trackedLeagueId !== leagueId) {
        setTrackedLeagueId(leagueId);
        setLoading(true);
    }

    useEffect(() => {
        getStandings(leagueId)
            .then(setStandings)
            .catch(console.error)
            .finally(() => setLoading(false));
    }, [leagueId]);

    if (loading) return <LoadingSpinner />;

    const total = standings.length;

    return (
        <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="w-full"
        >
            <div className="mb-6 flex items-center gap-3">
                <Trophy className="h-8 w-8 text-draw" />
                <h2 className="text-3xl font-black text-foreground">{leagueName} Standings</h2>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border shadow-xl">
                <table className="w-full bg-surface text-sm">
                    <thead>
                        <tr className="bg-surface-2 text-muted">
                            <th className="p-4 text-left font-bold">#</th>
                            <th className="p-4 text-left font-bold">Team</th>
                            <th className="hidden p-4 text-center font-bold sm:table-cell">P</th>
                            <th className="hidden p-4 text-center font-bold md:table-cell">W</th>
                            <th className="hidden p-4 text-center font-bold md:table-cell">D</th>
                            <th className="hidden p-4 text-center font-bold md:table-cell">L</th>
                            <th className="hidden p-4 text-center font-bold lg:table-cell">GF</th>
                            <th className="hidden p-4 text-center font-bold lg:table-cell">GA</th>
                            <th className="p-4 text-center font-bold">GD</th>
                            <th className="p-4 text-center font-bold">Pts</th>
                            <th className="hidden p-4 text-center font-bold xl:table-cell">Form</th>
                            <th className="p-4" aria-hidden />
                        </tr>
                    </thead>
                    <tbody>
                        {standings.map((team, idx) => {
                            const zone = getZone(team.rank, total);
                            return (
                                <motion.tr
                                    key={team.team_id}
                                    initial={{ opacity: 0, x: -20 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    transition={{ delay: idx * 0.02 }}
                                    onClick={() => { window.location.href = `/team/${team.team_id}`; }}
                                    className="group cursor-pointer border-b border-border transition-colors hover:bg-surface-2"
                                >
                                    <td className="p-4">
                                        <div className="flex items-center gap-2">
                                            <span
                                                className="h-8 w-1 rounded-full"
                                                style={{ background: zone ? ZONE_BAR[zone] : 'transparent' }}
                                                aria-hidden
                                            />
                                            {team.rank === 1 && <Medal className="h-5 w-5 text-draw" />}
                                            {team.rank === 2 && <Medal className="h-5 w-5 text-muted" />}
                                            {team.rank === 3 && <Medal className="h-5 w-5 text-orange-600" />}
                                            <span className="font-bold text-foreground">{team.rank}</span>
                                        </div>
                                    </td>
                                    <td className="p-4">
                                        <Link
                                            href={`/team/${team.team_id}`}
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex items-center gap-3"
                                        >
                                            {team.team_logo ? (
                                                <img src={team.team_logo} alt={team.team_name} className="h-8 w-8 object-contain" />
                                            ) : (
                                                <div className="h-8 w-8 rounded-full bg-surface-3" />
                                            )}
                                            <span className="font-semibold text-foreground group-hover:text-accent">
                                                {team.team_name}
                                            </span>
                                        </Link>
                                    </td>
                                    <td className="hidden p-4 text-center text-muted sm:table-cell">{team.played}</td>
                                    <td className="hidden p-4 text-center text-muted md:table-cell">{team.won}</td>
                                    <td className="hidden p-4 text-center text-muted md:table-cell">{team.drawn}</td>
                                    <td className="hidden p-4 text-center text-muted md:table-cell">{team.lost}</td>
                                    <td className="hidden p-4 text-center text-muted lg:table-cell">{team.goals_for}</td>
                                    <td className="hidden p-4 text-center text-muted lg:table-cell">{team.goals_against}</td>
                                    <td className="p-4 text-center">
                                        <span
                                            className="font-semibold"
                                            style={{ color: team.goal_difference > 0 ? 'var(--win)' : team.goal_difference < 0 ? 'var(--loss)' : 'var(--muted)' }}
                                        >
                                            {team.goal_difference > 0 ? '+' : ''}{team.goal_difference}
                                        </span>
                                    </td>
                                    <td className="p-4 text-center">
                                        <span className="text-lg font-black text-foreground">{team.points}</span>
                                    </td>
                                    <td className="hidden p-4 xl:table-cell">
                                        <FormPills form={team.form} />
                                    </td>
                                    <td className="p-4 text-right">
                                        <ChevronRight className="ml-auto h-4 w-4 text-muted opacity-0 transition group-hover:opacity-100" />
                                    </td>
                                </motion.tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Legend */}
            <div className="mt-6 flex flex-wrap justify-center gap-6 text-sm">
                <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded" style={{ background: 'var(--accent)' }} />
                    <span className="text-muted">Champions League</span>
                </div>
                <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded" style={{ background: 'var(--brand)' }} />
                    <span className="text-muted">Europa League</span>
                </div>
                <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded" style={{ background: 'var(--loss)' }} />
                    <span className="text-muted">Relegation</span>
                </div>
            </div>
        </motion.div>
    );
}
