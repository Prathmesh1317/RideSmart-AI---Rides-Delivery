import React,{useState,useEffect} from 'react';
import {ChevronLeft,ChevronRight,ChevronDown,ChevronUp,Users,AlertCircle,MapPin} from 'lucide-react';
import './dashboardLists.css';

export const PAGE_SIZE=5;
export const isHistory=ride=>['completed','cancelled'].includes(ride.status);
export const declineReasons=['Outside service area','Driver unavailable','Vehicle unavailable','Already on another ride','Other reason'];

// Reusable pagination for administrative lists.
export function Pagination({page,total,onChange}){
  const pages=Math.max(1,Math.ceil(total/PAGE_SIZE));
  if(!total)return null;
  return <div className="list-pagination">
    <span>Showing {(page-1)*PAGE_SIZE+1}–{Math.min(page*PAGE_SIZE,total)} of {total}</span>
    {pages>1&&<div>
      <button type="button" disabled={page===1} onClick={()=>onChange(page-1)} aria-label="Previous page"><ChevronLeft size={17}/></button>
      <span>Page {page} of {pages}</span>
      <button type="button" disabled={page===pages} onClick={()=>onChange(page+1)} aria-label="Next page"><ChevronRight size={17}/></button>
    </div>}
  </div>;
}

export function ShowMore({count,total,onChange}){
  if(!total)return null;
  return <div className="list-show-more">
    <span>Showing {Math.min(count,total)} of {total} history records</span>
    <div>
      {count<total&&<button type="button" onClick={()=>onChange(count+PAGE_SIZE)}>Show more <ChevronDown size={16}/></button>}
      {count>PAGE_SIZE&&<button type="button" onClick={()=>onChange(PAGE_SIZE)}>Show less <ChevronUp size={16}/></button>}
    </div>
  </div>;
}

export function BookingFilters({query,setQuery,type,setType,status,setStatus,parcelOnly}){
  return <div className="list-filters">
    <label>Search history<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Pickup, destination or recipient"/></label>
    {!parcelOnly&&<label>Booking type<select value={type} onChange={e=>setType(e.target.value)}><option value="all">All types</option><option value="taxi">Taxi</option><option value="parcel">Parcel</option></select></label>}
    <label>History status<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All history</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
  </div>;
}

