import React,{useState,useEffect,useRef} from 'react';
import QRCode from 'qrcode';
import {QrCode,CheckCircle2,X,RefreshCw} from 'lucide-react';
import {bookingId,paymentStatus} from './PaymentDashboard';

// Existing checkout orders and card payments keep their original payment flow.
export const usesUpiQr=ride=>Boolean(ride.paymentLinkId)||
  (!ride.orderId&&(!ride.paymentMethod||['upi','prepaid_upi'].includes(ride.paymentMethod)));

export default function UpiQrPayment({ride,api,onUpdated,onClose}){
  const dialog=useRef(null);
  const checking=useRef(false);
  const [data,setData]=useState(null);
  const [image,setImage]=useState('');
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');

  // Ask the backend for the payment link. QRCode only encodes its URL.
  useEffect(()=>{
    dialog.current.showModal();
    let active=true;
    async function load(){
      try{
        const result=await api('pay/'+ride._id+'/qr',{});
        const qr=result.url?await QRCode.toDataURL(result.url,{width:280,margin:4}):'';
        if(active){setData(result);setImage(qr);}
        await onUpdated();
      }catch(e){if(active)setError(e.message);}
      finally{if(active)setBusy(false);}
    }
    load();
    return()=>{active=false;};
  },[ride._id]);

  // Never trust a screenshot, a redirect, or a customer's "paid" button.
  // Only the server can confirm a captured Razorpay transaction.
  async function checkPayment(){
    if(checking.current)return;
    checking.current=true;
    setBusy(true);setError('');
    try{
      const result=await api('pay/'+ride._id+'/sync',{});
      const closed=['cancelled','expired'].includes(result.paymentLinkStatus);
      const keepQr=!closed&&result.status!=='cancelled'&&['pending','failed'].includes(result.payment);
      setData(previous=>({...previous,payment:result.payment,url:keepQr?previous.url:null,
        message:closed?'This link is closed. Ask admin before creating another payment.':keepQr?'Payment not verified yet. Complete the test payment and check again.':''}));
      if(!keepQr)setImage('');
      await onUpdated();
    }catch(e){setError(e.message);}
    finally{checking.current=false;setBusy(false);}
  }

  const paid=data?.payment==='paid';
  const status=data?.payment?paymentStatus({...ride,payment:data.payment}):'Preparing payment';
  return <dialog ref={dialog} className="upi-dialog" aria-labelledby="upi-heading" onCancel={e=>{e.preventDefault();onClose();}}>
    <div className="upi-dialog-header">
      <h2 id="upi-heading"><QrCode size={23}/> Scan &amp; Pay</h2>
      <button className="upi-close" type="button" onClick={onClose} aria-label="Close UPI payment"><X size={21}/></button>
    </div>
    <p className="route-note">{bookingId(ride)} · Razorpay TEST mode</p>
    <p className="upi-amount">₹{Number(data?.amount??ride.amountDue??ride.fare).toFixed(2)}</p>
    {paid?<div className="upi-success" role="status"><CheckCircle2 size={38}/><strong>Test payment verified</strong><span>Payment status: Paid</span></div>:
      image&&data?.url?<div className="upi-scan">
        <div className="upi-qr"><img src={image} alt="Scan this QR to open the Razorpay test payment page" width="280" height="280"/></div>
        <p>1. Scan using your phone camera, or open the payment page below.</p>
        <p>2. Select UPI and use <code>success@razorpay</code> for a successful test.</p>
        <p>3. Return here and select Check payment status.</p>
        <a className="upi-open" href={data.url} target="_blank" rel="noopener noreferrer">Open test payment page ↗</a>
      </div>:(!data&&busy&&!error?<p role="status">Creating payment QR…</p>:null)}
    {data&&!paid&&<div className="upi-state" role="status"><strong>Status: {status}</strong>{data.message&&<p>{data.message}</p>}</div>}
    {error&&<p className="upi-error" role="alert">{error}</p>}
    {data&&!paid&&<button className="primary upi-check" type="button" onClick={checkPayment} disabled={busy}><RefreshCw size={16}/> {busy?'Checking…':'Check payment status'}</button>}
    <p className="upi-test-note">TEST PAYMENT ONLY · No real money. This QR opens a hosted payment page; it is not a live GPay or PhonePe payment QR.</p>
  </dialog>;
}
