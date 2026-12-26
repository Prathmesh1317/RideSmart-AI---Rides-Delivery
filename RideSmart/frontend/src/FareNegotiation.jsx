import React,{useState} from 'react';
import {estimateOf,fareComparison,money,validOffer} from './fareComparison';
import './fareNegotiation.css';

function Comparison({estimate,offer,isDriver=false}){
  const comparison=fareComparison(estimate,offer);
  if(!comparison)return null;
  const {difference,percent,label,tone}=comparison;
  return <div className="fare-comparison"><span className={'fare-tag '+tone}>{label}</span><span>{difference<0?(isDriver?'Below estimate ':'You save '):difference>0?(isDriver?'Above estimate ':'Additional cost '):'Difference '}{money(Math.abs(difference))} ({Math.abs(percent).toFixed(2)}%)</span></div>;
}

export function DriverFare({ride,bid,setBid,disabled,action}){
  const estimate=estimateOf(ride),value=bid??String(estimate??ride.fare);
  const [busy,setBusy]=useState(false);
  const blocked=disabled||busy;
  async function send(amount){
    setBusy(true);
    try{await action(ride,'offer',{amount})();}finally{setBusy(false);}
  }
  return <div className="fare-offer-card">
    <div className="fare-quote"><span>AI estimated fare</span><strong>{money(estimate??ride.fare)}</strong></div>
    {ride.fare!==estimate&&<div className="fare-quote"><span>Customer requested fare</span><strong>{money(ride.fare)}</strong></div>}
    <label className="fare-counter-label">Counter offer (₹)<input type="number" min="1" max="100000" step="0.01" value={value} disabled={blocked} onChange={e=>setBid(e.target.value)}/></label>
    <Comparison estimate={estimate} offer={value} isDriver/>
    {!validOffer(value)&&<p className="field-error">Enter ₹1–₹100,000, with up to two decimal places.</p>}
    <div className="trip-actions">
      <button type="button" className="primary" disabled={blocked} onClick={()=>send(estimate??ride.fare)}>Accept AI Fare · {money(estimate??ride.fare)}</button>
      {ride.fare!==estimate&&<button type="button" disabled={blocked} onClick={()=>send(ride.fare)}>Accept requested fare · {money(ride.fare)}</button>}
      <button type="button" className="teal-button" disabled={blocked||!validOffer(value)} onClick={()=>send(Number(value))}>Send Counter Offer</button>
      <button type="button" disabled={blocked} onClick={()=>setBid(String(estimate??ride.fare))}>Reset to AI Fare</button>
    </div>
  </div>;
}

export function CustomerOffers({ride,action}){
  const [busy,setBusy]=useState(false);
  if(!ride.offers?.length)return null;
  const estimate=estimateOf(ride);
  async function accept(offer){
    setBusy(true);
    try{await action(ride,'accept',{driver:offer.driver,amount:offer.amount})();}finally{setBusy(false);}
  }
  return <section className="fare-offers" aria-label="Driver offers"><h3>Driver offers ({ride.offers.length})</h3>
    {ride.offers.map(offer=><div className="fare-offer-card" key={offer.driver}>
      <strong>{offer.driverName||'Driver'}</strong>
      <div className="fare-quote"><span>AI estimated fare</span><strong>{money(estimate??ride.fare)}</strong></div>
      <div className="fare-quote"><span>Driver offer</span><strong>{money(offer.amount)}</strong></div>
      <Comparison estimate={estimate} offer={offer.amount}/>
      {Number.isFinite(offer.amountDue)?<><div className="fare-quote"><span>{offer.discountName||'Eligible discount (preview)'}</span><strong>−{money(offer.discount||0)}</strong></div><div className="fare-quote fare-total"><span>Estimated payable</span><strong>{money(offer.amountDue)}</strong></div><small>Discount recalculated by the server at confirmation.</small></>:<small>Eligible discounts calculated when you confirm.</small>}
      <button type="button" className="teal-button" disabled={busy} onClick={()=>accept(offer)}>Accept {money(offer.amount)}</button>
    </div>)}
    <p className="route-note">Choose an offer to confirm your booking, or wait for another driver.</p>
  </section>;
}
