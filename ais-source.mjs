export const MAX_AIS_AGE=240000;
export function signalKEndpoint(value){
  let u;
  try{u=new URL(value.trim());}catch{return '';}
  const host=u.hostname.toLowerCase(),loop=host==='localhost'||host==='127.0.0.1'||host==='[::1]';
  const ip=host.split('.');
  const localNet=ip.length===4&&ip.every(p=>/^\d{1,3}$/.test(p)&&Number(p)<256)&&
    (ip[0]==='10'||(ip[0]==='192'&&ip[1]==='168')||(ip[0]==='172'&&Number(ip[1])>=16&&Number(ip[1])<=31));
  if(!((loop&&u.protocol==='http:')||((loop||localNet||host.endsWith('.local'))&&u.protocol==='https:'))||
    u.username||u.password||u.search||u.hash||!['','/'].includes(u.pathname))return '';
  return u.origin+'/signalk/v1/api/vessels/self/navigation/position';
}
export function readOwnAis(data,source,now=Date.now()){
  const entry=data?.$source===source ? data : Object.hasOwn(data?.values||{},source)?data.values[source]:null;
  const {latitude,longitude}=entry?.value||{};
  const timestamp=Date.parse(entry?.timestamp);
  if(!source||![latitude,longitude,timestamp].every(Number.isFinite)||Math.abs(latitude)>90||Math.abs(longitude)>180||
    now-timestamp>=MAX_AIS_AGE||timestamp-now>10000)return null;
  return {point:[latitude,longitude],timestamp};
}
