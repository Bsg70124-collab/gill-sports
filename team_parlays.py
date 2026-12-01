"""Lock and grade model-only team winner paper parlays."""
from datetime import datetime
from itertools import groupby
from math import isfinite
from zoneinfo import ZoneInfo

PACIFIC = ZoneInfo('America/Los_Angeles')


def update_team_parlays(stored, now):
    slips = stored.setdefault('team_parlays', {})
    forecasts = stored['forecasts']
    games = stored['games']
    candidates = []
    for game_id, pick in forecasts.items():
        game = games.get(game_id)
        if not game or game.get('completed') or pick.get('result') != 'pending':
            continue
        try:
            start = datetime.fromisoformat(game['start'].replace('Z', '+00:00'))
            locked = datetime.fromisoformat(pick['locked_at'].replace('Z', '+00:00'))
            if not locked <= now < start or start.astimezone(PACIFIC).date() != now.astimezone(PACIFIC).date():
                continue
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
        team = pick.get('pick')
        probability = pick.get('confidence')
        if team not in (game['home'], game['away']) or type(probability) not in (float, int):
            continue
        if not isfinite(probability) or not 0.5 <= probability <= 1:
            continue
        candidates.append((game['sport'], -probability, game_id, {
            'game_id': game_id, 'team': team,
            'opponent': game['away'] if team == game['home'] else game['home'],
            'win_probability': probability, 'start': start.isoformat(),
        }))

    day = now.astimezone(PACIFIC).date().isoformat()
    for sport, group in groupby(sorted(candidates), key=lambda row: row[0]):
        legs = [row[3] for row in list(group)[:2]]
        slip_id = f'{day}-{sport}-team-winners'
        if len(legs) == 2 and slip_id not in slips:
            slips[slip_id] = {'date': day, 'sport': sport, 'locked_at': now.isoformat(),
                              'legs': legs, 'result': 'pending'}

    for slip in slips.values():
        if slip['result'] != 'pending':
            continue
        for leg in slip['legs']:
            if leg.get('result', 'pending') != 'pending':
                continue
            game = games.get(leg['game_id'])
            if not game or game.get('completed') is not True:
                continue
            home, away = game.get('home_score'), game.get('away_score')
            if home is None or away is None:
                continue
            winner = game['home'] if home > away else game['away']
            leg['result'] = 'void' if home == away else 'win' if winner == leg['team'] else 'loss'
            leg['final_score'] = f'{game["away"]} {away:g} – {game["home"]} {home:g}'
        outcomes = [leg.get('result', 'pending') for leg in slip['legs']]
        if 'pending' not in outcomes:
            slip['result'] = 'loss' if 'loss' in outcomes else 'void' if 'void' in outcomes else 'win'
            slip['settled_at'] = now.isoformat()
