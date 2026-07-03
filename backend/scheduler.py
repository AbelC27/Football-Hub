import logging
import os
import datetime
from typing import Dict, List, Optional

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.interval import IntervalTrigger
try:
    from backend.database import SessionLocal
    from backend.services.football_data_org import (
        fetch_competition_matches,
        fetch_competition_season_matches,
        parse_match_from_fd,
    )
    from backend.models import Match, League, Team
    from backend.generate_predictions import generate_predictions
    from backend.services.news_triggers import run_post_match_news, run_pre_derby_news
    from backend.services.live_broadcaster import enqueue_match_updates
except ImportError:
    from database import SessionLocal
    from services.football_data_org import (
        fetch_competition_matches,
        fetch_competition_season_matches,
        parse_match_from_fd,
    )
    from models import Match, League, Team
    from generate_predictions import generate_predictions
    from services.news_triggers import run_post_match_news, run_pre_derby_news
    from services.live_broadcaster import enqueue_match_updates
import pytz

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

COMPETITIONS_TO_REFRESH = [
    code.strip().upper()
    for code in os.getenv("FOOTBALL_DATA_COMPETITIONS", "PL,PD,BL1,SA,FL1,WC").split(",")
    if code.strip()
]


def _parse_fixture_datetime(raw_date: str) -> datetime.datetime:
    """Safely parse API datetime values to timezone-aware datetimes."""
    try:
        return datetime.datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
    except Exception:
        logger.warning("Could not parse fixture date '%s'. Falling back to UTC now.", raw_date)
        return datetime.datetime.now(tz=pytz.UTC)


def _upsert_league(db, league_data):
    league = db.query(League).filter(League.id == league_data["id"]).first()

    if not league:
        league = League(
            id=league_data["id"],
            name=league_data.get("name") or f"League {league_data['id']}",
            country="Unknown",
            logo_url=""
        )
        db.add(league)
        return league

    if league_data.get("name") and league.name != league_data["name"]:
        league.name = league_data["name"]

    return league


def _upsert_team(db, team_data, league_id: int):
    team = db.query(Team).filter(Team.id == team_data["id"]).first()

    if not team:
        team = Team(
            id=team_data["id"],
            name=team_data.get("name") or f"Team {team_data['id']}",
            logo_url=team_data.get("logo") or "",
            stadium="Unknown",
            league_id=league_id
        )
        db.add(team)
        return team

    if team_data.get("name"):
        team.name = team_data["name"]
    if team_data.get("logo"):
        team.logo_url = team_data["logo"]
    if team.league_id != league_id:
        team.league_id = league_id

    return team


LIVE_STATUSES = {"LIVE", "HT", "ET", "P", "1H", "2H"}
FINISHED_STATUSES = {"FT", "AET", "PEN"}
WC_LEAGUE_ID = 2000


def _kickoff_elapsed_minutes(start_time: datetime.datetime) -> Optional[float]:
    """Raw minutes since kickoff (negative if in the future, None if unknown).

    Unlike ``_derive_live_minute`` this is NOT clamped, so callers can tell a
    genuinely-live match from one whose kickoff was hours ago.
    """
    if start_time is None:
        return None
    now = datetime.datetime.now(tz=pytz.UTC)
    st = start_time if start_time.tzinfo else start_time.replace(tzinfo=pytz.UTC)
    return (now - st).total_seconds() / 60.0


