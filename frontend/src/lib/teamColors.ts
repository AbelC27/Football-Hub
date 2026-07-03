/**
 * Team color resolution.
 *
 * The backend does not expose brand colors, so we resolve a primary color
 * for each team from a curated table of well-known clubs, falling back to a
 * deterministic hash of the team name. The fallback is stable (same name ->
 * same color) and tuned to pleasant, well-saturated hues so headers and
 * accents look intentional rather than random.
 */

export interface TeamColor {
    /** Primary brand color, e.g. "#c8102e". */
    primary: string;
    /** A readable text color (black or white) to sit on top of `primary`. */
    onPrimary: string;
}

// Curated primaries for clubs across the Top 5 leagues + UCL regulars.
// Keys are normalized (lowercased, trimmed). Partial matching handles
// provider naming variants ("FC", "CF", "AFC", city suffixes, etc.).
const CURATED: Record<string, string> = {
    arsenal: '#ef0107',
    'aston villa': '#95bfe5',
    bournemouth: '#da291c',
    brentford: '#e30613',
    brighton: '#0057b8',
    chelsea: '#034694',
    'crystal palace': '#1b458f',
    everton: '#003399',
    fulham: '#000000',
    liverpool: '#c8102e',
    'luton town': '#f78f1e',
    'manchester city': '#6cabdd',
    'manchester united': '#da291c',
    'newcastle united': '#241f20',
    'nottingham forest': '#dd0000',
    'sheffield united': '#ee2737',
    tottenham: '#132257',
    'west ham': '#7a263a',
    wolverhampton: '#fdb913',
    wolves: '#fdb913',
    burnley: '#6c1d45',
    // La Liga
    'real madrid': '#00529f',
    barcelona: '#a50044',
    'atletico madrid': '#cb3524',
    sevilla: '#d51b23',
    valencia: '#ee3524',
    villarreal: '#ffe667',
    'real sociedad': '#0067b1',
    'athletic club': '#ee2523',
    'athletic bilbao': '#ee2523',
    betis: '#00954c',
    // Bundesliga
    'bayern munich': '#dc052d',
    'bayern münchen': '#dc052d',
    'borussia dortmund': '#fde100',
    'rb leipzig': '#dd0741',
    'bayer leverkusen': '#e32219',
    'borussia monchengladbach': '#000000',
    'eintracht frankfurt': '#e1000f',
    'vfb stuttgart': '#e32219',
    'wolfsburg': '#65b32e',
    // Serie A
    juventus: '#000000',
    'inter milan': '#0068a8',
    'internazionale': '#0068a8',
    'ac milan': '#fb090b',
    napoli: '#12a0d7',
    roma: '#8e1f2f',
    lazio: '#87d8f7',
    atalanta: '#1d71b8',
    fiorentina: '#592c82',
    // Ligue 1
    'paris saint-germain': '#004170',
    'paris saint germain': '#004170',
    psg: '#004170',
    marseille: '#2faee0',
    monaco: '#e51b22',
    lyon: '#1d2d5c',
    lille: '#e01e13',
    nice: '#ed1c24',
};

function normalize(name: string): string {
    return name.trim().toLowerCase();
}

function curatedLookup(normalized: string): string | null {
    if (CURATED[normalized]) return CURATED[normalized];
    // Partial match so "Liverpool FC" / "FC Barcelona" resolve too.
    for (const key of Object.keys(CURATED)) {
        if (normalized.includes(key) || key.includes(normalized)) {
            return CURATED[key];
        }
    }
    return null;
}

/** Stable string hash (djb2) -> hue, used for the fallback color. */
function hashHue(str: string): number {
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 33) ^ str.charCodeAt(i);
    }
    return Math.abs(hash) % 360;
}

function hslToHex(h: number, s: number, l: number): string {
    const a = (s * Math.min(l, 1 - l)) / 100;
    const f = (n: number) => {
        const k = (n + h / 30) % 12;
        const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color)
            .toString(16)
            .padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}

/** Relative-luminance check to pick black/white text over the primary. */
function readableTextColor(hex: string): string {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const toLin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
    return luminance > 0.5 ? '#0b1220' : '#ffffff';
}

export function getTeamColor(teamName?: string | null): TeamColor {
    if (!teamName || !teamName.trim()) {
        return { primary: '#16a34a', onPrimary: '#ffffff' };
    }
    const normalized = normalize(teamName);
    const curated = curatedLookup(normalized);
    const primary = curated ?? hslToHex(hashHue(normalized), 62, 42);
    return { primary, onPrimary: readableTextColor(primary) };
}

/** Convert a hex to an `rgba()` string at the given alpha (0-1). */
export function withAlpha(hex: string, alpha: number): string {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
