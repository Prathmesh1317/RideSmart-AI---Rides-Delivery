import mongoose from 'mongoose';

export const User=mongoose.model('User',new mongoose.Schema({
  name:String,email:{type:String,unique:true},password:String,
  role:{type:String,enum:['rider','driver','admin','vendor','dispatch']},
  approved:{type:Boolean,default:false},
  // Driver availability is saved in MongoDB, not just in the browser.
  online:{type:Boolean,default:false},
  availabilityUpdatedAt:Date,
  mobile:String,mobileVerification:String,studentVerified:{type:Boolean,default:false},
  serviceLocation:{lat:Number,lng:Number,updatedAt:Date}
}));

const declineSchema=new mongoose.Schema({
  reason:String,reportedAt:Date
},{_id:false});

export const Ride=mongoose.model('Ride',new mongoose.Schema({
  owner:String,driver:String,pickup:String,destination:String,kind:String,
  distance:Number,fare:Number,estimatedFare:Number,requestedFare:Number,status:{type:String,default:'requested'},
  offers:[{driver:String,amount:Number}],
  // One current decline report per driver. A later offer clears that report.
  declineReports:{type:Map,of:declineSchema,default:()=>({})},
  location:{lat:Number,lng:Number},payment:{type:String,default:'unpaid'},
  orderId:String,paymentLinkId:String,paymentLinkStatus:String,rating:Number,feedback:String,recipient:String,phone:String,
  contactPhone:String,phoneVerification:String,smsStatus:String,passengers:Number,
  paymentMethod:String,paymentGatewayMethod:String,discount:Number,discountName:String,amountDue:Number,
  paidAmount:Number,paymentId:String,orderCreationAttemptedAt:Date,refundId:String,refundAmount:Number,refundAttemptedAt:Date,
  cancellationReason:String,cancelledAt:Date,
  trafficLevel:String,routeProvider:String,
  packageDetails:String,vehicle:String,durationMinutes:Number,
  pickupPoint:{lat:Number,lng:Number},destinationPoint:{lat:Number,lng:Number},
  routeCoordinates:[[Number]],pickedUpAt:Date,completedAt:Date
},{timestamps:true}));

// Conversation messages belong to exactly one assigned booking.
const rideMessageSchema=new mongoose.Schema({
  rideId:{type:String,required:true},
  senderId:{type:String,required:true},
  recipientId:{type:String,required:true},
  clientMessageId:String, // Optional stable ID for safe retries.
  text:{type:String,default:'',maxlength:500},
  type:{type:String,enum:['text','pickup','location'],default:'text'},
  point:{lat:Number,lng:Number},
  flagged:{type:Boolean,default:false},
  deliveredAt:Date,readAt:Date,
  translations:{type:Map,of:String,default:()=>({})}
},{timestamps:true});
rideMessageSchema.index({rideId:1,_id:-1});
rideMessageSchema.index({recipientId:1,readAt:1,rideId:1});
rideMessageSchema.index({rideId:1,senderId:1,clientMessageId:1},{unique:true,partialFilterExpression:{clientMessageId:{$type:'string'}}});
export const RideMessage=mongoose.model('RideMessage',rideMessageSchema);

const chatReportSchema=new mongoose.Schema({
  rideId:{type:String,required:true},
  reporterId:{type:String,required:true},
  reportedId:{type:String,required:true},
  reason:{type:String,required:true},
  messageText:String,
  reviewed:{type:Boolean,default:false}
},{timestamps:true});
chatReportSchema.index({rideId:1,reporterId:1},{unique:true});
export const ChatReport=mongoose.model('ChatReport',chatReportSchema);


// Booking updates have their own persistent inbox. Message notifications use
// RideMessage.readAt directly, so message text and unread state aren't copied.
const rideNotificationSchema=new mongoose.Schema({
  recipientId:{type:String,required:true},
  rideId:{type:String,required:true},
  eventKey:{type:String,required:true},
  title:{type:String,required:true},
  text:{type:String,required:true},
  readAt:Date
},{timestamps:true});
rideNotificationSchema.index({recipientId:1,rideId:1,eventKey:1},{unique:true});
rideNotificationSchema.index({recipientId:1,readAt:1,createdAt:-1});
export const RideNotification=mongoose.model('RideNotification',rideNotificationSchema);
