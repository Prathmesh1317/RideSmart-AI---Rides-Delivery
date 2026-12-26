// Local tests: simulate the Razorpay API. No credentials, database or money needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {syncPayment,installPayments,testPaymentsReady} from '../backend/payments.js';

const id='507f1f77bcf86cd799439011';
const makeRide=(changes={})=>({_id:id,owner:'customer',status:'accepted',paymentMethod:'prepaid_upi',fare:250,amountDue:225,payment:'pending',paymentLinkId:'plink_test',save:async()=>{},...changes});
const makeLink=(changes={})=>({id:'plink_test',reference_id:id,amount:22500,currency:'INR',accept_partial:false,amount_paid:0,status:'created',short_url:'https://rzp.io/i/example-test-link',...changes});
const capture=(changes={})=>({id:'pay_test',order_id:'order_test',currency:'INR',amount:22500,method:'upi',status:'captured',captured:true,...changes});
const paidLink=()=>makeLink({order_id:'order_test',status:'paid',amount_paid:22500});
const provider=(responses)=>async(path,body)=>{
  assert.ok(Object.hasOwn(responses,path),'Unexpected gateway request: '+path);
  return typeof responses[path]==='function'?responses[path](body):responses[path];
};

test('Unpaid link stays pending',async()=>{
  const r=makeRide();
  await syncPayment(r,provider({'payment_links/plink_test':makeLink()}));
  assert.equal(r.payment,'pending');
});
test('Verified amount, currency, UPI and capture mark payment paid',async()=>{
  const r=makeRide();
  await syncPayment(r,provider({'payment_links/plink_test':paidLink(),'orders/order_test/payments':{items:[capture()]}}));
  assert.equal(r.payment,'paid');assert.equal(r.orderId,'order_test');assert.equal(r.paidAmount,225);
});
test('Wrong amount, wrong currency, wrong method and duplicate captures are rejected',async()=>{
  for(const items of [[capture({amount:22400})],[capture({method:'card'})],[capture({currency:'USD'})],[capture(),capture({id:'pay_other'})]]){
    const r=makeRide();
    await syncPayment(r,provider({'payment_links/plink_test':paidLink(),'orders/order_test/payments':{items}}));
    assert.equal(r.payment,'payment_review');
  }
});
test('Mismatched link reference or amount cannot be paid',async()=>{
  for(const link of [makeLink({reference_id:'another-booking'}),makeLink({amount:100}),makeLink({accept_partial:true})]){
    const r=makeRide();await syncPayment(r,provider({'payment_links/plink_test':link}));assert.equal(r.payment,'payment_review');
  }
});
test('Failed or authorized payment cannot be marked paid',async()=>{
  for(const status of ['failed','authorized']){
    const r=makeRide();await syncPayment(r,provider({'payment_links/plink_test':makeLink({order_id:'order_test'}),'orders/order_test/payments':{items:[capture({status,captured:false})]}}));
    assert.equal(r.payment,status==='failed'?'failed':'pending');
  }
});
test('Expired link is not marked paid',async()=>{
  const r=makeRide();await syncPayment(r,provider({'payment_links/plink_test':makeLink({status:'expired'})}));
  assert.equal(r.payment,'failed');assert.equal(r.paymentLinkStatus,'expired');
});
test('Cancellation closes unused QR link',async()=>{
  const r=makeRide({status:'cancelled'});let cancelled=false;
  await syncPayment(r,provider({'payment_links/plink_test':()=>makeLink({status:cancelled?'cancelled':'created'}),'payment_links/plink_test/cancel':()=>{cancelled=true;return makeLink({status:'cancelled'});}}));
  assert.ok(cancelled);assert.equal(r.payment,'unpaid');
});
test('If capture wins cancellation race, full refund is requested',async()=>{
  const r=makeRide({status:'cancelled'});let paid=false;
  await syncPayment(r,provider({'payment_links/plink_test':()=>paid?paidLink():makeLink(),'payment_links/plink_test/cancel':()=>{paid=true;throw Error('already paid');},'orders/order_test/payments':{items:[capture()]},'payments/pay_test/refunds':{items:[]},'payments/pay_test/refund':body=>{assert.equal(body.amount,22500);return {id:'rfnd_test',status:'processed',amount:22500};}}));
  assert.equal(r.payment,'refunded');assert.equal(r.refundAmount,225);
});
test('Existing card checkout still verifies independently',async()=>{
  const r=makeRide({paymentLinkId:undefined,paymentMethod:'card',orderId:'order_test',status:'completed'});
  await syncPayment(r,provider({'orders/order_test/payments':{items:[capture({method:'card'})]}}));
  assert.equal(r.payment,'paid');
});

