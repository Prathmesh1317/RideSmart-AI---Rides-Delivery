import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateRoute,searchAddress,getBookingRoute,validPoint} from '../backend/maps.js';
const pickup={lat:18.528,lng:73.874},destination={lat:18.501,lng:73.859};
test('geocoding parses result, encodes query and caches duplicate search',async()=>{
  let calls=0;
  const mock=async url=>{calls++; assert.equal(url.searchParams.get('q'),'Pune Railway Station');return {ok:true,json:async()=>[{display_name:'Pune Railway Station',lat:'18.528',lon:'73.874'}]};};
  assert.deepEqual(await searchAddress('Pune Railway Station',mock),[{label:'Pune Railway Station',...pickup}]);
  await searchAddress('Pune Railway Station',mock);assert.equal(calls,1);
});
test('routing converts metres, seconds, and longitude/latitude; only owner can book route',async()=>{
  const mock=async url=>{assert.match(url,/73\.874000,18\.528000;73\.859000,18\.501000/);return {ok:true,json:async()=>({code:'Ok',routes:[{distance:6500,duration:1020,geometry:{coordinates:[[73.874,18.528],[73.859,18.501]]}}]})};};
  const result=await calculateRoute(pickup,destination,'rider1',mock);
  assert.equal(result.distanceKm,6.5);assert.equal(result.durationMinutes,17);
  assert.deepEqual(result.coordinates,[[18.528,73.874],[18.501,73.859]]);
  assert.equal(getBookingRoute(result.id,'rider1').distanceKm,6.5);
  assert.throws(()=>getBookingRoute(result.id,'rider2'),/Route expired/);
});
test('same coordinates and invalid point are rejected; no route does not invent distance',async()=>{
  assert.equal(validPoint({lat:100,lng:0}),false);
  await assert.rejects(()=>calculateRoute(pickup,pickup,'rider1'),/must be different/);
  await assert.rejects(()=>calculateRoute(pickup,destination,'rider1',async()=>({ok:true,json:async()=>({code:'NoRoute'})})),/No driving route/);
});
test('network failure becomes readable error',async()=>{
  await assert.rejects(()=>calculateRoute(pickup,destination,'rider1',async()=>{throw Error('offline');}),/routing service is unavailable/);
});
