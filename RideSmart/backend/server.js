import 'dotenv/config';import express from 'express';import cors from 'cors';import mongoose from 'mongoose';import bcrypt from 'bcryptjs';import jwt from 'jsonwebtoken';import {createServer} from 'node:http';import {Server} from 'socket.io';import {User,Ride,RideMessage,ChatReport,RideNotification} from './models.js';
import {searchAddress,calculateRoute,getBookingRoute} from './maps.js';
import {methods,validFare,pricingForRide,fail} from './bookingRules.js';
import {otpMode,otpChannels,sendOtp,verifyOtp,consumeVerification,bookingSms} from './phoneVerification.js';
import {testPaymentsReady,withRideLock,isPrepaid,cancelPayment,installPayments} from './payments.js';
import {installRideChat,chatBookingDetails} from './rideChat.js';
import {createBookingNotifier,installRideNotifications} from './rideNotifications.js';
import {acceptDriverOffer} from './driverAssignment.js';
import {bookingFareFields,offerDetails,sendDriverOffer} from './fareNegotiation.js';
import {recommendationInput,driverAvailabilitySnapshot} from './vehicleRecommendation.js';
const app=express(), server=createServer(app), origin=process.env.CLIENT_URL||'http://localhost:5173', io=new Server(server,{cors:{origin}});app.use(cors({origin}));app.use(express.json({verify:(q,s,buf)=>{if(q.path==='/api/payments/webhook')q.rawBody=buf;}}));if(!process.env.JWT_SECRET)throw Error('Set JWT_SECRET');await mongoose.connect(process.env.MONGO_URI);
const verify=t=>jwt.verify(t,process.env.JWT_SECRET);const wrap=f=>(q,s,n)=>Promise.resolve(f(q,s,n)).catch(n);const auth=wrap(async(q,s,n)=>{try{q.user=await User.findById(verify(q.headers.authorization?.split(' ')[1]).id);if(!q.user||!q.user.approved)return s.sendStatus(403);n()}catch{return s.sendStatus(401)}});
io.use(async(socket,next)=>{try{socket.user=verify(socket.handshake.auth.token);const user=await User.findById(socket.user.id).select('approved');if(!user?.approved)return next(Error('Unauthorized'));next();}catch{next(Error('Unauthorized'))}});io.on('connection',s=>s.join(s.user.id));const notifier=createBookingNotifier({RideNotification,User,io});
const update=r=>{io.to(r.owner).emit('refresh');if(r.driver)io.to(r.driver).emit('refresh');io.emit('refresh-list')};
const paymentUpdate=r=>{update(r);notifier.payment(r);};
app.post('/api/register',wrap(async(q,s)=>{const {name,email,password,role}=q.body;if(!name||!email||typeof password!=='string'||password.length<8||!['rider','driver','vendor','dispatch'].includes(role))return s.sendStatus(400);await User.create({name,email,password:await bcrypt.hash(password,12),role,approved:role==='rider'});s.json({message:'Account created; non-riders require approval'})}));
app.post('/api/login',wrap(async(q,s)=>{const u=await User.findOne({email:q.body.email});if(!u||!await bcrypt.compare(q.body.password,u.password))return s.sendStatus(401);if(!u.approved)return s.sendStatus(403);s.json({token:jwt.sign({id:String(u._id)},process.env.JWT_SECRET,{expiresIn:'8h'}),role:u.role,name:u.name,id:String(u._id)})}));
// Only administrators see all driver decline reports. Drivers see their own.
function rideView(ride,user){
  const data=typeof ride.toObject==='function'?ride.toObject({flattenMaps:true}):ride;
  if(user.role==='admin')return data;
  if(data.owner!==String(user._id)&&data.driver!==String(user._id)){delete data.contactPhone;delete data.phoneVerification;delete data.smsStatus;}
  delete data.paymentId;delete data.refundId;delete data.orderCreationAttemptedAt;delete data.refundAttemptedAt;
  const {declineReports,...visible}=data;
  if(user.role==='driver')visible.myDecline=declineReports?.[String(user._id)]||null;
  return visible;
}
const validPoint=(lat,lng)=>Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
const driverStatus=u=>({online:u.online===true,availabilityUpdatedAt:u.availabilityUpdatedAt,serviceLocation:u.serviceLocation});
app.get('/api/driver/availability',auth,wrap(async(q,s)=>{
  if(q.user.role!=='driver')return s.sendStatus(403);
  s.json(driverStatus(q.user));
}));
app.post('/api/driver/availability',auth,wrap(async(q,s)=>{
  if(q.user.role!=='driver')return s.sendStatus(403);
  const {online,lat,lng}=q.body;
  if(typeof online!=='boolean')return s.status(400).json({message:'Choose online or offline.'});
  const changes={online,availabilityUpdatedAt:new Date()};
  if(lat!==undefined||lng!==undefined){
    if(!validPoint(lat,lng))return s.status(400).json({message:'Invalid service location.'});
    changes.serviceLocation={lat,lng,updatedAt:new Date()};
  }
  const u=await User.findByIdAndUpdate(q.user._id,{$set:changes},{new:true});
  io.emit('refresh-list');
  s.json(driverStatus(u));
}));
app.get('/api/rides',auth,wrap(async(q,s)=>{
  const id=String(q.user._id);
  const query=q.user.role==='admin'?{}:q.user.role==='driver'?{$or:[{status:'requested'},{driver:id}]}:{owner:id};
  const rides=await Ride.find(query).sort({createdAt:-1});
  const [chat,offers]=await Promise.all([chatBookingDetails(rides,q.user,{RideMessage,User,Ride}),offerDetails(rides,q.user,{Ride,User})]);
  s.json(rides.map(r=>({...rideView(r,q.user),...chat.get(String(r._id)),...(offers.has(String(r._id))?{offers:offers.get(String(r._id))}:{})})));
}));
// Geocoding is explicit; selected endpoints trigger road routing automatically.
app.post('/api/maps/search',auth,wrap(async(q,s)=>s.json(await searchAddress(q.body.query))));
app.post('/api/maps/route',auth,wrap(async(q,s)=>s.json(await calculateRoute(q.body.pickup,q.body.destination,String(q.user._id)))));
const bookingRole=user=>['rider','vendor','dispatch'].includes(user.role);
app.get('/api/booking/profile',auth,wrap(async(q,s)=>{
  if(!bookingRole(q.user))return s.sendStatus(403);
  s.json({mobile:q.user.mobile||'',otpMode:otpMode(),otpChannels:otpChannels(),onlinePayments:testPaymentsReady(),studentVerified:q.user.studentVerified===true});
}));
app.post('/api/booking/otp/send',auth,wrap(async(q,s)=>{
  if(!bookingRole(q.user))return s.sendStatus(403);
  s.json(await sendOtp(String(q.user._id),q.body.mobile,q.body.channel));
}));
app.post('/api/booking/otp/verify',auth,wrap(async(q,s)=>{
  if(!bookingRole(q.user))return s.sendStatus(403);
  s.json(await verifyOtp(String(q.user._id),q.body.mobile,q.body.code));
}));
app.post('/api/rides',auth,wrap(async(q,s)=>{
  if(!bookingRole(q.user))return s.sendStatus(403);
  const {pickup,destination,kind,fare,estimatedFare,recipient,phone,packageDetails,vehicle,routeId,mobile,paymentMethod,passengers,rememberMobile}=q.body;
  if(typeof pickup!=='string'||!pickup.trim()||typeof destination!=='string'||!destination.trim()||!['taxi','parcel'].includes(kind)||!validFare(fare))
    throw fail(400,'Select locations and enter a valid positive fare (up to ₹100,000).');
  const fareFields=bookingFareFields(fare,estimatedFare);
  const route=getBookingRoute(routeId,String(q.user._id));
  let extra={};
  if(kind==='taxi'){
    if(!methods.includes(paymentMethod))throw fail(400,'Choose a payment method.');
    if(paymentMethod!=='cash'&&!testPaymentsReady())throw fail(503,'Online TEST payments are not configured. Choose cash.');
    if(!['Car','Auto','Bike'].includes(vehicle)||!Number.isInteger(passengers)||passengers<1||passengers>4||vehicle==='Bike'&&passengers>1||vehicle==='Auto'&&passengers>3)
      throw fail(400,'Choose a vehicle with enough seats.');
    const proof=consumeVerification(String(q.user._id),mobile);
    extra={contactPhone:proof.phone,phoneVerification:proof.mode,paymentMethod,passengers};
  }
  const r=await Ride.create({owner:String(q.user._id),pickup,destination,kind,fare,...fareFields,recipient,phone,packageDetails,vehicle,...extra,
    distance:route.distanceKm,durationMinutes:route.durationMinutes,pickupPoint:route.pickup,destinationPoint:route.destination,routeCoordinates:route.coordinates,trafficLevel:route.trafficLevel,routeProvider:route.provider});
  if(kind==='taxi'){
    if(rememberMobile===true)await User.findByIdAndUpdate(q.user._id,{mobile:r.contactPhone,mobileVerification:r.phoneVerification}).catch(()=>{});
    else if(rememberMobile===false)await User.findByIdAndUpdate(q.user._id,{$unset:{mobile:1,mobileVerification:1}}).catch(()=>{});
    r.smsStatus=await bookingSms(r);
    await r.save().catch(()=>{}); // SMS status never undoes a confirmed booking.
  }
  update(r);await notifier.created(r);s.json(rideView(r,q.user));
}));
const declineReasons=['Outside service area','Driver unavailable','Vehicle unavailable','Already on another ride','Other reason'];
app.post('/api/rides/:id/action',auth,wrap(async(q,s)=>withRideLock(q.params.id,async()=>{
  const r=await Ride.findById(q.params.id),id=String(q.user._id);
  const {action,amount,driver,lat,lng,reason}=q.body;
  if(!r)return s.sendStatus(404);

  // Only an approved driver may respond to a pending booking.
  if(action==='offer'){
    const result=await sendDriverOffer(Ride,r,q.user,amount);
    if(result.changed){update(result.ride);await notifier.offer(result.ride,id,amount);}
    return s.json(rideView(result.ride,q.user));
  }
  if(action==='decline'){
    if(q.user.role!=='driver'||r.status!=='requested')return s.sendStatus(403);
    if(!declineReasons.includes(reason))return s.status(400).json({message:'Select a valid decline reason.'});
    const offers=r.offers.filter(o=>o.driver!==id);
    const changes={$set:{offers,['declineReports.'+id]:{reason,reportedAt:new Date()}},$inc:{__v:1}};
    const updated=await Ride.findOneAndUpdate({_id:r._id,status:'requested',__v:r.__v===undefined?{$exists:false}:r.__v},changes,{new:true});
    if(!updated)return s.status(409).json({message:'Booking changed. Refresh and try again.'});
    update(updated);
    return s.json(rideView(updated,q.user));
  }

  if(action==='accept'&&r.owner===id&&r.status==='requested'){
    return withRideLock('customer:'+id,async()=>{
      const accepted=await acceptDriverOffer({Ride,User,withRideLock,ride:r,customer:q.user,driver,expectedAmount:amount});
      update(accepted);await notifier.assigned(accepted);return s.json(rideView(accepted,q.user));
    });
  }else if(action==='rate'&&r.owner===id&&r.status==='completed'&&!r.rating&&Number.isInteger(amount)&&amount>=1&&amount<=5){
    r.rating=amount;r.feedback=String(q.body.feedback||'').slice(0,500);
  }else if(action==='start'&&r.driver===id&&r.status==='accepted'){
    if(isPrepaid(r)&&r.payment!=='paid')throw fail(409,'Wait for verified prepaid UPI payment before pickup.');
    r.status='in_progress';r.pickedUpAt=new Date();
  }else if(action==='complete'&&r.driver===id&&r.status==='in_progress'){
    r.status='completed';r.completedAt=new Date();
  }else if(action==='cash_received'&&r.driver===id&&r.paymentMethod==='cash'&&r.status==='completed'&&r.payment==='unpaid'){
    r.payment='paid';r.paidAmount=r.amountDue??r.fare;r.paymentGatewayMethod='cash';
  }else if(action==='change_payment'&&r.owner===id&&['requested','accepted'].includes(r.status)&&!r.orderId&&!r.paymentLinkId&&!r.orderCreationAttemptedAt&&r.payment==='unpaid'&&r.kind==='taxi'&&methods.includes(q.body.paymentMethod)){
    if(q.body.paymentMethod!=='cash'&&!testPaymentsReady())throw fail(503,'Online TEST payments are not configured.');
    r.paymentMethod=q.body.paymentMethod;
    if(r.status==='accepted')Object.assign(r,await pricingForRide(Ride,r,q.user,r.fare));
  }else if(action==='cancel'&&['requested','accepted'].includes(r.status)&&(r.owner===id||q.user.role==='admin'||r.status==='accepted'&&r.driver===id)){
    r.status='cancelled';r.cancelledAt=new Date();
    r.cancellationReason=q.user.role==='admin'?'Admin cancelled / no service':r.driver===id?'Driver cancelled':'Customer cancelled';
    if(r.orderId||r.paymentLinkId||r.orderCreationAttemptedAt)r.payment='refund_review';
    await r.save();await cancelPayment(r);update(r);await notifier.cancelled(r);await notifier.payment(r);return s.json(rideView(r,q.user));
  }else if(action==='location'&&r.driver===id&&['accepted','in_progress'].includes(r.status)&&validPoint(lat,lng)){
    r.location={lat,lng};
  }else return s.sendStatus(403);
  await r.save();update(r);
  if(action==='start')await notifier.started(r);
  if(action==='complete')await notifier.completed(r);
  if(action==='cash_received')await notifier.payment(r);
  s.json(rideView(r,q.user));
})));
app.get('/api/users',auth,wrap(async(q,s)=>{if(q.user.role!=='admin')return s.sendStatus(403);s.json(await User.find().select('-password'))}));app.post('/api/users/:id/approve',auth,wrap(async(q,s)=>{if(q.user.role!=='admin')return s.sendStatus(403);await User.findByIdAndUpdate(q.params.id,{approved:true});io.emit('refresh-list');s.json({ok:true})}));
app.post('/api/users/:id/student',auth,wrap(async(q,s)=>{
  if(q.user.role!=='admin')return s.sendStatus(403);
  if(typeof q.body.verified!=='boolean')throw fail(400,'Choose verification status.');
  const u=await User.findOneAndUpdate({_id:q.params.id,role:'rider'},{studentVerified:q.body.verified},{new:true});
  if(!u)return s.sendStatus(404);io.emit('refresh-list');s.json({ok:true});
}));
app.get('/api/ml/health',auth,wrap(async(q,s)=>{
  try {const result=await fetch((process.env.ML_URL||'http://127.0.0.1:8000')+'/health',{signal:AbortSignal.timeout(5000)});
    if(!result.ok) throw Error('ML health check failed');s.json(await result.json());}
  catch {s.status(503).json({message:'ML server is not reachable. Start the Python server on port 8000.'});}
}));
// Read-only recommendation: it never creates or updates a booking.
app.post('/api/ml/recommend-vehicle',auth,wrap(async(q,s)=>{
  if(!bookingRole(q.user))return s.sendStatus(403);
  const route=getBookingRoute(q.body.routeId,String(q.user._id));
  const inputs=recommendationInput(q.body,route);
  const availability=await driverAvailabilitySnapshot(User,Ride);
  try{
    const res=await fetch((process.env.ML_URL||'http://127.0.0.1:8000')+'/recommend-vehicle',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(inputs),
      signal:AbortSignal.timeout(6000)
    });
    if(!res.ok)throw Error('Vehicle model unavailable');
    s.json({...await res.json(),availability});
  }catch{
    // Return the known driver count even if Python is offline.
    s.json({modelUnavailable:true,availability});
  }
}));
app.post('/api/ml/:task',auth,wrap(async(q,s)=>{
  if(!['fare','demand','support'].includes(q.params.task))return s.sendStatus(404);
  try {
    const inputs={...q.body};
    if(q.params.task!=='support' && inputs.routeId){
      const route=getBookingRoute(inputs.routeId,String(q.user._id));
      inputs.distance=route.distanceKm;inputs.duration=route.durationMinutes;
    }
    delete inputs.routeId;
    const res=await fetch((process.env.ML_URL||'http://127.0.0.1:8000')+'/'+q.params.task,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(inputs),signal:AbortSignal.timeout(20000)});
    const data=await res.json();
    if(!res.ok) return s.status(res.status).json({message:typeof data.detail==='string'?data.detail:Array.isArray(data.detail)?data.detail.map(e=>e.msg).join('; '):'ML prediction failed.'});
    s.json(data);
  }catch(e){
    if(e.status)throw e;
    s.status(503).json({message:'Cannot reach AI/ML server. Start python -m uvicorn main:app --port 8000 in the ml folder, then retry.'});
  }
}));
installPayments(app,{Ride,auth,wrap,update:paymentUpdate,rideView});
installRideNotifications(app,{Ride,RideMessage,RideNotification,User,auth,wrap,io});
installRideChat(app,{Ride,User,RideMessage,ChatReport,auth,wrap,io,verify,withRideLock});
app.use((e,q,s,n)=>{console.error(e.message);s.status(e.status||500).json({message:e.status?e.message:'Request failed; check server configuration'})});server.listen(4000,()=>console.log('API on 4000'));