test('QR route: missing keys, role, stage, cash/card, amount, reuse, sync and signed webhook',async()=>{
  const keys=['RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET'];
  const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  const originalFetch=globalThis.fetch;
  let r=makeRide({paymentLinkId:undefined,payment:'unpaid'}),creates=0,updates=0,link=makeLink();
  const routes={};
  installPayments({post:(path,...fns)=>{routes[path]=fns.at(-1);}},{
    Ride:{findById:async()=>r,findOne:async q=>q.paymentLinkId===r.paymentLinkId?r:null},
    auth:()=>{},wrap:f=>f,update:()=>{updates++;},rideView:x=>x
  });
  const invoke=async(path,user={_id:'customer',role:'rider'},extra={})=>{
    const out={};
    await routes[path]({params:{id},user,body:{amount:1},...extra},{sendStatus:status=>{out.status=status;},json:data=>{out.data=data;}});
    return out;
  };
  try{
    delete process.env.RAZORPAY_KEY_ID;delete process.env.RAZORPAY_KEY_SECRET;
    assert.equal(testPaymentsReady(),false);
    await assert.rejects(()=>invoke('/api/pay/:id/qr'),{status:503});
    process.env.RAZORPAY_KEY_ID='rzp_test_mock';process.env.RAZORPAY_KEY_SECRET='mock';
    process.env.RAZORPAY_WEBHOOK_SECRET='mock-webhook';
    globalThis.fetch=async(url,options)=>{
      const path=url.split('/v1/')[1];
      let body;
      if(path==='payment_links'){
        creates++;body=JSON.parse(options.body);
        assert.equal(body.amount,22500);assert.equal(body.reference_id,id);assert.equal(body.accept_partial,false);
        assert.equal(body.options.checkout.method.upi,true);
        return {ok:true,json:async()=>link};
      }
      if(path==='payment_links/plink_test')return {ok:true,json:async()=>link};
      if(path==='orders/order_test/payments')return {ok:true,json:async()=>({items:[capture()]})};
      throw Error('Unexpected '+path);
    };
    assert.equal((await invoke('/api/pay/:id/qr',{_id:'other',role:'rider'})).status,403);
    for(const paymentMethod of ['cash','card']){
      r.paymentMethod=paymentMethod;assert.equal((await invoke('/api/pay/:id/qr')).status,403);
    }
    r.paymentMethod='prepaid_upi';r.status='requested';
    assert.equal((await invoke('/api/pay/:id/qr')).status,403);
    r.status='accepted';
    const first=await invoke('/api/pay/:id/qr');
    assert.equal(first.data.url,link.short_url);assert.equal(first.data.amount,225);assert.equal(first.data.payment,'pending');
    assert.equal(r.paymentLinkId,'plink_test');assert.equal(creates,1);
    const second=await invoke('/api/pay/:id/qr');
    assert.equal(second.data.url,first.data.url);assert.equal(creates,1);
    await assert.rejects(()=>invoke('/api/pay/:id'),{status:409});
    assert.equal((await invoke('/api/pay/:id/sync',{_id:'driver',role:'driver'})).status,403);
    link=paidLink();
    const webhook={payload:{payment_link:{entity:{id:'plink_test'}}}};
    const rawBody=JSON.stringify(webhook);
    const signature=crypto.createHmac('sha256','mock-webhook').update(rawBody).digest('hex');
    assert.equal((await invoke('/api/payments/webhook',{}, {body:webhook,rawBody,get:()=> 'invalid'})).status,401);
    await invoke('/api/payments/webhook',{}, {body:webhook,rawBody,get:()=>signature});
    assert.equal(r.payment,'paid');
    assert.equal((await invoke('/api/pay/:id/sync',{_id:'admin',role:'admin'})).data.payment,'paid');
    assert.equal((await invoke('/api/pay/:id/qr')).data.url,null);
    assert.ok(updates>0);assert.equal(creates,1);
  }finally{
    globalThis.fetch=originalFetch;
    for(const key of keys){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}
  }
});
