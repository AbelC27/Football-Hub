"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Sparkles, ArrowRight } from "lucide-react";
import { Match, getMatchXGLive, getMatchXGPreMatch } from "@/lib/api";
import { getTeamColor } from "@/lib/teamColors";

/**
 * "Match of the Day" hero. Picks one featured match (passed in by the
 * dashboard) and renders both crests over a team-colored animated gradient,
 * with live/pre-match xG fetched on demand.
 */

function Crest({ logo, name, initial }: { logo?: string; name?: string; initial: string }) {
    if (logo) {
        return <img src={logo} alt={name || ""} className="h-16 w-16 object-contain drop-shadow-lg md:h-20 md:w-20" />;
    }
    return (
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 text-2xl font-black text-white md:h-20 md:w-20">
            {initial}
        </div>
    );
}

export function MatchOfTheDayHero({ match }: { match: Match }) {
    const homeColor = getTeamColor(match.home_team_name);
    const awayColor = getTeamColor(match.away_team_name);
    const isLive = ["LIVE", "HT", "ET", "P", "1H", "2H"].includes(match.status.toUpperCase());
    const isFinished = match.status.toUpperCase() === "FT";

    const xgQuery = useQuery({
        queryKey: ["motd-xg", match.id, isLive],
        queryFn: async (): Promise<{ home: number; away: number }> => {
            if (isLive) {
                const live = await getMatchXGLive(match.id);
                return { home: live.home_current_xg, away: live.away_current_xg };
            }
            const pre = await getMatchXGPreMatch(match.id);
            return { home: pre.home.xg, away: pre.away.xg };
        },
        retry: false,
        staleTime: 30_000,
    });

    const homeXg = xgQuery.data?.home ?? null;
    const awayXg = xgQuery.data?.away ?? null;

    return (
        <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="relative mb-10 overflow-hidden rounded-3xl border border-border shadow-2xl"
        >
            {/* Animated team-colored gradient backdrop */}
            <div
                className="animate-gradient-pan absolute inset-0"
                style={{
                    background: `linear-gradient(115deg, ${homeColor.primary} 0%, #0b1220 48%, #0b1220 52%, ${awayColor.primary} 100%)`,
                }}
            />
            <div className="absolute inset-0 bg-black/25" />

            <div className="relative p-6 md:p-10">
                <div className="mb-6 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-white/90">
                    <Sparkles className="h-4 w-4" />
                    Match of the Day
                    {isLive && (
                        <span className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-live/90 px-2 py-0.5 text-white">
                            <span className="live-pulse h-1.5 w-1.5 rounded-full bg-white" />
                            LIVE
                        </span>
                    )}
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 md:gap-8">
                    {/* Home */}
                    <div className="flex flex-col items-center gap-3 text-center md:flex-row md:text-left">
                        <Crest logo={match.home_team_logo} name={match.home_team_name} initial={match.home_team_name?.[0] || "H"} />
                        <div>
                            <h2 className="text-lg font-black text-white md:text-2xl">
                                {match.home_team_name || `Team ${match.home_team_id}`}
                            </h2>
                            {typeof homeXg === "number" && (
                                <p className="text-xs text-white/70">{homeXg.toFixed(2)} xG</p>
                            )}
                        </div>
                    </div>

                    {/* Score / status */}
                    <div className="text-center">
                        {isLive || isFinished ? (
                            <p className="text-4xl font-black text-white md:text-6xl">
                                {match.home_score ?? 0}<span className="mx-1 text-white/50">:</span>{match.away_score ?? 0}
                            </p>
                        ) : (
                            <p className="text-2xl font-black text-white md:text-4xl">VS</p>
                        )}
                        <p className="mt-1 text-xs font-medium uppercase tracking-wide text-white/70">{match.status}</p>
                    </div>

                    {/* Away */}
                    <div className="flex flex-col items-center gap-3 text-center md:flex-row-reverse md:text-right">
                        <Crest logo={match.away_team_logo} name={match.away_team_name} initial={match.away_team_name?.[0] || "A"} />
                        <div>
                            <h2 className="text-lg font-black text-white md:text-2xl">
                                {match.away_team_name || `Team ${match.away_team_id}`}
                            </h2>
                            {typeof awayXg === "number" && (
                                <p className="text-xs text-white/70">{awayXg.toFixed(2)} xG</p>
                            )}
                        </div>
                    </div>
                </div>

                {/* Win-probability bar */}
                {match.prediction && (
                    <div className="mx-auto mt-8 max-w-xl">
                        <div className="flex h-2.5 overflow-hidden rounded-full ring-1 ring-white/30">
                            <div style={{ width: `${match.prediction.home_win_prob * 100}%`, background: homeColor.primary }} />
                            <div style={{ width: `${match.prediction.draw_prob * 100}%`, background: "rgba(255,255,255,0.4)" }} />
                            <div style={{ width: `${match.prediction.away_win_prob * 100}%`, background: awayColor.primary }} />
                        </div>
                        <div className="mt-1.5 flex justify-between text-[11px] font-semibold text-white/80">
                            <span>{(match.prediction.home_win_prob * 100).toFixed(0)}%</span>
                            <span>Draw {(match.prediction.draw_prob * 100).toFixed(0)}%</span>
                            <span>{(match.prediction.away_win_prob * 100).toFixed(0)}%</span>
                        </div>
                    </div>
                )}

                <div className="mt-8 flex justify-center">
                    <Link
                        href={`/match/${match.id}`}
                        className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-black shadow-lg transition hover:scale-105"
                    >
                        View Match Experience
                        <ArrowRight className="h-4 w-4" />
                    </Link>
                </div>
            </div>
        </motion.div>
    );
}
