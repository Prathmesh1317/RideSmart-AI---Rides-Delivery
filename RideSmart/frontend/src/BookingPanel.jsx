import React,{useEffect,useRef,useState} from 'react';
import RouteMap,{activeRideMap} from './RouteMap';
import {TripAdvice,PhoneConfirmation,PaymentChoice,TrafficSummary} from './RideOptions';
import VehiclePicker from './VehiclePicker';
import useVehicleRecommendation from './useVehicleRecommendation';
import {eligibleVehicles} from './rideAdvice';
import {Car,Package,MapPin,Search,Navigation,ArrowRight,Clock,Route,Sparkles,CheckCircle2,ArrowLeft} from 'lucide-react';

// Search is explicit (button/Enter); choosing both results automatically calculates the route.
function AddressField({title,value,onChange,onSelect,api,onMapPick,point}){
  const [results,setResults]=useState([]),[loading,setLoading]=useState(false),[message,setMessage]=useState('');
  const generation=useRef(0);
  const search=async()=>{
    if(value.trim().length<3){setMessage('Enter a town, road or landmark.');return;}
    const current=++generation.current;
    setLoading(true);setResults([]);setMessage('');
    try{
      const items=await api('maps/search',{query:value});
      if(current!==generation.current)return;
      setResults(items);
      if(!items.length)setMessage('No matches. Add the city or select a point on the map.');
    }catch(e){if(current===generation.current)setMessage(e.message);}
    finally{if(current===generation.current)setLoading(false);}
  };
  useEffect(()=>{if(point){generation.current++;setLoading(false);setResults([]);setMessage('');}},[point]);
  return <div className="address-field">
    <label>{title}<span className="address-input">
      <input placeholder={title==='Pickup'?'e.g. Pune Railway Station':'e.g. Swargate, Pune'} value={value}
        onChange={e=>{generation.current++;setLoading(false);setResults([]);setMessage('');onChange(e.target.value);}}
        onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();search();}}}/>
      <button type="button" className="search-button" disabled={loading||value.trim().length<3} onClick={search}><Search size={16}/>{loading?'Searching…':'Search'}</button>
    </span></label>
    <div className="flex items-center justify-between gap-2"><button type="button" className="map-pick-link" onClick={onMapPick}><MapPin size={14}/> Choose on map</button>{point&&<span className="location-ok">✓ Selected</span>}</div>
    {message&&<p className="field-error" role="alert">{message}</p>}
    {results.length>0&&<div className="address-results" aria-label={title+' results'}>
      {results.map((p,i)=><button type="button" key={i} onClick={()=>{onSelect(p);setResults([]);}}>{p.label}</button>)}
    </div>}
  </div>;
}
const localTrip=()=>{const now=new Date();return {hour:now.getHours(),weekday:(now.getDay()+6)%7};};
const money=n=>'₹'+Number(n).toFixed(2);
const eta=n=>n>=60?Math.floor(n/60)+' h '+(n%60)+' min':n+' min';

