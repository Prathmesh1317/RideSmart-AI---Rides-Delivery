// TomTom is an optional traffic-aware road router. An API key stays on the server.
export async function trafficRoute(pickup,destination,fetcher=fetch){
  if(!process.env.TOMTOM_API_KEY)return null;
  try{
    const points=[pickup,destination].map(p=>p.lat+','+p.lng).join(':');
    const url=new URL('https://api.tomtom.com/routing/1/calculateRoute/'+points+'/json');
    for(const [key,value] of Object.entries({key:process.env.TOMTOM_API_KEY,traffic:'true',routeType:'fastest',travelMode:'car',maxAlternatives:'2',computeTravelTimeFor:'all',routeRepresentation:'polyline'}))url.searchParams.set(key,value);
    const response=await fetcher(url,{signal:AbortSignal.timeout(12000)});
    if(!response.ok)return null;
    const data=await response.json();
    const routes=(data.routes||[]).filter(r=>r.summary?.lengthInMeters>0&&Number.isFinite(r.summary.travelTimeInSeconds)&&r.summary.travelTimeInSeconds>0&&r.legs?.every(l=>Array.isArray(l.points)&&l.points.length>1));
    routes.sort((a,b)=>a.summary.travelTimeInSeconds-b.summary.travelTimeInSeconds);
    const best=routes[0];
    if(!best)return null;
    const s=best.summary,coordinates=best.legs.flatMap(l=>l.points.map(p=>[p.latitude,p.longitude]));
    if(coordinates.length<2||coordinates.some(p=>!p.every(Number.isFinite)))return null;
    const free=s.noTrafficTravelTimeInSeconds,live=s.liveTrafficIncidentsTravelTimeInSeconds;
    const known=Number.isFinite(free)&&free>0&&Number.isFinite(live)&&live>0;
    const delay=known?Math.max(0,live-free):null,ratio=known?delay/free:null;
    return {distanceKm:Math.max(.01,Math.round(s.lengthInMeters/10)/100),durationMinutes:Math.max(1,Math.ceil(s.travelTimeInSeconds/60)),coordinates,
      provider:'TomTom traffic-aware driving estimate',trafficLevel:known?(ratio>=.40?'High':ratio>=.15?'Medium':'Low'):'Unknown',
      trafficDelayMinutes:known?Math.round(delay/60):null,alternativesSearched:routes.length,calculatedAt:new Date().toISOString()};
  }catch{return null;}
}
