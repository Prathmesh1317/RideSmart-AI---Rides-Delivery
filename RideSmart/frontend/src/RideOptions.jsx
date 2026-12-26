import React,{useEffect,useState} from 'react';
import {CheckCircle2,Smartphone,Wallet,Car,ShieldCheck,Sparkles,MessageCircle,MessageSquare} from 'lucide-react';
import './rideOptions.css';

export const paymentNames={cash:'Cash after ride',prepaid_upi:'Prepaid UPI',upi:'UPI after ride',card:'Card after ride'};
const cashLabel='Cash after ride';
export function PaymentChoice({value,onChange,onlinePayments,offer,compact=false}){
  const fare=Number(offer)||0;
  const estimate=Math.max(0,Math.min(fare*.10,50,fare-1));
  return <div className={compact?'':'ride-option-box'}>
    {!compact&&<h3><Wallet size={18}/> Payment method</h3>}
    <label>{compact?'Change payment method':'How would you like to pay?'}<select value={value} onChange={e=>onChange(e.target.value)}>
      {Object.entries(paymentNames).map(([key,label])=><option key={key} value={key} disabled={key!=='cash'&&!onlinePayments}>{key==='cash'?cashLabel:label}{key==='prepaid_upi'?' · QR · 10% up to ₹50':key==='upi'?' · QR':''}</option>)}
    </select></label>
    {!compact&&<>
      {!onlinePayments&&<p className="route-note">Online payments are disabled until Razorpay TEST keys are set in backend .env and the backend is restarted. Cash is available.</p>}
      {['upi','prepaid_upi'].includes(value)&&<p className="route-note">Scan the QR with your phone camera to open the Razorpay test payment page. No real money is deducted.</p>}
      {value==='prepaid_upi'&&<div className="ride-discount-tip"><strong>Prepaid UPI offer: save 10% up to ₹50</strong>{fare>=1&&<p>On your current offer: save up to ₹{estimate.toFixed(2)} · ₹{(fare-estimate).toFixed(2)} after this offer.</p>}<p>Pay after accepting the driver’s offer and before pickup.</p></div>}
      <p className="route-note">The best eligible offer is calculated by the server after driver acceptance (no stacking). First ride 20% up to ₹100; regular commuter, verified student, off-peak and weekend offers may apply.</p>
      <p className="route-note">No cancellation fee before pickup. Any captured test payment is eligible for a full refund; pending refunds need confirmation from Razorpay.</p>
    </>}
  </div>;
}

// Preferences are kept separate from the prediction and booking logic.
export function TripAdvice({route,passengers,setPassengers,rain,setRain,budget,setBudget,scenario,setScenario}){
  const traffic=route?.trafficLevel||'Unknown';
  return <div className="ride-option-box">
    <h3><Car size={18}/> Travel preferences</h3>
    <div className="ride-option-grid">
      <label>Passengers<select value={passengers} onChange={e=>setPassengers(Number(e.target.value))}>{[1,2,3,4].map(n=><option key={n} value={n}>{n}</option>)}</select></label>
      <label>Budget preference<select value={budget} onChange={e=>setBudget(e.target.value)}><option value="normal">Balanced</option><option value="low">Lowest fare</option></select></label>
      <label>Weather (your input)<select value={rain} onChange={e=>setRain(e.target.value)}><option value="unknown">Normal / unknown</option><option value="heavy">Heavy rain</option></select></label>
      {traffic==='Unknown'?<label>Traffic scenario (optional)<select value={scenario} onChange={e=>setScenario(e.target.value)}><option value="Unknown">Unknown</option><option value="Low">Low</option><option value="Medium">Medium</option><option value="High">High</option></select></label>:<label>Traffic estimate<input readOnly value={traffic}/></label>}
    </div>
  </div>;
}

// Normalization mirrors the server; the backend makes the final decision.
const indianMobile=value=>{
  const text=String(value||'').trim().replace(/[ -]/g,'');
  const local=text.startsWith('+91')?text.slice(3):text;
  return /^[6-9][0-9]{9}$/.test(local)?'+91'+local:'';
};
const channelName=channel=>channel==='whatsapp'?'WhatsApp':'SMS';

