// OpenStreetMap address lookup and OSRM road routing for the local demo.
// Only explicit search requests, never keystroke autocomplete.
import { randomUUID } from 'node:crypto';
import {trafficRoute} from './trafficRoute.js';
const geoCache = new Map(), routes = new Map();
let queue = Promise.resolve(), lastSearch = 0;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const fail = (status, message) => Object.assign(new Error(message), {status});
const boundedSet = (map, key, value, max=200) => {
  if(map.size >= max) map.delete(map.keys().next().value);
  map.set(key,value);
};

export function validPoint(p) {
  return p && typeof p.lat==='number' && typeof p.lng==='number' &&
    Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180;
}
export async function searchAddress(raw, fetcher=fetch) {
  const query=typeof raw==='string'?raw.trim():'';
  if(query.length<3||query.length>200) throw fail(400,'Enter an address between 3 and 200 characters.');
  const key=query.toLowerCase(), hit=geoCache.get(key);
  if(hit && Date.now()-hit.time<86400000) return hit.value;
  // One public Nominatim request per second across the server.
  const job=queue.then(async()=>{
    const cached=geoCache.get(key);
    if(cached && Date.now()-cached.time<86400000) return cached.value;
    await wait(Math.max(0,1100-(Date.now()-lastSearch)));
    lastSearch=Date.now();
    const url=new URL(process.env.GEOCODING_URL||'https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q',query);
    url.searchParams.set('format','jsonv2');
    url.searchParams.set('limit','5');
    url.searchParams.set('countrycodes',process.env.GEOCODING_COUNTRY||'in');
    let reply;
    try {
      reply=await fetcher(url,{headers:{'User-Agent':process.env.MAP_USER_AGENT||'RideSmartAI-StudentDemo/2.0','Accept':'application/json'},signal:AbortSignal.timeout(15000)});
      if(!reply.ok) throw Error('HTTP '+reply.status);
      const result=await reply.json();
      if(!Array.isArray(result)) throw Error('Invalid response');
      const value=result.map(x=>({label:String(x.display_name),lat:Number(x.lat),lng:Number(x.lon)})).filter(validPoint);
      boundedSet(geoCache,key,{time:Date.now(),value});
      return value;
    } catch {throw fail(503,'Address search is unavailable. Try again, or select locations on the map.');}
  });
  queue=job.catch(()=>{});
  return job;
}

export async function calculateRoute(pickup,destination,owner,fetcher=fetch) {
  if(!validPoint(pickup)||!validPoint(destination)) throw fail(400,'Select valid pickup and destination points.');
  if(Math.abs(pickup.lat-destination.lat)<0.00001&&Math.abs(pickup.lng-destination.lng)<0.00001) throw fail(400,'Pickup and destination must be different.');
  const traffic=await trafficRoute(pickup,destination,fetcher);
  if(traffic){
    const value={id:randomUUID(),pickup:{lat:pickup.lat,lng:pickup.lng},destination:{lat:destination.lat,lng:destination.lng},...traffic};
    boundedSet(routes,value.id,{owner,value,expires:Date.now()+30*60000},500);
    return value;
  }
  const coords=[pickup,destination].map(p=>p.lng.toFixed(6)+','+p.lat.toFixed(6)).join(';');
  const root=(process.env.ROUTING_URL||'https://router.project-osrm.org').replace(/\/$/,'');
  const url=root+'/route/v1/driving/'+coords+'?overview=full&geometries=geojson&steps=false&alternatives=true';
  let data;
  try {
    const reply=await fetcher(url,{signal:AbortSignal.timeout(20000)});
    if(!reply.ok && reply.status!==400) throw Error('HTTP '+reply.status);
    data=await reply.json();
  } catch {throw fail(503,'Road routing service is unavailable. Please try again.');}
  const candidates=(data.routes||[]).filter(r=>Number.isFinite(r.duration)&&Number.isFinite(r.distance));
  const route=candidates.sort((a,b)=>a.duration-b.duration)[0];
  if(data.code!=='Ok'||!route||!Number.isFinite(route.distance)||route.distance<=0||!Number.isFinite(route.duration)||route.duration<0||!Array.isArray(route.geometry?.coordinates)||route.geometry.coordinates.length<2)
    throw fail(422,'No driving route found. Select points closer to accessible roads.');
  const value={
    id:randomUUID(), pickup:{lat:pickup.lat,lng:pickup.lng},destination:{lat:destination.lat,lng:destination.lng},
    distanceKm:Math.max(.01,Math.round(route.distance/10)/100),
    durationMinutes:Math.max(1,Math.ceil(route.duration/60)),
    // OSRM returns longitude, latitude; Leaflet expects latitude, longitude.
    coordinates:route.geometry.coordinates.map(([lng,lat])=>[lat,lng]),
    provider:'OSRM driving estimate (no live traffic)',trafficLevel:'Unknown',trafficDelayMinutes:null,alternativesSearched:candidates.length,calculatedAt:new Date().toISOString()
  };
  boundedSet(routes,value.id,{owner,value,expires:Date.now()+30*60000},500);
  return value;
}

export function getBookingRoute(id,owner){
  const quote=routes.get(id);
  if(!quote||quote.owner!==owner||quote.expires<Date.now()) throw fail(400,'Route expired or missing. Calculate your route again before booking.');
  return quote.value;
}
