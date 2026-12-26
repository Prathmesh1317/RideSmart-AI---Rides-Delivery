import {fail} from './bookingRules.js';
import {originalEstimate} from './fareNegotiation.js';
import {canReadChat,chatStatuses,emitChatRefresh} from './rideChat.js';

const validId=id=>typeof id==='string'&&/^[a-f0-9]{24}$/i.test(id);
const supported=user=>['rider','driver','vendor','dispatch'].includes(user.role);
const personId=user=>String(user._id);

// Database-first, idempotent booking notifications; only private account rooms
// receive invalidations. A notification failure never undoes a saved booking.
export function createBookingNotifier({RideNotification,User,io}){
  async function send(ride,recipients,eventKey,title,text){
    try{
      const rideId=String(ride._id);
      for(const recipientId of new Set(recipients.filter(Boolean).map(String))){
        const filter={recipientId,rideId,eventKey};
        const result=await RideNotification.updateOne(filter,{$setOnInsert:{...filter,title,text}},{upsert:true,setDefaultsOnInsert:true});
        if(result.upsertedCount)io.to(recipientId).emit('notifications:refresh');
      }
    }catch(e){console.error('Booking notification could not be saved:',e.message);}
  }
  const parties=ride=>[ride.owner,ride.driver];
  return {
    async created(ride){
      await send(ride,[ride.owner],'created','Booking requested','Your request has been saved. Waiting for driver offers.');
      try{
        const drivers=await User.find({role:'driver',approved:true,online:true}).select('_id').lean();
        await send(ride,drivers.map(d=>d._id),'request','New booking request','A new '+(ride.kind==='parcel'?'delivery':'ride')+' is available in Bookings.');
      }catch(e){console.error('Driver request notification unavailable:',e.message);}
    },
    offer:(ride,driver,amount)=>send(ride,[ride.owner],'offer:'+driver+':'+ride.__v,'New driver offer','A driver has offered ₹'+Number(amount).toFixed(2)+'. Original estimated fare: ₹'+Number(originalEstimate(ride)??ride.fare).toFixed(2)+'. Review your booking.'),
    assigned:ride=>send(ride,parties(ride),'assigned','Driver assigned','Your booking is confirmed. You can now chat with the assigned participant.'),
    started:ride=>send(ride,parties(ride),'started',ride.kind==='parcel'?'Package picked up':'Ride started','Your booking is now in progress.'),
    completed:ride=>send(ride,parties(ride),'completed',ride.kind==='parcel'?'Delivery completed':'Ride completed','The trip is complete. You can review your booking.'),
    cancelled:ride=>send(ride,parties(ride),'cancelled','Booking cancelled','Check the booking for its current payment or refund status.'),
    payment:ride=>['paid','refunded'].includes(ride.payment)?send(ride,parties(ride),'payment:'+ride.payment,ride.payment==='paid'?'Payment confirmed':'Refund recorded','The recorded payment status is '+ride.payment+'.'):Promise.resolve()
  };
}

const messageItem=(m,names)=>({
  id:'message:'+m._id,kind:'message',rideId:m.rideId,title:names.get(m.senderId)||'New ride message',
  text:m.text,createdAt:m.createdAt,readAt:m.readAt||null
});
const bookingItem=n=>({id:'booking:'+n._id,kind:'booking',rideId:n.rideId,eventKey:n.eventKey,title:n.title,text:n.text,createdAt:n.createdAt,readAt:n.readAt||null});

export function installRideNotifications(app,{Ride,RideMessage,RideNotification,User,auth,wrap,io}){
  async function scope(user){
    if(!supported(user))throw fail(403,'Ride notifications are unavailable for this account.');
    const id=personId(user);
    const rides=await Ride.find({[user.role==='driver'?'driver':'owner']:id,status:{$in:chatStatuses}}).select('_id owner driver status').lean();
    const eligible=rides.filter(r=>canReadChat(r,user));
    return {id,eligible,messageFilter:{recipientId:id,rideId:{$in:eligible.map(r=>String(r._id))}},bookingFilter:{recipientId:id}};
  }
  const refreshThreads=(eligible,ids)=>{
    const wanted=new Set(ids.map(String));
    for(const ride of eligible)if(wanted.has(String(ride._id)))emitChatRefresh(io,ride);
  };
  app.get('/api/notifications',auth,wrap(async(q,s)=>{
    const {id,eligible,messageFilter,bookingFilter}=await scope(q.user);
    const limit=Math.max(20,Math.min(200,Number.parseInt(q.query.limit)||40));
    const unreadOnly=q.query.unread==='true';
    const [messages,bookings,messageUnread,bookingUnread,messageTotal,bookingTotal]=await Promise.all([
      RideMessage.find(unreadOnly?{...messageFilter,readAt:null}:messageFilter).sort({createdAt:-1,_id:-1}).limit(limit).lean(),
      RideNotification.find(unreadOnly?{...bookingFilter,readAt:null}:bookingFilter).sort({createdAt:-1,_id:-1}).limit(limit).lean(),
      RideMessage.countDocuments({...messageFilter,readAt:null}),RideNotification.countDocuments({...bookingFilter,readAt:null}),
      RideMessage.countDocuments(messageFilter),RideNotification.countDocuments(bookingFilter)
    ]);
    const people=await User.find({_id:{$in:[...new Set(messages.map(m=>m.senderId))]}}).select('name').lean();
    const names=new Map(people.map(p=>[String(p._id),p.name]));
    // A fetched message preview is delivered, but is not read until opened or
    // explicitly marked read. Only the authenticated recipient can acknowledge.
    const items=[...messages.map(m=>messageItem(m,names)),...bookings.map(bookingItem)].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,limit);
    const shown=new Set(items.map(item=>item.id));
    const undelivered=messages.filter(m=>!m.deliveredAt&&shown.has('message:'+m._id));
    if(undelivered.length){
      const changed=await RideMessage.updateMany({...messageFilter,_id:{$in:undelivered.map(m=>m._id)},deliveredAt:null},{$set:{deliveredAt:new Date()}});
      if(changed.modifiedCount)refreshThreads(eligible,undelivered.map(m=>m.rideId));
    }
    s.json({items,messageUnread,bookingUnread,unread:messageUnread+bookingUnread,total:unreadOnly?messageUnread+bookingUnread:messageTotal+bookingTotal,limit});
  }));
  app.post('/api/notifications/read',auth,wrap(async(q,s)=>{
    const {id,eligible,messageFilter,bookingFilter}=await scope(q.user);
    const now=new Date();
    let messages={...messageFilter,readAt:null,createdAt:{$lte:now}},bookings={...bookingFilter,readAt:null,createdAt:{$lte:now}};
    if(q.body.all!==true){
      const [kind,notificationId,...extra]=typeof q.body.id==='string'?q.body.id.split(':'):[];
      if(!['message','booking'].includes(kind)||!validId(notificationId)||extra.length)throw fail(400,'Invalid notification ID.');
      messages=kind==='message'?{...messages,_id:notificationId}:null;
      bookings=kind==='booking'?{...bookings,_id:notificationId}:null;
    }
    if(messages){
      const rideIds=await RideMessage.distinct('rideId',messages);
      await RideMessage.updateMany({...messages,deliveredAt:null},{$set:{deliveredAt:now}});
      const changed=await RideMessage.updateMany(messages,{$set:{readAt:now}});
      if(changed.modifiedCount)refreshThreads(eligible,rideIds);
    }
    if(bookings)await RideNotification.updateMany(bookings,{$set:{readAt:now}});
    io.to(id).emit('notifications:refresh');
    s.json({ok:true});
  }));
}