export function UserApprovals({users,roleNames,onApprove,onStudent}){
  const [query,setQuery]=useState('');
  const [role,setRole]=useState('all');
  const [approval,setApproval]=useState('all');
  const [page,setPage]=useState(1);
  const search=query.trim().toLowerCase();
  const filtered=users.filter(u=>{
    const group=String(u.role||'').toLowerCase();
    return (!search||[u.name,u.email,u.role].some(v=>String(v||'').toLowerCase().includes(search)))&&
      (role==='all'||group===role||(role==='rider'&&group==='passenger'))&&
      (approval==='all'||Boolean(u.approved)===(approval==='approved'));
  }).sort((a,b)=>Number(Boolean(a.approved))-Number(Boolean(b.approved)));
  const current=Math.min(page,Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)));
  const reset=(setter,value)=>{setter(value);setPage(1);};
  return <section className="panel section-panel" aria-label="User approvals">
    <div className="section-heading"><div className="section-title"><span className="section-icon"><Users size={20}/></span><h2>User approvals</h2></div><span className="muted-count">{users.length} accounts</span></div>
    <div className="list-filters">
      <label>Search accounts<input value={query} onChange={e=>reset(setQuery,e.target.value)} placeholder="Name or email"/></label>
      <label>Account role<select value={role} onChange={e=>reset(setRole,e.target.value)}><option value="all">All roles</option>{Object.entries(roleNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Approval status<select value={approval} onChange={e=>reset(setApproval,e.target.value)}><option value="all">All accounts</option><option value="pending">Pending</option><option value="approved">Approved</option></select></label>
    </div>
    {!filtered.length&&<p>No matching accounts.</p>}
    {filtered.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(u=><article className="approval-row" key={u._id}>
      <div className="approval-details"><strong>{u.name}</strong><p>{u.email}</p><p>{roleNames[u.role]||u.role}{u.role==='driver'&&u.approved?' · '+(u.online===true?'Marked online':'Marked offline'):''}</p></div>
      <div className="trip-actions">{u.approved?<span className="status status-completed">Approved</span>:<button type="button" className="teal-button" onClick={()=>onApprove(u)}>Approve</button>}
      {u.role==='rider'&&u.approved&&<button type="button" onClick={()=>{if(window.confirm(u.studentVerified?'Remove verified student eligibility?':'Confirm you have checked valid student proof outside the app?'))onStudent(u,!u.studentVerified);}}>{u.studentVerified?'Remove student status':'Verify student'}</button>}</div>
    </article>)}
    <Pagination page={current} total={filtered.length} onChange={setPage}/>
  </section>;
}

export function DeclineRequest({ride,onDecline}){
  const [reason,setReason]=useState(ride.myDecline?.reason||declineReasons[0]);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  async function submit(){
    if(busy)return;
    setBusy(true);
    try{if(await onDecline(reason))setOpen(false);}finally{setBusy(false);}
  }
  return <div className="decline-request">
    {ride.myDecline&&<p className="decline-note"><AlertCircle size={15}/> Reported to admin: {ride.myDecline.reason}</p>}
    {!open?<button type="button" className="danger-button" onClick={()=>{setReason(ride.myDecline?.reason||declineReasons[0]);setOpen(true);}}>{ride.myDecline?'Update decline reason':'Decline request'}</button>:
    <div className="decline-form">
      <label>Decline reason<select value={reason} onChange={e=>setReason(e.target.value)} disabled={busy}>{declineReasons.map(r=><option key={r}>{r}</option>)}</select></label>
      <div className="trip-actions"><button type="button" className="danger-button" onClick={submit} disabled={busy}>{busy?'Reporting…':'Report to admin'}</button><button type="button" onClick={()=>setOpen(false)} disabled={busy}>Cancel</button></div>
    </div>}
  </div>;
}

export function DriverReports({ride,users}){
  const reports=Object.entries(ride.declineReports||{});
  if(!reports.length)return null;
  return <div className="driver-report-box">
    <strong><AlertCircle size={16}/> Driver reports ({reports.length})</strong>
    {reports.map(([id,report])=><p key={id}><b>{users.find(u=>String(u._id)===id)?.name||'Driver'}</b> — {report.reason}{report.reportedAt&&<small> · {new Date(report.reportedAt).toLocaleString()}</small>}</p>)}
  </div>;
}

// Straight-line distance is sufficient for a simple service-area estimate.
// Haversine formula: distance between two latitude/longitude points in km.
export function distanceKm(a,b){
  const rad=degrees=>degrees*Math.PI/180;
  const dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
const RADIUS_KM=10;
const LOCATION_MAX_AGE=30*60*1000;
const validPoint=p=>Number.isFinite(p?.lat)&&Number.isFinite(p?.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;
const freshLocation=(driver,now)=>validPoint(driver.serviceLocation)&&Number.isFinite(Date.parse(driver.serviceLocation.updatedAt))&&now-Date.parse(driver.serviceLocation.updatedAt)<=LOCATION_MAX_AGE;

export function coverage(ride,drivers,busyIds,now){
  // Driver status is manually declared; GPS is an optional last-shared point.
  const eligible=drivers.filter(d=>d.online===true&&!busyIds.has(String(d._id))&&!ride.declineReports?.[String(d._id)]);
  if(!eligible.length)return {label:'No eligible drivers marked online',tone:'warning'};
  if(!validPoint(ride.pickupPoint))return {label:'Pickup coverage unknown',tone:'unknown'};
  const located=eligible.filter(d=>freshLocation(d,now));
  const nearby=located.filter(d=>distanceKm(d.serviceLocation,ride.pickupPoint)<=RADIUS_KM);
  if(nearby.length)return {label:nearby.length+' nearby · last shared GPS',tone:'available'};
  if(located.length<eligible.length)return {label:'Coverage unknown · missing or old GPS',tone:'unknown'};
  return {label:'None within 10 km of pickup',tone:'warning'};
}

export function AvailabilityMonitor({rides,users}){
  const [page,setPage]=useState(1);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer);},[]);
  const drivers=users.filter(u=>u.role==='driver'&&u.approved);
  const busy=new Set(rides.filter(r=>['accepted','in_progress'].includes(r.status)).map(r=>String(r.driver)));
  const online=drivers.filter(d=>d.online===true);
  const waiting=rides.filter(r=>r.status==='requested');
  const withNoOffers=waiting.filter(r=>!(r.offers||[]).length).length;
  const current=Math.min(page,Math.max(1,Math.ceil(waiting.length/PAGE_SIZE)));
  return <section className="panel section-panel" aria-label="Service area monitoring">
    <div className="section-heading"><div className="section-title"><span className="section-icon"><MapPin size={20}/></span><h2>Service area monitoring</h2></div><span className="muted-count">{waiting.length} pending requests</span></div>
    <div className="availability-metrics">
      <div><small>Marked online</small><strong>{online.length}</strong></div>
      <div><small>Marked offline</small><strong>{drivers.length-online.length}</strong></div>
      <div><small>Busy drivers</small><strong>{drivers.filter(d=>busy.has(String(d._id))).length}</strong></div>
      <div><small>Waiting without offers</small><strong>{withNoOffers}</strong></div>
    </div>
    <p className="service-note">Coverage uses last-shared GPS within 10 km of the pickup (fresh for 30 minutes). Online is a manually selected status; no offers does not prove an area is unserved.</p>
    {!waiting.length&&<p>No pending bookings to monitor.</p>}
    {waiting.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(r=>{
      const state=coverage(r,drivers,busy,now);
      return <article key={r._id} className="coverage-row">
        <div><strong>{r.pickup} <span className="route-arrow">→</span> {r.destination}</strong><p>{r.kind==='parcel'?'Parcel':'Taxi'} · {(r.offers||[]).length} offers</p></div>
        <span className={'coverage-badge coverage-'+state.tone}>{state.label}</span>
        <DriverReports ride={r} users={users}/>
      </article>;
    })}
    <Pagination page={current} total={waiting.length} onChange={setPage}/>
  </section>;
}
