import crypto from 'node:crypto';
import {fail,paise,rupees} from './bookingRules.js';

// The local Node server uses one queue per ride. No duplicate checkout/cancel
// action runs at the same time for that ride. Multi-server deployments need DB locks.
const queues=new Map();
export async function withRideLock(id,work){
  const key=String(id),previous=queues.get(key)||Promise.resolve();
  let release;
  const next=new Promise(resolve=>{release=resolve;});
  queues.set(key,next);
  await previous;
  try{return await work();}finally{release();if(queues.get(key)===next)queues.delete(key);}
}

export const testPaymentsReady=()=>Boolean(process.env.RAZORPAY_KEY_ID?.startsWith('rzp_test_')&&process.env.RAZORPAY_KEY_SECRET);
export const amountToPay=ride=>ride.amountDue??ride.fare;
export const isPrepaid=ride=>ride.paymentMethod==='prepaid_upi';
const expectedMethod=ride=>isPrepaid(ride)||ride.paymentMethod==='upi'?'upi':ride.paymentMethod==='card'?'card':null;
export const paymentAllowed=ride=>isPrepaid(ride)?ride.status==='accepted':ride.status==='completed';
const paymentProblem=()=>fail(503,'Test payment service could not be reached. Check payment status before retrying.');

async function gateway(path,body){
  if(!testPaymentsReady())throw fail(503,'Configure Razorpay TEST keys in backend .env.');
  const auth=Buffer.from(process.env.RAZORPAY_KEY_ID+':'+process.env.RAZORPAY_KEY_SECRET).toString('base64');
  try{
    const result=await fetch('https://api.razorpay.com/v1/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Basic '+auth,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!result.ok)throw paymentProblem();
    return result.json();
  }catch{throw paymentProblem();}
}

function validSignature(body,signature,secret){
  if(typeof signature!=='string'||!secret||!(/^[a-f0-9]{64}$/i.test(signature)))return false;
  const actual=crypto.createHmac('sha256',secret).update(body).digest();
  return crypto.timingSafeEqual(actual,Buffer.from(signature,'hex'));
}

async function readRefund(ride,payment,call= gateway){
  // Look for existing refunds first, including a refund whose API response was lost.
  const result=await call('payments/'+payment.id+'/refunds');
  const refunds=result.items||[];
  const processed=refunds.filter(r=>r.status==='processed').reduce((sum,r)=>sum+r.amount,0);
  const pending=refunds.some(r=>r.status==='pending');
  ride.refundAmount=rupees(processed);
  if(processed>=payment.amount){ride.payment='refunded';return;}
  if(pending){ride.payment='refund_pending';return;}
  if(refunds.length||ride.refundAttemptedAt){
    // Do not automatically repeat an uncertain or failed refund.
    ride.payment='refund_review';return;
  }
  ride.refundAttemptedAt=new Date();
  ride.payment='refund_pending';
  await ride.save(); // Persist before calling the provider.
  try{
    const refund=await call('payments/'+payment.id+'/refund',{amount:payment.amount,speed:'normal',receipt:String(ride._id)});
    ride.refundId=refund.id;
    if(refund.status==='processed'){ride.payment='refunded';ride.refundAmount=rupees(refund.amount);}
    else ride.payment=refund.status==='pending'?'refund_pending':'refund_review';
  }catch{ride.payment='refund_review';}
}

// A QR is just the hosted Razorpay test payment link, not a payment receipt.
function validLink(ride,link){
  return link?.id===ride.paymentLinkId&&link.reference_id===String(ride._id)&&
    link.amount===paise(amountToPay(ride))&&link.currency==='INR'&&link.accept_partial===false;
}
function linkUrl(link){
  try{
    const url=new URL(link.short_url);
    if(url.protocol==='https:'&&!url.username&&!url.password&&
      ['rzp.io','razorpay.com','razorpay.me'].some(domain=>url.hostname===domain||url.hostname.endsWith('.'+domain)))return url.href;
  }catch{}
  return null;
}
const closedLink=link=>['cancelled','expired'].includes(link?.status)&&link.amount_paid===0;

