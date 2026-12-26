// Shared eligibility and deterministic fallback. No guessed driver types.
export const vehicleSeats={Bike:1,Auto:3,Car:4};
export const eligibleVehicles=passengers=>Object.keys(vehicleSeats).filter(v=>passengers<=vehicleSeats[v]);
export function trafficFor(route,scenario){
  return ['Low','Medium','High'].includes(route?.trafficLevel)?route.trafficLevel:scenario;
}
export function recommendVehicle({traffic,passengers,rain,distance,duration=0,budget,fares={}}){
  const eligible=eligibleVehicles(passengers);
  if(passengers===4)return {vehicle:'Car',reason:'Car is the only option with four passenger seats.'};
  if(rain==='heavy')return {vehicle:'Car',reason:'Car provides better weather protection in heavy rain.'};
  if(distance>=50||duration>=75)return {vehicle:'Car',reason:'Car prioritizes comfort for the longer journey.'};
  if(budget==='low'){
    const cheapest=eligible.reduce((a,b)=>(fares[b]?.fare??Infinity)<(fares[a]?.fare??Infinity)?b:a);
    return {vehicle:cheapest,reason:fares[cheapest]?'Lowest estimated fare among eligible options.':'Usually a lower-cost option; choose locations to compare fares.'};
  }
  if(passengers>1)return {vehicle:['Medium','High'].includes(traffic)?'Auto':'Car',reason:'Enough seating for your group, with comfort and traffic considered.'};
  if(['Medium','High'].includes(traffic))return {vehicle:'Bike',reason:'Bike suits a solo trip in congestion; actual travel time may vary.'};
  return {vehicle:'Car',reason:'Car prioritizes comfort with your selected preferences.'};
}

// Transparent demo formula from the existing synthetic fare training policy.
// These estimates are not a trained prediction or actual market prices.
export function fallbackFares(trip){
  const rates={Bike:7,Auto:11,Car:15};
  const surge=(trip.hour>=7&&trip.hour<=10)||(trip.hour>=17&&trip.hour<=20)?22:0;
  return Object.fromEntries(eligibleVehicles(trip.passengers).map(v=>[v,{
    fare:Math.round(Math.max(25,30+rates[v]*trip.distance+.45*trip.duration+surge)*100)/100,
    algorithm:'Rule-based demo fare',training:'synthetic',extrapolation:trip.distance>500
  }]));
}
export function fallbackRecommendation(trip,availability=null){
  const fares=trip.distance>0?fallbackFares(trip):{};
  return {...recommendVehicle({...trip,fares}),fares,availability,source:'rule-based'};
}

// Reject incomplete/malformed model output rather than applying a stale or
// capacity-incompatible recommendation.
export function validRecommendation(data,passengers){
  const eligible=eligibleVehicles(passengers);
  return data&&['decision-tree','rule-based'].includes(data.source)&&eligible.includes(data.vehicle)&&
    typeof data.reason==='string'&&eligible.every(v=>Number.isFinite(data.fares?.[v]?.fare)&&data.fares[v].fare>0);
}
