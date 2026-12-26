import React from 'react';
import {Bike,CarTaxiFront,Car,Sparkles} from 'lucide-react';
import {vehicleSeats} from './rideAdvice';

const icons={Bike,Auto:CarTaxiFront,Car};
const money=n=>'₹'+Number(n).toFixed(2);
export default function VehiclePicker({selection,passengers,route,scenario}){
  const {recommendation,vehicle,pending,manual,chooseVehicle,restoreRecommendation}=selection;
  const ai=recommendation.source==='decision-tree';
  const availability=recommendation.availability;
  return <fieldset className="vehicle-picker">
    <legend>Choose your vehicle</legend>
    <div className="vehicle-options">
      {Object.entries(vehicleSeats).map(([v,seats])=>{
        const Icon=icons[v],eligible=passengers<=seats;
        const recommended=eligible&&!pending&&recommendation.vehicle===v;
        const fare=recommendation.fares?.[v]?.fare;
        return <label key={v} className="vehicle-choice">
          <input type="radio" name="vehicle" value={v} checked={vehicle===v} disabled={!eligible} onChange={()=>chooseVehicle(v)}/>
          <span className="vehicle-card"><Icon size={27} strokeWidth={1.65}/>
            <span className="vehicle-card-info"><strong>{v}</strong><small>{eligible?'Up to '+seats+' '+(seats===1?'passenger':'passengers'):'Unavailable: maximum '+seats+' '+(seats===1?'passenger':'passengers')}</small>
              {recommended&&<span className="recommendation-badge"><Sparkles size={12}/>{ai?'AI Recommended':route?'Rule-based recommendation':'Preference suggestion'}</span>}
            </span>
            {eligible&&<span className="vehicle-estimate">{pending?'Estimating…':route&&Number.isFinite(fare)?money(fare):'—'}</span>}
          </span>
        </label>;
      })}
    </div>
    <div className="ride-advice recommendation-note" aria-live="polite">
      <span><Sparkles size={16}/>{pending?'Analysing travel preferences…':ai?'Decision Tree recommendation':route?'Rule-based fallback':'Choose both locations for AI recommendation'}</span>
      {!pending&&<p>{recommendation.reason}</p>}
      {!pending&&route&&<p>{ai?'Trained on synthetic preference examples. Fares use the existing synthetic Linear Regression model.':'ML recommendation unavailable or ineligible: preference rules are used.'}</p>}
      {!pending&&route&&recommendation.fares?.[vehicle]?.algorithm==='Rule-based demo fare'&&<p>Fare estimates use a rule-based demo formula, not the trained fare model.</p>}
      {route&&(!route.trafficLevel||route.trafficLevel==='Unknown')&&scenario!=='Unknown'&&<p>Traffic is your selected scenario, not live traffic.</p>}
      {route&&!pending&&<p>{availability?.onlineFreeDrivers!=null
        ?availability.onlineFreeDrivers+' approved driver(s) marked online and unassigned across the network. Vehicle type and pickup availability are not confirmed.'
        :'Driver availability could not be confirmed.'}</p>}
      {!pending&&route&&availability?.onlineFreeDrivers===0&&<p>No driver is currently marked free. You can still request a ride, but immediate assignment is not guaranteed.</p>}
      {recommendation.message&&<p className="field-error">{recommendation.message}</p>}
      {manual&&<p><strong>Manual selection: {vehicle}</strong> · AI suggestion stays visible.</p>}
      {manual&&<button type="button" className="teal-button" onClick={restoreRecommendation} disabled={pending}>Use AI Recommendation</button>}
    </div>
    <p className="route-note">Fares are estimates; the driver confirms the final offer. Weather is your input and journey times are not vehicle-specific.</p>
  </fieldset>;
}