// Read provider state rather than trusting a browser success/error message.
export async function syncPayment(ride,call=gateway,link=null){
  if(ride.paymentLinkId){
    const path='payment_links/'+ride.paymentLinkId;
    link=link||await call(path);
    if(!validLink(ride,link)){ride.payment=ride.status==='cancelled'?'refund_review':'payment_review';return;}
    // Close the link on cancellation so a customer cannot use an old QR.
    if(ride.status==='cancelled'&&link.status==='created'){
      try{await call(path+'/cancel',{});}catch{/* Payment may have completed during cancellation. */}
      link=await call(path);
      if(!validLink(ride,link)){ride.payment='refund_review';return;}
    }
    ride.paymentLinkStatus=link.status;
    if(link.order_id){
      if(ride.orderId&&ride.orderId!==link.order_id){ride.payment='payment_review';return;}
      ride.orderId=link.order_id;
    }
    if(!ride.orderId){
      if(ride.status==='cancelled')ride.payment=closedLink(link)&&!ride.paymentId?'unpaid':'refund_review';
      else if(ride.paymentId||link.amount_paid>0||link.status==='paid'||link.status==='partially_paid')ride.payment='payment_review';
      else ride.payment=closedLink(link)?'failed':link.status==='created'?'pending':'payment_review';
      return;
    }
  }
  if(!ride.orderId)return;
  const result=await call('orders/'+ride.orderId+'/payments');
  const all=(result.items||[]).filter(p=>p.order_id===ride.orderId);
  const captured=all.filter(p=>p.captured===true||['captured','refunded'].includes(p.status));
  const amount=paise(amountToPay(ride));
  if(captured.length>1){ride.payment='payment_review';return;}
  if(captured.length===1){
    const p=captured[0];
    ride.paymentId=p.id;ride.paymentGatewayMethod=p.method;ride.paidAmount=rupees(p.amount);
    if(ride.status==='cancelled'){
      // Full refund for all cancellations before pickup, even a late capture.
      await readRefund(ride,p,call);
    }else if(p.currency!=='INR'||p.amount!==amount||(expectedMethod(ride)&&p.method!==expectedMethod(ride))){
      ride.payment='payment_review';
    }else if(p.status==='refunded'||p.amount_refunded>0){
      // Confirm refunds from refund records; don't imply a partial refund is a full one.
      const refunds=(await call('payments/'+p.id+'/refunds')).items||[];
      const processed=refunds.filter(r=>r.status==='processed').reduce((sum,r)=>sum+r.amount,0);
      ride.refundAmount=rupees(processed);
      ride.payment=processed>=p.amount?'refunded':'payment_review';
    }else if(p.status==='captured'||p.captured===true){
      ride.payment='paid';
    }
    return;
  }
  if(ride.status==='cancelled'){
    ride.payment=closedLink(link)&&!ride.paymentId&&all.every(p=>p.status==='failed')?'unpaid':'refund_review';
    return;
  }
  if(link&&(link.status==='paid'||link.amount_paid>0)){ride.payment='payment_review';return;}
  if(ride.payment==='paid'||ride.payment==='refunded'){ride.payment='payment_review';return;}
  if(closedLink(link)){ride.payment='failed';return;}
  ride.payment=all.some(p=>p.status==='authorized'||p.status==='created')?'pending':all.some(p=>p.status==='failed')?'failed':'pending';
}

