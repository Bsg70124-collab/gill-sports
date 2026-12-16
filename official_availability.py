"""Build a display-only official NBA injury overlay; never edit predictions."""
import json, re, subprocess, sys, unicodedata
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

INDEX='https://www.nba.com/players/injury-report'
HOST='https://ak-static.cms.nba.com/referee/injury/'
PDF=re.compile(re.escape(HOST)+r'Injury-Report_(\d{4}-\d\d-\d\d_\d\d_\d\d[AP]M)\.pdf')
EAST=ZoneInfo('America/New_York')
TEAM='Atlanta Hawks|Boston Celtics|Cleveland Cavaliers|New Orleans Pelicans|Chicago Bulls|Dallas Mavericks|Denver Nuggets|Golden State Warriors|Houston Rockets|LA Clippers|Los Angeles Lakers|Miami Heat|Milwaukee Bucks|Minnesota Timberwolves|Brooklyn Nets|New York Knicks|Orlando Magic|Indiana Pacers|Philadelphia 76ers|Phoenix Suns|Portland Trail Blazers|Sacramento Kings|San Antonio Spurs|Oklahoma City Thunder|Toronto Raptors|Utah Jazz|Memphis Grizzlies|Washington Wizards|Detroit Pistons|Charlotte Hornets'.split('|')
IDS={name:1610612737+i for i,name in enumerate(TEAM)}
ROW=re.compile(r'^(.*?)\s{2,}((?:(?!\s{2,})[^,\n])+,\s*(?:(?!\s{2,})[^\n])+?)\s{2,}(Out|Doubtful|Questionable|Probable|Available)(?:\s{2,}.*)?\s*$',re.I)
MATCH=re.compile(r'\b([A-Z]{2,3})@([A-Z]{2,3})\b')
DATE=re.compile(r'\b\d\d/\d\d/20\d\d\b')
ALIAS={'NO':'NOP','SA':'SAS','NY':'NYK','GS':'GSW','UTAH':'UTA','WSH':'WAS','PHO':'PHX','BKN':'BKN','BK':'BKN'}

def normal(s):
    return ''.join(c for c in unicodedata.normalize('NFKD',str(s)).lower() if c.isascii() and c.isalnum())

def match(s):
    return tuple(ALIAS.get(t,t) for t in str(s).strip().upper().split('@'))

def injury_rows(doc):
    game=day=team=None
    for line in doc.splitlines():
        m=MATCH.search(line)
        if m:
            game=match(m.group(0))
            d=DATE.search(line)
            if d: day=datetime.strptime(d.group(0),'%m/%d/%Y').date().isoformat()
            team=None
        left=re.split(r'\s{2,}',line.strip())
        for name in TEAM:
            if name in left or (m and ' '+name in line):
                team=name; break
        p=ROW.match(line)
        if not p or not (game and day and team): continue
        last,first=p[2].strip().split(',',1)
        yield day,game,team,{normal(first+last),normal(last+first)},p[3].title()

def join(doc, forecasts, games, now):
    upcoming={}
    for row in forecasts:
        if row.get('status')!='PENDING':continue
        g=str(row.get('game_id'))
        try:
            start=datetime.fromisoformat(games['nba-'+g]['start'].replace('Z','+00:00'))
            matchup=match(row['matchup'])
            if not now<start<=now+timedelta(hours=48) or len(matchup)!=2:continue
            key=(start.astimezone(EAST).date().isoformat(),matchup)
        except (KeyError,ValueError,TypeError,AttributeError):continue
        upcoming.setdefault(key,defaultdict(list))[g].append((start,row))
    matches=defaultdict(set)
    details={}
    for day,game,team,names,state in injury_rows(doc):
        groups=upcoming.get((day,game),{})
        if len(groups)!=1:continue
        g, rows=next(iter(groups.items()))
        options=[]
        for start,row in rows:
            try:
                if int(row['team_id'])!=IDS[team] or normal(row['player_name']) not in names:continue
                options.append((str(int(row['player_id'])),start,row['player_name']))
            except (KeyError,ValueError,TypeError):continue
        if len({x[0] for x in options})!=1:continue
        pid,start,name=options[0]
        matches[g,pid].add(state)
        details[g,pid]=(start,name)
    return [{'game_id':g,'player_id':pid,'tipoff_utc':details[g,pid][0].isoformat(),
             'player_name':details[g,pid][1],'status':next(iter(states))}
            for (g,pid),states in sorted(matches.items()) if len(states)==1]

def request(url):
    with urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0 (Gill Sports Availability)'}),timeout=25) as response:
        if response.geturl().split('/')[2]!=url.split('/')[2]:
            raise ValueError('Unexpected source redirect')
        data=response.read(12_000_001)
        if len(data)>12_000_000:raise ValueError('Oversized source')
        return data

def stamp(value):
    return datetime.strptime(value,'%Y-%m-%d_%I_%M%p').replace(tzinfo=EAST).astimezone(timezone.utc)

def run():
    now=datetime.now(timezone.utc)
    published=PDF.finditer(request(INDEX).decode())
    options=[(stamp(m[1]),m[0]) for m in published if stamp(m[1])<=now+timedelta(minutes=5)]
    issued,url=max(options)
    if now-issued>timedelta(hours=6):raise ValueError('Official report missing or older than six hours')
    pdf=request(url)
    if not pdf.startswith(b'%PDF-'):raise ValueError('Not a PDF')
    doc=subprocess.check_output(['pdftotext','-layout','-','-'],input=pdf,timeout=20).decode()
    header=re.search(r'Injury Report:\s*(\d\d/\d\d/\d\d \d\d:\d\d [AP]M)',doc)
    if not header or datetime.strptime(header[1],'%m/%d/%y %I:%M %p').replace(tzinfo=EAST).astimezone(timezone.utc)!=issued or not any(injury_rows(doc)):
        raise ValueError('Report timestamp/layout did not validate')
    players=json.loads(Path('data/player_live.json').read_text())['rows']
    games=json.loads(Path('data/live.json').read_text())['games']
    rows=join(doc,players,games,now)
    if not rows: raise ValueError('No unambiguous future player matches; retained previous overlay')
    out={'schema_version':1,'issued_at_utc':issued.isoformat(),'source_url':url,
         'scope':'PARTIAL_MATCHED_ONLY','rows':rows}
    p=Path('data/official_availability.json')
    if p.exists() and json.loads(p.read_text())['issued_at_utc']>out['issued_at_utc']:
        raise ValueError('Refusing older report')
    p.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
    print('Verified official report:',url,'matched pending players:',len(rows))

if __name__=='__main__':run()