def _derive_live_minute(start_time: datetime.datetime) -> Optional[int]:
    """
    Estimate elapsed minutes when the provider doesn't expose `minute`.
    Naive: doesn't know about HT/ET/stoppages, but always better than `None`
    on the UI. Clamped to 1..120.
    """
    if start_time is None:
        return None
    now = datetime.datetime.now(tz=pytz.UTC)
    if start_time.tzinfo is None:
        start_time = start_time.replace(tzinfo=pytz.UTC)
    elapsed = int((now - start_time).total_seconds() // 60)
    if elapsed < 1:
        return None
    return max(1, min(elapsed, 120))


def _persist_matches(db, matches_data):
    scanned_count = len(matches_data)
    inserted_count = 0
    updated_count = 0
    broadcast_payloads: List[Dict[str, object]] = []

    for match_data in matches_data:
        parsed = parse_match_from_fd(match_data)

        fixture = parsed["fixture"]
        goals = parsed["goals"]
        teams = parsed["teams"]
        league_data = parsed["league"]

        league = _upsert_league(db, league_data)
        _upsert_team(db, teams["home"], league.id)
        _upsert_team(db, teams["away"], league.id)

        start_time = _parse_fixture_datetime(fixture["date"])
        status = fixture["status"]["short"]
        provider_minute = fixture.get("minute")

        if status in LIVE_STATUSES:
            current_minute = (
                provider_minute
                if provider_minute is not None
                else _derive_live_minute(start_time)
            )
        else:
            current_minute = None

        existing_match = db.query(Match).filter(Match.id == fixture["id"]).first()

        if not existing_match:
            db.add(
                Match(
                    id=fixture["id"],
                    home_team_id=teams["home"]["id"],
                    away_team_id=teams["away"]["id"],
                    league_id=league.id,
                    start_time=start_time,
                    status=status,
                    home_score=goals["home"],
                    away_score=goals["away"],
                    current_minute=current_minute,
                    stage=fixture.get("stage"),
                    group_name=fixture.get("group_name"),
                )
            )
            inserted_count += 1
            if status in LIVE_STATUSES:
                broadcast_payloads.append(
                    {
                        "match_id": fixture["id"],
                        "status": status,
                        "home_score": goals["home"],
                        "away_score": goals["away"],
                        "current_minute": current_minute,
                    }
                )
            continue

        changed = False
        score_or_status_changed = False

        if existing_match.league_id != league.id:
            existing_match.league_id = league.id
            changed = True
        if existing_match.home_team_id != teams["home"]["id"]:
            existing_match.home_team_id = teams["home"]["id"]
            changed = True
        if existing_match.away_team_id != teams["away"]["id"]:
            existing_match.away_team_id = teams["away"]["id"]
            changed = True
        if existing_match.start_time != start_time:
            existing_match.start_time = start_time
            changed = True

        # WC live status + minute are owned by ``sync_wc_live_status`` (api-sports
        # + kickoff derivation). From football-data we only take the FINISHED
        # transition for WC, so the two writers never fight; every other league
        # keeps the original behaviour. Scores always sync below regardless.
        is_wc = league.id == WC_LEAGUE_ID
        allow_status_write = (not is_wc) or (status in FINISHED_STATUSES)

        if allow_status_write and existing_match.status != status:
            existing_match.status = status
            changed = True
            score_or_status_changed = True
        if existing_match.home_score != goals["home"]:
            existing_match.home_score = goals["home"]
            changed = True
            score_or_status_changed = True
        if existing_match.away_score != goals["away"]:
            existing_match.away_score = goals["away"]
            changed = True
            score_or_status_changed = True

        # Minute: non-WC uses the provider/derived value; WC keeps whatever the
        # live job set and is only cleared here on the finished transition.
        if is_wc:
            target_minute = None if status in FINISHED_STATUSES else existing_match.current_minute
        else:
            target_minute = current_minute
        if existing_match.current_minute != target_minute:
            existing_match.current_minute = target_minute
            changed = True

        # Tournament metadata (stage / group) — update if provided
        new_stage = fixture.get("stage")
        new_group = fixture.get("group_name")
        if new_stage and existing_match.stage != new_stage:
            existing_match.stage = new_stage
            changed = True
        if new_group and existing_match.group_name != new_group:
            existing_match.group_name = new_group
            changed = True

        if changed:
            updated_count += 1

        # Push any update for currently-live matches (so the timer ticks),
        # plus any state transition (kickoff, goal, FT) regardless of liveness.
        if status in LIVE_STATUSES or score_or_status_changed:
            broadcast_payloads.append(
                {
                    "match_id": fixture["id"],
                    "status": status,
                    "home_score": goals["home"],
                    "away_score": goals["away"],
                    "current_minute": current_minute,
                }
            )

    return scanned_count, inserted_count, updated_count, broadcast_payloads


def _sync_competition_live_window(db, competition_code: str):
    """
    Lightweight, frequent sync: covers a rolling window that reaches a few
    days into the past and one day into the future.

    The backward reach matters: if a match transitions NS -> FT while we
    were offline (or the provider published the FT status late), a tight
    +/-1 day window would never see it again and the row would stay stuck
    on `NS` forever. We default to a 7-day lookback so the next sync after
    a downtime catches every recent fixture, while staying well under the
    free-tier 100-row response cap.
    """
    today = datetime.datetime.utcnow().date()
    lookback_days = int(os.getenv("FOOTBALL_DATA_SYNC_LOOKBACK_DAYS", "7"))
    lookahead_days = int(os.getenv("FOOTBALL_DATA_SYNC_LOOKAHEAD_DAYS", "1"))
    date_from = (today - datetime.timedelta(days=lookback_days)).strftime("%Y-%m-%d")
    date_to = (today + datetime.timedelta(days=lookahead_days)).strftime("%Y-%m-%d")
    matches_data = fetch_competition_matches(
        competition_code,
        date_from=date_from,
        date_to=date_to,
    )
    return _persist_matches(db, matches_data)


def _sync_competition_full_season(db, competition_code: str):
    """Full-season sync: pulls every match for the current season via chunking."""
    matches_data = fetch_competition_season_matches(competition_code)
    return _persist_matches(db, matches_data)

def update_live_matches():
    logger.info("Starting live-window sync for competitions: %s", ", ".join(COMPETITIONS_TO_REFRESH))
    db = SessionLocal()

    total_scanned = 0
    total_inserted = 0
    total_updated = 0
    aggregated_broadcasts: List[Dict[str, object]] = []

    try:
        for competition_code in COMPETITIONS_TO_REFRESH:
            try:
                scanned, inserted, updated, broadcasts = _sync_competition_live_window(db, competition_code)
                db.commit()

                total_scanned += scanned
                total_inserted += inserted
                total_updated += updated
                aggregated_broadcasts.extend(broadcasts)
            except Exception:
                db.rollback()
                logger.exception("Failed live-window sync for competition %s", competition_code)

        logger.info(
            "Live-window sync finished. scanned=%s inserted=%s updated=%s",
            total_scanned,
            total_inserted,
            total_updated
        )

        if aggregated_broadcasts:
            try:
                enqueue_match_updates(aggregated_broadcasts)
            except Exception:
                # Broadcast best-effort: never let a WS issue break the sync.
                logger.exception("Failed to enqueue %s live updates", len(aggregated_broadcasts))
    except Exception:
        db.rollback()
        logger.exception("Error updating live matches")
    finally:
        db.close()


def sync_full_season():
    """
    Full-season sync for all configured competitions. Heavier on API quota
    (chunks the season into ~60-day windows), so it runs at startup and once
    per day rather than every minute.
    """
    logger.info("Starting full-season sync for competitions: %s", ", ".join(COMPETITIONS_TO_REFRESH))
    db = SessionLocal()

    total_scanned = 0
    total_inserted = 0
    total_updated = 0

    try:
        for competition_code in COMPETITIONS_TO_REFRESH:
            try:
                scanned, inserted, updated, _broadcasts = _sync_competition_full_season(db, competition_code)
                db.commit()

                total_scanned += scanned
                total_inserted += inserted
                total_updated += updated
            except Exception:
                db.rollback()
                logger.exception("Failed full-season sync for competition %s", competition_code)

        logger.info(
            "Full-season sync finished. scanned=%s inserted=%s updated=%s",
            total_scanned,
            total_inserted,
            total_updated
        )
    except Exception:
        db.rollback()
        logger.exception("Error during full-season sync")
    finally:
        db.close()

def run_predictions():
    """Wrapper for prediction generation with logging"""
    logger.info("Starting scheduled prediction generation...")
    try:
        generate_predictions()
        logger.info("Prediction generation completed.")
    except Exception as e:
        logger.error(f"Error generating predictions: {e}")


def enrich_wc_match_stats():
    """Fetch match statistics from API-Football for recently finished WC matches."""
    try:
        from services.apisports import (
            get_wc_fixtures_by_date, get_fixture_statistics,
            calls_used_today, ApisportsQuotaExceeded,
        )
    except ImportError:
        try:
            from backend.services.apisports import (
                get_wc_fixtures_by_date, get_fixture_statistics,
                calls_used_today, ApisportsQuotaExceeded,
            )
        except ImportError:
            logger.warning("apisports module not available for WC enrichment")
            return

    try:
        from models import MatchStatistics
    except ImportError:
        from backend.models import MatchStatistics

    if calls_used_today() >= 90:
        logger.info("WC enrichment skipped: API-Football budget near limit (%d/100)", calls_used_today())
        return

    WC_LEAGUE_ID = 2000
    db = SessionLocal()
    try:
        # Find recently finished WC matches without stats
        finished_wc = (
            db.query(Match)
            .filter(
                Match.league_id == WC_LEAGUE_ID,
                Match.status.in_(list({"FT", "AET", "PEN"})),
            )
            .all()
        )

        matches_needing_stats = []
        for m in finished_wc:
            has_stats = db.query(MatchStatistics).filter(MatchStatistics.match_id == m.id).first()
            if not has_stats:
                matches_needing_stats.append(m)

        if not matches_needing_stats:
            return

        logger.info("WC enrichment: %d matches need stats", len(matches_needing_stats))

        for match in matches_needing_stats:
            if calls_used_today() >= 90:
                break

            # Find API-Football fixture by date
            match_date = match.start_time.strftime("%Y-%m-%d") if match.start_time else None
            if not match_date:
                continue

            try:
                fixtures = get_wc_fixtures_by_date(match_date)
            except ApisportsQuotaExceeded:
                break

            # Match by team names
            home_team = db.query(Team).filter(Team.id == match.home_team_id).first()
            away_team = db.query(Team).filter(Team.id == match.away_team_id).first()
            if not home_team or not away_team:
                continue

            af_fixture_id = None
            home_name_lower = home_team.name.lower()
            away_name_lower = away_team.name.lower()

            for fx in fixtures:
                fx_teams = fx.get("teams", {})
                fx_home = (fx_teams.get("home", {}).get("name") or "").lower()
                fx_away = (fx_teams.get("away", {}).get("name") or "").lower()
                if (home_name_lower in fx_home or fx_home in home_name_lower) and \
                   (away_name_lower in fx_away or fx_away in away_name_lower):
                    af_fixture_id = fx.get("fixture", {}).get("id")
                    break

            if not af_fixture_id:
                continue

            try:
                stats_resp = get_fixture_statistics(af_fixture_id)
            except ApisportsQuotaExceeded:
                break

            if len(stats_resp) < 2:
                continue

            def _stat_val(team_stats, stat_name):
                for s in team_stats.get("statistics", []):
                    if s.get("type") == stat_name:
                        val = s.get("value")
                        if isinstance(val, str):
                            val = val.replace("%", "")
                        try:
                            return int(val) if val is not None else 0
                        except (ValueError, TypeError):
                            return 0
                return 0

            home_stats = stats_resp[0]
            away_stats = stats_resp[1]

            db.add(MatchStatistics(
                match_id=match.id,
                possession_home=_stat_val(home_stats, "Ball Possession"),
                possession_away=_stat_val(away_stats, "Ball Possession"),
                shots_on_home=_stat_val(home_stats, "Shots on Goal"),
                shots_on_away=_stat_val(away_stats, "Shots on Goal"),
                shots_off_home=_stat_val(home_stats, "Shots off Goal"),
                shots_off_away=_stat_val(away_stats, "Shots off Goal"),
                corners_home=_stat_val(home_stats, "Corner Kicks"),
                corners_away=_stat_val(away_stats, "Corner Kicks"),
                fouls_home=_stat_val(home_stats, "Fouls"),
                fouls_away=_stat_val(away_stats, "Fouls"),
            ))
            db.commit()
            logger.info("WC enrichment: stats saved for match %d", match.id)

    except Exception:
        db.rollback()
        logger.exception("WC enrichment failed")
    finally:
        db.close()


def enrich_wc_match_events():
    """Pull real per-match WC events (goals/assists/cards/subs) from api-sports
    for live and recently-finished World Cup matches, persisting them as
    MatchEvent rows.

    football-data.org's free tier does not expose per-match WC goal/card/assist
    detail (see routers.api._wc_match_scorers), so api-sports is the real
    source. Budget-aware and caches the api-sports fixture id in ProviderIdMap
    to minimise calls. api-sports player ids don't map to our Player.id, so we
    store names only (player_id/assist_player_id left NULL) to avoid broken
    player links.
    """
    try:
        from services.apisports import (
            get_wc_fixtures_by_date, get_fixture_events, get_fixture_lineups,
            calls_used_today, ApisportsQuotaExceeded,
        )
    except ImportError:
        try:
            from backend.services.apisports import (
                get_wc_fixtures_by_date, get_fixture_events, get_fixture_lineups,
                calls_used_today, ApisportsQuotaExceeded,
            )
        except ImportError:
            logger.warning("apisports module not available for WC event enrichment")
            return

    try:
        from models import MatchEvent, MatchLineup, ProviderIdMap, Player
    except ImportError:
        from backend.models import MatchEvent, MatchLineup, ProviderIdMap, Player

    # Leave headroom below the 100/day cap for the stats job and manual calls.
    BUDGET_STOP = 85
    if calls_used_today() >= BUDGET_STOP:
        logger.info("WC event enrichment skipped: api budget near limit (%d/100)", calls_used_today())
        return

    WC_LEAGUE_ID = 2000
    LIVE = {"LIVE", "HT", "ET", "P", "1H", "2H"}
    FINISHED = {"FT", "AET", "PEN"}
    window_start = datetime.datetime.utcnow() - datetime.timedelta(days=3)

    db = SessionLocal()
    try:
        wc_matches = (
            db.query(Match)
            .filter(
                Match.league_id == WC_LEAGUE_ID,
                Match.start_time >= window_start,
                Match.status.in_(list(LIVE | FINISHED)),
            )
            .order_by(Match.start_time.desc())
            .all()
        )

        # Live matches always refresh (to accrue events as they happen);
        # finished matches only when we have no stored events yet.
        targets = []
        for m in wc_matches:
            is_live = m.status in LIVE
            has_events = (
                db.query(MatchEvent).filter(MatchEvent.match_id == m.id).first() is not None
            )
            if is_live or not has_events:
                targets.append((m, is_live))

        if not targets:
            return

        for match, is_live in targets:
            if calls_used_today() >= BUDGET_STOP:
                break

            home_team = db.query(Team).filter(Team.id == match.home_team_id).first()
            away_team = db.query(Team).filter(Team.id == match.away_team_id).first()
            if not home_team or not away_team:
                continue
            home_name = home_team.name.lower()
            away_name = away_team.name.lower()

            # Resolve the api-sports fixture id (cached mapping first).
            mapping = (
                db.query(ProviderIdMap)
                .filter(
                    ProviderIdMap.provider == "apisports",
                    ProviderIdMap.entity_type == "match",
                    ProviderIdMap.local_id == match.id,
                )
                .first()
            )
            fixture_id = mapping.external_id if mapping else None

            if fixture_id is None:
                match_date = match.start_time.strftime("%Y-%m-%d") if match.start_time else None
                if not match_date:
                    continue
                try:
                    fixtures = get_wc_fixtures_by_date(match_date)
                except ApisportsQuotaExceeded:
                    break
                for fx in fixtures:
                    fx_teams = fx.get("teams", {})
                    fx_home = (fx_teams.get("home", {}).get("name") or "").lower()
                    fx_away = (fx_teams.get("away", {}).get("name") or "").lower()
                    if (home_name in fx_home or fx_home in home_name) and \
                       (away_name in fx_away or fx_away in away_name):
                        fixture_id = fx.get("fixture", {}).get("id")
                        break
                if fixture_id is None:
                    continue
                try:
                    db.add(ProviderIdMap(
                        provider="apisports", entity_type="match",
                        local_id=match.id, external_id=fixture_id,
                        notes="wc_event_enrichment",
                    ))
                    db.commit()
                except Exception:
                    db.rollback()

            try:
                raw_events = get_fixture_events(fixture_id)
            except ApisportsQuotaExceeded:
                break

            def _team_local_id(name):
                n = (name or "").lower()
                if n and (n in home_name or home_name in n):
                    return match.home_team_id
                if n and (n in away_name or away_name in n):
                    return match.away_team_id
                return None

            new_rows = []
            for ev in (raw_events or []):
                etype_raw = (ev.get("type") or "").lower()
                if etype_raw == "goal":
                    etype = "Goal"
                elif etype_raw == "card":
                    etype = "Card"
                elif etype_raw == "subst":
                    etype = "Subst"
                else:
                    continue  # ignore VAR and other non-timeline rows

                time_info = ev.get("time", {}) or {}
                elapsed = time_info.get("elapsed")
                extra = time_info.get("extra") or 0
                minute = (elapsed + extra) if isinstance(elapsed, int) else None

                team_name = (ev.get("team", {}) or {}).get("name")
                player_name = (ev.get("player", {}) or {}).get("name")
                assist_name = (ev.get("assist", {}) or {}).get("name")

                new_rows.append(MatchEvent(
                    match_id=match.id,
                    minute=minute,
                    event_type=etype,
                    team_id=_team_local_id(team_name),
                    player_name=player_name,
                    player_id=None,
                    assist_player_name=assist_name,
                    assist_player_id=None,
                    detail=ev.get("detail"),
                ))

            if new_rows:
                # Replace existing rows so live matches stay in sync (atomic).
                db.query(MatchEvent).filter(MatchEvent.match_id == match.id).delete()
                for row in new_rows:
                    db.add(row)
                db.commit()
                logger.info("WC events: %d events saved for match %d", len(new_rows), match.id)

            # --- Official lineups (fetched once per match; they don't change
            # mid-game, so we only spend a call when we have none stored). ---
            try:
                has_lineup = (
                    db.query(MatchLineup).filter(MatchLineup.match_id == match.id).first() is not None
                )
            except Exception:
                # match_lineups table may not exist yet (migration not run).
                has_lineup = True

            if not has_lineup and calls_used_today() < BUDGET_STOP:
                try:
                    raw_lineups = get_fixture_lineups(fixture_id)
                except ApisportsQuotaExceeded:
                    raw_lineups = []

                if raw_lineups:
                    home_players = db.query(Player).filter(
                        Player.team_id == match.home_team_id
                    ).all()
                    away_players = db.query(Player).filter(
                        Player.team_id == match.away_team_id
                    ).all()

                    def _resolve_local(local_team_id, name):
                        pool = home_players if local_team_id == match.home_team_id else away_players
                        n = (name or "").strip().lower()
                        if not n:
                            return None
                        for p in pool:
                            pn = (p.name or "").lower()
                            if pn == n or n in pn or pn in n:
                                return p.id
                        return None

                    lineup_rows = []
                    for entry in raw_lineups:
                        tname = ((entry.get("team", {}) or {}).get("name") or "").lower()
                        if tname and (tname in home_name or home_name in tname):
                            local_team_id = match.home_team_id
                        elif tname and (tname in away_name or away_name in tname):
                            local_team_id = match.away_team_id
                        else:
                            continue
                        for grp, is_starter in (("startXI", True), ("substitutes", False)):
                            for item in (entry.get(grp) or []):
                                pl = item.get("player", {}) or {}
                                number = pl.get("number")
                                lineup_rows.append(MatchLineup(
                                    match_id=match.id,
                                    team_id=local_team_id,
                                    player_id=_resolve_local(local_team_id, pl.get("name")),
                                    player_name=pl.get("name"),
                                    position=pl.get("pos"),
                                    shirt_number=number if isinstance(number, int) else None,
                                    grid=pl.get("grid"),
                                    is_starter=is_starter,
                                ))

                    if lineup_rows:
                        try:
                            db.query(MatchLineup).filter(MatchLineup.match_id == match.id).delete()
                            for r in lineup_rows:
                                db.add(r)
                            db.commit()
                            logger.info("WC lineups: %d rows saved for match %d", len(lineup_rows), match.id)
                        except Exception:
                            db.rollback()

    except Exception:
        db.rollback()
        logger.exception("WC event enrichment failed")
    finally:
        db.close()


def sync_wc_live_status():
    """Authoritative WC live status + minute.

    Source of truth is api-sports' live-fixtures endpoint (one call, real
    elapsed minute). When a match hasn't been picked up as live there yet, we
    fall back to a kickoff-time derivation so a game is never stuck as
    'not started' once it has kicked off. football-data.org still owns WC
    scores and the final FT transition (see _persist_matches), so the two
    never fight. Broadcasts changes over the websocket.
    """
    now = datetime.datetime.now(tz=pytz.UTC)
    window_start = now - datetime.timedelta(hours=6)
    window_end = now + datetime.timedelta(minutes=10)

    # --- api-sports authoritative live state (best-effort, 1 call) ---
    live_map = {}
    get_wc_live_fixtures = None
    try:
        from services.apisports import get_wc_live_fixtures as _glf, calls_used_today, ApisportsQuotaExceeded
        get_wc_live_fixtures = _glf
    except ImportError:
        try:
            from backend.services.apisports import get_wc_live_fixtures as _glf, calls_used_today, ApisportsQuotaExceeded
            get_wc_live_fixtures = _glf
        except ImportError:
            get_wc_live_fixtures = None

    if get_wc_live_fixtures is not None:
        try:
            if calls_used_today() < 95:
                for fx in get_wc_live_fixtures():
                    teams = fx.get("teams", {}) or {}
                    home = ((teams.get("home", {}) or {}).get("name") or "").lower()
                    away = ((teams.get("away", {}) or {}).get("name") or "").lower()
                    st = (fx.get("fixture", {}) or {}).get("status", {}) or {}
                    if home and away:
                        live_map[(home, away)] = {
                            "short": (st.get("short") or "").upper(),
                            "elapsed": st.get("elapsed"),
                        }
        except ApisportsQuotaExceeded:
            pass
        except Exception:
            logger.exception("WC live: api-sports live fetch failed")

    db = SessionLocal()
    broadcasts = []
    try:
        candidates = (
            db.query(Match)
            .filter(
                Match.league_id == WC_LEAGUE_ID,
                Match.start_time >= window_start,
                Match.start_time <= window_end,
                Match.status.notin_(list(FINISHED_STATUSES)),
            )
            .all()
        )

        for match in candidates:
            home_team = db.query(Team).filter(Team.id == match.home_team_id).first()
            away_team = db.query(Team).filter(Team.id == match.away_team_id).first()
            hn = home_team.name.lower() if home_team else ""
            an = away_team.name.lower() if away_team else ""

            new_status = None
            new_minute = None

            # 1) api-sports authoritative (match by team-name similarity).
            for (fh, fa), info in live_map.items():
                if fh and fa and (fh in hn or hn in fh) and (fa in an or an in fa):
                    short = info.get("short") or ""
                    if short in LIVE_STATUSES:
                        new_status = short
                        new_minute = info.get("elapsed")
                    elif short in FINISHED_STATUSES:
                        new_status = short
                        new_minute = None
                    break

            # 2) Derivation fallback: kicked off, within a plausible window,
            #    and the provider hasn't flagged it live.
            if new_status is None:
                elapsed = _kickoff_elapsed_minutes(match.start_time)
                if elapsed is not None and 0 <= elapsed <= 130:
                    new_status = "LIVE"
                    new_minute = max(1, min(int(elapsed), 120))

            if new_status is None:
                continue

            changed = False
            if match.status != new_status:
                match.status = new_status
                changed = True
            if match.current_minute != new_minute:
                match.current_minute = new_minute
                changed = True

            if changed:
                broadcasts.append({
                    "match_id": match.id,
                    "status": match.status,
                    "home_score": match.home_score,
                    "away_score": match.away_score,
                    "current_minute": match.current_minute,
                })

        db.commit()

        if broadcasts:
            try:
                enqueue_match_updates(broadcasts)
            except Exception:
                logger.exception("WC live: broadcast failed")
    except Exception:
        db.rollback()
        logger.exception("WC live status sync failed")
    finally:
        db.close()


def run_weekly_model_retraining():
    """Weekly retrain of the 1X2 match-outcome model.

    Steps (executed in a worker thread):
      1. Rebuild Elo snapshots from the latest finished matches.
      2. Re-run the training pipeline (temporal split, isotonic, baselines).
      3. Persist the new artifacts. The inference singleton picks up the
         changes via its `mtime` cache without requiring a server restart.

    Failure here never crashes the scheduler; we just log the trace and
    keep serving predictions from the previously-trained artifacts.
    """
    logger.info("Starting weekly retraining of match-outcome model...")
    try:
        # Imported lazily so a missing AI dependency never breaks the
        # rest of the scheduler.
        try:
            from backend.ai.build_elo_history import main as rebuild_elo
            from backend.ai.train import main as train_model
        except ImportError:
            from ai.build_elo_history import main as rebuild_elo  # type: ignore[no-redef]
            from ai.train import main as train_model  # type: ignore[no-redef]

        rebuild_elo()
        train_model()
        logger.info("Weekly retraining completed.")
    except Exception:
        logger.exception("Weekly retraining failed (artifacts left untouched)")

def start_scheduler():
    scheduler = BackgroundScheduler(timezone=pytz.UTC)
    if os.getenv("ENABLE_FULL_SEASON_SYNC", "").strip().lower() in {"1", "true", "yes"}:
        scheduler.add_job(
            sync_full_season,
            trigger=IntervalTrigger(hours=24),
            id='sync_full_season',
            name='Full Season Sync',
            replace_existing=True,
            next_run_time=datetime.datetime.now(tz=pytz.UTC),
        )
        logger.info("Full Season Sync enabled (ENABLE_FULL_SEASON_SYNC=1)")
    else:
        logger.info(
            "Full Season Sync disabled. Run seed_football_data_org.py manually "
            "or set ENABLE_FULL_SEASON_SYNC=1 to re-enable."
        )

    scheduler.add_job(
        update_live_matches,
        trigger=IntervalTrigger(seconds=60),
        id='update_live_matches',
        name='Update Live Matches',
        replace_existing=True,
        next_run_time=datetime.datetime.now(tz=pytz.UTC) + datetime.timedelta(seconds=10),
    )
    
    scheduler.add_job(
        run_predictions,
        trigger=IntervalTrigger(hours=1),
        id='generate_predictions',
        name='Generate Predictions',
        replace_existing=True
    )

    scheduler.add_job(
        run_post_match_news,
        trigger=IntervalTrigger(minutes=5),
        id='ai_news_post_match',
        name='AI News - Post Match',
        replace_existing=True,
    )

    scheduler.add_job(
        run_pre_derby_news,
        trigger=IntervalTrigger(hours=1),
        id='ai_news_pre_derby',
        name='AI News - Pre Derby',
        replace_existing=True,
    )

    # Retrain the 1X2 match-outcome model once per week. Cheap to run
    # (~30s on the current dataset) and ensures the network stays in sync
    # with new finished matches and updated Elo ratings without manual
    # intervention. Disabled when ENABLE_WEEKLY_RETRAIN=0 to make local
    # development less noisy.
    if os.getenv("ENABLE_WEEKLY_RETRAIN", "1").strip().lower() not in {"0", "false", "no"}:
        scheduler.add_job(
            run_weekly_model_retraining,
            trigger=IntervalTrigger(days=7),
            id='retrain_match_outcome_model',
            name='Retrain 1X2 Model',
            replace_existing=True,
        )
        logger.info("Weekly model retraining job registered.")

    # WC match stats enrichment — runs every 10 minutes, budget-aware
    scheduler.add_job(
        enrich_wc_match_stats,
        trigger=IntervalTrigger(minutes=10),
        id='enrich_wc_stats',
        name='WC Match Stats Enrichment',
        replace_existing=True,
    )

    # WC live status + minute (api-sports authority + kickoff derivation) —
    # every 2 minutes so games flip to live promptly and show a real minute.
    scheduler.add_job(
        sync_wc_live_status,
        trigger=IntervalTrigger(minutes=2),
        id='sync_wc_live_status',
        name='WC Live Status',
        replace_existing=True,
        next_run_time=datetime.datetime.now(tz=pytz.UTC) + datetime.timedelta(seconds=15),
    )

    # WC per-match events (goals/assists/cards/subs) from api-sports — every
    # 5 minutes, budget-aware. Populates events for live WC matches (which
    # football-data.org's free tier can't provide) and backfills finished ones.
    scheduler.add_job(
        enrich_wc_match_events,
        trigger=IntervalTrigger(minutes=5),
        id='enrich_wc_events',
        name='WC Match Events Enrichment',
        replace_existing=True,
        next_run_time=datetime.datetime.now(tz=pytz.UTC) + datetime.timedelta(seconds=20),
    )

    scheduler.start()
    logger.info("Background scheduler started.")
    return scheduler
