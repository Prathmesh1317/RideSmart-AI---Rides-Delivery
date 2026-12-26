import {useEffect,useRef,useState} from 'react';
import {eligibleVehicles,trafficFor,fallbackRecommendation,validRecommendation} from './rideAdvice';

// One request per relevant input change, not per render or selected vehicle.
// A manual choice is tied to the current preferences and survives unrelated
// state updates, async responses, fare retries and time-clock updates.
export default function useVehicleRecommendation({api,route,kind,passengers,rain,budget,scenario,retry}){
  const apiRef=useRef(api);apiRef.current=api;
  const [result,setResult]=useState(null),[manual,setManual]=useState(null);
  const [loading,setLoading]=useState(false);
  const context=JSON.stringify([kind,route?.id,route?.distanceKm,route?.durationMinutes,trafficFor(route,scenario),passengers,rain,budget]);
  const requestKey=context+':'+retry;
  const trip=()=>{
    const now=new Date();
    return {routeId:route?.id,passengers,rain,budget,scenario,traffic:trafficFor(route,scenario),
      distance:route?.distanceKm||0,duration:route?.durationMinutes||0,hour:now.getHours(),weekday:(now.getDay()+6)%7};
  };
  useEffect(()=>{setManual(null);},[context]);
  useEffect(()=>{
    if(kind!=='taxi'||!route){setResult(null);setLoading(false);return;}
    let active=true;const input=trip();
    setLoading(true);
    apiRef.current('ml/recommend-vehicle',input).then(data=>{
      if(!active)return;
      const recommendation=validRecommendation(data,passengers)?data:fallbackRecommendation(input,data?.availability);
      setResult({key:requestKey,data:recommendation});
    }).catch(error=>{
      if(!active)return;
      // A rejected route must be recalculated, not silently bypassed.
      const blocked=[400,401,403].includes(error.status);
      setResult({key:requestKey,data:{...fallbackRecommendation(input),blocked,message:blocked?error.message:''}});
    }).finally(()=>{if(active)setLoading(false);});
    return()=>{active=false;};
  },[requestKey]);
  const current=result?.key===requestKey?result.data:null;
  const recommendation=current||fallbackRecommendation(trip());
  const pending=kind==='taxi'&&!!route&&(!current||loading);
  const manualVehicle=manual?.context===context&&eligibleVehicles(passengers).includes(manual.vehicle)?manual.vehicle:null;
  const vehicle=manualVehicle||recommendation.vehicle;
  return {recommendation,vehicle,pending,manual:!!manualVehicle,context,
    chooseVehicle:v=>{if(eligibleVehicles(passengers).includes(v))setManual({context,vehicle:v});},
    restoreRecommendation:()=>setManual(null)};
}