export function PhoneConfirmation({api,profile,contact,setContact,booking=false}){
  const [code,setCode]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(false);
  const [busy,setBusy]=useState(''),[channel,setChannel]=useState(contact.challenge?.channel||'sms');
  const [now,setNow]=useState(Date.now);
  const mode=profile?.otpMode||'disabled';
  const channels=profile?.otpChannels||(mode==='demo'?['sms','whatsapp']:mode==='sms'?['sms']:[]);
  const phone=indianMobile(contact.mobile);
  const challenge=contact.challenge?.phone===phone?contact.challenge:null;
  const verified=contact.verifiedUntil>now&&mode!=='disabled';
  const countdown=Math.max(0,Math.ceil(((contact.resendAt||0)-now)/1000));
  const remaining=Math.max(0,Math.ceil(((challenge?.expiresAt||0)-now)/1000));
  const waiting=Boolean(busy)||booking;
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const showMessage=(text,isError=false)=>{setMessage(text);setError(isError);};
  const changeMobile=value=>{
    setContact(c=>({...c,mobile:value,verifiedUntil:0,verificationChannel:'',challenge:null}));
    setCode('');showMessage('');
  };
  const send=async()=>{
    if(waiting||countdown||!phone||!channels.includes(channel))return;
    setBusy('send');showMessage('');setCode('');setNow(Date.now());
    // Keep cooldown in the parent even if the confirmation panel is reopened.
    setContact(c=>({...c,mobile:phone,verifiedUntil:0,verificationChannel:'',challenge:null,resendAt:Date.now()+60000}));
    try{
      const result=await api('booking/otp/send',{mobile:phone,channel});
      const time=Date.now();
      setNow(time);
      setContact(c=>indianMobile(c.mobile)===phone?{...c,resendAt:time+(result.resendAfter||60)*1000,
        challenge:{phone,channel:result.channel||channel,expiresAt:time+(result.expiresIn??600)*1000}}:c);
      showMessage(result.mode==='demo'?'Development demo: read the code in backend CMD. No message was sent.':
        'OTP requested via '+channelName(channel)+'. Check your phone.');
    }catch(e){
      showMessage(e.message,true);
      if(channel==='whatsapp')setChannel('sms');
    }finally{setBusy('');}
  };
  const verify=async()=>{
    if(waiting||!challenge||!remaining||!/^\d{6}$/.test(code))return;
    setBusy('verify');showMessage('');
    try{
      const result=await api('booking/otp/verify',{mobile:phone,code});
      setContact(c=>indianMobile(c.mobile)===phone?{...c,mobile:result.phone,verifiedUntil:Date.now()+result.expiresIn*1000,
        verificationChannel:result.channel||challenge.channel,challenge:null}:c);
      setCode('');showMessage('');
    }catch(e){showMessage(e.message,true);}finally{setBusy('');}
  };
  return <div className="ride-option-box mobile-otp-panel">
    <h3><Smartphone size={18}/> Confirm mobile number</h3>
    <p className="route-note">Verify your Indian mobile number for each ride booking. Your saved number can be filled automatically.</p>
    {mode==='demo'&&<p className="otp-mode">Development demo only · no real SMS or WhatsApp delivery</p>}
    {mode==='disabled'&&<p className="field-error">OTP service is not configured. Contact the platform operator.</p>}
    <label>Mobile number (India)<input type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 or 10-digit number"
      value={contact.mobile} disabled={waiting} onChange={e=>changeMobile(e.target.value)} onBlur={()=>{if(phone)setContact(c=>({...c,mobile:phone}));}}/></label>
    {contact.mobile&&!phone&&<p className="route-note">Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.</p>}
    <label className="ride-check"><input type="checkbox" checked={contact.remember} disabled={waiting} onChange={e=>setContact(c=>({...c,remember:e.target.checked}))}/> Remember this confirmed number</label>
    {verified?<div className="otp-verified"><CheckCircle2 size={18}/> {mode==='demo'?'Local demo confirmed':channelName(contact.verificationChannel)+' OTP verified'} for this booking</div>:<>
      <fieldset className="otp-channels">
        <legend>Send OTP via</legend>
        {['sms','whatsapp'].map(value=><button key={value} type="button" aria-pressed={channel===value}
          className={channel===value?'selected':''} disabled={waiting||!channels.includes(value)} onClick={()=>setChannel(value)}>
          {value==='sms'?<MessageSquare size={19}/>:<MessageCircle size={19}/>}
          <span>{channelName(value)}<small>{value==='whatsapp'?'WhatsApp message':'Text message'}</small></span>
          {channel===value&&<CheckCircle2 size={16}/>}
        </button>)}
      </fieldset>
      {mode!=='demo'&&mode!=='disabled'&&!channels.includes('whatsapp')&&<p className="route-note">WhatsApp is not enabled yet. Use SMS.</p>}
      <button type="button" className="teal-button otp-send" disabled={waiting||countdown>0||!phone||!channels.includes(channel)} onClick={send}>
        {busy==='send'?'Sending OTP…':countdown?'Resend in '+countdown+'s':challenge?'Resend via '+channelName(channel):'Send '+channelName(channel)+' OTP'}
      </button>
      {challenge?.channel==='whatsapp'&&channel==='whatsapp'&&channels.includes('sms')&&
        <button type="button" className="otp-switch" disabled={waiting} onClick={()=>setChannel('sms')}>Didn't receive it? Use SMS instead</button>}
      {challenge&&remaining>0&&<div className="otp-code new-otp-code">
        <label>6-digit OTP<input type="text" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" placeholder="000000"
          maxLength={6} value={code} disabled={waiting} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,6))}
          onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();verify();}}}/></label>
        <button type="button" className="teal-button" disabled={waiting||code.length!==6} onClick={verify}>{busy==='verify'?'Verifying…':'Verify OTP'}</button>
        <p className="route-note">Code requested via {channelName(challenge.channel)} · expires in {Math.floor(remaining/60)}:{String(remaining%60).padStart(2,'0')}</p>
      </div>}
      {challenge&&remaining===0&&<p role="status" className="field-error">OTP expired. Request another code.</p>}
      {contact.verifiedUntil>0&&!verified&&<p className="field-error">Verification expired. Request another OTP before booking.</p>}
    </>}
    {message&&<p role={error?'alert':'status'} className={error?'field-error otp-feedback':'booking-message otp-feedback'}>{message}</p>}
  </div>;
}

export function TrafficSummary({route}){
  if(!route)return null;
  const known=route.trafficLevel&&route.trafficLevel!=='Unknown';
  return <div className="traffic-summary">
    <strong>{known?'Traffic estimate: '+route.trafficLevel:'Live traffic unavailable'}</strong>
    <span>{route.provider} · {route.alternativesSearched||1} candidate route(s)</span>
    {known&&<span>Estimated traffic delay vs free-flow: {route.trafficDelayMinutes} min</span>}
    <span>Fastest estimated driving route returned by the provider. Bike and auto use the same driving route estimate.</span>
  </div>;
}