export default function BookingPanel({api,kind,setKind,onBooked,activeRide}){
  const [pickup,setPickup]=useState(''),[destination,setDestination]=useState('');
  const [p,setP]=useState(null),[d,setD]=useState(null),[picking,setPicking]=useState(null);
  const [route,setRoute]=useState(null),[routeError,setRouteError]=useState(''),[routing,setRouting]=useState(false),[retry,setRetry]=useState(0);
  const [offerEdit,setOfferEdit]=useState({key:'',value:''}),[recipient,setRecipient]=useState(''),[phone,setPhone]=useState(''),[details,setDetails]=useState('');
  const [parcelFare,setParcelFare]=useState(null),[demand,setDemand]=useState(null),[parcelFareError,setParcelFareError]=useState(''),[demandError,setDemandError]=useState('');
  const [parcelFareBusy,setParcelFareBusy]=useState(false),[demandBusy,setDemandBusy]=useState(false),[aiRetry,setAiRetry]=useState({fare:0,demand:0});
  const [booking,setBooking]=useState(false),[message,setMessage]=useState('');
  const [confirming,setConfirming]=useState(false);
  const confirmationTitle=useRef(null);
  const [profile,setProfile]=useState(null);
  const [contact,setContact]=useState({mobile:'',remember:true,verifiedUntil:0,verificationChannel:'',challenge:null,resendAt:0});
  const [passengers,setPassengers]=useState(1),[rain,setRain]=useState('unknown'),[budget,setBudget]=useState('normal'),[scenario,setScenario]=useState('Unknown');
  const [paymentMethod,setPaymentMethod]=useState('cash');
  const [clock,setClock]=useState(Date.now);
  const apiRef=useRef(api);apiRef.current=api;
  const [mlHealth,setMlHealth]=useState(null);
  useEffect(()=>{
    let alive=true;
    apiRef.current('booking/profile').then(data=>{if(alive){setProfile(data);setContact(c=>({...c,mobile:c.mobile||data.mobile||''}));}}).catch(()=>{});
    const timer=setInterval(()=>setClock(Date.now()),1000);
    return()=>{alive=false;clearInterval(timer);};
  },[]);
  const changeP=point=>{setP(point);setPickup(point.label);setPicking(null);};
  const changeD=point=>{setD(point);setDestination(point.label);setPicking(null);};
  const routeMatches=route&&p&&d&&route.pickup.lat===p.lat&&route.pickup.lng===p.lng&&route.destination.lat===d.lat&&route.destination.lng===d.lng;
  const currentRoute=routeMatches?route:null;
  const selection=useVehicleRecommendation({api,route:currentRoute,kind,passengers,rain,budget,scenario,retry:aiRetry.fare});
  const vehicle=selection.vehicle,selectedVehicle=kind==='parcel'?'Bike':vehicle;
  useEffect(()=>{
    let alive=true;setRoute(null);setRouteError('');setRouting(Boolean(p&&d));
    if(p&&d)apiRef.current('maps/route',{pickup:{lat:p.lat,lng:p.lng},destination:{lat:d.lat,lng:d.lng}})
      .then(result=>{if(alive)setRoute(result);}).catch(e=>{if(alive)setRouteError(e.message);})
      .finally(()=>{if(alive)setRouting(false);});
    return()=>{alive=false;};
  },[p,d,retry]);
  useEffect(()=>{let alive=true;apiRef.current('ml/health').then(v=>{if(alive)setMlHealth(v);}).catch(()=>{if(alive)setMlHealth(null);});return()=>{alive=false;};},[aiRetry.fare,aiRetry.demand]);
  const trip=()=>({routeId:currentRoute.id,distance:currentRoute.distanceKm,duration:currentRoute.durationMinutes,vehicle:selectedVehicle,...localTrip()});
  const predictionKey=currentRoute?currentRoute.id+':'+selectedVehicle:'';
  // Review always uses the latest chosen vehicle, not an outdated AI result.
  const reviewKey=kind==='taxi'?selection.context+':'+selectedVehicle:predictionKey;
  useEffect(()=>{setConfirming(false);setOfferEdit({key:'',value:''});},[reviewKey]);
  useEffect(()=>{if(confirming)confirmationTitle.current?.focus();},[confirming]);
  const shownFare=kind==='taxi'?(selection.pending?null:selection.recommendation.fares?.[vehicle]):parcelFare?.key===predictionKey?parcelFare.data:null;
  const shownDemand=demand?.key===predictionKey?demand.data:null;
  const fareBusy=kind==='taxi'?selection.pending:parcelFareBusy;
  const fareError=kind==='taxi'?selection.recommendation.message:parcelFareError;
  // Selecting another vehicle picks its quote immediately. A manual fare
  // edit applies only to this vehicle/route/preference combination.
  const offerKey=reviewKey+':'+aiRetry.fare+':'+(shownFare?.fare??'');
  const offer=offerEdit.key===offerKey?offerEdit.value:shownFare?String(shownFare.fare):'';
  const setOffer=value=>setOfferEdit({key:offerKey,value});
  useEffect(()=>{
    if(kind!=='parcel'){setParcelFare(null);setParcelFareBusy(false);return;}
    let alive=true;
    setParcelFare(null);setParcelFareError('');setParcelFareBusy(Boolean(currentRoute));
    if(currentRoute)apiRef.current('ml/fare',trip()).then(data=>{
      if(!Number.isFinite(data.fare)||data.fare<=0)throw Error('Invalid fare received.');
      if(alive)setParcelFare({key:predictionKey,data});
    }).catch(e=>{if(alive)setParcelFareError(e.message);}).finally(()=>{if(alive)setParcelFareBusy(false);});
    return()=>{alive=false;};
  },[predictionKey,kind,aiRetry.fare]);
  useEffect(()=>{
    let alive=true;
    setDemand(null);setDemandError('');setDemandBusy(Boolean(currentRoute));
    if(currentRoute)apiRef.current('ml/demand',trip()).then(data=>{
      if(!Number.isFinite(data.estimated_requests))throw Error('Invalid demand estimate received.');
      if(alive)setDemand({key:predictionKey,data});
    }).catch(e=>{if(alive)setDemandError(e.message);}).finally(()=>{if(alive)setDemandBusy(false);});
    return()=>{alive=false;};
  },[predictionKey,aiRetry.demand]);
  const choosePoint=point=>{
    if(!picking)return;
    const value={...point,label:point.lat.toFixed(5)+', '+point.lng.toFixed(5)};
    if(picking==='pickup')changeP(value);else changeD(value);
  };
  const currentLocation=()=>{
    if(!navigator.geolocation){setMessage('Geolocation unavailable. Choose pickup on the map.');return;}
    navigator.geolocation.getCurrentPosition(position=>{
      const {latitude:lat,longitude:lng}=position.coords;
      changeP({lat,lng,label:'Current location ('+lat.toFixed(5)+', '+lng.toFixed(5)+')'});
      setMessage('');
    },()=>setMessage('Location permission not available. Search or select pickup on the map.'),{timeout:10000,enableHighAccuracy:true});
  };
  const validOffer=offer!==''&&Number.isFinite(Number(offer))&&Number(offer)>=1&&Number(offer)<=100000&&Math.abs(Number(offer)*100-Math.round(Number(offer)*100))<.00001;
  const reviewError=()=>{
    if(!currentRoute||routing)return 'Choose both locations and wait for the road route.';
    if(fareBusy)return 'Wait for the latest fare estimates.';
    if(kind==='taxi'&&selection.recommendation.blocked)return 'Recalculate the route before booking.';
    if(!validOffer)return 'Enter a valid fare from ₹1 to ₹100,000 with up to two decimals.';
    if(kind==='parcel'&&(!recipient.trim()||!phone.trim()||!details.trim()))return 'Fill in parcel recipient, phone and package details.';
    if(kind==='taxi'&&!eligibleVehicles(passengers).includes(vehicle))return 'Choose a vehicle with enough seats.';
    return '';
  };
  const continueBooking=()=>{
    const error=reviewError();setMessage(error);
    if(!error)setConfirming(true);
  };
  const submit=async()=>{
    if(booking||!confirming)return;
    const error=reviewError();setMessage(error);
    if(error)return;
    if(kind==='taxi'&&contact.verifiedUntil<=Date.now()){setMessage('Confirm your mobile number with OTP.');return;}
    setBooking(true);
    try{
      const result=await api('rides',{routeId:currentRoute.id,pickup,destination,kind,fare:Number(offer),estimatedFare:shownFare?.fare,vehicle:selectedVehicle,recipient,phone,packageDetails:details,
        ...(kind==='taxi'?{mobile:contact.mobile,rememberMobile:contact.remember,passengers,paymentMethod}:{})});
      const sms=result.smsStatus==='submitted'?' Confirmation SMS submitted to provider.':result.smsStatus==='demo_no_sms'?' Local demo: no SMS sent.':kind==='taxi'?' SMS not sent; check booking history.':'';
      setConfirming(false);
      setMessage('Booking submitted. Waiting for driver offers.'+sms);
      if(kind==='taxi')setContact(c=>({...c,mobile:c.remember?c.mobile:'',verifiedUntil:0,verificationChannel:'',challenge:null}));
      setP(null);setD(null);setPickup('');setDestination('');setOffer('');
      setRecipient('');setPhone('');setDetails('');
      await onBooked();
    }catch(e){setMessage(e.message);if(kind==='taxi')setContact(c=>({...c,verifiedUntil:0,verificationChannel:'',challenge:null}));}finally{setBooking(false);}
  };
  const mapProps=p||d?{pickup:p,destination:d,route:currentRoute}:activeRideMap(activeRide);
  return <div className="booking-layout">
    <section className="panel booking-form booking-start">
      <div className="section-heading"><div className="section-title"><span className="section-icon"><Car size={20}/></span><h2>Plan your trip</h2></div></div>
      <div className="service-switch" aria-label="Booking type">
        <button type="button" aria-pressed={kind==='taxi'} onClick={()=>setKind('taxi')}>
          <img src="/images/ride-cartoon.webp" alt=""/><span><strong>Taxi rides</strong><small>Book a cab</small></span>
        </button>
        <button type="button" aria-pressed={kind==='parcel'} onClick={()=>setKind('parcel')}>
          <img src="/images/parcel-cartoon.webp" alt=""/><span><strong>Parcel delivery</strong><small>Send a package</small></span>
        </button>
      </div>
      <div className="journey-fields">
      <AddressField title="Pickup" value={pickup} point={p} onChange={v=>{setPickup(v);setP(null);}} onSelect={changeP} onMapPick={()=>setPicking('pickup')} api={api}/>
      <button className="map-pick-link" type="button" onClick={currentLocation}><Navigation size={14}/> Use my current location</button>
      <AddressField title="Destination" value={destination} point={d} onChange={v=>{setDestination(v);setD(null);}} onSelect={changeD} onMapPick={()=>setPicking('destination')} api={api}/>
      </div>
    </section>
    <section className="panel route-panel" aria-label="Trip map">
      <div className="route-heading"><div className="section-title"><span className="section-icon"><MapPin size={20}/></span><h2>Trip map</h2></div><span className="status">{currentRoute?'Route ready':routing?'Calculating…':activeRide&&!p&&!d?'Booked route':'Select locations'}</span></div>
      {picking&&<div className="pick-instruction">Click the map to select {picking}. <button type="button" onClick={()=>setPicking(null)}>Cancel</button></div>}
      <RouteMap {...mapProps} selecting={!!picking} onPick={choosePoint}/>
      <div className="map-legend"><span><i className="pickup-dot"/> Pickup</span><span><i className="destination-dot"/> Destination</span><span><i className="route-dot"/> Road route</span></div>
      {routeError&&<p className="field-error" role="alert">{routeError}</p>}
      {p&&d&&<button type="button" disabled={routing} onClick={()=>{setRoute(null);setRouting(true);setRetry(v=>v+1);}}>{routing?'Calculating route…':'Recalculate route'}</button>}
      <p className="route-note">Routing and maps need internet. If traffic-aware routing is not configured or unavailable, the map shows an OSRM estimate without live traffic.</p>
      <div className="route-metrics">
        <div><small><Route size={15}/> Road distance</small><strong>{currentRoute?currentRoute.distanceKm+' km':'—'}</strong></div>
        <div><small><Clock size={15}/> Estimated time</small><strong>{currentRoute?eta(currentRoute.durationMinutes):'—'}</strong></div>
      </div>
      <TrafficSummary route={currentRoute}/>
      <div className="ai-section">
        <div className="route-heading"><div className="section-title"><span className="section-icon"><Sparkles size={20}/></span><h2>AI trip insights</h2></div><span className="status">{mlHealth?'ML connected':'ML connection not confirmed'}</span></div>
        <div className="route-metrics">
          <div><small>Estimated fare</small><strong>{fareBusy?'Calculating…':shownFare?money(shownFare.fare):'—'}</strong><p>{shownFare?.algorithm||'Linear Regression'}</p><button type="button" disabled={!currentRoute||fareBusy||confirming||booking} onClick={()=>setAiRetry(x=>({...x,fare:x.fare+1}))}>AI fare · retry</button>{fareError&&<p className="field-error">{fareError}</p>}{shownFare?.extrapolation&&<p>Outside model training distance; estimate may be unreliable.</p>}</div>
          <div><small>Demo demand</small><strong>{demandBusy?'Calculating…':shownDemand?shownDemand.level:'—'}</strong><p>{shownDemand?shownDemand.estimated_requests+' estimated demo requests · '+shownDemand.algorithm:'Time and vehicle based estimate'}</p><button type="button" disabled={!currentRoute||demandBusy} onClick={()=>setAiRetry(x=>({...x,demand:x.demand+1}))}>AI demand · retry</button>{demandError&&<p className="field-error">{demandError}</p>}</div>
        </div>
        
        <p className="route-note">ML models use synthetic training data, not actual local ride demand or live market pricing.</p>
      </div>
    </section>
    <section className="panel booking-form booking-details" aria-label={confirming?'Booking confirmation':'Booking details'}>
      {confirming?<div className="booking-confirmation-step">
        <div className="section-heading"><div className="section-title"><span className="section-icon"><CheckCircle2 size={20}/></span><h2 ref={confirmationTitle} tabIndex={-1}>{kind==='parcel'?'Confirm delivery':'Confirm your ride'}</h2></div><button type="button" className="booking-back" disabled={booking} onClick={()=>{setConfirming(false);setMessage('');}}><ArrowLeft size={15}/> Edit details</button></div>
        <div className="confirmation-summary">
          <div><small>{kind==='parcel'?'Parcel delivery':vehicle+' · '+passengers+' passenger'+(passengers>1?'s':'')}</small><strong>{money(offer)}</strong><small>Proposed fare</small></div>
          <p><MapPin size={16}/>{pickup}</p><p><Navigation size={16}/>{destination}</p>
          <div className="confirmation-metrics"><span><Route size={15}/> {currentRoute?.distanceKm??'—'} km</span><span><Clock size={15}/> {currentRoute?eta(currentRoute.durationMinutes):'—'}</span></div>
          {kind==='parcel'&&<p><Package size={16}/>{recipient} · {phone} · {details}</p>}
          <p className="route-note">Final fare and eligible discounts are calculated after you accept a driver offer.</p>
        </div>
        {kind==='taxi'&&<><PhoneConfirmation key={profile?.otpMode||'loading'} api={api} profile={profile} contact={contact} setContact={setContact} booking={booking}/>
          <PaymentChoice value={paymentMethod} onChange={setPaymentMethod} onlinePayments={profile?.onlinePayments===true} offer={offer}/></>}
        <button type="button" className="primary booking-submit" onClick={submit} disabled={!currentRoute||routing||fareBusy||booking||(kind==='taxi'&&selection.recommendation.blocked)||!validOffer||(kind==='taxi'&&contact.verifiedUntil<=clock)}>{booking?'Submitting…':kind==='parcel'?'Confirm & book delivery':'Confirm & book ride'}<ArrowRight size={18}/></button>
      </div>:<>
        <div className="section-heading"><div className="section-title"><span className="section-icon">{kind==='parcel'?<Package size={20}/>:<Car size={20}/>}</span><h2>{kind==='parcel'?'Delivery details':'Ride details'}</h2></div></div>
        {kind==='parcel'?<><label>Recipient name<input value={recipient} onChange={e=>setRecipient(e.target.value)}/></label><label>Recipient phone<input value={phone} onChange={e=>setPhone(e.target.value)}/></label><label>Package description<input value={details} onChange={e=>setDetails(e.target.value)}/></label></>:
        <><TripAdvice route={currentRoute} passengers={passengers} setPassengers={setPassengers} rain={rain} setRain={setRain} budget={budget} setBudget={setBudget} scenario={scenario} setScenario={setScenario}/>
        <VehiclePicker selection={selection} passengers={passengers} route={currentRoute} scenario={scenario}/></>}
        <div className="auto-fields"><label>Estimated distance (km)<input readOnly value={currentRoute?.distanceKm??''} placeholder="Calculated from route"/></label>
        <label>Estimated travel time<input readOnly value={currentRoute?eta(currentRoute.durationMinutes):''} placeholder="Calculated from route"/></label></div>
        <label>Offer fare (₹)<input type="number" min="1" max="100000" step="0.01" value={offer} disabled={!currentRoute||fareBusy||booking} onChange={e=>setOffer(e.target.value)} placeholder="AI fare / your offer"/></label>
        <button type="button" className="primary booking-submit" onClick={continueBooking} disabled={!currentRoute||routing||fareBusy||booking||(kind==='taxi'&&selection.recommendation.blocked)||!validOffer}>Continue booking<ArrowRight size={18}/></button>
      </>}
      {message&&<p role="status" className="booking-message">{message}</p>}
    </section>
  </div>;
}
