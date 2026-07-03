'use client';

import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { Activity, LineChart as LineIcon, Radar as RadarIcon } from 'lucide-react';
import { PlayerDetailed, getPlayerSeasonTrend } from '@/lib/api';

const ResponsiveRadar = dynamic(() => import('@nivo/radar').then((m) => m.ResponsiveRadar), { ssr: false });
const ResponsiveLine = dynamic(() => import('@nivo/line').then((m) => m.ResponsiveLine), { ssr: false });

function nivoTheme(isDark: boolean) {
    const text = isDark ? '#cbd5e1' : '#3f3f46';
    const grid = isDark ? '#334155' : '#e4e4e7';
    return {
        background: 'transparent',
        text: { fill: text, fontSize: 12 },
        axis: { ticks: { line: { stroke: grid }, text: { fill: text, fontSize: 11 } }, legend: { text: { fill: text } } },
        grid: { line: { stroke: grid, strokeWidth: 1 } },
        tooltip: { container: { background: isDark ? '#0f172a' : '#ffffff', color: isDark ? '#e2e8f0' : '#111827', borderRadius: 10, border: `1px solid ${grid}`, fontSize: 12 } },
    };
}

function clampPct(value: number | null | undefined, max: number): number {
    if (value == null || max <= 0) return 0;
    return Math.max(0, Math.min(100, Number(((value / max) * 100).toFixed(1))));
}

export function PlayerInsights({ player }: { player: PlayerDetailed }) {
    const { resolvedTheme } = useTheme();
    const isDark = resolvedTheme === 'dark';
    const theme = nivoTheme(isDark);
    const stats = player.stats ?? {};

    const trendQuery = useQuery({
        queryKey: ['player-season-trend', player.id],
        queryFn: () => getPlayerSeasonTrend(player.id),
        retry: false,
        staleTime: 60_000,
    });

    // --- Attribute radar (real season aggregates, normalized) ---
    const rating = stats.overall_rating ?? (stats.rating ? Math.round(stats.rating * 10) : null);
    const disciplineScore = (() => {
        const y = stats.yellow_cards ?? 0;
        const r = stats.red_cards ?? 0;
        return Math.max(0, 100 - (y * 8 + r * 25));
    })();
    const radarData = [
        { metric: 'Finishing', value: clampPct(stats.goals, 20) },
        { metric: 'Creativity', value: clampPct(stats.assists, 12) },
        { metric: 'Workload', value: clampPct(stats.minutes, 3000) },
        { metric: 'Rating', value: rating != null ? clampPct(rating, 99) : 0 },
        { metric: 'Discipline', value: disciplineScore },
    ];

    // --- Season trend line ---
    const points = trendQuery.data?.points ?? [];
    const lineData = points.length > 0 ? [
        { id: 'Goals', color: '#16a34a', data: points.map((p) => ({ x: p.label, y: p.cumulative_goals })) },
        { id: 'Assists', color: '#2563eb', data: points.map((p) => ({ x: p.label, y: p.cumulative_assists })) },
    ] : [];

    return (
        <div className="space-y-6">
            {/* Attribute radar */}
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
                <div className="mb-2 flex items-center gap-2">
                    <RadarIcon className="h-5 w-5 text-accent" />
                    <h3 className="text-lg font-bold text-foreground">Attribute Profile</h3>
                </div>
                <p className="mb-2 text-xs text-muted">Season aggregates normalized to a 0–100 scale.</p>
                <div className="h-[300px] w-full">
                    <ResponsiveRadar
                        data={radarData}
                        keys={['value']}
                        indexBy="metric"
                        maxValue={100}
                        margin={{ top: 40, right: 60, bottom: 40, left: 60 }}
                        curve="linearClosed"
                        borderWidth={2}
                        borderColor={{ from: 'color' }}
                        gridLabelOffset={16}
                        dotSize={8}
                        dotColor={{ theme: 'background' }}
                        dotBorderWidth={2}
                        colors={['#2563eb']}
                        fillOpacity={0.2}
                        blendMode={isDark ? 'screen' : 'multiply'}
                        motionConfig="gentle"
                        theme={theme}
                    />
                </div>
            </div>

            {/* Season trend */}
            <div className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
                <div className="mb-2 flex items-center gap-2">
                    <LineIcon className="h-5 w-5 text-brand" />
                    <h3 className="text-lg font-bold text-foreground">Season Trend</h3>
                </div>
                {trendQuery.isPending ? (
                    <p className="py-12 text-center text-sm text-muted">Loading trend…</p>
                ) : lineData.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-12 text-center">
                        <Activity className="h-8 w-8 text-muted" />
                        <p className="text-sm text-muted">No per-match goal/assist events recorded for this player yet.</p>
                    </div>
                ) : (
                    <div className="h-[300px] w-full">
                        <ResponsiveLine
                            data={lineData}
                            margin={{ top: 20, right: 24, bottom: 56, left: 44 }}
                            xScale={{ type: 'point' }}
                            yScale={{ type: 'linear', min: 0, max: 'auto' }}
                            curve="monotoneX"
                            axisBottom={{ tickRotation: -40, legend: 'Match', legendOffset: 48, legendPosition: 'middle' }}
                            axisLeft={{ legend: 'Cumulative', legendOffset: -38, legendPosition: 'middle' }}
                            colors={['#16a34a', '#2563eb']}
                            pointSize={7}
                            pointBorderWidth={2}
                            pointColor={{ theme: 'background' }}
                            pointBorderColor={{ from: 'serieColor' }}
                            enableGridX={false}
                            useMesh
                            theme={theme}
                            legends={[{ anchor: 'top-left', direction: 'row', translateY: -2, itemWidth: 80, itemHeight: 16, symbolSize: 10, symbolShape: 'circle', itemTextColor: isDark ? '#cbd5e1' : '#3f3f46' }]}
                        />
                    </div>
                )}
            </div>

        </div>
    );
}
