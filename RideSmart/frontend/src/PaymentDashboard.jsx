import React,{useState} from 'react';
import {Wallet} from 'lucide-react';
import {PAGE_SIZE,Pagination} from './DashboardLists';
import {paymentNames} from './RideOptions';

export const due=r=>r.amountDue??r.fare;
export const bookingId=r=>'RS-'+String(r._id).slice(-8).toUpperCase();
export const methodName=r=>paymentNames[r.paymentMethod]||(r.payment==='paid'?'Online (legacy)':'Online after trip (legacy)');
export const paymentStatus=r=>{
  if(r.payment==='unpaid')return r.status==='cancelled'?'No payment':'Pending';
  return {paid:'Paid',pending:'Pending',failed:'Failed',refund_pending:'Refund pending',refunded:'Refunded',refund_review:'Refund review',payment_review:'Payment review'}[r.payment]||'Unknown';
};
const money=value=>'₹'+Number(value||0).toFixed(2);
const needsWarning=r=>['failed','payment_review','refund_review','refund_pending'].includes(r.payment);
const State=({ride})=><span className={'payment-state '+(needsWarning(ride)?'warning':'')}>{paymentStatus(ride)}</span>;

export function PaymentRecord({ride}){
  const r=ride;
  return <div className="payment-record">
    <div className="payment-line"><strong>{bookingId(r)} · {methodName(r)}</strong><State ride={r}/></div>
    <div className="payment-line"><span>{r.status==='requested'?'Proposed fare':'Amount due'}: {money(due(r))}</span>{r.paidAmount!==undefined&&<span>Received: {money(r.paidAmount)}</span>}</div>
    {r.status!=='requested'&&r.driver&&r.estimatedFare!=null&&<p>AI estimated fare: {money(r.estimatedFare)} · Agreed fare: {money(r.fare)}</p>}
    {r.status==='requested'&&r.estimatedFare!=null&&r.estimatedFare!==r.fare&&<p>AI estimated fare: {money(r.estimatedFare)}</p>}
    {r.paymentLinkId&&<p>UPI QR · {r.paymentLinkStatus||'created'}</p>}
    {r.discount>0&&<p>Fare {money(r.fare)} · {r.discountName}: −{money(r.discount)}</p>}
    {r.refundAmount>0&&<p>Processed refund: {money(r.refundAmount)}</p>}
    {r.cancellationReason&&<p>{r.cancellationReason}</p>}
    {r.status==='accepted'&&r.paymentMethod==='prepaid_upi'&&r.payment!=='paid'&&<p>Pickup requires a verified UPI test payment.</p>}
    {r.contactPhone&&<p>Contact: {r.contactPhone} · {r.phoneVerification==='demo'?'Local demo OTP':r.phoneVerification==='sms'?'SMS verified':r.phoneVerification==='whatsapp'?'WhatsApp verified':'Not verified'}{r.smsStatus==='submitted'?' · SMS submitted':r.smsStatus==='failed'?' · SMS failed':''}</p>}
    {['payment_review','refund_review'].includes(r.payment)&&<p>Payment review required. Check status or contact the platform operator.</p>}
  </div>;
}

export function PaymentTable({rides,onSync}){
  const [page,setPage]=useState(1),[query,setQuery]=useState(''),[status,setStatus]=useState('all'),[method,setMethod]=useState('all');
  const filtered=rides.filter(r=>(!query.trim()||[bookingId(r),r.pickup,r.destination].some(v=>String(v||'').toLowerCase().includes(query.trim().toLowerCase())))&&(status==='all'||paymentStatus(r)===status)&&(method==='all'||(r.paymentMethod||'legacy')===method));
  const current=Math.min(page,Math.max(1,Math.ceil(filtered.length/PAGE_SIZE)));
  return <section className="panel section-panel" aria-label="Payment records">
    <div className="section-heading"><div className="section-title"><span className="section-icon"><Wallet size={20}/></span><h2>Payment records</h2></div><span className="muted-count">{rides.length} bookings</span></div>
    <div className="list-filters">
      <label>Search payments<input value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Booking ID or address"/></label>
      <label>Payment status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>{['all','Pending','Paid','Failed','Refund pending','Refunded','Refund review','Payment review','No payment'].map(v=><option key={v} value={v}>{v==='all'?'All statuses':v}</option>)}</select></label>
      <label>Payment method<select value={method} onChange={e=>{setMethod(e.target.value);setPage(1);}}><option value="all">All methods</option>{Object.entries(paymentNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}<option value="legacy">Legacy</option></select></label>
    </div>
    {!filtered.length?<p>No matching payments.</p>:<div className="payment-table-wrap"><table className="payment-table"><thead><tr><th>Booking ID</th><th>Method</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>
      {filtered.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE).map(r=><tr key={r._id}><td>{bookingId(r)}<small>{r.kind==='parcel'?'Parcel':'Taxi'}</small></td><td>{methodName(r)}</td><td>{money(due(r))}{r.discount>0&&<small>Saved {money(r.discount)}</small>}{r.paidAmount!==undefined&&<small>Received {money(r.paidAmount)}</small>}{r.refundAmount>0&&<small>Refund {money(r.refundAmount)}</small>}</td><td><State ride={r}/></td><td>{(r.orderId||r.paymentLinkId)?<button type="button" onClick={()=>onSync(r)}>Check status</button>:'—'}</td></tr>)}
    </tbody></table></div>}
    <Pagination page={current} total={filtered.length} onChange={setPage}/>
    <p className="route-note">Online transactions use Razorpay test mode. Cash is marked paid by the assigned driver after trip completion.</p>
  </section>;
}