export async function cancelPayment(ride){
  if(!ride.orderId&&!ride.paymentLinkId)return;
  try{await syncPayment(ride);}catch{ride.payment='refund_review';}
  await ride.save();
}
export function installPayments(app,{Ride,auth,wrap,update,rideView}){
  const allowed=(ride,user)=>ride&&(ride.owner===String(user._id)||user.role==='admin');
  app.post('/api/pay/:id',auth,wrap(async(q,s)=>withRideLock(q.params.id,async()=>{
    const ride=await Ride.findById(q.params.id);
    if(!ride||ride.owner!==String(q.user._id)||ride.paymentMethod==='cash'||!paymentAllowed(ride))return s.sendStatus(403);
    if(!testPaymentsReady())throw fail(503,'Configure Razorpay TEST keys.');
    if(ride.paymentLinkId)throw fail(409,'A QR payment link already exists. Use Scan & Pay or Check status.');
    if(ride.orderId){
      await syncPayment(ride);await ride.save();update(ride);
      if(!['pending','failed','unpaid'].includes(ride.payment))throw fail(409,'Payment already resolved or under review. Refresh the booking.');
      const order=await gateway('orders/'+ride.orderId);
      if(order.amount!==paise(amountToPay(ride))||order.currency!=='INR'||order.status==='paid')throw fail(409,'Order needs payment review.');
      return s.json({order,key:process.env.RAZORPAY_KEY_ID,method:expectedMethod(ride)});
    }
    if(ride.orderCreationAttemptedAt)throw fail(409,'Previous order creation is uncertain. Ask admin to review the Razorpay dashboard.');
    if(!['unpaid','pending','failed'].includes(ride.payment))throw fail(409,'Booking payment is not payable.');
    ride.orderCreationAttemptedAt=new Date();await ride.save();
    try{
      const order=await gateway('orders',{amount:paise(amountToPay(ride)),currency:'INR',receipt:String(ride._id)});
      ride.orderId=order.id;ride.payment='pending';await ride.save();update(ride);
      s.json({order,key:process.env.RAZORPAY_KEY_ID,method:expectedMethod(ride)});
    }catch(e){ride.payment='payment_review';await ride.save();update(ride);throw e;}
  })));
  // Create one payment link per booking. The server controls amount and ownership.
  app.post('/api/pay/:id/qr',auth,wrap(async(q,s)=>withRideLock(q.params.id,async()=>{
    const ride=await Ride.findById(q.params.id);
    if(!ride||ride.owner!==String(q.user._id)||!paymentAllowed(ride)||
      ![undefined,null,'','upi','prepaid_upi'].includes(ride.paymentMethod))return s.sendStatus(403);
    if(!testPaymentsReady())throw fail(503,'Set Razorpay TEST keys in backend .env and restart the backend.');
    let link;
    if(ride.paymentLinkId){
      link=await gateway('payment_links/'+ride.paymentLinkId);
    }else{
      if(ride.orderId||ride.orderCreationAttemptedAt)throw fail(409,'A previous payment attempt exists. Check its status or ask admin to review.');
      if(!['unpaid','pending','failed'].includes(ride.payment))throw fail(409,'Booking payment is not payable.');
      const amount=paise(amountToPay(ride));
      if(!Number.isSafeInteger(amount)||amount<100)throw fail(400,'Invalid booking amount.');
      // Older completed bookings have no payment method. Do not change their fare.
      if(!ride.paymentMethod)ride.paymentMethod='upi';
      ride.orderCreationAttemptedAt=new Date();
      await ride.save();
      try{
        link=await gateway('payment_links',{
          amount,currency:'INR',accept_partial:false,
          reference_id:String(ride._id),description:'RideSmart AI TEST '+String(ride._id).slice(-8),
          expire_by:Math.floor(Date.now()/1000)+86400,
          notify:{sms:false,email:false},reminder_enable:false,
          options:{checkout:{method:{upi:true,card:false,netbanking:false,wallet:false}}}
        });
        if(typeof link.id!=='string'||!link.id.startsWith('plink_'))throw paymentProblem();
        ride.paymentLinkId=link.id;
        ride.payment='pending';
        await ride.save(); // Save before further gateway requests; never create a duplicate after a timeout.
      }catch(e){ride.payment='payment_review';await ride.save();update(ride);throw e;}
    }
    await syncPayment(ride,gateway,link);await ride.save();update(ride);
    const url=validLink(ride,link)&&link.status==='created'&&link.amount_paid===0&&
      ['pending','failed'].includes(ride.payment)?linkUrl(link):null;
    s.json({url,amount:amountToPay(ride),payment:ride.payment,
      message:url?'':closedLink(link)?'This QR has expired or was closed. Ask admin to review before making another payment.':'Check the recorded payment status. No new QR was issued.'});
  })));
  app.post('/api/pay/:id/verify',auth,wrap(async(q,s)=>withRideLock(q.params.id,async()=>{
    const ride=await Ride.findById(q.params.id);
    if(!ride||ride.owner!==String(q.user._id)||!ride.orderId||!testPaymentsReady())return s.sendStatus(403);
    const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=q.body;
    if(razorpay_order_id!==ride.orderId||typeof razorpay_payment_id!=='string'||!validSignature(ride.orderId+'|'+razorpay_payment_id,razorpay_signature,process.env.RAZORPAY_KEY_SECRET))return s.sendStatus(400);
    await syncPayment(ride);await ride.save();update(ride);
    s.json(rideView(ride,q.user));
  })));
  // Also handles lost browser callbacks and checking pending refunds.
  app.post('/api/pay/:id/sync',auth,wrap(async(q,s)=>withRideLock(q.params.id,async()=>{
    const ride=await Ride.findById(q.params.id);
    if(!allowed(ride,q.user)||(!ride.orderId&&!ride.paymentLinkId))return s.sendStatus(403);
    await syncPayment(ride);await ride.save();update(ride);
    s.json(rideView(ride,q.user));
  })));
  // Optional webhook; use a public HTTPS endpoint and Razorpay test webhook secret.
  app.post('/api/payments/webhook',wrap(async(q,s)=>{
    if(!testPaymentsReady()||!validSignature(q.rawBody||'',q.get('x-razorpay-signature'),process.env.RAZORPAY_WEBHOOK_SECRET))return s.sendStatus(401);
    const order=q.body.payload?.payment?.entity?.order_id||q.body.payload?.order?.entity?.id;
    const refundPayment=q.body.payload?.refund?.entity?.payment_id;
    const link=q.body.payload?.payment_link?.entity?.id;
    const ride=link?await Ride.findOne({paymentLinkId:link}):order?await Ride.findOne({orderId:order}):refundPayment?await Ride.findOne({paymentId:refundPayment}):null;
    if(ride)await withRideLock(ride._id,async()=>{
      const current=await Ride.findById(ride._id);
      if(current){await syncPayment(current);await current.save();update(current);}
    });
    s.json({ok:true});
  }));
}
