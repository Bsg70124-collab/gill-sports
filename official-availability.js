(() => {
'use strict';
/* Reviewed display-only NBA availability overlay. Replace report URL and game-scoped
 * records together when newer NBA official reports supersede them. Only future
 * fixtures are eligible; a missing or unreviewed player is not declared active.
 * No forecasts, results, probabilities, or inputs are written. */
const officialReport='https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-15_07_45PM.pdf';
const officialTipoffs={'401910105':'2026-12-15T00:00:00Z','401910114':'2026-12-15T03:00:00Z','401910115':'2026-12-16T01:00:00Z','401910116':'2026-12-16T04:00:00Z'};
function upcomingOfficialStatus(row,fallbackGame,now=Date.now()){
 const game=String(row.game_id??fallbackGame??'');
 return now<Date.parse(officialTipoffs[game]??'')?officialStatus(row,fallbackGame):undefined;
}
const officialRows=[
 ['401910105','1629750','Javonte Green','Out'],['401910105','1630595','Cade Cunningham','Out'],
 ['401910114','1629029','Luka Doncic','Out'],['401910115','1628368',"De'Aaron Fox",'Out'],
 ['401910115','1628436','Luke Kornet','Out'],['401910115','1629640','Keldon Johnson','Out'],
 ['401910115','1642844','Dylan Harper','Out'],
 ['401910116','201950','Jrue Holiday','Out'],['401910116','1630249','Vit Krejci','Out'],
 ['401910116','1642905','Yang Hansen','Out'],['401910116','1642461','Spencer Jones','Out'],
 ['401910116','1643624','Bryce Hopkins','Out'],['401910116','1641715','Cam Whitmore','Out'],
 ['401910116','1641747','DaRon Holmes II','Out'],['401910116','203081','Damian Lillard','Doubtful'],
 ['401910116','1641739','Toumani Camara','Questionable']
];
function officialStatus(row,fallbackGame){
 const game=String(row.game_id??fallbackGame??'');
 const canon=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 return officialRows.find(([g,id,name])=>g===game&&(row.player_id!=null?String(row.player_id)===id:canon(row.player_name)===canon(name)))?.[3];
}

window.gillOfficialAvailability=Object.freeze({report:officialReport,status:upcomingOfficialStatus});
})();
