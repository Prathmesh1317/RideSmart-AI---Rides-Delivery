import React,{useState,useEffect,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import {ArrowRight,ArrowUpRight,Car,Package,Route,Home,List,Users,MessageCircle,Moon,Sun,LogOut,CheckCircle2,Wallet,Calendar,Navigation,Mic,LayoutDashboard,Eye,EyeOff,MapPin,Clock,Sparkles,Trash2,RotateCcw} from 'lucide-react';
import RouteMap,{activeRideMap} from './RouteMap';
import BookingPanel from './BookingPanel';
import ChatSupport from './ChatSupport';
import LoginPage from './LoginPage';
import {PAGE_SIZE,isHistory,Pagination,ShowMore,BookingFilters,UserApprovals,DeclineRequest,DriverReports,AvailabilityMonitor} from './DashboardLists';
import {PaymentRecord,PaymentTable,due,bookingId} from './PaymentDashboard';
import {paymentNames} from './RideOptions';
import UpiQrPayment,{usesUpiQr} from './UpiQrPayment';
import './style.css';
import './mobility.css';
import DashboardOverview from './DashboardOverview';
import RideChat,{AssignedChatCard,canChat,SafetyReports} from './RideChat';
import CommunicationCenter from './CommunicationCenter';
import {DriverFare,CustomerOffers} from './FareNegotiation';
import './dashboardEnhancements.css';

const base=import.meta.env.VITE_API_URL||'http://localhost:4000';
const roleNames={rider:'Customer',driver:'Driver',admin:'Admin',vendor:'Vendor',dispatch:'Corporate'};
const illustrations={ride:'/images/login-city-ride.webp',parcel:'/images/parcel-cartoon.webp'};

function Brand(){
  return <a className="brand" href={import.meta.env.BASE_URL} aria-label="RideSmart AI home">
    <span className="brand-icon"><Route size={22} strokeWidth={2.4}/></span>
    <span>RideSmart<span className="brand-ai"> AI</span></span>
  </a>;
}

function DashboardHero({user,online,setOnline,shareServiceLocation,availabilityBusy,serviceLocation,onShowStatistics}){
  const titles={rider:'Where to today?',driver:'Ready for the road?',admin:'Command Center',vendor:'Send with confidence.',dispatch:'Manage your journeys.'};
  const subtitles={rider:'Choose your pickup and destination to plan your next trip.',driver:'Review requests, offer a fare and complete your next trip.',admin:'Review bookings, user approvals and ride activity.',vendor:'Arrange parcel deliveries and track their progress.',dispatch:'Plan and manage corporate ride bookings.'};
  return <section className="dashboard-hero">
    <div className="hero-copy"><p className="hero-greeting">Hello, {user.name}</p><h1>{titles[user.role]||'Your workspace'}</h1><p>{subtitles[user.role]}</p>
      {onShowStatistics&&<button type="button" className="hero-statistics-button" onClick={onShowStatistics}><LayoutDashboard size={16}/> Show statistics</button>}
      {user.role==='driver'&&<><div className="driver-availability-actions">
        <button className="availability" disabled={availabilityBusy} onClick={()=>setOnline(!online)}><span className={online?'online-dot':'offline-dot'}/>{online?'Online • Go offline':'Offline • Go online'}</button>
        <button className="availability" disabled={availabilityBusy} onClick={shareServiceLocation}><MapPin size={15}/> Share service GPS</button>
      </div><p className="driver-service-note">{serviceLocation?.updatedAt?'Last service location: '+new Date(serviceLocation.updatedAt).toLocaleTimeString():'Share your GPS to help admin check nearby coverage.'}</p></>}
    </div>
    <div className="hero-art"><img src={user.role==='vendor'?illustrations.parcel:illustrations.ride} alt="" /></div>
  </section>;
}

function Sidebar({user,tab,setTab,unread=0}){
  const nav=[['Home',user.role==='admin'?'Command Center':'Home',user.role==='admin'?LayoutDashboard:Home],['Analytics','Analytics',LayoutDashboard],['Bookings','Bookings',Calendar],['Deliveries','Deliveries',Package],...(user.role==='admin'?[['Users','User approvals',Users],['Availability','Availability',MapPin],['Payments','Payments',Wallet]]:[]),['Support','AI support',MessageCircle]];
  return <nav className="sidebar" aria-label="Workspace navigation">
    <div className="sidebar-role"><span className="avatar">{user.name?.slice(0,1).toUpperCase()||'R'}</span><div><strong>{user.name}</strong><small>{roleNames[user.role]} portal</small></div></div>
    <div className="nav-items">{nav.map(([key,label,Icon])=><button key={key} type="button" aria-current={tab===key?'page':undefined} className={tab===key?'selected':''} onClick={()=>setTab(key)}><Icon size={19} strokeWidth={1.9}/><span>{label}</span>{key==='Bookings'&&unread>0&&<span className="nav-chat-count" aria-label={unread+' unread messages'}>{unread>99?'99+':unread}</span>}{tab===key&&<span className="nav-indicator"/>}</button>)}</div>
  </nav>;
}

const rideStatuses={requested:'Waiting for driver',accepted:'Driver on the way',in_progress:'In progress',completed:'Completed',cancelled:'Cancelled'};
// History is hidden only in the signed-in account's browser, not deleted
// from MongoDB. Admin records, payments and ride statistics stay unchanged.
function readClearedHistory(key){
  try{
    const ids=JSON.parse(localStorage.getItem(key)||'[]');
    return Array.isArray(ids)?ids.filter(id=>typeof id==='string'):[];
  }catch{return [];}
}

function RideList({rides,user,online,tab,bids,setBid,action,pay,sync,setMessage,users,onChat,onRefresh,onViewAll,activeOnly=false,focusedRideId,onClearFocus}){
  const [historyLimit,setHistoryLimit]=useState(PAGE_SIZE);
  const [historyPage,setHistoryPage]=useState(1);
  const [query,setQuery]=useState(''),[type,setType]=useState('all'),[status,setStatus]=useState('all');
  const historyKey='ridesmart:cleared-history:'+user.id;
  const [clearedIds,setClearedIds]=useState(()=>readClearedHistory(historyKey));
  useEffect(()=>{
    const sync=e=>{if(e.key===historyKey||e.key===null)setClearedIds(readClearedHistory(historyKey));};
    window.addEventListener('storage',sync);
    return()=>window.removeEventListener('storage',sync);
  },[historyKey]);
  const canClear=r=>user.role!=='admin'&&r.status==='completed'&&
    (r.owner===user.id||r.driver===user.id);
  const saveHistory=ids=>{
    try{
      localStorage.setItem(historyKey,JSON.stringify(ids));
      setClearedIds(ids);
      return true;
    }catch{
      setMessage('Could not save history changes. Please allow browser storage and try again.');
      return false;
    }
  };
  const clearHistory=r=>{
    if(!canClear(r))return;
    const paymentNote=r.owner===user.id&&r.payment!=='paid'?' This ride has an unpaid fare. Restore it to pay later.':'';
    if(!window.confirm('Clear this completed ride from your history? You can restore it later.'+paymentNote))return;
    const ids=[...new Set([...readClearedHistory(historyKey),String(r._id)])];
    if(saveHistory(ids))setMessage('Completed ride cleared from your history.');
  };
  const restoreHistory=()=>{
    if(saveHistory([]))setMessage('Cleared rides restored to your history.');
  };
  const hidden=r=>canClear(r)&&clearedIds.includes(String(r._id));
  const clearedCount=rides.filter(hidden).length;
  const driverView=user.role==='driver';
  const customerFilter=user.role==='rider'&&!activeOnly;
  const isMyCurrentTrip=r=>driverView&&r.driver===user.id&&['accepted','in_progress'].includes(r.status);
  // Never hide the trip blocking a driver, even on the Deliveries tab.
  const currentTrips=rides.filter(isMyCurrentTrip);
  const hasActiveTrip=currentTrips.length>0;
  const matchesCustomerStatus=r=>!customerFilter||status==='all'||(status==='pending'?r.status==='requested':status==='ongoing'?['accepted','in_progress'].includes(r.status):r.status===status);
  const visible=rides.filter(r=>!hidden(r)).filter(r=>!activeOnly||!isHistory(r)).filter(r=>tab!=='Deliveries'||r.kind==='parcel'||isMyCurrentTrip(r)).filter(r=>!driverView||online||r.status!=='requested').filter(matchesCustomerStatus);
  // Keep all active trips together; only completed/cancelled history is limited.
  const active=visible.filter(r=>!isHistory(r));
  const history=visible.filter(isHistory);
  const search=query.trim().toLowerCase();
  const filtered=history.filter(r=>
    (user.role!=='admin'||((!search||[r.pickup,r.destination,r.recipient,r.vehicle].some(v=>String(v||'').toLowerCase().includes(search)))&&
    (tab==='Deliveries'||type==='all'||r.kind===type)&&(status==='all'||r.status===status))));
  const page=Math.min(historyPage,Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)));
  const displayed=user.role==='admin'?filtered.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE):filtered.slice(0,historyLimit);
  const changeFilter=(setter,value)=>{setter(value);setHistoryPage(1);};
  const newRequests=active.filter(r=>!isMyCurrentTrip(r));
  function renderRide(r){
    return <article key={r._id} className="trip">
      <div className="trip-head"><div className="trip-route"><span className="trip-kind">{r.kind==='parcel'?<Package size={18}/>:<Car size={18}/>}</span><strong>{r.pickup} <span className="route-arrow">→</span> {r.destination}</strong></div><span className={'status status-'+r.status}>{r.status==='in_progress'?(r.kind==='parcel'?'Package picked up':'Passenger picked up'):driverView&&r.status==='accepted'?'Awaiting pickup':rideStatuses[r.status]||r.status}</span></div>
      <div className="trip-details"><span>{r.kind==='parcel'?'Parcel':'Taxi'}</span><span><Route size={15}/>{r.distance} km</span>{r.durationMinutes&&<span><Clock size={15}/>{r.durationMinutes} min estimated</span>}<span><Wallet size={15}/>₹{due(r)}</span></div>
      <p>{r.kind==='parcel'?('Recipient: '+(r.recipient||'—')+' · '+(r.packageDetails||'')):r.vehicle}</p>
      {canChat(r,user)&&<AssignedChatCard ride={r} user={user} onOpen={onChat}/>}
      {r.owner===user.id&&r.status==='requested'&&<p className="route-note">Chat becomes available after you accept a driver offer.</p>}
      <PaymentRecord ride={r}/>
      {r.status==='completed'&&<div className="summary"><strong>Trip summary</strong><p>Distance: {r.distance} km · Total: ₹{due(r)}</p>{r.rating?<p>Rating: {r.rating}/5</p>:r.owner===user.id&&<div>Rate your experience: {[1,2,3,4,5].map(n=><button key={n} onClick={action(r,'rate',{amount:n})}>{n} ★</button>)}</div>}</div>}
      {driverView&&r.status==='requested'&&<DriverFare key={r._id} ride={r} bid={bids[r._id]} setBid={value=>setBid(r._id,value)} disabled={!online||hasActiveTrip} action={action}/>}
      {r.owner===user.id&&r.status==='requested'&&<CustomerOffers key={r._id} ride={r} action={action}/>}
      <div className="trip-actions">
        {r.driver===user.id&&r.status==='accepted'&&<button className="primary" disabled={r.paymentMethod==='prepaid_upi'&&r.payment!=='paid'} onClick={action(r,'start')}>{r.kind==='parcel'?'Pick up package':'Pick up passenger'}</button>}
        {r.driver===user.id&&r.status==='in_progress'&&<button className="primary" onClick={action(r,'complete')}>{r.kind==='parcel'?'Deliver package':'Drop off passenger'}</button>}
        {r.driver===user.id&&['accepted','in_progress'].includes(r.status)&&<button onClick={()=>navigator.geolocation.getCurrentPosition(p=>action(r,'location',{lat:p.coords.latitude,lng:p.coords.longitude})(),e=>setMessage(e.message))}><MapPin size={16}/> Share GPS</button>}
        {['requested','accepted'].includes(r.status)&&(r.owner===user.id||user.role==='admin'||r.status==='accepted'&&r.driver===user.id)&&<button className="danger-button" onClick={()=>{if(window.confirm('Cancel this booking? There is no fee before pickup. Any captured online payment will be checked for a full refund.'))action(r,'cancel')();}}>Cancel booking</button>}
        {r.owner===user.id&&r.paymentMethod!=='cash'&&(r.paymentMethod==='prepaid_upi'?r.status==='accepted':r.status==='completed')&&['unpaid','pending','failed'].includes(r.payment)&&<button className="primary" onClick={pay(r)}>{usesUpiQr(r)?(r.paymentMethod==='prepaid_upi'?'Scan & Pay ₹'+due(r)+' before pickup':'Scan & Pay (UPI test)'):'Pay with Razorpay'}</button>}
        {(r.orderId||r.paymentLinkId)&&(r.owner===user.id||user.role==='admin')&&<button type="button" onClick={()=>sync(r)}>Check payment / refund</button>}
        {r.driver===user.id&&r.status==='completed'&&r.paymentMethod==='cash'&&r.payment==='unpaid'&&<button type="button" className="teal-button" onClick={()=>{if(window.confirm('Confirm you received ₹'+due(r)+' in cash from the customer?'))action(r,'cash_received')();}}>Confirm cash received</button>}
        {r.owner===user.id&&r.kind==='taxi'&&r.paymentMethod&&['requested','accepted'].includes(r.status)&&r.payment==='unpaid'&&!r.orderId&&!r.paymentLinkId&&<label>Payment method<select value={r.paymentMethod} onChange={e=>action(r,'change_payment',{paymentMethod:e.target.value})()}>{Object.entries(paymentNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}

        {canClear(r)&&<button type="button" className="danger-button" onClick={()=>clearHistory(r)}><Trash2 size={16}/> Clear history</button>}
      </div>
      {driverView&&r.status==='requested'&&r.offers?.some(o=>o.driver===user.id)&&<p className="route-note">Your offer was sent. Waiting for customer confirmation.</p>}
      {driverView&&r.status==='requested'&&<DeclineRequest ride={r} onDecline={reason=>action(r,'decline',{reason})()}/>}
      {user.role==='admin'&&<DriverReports ride={r} users={users}/>}
    </article>;
  }
  if(focusedRideId){
    const selected=rides.find(r=>String(r._id)===focusedRideId);
    return <section className="panel section-panel focused-booking" aria-label="Selected booking">
      <div className="section-heading"><h2>Booking details</h2><button type="button" onClick={onClearFocus}>Back to all bookings</button></div>
      {selected?renderRide(selected):<p>This booking is no longer available to your account.</p>}
    </section>;
  }
  return <section className="panel section-panel" aria-label={activeOnly?'Active bookings':tab==='Deliveries'?'Deliveries':'Bookings'}>
    <div className="section-heading"><div className="section-title"><span className="section-icon">{tab==='Deliveries'?<Package size={20}/>:<List size={20}/>}</span><h2>{activeOnly?'Active bookings':tab==='Deliveries'?'Track delivery':'Bookings'}</h2></div><div className="booking-heading-actions"><span className="muted-count">{visible.length} {visible.length===1?'booking':'bookings'}</span><button type="button" onClick={activeOnly?onViewAll:onRefresh}>{activeOnly?'View all bookings':'Refresh bookings'}</button></div></div>
    {customerFilter&&<label className="customer-status-filter">Booking status<select value={status} onChange={e=>{setStatus(e.target.value);setHistoryLimit(PAGE_SIZE);}}><option value="all">All bookings</option><option value="pending">Pending</option><option value="ongoing">Ongoing</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>}
    {!activeOnly&&clearedCount>0&&<div className="trip-actions"><button type="button" onClick={restoreHistory}><RotateCcw size={16}/> Restore cleared rides ({clearedCount})</button></div>}
    {driverView&&<div className={'driver-trip-notice '+(hasActiveTrip?'driver-trip-busy':'')} role="status">
      <strong>{hasActiveTrip?'You have an assigned trip':online?'Available for new requests':'You are offline'}</strong>
      <p>{hasActiveTrip?'Finish the trip below, or cancel it before pickup. New requests unlock automatically after the last current trip is resolved.':online?'Accept the requested fare or send a counter offer. The customer must confirm your offer.':'Go online to receive new requests.'}</p>
    </div>}
    {driverView&&hasActiveTrip&&<div aria-label="Your current trip"><h3 className="history-heading">Your current trip ({currentTrips.length})</h3>
      {currentTrips.map(r=><div key={r._id} className="current-trip-card"><p><strong>{bookingId(r)}</strong> · {r.status==='in_progress'?'Finish the trip after actual drop-off.':'Pick up the customer/package, or cancel if you cannot serve this booking.'}</p>{renderRide(r)}</div>)}
    </div>}
    {driverView&&newRequests.some(r=>r.status==='requested')&&<h3 className="history-heading">New requests ({newRequests.length})</h3>}
    {!visible.length&&<div className="empty-state"><span className="empty-icon">{tab==='Deliveries'?<Package size={27}/>:<Calendar size={27}/>}</span><strong>{activeOnly?'No active bookings':customerFilter&&status!=='all'?'No matching bookings':'No '+(tab==='Deliveries'?'deliveries':'bookings')+' yet'}</strong><p>{user.role==='driver'?(online?'Incoming requests will appear here.':'Go online to view incoming requests.'):activeOnly?'New booking requests and ongoing trips appear here.':'Your bookings will appear here.'}</p></div>}
    {driverView?(newRequests.length>0&&<div aria-label="New requests">{newRequests.map(renderRide)}</div>):
      (!!active.length&&<div aria-label={activeOnly?undefined:"Active bookings"}>{!activeOnly&&<h3 className="history-heading">Active bookings ({active.length})</h3>}{active.map(renderRide)}</div>)}
    {!activeOnly&&<div className={active.length?'history-divider':''} aria-label="Booking history">
      <h3 className="history-heading">{tab==='Deliveries'?'Delivery history':'Booking history'} ({history.length})</h3>
      {user.role==='admin'&&<BookingFilters query={query} setQuery={v=>changeFilter(setQuery,v)} type={type} setType={v=>changeFilter(setType,v)} status={status} setStatus={v=>changeFilter(setStatus,v)} parcelOnly={tab==='Deliveries'}/>}
      {!filtered.length&&<p>No matching history records.</p>}
      {displayed.map(renderRide)}
      {user.role==='admin'?<Pagination page={page} total={filtered.length} onChange={setHistoryPage}/>:<ShowMore count={historyLimit} total={filtered.length} onChange={setHistoryLimit}/>}
    </div>}
  </section>;
}

function App(){
  const [user,setUser]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('user')||'null');}catch{return null;}});
  const [rides,S]=useState([]),[users,U]=useState([]),[msg,M]=useState(''),[kind,K]=useState('taxi'),[dark,T]=useState(false),[bids,J]=useState({}),[tab,Tab]=useState('Home');
  const [statsOpen,setStatsOpen]=useState(false);
  const [focusedRideId,setFocusedRideId]=useState(null);
  const navigate=next=>{Tab(next);setStatsOpen(false);setFocusedRideId(null);};
  const showStatistics=()=>{Tab('Analytics');setStatsOpen(true);};
  const [driverAvailability,DriverAvailability]=useState({online:false});
  const [availabilityBusy,AvailabilityBusy]=useState(false);
  const checkoutBusy=useRef(false);
  const [qrRide,setQrRide]=useState(null);
  const [chatId,setChatId]=useState(null);
  const [chatMinimized,setChatMinimized]=useState(false);
  const [socket,setSocket]=useState(null);
  const userRef=useRef(user),refreshSequence=useRef(0);
  userRef.current=user;
  const online=driverAvailability.online===true;
  const api=async(path,body,token=user?.token)=>{
    const res=await fetch(base+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:body===undefined?undefined:JSON.stringify(body)});
    const data=await res.json().catch(()=>null);
    if(!res.ok){const error=Error(data?.message||'Request failed ('+res.status+'). Check permissions and services.');error.status=res.status;throw error;}
    return data;
  };
  const safe=fn=>async()=>{try{M('');await fn();return true;}catch(e){M(e.message);return false;}};
  const refresh=async()=>{
    if(!user)return;
    const sequence=++refreshSequence.current;
    const [bookings,accounts,availability]=await Promise.all([api('rides'),user.role==='admin'?api('users'):[],user.role==='driver'?api('driver/availability'):null]);
    // A slow response from a previous session or refresh cannot overwrite newer data.
    if(userRef.current?.token!==user.token)return;
    if(sequence!==refreshSequence.current)return bookings;
    S(bookings);U(accounts);if(availability)DriverAvailability(availability);return bookings;
  };
  // Store availability in the backend; keep the optional GPS point fresh when shared.
  const updateAvailability=async(next,point={})=>{
    DriverAvailability(await api('driver/availability',{online:next,...point}));
    await refresh();
  };
  const setOnline=async next=>{
    if(availabilityBusy)return;
    AvailabilityBusy(true);
    try{await safe(()=>updateAvailability(next))();}finally{AvailabilityBusy(false);}
  };
  const shareServiceLocation=async()=>{
    if(availabilityBusy)return;
    if(!navigator.geolocation){M('GPS is not available in this browser.');return;}
    AvailabilityBusy(true);
    try{
      const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:10000}));
      await updateAvailability(online,{lat:position.coords.latitude,lng:position.coords.longitude});
      M('Service GPS shared with admin.');
    }catch(e){M(e.message||'Could not share GPS. Check location permission.');}
    finally{AvailabilityBusy(false);}
  };
  useEffect(()=>{
    if(!user)return;
    const socket=io(base,{auth:{token:user.token}});
    setSocket(socket);
    const load=()=>refresh().catch(e=>M(e.message));load();
    socket.on('refresh',load);socket.on('refresh-list',load);
    socket.on('ride-chat',load);socket.on('connect',load);
    // Keep the lists current even if the socket connection is temporarily down.
    const timer=setInterval(()=>{if(!socket.connected)load();},10000);
    return()=>{clearInterval(timer);socket.disconnect();};
  },[user]);
  const action=(r,action,extra={})=>safe(async()=>{
    try{await api('rides/'+r._id+'/action',{action,...extra});}
    catch(error){if(error.status===409)await refresh().catch(()=>{});throw error;}
    await refresh();
    if(action==='offer')M('Offer sent. Waiting for the customer to confirm.');
    if(action==='decline')M('Decline reason reported to admin.');
    if(action==='cancel')M('Booking cancelled. Check the payment/refund status.');
    if(action==='complete')M('Trip completed. You can now receive new requests if you have no other active trips.');
  });
  const sync=r=>safe(async()=>{await api('pay/'+r._id+'/sync',{});await refresh();M('Payment status checked with Razorpay.');})();
  const pay=r=>async()=>{
    if(checkoutBusy.current)return;
    if(usesUpiQr(r)){setQrRide(r);return;}
    checkoutBusy.current=true;
    const done=()=>{checkoutBusy.current=false;};
    try{
      M('');
      const {order,key,method}=await api('pay/'+r._id,{});
      await refresh();
      if(!window.Razorpay)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';script.onload=resolve;script.onerror=()=>reject(Error('Checkout could not load. Check your internet.'));document.head.append(script);});
      const config=method?{display:{blocks:{selected:{name:method==='upi'?'UPI':'Card',instruments:[{method}]}},sequence:['block.selected'],preferences:{show_default_blocks:false}}}:undefined;
      const checkout=new window.Razorpay({key,order_id:order.id,amount:order.amount,currency:'INR',name:'RideSmart AI · Test payment',config,
        prefill:r.contactPhone?{contact:r.contactPhone}:undefined,
        handler:async response=>{try{const result=await api('pay/'+r._id+'/verify',response);await refresh();M(result.payment==='paid'?'Test payment verified.':'Payment status: '+result.payment+'. Check the booking.');}catch(e){M(e.message);}finally{done();}},
        modal:{ondismiss:async()=>{done();await sync(r);}}});
      checkout.on('payment.failed',async()=>{await sync(r);});
      checkout.open();
    }catch(e){M(e.message);done();await refresh().catch(()=>{});}
  };
  // Public form delegates to the same backend API. The server's role
  // determines the dashboard; the public navigation never grants a role.
  const signIn=async({register,name,email,password,role})=>{
    if(register){await api('register',{name,email,password,role});return;}
    const x=await api('login',{email,password});
    if(!x||typeof x.token!=='string'||!x.token||!x.id||!Object.hasOwn(roleNames,x.role))throw Error('Invalid login response');
    sessionStorage.setItem('user',JSON.stringify(x));M('');navigate('Home');setUser(x);
  };
  const logout=()=>{if(user.role==='driver')api('driver/availability',{online:false}).catch(()=>{});sessionStorage.removeItem('user');userRef.current=null;setQrRide(null);setChatId(null);setChatMinimized(false);setSocket(null);setUser(null);S([]);U([]);J({});DriverAvailability({online:false});M('');navigate('Home');};
  const activeRide=rides.find(r=>['accepted','in_progress'].includes(r.status))||rides.find(r=>r.status==='requested');
  const chatRide=user&&rides.find(r=>r._id===chatId&&canChat(r,user));
  const unread=user?rides.filter(r=>canChat(r,user)).reduce((sum,r)=>sum+(r.chatUnread||0),0):0;
  const openChat=r=>{setChatId(String(r._id));setChatMinimized(false);};
  const openChatId=async id=>{
    const found=rides.find(r=>String(r._id)===id&&canChat(r,user));
    if(found){openChat(found);return;}
    try{const rows=await refresh();const r=rows?.find(r=>String(r._id)===id&&canChat(r,user));if(r)openChat(r);else M('This conversation is no longer available.');}
    catch(e){M(e.message);}
  };
  const openBooking=id=>{if(chatId)setChatMinimized(true);navigate('Bookings');setFocusedRideId(id);refresh().catch(e=>M(e.message));};
  return <div className={'app-shell'+(dark?' darkmode':'')}>
    {user&&<header className="site-header"><div className="header-inner"><Brand/><div className="header-actions">
      {user&&<span className="role-chip">{roleNames[user.role]} portal</span>}
      {['rider','driver','vendor','dispatch'].includes(user.role)&&<CommunicationCenter key={user.id} user={user} rides={rides} api={api} socket={socket} chatId={chatId} chatMinimized={chatMinimized} onOpenChat={openChatId} onOpenBooking={openBooking} onUpdated={refresh}/>}
      <button className="header-button" onClick={()=>T(!dark)} aria-label={dark?'Switch to light theme':'Switch to dark theme'}>{dark?<Sun size={19}/>:<Moon size={19}/>}<span>{dark?'Light':'Dark'}</span></button>
      {user&&<button className="header-button" aria-label="Logout" onClick={logout}><LogOut size={19}/><span>Logout</span></button>}
    </div></div></header>}
    {!user?<LoginPage onAuthenticate={signIn} dark={dark} toggleTheme={()=>T(!dark)}/>:
      <main className={'workspace '+user.role}>
        <Sidebar user={user} tab={tab} setTab={navigate} unread={unread}/>
        <div className="content">
          {tab!=='Support'&&(user.role!=='rider'||tab==='Home')&&<><DashboardHero user={user} online={online} setOnline={setOnline} shareServiceLocation={shareServiceLocation} availabilityBusy={availabilityBusy} serviceLocation={driverAvailability.serviceLocation} onShowStatistics={tab==='Home'?showStatistics:undefined}/></>}
          {user.role==='driver'&&tab==='Home'&&<RideList key={user.id+':'+tab} rides={rides} user={user} online={online} tab={tab} bids={bids} setBid={(id,value)=>J(old=>({...old,[id]:value}))} action={action} pay={pay} sync={sync} setMessage={M} users={users} onChat={openChat} onRefresh={safe(refresh)}/>}
          {tab==='Analytics'&&<DashboardOverview rides={rides} user={user} users={users} expanded={statsOpen} onToggle={()=>setStatsOpen(v=>!v)}/>} 
          {user.role==='admin'&&tab==='Analytics'&&<SafetyReports api={api}/>}
          {tab==='Home'&&(['rider','vendor','dispatch'].includes(user.role)?
            <BookingPanel api={api} kind={kind} setKind={K} onBooked={refresh} activeRide={activeRide}/>:
            <section className="panel"><div className="section-heading"><h2>Live trip map</h2><span className="status">{activeRide?'Active booking':'No active booking'}</span></div><RouteMap {...activeRideMap(activeRide)}/><p className="route-note">Selected booking route and last shared driver position.</p></section>)}
          {user.role==='admin'&&['Home','Availability'].includes(tab)&&<AvailabilityMonitor rides={rides} users={users}/>}
          {['Home','Bookings','Deliveries'].includes(tab)&&!(user.role==='driver'&&tab==='Home')&&<RideList key={user.id+':'+tab} rides={rides} user={user} online={online} tab={tab} bids={bids} setBid={(id,value)=>J(old=>({...old,[id]:value}))} action={action} pay={pay} sync={sync} setMessage={M} users={users} onChat={openChat} onRefresh={safe(refresh)} activeOnly={user.role==='rider'&&tab==='Home'} onViewAll={()=>navigate('Bookings')} focusedRideId={tab==='Bookings'?focusedRideId:null} onClearFocus={()=>setFocusedRideId(null)}/>}
          {user.role==='admin'&&tab==='Payments'&&<PaymentTable rides={rides} onSync={sync}/>}
          {user.role==='admin'&&['Home','Users'].includes(tab)&&<UserApprovals key={tab} users={users} roleNames={roleNames} onApprove={u=>safe(async()=>{await api('users/'+u._id+'/approve',{});await refresh();})()} onStudent={(u,verified)=>safe(async()=>{await api('users/'+u._id+'/student',{verified});await refresh();})()}/>}
          <div hidden={tab!=='Support'&&(user.role==='rider'||tab!=='Home')}><ChatSupport key={user.id} api={api} role={user.role} active={tab==='Support'||(user.role!=='rider'&&tab==='Home')}/></div>
          {msg&&<div role="status" className="notice">{msg}<button aria-label="Dismiss notification" onClick={()=>M('')}>×</button></div>}
        </div>
      </main>}
    {user?.role==='rider'&&tab!=='Support'&&<button className="floating-support teal-button" type="button" onClick={()=>navigate('Support')} aria-label="Open AI support"><MessageCircle size={20}/><span>AI support</span></button>}
    {chatRide&&<RideChat key={chatRide._id} ride={chatRide} user={user} api={api} socket={socket} minimized={chatMinimized} onMinimize={()=>setChatMinimized(true)} onRestore={()=>setChatMinimized(false)} onClose={()=>{setChatId(null);setChatMinimized(false);}} onUpdated={refresh}/>}
    {user&&qrRide&&<UpiQrPayment key={qrRide._id} ride={qrRide} api={api} onUpdated={refresh} onClose={()=>setQrRide(null)}/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
