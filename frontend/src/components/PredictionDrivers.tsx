'use client';

import { MatchExperienceRecentMatch } from '@/lib/api';
import { getTeamColor } from '@/lib/teamColors';
import { Info } from 'lucide-react';

/**
 * Prediction explainability.
 *
 * The model itself doesn't expose a per-prediction feature attribution, so we
 * reconstruct the headline drivers from the same public inputs shown on the
 * page — recent form, pre-match xG, and home advantage — and present which
 * side each favors and how strongly. Clearly labeled as a derived view.
 */

interface Driver {
    label: string;
    detail: string;
    /** -1 (fully away) … 0 (neutral) … +1 (fully home). */
    lean: number;
}

function formPoints(matches: MatchExperienceRecentMatch[]): number {
    return matches.reduce((acc, m) => acc + (m.result === 'W' ? 3 : m.result === 'D' ? 1 : 0), 0);
}

export function PredictionDrivers({
    homeName,
    awayName,
    homeForm,
    awayForm,
    homeXg,
    awayXg,
}: {
    homeName: string;
    awayName: string;
    homeForm: MatchExperienceRecentMatch[];
    awayForm: MatchExperienceRecentMatch[];
    homeXg?: number | null;
    awayXg?: number | null;
}) {
    const homeColor = getTeamColor(homeName);
    const awayColor = getTeamColor(awayName);

    const drivers: Driver[] = [];

    // 1) Recent form (points over last 5).
    if (homeForm.length > 0 || awayForm.length > 0) {
        const hp = formPoints(homeForm);
        const ap = formPoints(awayForm);
        const denom = Math.max(hp + ap, 1);
        const lean = (hp - ap) / denom;
        drivers.push({
            label: 'Recent form',
            detail: `${hp} vs ${ap} pts (last 5)`,
            lean: Math.max(-1, Math.min(1, lean)),
        });
    }

    // 2) Expected goals (pre-match xG).
    if (typeof homeXg === 'number' && typeof awayXg === 'number') {
        const denom = Math.max(homeXg + awayXg, 0.1);
        const lean = (homeXg - awayXg) / denom;
        drivers.push({
            label: 'Expected goals (xG)',
            detail: `${homeXg.toFixed(2)} vs ${awayXg.toFixed(2)}`,
            lean: Math.max(-1, Math.min(1, lean)),
        });
    }

    // 3) Home advantage — a small, constant lean toward the home side.
    drivers.push({
        label: 'Home advantage',
        detail: `${homeName} playing at home`,
        lean: 0.25,
    });

    if (drivers.length === 0) return null;

    return (
        <div className="mt-4 rounded-xl border border-border bg-surface-2/50 p-4">
            <div className="mb-3 flex items-center gap-2">
                <Info className="h-4 w-4 text-accent" />
                <h4 className="text-sm font-semibold text-foreground">What&apos;s informing this prediction</h4>
            </div>

            <div className="mb-3 flex justify-between text-xs font-semibold">
                <span style={{ color: homeColor.primary }}>{homeName}</span>
                <span style={{ color: awayColor.primary }}>{awayName}</span>
            </div>

            <div className="space-y-3">
                {drivers.map((d) => {
                    const pct = Math.abs(d.lean) * 50; // half-width fill
                    const towardHome = d.lean >= 0;
                    return (
                        <div key={d.label}>
                            <div className="mb-1 flex items-center justify-between text-xs">
                                <span className="font-medium text-foreground">{d.label}</span>
                                <span className="text-muted">{d.detail}</span>
                            </div>
                            <div className="relative h-2.5 overflow-hidden rounded-full bg-surface-3">
                                {/* center marker */}
                                <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-border" />
                                <span
                                    className="absolute top-0 h-full"
                                    style={{
                                        width: `${pct}%`,
                                        [towardHome ? 'right' : 'left']: '50%',
                                        background: towardHome ? homeColor.primary : awayColor.primary,
                                    } as React.CSSProperties}
                                />
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
