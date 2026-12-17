'use strict';
const station={code:'KNYC',climate:'CLINYC',name:'Central Park, New York',zone:'America/New_York'};
const kalshi='https://external-api.kalshi.com/trade-api/v2/markets?series_ticker=KXHIGHNY&status=open&limit=100';
const gfs='https://api.open-meteo.com/v1/gfs?latitude=40.779&longitude=-73.969&daily=temperature_2m_max&temperature_unit=fahrenheit&timezone=America%2FNew_York&forecast_days=2&models=gfs_seamless';
const nws='https://api.weather.gov/points/40.779,-73.969';
const nyDate=(d)=>new Intl.DateTimeFormat('en-CA',{timeZone:station.zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d));
const ruleDate=(iso)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'}).format(new Date(iso+'T12:00:00Z'));
const eventTicker=(iso)=>'KXHIGHNY-'+iso.slice(2,4)+new Date(iso+'T12:00:00Z').toLocaleString('en-US',{timeZone:'UTC',month:'short'}).toUpperCase()+iso.slice(8,10);
function matchBand(m,v){return m.type==='less'?v<m.cap:m.type==='greater'?v>m.floor:m.type==='between'?v>=m.floor&&v<=m.cap:false;}
function marketRows(payload, day, now){
 const prefix='If the maximum temperature recorded at New York City (CLINYC) for '+ruleDate(day)+', is ';
 return (payload?.markets||[]).flatMap(m=>{
 const {strike_type:type,floor_strike:floor,cap_strike:cap}=m;
 const clause=type==='less'&&Number.isInteger(cap)?'less than '+cap:type==='greater'&&Number.isInteger(floor)?'greater than '+floor:type==='between'&&Number.isInteger(floor)&&Number.isInteger(cap)&&cap>=floor?'between '+floor+'-'+cap:null;
 const expected=prefix+clause+'° fahrenheit according to The Weather Company, then the market resolves to Yes.';
 if(!clause||m.event_ticker!==eventTicker(day)||!new RegExp('^'+eventTicker(day)+'-[TB]\\d+(?:\\.\\d+)?$').test(m.ticker)||m.rules_primary!==expected||!['active','open'].includes(m.status)||!(Date.parse(m.close_time)>now))return [];
 const cents=x=>typeof x==='string'&&/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(x)&&Number(x)>0?Math.round(Number(x)*100):null;
 return [{ticker:m.ticker,type,floor,cap,label:type==='less'?(cap-1)+'° or below':type==='greater'?(floor+1)+'° or above':floor+'° to '+cap+'°',bid:cents(m.yes_bid_dollars),ask:cents(m.yes_ask_dollars),close:m.close_time}];
 }).sort((a,b)=>(a.floor??-10000)-(b.floor??-10000));
}
function pickForecast(payload, day, now){
 const p=payload.properties||{}, issued=Date.parse(p.updateTime);
 // Ignore adjacent days, evening lows, and half-day predictions beginning after the afternoon peak.
 if(!Number.isFinite(issued)||issued>now+300000||now-issued>12*3600000)return null;
 const matches=(p.periods||[]).filter(x=>x.isDaytime===true&&x.temperatureUnit==='F'&&Number.isInteger(x.temperature)&&Number.isFinite(Date.parse(x.startTime))&&nyDate(x.startTime)===day&&Number(x.startTime.slice(11,13))<=13);
 return matches.length===1?{value:matches[0].temperature,issued:p.updateTime}:null;
}
function modelForecast(p, day){const d=p?.daily||{}, i=(d.time||[]).indexOf(day), t=d.temperature_2m_max?.[i];return p?.timezone===station.zone&&p?.daily_units?.temperature_2m_max==='°F'&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude-40.779)<0.1&&Math.abs(p.longitude+73.969)<0.1&&Number.isFinite(t)?{value:Math.round(t),raw:t}:null;}
const api={marketRows,pickForecast,modelForecast,matchBand,nyDate};
if(typeof module!=='undefined')module.exports=api;
if(typeof document!=='undefined'){
 const $=x=>document.getElementById(x);
 const displayTime=x=>new Date(x).toLocaleString('en-US',{timeZone:station.zone,timeZoneName:'short',dateStyle:undefined});
 const get=async u=>{const r=await fetch(u,{cache:'no-store',signal:AbortSignal.timeout(8500)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 const el=(tag,msg)=>{const n=document.createElement(tag);n.textContent=msg;return n;};
 async function refresh(){
 const button=$('refresh');button.disabled=true;$('forecast').textContent='Checking latest NWS forecast…';$('market').textContent='Checking Kalshi market…';$('bands').replaceChildren();
 try{
 const now=Date.now(),day=$('day').value;
 $('rule').href='https://kalshi.com/markets/kxhighny/highest-temperature-in-nyc/'+eventTicker(day).toLowerCase();
 const forecastJob=(async()=>{const point=(await get(nws)).properties;const target=new URL(point.forecast);if(target.origin!=='https://api.weather.gov'||!/^\/gridpoints\/[A-Z]+\/\d+,\d+\/forecast$/.test(target.pathname)||point.timeZone!==station.zone)throw Error('Unexpected forecast source');return pickForecast(await get(target.href),day,now);})();
 const [live, f, fallback, modeled]=await Promise.allSettled([get(kalshi),forecastJob,get('https://raw.githubusercontent.com/Bsg70124-collab/gill-sports/main/data/kalshi-weather.json').catch(()=>get('./data/kalshi-weather.json')),get(gfs)]);
 let q=live.status==='fulfilled'?{payload:live.value,at:new Date().toISOString(),archive:false}:null;
 if(!q&&fallback.status==='fulfilled'&&fallback.value.schema===1&&Array.isArray(fallback.value.payload?.markets)&&Date.parse(fallback.value.at)<=now&&now-Date.parse(fallback.value.at)<30*60000)q={...fallback.value,archive:true};
 const rows=q?marketRows(q.payload,day,now):[], official=(f.status==='fulfilled'?f.value:null)||(fallback.status==='fulfilled'&&fallback.value.schema===1?pickForecast(fallback.value.nws||{},day,now):null);
 const snapModel=fallback.status==='fulfilled'&&fallback.value.schema===1&&Date.parse(fallback.value.at)<=now&&now-Date.parse(fallback.value.at)<6*3600000?fallback.value.model:null;
 const model=modelForecast(modeled.status==='fulfilled'?modeled.value:snapModel,day);
 const v=official||model;
 $('forecast').textContent=official?official.value+'°F NWS daytime high • issued '+displayTime(official.issued):model?'NWS forecast unavailable for this date. NOAA GFS via Open-Meteo: '+model.raw+'°F daily model maximum (rounded to '+model.value+'°F for the band comparison).':'NWS forecast unavailable or not suitable for this date. No band comparison.';
 $('market').textContent=rows.length?'Kalshi verified market rows • '+(q.archive?'snapshot ':'retrieved ')+displayTime(q.at)+' • prices are not model probabilities.':q?'No open rows for this date passed exact rule verification.':'Kalshi data unavailable; stale or unverified quotes are hidden.';
 const chosen=v?rows.filter(r=>matchBand(r,v.value)):[];
 for(const r of rows){const item=el('li','');item.append(el('strong',r.label),el('span','Yes bid '+(r.bid==null?'—':r.bid+'¢')+' / ask '+(r.ask==null?'—':r.ask+'¢')));if(chosen.length===1&&chosen[0].ticker===r.ticker){item.className='match';item.append(el('small',(official?'NWS point forecast':'Rounded NOAA GFS fallback')+' falls in this band'));}$('bands').append(item);}
 }catch(e){$('forecast').textContent='Research unavailable. No comparison is shown.';$('market').textContent='Refresh to retry both data sources.';}
 finally{button.disabled=false;}
 }
 const today=nyDate(Date.now()), tomorrow=new Date(new Date(today+'T12:00:00Z').getTime()+86400000).toISOString().slice(0,10);
 for(const d of [today,tomorrow]){const o=el('option',ruleDate(d)+' • New York');o.value=d;$('day').append(o);}
 $('day').addEventListener('change',refresh);$('refresh').addEventListener('click',refresh);refresh();
}