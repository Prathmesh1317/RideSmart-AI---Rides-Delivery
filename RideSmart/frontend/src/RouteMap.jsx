import React,{useEffect,useRef} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const center=[18.5204,73.8567];
const coords=p=>[p.lat,p.lng];
export default function RouteMap({pickup,destination,route,location,onPick,selecting=false}){
  const el=useRef(null),map=useRef(null),layers=useRef(null),driver=useRef(null),click=useRef(onPick);
  click.current=onPick;
  useEffect(()=>{
    const m=L.map(el.current).setView(center,12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom:19
    }).addTo(m);
    layers.current=L.layerGroup().addTo(m);
    m.on('click',e=>click.current?.({lat:e.latlng.lat,lng:e.latlng.lng}));
    map.current=m;
    const resize=new ResizeObserver(()=>m.invalidateSize());resize.observe(el.current);
    return()=>{resize.disconnect();m.remove();map.current=null;driver.current=null;};
  },[]);
  useEffect(()=>{
    const m=map.current,g=layers.current;
    if(!m||!g)return;
    g.clearLayers();
    const points=[];
    if(route?.coordinates?.length>1){
      const line=L.polyline(route.coordinates,{color:'#17645F',weight:6,opacity:.9}).addTo(g);
      points.push(...line.getLatLngs());
    }
    for(const [p,color,label] of [[pickup,'#17645F','Pickup'],[destination,'#FF6845','Destination']]){
      if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lng))continue;
      const point=coords(p);
      L.circleMarker(point,{radius:10,color:'#fff',weight:3,fillColor:color,fillOpacity:1})
        .addTo(g).bindTooltip(label,{permanent:true,direction:'top',offset:[0,-9]});
      points.push(point);
    }
    if(points.length>1)m.fitBounds(L.latLngBounds(points),{padding:[30,30],maxZoom:16});
    else if(points.length===1)m.setView(points[0],15);
  },[pickup?.lat,pickup?.lng,destination?.lat,destination?.lng,route]);
  useEffect(()=>{
    const m=map.current;if(!m)return;
    if(driver.current){driver.current.remove();driver.current=null;}
    if(Number.isFinite(location?.lat)&&Number.isFinite(location?.lng)){
      driver.current=L.circleMarker(coords(location),{radius:9,color:'#fff',weight:3,fillColor:'#3b4c48',fillOpacity:1}).addTo(m)
        .bindTooltip('Driver location',{permanent:false});
      if(!pickup&&!destination)m.setView(coords(location),14);
    }
  },[location?.lat,location?.lng,pickup?.lat,destination?.lat]);
  return <div ref={el} aria-label="Interactive route map" className={'ride-map '+(selecting?'pick-mode':'')}/>;
}

export function activeRideMap(ride){
  if(!ride)return {};
  return {pickup:ride.pickupPoint,destination:ride.destinationPoint,
    route:ride.routeCoordinates?.length?{coordinates:ride.routeCoordinates}:null,location:ride.location};
}
