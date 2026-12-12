/*! @license @zibhelina/etude-widgets (MIT)
MIT License

Copyright (c) 2025 Narek Maloyan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

ISC License

Copyright (c) 2026, Mapbox

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
*/
var Yd=0,uh=1,Zd=2;var js=1,$d=2,qr=3,Ln=0,Ke=1,Se=2,jn=0,fn=1,Pi=2,Xs=3,qs=4,Ba=5;var si=100,Jd=101,Kd=102,Qd=103,tf=104,ef=200,ka=201,nf=202,Ha=203,dh=204,fh=205,rf=206,sf=207,of=208,af=209,lf=210,cf=211,hf=212,uf=213,df=214,ea=0,na=1,ia=2,Pr=3,ra=4,sa=5,oa=6,aa=7,ph=0,ff=1,pf=2,Dn=0,mh=1,gh=2,_h=3,xh=4,bh=5,yh=6,vh=7;var Mh=300,Ii=301,Ki=302,za=303,Va=304,Ys=306,la=1e3,zn=1001,ca=1002,Be=1003,mf=1004;var Zs=1005;var ye=1006,Ga=1007;var yn=1008;var pn=1009,Sh=1010,Eh=1011,Yr=1012,Wa=1013,Fn=1014,On=1015,Nn=1016,ja=1017,Xa=1018,Zr=1020,Th=35902,wh=35899,Ah=1021,Rh=1022,vn=1023,Gn=1026,Li=1027,Ch=1028,qa=1029,Di=1030,Ya=1031;var Za=1033,$s=33776,Js=33777,Ks=33778,Qs=33779,$a=35840,Ja=35841,Ka=35842,Qa=35843,tl=36196,el=37492,nl=37496,il=37488,rl=37489,to=37490,sl=37491,ol=37808,al=37809,ll=37810,cl=37811,hl=37812,ul=37813,dl=37814,fl=37815,pl=37816,ml=37817,gl=37818,_l=37819,xl=37820,bl=37821,yl=36492,vl=36494,Ml=36495,Sl=36283,El=36284,eo=36285,Tl=36286;var bs=2300,ha=2301,Qo=2302,eh=2303,nh=2400,ih=2401,rh=2402;var gf=3200;var Ph=0,_f=1,oi="",we="srgb",ys="srgb-linear",vs="linear",te="srgb";var De=7680,Qi=7681;var Ih=514;var tr=517;var er=519,xf=512,bf=513,yf=514,wl=515,vf=516,Mf=517,Al=518,Sf=519,Lh=35044;var Dh="300 es",Pn=2e3,Ms=2001;function Cg(i){for(let t=i.length-1;t>=0;--t)if(i[t]>=65535)return!0;return!1}function Pg(i){return ArrayBuffer.isView(i)&&!(i instanceof DataView)}function Ir(i){return document.createElementNS("http://www.w3.org/1999/xhtml",i)}function Ef(){let i=Ir("canvas");return i.style.display="block",i}var pd={},Lr=null;function Ss(...i){let t="THREE."+i.shift();Lr?Lr("log",t,...i):console.log(t,...i)}function Tf(i){let t=i[0];if(typeof t=="string"&&t.startsWith("TSL:")){let e=i[1];e&&e.isStackTrace?i[0]+=" "+e.getLocation():i[1]='Stack trace not available. Enable "THREE.Node.captureStackTrace" to capture stack traces.'}return i}function Ct(...i){i=Tf(i);let t="THREE."+i.shift();if(Lr)Lr("warn",t,...i);else{let e=i[0];e&&e.isStackTrace?console.warn(e.getError(t)):console.warn(t,...i)}}function It(...i){i=Tf(i);let t="THREE."+i.shift();if(Lr)Lr("error",t,...i);else{let e=i[0];e&&e.isStackTrace?console.error(e.getError(t)):console.error(t,...i)}}function Xi(...i){let t=i.join(" ");t in pd||(pd[t]=!0,Ct(...i))}function wf(i,t,e){return new Promise(function(n,r){function s(){switch(i.clientWaitSync(t,i.SYNC_FLUSH_COMMANDS_BIT,0)){case i.WAIT_FAILED:r();break;case i.TIMEOUT_EXPIRED:setTimeout(s,e);break;default:n()}}setTimeout(s,e)})}var Af={[ea]:na,[ia]:oa,[ra]:aa,[Pr]:sa,[na]:ea,[oa]:ia,[aa]:ra,[sa]:Pr},Wn=class{addEventListener(t,e){this._listeners===void 0&&(this._listeners={});let n=this._listeners;n[t]===void 0&&(n[t]=[]),n[t].indexOf(e)===-1&&n[t].push(e)}hasEventListener(t,e){let n=this._listeners;return n===void 0?!1:n[t]!==void 0&&n[t].indexOf(e)!==-1}removeEventListener(t,e){let n=this._listeners;if(n===void 0)return;let r=n[t];if(r!==void 0){let s=r.indexOf(e);s!==-1&&r.splice(s,1)}}dispatchEvent(t){let e=this._listeners;if(e===void 0)return;let n=e[t.type];if(n!==void 0){t.target=this;let r=n.slice(0);for(let s=0,o=r.length;s<o;s++)r[s].call(this,t);t.target=null}}},je=["00","01","02","03","04","05","06","07","08","09","0a","0b","0c","0d","0e","0f","10","11","12","13","14","15","16","17","18","19","1a","1b","1c","1d","1e","1f","20","21","22","23","24","25","26","27","28","29","2a","2b","2c","2d","2e","2f","30","31","32","33","34","35","36","37","38","39","3a","3b","3c","3d","3e","3f","40","41","42","43","44","45","46","47","48","49","4a","4b","4c","4d","4e","4f","50","51","52","53","54","55","56","57","58","59","5a","5b","5c","5d","5e","5f","60","61","62","63","64","65","66","67","68","69","6a","6b","6c","6d","6e","6f","70","71","72","73","74","75","76","77","78","79","7a","7b","7c","7d","7e","7f","80","81","82","83","84","85","86","87","88","89","8a","8b","8c","8d","8e","8f","90","91","92","93","94","95","96","97","98","99","9a","9b","9c","9d","9e","9f","a0","a1","a2","a3","a4","a5","a6","a7","a8","a9","aa","ab","ac","ad","ae","af","b0","b1","b2","b3","b4","b5","b6","b7","b8","b9","ba","bb","bc","bd","be","bf","c0","c1","c2","c3","c4","c5","c6","c7","c8","c9","ca","cb","cc","cd","ce","cf","d0","d1","d2","d3","d4","d5","d6","d7","d8","d9","da","db","dc","dd","de","df","e0","e1","e2","e3","e4","e5","e6","e7","e8","e9","ea","eb","ec","ed","ee","ef","f0","f1","f2","f3","f4","f5","f6","f7","f8","f9","fa","fb","fc","fd","fe","ff"],md=1234567,ms=Math.PI/180,Dr=180/Math.PI;function Vn(){let i=Math.random()*4294967295|0,t=Math.random()*4294967295|0,e=Math.random()*4294967295|0,n=Math.random()*4294967295|0;return(je[i&255]+je[i>>8&255]+je[i>>16&255]+je[i>>24&255]+"-"+je[t&255]+je[t>>8&255]+"-"+je[t>>16&15|64]+je[t>>24&255]+"-"+je[e&63|128]+je[e>>8&255]+"-"+je[e>>16&255]+je[e>>24&255]+je[n&255]+je[n>>8&255]+je[n>>16&255]+je[n>>24&255]).toLowerCase()}function Nt(i,t,e){return Math.max(t,Math.min(e,i))}function Fh(i,t){return(i%t+t)%t}function Ig(i,t,e,n,r){return n+(i-t)*(r-n)/(e-t)}function Lg(i,t,e){return i!==t?(e-i)/(t-i):0}function gs(i,t,e){return(1-e)*i+e*t}function Dg(i,t,e,n){return gs(i,t,1-Math.exp(-e*n))}function Fg(i,t=1){return t-Math.abs(Fh(i,t*2)-t)}function Og(i,t,e){return i<=t?0:i>=e?1:(i=(i-t)/(e-t),i*i*(3-2*i))}function Ng(i,t,e){return i<=t?0:i>=e?1:(i=(i-t)/(e-t),i*i*i*(i*(i*6-15)+10))}function Ug(i,t){return i+Math.floor(Math.random()*(t-i+1))}function Bg(i,t){return i+Math.random()*(t-i)}function kg(i){return i*(.5-Math.random())}function Hg(i){i!==void 0&&(md=i);let t=md+=1831565813;return t=Math.imul(t^t>>>15,t|1),t^=t+Math.imul(t^t>>>7,t|61),((t^t>>>14)>>>0)/4294967296}function zg(i){return i*ms}function Vg(i){return i*Dr}function Gg(i){return i>0&&Number.isInteger(i)&&2**Math.round(Math.log2(i))===i}function Wg(i){return Math.pow(2,Math.ceil(Math.log(i)/Math.LN2))}function jg(i){return Math.pow(2,Math.floor(Math.log(i)/Math.LN2))}function Xg(i,t,e,n,r){let s=Math.cos,o=Math.sin,a=s(e/2),l=o(e/2),c=s((t+n)/2),h=o((t+n)/2),d=s((t-n)/2),u=o((t-n)/2),f=s((n-t)/2),p=o((n-t)/2);switch(r){case"XYX":i.set(a*h,l*d,l*u,a*c);break;case"YZY":i.set(l*u,a*h,l*d,a*c);break;case"ZXZ":i.set(l*d,l*u,a*h,a*c);break;case"XZX":i.set(a*h,l*p,l*f,a*c);break;case"YXY":i.set(l*f,a*h,l*p,a*c);break;case"ZYZ":i.set(l*p,l*f,a*h,a*c);break;default:Ct("MathUtils: .setQuaternionFromProperEuler() encountered an unknown order: "+r)}}function Cn(i,t){switch(t.constructor){case Float32Array:return i;case Uint32Array:return i/4294967295;case Uint16Array:return i/65535;case Uint8Array:case Uint8ClampedArray:return i/255;case Int32Array:return Math.max(i/2147483647,-1);case Int16Array:return Math.max(i/32767,-1);case Int8Array:return Math.max(i/127,-1);default:throw new Error("THREE.MathUtils: Invalid component type.")}}function ne(i,t){switch(t.constructor){case Float32Array:return i;case Uint32Array:return Math.round(i*4294967295);case Uint16Array:return Math.round(i*65535);case Uint8Array:case Uint8ClampedArray:return Math.round(i*255);case Int32Array:return Math.round(i*2147483647);case Int16Array:return Math.round(i*32767);case Int8Array:return Math.round(i*127);default:throw new Error("THREE.MathUtils: Invalid component type.")}}var Oh={DEG2RAD:ms,RAD2DEG:Dr,generateUUID:Vn,clamp:Nt,euclideanModulo:Fh,mapLinear:Ig,inverseLerp:Lg,lerp:gs,damp:Dg,pingpong:Fg,smoothstep:Og,smootherstep:Ng,randInt:Ug,randFloat:Bg,randFloatSpread:kg,seededRandom:Hg,degToRad:zg,radToDeg:Vg,isPowerOfTwo:Gg,ceilPowerOfTwo:Wg,floorPowerOfTwo:jg,setQuaternionFromProperEuler:Xg,normalize:ne,denormalize:Cn},xt=class i{static{i.prototype.isVector2=!0}constructor(t=0,e=0){this.x=t,this.y=e}get width(){return this.x}set width(t){this.x=t}get height(){return this.y}set height(t){this.y=t}set(t,e){return this.x=t,this.y=e,this}setScalar(t){return this.x=t,this.y=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;default:throw new Error("THREE.Vector2: index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;default:throw new Error("THREE.Vector2: index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y)}copy(t){return this.x=t.x,this.y=t.y,this}add(t){return this.x+=t.x,this.y+=t.y,this}addScalar(t){return this.x+=t,this.y+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this}subScalar(t){return this.x-=t,this.y-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this}multiply(t){return this.x*=t.x,this.y*=t.y,this}multiplyScalar(t){return this.x*=t,this.y*=t,this}divide(t){return this.x/=t.x,this.y/=t.y,this}divideScalar(t){return this.multiplyScalar(1/t)}applyMatrix3(t){let e=this.x,n=this.y,r=t.elements;return this.x=r[0]*e+r[3]*n+r[6],this.y=r[1]*e+r[4]*n+r[7],this}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this}clamp(t,e){return this.x=Nt(this.x,t.x,e.x),this.y=Nt(this.y,t.y,e.y),this}clampScalar(t,e){return this.x=Nt(this.x,t,e),this.y=Nt(this.y,t,e),this}clampLength(t,e){let n=this.length();return this.divideScalar(n||1).multiplyScalar(Nt(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this}negate(){return this.x=-this.x,this.y=-this.y,this}dot(t){return this.x*t.x+this.y*t.y}cross(t){return this.x*t.y-this.y*t.x}lengthSq(){return this.x*this.x+this.y*this.y}length(){return Math.sqrt(this.x*this.x+this.y*this.y)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)}normalize(){return this.divideScalar(this.length()||1)}angle(){return Math.atan2(-this.y,-this.x)+Math.PI}angleTo(t){let e=Math.sqrt(this.lengthSq()*t.lengthSq());if(e===0)return Math.PI/2;let n=this.dot(t)/e;return Math.acos(Nt(n,-1,1))}distanceTo(t){return Math.sqrt(this.distanceToSquared(t))}distanceToSquared(t){let e=this.x-t.x,n=this.y-t.y;return e*e+n*n}manhattanDistanceTo(t){return Math.abs(this.x-t.x)+Math.abs(this.y-t.y)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this}equals(t){return t.x===this.x&&t.y===this.y}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this}rotateAround(t,e){let n=Math.cos(e),r=Math.sin(e),s=this.x-t.x,o=this.y-t.y;return this.x=s*n-o*r+t.x,this.y=s*r+o*n+t.y,this}random(){return this.x=Math.random(),this.y=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y}},Gt=class{constructor(t=0,e=0,n=0,r=1){this.isQuaternion=!0,this._x=t,this._y=e,this._z=n,this._w=r}static slerpFlat(t,e,n,r,s,o,a){let l=n[r+0],c=n[r+1],h=n[r+2],d=n[r+3],u=s[o+0],f=s[o+1],p=s[o+2],_=s[o+3];if(d!==_||l!==u||c!==f||h!==p){let g=l*u+c*f+h*p+d*_;g<0&&(u=-u,f=-f,p=-p,_=-_,g=-g);let m=1-a;if(g<.9995){let M=Math.acos(g),S=Math.sin(M);m=Math.sin(m*M)/S,a=Math.sin(a*M)/S,l=l*m+u*a,c=c*m+f*a,h=h*m+p*a,d=d*m+_*a}else{l=l*m+u*a,c=c*m+f*a,h=h*m+p*a,d=d*m+_*a;let M=1/Math.sqrt(l*l+c*c+h*h+d*d);l*=M,c*=M,h*=M,d*=M}}t[e]=l,t[e+1]=c,t[e+2]=h,t[e+3]=d}static multiplyQuaternionsFlat(t,e,n,r,s,o){let a=n[r],l=n[r+1],c=n[r+2],h=n[r+3],d=s[o],u=s[o+1],f=s[o+2],p=s[o+3];return t[e]=a*p+h*d+l*f-c*u,t[e+1]=l*p+h*u+c*d-a*f,t[e+2]=c*p+h*f+a*u-l*d,t[e+3]=h*p-a*d-l*u-c*f,t}get x(){return this._x}set x(t){this._x=t,this._onChangeCallback()}get y(){return this._y}set y(t){this._y=t,this._onChangeCallback()}get z(){return this._z}set z(t){this._z=t,this._onChangeCallback()}get w(){return this._w}set w(t){this._w=t,this._onChangeCallback()}set(t,e,n,r){return this._x=t,this._y=e,this._z=n,this._w=r,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._w)}copy(t){return this._x=t.x,this._y=t.y,this._z=t.z,this._w=t.w,this._onChangeCallback(),this}setFromEuler(t,e=!0){let n=t._x,r=t._y,s=t._z,o=t._order,a=Math.cos,l=Math.sin,c=a(n/2),h=a(r/2),d=a(s/2),u=l(n/2),f=l(r/2),p=l(s/2);switch(o){case"XYZ":this._x=u*h*d+c*f*p,this._y=c*f*d-u*h*p,this._z=c*h*p+u*f*d,this._w=c*h*d-u*f*p;break;case"YXZ":this._x=u*h*d+c*f*p,this._y=c*f*d-u*h*p,this._z=c*h*p-u*f*d,this._w=c*h*d+u*f*p;break;case"ZXY":this._x=u*h*d-c*f*p,this._y=c*f*d+u*h*p,this._z=c*h*p+u*f*d,this._w=c*h*d-u*f*p;break;case"ZYX":this._x=u*h*d-c*f*p,this._y=c*f*d+u*h*p,this._z=c*h*p-u*f*d,this._w=c*h*d+u*f*p;break;case"YZX":this._x=u*h*d+c*f*p,this._y=c*f*d+u*h*p,this._z=c*h*p-u*f*d,this._w=c*h*d-u*f*p;break;case"XZY":this._x=u*h*d-c*f*p,this._y=c*f*d-u*h*p,this._z=c*h*p+u*f*d,this._w=c*h*d+u*f*p;break;default:Ct("Quaternion: .setFromEuler() encountered an unknown order: "+o)}return e===!0&&this._onChangeCallback(),this}setFromAxisAngle(t,e){let n=e/2,r=Math.sin(n);return this._x=t.x*r,this._y=t.y*r,this._z=t.z*r,this._w=Math.cos(n),this._onChangeCallback(),this}setFromRotationMatrix(t){let e=t.elements,n=e[0],r=e[4],s=e[8],o=e[1],a=e[5],l=e[9],c=e[2],h=e[6],d=e[10],u=n+a+d;if(u>0){let f=.5/Math.sqrt(u+1);this._w=.25/f,this._x=(h-l)*f,this._y=(s-c)*f,this._z=(o-r)*f}else if(n>a&&n>d){let f=2*Math.sqrt(1+n-a-d);this._w=(h-l)/f,this._x=.25*f,this._y=(r+o)/f,this._z=(s+c)/f}else if(a>d){let f=2*Math.sqrt(1+a-n-d);this._w=(s-c)/f,this._x=(r+o)/f,this._y=.25*f,this._z=(l+h)/f}else{let f=2*Math.sqrt(1+d-n-a);this._w=(o-r)/f,this._x=(s+c)/f,this._y=(l+h)/f,this._z=.25*f}return this._onChangeCallback(),this}setFromUnitVectors(t,e){let n=t.dot(e)+1;return n<1e-8?(n=0,Math.abs(t.x)>Math.abs(t.z)?(this._x=-t.y,this._y=t.x,this._z=0,this._w=n):(this._x=0,this._y=-t.z,this._z=t.y,this._w=n)):(this._x=t.y*e.z-t.z*e.y,this._y=t.z*e.x-t.x*e.z,this._z=t.x*e.y-t.y*e.x,this._w=n),this.normalize()}angleTo(t){return 2*Math.acos(Math.abs(Nt(this.dot(t),-1,1)))}rotateTowards(t,e){let n=this.angleTo(t);if(n===0)return this;let r=Math.min(1,e/n);return this.slerp(t,r),this}identity(){return this.set(0,0,0,1)}invert(){return this.conjugate()}conjugate(){return this._x*=-1,this._y*=-1,this._z*=-1,this._onChangeCallback(),this}dot(t){return this._x*t._x+this._y*t._y+this._z*t._z+this._w*t._w}lengthSq(){return this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w}length(){return Math.sqrt(this._x*this._x+this._y*this._y+this._z*this._z+this._w*this._w)}normalize(){let t=this.length();return t===0?(this._x=0,this._y=0,this._z=0,this._w=1):(t=1/t,this._x=this._x*t,this._y=this._y*t,this._z=this._z*t,this._w=this._w*t),this._onChangeCallback(),this}multiply(t){return this.multiplyQuaternions(this,t)}premultiply(t){return this.multiplyQuaternions(t,this)}multiplyQuaternions(t,e){let n=t._x,r=t._y,s=t._z,o=t._w,a=e._x,l=e._y,c=e._z,h=e._w;return this._x=n*h+o*a+r*c-s*l,this._y=r*h+o*l+s*a-n*c,this._z=s*h+o*c+n*l-r*a,this._w=o*h-n*a-r*l-s*c,this._onChangeCallback(),this}slerp(t,e){let n=t._x,r=t._y,s=t._z,o=t._w,a=this.dot(t);a<0&&(n=-n,r=-r,s=-s,o=-o,a=-a);let l=1-e;if(a<.9995){let c=Math.acos(a),h=Math.sin(c);l=Math.sin(l*c)/h,e=Math.sin(e*c)/h,this._x=this._x*l+n*e,this._y=this._y*l+r*e,this._z=this._z*l+s*e,this._w=this._w*l+o*e,this._onChangeCallback()}else this._x=this._x*l+n*e,this._y=this._y*l+r*e,this._z=this._z*l+s*e,this._w=this._w*l+o*e,this.normalize();return this}slerpQuaternions(t,e,n){return this.copy(t).slerp(e,n)}random(){let t=2*Math.PI*Math.random(),e=2*Math.PI*Math.random(),n=Math.random(),r=Math.sqrt(1-n),s=Math.sqrt(n);return this.set(r*Math.sin(t),r*Math.cos(t),s*Math.sin(e),s*Math.cos(e))}equals(t){return t._x===this._x&&t._y===this._y&&t._z===this._z&&t._w===this._w}fromArray(t,e=0){return this._x=t[e],this._y=t[e+1],this._z=t[e+2],this._w=t[e+3],this._onChangeCallback(),this}toArray(t=[],e=0){return t[e]=this._x,t[e+1]=this._y,t[e+2]=this._z,t[e+3]=this._w,t}fromBufferAttribute(t,e){return this._x=t.getX(e),this._y=t.getY(e),this._z=t.getZ(e),this._w=t.getW(e),this._onChangeCallback(),this}toJSON(){return this.toArray()}_onChange(t){return this._onChangeCallback=t,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._w}},w=class i{static{i.prototype.isVector3=!0}constructor(t=0,e=0,n=0){this.x=t,this.y=e,this.z=n}set(t,e,n){return n===void 0&&(n=this.z),this.x=t,this.y=e,this.z=n,this}setScalar(t){return this.x=t,this.y=t,this.z=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setZ(t){return this.z=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;case 2:this.z=e;break;default:throw new Error("THREE.Vector3: index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;case 2:return this.z;default:throw new Error("THREE.Vector3: index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y,this.z)}copy(t){return this.x=t.x,this.y=t.y,this.z=t.z,this}add(t){return this.x+=t.x,this.y+=t.y,this.z+=t.z,this}addScalar(t){return this.x+=t,this.y+=t,this.z+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this.z=t.z+e.z,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this.z+=t.z*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this.z-=t.z,this}subScalar(t){return this.x-=t,this.y-=t,this.z-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this.z=t.z-e.z,this}multiply(t){return this.x*=t.x,this.y*=t.y,this.z*=t.z,this}multiplyScalar(t){return this.x*=t,this.y*=t,this.z*=t,this}multiplyVectors(t,e){return this.x=t.x*e.x,this.y=t.y*e.y,this.z=t.z*e.z,this}applyEuler(t){return this.applyQuaternion(gd.setFromEuler(t))}applyAxisAngle(t,e){return this.applyQuaternion(gd.setFromAxisAngle(t,e))}applyMatrix3(t){let e=this.x,n=this.y,r=this.z,s=t.elements;return this.x=s[0]*e+s[3]*n+s[6]*r,this.y=s[1]*e+s[4]*n+s[7]*r,this.z=s[2]*e+s[5]*n+s[8]*r,this}applyNormalMatrix(t){return this.applyMatrix3(t).normalize()}applyMatrix4(t){let e=this.x,n=this.y,r=this.z,s=t.elements,o=1/(s[3]*e+s[7]*n+s[11]*r+s[15]);return this.x=(s[0]*e+s[4]*n+s[8]*r+s[12])*o,this.y=(s[1]*e+s[5]*n+s[9]*r+s[13])*o,this.z=(s[2]*e+s[6]*n+s[10]*r+s[14])*o,this}applyQuaternion(t){let e=this.x,n=this.y,r=this.z,s=t.x,o=t.y,a=t.z,l=t.w,c=2*(o*r-a*n),h=2*(a*e-s*r),d=2*(s*n-o*e);return this.x=e+l*c+o*d-a*h,this.y=n+l*h+a*c-s*d,this.z=r+l*d+s*h-o*c,this}project(t){return this.applyMatrix4(t.matrixWorldInverse).applyMatrix4(t.projectionMatrix)}unproject(t){return this.applyMatrix4(t.projectionMatrixInverse).applyMatrix4(t.matrixWorld)}transformDirection(t){let e=this.x,n=this.y,r=this.z,s=t.elements;return this.x=s[0]*e+s[4]*n+s[8]*r,this.y=s[1]*e+s[5]*n+s[9]*r,this.z=s[2]*e+s[6]*n+s[10]*r,this.normalize()}divide(t){return this.x/=t.x,this.y/=t.y,this.z/=t.z,this}divideScalar(t){return this.multiplyScalar(1/t)}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this.z=Math.min(this.z,t.z),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this.z=Math.max(this.z,t.z),this}clamp(t,e){return this.x=Nt(this.x,t.x,e.x),this.y=Nt(this.y,t.y,e.y),this.z=Nt(this.z,t.z,e.z),this}clampScalar(t,e){return this.x=Nt(this.x,t,e),this.y=Nt(this.y,t,e),this.z=Nt(this.z,t,e),this}clampLength(t,e){let n=this.length();return this.divideScalar(n||1).multiplyScalar(Nt(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this}dot(t){return this.x*t.x+this.y*t.y+this.z*t.z}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)}normalize(){return this.divideScalar(this.length()||1)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this.z+=(t.z-this.z)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this.z=t.z+(e.z-t.z)*n,this}cross(t){return this.crossVectors(this,t)}crossVectors(t,e){let n=t.x,r=t.y,s=t.z,o=e.x,a=e.y,l=e.z;return this.x=r*l-s*a,this.y=s*o-n*l,this.z=n*a-r*o,this}projectOnVector(t){let e=t.lengthSq();if(e===0)return this.set(0,0,0);let n=t.dot(this)/e;return this.copy(t).multiplyScalar(n)}projectOnPlane(t){return Pc.copy(this).projectOnVector(t),this.sub(Pc)}reflect(t){return this.sub(Pc.copy(t).multiplyScalar(2*this.dot(t)))}angleTo(t){let e=Math.sqrt(this.lengthSq()*t.lengthSq());if(e===0)return Math.PI/2;let n=this.dot(t)/e;return Math.acos(Nt(n,-1,1))}distanceTo(t){return Math.sqrt(this.distanceToSquared(t))}distanceToSquared(t){let e=this.x-t.x,n=this.y-t.y,r=this.z-t.z;return e*e+n*n+r*r}manhattanDistanceTo(t){return Math.abs(this.x-t.x)+Math.abs(this.y-t.y)+Math.abs(this.z-t.z)}setFromSpherical(t){return this.setFromSphericalCoords(t.radius,t.phi,t.theta)}setFromSphericalCoords(t,e,n){let r=Math.sin(e)*t;return this.x=r*Math.sin(n),this.y=Math.cos(e)*t,this.z=r*Math.cos(n),this}setFromCylindrical(t){return this.setFromCylindricalCoords(t.radius,t.theta,t.y)}setFromCylindricalCoords(t,e,n){return this.x=t*Math.sin(e),this.y=n,this.z=t*Math.cos(e),this}setFromMatrixPosition(t){let e=t.elements;return this.x=e[12],this.y=e[13],this.z=e[14],this}setFromMatrixScale(t){let e=this.setFromMatrixColumn(t,0).length(),n=this.setFromMatrixColumn(t,1).length(),r=this.setFromMatrixColumn(t,2).length();return this.x=e,this.y=n,this.z=r,this}setFromMatrixColumn(t,e){return this.fromArray(t.elements,e*4)}setFromMatrix3Column(t,e){return this.fromArray(t.elements,e*3)}setFromEuler(t){return this.x=t._x,this.y=t._y,this.z=t._z,this}setFromColor(t){return this.x=t.r,this.y=t.g,this.z=t.b,this}equals(t){return t.x===this.x&&t.y===this.y&&t.z===this.z}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this.z=t[e+2],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t[e+2]=this.z,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this.z=t.getZ(e),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this}randomDirection(){let t=Math.random()*Math.PI*2,e=Math.random()*2-1,n=Math.sqrt(1-e*e);return this.x=n*Math.cos(t),this.y=e,this.z=n*Math.sin(t),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z}},Pc=new w,gd=new Gt,Ft=class i{static{i.prototype.isMatrix3=!0}constructor(t,e,n,r,s,o,a,l,c){this.elements=[1,0,0,0,1,0,0,0,1],t!==void 0&&this.set(t,e,n,r,s,o,a,l,c)}set(t,e,n,r,s,o,a,l,c){let h=this.elements;return h[0]=t,h[1]=r,h[2]=a,h[3]=e,h[4]=s,h[5]=l,h[6]=n,h[7]=o,h[8]=c,this}identity(){return this.set(1,0,0,0,1,0,0,0,1),this}copy(t){let e=this.elements,n=t.elements;return e[0]=n[0],e[1]=n[1],e[2]=n[2],e[3]=n[3],e[4]=n[4],e[5]=n[5],e[6]=n[6],e[7]=n[7],e[8]=n[8],this}extractBasis(t,e,n){return t.setFromMatrix3Column(this,0),e.setFromMatrix3Column(this,1),n.setFromMatrix3Column(this,2),this}setFromMatrix4(t){let e=t.elements;return this.set(e[0],e[4],e[8],e[1],e[5],e[9],e[2],e[6],e[10]),this}multiply(t){return this.multiplyMatrices(this,t)}premultiply(t){return this.multiplyMatrices(t,this)}multiplyMatrices(t,e){let n=t.elements,r=e.elements,s=this.elements,o=n[0],a=n[3],l=n[6],c=n[1],h=n[4],d=n[7],u=n[2],f=n[5],p=n[8],_=r[0],g=r[3],m=r[6],M=r[1],S=r[4],b=r[7],E=r[2],T=r[5],C=r[8];return s[0]=o*_+a*M+l*E,s[3]=o*g+a*S+l*T,s[6]=o*m+a*b+l*C,s[1]=c*_+h*M+d*E,s[4]=c*g+h*S+d*T,s[7]=c*m+h*b+d*C,s[2]=u*_+f*M+p*E,s[5]=u*g+f*S+p*T,s[8]=u*m+f*b+p*C,this}multiplyScalar(t){let e=this.elements;return e[0]*=t,e[3]*=t,e[6]*=t,e[1]*=t,e[4]*=t,e[7]*=t,e[2]*=t,e[5]*=t,e[8]*=t,this}determinant(){let t=this.elements,e=t[0],n=t[1],r=t[2],s=t[3],o=t[4],a=t[5],l=t[6],c=t[7],h=t[8];return e*o*h-e*a*c-n*s*h+n*a*l+r*s*c-r*o*l}invert(){let t=this.elements,e=t[0],n=t[1],r=t[2],s=t[3],o=t[4],a=t[5],l=t[6],c=t[7],h=t[8],d=h*o-a*c,u=a*l-h*s,f=c*s-o*l,p=e*d+n*u+r*f;if(p===0)return this.set(0,0,0,0,0,0,0,0,0);let _=1/p;return t[0]=d*_,t[1]=(r*c-h*n)*_,t[2]=(a*n-r*o)*_,t[3]=u*_,t[4]=(h*e-r*l)*_,t[5]=(r*s-a*e)*_,t[6]=f*_,t[7]=(n*l-c*e)*_,t[8]=(o*e-n*s)*_,this}transpose(){let t,e=this.elements;return t=e[1],e[1]=e[3],e[3]=t,t=e[2],e[2]=e[6],e[6]=t,t=e[5],e[5]=e[7],e[7]=t,this}getNormalMatrix(t){return this.setFromMatrix4(t).invert().transpose()}transposeIntoArray(t){let e=this.elements;return t[0]=e[0],t[1]=e[3],t[2]=e[6],t[3]=e[1],t[4]=e[4],t[5]=e[7],t[6]=e[2],t[7]=e[5],t[8]=e[8],this}setUvTransform(t,e,n,r,s,o,a){let l=Math.cos(s),c=Math.sin(s);return this.set(n*l,n*c,-n*(l*o+c*a)+o+t,-r*c,r*l,-r*(-c*o+l*a)+a+e,0,0,1),this}scale(t,e){return Xi("Matrix3: .scale() is deprecated. Use .makeScale() instead."),this.premultiply(Ic.makeScale(t,e)),this}rotate(t){return Xi("Matrix3: .rotate() is deprecated. Use .makeRotation() instead."),this.premultiply(Ic.makeRotation(-t)),this}translate(t,e){return Xi("Matrix3: .translate() is deprecated. Use .makeTranslation() instead."),this.premultiply(Ic.makeTranslation(t,e)),this}makeTranslation(t,e){return t.isVector2?this.set(1,0,t.x,0,1,t.y,0,0,1):this.set(1,0,t,0,1,e,0,0,1),this}makeRotation(t){let e=Math.cos(t),n=Math.sin(t);return this.set(e,-n,0,n,e,0,0,0,1),this}makeScale(t,e){return this.set(t,0,0,0,e,0,0,0,1),this}equals(t){let e=this.elements,n=t.elements;for(let r=0;r<9;r++)if(e[r]!==n[r])return!1;return!0}fromArray(t,e=0){for(let n=0;n<9;n++)this.elements[n]=t[n+e];return this}toArray(t=[],e=0){let n=this.elements;return t[e]=n[0],t[e+1]=n[1],t[e+2]=n[2],t[e+3]=n[3],t[e+4]=n[4],t[e+5]=n[5],t[e+6]=n[6],t[e+7]=n[7],t[e+8]=n[8],t}clone(){return new this.constructor().fromArray(this.elements)}},Ic=new Ft,_d=new Ft().set(.4123908,.3575843,.1804808,.212639,.7151687,.0721923,.0193308,.1191948,.9505322),xd=new Ft().set(3.2409699,-1.5373832,-.4986108,-.9692436,1.8759675,.0415551,.0556301,-.203977,1.0569715);function qg(){let i={enabled:!0,workingColorSpace:ys,spaces:{},convert:function(r,s,o){return this.enabled===!1||s===o||!s||!o||(this.spaces[s].transfer===te&&(r.r=ii(r.r),r.g=ii(r.g),r.b=ii(r.b)),this.spaces[s].primaries!==this.spaces[o].primaries&&(r.applyMatrix3(this.spaces[s].toXYZ),r.applyMatrix3(this.spaces[o].fromXYZ)),this.spaces[o].transfer===te&&(r.r=Rr(r.r),r.g=Rr(r.g),r.b=Rr(r.b))),r},workingToColorSpace:function(r,s){return this.convert(r,this.workingColorSpace,s)},colorSpaceToWorking:function(r,s){return this.convert(r,s,this.workingColorSpace)},getPrimaries:function(r){return this.spaces[r].primaries},getTransfer:function(r){return r===oi?vs:this.spaces[r].transfer},getToneMappingMode:function(r){return this.spaces[r].outputColorSpaceConfig.toneMappingMode||"standard"},getLuminanceCoefficients:function(r,s=this.workingColorSpace){return r.fromArray(this.spaces[s].luminanceCoefficients)},define:function(r){Object.assign(this.spaces,r)},_getMatrix:function(r,s,o){return r.copy(this.spaces[s].toXYZ).multiply(this.spaces[o].fromXYZ)},_getDrawingBufferColorSpace:function(r){return this.spaces[r].outputColorSpaceConfig.drawingBufferColorSpace},_getUnpackColorSpace:function(r=this.workingColorSpace){return this.spaces[r].workingColorSpaceConfig.unpackColorSpace},fromWorkingColorSpace:function(r,s){return Xi("ColorManagement: .fromWorkingColorSpace() has been renamed to .workingToColorSpace()."),i.workingToColorSpace(r,s)},toWorkingColorSpace:function(r,s){return Xi("ColorManagement: .toWorkingColorSpace() has been renamed to .colorSpaceToWorking()."),i.colorSpaceToWorking(r,s)}},t=[.64,.33,.3,.6,.15,.06],e=[.2126,.7152,.0722],n=[.3127,.329];return i.define({[ys]:{primaries:t,whitePoint:n,transfer:vs,toXYZ:_d,fromXYZ:xd,luminanceCoefficients:e,workingColorSpaceConfig:{unpackColorSpace:we},outputColorSpaceConfig:{drawingBufferColorSpace:we}},[we]:{primaries:t,whitePoint:n,transfer:te,toXYZ:_d,fromXYZ:xd,luminanceCoefficients:e,outputColorSpaceConfig:{drawingBufferColorSpace:we}}}),i}var Xt=qg();function ii(i){return i<.04045?i*.0773993808:Math.pow(i*.9478672986+.0521327014,2.4)}function Rr(i){return i<.0031308?i*12.92:1.055*Math.pow(i,.41666)-.055}var dr,ua=class{static getDataURL(t,e="image/png"){if(/^data:/i.test(t.src)||typeof HTMLCanvasElement>"u")return t.src;let n;if(t instanceof HTMLCanvasElement)n=t;else{dr===void 0&&(dr=Ir("canvas")),dr.width=t.width,dr.height=t.height;let r=dr.getContext("2d");t instanceof ImageData?r.putImageData(t,0,0):r.drawImage(t,0,0,t.width,t.height),n=dr}return n.toDataURL(e)}static sRGBToLinear(t){if(typeof HTMLImageElement<"u"&&t instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&t instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&t instanceof ImageBitmap){let e=Ir("canvas");e.width=t.width,e.height=t.height;let n=e.getContext("2d");n.drawImage(t,0,0,t.width,t.height);let r=n.getImageData(0,0,t.width,t.height),s=r.data;for(let o=0;o<s.length;o++)s[o]=ii(s[o]/255)*255;return n.putImageData(r,0,0),e}else if(t.data){let e=t.data.slice(0);for(let n=0;n<e.length;n++)e instanceof Uint8Array||e instanceof Uint8ClampedArray?e[n]=Math.floor(ii(e[n]/255)*255):e[n]=ii(e[n]);return{data:e,width:t.width,height:t.height}}else return Ct("ImageUtils.sRGBToLinear(): Unsupported image type. No color space conversion applied."),t}},Yg=0,Fr=class{constructor(t=null){this.isTextureSource=!0,Object.defineProperty(this,"id",{value:Yg++}),this.uuid=Vn(),this.data=t,this.dataReady=!0,this.version=0}getSize(t){let e=this.data;return typeof HTMLVideoElement<"u"&&e instanceof HTMLVideoElement?t.set(e.videoWidth,e.videoHeight,0):typeof VideoFrame<"u"&&e instanceof VideoFrame?t.set(e.displayWidth,e.displayHeight,0):e!==null?t.set(e.width,e.height,e.depth||0):t.set(0,0,0),t}set needsUpdate(t){t===!0&&this.version++}toJSON(t){let e=t===void 0||typeof t=="string";if(!e&&t.images[this.uuid]!==void 0)return t.images[this.uuid];let n={uuid:this.uuid,url:""},r=this.data;if(r!==null){let s;if(Array.isArray(r)){s=[];for(let o=0,a=r.length;o<a;o++)r[o].isDataTexture?s.push(Lc(r[o].image)):s.push(Lc(r[o]))}else s=Lc(r);n.url=s}return e||(t.images[this.uuid]=n),n}};function Lc(i){return typeof HTMLImageElement<"u"&&i instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&i instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&i instanceof ImageBitmap?ua.getDataURL(i):i.data?{data:Array.from(i.data),width:i.width,height:i.height,type:i.data.constructor.name}:(Ct("Texture: Unable to serialize Texture."),{})}var Zg=0,Dc=new w,qe=class i extends Wn{constructor(t=i.DEFAULT_IMAGE,e=i.DEFAULT_MAPPING,n=zn,r=zn,s=ye,o=yn,a=vn,l=pn,c=i.DEFAULT_ANISOTROPY,h=oi){super(),this.isTexture=!0,Object.defineProperty(this,"id",{value:Zg++}),this.uuid=Vn(),this.name="",this.source=new Fr(t),this.mipmaps=[],this.mapping=e,this.channel=0,this.wrapS=n,this.wrapT=r,this.magFilter=s,this.minFilter=o,this.anisotropy=c,this.format=a,this.internalFormat=null,this.type=l,this.offset=new xt(0,0),this.repeat=new xt(1,1),this.center=new xt(0,0),this.rotation=0,this.matrixAutoUpdate=!0,this.matrix=new Ft,this.generateMipmaps=!0,this.premultiplyAlpha=!1,this.flipY=!0,this.unpackAlignment=4,this.colorSpace=h,this.userData={},this.updateRanges=[],this.version=0,this.onUpdate=null,this.renderTarget=null,this.isRenderTargetTexture=!1,this.isArrayTexture=!!(t&&t.depth&&t.depth>1),this.pmremVersion=0,this.normalized=!1}get width(){return this.source.getSize(Dc).x}get height(){return this.source.getSize(Dc).y}get depth(){return this.source.getSize(Dc).z}get image(){return this.source.data}set image(t){this.source.data=t}updateMatrix(){this.matrix.setUvTransform(this.offset.x,this.offset.y,this.repeat.x,this.repeat.y,this.rotation,this.center.x,this.center.y)}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}clone(){return new this.constructor().copy(this)}copy(t){return this.name=t.name,this.source=t.source,this.mipmaps=t.mipmaps.slice(0),this.mapping=t.mapping,this.channel=t.channel,this.wrapS=t.wrapS,this.wrapT=t.wrapT,this.magFilter=t.magFilter,this.minFilter=t.minFilter,this.anisotropy=t.anisotropy,this.format=t.format,this.internalFormat=t.internalFormat,this.type=t.type,this.normalized=t.normalized,this.offset.copy(t.offset),this.repeat.copy(t.repeat),this.center.copy(t.center),this.rotation=t.rotation,this.matrixAutoUpdate=t.matrixAutoUpdate,this.matrix.copy(t.matrix),this.generateMipmaps=t.generateMipmaps,this.premultiplyAlpha=t.premultiplyAlpha,this.flipY=t.flipY,this.unpackAlignment=t.unpackAlignment,this.colorSpace=t.colorSpace,this.renderTarget=t.renderTarget,this.isRenderTargetTexture=t.isRenderTargetTexture,this.isArrayTexture=t.isArrayTexture,this.userData=JSON.parse(JSON.stringify(t.userData)),this.needsUpdate=!0,this}setValues(t){for(let e in t){let n=t[e];if(n===void 0){Ct(`Texture.setValues(): parameter '${e}' has value of undefined.`);continue}let r=this[e];if(r===void 0){Ct(`Texture.setValues(): property '${e}' does not exist.`);continue}r&&n&&r.isVector2&&n.isVector2||r&&n&&r.isVector3&&n.isVector3||r&&n&&r.isMatrix3&&n.isMatrix3?r.copy(n):this[e]=n}}toJSON(t){let e=t===void 0||typeof t=="string";if(!e&&t.textures[this.uuid]!==void 0)return t.textures[this.uuid];let n={metadata:{version:4.7,type:"Texture",generator:"Texture.toJSON"},uuid:this.uuid,name:this.name,image:this.source.toJSON(t).uuid,mapping:this.mapping,channel:this.channel,repeat:[this.repeat.x,this.repeat.y],offset:[this.offset.x,this.offset.y],center:[this.center.x,this.center.y],rotation:this.rotation,wrap:[this.wrapS,this.wrapT],format:this.format,internalFormat:this.internalFormat,type:this.type,normalized:this.normalized,colorSpace:this.colorSpace,minFilter:this.minFilter,magFilter:this.magFilter,anisotropy:this.anisotropy,flipY:this.flipY,generateMipmaps:this.generateMipmaps,premultiplyAlpha:this.premultiplyAlpha,unpackAlignment:this.unpackAlignment};return Object.keys(this.userData).length>0&&(n.userData=this.userData),e||(t.textures[this.uuid]=n),n}dispose(){this.dispatchEvent({type:"dispose"})}transformUv(t){if(this.mapping!==Mh)return t;if(t.applyMatrix3(this.matrix),t.x<0||t.x>1)switch(this.wrapS){case la:t.x=t.x-Math.floor(t.x);break;case zn:t.x=t.x<0?0:1;break;case ca:Math.abs(Math.floor(t.x)%2)===1?t.x=Math.ceil(t.x)-t.x:t.x=t.x-Math.floor(t.x);break}if(t.y<0||t.y>1)switch(this.wrapT){case la:t.y=t.y-Math.floor(t.y);break;case zn:t.y=t.y<0?0:1;break;case ca:Math.abs(Math.floor(t.y)%2)===1?t.y=Math.ceil(t.y)-t.y:t.y=t.y-Math.floor(t.y);break}return this.flipY&&(t.y=1-t.y),t}set needsUpdate(t){t===!0&&(this.version++,this.source.needsUpdate=!0)}set needsPMREMUpdate(t){t===!0&&this.pmremVersion++}};qe.DEFAULT_IMAGE=null;qe.DEFAULT_MAPPING=Mh;qe.DEFAULT_ANISOTROPY=1;var ie=class i{static{i.prototype.isVector4=!0}constructor(t=0,e=0,n=0,r=1){this.x=t,this.y=e,this.z=n,this.w=r}get width(){return this.z}set width(t){this.z=t}get height(){return this.w}set height(t){this.w=t}set(t,e,n,r){return this.x=t,this.y=e,this.z=n,this.w=r,this}setScalar(t){return this.x=t,this.y=t,this.z=t,this.w=t,this}setX(t){return this.x=t,this}setY(t){return this.y=t,this}setZ(t){return this.z=t,this}setW(t){return this.w=t,this}setComponent(t,e){switch(t){case 0:this.x=e;break;case 1:this.y=e;break;case 2:this.z=e;break;case 3:this.w=e;break;default:throw new Error("THREE.Vector4: index is out of range: "+t)}return this}getComponent(t){switch(t){case 0:return this.x;case 1:return this.y;case 2:return this.z;case 3:return this.w;default:throw new Error("THREE.Vector4: index is out of range: "+t)}}clone(){return new this.constructor(this.x,this.y,this.z,this.w)}copy(t){return this.x=t.x,this.y=t.y,this.z=t.z,this.w=t.w!==void 0?t.w:1,this}add(t){return this.x+=t.x,this.y+=t.y,this.z+=t.z,this.w+=t.w,this}addScalar(t){return this.x+=t,this.y+=t,this.z+=t,this.w+=t,this}addVectors(t,e){return this.x=t.x+e.x,this.y=t.y+e.y,this.z=t.z+e.z,this.w=t.w+e.w,this}addScaledVector(t,e){return this.x+=t.x*e,this.y+=t.y*e,this.z+=t.z*e,this.w+=t.w*e,this}sub(t){return this.x-=t.x,this.y-=t.y,this.z-=t.z,this.w-=t.w,this}subScalar(t){return this.x-=t,this.y-=t,this.z-=t,this.w-=t,this}subVectors(t,e){return this.x=t.x-e.x,this.y=t.y-e.y,this.z=t.z-e.z,this.w=t.w-e.w,this}multiply(t){return this.x*=t.x,this.y*=t.y,this.z*=t.z,this.w*=t.w,this}multiplyScalar(t){return this.x*=t,this.y*=t,this.z*=t,this.w*=t,this}applyMatrix4(t){let e=this.x,n=this.y,r=this.z,s=this.w,o=t.elements;return this.x=o[0]*e+o[4]*n+o[8]*r+o[12]*s,this.y=o[1]*e+o[5]*n+o[9]*r+o[13]*s,this.z=o[2]*e+o[6]*n+o[10]*r+o[14]*s,this.w=o[3]*e+o[7]*n+o[11]*r+o[15]*s,this}divide(t){return this.x/=t.x,this.y/=t.y,this.z/=t.z,this.w/=t.w,this}divideScalar(t){return this.multiplyScalar(1/t)}setAxisAngleFromQuaternion(t){this.w=2*Math.acos(t.w);let e=Math.sqrt(1-t.w*t.w);return e<1e-4?(this.x=1,this.y=0,this.z=0):(this.x=t.x/e,this.y=t.y/e,this.z=t.z/e),this}setAxisAngleFromRotationMatrix(t){let e,n,r,s,l=t.elements,c=l[0],h=l[4],d=l[8],u=l[1],f=l[5],p=l[9],_=l[2],g=l[6],m=l[10];if(Math.abs(h-u)<.01&&Math.abs(d-_)<.01&&Math.abs(p-g)<.01){if(Math.abs(h+u)<.1&&Math.abs(d+_)<.1&&Math.abs(p+g)<.1&&Math.abs(c+f+m-3)<.1)return this.set(1,0,0,0),this;e=Math.PI;let S=(c+1)/2,b=(f+1)/2,E=(m+1)/2,T=(h+u)/4,C=(d+_)/4,y=(p+g)/4;return S>b&&S>E?S<.01?(n=0,r=.707106781,s=.707106781):(n=Math.sqrt(S),r=T/n,s=C/n):b>E?b<.01?(n=.707106781,r=0,s=.707106781):(r=Math.sqrt(b),n=T/r,s=y/r):E<.01?(n=.707106781,r=.707106781,s=0):(s=Math.sqrt(E),n=C/s,r=y/s),this.set(n,r,s,e),this}let M=Math.sqrt((g-p)*(g-p)+(d-_)*(d-_)+(u-h)*(u-h));return Math.abs(M)<.001&&(M=1),this.x=(g-p)/M,this.y=(d-_)/M,this.z=(u-h)/M,this.w=Math.acos((c+f+m-1)/2),this}setFromMatrixPosition(t){let e=t.elements;return this.x=e[12],this.y=e[13],this.z=e[14],this.w=e[15],this}min(t){return this.x=Math.min(this.x,t.x),this.y=Math.min(this.y,t.y),this.z=Math.min(this.z,t.z),this.w=Math.min(this.w,t.w),this}max(t){return this.x=Math.max(this.x,t.x),this.y=Math.max(this.y,t.y),this.z=Math.max(this.z,t.z),this.w=Math.max(this.w,t.w),this}clamp(t,e){return this.x=Nt(this.x,t.x,e.x),this.y=Nt(this.y,t.y,e.y),this.z=Nt(this.z,t.z,e.z),this.w=Nt(this.w,t.w,e.w),this}clampScalar(t,e){return this.x=Nt(this.x,t,e),this.y=Nt(this.y,t,e),this.z=Nt(this.z,t,e),this.w=Nt(this.w,t,e),this}clampLength(t,e){let n=this.length();return this.divideScalar(n||1).multiplyScalar(Nt(n,t,e))}floor(){return this.x=Math.floor(this.x),this.y=Math.floor(this.y),this.z=Math.floor(this.z),this.w=Math.floor(this.w),this}ceil(){return this.x=Math.ceil(this.x),this.y=Math.ceil(this.y),this.z=Math.ceil(this.z),this.w=Math.ceil(this.w),this}round(){return this.x=Math.round(this.x),this.y=Math.round(this.y),this.z=Math.round(this.z),this.w=Math.round(this.w),this}roundToZero(){return this.x=Math.trunc(this.x),this.y=Math.trunc(this.y),this.z=Math.trunc(this.z),this.w=Math.trunc(this.w),this}negate(){return this.x=-this.x,this.y=-this.y,this.z=-this.z,this.w=-this.w,this}dot(t){return this.x*t.x+this.y*t.y+this.z*t.z+this.w*t.w}lengthSq(){return this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w}length(){return Math.sqrt(this.x*this.x+this.y*this.y+this.z*this.z+this.w*this.w)}manhattanLength(){return Math.abs(this.x)+Math.abs(this.y)+Math.abs(this.z)+Math.abs(this.w)}normalize(){return this.divideScalar(this.length()||1)}setLength(t){return this.normalize().multiplyScalar(t)}lerp(t,e){return this.x+=(t.x-this.x)*e,this.y+=(t.y-this.y)*e,this.z+=(t.z-this.z)*e,this.w+=(t.w-this.w)*e,this}lerpVectors(t,e,n){return this.x=t.x+(e.x-t.x)*n,this.y=t.y+(e.y-t.y)*n,this.z=t.z+(e.z-t.z)*n,this.w=t.w+(e.w-t.w)*n,this}equals(t){return t.x===this.x&&t.y===this.y&&t.z===this.z&&t.w===this.w}fromArray(t,e=0){return this.x=t[e],this.y=t[e+1],this.z=t[e+2],this.w=t[e+3],this}toArray(t=[],e=0){return t[e]=this.x,t[e+1]=this.y,t[e+2]=this.z,t[e+3]=this.w,t}fromBufferAttribute(t,e){return this.x=t.getX(e),this.y=t.getY(e),this.z=t.getZ(e),this.w=t.getW(e),this}random(){return this.x=Math.random(),this.y=Math.random(),this.z=Math.random(),this.w=Math.random(),this}*[Symbol.iterator](){yield this.x,yield this.y,yield this.z,yield this.w}},da=class extends Wn{constructor(t=1,e=1,n={}){super(),n=Object.assign({generateMipmaps:!1,internalFormat:null,minFilter:ye,depthBuffer:!0,stencilBuffer:!1,resolveColorBuffer:!0,resolveDepthBuffer:!0,resolveStencilBuffer:!0,storeMultisampledColorBuffer:!0,storeMultisampledDepthBuffer:!0,storeMultisampledStencilBuffer:!0,depthTexture:null,samples:0,count:1,depth:1,multiview:!1,useArrayDepthTexture:!1},n),this.isRenderTarget=!0,this.width=t,this.height=e,this.depth=n.depth,this.scissor=new ie(0,0,t,e),this.scissorTest=!1,this.viewport=new ie(0,0,t,e),this.textures=[];let r={width:t,height:e,depth:n.depth},s=new qe(r),o=n.count;for(let a=0;a<o;a++)this.textures[a]=s.clone(),this.textures[a].isRenderTargetTexture=!0,this.textures[a].renderTarget=this;this._setTextureOptions(n),this.depthBuffer=n.depthBuffer,this.stencilBuffer=n.stencilBuffer,this.resolveColorBuffer=n.resolveColorBuffer,this.resolveDepthBuffer=n.resolveDepthBuffer,this.resolveStencilBuffer=n.resolveStencilBuffer,this.storeMultisampledColorBuffer=n.storeMultisampledColorBuffer,this.storeMultisampledDepthBuffer=n.storeMultisampledDepthBuffer,this.storeMultisampledStencilBuffer=n.storeMultisampledStencilBuffer,this._depthTexture=null,this.depthTexture=n.depthTexture,this.samples=n.samples,this.multiview=n.multiview,this.useArrayDepthTexture=n.useArrayDepthTexture}_setTextureOptions(t={}){let e={minFilter:ye,generateMipmaps:!1,flipY:!1,internalFormat:null};t.mapping!==void 0&&(e.mapping=t.mapping),t.wrapS!==void 0&&(e.wrapS=t.wrapS),t.wrapT!==void 0&&(e.wrapT=t.wrapT),t.wrapR!==void 0&&(e.wrapR=t.wrapR),t.magFilter!==void 0&&(e.magFilter=t.magFilter),t.minFilter!==void 0&&(e.minFilter=t.minFilter),t.format!==void 0&&(e.format=t.format),t.type!==void 0&&(e.type=t.type),t.anisotropy!==void 0&&(e.anisotropy=t.anisotropy),t.colorSpace!==void 0&&(e.colorSpace=t.colorSpace),t.flipY!==void 0&&(e.flipY=t.flipY),t.generateMipmaps!==void 0&&(e.generateMipmaps=t.generateMipmaps),t.internalFormat!==void 0&&(e.internalFormat=t.internalFormat);for(let n=0;n<this.textures.length;n++)this.textures[n].setValues(e)}get texture(){return this.textures[0]}set texture(t){this.textures[0]=t}set depthTexture(t){this._depthTexture!==null&&this._depthTexture.renderTarget===this&&(this._depthTexture.renderTarget=null),t!==null&&t.renderTarget===null&&(t.renderTarget=this),this._depthTexture=t}get depthTexture(){return this._depthTexture}setSize(t,e,n=1){if(this.width!==t||this.height!==e||this.depth!==n){this.width=t,this.height=e,this.depth=n;for(let r=0,s=this.textures.length;r<s;r++)this.textures[r].image.width=t,this.textures[r].image.height=e,this.textures[r].image.depth=n,this.textures[r].isData3DTexture!==!0&&(this.textures[r].isArrayTexture=this.textures[r].image.depth>1);this.dispose()}this.viewport.set(0,0,t,e),this.scissor.set(0,0,t,e)}clone(){return new this.constructor().copy(this)}copy(t){this.width=t.width,this.height=t.height,this.depth=t.depth,this.scissor.copy(t.scissor),this.scissorTest=t.scissorTest,this.viewport.copy(t.viewport),this.textures.length=0;for(let e=0,n=t.textures.length;e<n;e++){this.textures[e]=t.textures[e].clone(),this.textures[e].isRenderTargetTexture=!0,this.textures[e].renderTarget=this;let r=Object.assign({},t.textures[e].image);this.textures[e].source=new Fr(r)}if(this.depthBuffer=t.depthBuffer,this.stencilBuffer=t.stencilBuffer,this.resolveColorBuffer=t.resolveColorBuffer,this.resolveDepthBuffer=t.resolveDepthBuffer,this.resolveStencilBuffer=t.resolveStencilBuffer,this.storeMultisampledColorBuffer=t.storeMultisampledColorBuffer,this.storeMultisampledDepthBuffer=t.storeMultisampledDepthBuffer,this.storeMultisampledStencilBuffer=t.storeMultisampledStencilBuffer,t.depthTexture!==null)if(t.depthTexture.renderTarget===t){let e=t.depthTexture.clone();e.renderTarget=null,this.depthTexture=e}else this.depthTexture=t.depthTexture;return this.samples=t.samples,this.multiview=t.multiview,this.useArrayDepthTexture=t.useArrayDepthTexture,this}dispose(){this.dispatchEvent({type:"dispose"})}},rn=class extends da{constructor(t=1,e=1,n={}){super(t,e,n),this.isWebGLRenderTarget=!0}},Es=class extends qe{constructor(t=null,e=1,n=1,r=1){super(null),this.isDataArrayTexture=!0,this.image={data:t,width:e,height:n,depth:r},this.magFilter=Be,this.minFilter=Be,this.wrapR=zn,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1,this.layerUpdates=new Set}copy(t){return super.copy(t),this.wrapR=t.wrapR,this}addLayerUpdate(t){this.layerUpdates.add(t)}clearLayerUpdates(){this.layerUpdates.clear()}};var fa=class extends qe{constructor(t=null,e=1,n=1,r=1){super(null),this.isData3DTexture=!0,this.image={data:t,width:e,height:n,depth:r},this.magFilter=Be,this.minFilter=Be,this.wrapR=zn,this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}copy(t){return super.copy(t),this.wrapR=t.wrapR,this}};var Dt=class i{static{i.prototype.isMatrix4=!0}constructor(t,e,n,r,s,o,a,l,c,h,d,u,f,p,_,g){this.elements=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],t!==void 0&&this.set(t,e,n,r,s,o,a,l,c,h,d,u,f,p,_,g)}set(t,e,n,r,s,o,a,l,c,h,d,u,f,p,_,g){let m=this.elements;return m[0]=t,m[4]=e,m[8]=n,m[12]=r,m[1]=s,m[5]=o,m[9]=a,m[13]=l,m[2]=c,m[6]=h,m[10]=d,m[14]=u,m[3]=f,m[7]=p,m[11]=_,m[15]=g,this}identity(){return this.set(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1),this}clone(){return new i().fromArray(this.elements)}copy(t){let e=this.elements,n=t.elements;return e[0]=n[0],e[1]=n[1],e[2]=n[2],e[3]=n[3],e[4]=n[4],e[5]=n[5],e[6]=n[6],e[7]=n[7],e[8]=n[8],e[9]=n[9],e[10]=n[10],e[11]=n[11],e[12]=n[12],e[13]=n[13],e[14]=n[14],e[15]=n[15],this}copyPosition(t){let e=this.elements,n=t.elements;return e[12]=n[12],e[13]=n[13],e[14]=n[14],this}setFromMatrix3(t){let e=t.elements;return this.set(e[0],e[3],e[6],0,e[1],e[4],e[7],0,e[2],e[5],e[8],0,0,0,0,1),this}extractBasis(t,e,n){return this.determinantAffine()===0?(t.set(1,0,0),e.set(0,1,0),n.set(0,0,1),this):(t.setFromMatrixColumn(this,0),e.setFromMatrixColumn(this,1),n.setFromMatrixColumn(this,2),this)}makeBasis(t,e,n){return this.set(t.x,e.x,n.x,0,t.y,e.y,n.y,0,t.z,e.z,n.z,0,0,0,0,1),this}extractRotation(t){if(t.determinantAffine()===0)return this.identity();let e=this.elements,n=t.elements,r=1/fr.setFromMatrixColumn(t,0).length(),s=1/fr.setFromMatrixColumn(t,1).length(),o=1/fr.setFromMatrixColumn(t,2).length();return e[0]=n[0]*r,e[1]=n[1]*r,e[2]=n[2]*r,e[3]=0,e[4]=n[4]*s,e[5]=n[5]*s,e[6]=n[6]*s,e[7]=0,e[8]=n[8]*o,e[9]=n[9]*o,e[10]=n[10]*o,e[11]=0,e[12]=0,e[13]=0,e[14]=0,e[15]=1,this}makeRotationFromEuler(t){let e=this.elements,n=t.x,r=t.y,s=t.z,o=Math.cos(n),a=Math.sin(n),l=Math.cos(r),c=Math.sin(r),h=Math.cos(s),d=Math.sin(s);if(t.order==="XYZ"){let u=o*h,f=o*d,p=a*h,_=a*d;e[0]=l*h,e[4]=-l*d,e[8]=c,e[1]=f+p*c,e[5]=u-_*c,e[9]=-a*l,e[2]=_-u*c,e[6]=p+f*c,e[10]=o*l}else if(t.order==="YXZ"){let u=l*h,f=l*d,p=c*h,_=c*d;e[0]=u+_*a,e[4]=p*a-f,e[8]=o*c,e[1]=o*d,e[5]=o*h,e[9]=-a,e[2]=f*a-p,e[6]=_+u*a,e[10]=o*l}else if(t.order==="ZXY"){let u=l*h,f=l*d,p=c*h,_=c*d;e[0]=u-_*a,e[4]=-o*d,e[8]=p+f*a,e[1]=f+p*a,e[5]=o*h,e[9]=_-u*a,e[2]=-o*c,e[6]=a,e[10]=o*l}else if(t.order==="ZYX"){let u=o*h,f=o*d,p=a*h,_=a*d;e[0]=l*h,e[4]=p*c-f,e[8]=u*c+_,e[1]=l*d,e[5]=_*c+u,e[9]=f*c-p,e[2]=-c,e[6]=a*l,e[10]=o*l}else if(t.order==="YZX"){let u=o*l,f=o*c,p=a*l,_=a*c;e[0]=l*h,e[4]=_-u*d,e[8]=p*d+f,e[1]=d,e[5]=o*h,e[9]=-a*h,e[2]=-c*h,e[6]=f*d+p,e[10]=u-_*d}else if(t.order==="XZY"){let u=o*l,f=o*c,p=a*l,_=a*c;e[0]=l*h,e[4]=-d,e[8]=c*h,e[1]=u*d+_,e[5]=o*h,e[9]=f*d-p,e[2]=p*d-f,e[6]=a*h,e[10]=_*d+u}return e[3]=0,e[7]=0,e[11]=0,e[12]=0,e[13]=0,e[14]=0,e[15]=1,this}makeRotationFromQuaternion(t){return this.compose($g,t,Jg)}lookAt(t,e,n){let r=this.elements;return cn.subVectors(t,e),cn.lengthSq()===0&&(cn.z=1),cn.normalize(),xi.crossVectors(n,cn),xi.lengthSq()===0&&(Math.abs(n.z)===1?cn.x+=1e-4:cn.z+=1e-4,cn.normalize(),xi.crossVectors(n,cn)),xi.normalize(),Ao.crossVectors(cn,xi),r[0]=xi.x,r[4]=Ao.x,r[8]=cn.x,r[1]=xi.y,r[5]=Ao.y,r[9]=cn.y,r[2]=xi.z,r[6]=Ao.z,r[10]=cn.z,this}multiply(t){return this.multiplyMatrices(this,t)}premultiply(t){return this.multiplyMatrices(t,this)}multiplyMatrices(t,e){let n=t.elements,r=e.elements,s=this.elements,o=n[0],a=n[4],l=n[8],c=n[12],h=n[1],d=n[5],u=n[9],f=n[13],p=n[2],_=n[6],g=n[10],m=n[14],M=n[3],S=n[7],b=n[11],E=n[15],T=r[0],C=r[4],y=r[8],A=r[12],P=r[1],F=r[5],N=r[9],z=r[13],D=r[2],B=r[6],W=r[10],j=r[14],Q=r[3],X=r[7],J=r[11],et=r[15];return s[0]=o*T+a*P+l*D+c*Q,s[4]=o*C+a*F+l*B+c*X,s[8]=o*y+a*N+l*W+c*J,s[12]=o*A+a*z+l*j+c*et,s[1]=h*T+d*P+u*D+f*Q,s[5]=h*C+d*F+u*B+f*X,s[9]=h*y+d*N+u*W+f*J,s[13]=h*A+d*z+u*j+f*et,s[2]=p*T+_*P+g*D+m*Q,s[6]=p*C+_*F+g*B+m*X,s[10]=p*y+_*N+g*W+m*J,s[14]=p*A+_*z+g*j+m*et,s[3]=M*T+S*P+b*D+E*Q,s[7]=M*C+S*F+b*B+E*X,s[11]=M*y+S*N+b*W+E*J,s[15]=M*A+S*z+b*j+E*et,this}multiplyScalar(t){let e=this.elements;return e[0]*=t,e[4]*=t,e[8]*=t,e[12]*=t,e[1]*=t,e[5]*=t,e[9]*=t,e[13]*=t,e[2]*=t,e[6]*=t,e[10]*=t,e[14]*=t,e[3]*=t,e[7]*=t,e[11]*=t,e[15]*=t,this}determinant(){let t=this.elements,e=t[0],n=t[4],r=t[8],s=t[12],o=t[1],a=t[5],l=t[9],c=t[13],h=t[2],d=t[6],u=t[10],f=t[14],p=t[3],_=t[7],g=t[11],m=t[15],M=l*f-c*u,S=a*f-c*d,b=a*u-l*d,E=o*f-c*h,T=o*u-l*h,C=o*d-a*h;return e*(_*M-g*S+m*b)-n*(p*M-g*E+m*T)+r*(p*S-_*E+m*C)-s*(p*b-_*T+g*C)}determinantAffine(){let t=this.elements,e=t[0],n=t[4],r=t[8],s=t[1],o=t[5],a=t[9],l=t[2],c=t[6],h=t[10];return e*(o*h-a*c)-n*(s*h-a*l)+r*(s*c-o*l)}transpose(){let t=this.elements,e;return e=t[1],t[1]=t[4],t[4]=e,e=t[2],t[2]=t[8],t[8]=e,e=t[6],t[6]=t[9],t[9]=e,e=t[3],t[3]=t[12],t[12]=e,e=t[7],t[7]=t[13],t[13]=e,e=t[11],t[11]=t[14],t[14]=e,this}setPosition(t,e,n){let r=this.elements;return t.isVector3?(r[12]=t.x,r[13]=t.y,r[14]=t.z):(r[12]=t,r[13]=e,r[14]=n),this}invert(){let t=this.elements,e=t[0],n=t[1],r=t[2],s=t[3],o=t[4],a=t[5],l=t[6],c=t[7],h=t[8],d=t[9],u=t[10],f=t[11],p=t[12],_=t[13],g=t[14],m=t[15],M=e*a-n*o,S=e*l-r*o,b=e*c-s*o,E=n*l-r*a,T=n*c-s*a,C=r*c-s*l,y=h*_-d*p,A=h*g-u*p,P=h*m-f*p,F=d*g-u*_,N=d*m-f*_,z=u*m-f*g,D=M*z-S*N+b*F+E*P-T*A+C*y;if(D===0)return this.set(0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0);let B=1/D;return t[0]=(a*z-l*N+c*F)*B,t[1]=(r*N-n*z-s*F)*B,t[2]=(_*C-g*T+m*E)*B,t[3]=(u*T-d*C-f*E)*B,t[4]=(l*P-o*z-c*A)*B,t[5]=(e*z-r*P+s*A)*B,t[6]=(g*b-p*C-m*S)*B,t[7]=(h*C-u*b+f*S)*B,t[8]=(o*N-a*P+c*y)*B,t[9]=(n*P-e*N-s*y)*B,t[10]=(p*T-_*b+m*M)*B,t[11]=(d*b-h*T-f*M)*B,t[12]=(a*A-o*F-l*y)*B,t[13]=(e*F-n*A+r*y)*B,t[14]=(_*S-p*E-g*M)*B,t[15]=(h*E-d*S+u*M)*B,this}scale(t){let e=this.elements,n=t.x,r=t.y,s=t.z;return e[0]*=n,e[4]*=r,e[8]*=s,e[1]*=n,e[5]*=r,e[9]*=s,e[2]*=n,e[6]*=r,e[10]*=s,e[3]*=n,e[7]*=r,e[11]*=s,this}getMaxScaleOnAxis(){let t=this.elements,e=t[0]*t[0]+t[1]*t[1]+t[2]*t[2],n=t[4]*t[4]+t[5]*t[5]+t[6]*t[6],r=t[8]*t[8]+t[9]*t[9]+t[10]*t[10];return Math.sqrt(Math.max(e,n,r))}makeTranslation(t,e,n){return t.isVector3?this.set(1,0,0,t.x,0,1,0,t.y,0,0,1,t.z,0,0,0,1):this.set(1,0,0,t,0,1,0,e,0,0,1,n,0,0,0,1),this}makeRotationX(t){let e=Math.cos(t),n=Math.sin(t);return this.set(1,0,0,0,0,e,-n,0,0,n,e,0,0,0,0,1),this}makeRotationY(t){let e=Math.cos(t),n=Math.sin(t);return this.set(e,0,n,0,0,1,0,0,-n,0,e,0,0,0,0,1),this}makeRotationZ(t){let e=Math.cos(t),n=Math.sin(t);return this.set(e,-n,0,0,n,e,0,0,0,0,1,0,0,0,0,1),this}makeRotationAxis(t,e){let n=Math.cos(e),r=Math.sin(e),s=1-n,o=t.x,a=t.y,l=t.z,c=s*o,h=s*a;return this.set(c*o+n,c*a-r*l,c*l+r*a,0,c*a+r*l,h*a+n,h*l-r*o,0,c*l-r*a,h*l+r*o,s*l*l+n,0,0,0,0,1),this}makeScale(t,e,n){return this.set(t,0,0,0,0,e,0,0,0,0,n,0,0,0,0,1),this}makeShear(t,e,n,r,s,o){return this.set(1,n,s,0,t,1,o,0,e,r,1,0,0,0,0,1),this}compose(t,e,n){let r=this.elements,s=e._x,o=e._y,a=e._z,l=e._w,c=s+s,h=o+o,d=a+a,u=s*c,f=s*h,p=s*d,_=o*h,g=o*d,m=a*d,M=l*c,S=l*h,b=l*d,E=n.x,T=n.y,C=n.z;return r[0]=(1-(_+m))*E,r[1]=(f+b)*E,r[2]=(p-S)*E,r[3]=0,r[4]=(f-b)*T,r[5]=(1-(u+m))*T,r[6]=(g+M)*T,r[7]=0,r[8]=(p+S)*C,r[9]=(g-M)*C,r[10]=(1-(u+_))*C,r[11]=0,r[12]=t.x,r[13]=t.y,r[14]=t.z,r[15]=1,this}decompose(t,e,n){let r=this.elements;t.x=r[12],t.y=r[13],t.z=r[14];let s=this.determinantAffine();if(s===0)return n.set(1,1,1),e.identity(),this;let o=fr.set(r[0],r[1],r[2]).length(),a=fr.set(r[4],r[5],r[6]).length(),l=fr.set(r[8],r[9],r[10]).length();s<0&&(o=-o),Tn.copy(this);let c=1/o,h=1/a,d=1/l;return Tn.elements[0]*=c,Tn.elements[1]*=c,Tn.elements[2]*=c,Tn.elements[4]*=h,Tn.elements[5]*=h,Tn.elements[6]*=h,Tn.elements[8]*=d,Tn.elements[9]*=d,Tn.elements[10]*=d,e.setFromRotationMatrix(Tn),n.x=o,n.y=a,n.z=l,this}makePerspective(t,e,n,r,s,o,a=Pn,l=!1){let c=this.elements,h=2*s/(e-t),d=2*s/(n-r),u=(e+t)/(e-t),f=(n+r)/(n-r),p,_;if(l)p=s/(o-s),_=o*s/(o-s);else if(a===Pn)p=-(o+s)/(o-s),_=-2*o*s/(o-s);else if(a===Ms)p=-o/(o-s),_=-o*s/(o-s);else throw new Error("THREE.Matrix4.makePerspective(): Invalid coordinate system: "+a);return c[0]=h,c[4]=0,c[8]=u,c[12]=0,c[1]=0,c[5]=d,c[9]=f,c[13]=0,c[2]=0,c[6]=0,c[10]=p,c[14]=_,c[3]=0,c[7]=0,c[11]=-1,c[15]=0,this}makeOrthographic(t,e,n,r,s,o,a=Pn,l=!1){let c=this.elements,h=2/(e-t),d=2/(n-r),u=-(e+t)/(e-t),f=-(n+r)/(n-r),p,_;if(l)p=1/(o-s),_=o/(o-s);else if(a===Pn)p=-2/(o-s),_=-(o+s)/(o-s);else if(a===Ms)p=-1/(o-s),_=-s/(o-s);else throw new Error("THREE.Matrix4.makeOrthographic(): Invalid coordinate system: "+a);return c[0]=h,c[4]=0,c[8]=0,c[12]=u,c[1]=0,c[5]=d,c[9]=0,c[13]=f,c[2]=0,c[6]=0,c[10]=p,c[14]=_,c[3]=0,c[7]=0,c[11]=0,c[15]=1,this}equals(t){let e=this.elements,n=t.elements;for(let r=0;r<16;r++)if(e[r]!==n[r])return!1;return!0}fromArray(t,e=0){for(let n=0;n<16;n++)this.elements[n]=t[n+e];return this}toArray(t=[],e=0){let n=this.elements;return t[e]=n[0],t[e+1]=n[1],t[e+2]=n[2],t[e+3]=n[3],t[e+4]=n[4],t[e+5]=n[5],t[e+6]=n[6],t[e+7]=n[7],t[e+8]=n[8],t[e+9]=n[9],t[e+10]=n[10],t[e+11]=n[11],t[e+12]=n[12],t[e+13]=n[13],t[e+14]=n[14],t[e+15]=n[15],t}},fr=new w,Tn=new Dt,$g=new w(0,0,0),Jg=new w(1,1,1),xi=new w,Ao=new w,cn=new w,bd=new Dt,yd=new Gt,_e=class i{constructor(t=0,e=0,n=0,r=i.DEFAULT_ORDER){this.isEuler=!0,this._x=t,this._y=e,this._z=n,this._order=r}get x(){return this._x}set x(t){this._x=t,this._onChangeCallback()}get y(){return this._y}set y(t){this._y=t,this._onChangeCallback()}get z(){return this._z}set z(t){this._z=t,this._onChangeCallback()}get order(){return this._order}set order(t){this._order=t,this._onChangeCallback()}set(t,e,n,r=this._order){return this._x=t,this._y=e,this._z=n,this._order=r,this._onChangeCallback(),this}clone(){return new this.constructor(this._x,this._y,this._z,this._order)}copy(t){return this._x=t._x,this._y=t._y,this._z=t._z,this._order=t._order,this._onChangeCallback(),this}setFromRotationMatrix(t,e=this._order,n=!0){let r=t.elements,s=r[0],o=r[4],a=r[8],l=r[1],c=r[5],h=r[9],d=r[2],u=r[6],f=r[10];switch(e){case"XYZ":this._y=Math.asin(Nt(a,-1,1)),Math.abs(a)<.9999999?(this._x=Math.atan2(-h,f),this._z=Math.atan2(-o,s)):(this._x=Math.atan2(u,c),this._z=0);break;case"YXZ":this._x=Math.asin(-Nt(h,-1,1)),Math.abs(h)<.9999999?(this._y=Math.atan2(a,f),this._z=Math.atan2(l,c)):(this._y=Math.atan2(-d,s),this._z=0);break;case"ZXY":this._x=Math.asin(Nt(u,-1,1)),Math.abs(u)<.9999999?(this._y=Math.atan2(-d,f),this._z=Math.atan2(-o,c)):(this._y=0,this._z=Math.atan2(l,s));break;case"ZYX":this._y=Math.asin(-Nt(d,-1,1)),Math.abs(d)<.9999999?(this._x=Math.atan2(u,f),this._z=Math.atan2(l,s)):(this._x=0,this._z=Math.atan2(-o,c));break;case"YZX":this._z=Math.asin(Nt(l,-1,1)),Math.abs(l)<.9999999?(this._x=Math.atan2(-h,c),this._y=Math.atan2(-d,s)):(this._x=0,this._y=Math.atan2(a,f));break;case"XZY":this._z=Math.asin(-Nt(o,-1,1)),Math.abs(o)<.9999999?(this._x=Math.atan2(u,c),this._y=Math.atan2(a,s)):(this._x=Math.atan2(-h,f),this._y=0);break;default:Ct("Euler: .setFromRotationMatrix() encountered an unknown order: "+e)}return this._order=e,n===!0&&this._onChangeCallback(),this}setFromQuaternion(t,e,n){return bd.makeRotationFromQuaternion(t),this.setFromRotationMatrix(bd,e,n)}setFromVector3(t,e=this._order){return this.set(t.x,t.y,t.z,e)}reorder(t){return yd.setFromEuler(this),this.setFromQuaternion(yd,t)}equals(t){return t._x===this._x&&t._y===this._y&&t._z===this._z&&t._order===this._order}fromArray(t){return this._x=t[0],this._y=t[1],this._z=t[2],t[3]!==void 0&&(this._order=t[3]),this._onChangeCallback(),this}toArray(t=[],e=0){return t[e]=this._x,t[e+1]=this._y,t[e+2]=this._z,t[e+3]=this._order,t}_onChange(t){return this._onChangeCallback=t,this}_onChangeCallback(){}*[Symbol.iterator](){yield this._x,yield this._y,yield this._z,yield this._order}};_e.DEFAULT_ORDER="XYZ";var Ts=class{constructor(){this.mask=1}set(t){this.mask=(1<<t|0)>>>0}enable(t){this.mask|=1<<t|0}enableAll(){this.mask=-1}toggle(t){this.mask^=1<<t|0}disable(t){this.mask&=~(1<<t|0)}disableAll(){this.mask=0}test(t){return(this.mask&t.mask)!==0}isEnabled(t){return(this.mask&(1<<t|0))!==0}},Kg=0,vd=new w,pr=new Gt,Kn=new Dt,Ro=new w,cs=new w,Qg=new w,t_=new Gt,Md=new w(1,0,0),Sd=new w(0,1,0),Ed=new w(0,0,1),Td={type:"added"},e_={type:"removed"},mr={type:"childadded",child:null},Fc={type:"childremoved",child:null},sn=class i extends Wn{constructor(){super(),this.isObject3D=!0,Object.defineProperty(this,"id",{value:Kg++}),this.uuid=Vn(),this.name="",this.type="Object3D",this.parent=null,this.children=[],this.up=i.DEFAULT_UP.clone();let t=new w,e=new _e,n=new Gt,r=new w(1,1,1);function s(){n.setFromEuler(e,!1)}function o(){e.setFromQuaternion(n,void 0,!1)}e._onChange(s),n._onChange(o),Object.defineProperties(this,{position:{configurable:!0,enumerable:!0,value:t},rotation:{configurable:!0,enumerable:!0,value:e},quaternion:{configurable:!0,enumerable:!0,value:n},scale:{configurable:!0,enumerable:!0,value:r},modelViewMatrix:{value:new Dt},normalMatrix:{value:new Ft}}),this.matrix=new Dt,this.matrixWorld=new Dt,this.matrixAutoUpdate=i.DEFAULT_MATRIX_AUTO_UPDATE,this.matrixWorldAutoUpdate=i.DEFAULT_MATRIX_WORLD_AUTO_UPDATE,this.matrixWorldNeedsUpdate=!1,this.layers=new Ts,this.visible=!0,this.castShadow=!1,this.receiveShadow=!1,this.frustumCulled=!0,this.renderOrder=0,this.animations=[],this.customDepthMaterial=void 0,this.customDistanceMaterial=void 0,this.static=!1,this.userData={},this.pivot=null}onBeforeShadow(){}onAfterShadow(){}onBeforeRender(){}onAfterRender(){}applyMatrix4(t){this.matrixAutoUpdate&&this.updateMatrix(),this.matrix.premultiply(t),this.matrix.decompose(this.position,this.quaternion,this.scale)}applyQuaternion(t){return this.quaternion.premultiply(t),this}setRotationFromAxisAngle(t,e){this.quaternion.setFromAxisAngle(t,e)}setRotationFromEuler(t){this.quaternion.setFromEuler(t,!0)}setRotationFromMatrix(t){this.quaternion.setFromRotationMatrix(t)}setRotationFromQuaternion(t){this.quaternion.copy(t)}rotateOnAxis(t,e){return pr.setFromAxisAngle(t,e),this.quaternion.multiply(pr),this}rotateOnWorldAxis(t,e){return pr.setFromAxisAngle(t,e),this.quaternion.premultiply(pr),this}rotateX(t){return this.rotateOnAxis(Md,t)}rotateY(t){return this.rotateOnAxis(Sd,t)}rotateZ(t){return this.rotateOnAxis(Ed,t)}translateOnAxis(t,e){return vd.copy(t).applyQuaternion(this.quaternion),this.position.add(vd.multiplyScalar(e)),this}translateX(t){return this.translateOnAxis(Md,t)}translateY(t){return this.translateOnAxis(Sd,t)}translateZ(t){return this.translateOnAxis(Ed,t)}localToWorld(t){return this.updateWorldMatrix(!0,!1),t.applyMatrix4(this.matrixWorld)}worldToLocal(t){return this.updateWorldMatrix(!0,!1),t.applyMatrix4(Kn.copy(this.matrixWorld).invert())}lookAt(t,e,n){t.isVector3?Ro.copy(t):Ro.set(t,e,n);let r=this.parent;this.updateWorldMatrix(!0,!1),cs.setFromMatrixPosition(this.matrixWorld),this.isCamera||this.isLight?Kn.lookAt(cs,Ro,this.up):Kn.lookAt(Ro,cs,this.up),this.quaternion.setFromRotationMatrix(Kn),r&&(Kn.extractRotation(r.matrixWorld),pr.setFromRotationMatrix(Kn),this.quaternion.premultiply(pr.invert()))}add(t){if(arguments.length>1){for(let e=0;e<arguments.length;e++)this.add(arguments[e]);return this}return t===this?(It("Object3D.add: object can't be added as a child of itself.",t),this):(t&&t.isObject3D?(t.removeFromParent(),t.parent=this,this.children.push(t),t.dispatchEvent(Td),mr.child=t,this.dispatchEvent(mr),mr.child=null):It("Object3D.add: object not an instance of THREE.Object3D.",t),this)}remove(t){if(arguments.length>1){for(let n=0;n<arguments.length;n++)this.remove(arguments[n]);return this}let e=this.children.indexOf(t);return e!==-1&&(t.parent=null,this.children.splice(e,1),t.dispatchEvent(e_),Fc.child=t,this.dispatchEvent(Fc),Fc.child=null),this}removeFromParent(){let t=this.parent;return t!==null&&t.remove(this),this}clear(){return this.remove(...this.children)}attach(t){return this.updateWorldMatrix(!0,!1),Kn.copy(this.matrixWorld).invert(),t.parent!==null&&(t.parent.updateWorldMatrix(!0,!1),Kn.multiply(t.parent.matrixWorld)),t.applyMatrix4(Kn),t.removeFromParent(),t.parent=this,this.children.push(t),t.updateWorldMatrix(!1,!0),t.dispatchEvent(Td),mr.child=t,this.dispatchEvent(mr),mr.child=null,this}getObjectById(t){return this.getObjectByProperty("id",t)}getObjectByName(t){return this.getObjectByProperty("name",t)}getObjectByProperty(t,e){if(this[t]===e)return this;for(let n=0,r=this.children.length;n<r;n++){let o=this.children[n].getObjectByProperty(t,e);if(o!==void 0)return o}}getObjectsByProperty(t,e,n=[]){this[t]===e&&n.push(this);let r=this.children;for(let s=0,o=r.length;s<o;s++)r[s].getObjectsByProperty(t,e,n);return n}getWorldPosition(t){return this.updateWorldMatrix(!0,!1),t.setFromMatrixPosition(this.matrixWorld)}getWorldQuaternion(t){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(cs,t,Qg),t}getWorldScale(t){return this.updateWorldMatrix(!0,!1),this.matrixWorld.decompose(cs,t_,t),t}getWorldDirection(t){this.updateWorldMatrix(!0,!1);let e=this.matrixWorld.elements;return t.set(e[8],e[9],e[10]).normalize()}raycast(){}intersectsFrustum(){}traverse(t){t(this);let e=this.children;for(let n=0,r=e.length;n<r;n++)e[n].traverse(t)}traverseVisible(t){if(this.visible===!1)return;t(this);let e=this.children;for(let n=0,r=e.length;n<r;n++)e[n].traverseVisible(t)}traverseAncestors(t){let e=this.parent;e!==null&&(t(e),e.traverseAncestors(t))}updateMatrix(){this.matrix.compose(this.position,this.quaternion,this.scale);let t=this.pivot;if(t!==null){let e=t.x,n=t.y,r=t.z,s=this.matrix.elements;s[12]+=e-s[0]*e-s[4]*n-s[8]*r,s[13]+=n-s[1]*e-s[5]*n-s[9]*r,s[14]+=r-s[2]*e-s[6]*n-s[10]*r}this.matrixWorldNeedsUpdate=!0}updateMatrixWorld(t){this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||t)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,t=!0);let e=this.children;for(let n=0,r=e.length;n<r;n++)e[n].updateMatrixWorld(t)}updateWorldMatrix(t,e,n=!1){let r=this.parent;if(t===!0&&r!==null&&r.updateWorldMatrix(!0,!1),this.matrixAutoUpdate&&this.updateMatrix(),(this.matrixWorldNeedsUpdate||n)&&(this.matrixWorldAutoUpdate===!0&&(this.parent===null?this.matrixWorld.copy(this.matrix):this.matrixWorld.multiplyMatrices(this.parent.matrixWorld,this.matrix)),this.matrixWorldNeedsUpdate=!1,n=!0),e===!0){let s=this.children;for(let o=0,a=s.length;o<a;o++)s[o].updateWorldMatrix(!1,!0,n)}}toJSON(t){let e=t===void 0||typeof t=="string",n={};e&&(t={geometries:{},materials:{},textures:{},images:{},shapes:{},skeletons:{},animations:{},nodes:{}},n.metadata={version:4.7,type:"Object",generator:"Object3D.toJSON"});let r={};r.uuid=this.uuid,r.type=this.type,r.name=this.name,r.castShadow=this.castShadow,r.receiveShadow=this.receiveShadow,r.visible=this.visible,r.frustumCulled=this.frustumCulled,r.renderOrder=this.renderOrder,r.static=this.static,r.matrixAutoUpdate=this.matrixAutoUpdate,Object.keys(this.userData).length>0&&(r.userData=this.userData),r.layers=this.layers.mask,r.matrix=this.matrix.toArray(),r.up=this.up.toArray(),this.pivot!==null&&(r.pivot=this.pivot.toArray()),this.morphTargetDictionary!==void 0&&(r.morphTargetDictionary=Object.assign({},this.morphTargetDictionary)),this.morphTargetInfluences!==void 0&&(r.morphTargetInfluences=this.morphTargetInfluences.slice()),this.isInstancedMesh&&(r.type="InstancedMesh",r.count=this.count,r.instanceMatrix=this.instanceMatrix.toJSON(),this.instanceColor!==null&&(r.instanceColor=this.instanceColor.toJSON())),this.isBatchedMesh&&(r.type="BatchedMesh",r.perObjectFrustumCulled=this.perObjectFrustumCulled,r.sortObjects=this.sortObjects,r.drawRanges=this._drawRanges,r.reservedRanges=this._reservedRanges,r.geometryInfo=this._geometryInfo.map(a=>({...a,boundingBox:a.boundingBox?a.boundingBox.toJSON():void 0,boundingSphere:a.boundingSphere?a.boundingSphere.toJSON():void 0})),r.instanceInfo=this._instanceInfo.map(a=>({...a})),r.availableInstanceIds=this._availableInstanceIds.slice(),r.availableGeometryIds=this._availableGeometryIds.slice(),r.nextIndexStart=this._nextIndexStart,r.nextVertexStart=this._nextVertexStart,r.geometryCount=this._geometryCount,r.maxInstanceCount=this._maxInstanceCount,r.maxVertexCount=this._maxVertexCount,r.maxIndexCount=this._maxIndexCount,r.geometryInitialized=this._geometryInitialized,r.matricesTexture=this._matricesTexture.toJSON(t),r.indirectTexture=this._indirectTexture.toJSON(t),this._colorsTexture!==null&&(r.colorsTexture=this._colorsTexture.toJSON(t)),this.boundingSphere!==null&&(r.boundingSphere=this.boundingSphere.toJSON()),this.boundingBox!==null&&(r.boundingBox=this.boundingBox.toJSON()));function s(a,l){return a[l.uuid]===void 0&&(a[l.uuid]=l.toJSON(t)),l.uuid}if(this.isScene)this.background&&(this.background.isColor?r.background=this.background.toJSON():this.background.isTexture&&(r.background=this.background.toJSON(t).uuid)),this.environment&&this.environment.isTexture&&this.environment.isRenderTargetTexture!==!0&&(r.environment=this.environment.toJSON(t).uuid);else if(this.isMesh||this.isLine||this.isPoints){r.geometry=s(t.geometries,this.geometry);let a=this.geometry.parameters;if(a!==void 0&&a.shapes!==void 0){let l=a.shapes;if(Array.isArray(l))for(let c=0,h=l.length;c<h;c++){let d=l[c];s(t.shapes,d)}else s(t.shapes,l)}}if(this.isSkinnedMesh&&(r.bindMode=this.bindMode,r.bindMatrix=this.bindMatrix.toArray(),this.skeleton!==void 0&&(s(t.skeletons,this.skeleton),r.skeleton=this.skeleton.uuid)),this.material!==void 0)if(Array.isArray(this.material)){let a=[];for(let l=0,c=this.material.length;l<c;l++)a.push(s(t.materials,this.material[l]));r.material=a}else r.material=s(t.materials,this.material);if(this.children.length>0){r.children=[];for(let a=0;a<this.children.length;a++)r.children.push(this.children[a].toJSON(t).object)}if(this.animations.length>0){r.animations=[];for(let a=0;a<this.animations.length;a++){let l=this.animations[a];r.animations.push(s(t.animations,l))}}if(e){let a=o(t.geometries),l=o(t.materials),c=o(t.textures),h=o(t.images),d=o(t.shapes),u=o(t.skeletons),f=o(t.animations),p=o(t.nodes);a.length>0&&(n.geometries=a),l.length>0&&(n.materials=l),c.length>0&&(n.textures=c),h.length>0&&(n.images=h),d.length>0&&(n.shapes=d),u.length>0&&(n.skeletons=u),f.length>0&&(n.animations=f),p.length>0&&(n.nodes=p)}return n.object=r,n;function o(a){let l=[];for(let c in a){let h=a[c];delete h.metadata,l.push(h)}return l}}clone(t){return new this.constructor().copy(this,t)}copy(t,e=!0){if(this.name=t.name,this.up.copy(t.up),this.position.copy(t.position),this.rotation.order=t.rotation.order,this.quaternion.copy(t.quaternion),this.scale.copy(t.scale),this.pivot=t.pivot!==null?t.pivot.clone():null,this.matrix.copy(t.matrix),this.matrixWorld.copy(t.matrixWorld),this.matrixAutoUpdate=t.matrixAutoUpdate,this.matrixWorldAutoUpdate=t.matrixWorldAutoUpdate,this.matrixWorldNeedsUpdate=t.matrixWorldNeedsUpdate,this.layers.mask=t.layers.mask,this.visible=t.visible,this.castShadow=t.castShadow,this.receiveShadow=t.receiveShadow,this.frustumCulled=t.frustumCulled,this.renderOrder=t.renderOrder,this.static=t.static,this.animations=t.animations.slice(),this.userData=JSON.parse(JSON.stringify(t.userData)),e===!0)for(let n=0;n<t.children.length;n++){let r=t.children[n];this.add(r.clone())}return this}dispose(){this.dispatchEvent({type:"dispose"})}};sn.DEFAULT_UP=new w(0,1,0);sn.DEFAULT_MATRIX_AUTO_UPDATE=!0;sn.DEFAULT_MATRIX_WORLD_AUTO_UPDATE=!0;var fe=class extends sn{constructor(){super(),this.isGroup=!0,this.type="Group"}},n_={type:"move"},Or=class{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new fe,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new fe,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new w,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new w),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new fe,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new w,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new w,this._grip.eventsEnabled=!1),this._grip}dispatchEvent(t){return this._targetRay!==null&&this._targetRay.dispatchEvent(t),this._grip!==null&&this._grip.dispatchEvent(t),this._hand!==null&&this._hand.dispatchEvent(t),this}connect(t){if(t&&t.hand){let e=this._hand;if(e)for(let n of t.hand.values())this._getHandJoint(e,n)}return this.dispatchEvent({type:"connected",data:t}),this}disconnect(t){return this.dispatchEvent({type:"disconnected",data:t}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(t,e,n){let r=null,s=null,o=null,a=this._targetRay,l=this._grip,c=this._hand;if(t&&e.session.visibilityState!=="visible-blurred"){if(c&&t.hand){o=!0;for(let _ of t.hand.values()){let g=e.getJointPose(_,n),m=this._getHandJoint(c,_);g!==null&&(m.matrix.fromArray(g.transform.matrix),m.matrix.decompose(m.position,m.rotation,m.scale),m.matrixWorldNeedsUpdate=!0,m.jointRadius=g.radius),m.visible=g!==null}let h=c.joints["index-finger-tip"],d=c.joints["thumb-tip"],u=h.position.distanceTo(d.position),f=.02,p=.005;c.inputState.pinching&&u>f+p?(c.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:t.handedness,target:this})):!c.inputState.pinching&&u<=f-p&&(c.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:t.handedness,target:this}))}else l!==null&&t.gripSpace&&(s=e.getPose(t.gripSpace,n),s!==null&&(l.matrix.fromArray(s.transform.matrix),l.matrix.decompose(l.position,l.rotation,l.scale),l.matrixWorldNeedsUpdate=!0,s.linearVelocity?(l.hasLinearVelocity=!0,l.linearVelocity.copy(s.linearVelocity)):l.hasLinearVelocity=!1,s.angularVelocity?(l.hasAngularVelocity=!0,l.angularVelocity.copy(s.angularVelocity)):l.hasAngularVelocity=!1,l.eventsEnabled&&l.dispatchEvent({type:"gripUpdated",data:t,target:this})));a!==null&&(r=e.getPose(t.targetRaySpace,n),r===null&&s!==null&&(r=s),r!==null&&(a.matrix.fromArray(r.transform.matrix),a.matrix.decompose(a.position,a.rotation,a.scale),a.matrixWorldNeedsUpdate=!0,r.linearVelocity?(a.hasLinearVelocity=!0,a.linearVelocity.copy(r.linearVelocity)):a.hasLinearVelocity=!1,r.angularVelocity?(a.hasAngularVelocity=!0,a.angularVelocity.copy(r.angularVelocity)):a.hasAngularVelocity=!1,this.dispatchEvent(n_)))}return a!==null&&(a.visible=r!==null),l!==null&&(l.visible=s!==null),c!==null&&(c.visible=o!==null),this}_getHandJoint(t,e){if(t.joints[e.jointName]===void 0){let n=new fe;n.matrixAutoUpdate=!1,n.visible=!1,t.joints[e.jointName]=n,t.add(n)}return t.joints[e.jointName]}},Rf={aliceblue:15792383,antiquewhite:16444375,aqua:65535,aquamarine:8388564,azure:15794175,beige:16119260,bisque:16770244,black:0,blanchedalmond:16772045,blue:255,blueviolet:9055202,brown:10824234,burlywood:14596231,cadetblue:6266528,chartreuse:8388352,chocolate:13789470,coral:16744272,cornflowerblue:6591981,cornsilk:16775388,crimson:14423100,cyan:65535,darkblue:139,darkcyan:35723,darkgoldenrod:12092939,darkgray:11119017,darkgreen:25600,darkgrey:11119017,darkkhaki:12433259,darkmagenta:9109643,darkolivegreen:5597999,darkorange:16747520,darkorchid:10040012,darkred:9109504,darksalmon:15308410,darkseagreen:9419919,darkslateblue:4734347,darkslategray:3100495,darkslategrey:3100495,darkturquoise:52945,darkviolet:9699539,deeppink:16716947,deepskyblue:49151,dimgray:6908265,dimgrey:6908265,dodgerblue:2003199,firebrick:11674146,floralwhite:16775920,forestgreen:2263842,fuchsia:16711935,gainsboro:14474460,ghostwhite:16316671,gold:16766720,goldenrod:14329120,gray:8421504,green:32768,greenyellow:11403055,grey:8421504,honeydew:15794160,hotpink:16738740,indianred:13458524,indigo:4915330,ivory:16777200,khaki:15787660,lavender:15132410,lavenderblush:16773365,lawngreen:8190976,lemonchiffon:16775885,lightblue:11393254,lightcoral:15761536,lightcyan:14745599,lightgoldenrodyellow:16448210,lightgray:13882323,lightgreen:9498256,lightgrey:13882323,lightpink:16758465,lightsalmon:16752762,lightseagreen:2142890,lightskyblue:8900346,lightslategray:7833753,lightslategrey:7833753,lightsteelblue:11584734,lightyellow:16777184,lime:65280,limegreen:3329330,linen:16445670,magenta:16711935,maroon:8388608,mediumaquamarine:6737322,mediumblue:205,mediumorchid:12211667,mediumpurple:9662683,mediumseagreen:3978097,mediumslateblue:8087790,mediumspringgreen:64154,mediumturquoise:4772300,mediumvioletred:13047173,midnightblue:1644912,mintcream:16121850,mistyrose:16770273,moccasin:16770229,navajowhite:16768685,navy:128,oldlace:16643558,olive:8421376,olivedrab:7048739,orange:16753920,orangered:16729344,orchid:14315734,palegoldenrod:15657130,palegreen:10025880,paleturquoise:11529966,palevioletred:14381203,papayawhip:16773077,peachpuff:16767673,peru:13468991,pink:16761035,plum:14524637,powderblue:11591910,purple:8388736,rebeccapurple:6697881,red:16711680,rosybrown:12357519,royalblue:4286945,saddlebrown:9127187,salmon:16416882,sandybrown:16032864,seagreen:3050327,seashell:16774638,sienna:10506797,silver:12632256,skyblue:8900331,slateblue:6970061,slategray:7372944,slategrey:7372944,snow:16775930,springgreen:65407,steelblue:4620980,tan:13808780,teal:32896,thistle:14204888,tomato:16737095,turquoise:4251856,violet:15631086,wheat:16113331,white:16777215,whitesmoke:16119285,yellow:16776960,yellowgreen:10145074},bi={h:0,s:0,l:0},Co={h:0,s:0,l:0};function Oc(i,t,e){return e<0&&(e+=1),e>1&&(e-=1),e<1/6?i+(t-i)*6*e:e<1/2?t:e<2/3?i+(t-i)*6*(2/3-e):i}var it=class{constructor(t,e,n){return this.isColor=!0,this.r=1,this.g=1,this.b=1,this.set(t,e,n)}set(t,e,n){if(e===void 0&&n===void 0){let r=t;r&&r.isColor?this.copy(r):typeof r=="number"?this.setHex(r):typeof r=="string"&&this.setStyle(r)}else this.setRGB(t,e,n);return this}setScalar(t){return this.r=t,this.g=t,this.b=t,this}setHex(t,e=we){return t=Math.floor(t),this.r=(t>>16&255)/255,this.g=(t>>8&255)/255,this.b=(t&255)/255,Xt.colorSpaceToWorking(this,e),this}setRGB(t,e,n,r=Xt.workingColorSpace){return this.r=t,this.g=e,this.b=n,Xt.colorSpaceToWorking(this,r),this}setHSL(t,e,n,r=Xt.workingColorSpace){if(t=Fh(t,1),e=Nt(e,0,1),n=Nt(n,0,1),e===0)this.r=this.g=this.b=n;else{let s=n<=.5?n*(1+e):n+e-n*e,o=2*n-s;this.r=Oc(o,s,t+1/3),this.g=Oc(o,s,t),this.b=Oc(o,s,t-1/3)}return Xt.colorSpaceToWorking(this,r),this}setStyle(t,e=we){function n(s){s!==void 0&&parseFloat(s)<1&&Ct("Color: Alpha component of "+t+" will be ignored.")}let r;if(r=/^(\w+)\(([^\)]*)\)/.exec(t)){let s,o=r[1],a=r[2];switch(o){case"rgb":case"rgba":if(s=/^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return n(s[4]),this.setRGB(Math.min(255,parseInt(s[1],10))/255,Math.min(255,parseInt(s[2],10))/255,Math.min(255,parseInt(s[3],10))/255,e);if(s=/^\s*(\d+)\%\s*,\s*(\d+)\%\s*,\s*(\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return n(s[4]),this.setRGB(Math.min(100,parseInt(s[1],10))/100,Math.min(100,parseInt(s[2],10))/100,Math.min(100,parseInt(s[3],10))/100,e);break;case"hsl":case"hsla":if(s=/^\s*(\d*\.?\d+)\s*,\s*(\d*\.?\d+)\%\s*,\s*(\d*\.?\d+)\%\s*(?:,\s*(\d*\.?\d+)\s*)?$/.exec(a))return n(s[4]),this.setHSL(parseFloat(s[1])/360,parseFloat(s[2])/100,parseFloat(s[3])/100,e);break;default:Ct("Color: Unknown color model "+t)}}else if(r=/^\#([A-Fa-f\d]+)$/.exec(t)){let s=r[1],o=s.length;if(o===3)return this.setRGB(parseInt(s.charAt(0),16)/15,parseInt(s.charAt(1),16)/15,parseInt(s.charAt(2),16)/15,e);if(o===6)return this.setHex(parseInt(s,16),e);Ct("Color: Invalid hex color "+t)}else if(t&&t.length>0)return this.setColorName(t,e);return this}setColorName(t,e=we){let n=Rf[t.toLowerCase()];return n!==void 0?this.setHex(n,e):Ct("Color: Unknown color "+t),this}clone(){return new this.constructor(this.r,this.g,this.b)}copy(t){return this.r=t.r,this.g=t.g,this.b=t.b,this}copySRGBToLinear(t){return this.r=ii(t.r),this.g=ii(t.g),this.b=ii(t.b),this}copyLinearToSRGB(t){return this.r=Rr(t.r),this.g=Rr(t.g),this.b=Rr(t.b),this}convertSRGBToLinear(){return this.copySRGBToLinear(this),this}convertLinearToSRGB(){return this.copyLinearToSRGB(this),this}getHex(t=we){return Xt.workingToColorSpace(Xe.copy(this),t),Math.round(Nt(Xe.r*255,0,255))*65536+Math.round(Nt(Xe.g*255,0,255))*256+Math.round(Nt(Xe.b*255,0,255))}getHexString(t=we){return("000000"+this.getHex(t).toString(16)).slice(-6)}getHSL(t,e=Xt.workingColorSpace){Xt.workingToColorSpace(Xe.copy(this),e);let n=Xe.r,r=Xe.g,s=Xe.b,o=Math.max(n,r,s),a=Math.min(n,r,s),l,c,h=(a+o)/2;if(a===o)l=0,c=0;else{let d=o-a;switch(c=h<=.5?d/(o+a):d/(2-o-a),o){case n:l=(r-s)/d+(r<s?6:0);break;case r:l=(s-n)/d+2;break;case s:l=(n-r)/d+4;break}l/=6}return t.h=l,t.s=c,t.l=h,t}getRGB(t,e=Xt.workingColorSpace){return Xt.workingToColorSpace(Xe.copy(this),e),t.r=Xe.r,t.g=Xe.g,t.b=Xe.b,t}getStyle(t=we){Xt.workingToColorSpace(Xe.copy(this),t);let e=Xe.r,n=Xe.g,r=Xe.b;return t!==we?`color(${t} ${e.toFixed(3)} ${n.toFixed(3)} ${r.toFixed(3)})`:`rgb(${Math.round(e*255)},${Math.round(n*255)},${Math.round(r*255)})`}offsetHSL(t,e,n){return this.getHSL(bi),this.setHSL(bi.h+t,bi.s+e,bi.l+n)}add(t){return this.r+=t.r,this.g+=t.g,this.b+=t.b,this}addColors(t,e){return this.r=t.r+e.r,this.g=t.g+e.g,this.b=t.b+e.b,this}addScalar(t){return this.r+=t,this.g+=t,this.b+=t,this}sub(t){return this.r=Math.max(0,this.r-t.r),this.g=Math.max(0,this.g-t.g),this.b=Math.max(0,this.b-t.b),this}multiply(t){return this.r*=t.r,this.g*=t.g,this.b*=t.b,this}multiplyScalar(t){return this.r*=t,this.g*=t,this.b*=t,this}lerp(t,e){return this.r+=(t.r-this.r)*e,this.g+=(t.g-this.g)*e,this.b+=(t.b-this.b)*e,this}lerpColors(t,e,n){return this.r=t.r+(e.r-t.r)*n,this.g=t.g+(e.g-t.g)*n,this.b=t.b+(e.b-t.b)*n,this}lerpHSL(t,e){this.getHSL(bi),t.getHSL(Co);let n=gs(bi.h,Co.h,e),r=gs(bi.s,Co.s,e),s=gs(bi.l,Co.l,e);return this.setHSL(n,r,s),this}setFromVector3(t){return this.r=t.x,this.g=t.y,this.b=t.z,this}applyMatrix3(t){let e=this.r,n=this.g,r=this.b,s=t.elements;return this.r=s[0]*e+s[3]*n+s[6]*r,this.g=s[1]*e+s[4]*n+s[7]*r,this.b=s[2]*e+s[5]*n+s[8]*r,this}equals(t){return t.r===this.r&&t.g===this.g&&t.b===this.b}fromArray(t,e=0){return this.r=t[e],this.g=t[e+1],this.b=t[e+2],this}toArray(t=[],e=0){return t[e]=this.r,t[e+1]=this.g,t[e+2]=this.b,t}fromBufferAttribute(t,e){return this.r=t.getX(e),this.g=t.getY(e),this.b=t.getZ(e),this}toJSON(){return this.getHex()}*[Symbol.iterator](){yield this.r,yield this.g,yield this.b}},Xe=new it;it.NAMES=Rf;var ws=class extends sn{constructor(){super(),this.isScene=!0,this.type="Scene",this.background=null,this.environment=null,this.fog=null,this.backgroundBlurriness=0,this.backgroundIntensity=1,this.backgroundRotation=new _e,this.environmentIntensity=1,this.environmentRotation=new _e,this.overrideMaterial=null,typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}copy(t,e){return super.copy(t,e),t.background!==null&&(this.background=t.background.clone()),t.environment!==null&&(this.environment=t.environment.clone()),t.fog!==null&&(this.fog=t.fog.clone()),this.backgroundBlurriness=t.backgroundBlurriness,this.backgroundIntensity=t.backgroundIntensity,this.backgroundRotation.copy(t.backgroundRotation),this.environmentIntensity=t.environmentIntensity,this.environmentRotation.copy(t.environmentRotation),t.overrideMaterial!==null&&(this.overrideMaterial=t.overrideMaterial.clone()),this.matrixAutoUpdate=t.matrixAutoUpdate,this}toJSON(t){let e=super.toJSON(t);return this.fog!==null&&(e.object.fog=this.fog.toJSON()),e.object.backgroundBlurriness=this.backgroundBlurriness,e.object.backgroundIntensity=this.backgroundIntensity,e.object.backgroundRotation=this.backgroundRotation.toArray(),e.object.environmentIntensity=this.environmentIntensity,e.object.environmentRotation=this.environmentRotation.toArray(),e}},wn=new w,Qn=new w,Nc=new w,ti=new w,gr=new w,_r=new w,wd=new w,Uc=new w,Bc=new w,kc=new w,Hc=new ie,zc=new ie,Vc=new ie,Si=class i{constructor(t=new w,e=new w,n=new w){this.a=t,this.b=e,this.c=n}static getNormal(t,e,n,r){r.subVectors(n,e),wn.subVectors(t,e),r.cross(wn);let s=r.lengthSq();return s>0?r.multiplyScalar(1/Math.sqrt(s)):r.set(0,0,0)}static getBarycoord(t,e,n,r,s){wn.subVectors(r,e),Qn.subVectors(n,e),Nc.subVectors(t,e);let o=wn.dot(wn),a=wn.dot(Qn),l=wn.dot(Nc),c=Qn.dot(Qn),h=Qn.dot(Nc),d=o*c-a*a;if(d===0)return s.set(0,0,0),null;let u=1/d,f=(c*l-a*h)*u,p=(o*h-a*l)*u;return s.set(1-f-p,p,f)}static containsPoint(t,e,n,r){return this.getBarycoord(t,e,n,r,ti)===null?!1:ti.x>=0&&ti.y>=0&&ti.x+ti.y<=1}static getInterpolation(t,e,n,r,s,o,a,l){return this.getBarycoord(t,e,n,r,ti)===null?(l.x=0,l.y=0,"z"in l&&(l.z=0),"w"in l&&(l.w=0),null):(l.setScalar(0),l.addScaledVector(s,ti.x),l.addScaledVector(o,ti.y),l.addScaledVector(a,ti.z),l)}static getInterpolatedAttribute(t,e,n,r,s,o){return Hc.setScalar(0),zc.setScalar(0),Vc.setScalar(0),Hc.fromBufferAttribute(t,e),zc.fromBufferAttribute(t,n),Vc.fromBufferAttribute(t,r),o.setScalar(0),o.addScaledVector(Hc,s.x),o.addScaledVector(zc,s.y),o.addScaledVector(Vc,s.z),o}static isFrontFacing(t,e,n,r){return wn.subVectors(n,e),Qn.subVectors(t,e),wn.cross(Qn).dot(r)<0}set(t,e,n){return this.a.copy(t),this.b.copy(e),this.c.copy(n),this}setFromPointsAndIndices(t,e,n,r){return this.a.copy(t[e]),this.b.copy(t[n]),this.c.copy(t[r]),this}setFromAttributeAndIndices(t,e,n,r){return this.a.fromBufferAttribute(t,e),this.b.fromBufferAttribute(t,n),this.c.fromBufferAttribute(t,r),this}clone(){return new this.constructor().copy(this)}copy(t){return this.a.copy(t.a),this.b.copy(t.b),this.c.copy(t.c),this}getArea(){return wn.subVectors(this.c,this.b),Qn.subVectors(this.a,this.b),wn.cross(Qn).length()*.5}getMidpoint(t){return t.addVectors(this.a,this.b).add(this.c).multiplyScalar(1/3)}getNormal(t){return i.getNormal(this.a,this.b,this.c,t)}getPlane(t){return t.setFromCoplanarPoints(this.a,this.b,this.c)}getBarycoord(t,e){return i.getBarycoord(t,this.a,this.b,this.c,e)}getInterpolation(t,e,n,r,s){return i.getInterpolation(t,this.a,this.b,this.c,e,n,r,s)}containsPoint(t){return i.containsPoint(t,this.a,this.b,this.c)}isFrontFacing(t){return i.isFrontFacing(this.a,this.b,this.c,t)}intersectsBox(t){return t.intersectsTriangle(this)}closestPointToPoint(t,e){let n=this.a,r=this.b,s=this.c,o,a;gr.subVectors(r,n),_r.subVectors(s,n),Uc.subVectors(t,n);let l=gr.dot(Uc),c=_r.dot(Uc);if(l<=0&&c<=0)return e.copy(n);Bc.subVectors(t,r);let h=gr.dot(Bc),d=_r.dot(Bc);if(h>=0&&d<=h)return e.copy(r);let u=l*d-h*c;if(u<=0&&l>=0&&h<=0)return o=l/(l-h),e.copy(n).addScaledVector(gr,o);kc.subVectors(t,s);let f=gr.dot(kc),p=_r.dot(kc);if(p>=0&&f<=p)return e.copy(s);let _=f*c-l*p;if(_<=0&&c>=0&&p<=0)return a=c/(c-p),e.copy(n).addScaledVector(_r,a);let g=h*p-f*d;if(g<=0&&d-h>=0&&f-p>=0)return wd.subVectors(s,r),a=(d-h)/(d-h+(f-p)),e.copy(r).addScaledVector(wd,a);let m=1/(g+_+u);return o=_*m,a=u*m,e.copy(n).addScaledVector(gr,o).addScaledVector(_r,a)}equals(t){return t.a.equals(this.a)&&t.b.equals(this.b)&&t.c.equals(this.c)}},re=class{constructor(t=new w(1/0,1/0,1/0),e=new w(-1/0,-1/0,-1/0)){this.isBox3=!0,this.min=t,this.max=e}set(t,e){return this.min.copy(t),this.max.copy(e),this}setFromArray(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e+=3)this.expandByPoint(An.fromArray(t,e));return this}setFromBufferAttribute(t){this.makeEmpty();for(let e=0,n=t.count;e<n;e++)this.expandByPoint(An.fromBufferAttribute(t,e));return this}setFromPoints(t){this.makeEmpty();for(let e=0,n=t.length;e<n;e++)this.expandByPoint(t[e]);return this}setFromCenterAndSize(t,e){let n=An.copy(e).multiplyScalar(.5);return this.min.copy(t).sub(n),this.max.copy(t).add(n),this}setFromObject(t,e=!1){return this.makeEmpty(),this.expandByObject(t,e)}clone(){return new this.constructor().copy(this)}copy(t){return this.min.copy(t.min),this.max.copy(t.max),this}makeEmpty(){return this.min.x=this.min.y=this.min.z=1/0,this.max.x=this.max.y=this.max.z=-1/0,this}isEmpty(){return this.max.x<this.min.x||this.max.y<this.min.y||this.max.z<this.min.z}getCenter(t){return this.isEmpty()?t.set(0,0,0):t.addVectors(this.min,this.max).multiplyScalar(.5)}getSize(t){return this.isEmpty()?t.set(0,0,0):t.subVectors(this.max,this.min)}expandByPoint(t){return this.min.min(t),this.max.max(t),this}expandByVector(t){return this.min.sub(t),this.max.add(t),this}expandByScalar(t){return this.min.addScalar(-t),this.max.addScalar(t),this}expandByObject(t,e=!1){t.updateWorldMatrix(!1,!1);let n=t.geometry;if(n!==void 0){let s=n.getAttribute("position");if(e===!0&&s!==void 0&&t.isInstancedMesh!==!0)for(let o=0,a=s.count;o<a;o++)t.isMesh===!0?t.getVertexPosition(o,An):An.fromBufferAttribute(s,o),An.applyMatrix4(t.matrixWorld),this.expandByPoint(An);else t.boundingBox!==void 0?(t.boundingBox===null&&t.computeBoundingBox(),Po.copy(t.boundingBox)):(n.boundingBox===null&&n.computeBoundingBox(),Po.copy(n.boundingBox)),Po.applyMatrix4(t.matrixWorld),this.union(Po)}let r=t.children;for(let s=0,o=r.length;s<o;s++)this.expandByObject(r[s],e);return this}containsPoint(t){return t.x>=this.min.x&&t.x<=this.max.x&&t.y>=this.min.y&&t.y<=this.max.y&&t.z>=this.min.z&&t.z<=this.max.z}containsBox(t){return this.min.x<=t.min.x&&t.max.x<=this.max.x&&this.min.y<=t.min.y&&t.max.y<=this.max.y&&this.min.z<=t.min.z&&t.max.z<=this.max.z}getParameter(t,e){return e.set((t.x-this.min.x)/(this.max.x-this.min.x),(t.y-this.min.y)/(this.max.y-this.min.y),(t.z-this.min.z)/(this.max.z-this.min.z))}intersectsBox(t){return t.max.x>=this.min.x&&t.min.x<=this.max.x&&t.max.y>=this.min.y&&t.min.y<=this.max.y&&t.max.z>=this.min.z&&t.min.z<=this.max.z}intersectsSphere(t){return this.clampPoint(t.center,An),An.distanceToSquared(t.center)<=t.radius*t.radius}intersectsPlane(t){let e,n;return t.normal.x>0?(e=t.normal.x*this.min.x,n=t.normal.x*this.max.x):(e=t.normal.x*this.max.x,n=t.normal.x*this.min.x),t.normal.y>0?(e+=t.normal.y*this.min.y,n+=t.normal.y*this.max.y):(e+=t.normal.y*this.max.y,n+=t.normal.y*this.min.y),t.normal.z>0?(e+=t.normal.z*this.min.z,n+=t.normal.z*this.max.z):(e+=t.normal.z*this.max.z,n+=t.normal.z*this.min.z),e<=-t.constant&&n>=-t.constant}intersectsTriangle(t){if(this.isEmpty())return!1;this.getCenter(hs),Io.subVectors(this.max,hs),xr.subVectors(t.a,hs),br.subVectors(t.b,hs),yr.subVectors(t.c,hs),yi.subVectors(br,xr),vi.subVectors(yr,br),Vi.subVectors(xr,yr);let e=[0,-yi.z,yi.y,0,-vi.z,vi.y,0,-Vi.z,Vi.y,yi.z,0,-yi.x,vi.z,0,-vi.x,Vi.z,0,-Vi.x,-yi.y,yi.x,0,-vi.y,vi.x,0,-Vi.y,Vi.x,0];return!Gc(e,xr,br,yr,Io)||(e=[1,0,0,0,1,0,0,0,1],!Gc(e,xr,br,yr,Io))?!1:(Lo.crossVectors(yi,vi),e=[Lo.x,Lo.y,Lo.z],Gc(e,xr,br,yr,Io))}clampPoint(t,e){return e.copy(t).clamp(this.min,this.max)}distanceToPoint(t){return this.clampPoint(t,An).distanceTo(t)}getBoundingSphere(t){return this.isEmpty()?t.makeEmpty():(this.getCenter(t.center),t.radius=this.getSize(An).length()*.5),t}intersect(t){return this.min.max(t.min),this.max.min(t.max),this.isEmpty()&&this.makeEmpty(),this}union(t){return this.min.min(t.min),this.max.max(t.max),this}applyMatrix4(t){return this.isEmpty()?this:(ei[0].set(this.min.x,this.min.y,this.min.z).applyMatrix4(t),ei[1].set(this.min.x,this.min.y,this.max.z).applyMatrix4(t),ei[2].set(this.min.x,this.max.y,this.min.z).applyMatrix4(t),ei[3].set(this.min.x,this.max.y,this.max.z).applyMatrix4(t),ei[4].set(this.max.x,this.min.y,this.min.z).applyMatrix4(t),ei[5].set(this.max.x,this.min.y,this.max.z).applyMatrix4(t),ei[6].set(this.max.x,this.max.y,this.min.z).applyMatrix4(t),ei[7].set(this.max.x,this.max.y,this.max.z).applyMatrix4(t),this.setFromPoints(ei),this)}translate(t){return this.min.add(t),this.max.add(t),this}equals(t){return t.min.equals(this.min)&&t.max.equals(this.max)}toJSON(){return{min:this.min.toArray(),max:this.max.toArray()}}fromJSON(t){return this.min.fromArray(t.min),this.max.fromArray(t.max),this}},ei=[new w,new w,new w,new w,new w,new w,new w,new w],An=new w,Po=new re,xr=new w,br=new w,yr=new w,yi=new w,vi=new w,Vi=new w,hs=new w,Io=new w,Lo=new w,Gi=new w;function Gc(i,t,e,n,r){for(let s=0,o=i.length-3;s<=o;s+=3){Gi.fromArray(i,s);let a=r.x*Math.abs(Gi.x)+r.y*Math.abs(Gi.y)+r.z*Math.abs(Gi.z),l=t.dot(Gi),c=e.dot(Gi),h=n.dot(Gi);if(Math.max(-Math.max(l,c,h),Math.min(l,c,h))>a)return!1}return!0}var Pe=new w,Do=new xt,i_=0,oe=class extends Wn{constructor(t,e,n=!1){if(super(),Array.isArray(t))throw new TypeError("THREE.BufferAttribute: array should be a Typed Array.");this.isBufferAttribute=!0,Object.defineProperty(this,"id",{value:i_++}),this.name="",this.array=t,this.itemSize=e,this.count=t!==void 0?t.length/e:0,this.normalized=n,this.usage=Lh,this.updateRanges=[],this.gpuType=On,this.version=0}onUploadCallback(){}set needsUpdate(t){t===!0&&this.version++}setUsage(t){return this.usage=t,this}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}copy(t){return this.name=t.name,this.array=new t.array.constructor(t.array),this.itemSize=t.itemSize,this.count=t.count,this.normalized=t.normalized,this.usage=t.usage,this.gpuType=t.gpuType,this}copyAt(t,e,n){t*=this.itemSize,n*=e.itemSize;for(let r=0,s=this.itemSize;r<s;r++)this.array[t+r]=e.array[n+r];return this}copyArray(t){return this.array.set(t),this}applyMatrix3(t){if(this.itemSize===2)for(let e=0,n=this.count;e<n;e++)Do.fromBufferAttribute(this,e),Do.applyMatrix3(t),this.setXY(e,Do.x,Do.y);else if(this.itemSize===3)for(let e=0,n=this.count;e<n;e++)Pe.fromBufferAttribute(this,e),Pe.applyMatrix3(t),this.setXYZ(e,Pe.x,Pe.y,Pe.z);return this}applyMatrix4(t){for(let e=0,n=this.count;e<n;e++)Pe.fromBufferAttribute(this,e),Pe.applyMatrix4(t),this.setXYZ(e,Pe.x,Pe.y,Pe.z);return this}applyNormalMatrix(t){for(let e=0,n=this.count;e<n;e++)Pe.fromBufferAttribute(this,e),Pe.applyNormalMatrix(t),this.setXYZ(e,Pe.x,Pe.y,Pe.z);return this}transformDirection(t){for(let e=0,n=this.count;e<n;e++)Pe.fromBufferAttribute(this,e),Pe.transformDirection(t),this.setXYZ(e,Pe.x,Pe.y,Pe.z);return this}set(t,e=0){return this.array.set(t,e),this}getComponent(t,e){let n=this.array[t*this.itemSize+e];return this.normalized&&(n=Cn(n,this.array)),n}setComponent(t,e,n){return this.normalized&&(n=ne(n,this.array)),this.array[t*this.itemSize+e]=n,this}getX(t){let e=this.array[t*this.itemSize];return this.normalized&&(e=Cn(e,this.array)),e}setX(t,e){return this.normalized&&(e=ne(e,this.array)),this.array[t*this.itemSize]=e,this}getY(t){let e=this.array[t*this.itemSize+1];return this.normalized&&(e=Cn(e,this.array)),e}setY(t,e){return this.normalized&&(e=ne(e,this.array)),this.array[t*this.itemSize+1]=e,this}getZ(t){let e=this.array[t*this.itemSize+2];return this.normalized&&(e=Cn(e,this.array)),e}setZ(t,e){return this.normalized&&(e=ne(e,this.array)),this.array[t*this.itemSize+2]=e,this}getW(t){let e=this.array[t*this.itemSize+3];return this.normalized&&(e=Cn(e,this.array)),e}setW(t,e){return this.normalized&&(e=ne(e,this.array)),this.array[t*this.itemSize+3]=e,this}setXY(t,e,n){return t*=this.itemSize,this.normalized&&(e=ne(e,this.array),n=ne(n,this.array)),this.array[t+0]=e,this.array[t+1]=n,this}setXYZ(t,e,n,r){return t*=this.itemSize,this.normalized&&(e=ne(e,this.array),n=ne(n,this.array),r=ne(r,this.array)),this.array[t+0]=e,this.array[t+1]=n,this.array[t+2]=r,this}setXYZW(t,e,n,r,s){return t*=this.itemSize,this.normalized&&(e=ne(e,this.array),n=ne(n,this.array),r=ne(r,this.array),s=ne(s,this.array)),this.array[t+0]=e,this.array[t+1]=n,this.array[t+2]=r,this.array[t+3]=s,this}onUpload(t){return this.onUploadCallback=t,this}clone(){return new this.constructor(this.array,this.itemSize).copy(this)}toJSON(){let t={itemSize:this.itemSize,type:this.array.constructor.name,array:Array.from(this.array),normalized:this.normalized};return t.name=this.name,t.usage=this.usage,t.gpuType=this.gpuType,t}dispose(){this.dispatchEvent({type:"dispose"})}};var qi=class extends oe{constructor(t,e,n){super(new Uint16Array(t),e,n)}};var As=class extends oe{constructor(t,e,n){super(new Uint32Array(t),e,n)}};var pe=class extends oe{constructor(t,e,n){super(new Float32Array(t),e,n)}},r_=new re,us=new w,Wc=new w,on=class{constructor(t=new w,e=-1){this.isSphere=!0,this.center=t,this.radius=e}set(t,e){return this.center.copy(t),this.radius=e,this}setFromPoints(t,e){let n=this.center;e!==void 0?n.copy(e):r_.setFromPoints(t).getCenter(n);let r=0;for(let s=0,o=t.length;s<o;s++)r=Math.max(r,n.distanceToSquared(t[s]));return this.radius=Math.sqrt(r),this}copy(t){return this.center.copy(t.center),this.radius=t.radius,this}isEmpty(){return this.radius<0}makeEmpty(){return this.center.set(0,0,0),this.radius=-1,this}containsPoint(t){return t.distanceToSquared(this.center)<=this.radius*this.radius}distanceToPoint(t){return t.distanceTo(this.center)-this.radius}intersectsSphere(t){let e=this.radius+t.radius;return t.center.distanceToSquared(this.center)<=e*e}intersectsBox(t){return t.intersectsSphere(this)}intersectsPlane(t){return Math.abs(t.distanceToPoint(this.center))<=this.radius}clampPoint(t,e){let n=this.center.distanceToSquared(t);return e.copy(t),n>this.radius*this.radius&&(e.sub(this.center).normalize(),e.multiplyScalar(this.radius).add(this.center)),e}getBoundingBox(t){return this.isEmpty()?(t.makeEmpty(),t):(t.set(this.center,this.center),t.expandByScalar(this.radius),t)}applyMatrix4(t){return this.center.applyMatrix4(t),this.radius=this.radius*t.getMaxScaleOnAxis(),this}translate(t){return this.center.add(t),this}expandByPoint(t){if(this.isEmpty())return this.center.copy(t),this.radius=0,this;us.subVectors(t,this.center);let e=us.lengthSq();if(e>this.radius*this.radius){let n=Math.sqrt(e),r=(n-this.radius)*.5;this.center.addScaledVector(us,r/n),this.radius+=r}return this}union(t){return t.isEmpty()?this:this.isEmpty()?(this.copy(t),this):(this.center.equals(t.center)===!0?this.radius=Math.max(this.radius,t.radius):(Wc.subVectors(t.center,this.center).setLength(t.radius),this.expandByPoint(us.copy(t.center).add(Wc)),this.expandByPoint(us.copy(t.center).sub(Wc))),this)}equals(t){return t.center.equals(this.center)&&t.radius===this.radius}clone(){return new this.constructor().copy(this)}toJSON(){return{radius:this.radius,center:this.center.toArray()}}fromJSON(t){return this.radius=t.radius,this.center.fromArray(t.center),this}},s_=0,bn=new Dt,jc=new sn,vr=new w,hn=new re,ds=new re,Ue=new w,ae=class i extends Wn{constructor(){super(),this.isBufferGeometry=!0,Object.defineProperty(this,"id",{value:s_++}),this.uuid=Vn(),this.name="",this.type="BufferGeometry",this.index=null,this.indirect=null,this.indirectOffset=0,this.attributes={},this.morphAttributes={},this.morphTargetsRelative=!1,this.groups=[],this.boundingBox=null,this.boundingSphere=null,this.drawRange={start:0,count:1/0},this.userData={},this._transformed=!1}getIndex(){return this.index}setIndex(t){return Array.isArray(t)?this.index=new(Cg(t)?As:qi)(t,1):this.index=t,this}setIndirect(t,e=0){return this.indirect=t,this.indirectOffset=e,this}getIndirect(){return this.indirect}getAttribute(t){return this.attributes[t]}setAttribute(t,e){return this.attributes[t]=e,this}deleteAttribute(t){return delete this.attributes[t],this}hasAttribute(t){return this.attributes[t]!==void 0}addGroup(t,e,n=0){this.groups.push({start:t,count:e,materialIndex:n})}clearGroups(){this.groups=[]}setDrawRange(t,e){this.drawRange.start=t,this.drawRange.count=e}applyMatrix4(t){let e=this.attributes.position;e!==void 0&&(e.applyMatrix4(t),e.needsUpdate=!0);let n=this.attributes.normal;if(n!==void 0){let s=new Ft().getNormalMatrix(t);n.applyNormalMatrix(s),n.needsUpdate=!0}let r=this.attributes.tangent;return r!==void 0&&(r.transformDirection(t),r.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this._transformed=!0,this}applyQuaternion(t){return bn.makeRotationFromQuaternion(t),this.applyMatrix4(bn),this}rotateX(t){return bn.makeRotationX(t),this.applyMatrix4(bn),this}rotateY(t){return bn.makeRotationY(t),this.applyMatrix4(bn),this}rotateZ(t){return bn.makeRotationZ(t),this.applyMatrix4(bn),this}translate(t,e,n){return bn.makeTranslation(t,e,n),this.applyMatrix4(bn),this}scale(t,e,n){return bn.makeScale(t,e,n),this.applyMatrix4(bn),this}lookAt(t){return jc.lookAt(t),jc.updateMatrix(),this.applyMatrix4(jc.matrix),this}center(){return this.computeBoundingBox(),this.boundingBox.getCenter(vr).negate(),this.translate(vr.x,vr.y,vr.z),this}setFromPoints(t){let e=this.getAttribute("position");if(e===void 0){let n=[];for(let r=0,s=t.length;r<s;r++){let o=t[r];n.push(o.x,o.y,o.z||0)}this.setAttribute("position",new pe(n,3))}else{let n=Math.min(t.length,e.count);for(let r=0;r<n;r++){let s=t[r];e.setXYZ(r,s.x,s.y,s.z||0)}t.length>e.count&&Ct("BufferGeometry: Buffer size too small for points data. Use .dispose() and create a new geometry."),e.needsUpdate=!0}return this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new re);let t=this.attributes.position,e=this.morphAttributes.position;if(t&&t.isGLBufferAttribute){It("BufferGeometry.computeBoundingBox(): GLBufferAttribute requires a manual bounding box.",this),this.boundingBox.set(new w(-1/0,-1/0,-1/0),new w(1/0,1/0,1/0));return}if(t!==void 0){if(this.boundingBox.setFromBufferAttribute(t),e)for(let n=0,r=e.length;n<r;n++){let s=e[n];hn.setFromBufferAttribute(s),this.morphTargetsRelative?(Ue.addVectors(this.boundingBox.min,hn.min),this.boundingBox.expandByPoint(Ue),Ue.addVectors(this.boundingBox.max,hn.max),this.boundingBox.expandByPoint(Ue)):(this.boundingBox.expandByPoint(hn.min),this.boundingBox.expandByPoint(hn.max))}}else this.boundingBox.makeEmpty();(isNaN(this.boundingBox.min.x)||isNaN(this.boundingBox.min.y)||isNaN(this.boundingBox.min.z))&&It('BufferGeometry.computeBoundingBox(): Computed min/max have NaN values. The "position" attribute is likely to have NaN values.',this)}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new on);let t=this.attributes.position,e=this.morphAttributes.position;if(t&&t.isGLBufferAttribute){It("BufferGeometry.computeBoundingSphere(): GLBufferAttribute requires a manual bounding sphere.",this),this.boundingSphere.set(new w,1/0);return}if(t){let n=this.boundingSphere.center;if(hn.setFromBufferAttribute(t),e)for(let s=0,o=e.length;s<o;s++){let a=e[s];ds.setFromBufferAttribute(a),this.morphTargetsRelative?(Ue.addVectors(hn.min,ds.min),hn.expandByPoint(Ue),Ue.addVectors(hn.max,ds.max),hn.expandByPoint(Ue)):(hn.expandByPoint(ds.min),hn.expandByPoint(ds.max))}hn.getCenter(n);let r=0;for(let s=0,o=t.count;s<o;s++)Ue.fromBufferAttribute(t,s),r=Math.max(r,n.distanceToSquared(Ue));if(e)for(let s=0,o=e.length;s<o;s++){let a=e[s],l=this.morphTargetsRelative;for(let c=0,h=a.count;c<h;c++)Ue.fromBufferAttribute(a,c),l&&(vr.fromBufferAttribute(t,c),Ue.add(vr)),r=Math.max(r,n.distanceToSquared(Ue))}this.boundingSphere.radius=Math.sqrt(r),isNaN(this.boundingSphere.radius)&&It('BufferGeometry.computeBoundingSphere(): Computed radius is NaN. The "position" attribute is likely to have NaN values.',this)}}computeTangents(){let t=this.index,e=this.attributes;if(t===null||e.position===void 0||e.normal===void 0||e.uv===void 0){It("BufferGeometry: .computeTangents() failed. Missing required attributes (index, position, normal or uv)");return}let n=e.position,r=e.normal,s=e.uv,o=this.getAttribute("tangent");(o===void 0||o.count!==n.count)&&(o=new oe(new Float32Array(4*n.count),4),this.setAttribute("tangent",o));let a=[],l=[];for(let y=0;y<n.count;y++)a[y]=new w,l[y]=new w;let c=new w,h=new w,d=new w,u=new xt,f=new xt,p=new xt,_=new w,g=new w;function m(y,A,P){c.fromBufferAttribute(n,y),h.fromBufferAttribute(n,A),d.fromBufferAttribute(n,P),u.fromBufferAttribute(s,y),f.fromBufferAttribute(s,A),p.fromBufferAttribute(s,P),h.sub(c),d.sub(c),f.sub(u),p.sub(u);let F=1/(f.x*p.y-p.x*f.y);isFinite(F)&&(_.copy(h).multiplyScalar(p.y).addScaledVector(d,-f.y).multiplyScalar(F),g.copy(d).multiplyScalar(f.x).addScaledVector(h,-p.x).multiplyScalar(F),a[y].add(_),a[A].add(_),a[P].add(_),l[y].add(g),l[A].add(g),l[P].add(g))}let M=this.groups;M.length===0&&(M=[{start:0,count:t.count}]);for(let y=0,A=M.length;y<A;++y){let P=M[y],F=P.start,N=P.count;for(let z=F,D=F+N;z<D;z+=3)m(t.getX(z+0),t.getX(z+1),t.getX(z+2))}let S=new w,b=new w,E=new w,T=new w;function C(y){E.fromBufferAttribute(r,y),T.copy(E);let A=a[y];S.copy(A),S.sub(E.multiplyScalar(E.dot(A))).normalize(),b.crossVectors(T,A);let F=b.dot(l[y])<0?-1:1;o.setXYZW(y,S.x,S.y,S.z,F)}for(let y=0,A=M.length;y<A;++y){let P=M[y],F=P.start,N=P.count;for(let z=F,D=F+N;z<D;z+=3)C(t.getX(z+0)),C(t.getX(z+1)),C(t.getX(z+2))}this._transformed=!0}computeVertexNormals(){let t=this.index,e=this.getAttribute("position");if(e!==void 0){let n=this.getAttribute("normal");if(n===void 0||n.count!==e.count)n=new oe(new Float32Array(e.count*3),3),this.setAttribute("normal",n);else for(let u=0,f=n.count;u<f;u++)n.setXYZ(u,0,0,0);let r=new w,s=new w,o=new w,a=new w,l=new w,c=new w,h=new w,d=new w;if(t)for(let u=0,f=t.count;u<f;u+=3){let p=t.getX(u+0),_=t.getX(u+1),g=t.getX(u+2);r.fromBufferAttribute(e,p),s.fromBufferAttribute(e,_),o.fromBufferAttribute(e,g),h.subVectors(o,s),d.subVectors(r,s),h.cross(d),a.fromBufferAttribute(n,p),l.fromBufferAttribute(n,_),c.fromBufferAttribute(n,g),a.add(h),l.add(h),c.add(h),n.setXYZ(p,a.x,a.y,a.z),n.setXYZ(_,l.x,l.y,l.z),n.setXYZ(g,c.x,c.y,c.z)}else for(let u=0,f=e.count;u<f;u+=3)r.fromBufferAttribute(e,u+0),s.fromBufferAttribute(e,u+1),o.fromBufferAttribute(e,u+2),h.subVectors(o,s),d.subVectors(r,s),h.cross(d),n.setXYZ(u+0,h.x,h.y,h.z),n.setXYZ(u+1,h.x,h.y,h.z),n.setXYZ(u+2,h.x,h.y,h.z);this.normalizeNormals(),n.needsUpdate=!0}}normalizeNormals(){let t=this.attributes.normal;for(let e=0,n=t.count;e<n;e++)Ue.fromBufferAttribute(t,e),Ue.normalize(),t.setXYZ(e,Ue.x,Ue.y,Ue.z)}toNonIndexed(){function t(a,l){let c=a.array,h=a.itemSize,d=a.normalized,u=new c.constructor(l.length*h),f=0,p=0;for(let _=0,g=l.length;_<g;_++){a.isInterleavedBufferAttribute?f=l[_]*a.data.stride+a.offset:f=l[_]*h;for(let m=0;m<h;m++)u[p++]=c[f++]}return new oe(u,h,d)}if(this.index===null)return Ct("BufferGeometry.toNonIndexed(): BufferGeometry is already non-indexed."),this;let e=new i,n=this.index.array,r=this.attributes;for(let a in r){let l=r[a],c=t(l,n);e.setAttribute(a,c)}let s=this.morphAttributes;for(let a in s){let l=[],c=s[a];for(let h=0,d=c.length;h<d;h++){let u=c[h],f=t(u,n);l.push(f)}e.morphAttributes[a]=l}e.morphTargetsRelative=this.morphTargetsRelative;let o=this.groups;for(let a=0,l=o.length;a<l;a++){let c=o[a];e.addGroup(c.start,c.count,c.materialIndex)}return e}toJSON(){let t={metadata:{version:4.7,type:"BufferGeometry",generator:"BufferGeometry.toJSON"}};if(t.uuid=this.uuid,t.type=this.parameters!==void 0&&this._transformed===!0?"BufferGeometry":this.type,t.name=this.name,Object.keys(this.userData).length>0&&(t.userData=this.userData),this.parameters!==void 0&&this._transformed!==!0){let l=this.parameters;for(let c in l)l[c]!==void 0&&(t[c]=l[c]);return t}t.data={attributes:{}};let e=this.index;e!==null&&(t.data.index={type:e.array.constructor.name,array:Array.prototype.slice.call(e.array)});let n=this.attributes;for(let l in n){let c=n[l];t.data.attributes[l]=c.toJSON(t.data)}let r={},s=!1;for(let l in this.morphAttributes){let c=this.morphAttributes[l],h=[];for(let d=0,u=c.length;d<u;d++){let f=c[d];h.push(f.toJSON(t.data))}h.length>0&&(r[l]=h,s=!0)}s&&(t.data.morphAttributes=r,t.data.morphTargetsRelative=this.morphTargetsRelative);let o=this.groups;o.length>0&&(t.data.groups=JSON.parse(JSON.stringify(o)));let a=this.boundingSphere;return a!==null&&(t.data.boundingSphere=a.toJSON()),t}clone(){return new this.constructor().copy(this)}copy(t){this.index=null,this.attributes={},this.morphAttributes={},this.groups=[],this.boundingBox=null,this.boundingSphere=null;let e={};this.name=t.name;let n=t.index;n!==null&&this.setIndex(n.clone());let r=t.attributes;for(let c in r){let h=r[c];this.setAttribute(c,h.clone(e))}let s=t.morphAttributes;for(let c in s){let h=[],d=s[c];for(let u=0,f=d.length;u<f;u++)h.push(d[u].clone(e));this.morphAttributes[c]=h}this.morphTargetsRelative=t.morphTargetsRelative;let o=t.groups;for(let c=0,h=o.length;c<h;c++){let d=o[c];this.addGroup(d.start,d.count,d.materialIndex)}let a=t.boundingBox;a!==null&&(this.boundingBox=a.clone());let l=t.boundingSphere;return l!==null&&(this.boundingSphere=l.clone()),this.drawRange.start=t.drawRange.start,this.drawRange.count=t.drawRange.count,this.userData=t.userData,this._transformed=t._transformed,this}dispose(){this.dispatchEvent({type:"dispose"})}},pa=class{constructor(t,e){this.isInterleavedBuffer=!0,this.array=t,this.stride=e,this.count=t!==void 0?t.length/e:0,this.usage=Lh,this.updateRanges=[],this.version=0,this.uuid=Vn()}onUploadCallback(){}set needsUpdate(t){t===!0&&this.version++}setUsage(t){return this.usage=t,this}addUpdateRange(t,e){this.updateRanges.push({start:t,count:e})}clearUpdateRanges(){this.updateRanges.length=0}copy(t){return this.array=new t.array.constructor(t.array),this.count=t.count,this.stride=t.stride,this.usage=t.usage,this}copyAt(t,e,n){t*=this.stride,n*=e.stride;for(let r=0,s=this.stride;r<s;r++)this.array[t+r]=e.array[n+r];return this}set(t,e=0){return this.array.set(t,e),this}clone(t){t.arrayBuffers===void 0&&(t.arrayBuffers={}),this.array.buffer._uuid===void 0&&(this.array.buffer._uuid=Vn()),t.arrayBuffers[this.array.buffer._uuid]===void 0&&(t.arrayBuffers[this.array.buffer._uuid]=this.array.slice(0).buffer);let e=new this.array.constructor(t.arrayBuffers[this.array.buffer._uuid]),n=new this.constructor(e,this.stride);return n.setUsage(this.usage),n}onUpload(t){return this.onUploadCallback=t,this}toJSON(t){t.arrayBuffers===void 0&&(t.arrayBuffers={}),this.array.buffer._uuid===void 0&&(this.array.buffer._uuid=Vn()),t.arrayBuffers[this.array.buffer._uuid]===void 0&&(t.arrayBuffers[this.array.buffer._uuid]=Array.from(new Uint32Array(this.array.buffer)));let e={uuid:this.uuid,buffer:this.array.buffer._uuid,type:this.array.constructor.name,stride:this.stride};return e.usage=this.usage,e}},$e=new w,In=class i{constructor(t,e,n,r=!1){this.isInterleavedBufferAttribute=!0,this.name="",this.data=t,this.itemSize=e,this.offset=n,this.normalized=r}get count(){return this.data.count}get array(){return this.data.array}set needsUpdate(t){this.data.needsUpdate=t}applyMatrix4(t){for(let e=0,n=this.data.count;e<n;e++)$e.fromBufferAttribute(this,e),$e.applyMatrix4(t),this.setXYZ(e,$e.x,$e.y,$e.z);return this}applyNormalMatrix(t){for(let e=0,n=this.count;e<n;e++)$e.fromBufferAttribute(this,e),$e.applyNormalMatrix(t),this.setXYZ(e,$e.x,$e.y,$e.z);return this}transformDirection(t){for(let e=0,n=this.count;e<n;e++)$e.fromBufferAttribute(this,e),$e.transformDirection(t),this.setXYZ(e,$e.x,$e.y,$e.z);return this}getComponent(t,e){let n=this.array[t*this.data.stride+this.offset+e];return this.normalized&&(n=Cn(n,this.array)),n}setComponent(t,e,n){return this.normalized&&(n=ne(n,this.array)),this.data.array[t*this.data.stride+this.offset+e]=n,this}setX(t,e){return this.normalized&&(e=ne(e,this.array)),this.data.array[t*this.data.stride+this.offset]=e,this}setY(t,e){return this.normalized&&(e=ne(e,this.array)),this.data.array[t*this.data.stride+this.offset+1]=e,this}setZ(t,e){return this.normalized&&(e=ne(e,this.array)),this.data.array[t*this.data.stride+this.offset+2]=e,this}setW(t,e){return this.normalized&&(e=ne(e,this.array)),this.data.array[t*this.data.stride+this.offset+3]=e,this}getX(t){let e=this.data.array[t*this.data.stride+this.offset];return this.normalized&&(e=Cn(e,this.array)),e}getY(t){let e=this.data.array[t*this.data.stride+this.offset+1];return this.normalized&&(e=Cn(e,this.array)),e}getZ(t){let e=this.data.array[t*this.data.stride+this.offset+2];return this.normalized&&(e=Cn(e,this.array)),e}getW(t){let e=this.data.array[t*this.data.stride+this.offset+3];return this.normalized&&(e=Cn(e,this.array)),e}setXY(t,e,n){return t=t*this.data.stride+this.offset,this.normalized&&(e=ne(e,this.array),n=ne(n,this.array)),this.data.array[t+0]=e,this.data.array[t+1]=n,this}setXYZ(t,e,n,r){return t=t*this.data.stride+this.offset,this.normalized&&(e=ne(e,this.array),n=ne(n,this.array),r=ne(r,this.array)),this.data.array[t+0]=e,this.data.array[t+1]=n,this.data.array[t+2]=r,this}setXYZW(t,e,n,r,s){return t=t*this.data.stride+this.offset,this.normalized&&(e=ne(e,this.array),n=ne(n,this.array),r=ne(r,this.array),s=ne(s,this.array)),this.data.array[t+0]=e,this.data.array[t+1]=n,this.data.array[t+2]=r,this.data.array[t+3]=s,this}clone(t){if(t===void 0){Ss("InterleavedBufferAttribute.clone(): Cloning an interleaved buffer attribute will de-interleave buffer data.");let e=[];for(let n=0;n<this.count;n++){let r=n*this.data.stride+this.offset;for(let s=0;s<this.itemSize;s++)e.push(this.data.array[r+s])}return new oe(new this.array.constructor(e),this.itemSize,this.normalized)}else return t.interleavedBuffers===void 0&&(t.interleavedBuffers={}),t.interleavedBuffers[this.data.uuid]===void 0&&(t.interleavedBuffers[this.data.uuid]=this.data.clone(t)),new i(t.interleavedBuffers[this.data.uuid],this.itemSize,this.offset,this.normalized)}toJSON(t){if(t===void 0){Ss("InterleavedBufferAttribute.toJSON(): Serializing an interleaved buffer attribute will de-interleave buffer data.");let e=[];for(let n=0;n<this.count;n++){let r=n*this.data.stride+this.offset;for(let s=0;s<this.itemSize;s++)e.push(this.data.array[r+s])}return{itemSize:this.itemSize,type:this.array.constructor.name,array:e,normalized:this.normalized}}else return t.interleavedBuffers===void 0&&(t.interleavedBuffers={}),t.interleavedBuffers[this.data.uuid]===void 0&&(t.interleavedBuffers[this.data.uuid]=this.data.toJSON(t)),{isInterleavedBufferAttribute:!0,itemSize:this.itemSize,data:this.data.uuid,offset:this.offset,normalized:this.normalized}}},Xc=new w,o_=new w,a_=new Ft,Rn=class{constructor(t=new w(1,0,0),e=0){this.isPlane=!0,this.normal=t,this.constant=e}set(t,e){return this.normal.copy(t),this.constant=e,this}setComponents(t,e,n,r){return this.normal.set(t,e,n),this.constant=r,this}setFromNormalAndCoplanarPoint(t,e){return this.normal.copy(t),this.constant=-e.dot(this.normal),this}setFromCoplanarPoints(t,e,n){let r=Xc.subVectors(n,e).cross(o_.subVectors(t,e)).normalize();return this.setFromNormalAndCoplanarPoint(r,t),this}copy(t){return this.normal.copy(t.normal),this.constant=t.constant,this}normalize(){let t=1/this.normal.length();return this.normal.multiplyScalar(t),this.constant*=t,this}negate(){return this.constant*=-1,this.normal.negate(),this}distanceToPoint(t){return this.normal.dot(t)+this.constant}distanceToSphere(t){return this.distanceToPoint(t.center)-t.radius}projectPoint(t,e){return e.copy(t).addScaledVector(this.normal,-this.distanceToPoint(t))}intersectLine(t,e,n=!0){let r=t.delta(Xc),s=this.normal.dot(r);if(s===0)return this.distanceToPoint(t.start)===0?e.copy(t.start):null;let o=-(t.start.dot(this.normal)+this.constant)/s;return n===!0&&(o<0||o>1)?null:e.copy(t.start).addScaledVector(r,o)}intersectsLine(t){let e=this.distanceToPoint(t.start),n=this.distanceToPoint(t.end);return e<0&&n>0||n<0&&e>0}intersectsBox(t){return t.intersectsPlane(this)}intersectsSphere(t){return t.intersectsPlane(this)}coplanarPoint(t){return t.copy(this.normal).multiplyScalar(-this.constant)}applyMatrix4(t,e){let n=e||a_.getNormalMatrix(t),r=this.coplanarPoint(Xc).applyMatrix4(t),s=this.normal.applyMatrix3(n).normalize();return this.constant=-r.dot(s),this}translate(t){return this.constant-=t.dot(this.normal),this}equals(t){return t.normal.equals(this.normal)&&t.constant===this.constant}clone(){return new this.constructor().copy(this)}toJSON(){return{normal:this.normal.toArray(),constant:this.constant}}fromJSON(t){return this.normal.fromArray(t.normal),this.constant=t.constant,this}},l_=0,ri=class extends Wn{constructor(){super(),this.isMaterial=!0,Object.defineProperty(this,"id",{value:l_++}),this.uuid=Vn(),this.name="",this.type="Material",this.blending=fn,this.side=Ln,this.vertexColors=!1,this.opacity=1,this.transparent=!1,this.alphaHash=!1,this.blendSrc=dh,this.blendDst=fh,this.blendEquation=si,this.blendSrcAlpha=null,this.blendDstAlpha=null,this.blendEquationAlpha=null,this.blendColor=new it(0,0,0),this.blendAlpha=0,this.depthFunc=Pr,this.depthTest=!0,this.depthWrite=!0,this.stencilWriteMask=255,this.stencilFunc=er,this.stencilRef=0,this.stencilFuncMask=255,this.stencilFail=De,this.stencilZFail=De,this.stencilZPass=De,this.stencilWrite=!1,this.clippingPlanes=null,this.clipIntersection=!1,this.clipShadows=!1,this.shadowSide=null,this.colorWrite=!0,this.precision=null,this.polygonOffset=!1,this.polygonOffsetFactor=0,this.polygonOffsetUnits=0,this.dithering=!1,this.alphaToCoverage=!1,this.premultipliedAlpha=!1,this.forceSinglePass=!1,this.allowOverride=!0,this.visible=!0,this.toneMapped=!0,this.userData={},this.version=0,this._alphaTest=0}get alphaTest(){return this._alphaTest}set alphaTest(t){this._alphaTest>0!=t>0&&this.version++,this._alphaTest=t}onBeforeRender(){}onBeforeCompile(){}customProgramCacheKey(){return this.onBeforeCompile.toString()}setValues(t){if(t!==void 0)for(let e in t){let n=t[e];if(n===void 0){Ct(`Material: parameter '${e}' has value of undefined.`);continue}let r=this[e];if(r===void 0){Ct(`Material: '${e}' is not a property of THREE.${this.type}.`);continue}r&&r.isColor?r.set(n):r&&r.isVector2&&n&&n.isVector2||r&&r.isEuler&&n&&n.isEuler||r&&r.isVector3&&n&&n.isVector3?r.copy(n):this[e]=n}}toJSON(t){let e=t===void 0||typeof t=="string";e&&(t={textures:{},images:{}});let n={metadata:{version:4.7,type:"Material",generator:"Material.toJSON"}};n.uuid=this.uuid,n.type=this.type,n.blending=this.blending,n.side=this.side,n.shadowSide=this.shadowSide,n.vertexColors=this.vertexColors,n.opacity=this.opacity,n.transparent=this.transparent,n.blendSrc=this.blendSrc,n.blendDst=this.blendDst,n.blendEquation=this.blendEquation,n.blendSrcAlpha=this.blendSrcAlpha,n.blendDstAlpha=this.blendDstAlpha,n.blendEquationAlpha=this.blendEquationAlpha,n.blendColor=this.blendColor.getHex(),n.blendAlpha=this.blendAlpha,n.depthFunc=this.depthFunc,n.depthTest=this.depthTest,n.depthWrite=this.depthWrite,n.colorWrite=this.colorWrite,n.clipIntersection=this.clipIntersection,n.clipShadows=this.clipShadows,n.stencilWriteMask=this.stencilWriteMask,n.stencilFunc=this.stencilFunc,n.stencilRef=this.stencilRef,n.stencilFuncMask=this.stencilFuncMask,n.stencilFail=this.stencilFail,n.stencilZFail=this.stencilZFail,n.stencilZPass=this.stencilZPass,n.stencilWrite=this.stencilWrite,n.polygonOffset=this.polygonOffset,n.polygonOffsetFactor=this.polygonOffsetFactor,n.polygonOffsetUnits=this.polygonOffsetUnits,n.dithering=this.dithering,n.alphaTest=this.alphaTest,n.alphaHash=this.alphaHash,n.alphaToCoverage=this.alphaToCoverage,n.premultipliedAlpha=this.premultipliedAlpha,n.forceSinglePass=this.forceSinglePass,n.allowOverride=this.allowOverride,n.visible=this.visible,n.toneMapped=this.toneMapped,n.name=this.name,this.color&&this.color.isColor&&(n.color=this.color.getHex()),this.roughness!==void 0&&(n.roughness=this.roughness),this.metalness!==void 0&&(n.metalness=this.metalness),this.sheen!==void 0&&(n.sheen=this.sheen),this.sheenColor&&this.sheenColor.isColor&&(n.sheenColor=this.sheenColor.getHex()),this.sheenRoughness!==void 0&&(n.sheenRoughness=this.sheenRoughness),this.emissive&&this.emissive.isColor&&(n.emissive=this.emissive.getHex()),this.emissiveIntensity!==void 0&&(n.emissiveIntensity=this.emissiveIntensity),this.specular&&this.specular.isColor&&(n.specular=this.specular.getHex()),this.specularIntensity!==void 0&&(n.specularIntensity=this.specularIntensity),this.specularColor&&this.specularColor.isColor&&(n.specularColor=this.specularColor.getHex()),this.shininess!==void 0&&(n.shininess=this.shininess),this.clearcoat!==void 0&&(n.clearcoat=this.clearcoat),this.clearcoatRoughness!==void 0&&(n.clearcoatRoughness=this.clearcoatRoughness),this.clearcoatMap&&this.clearcoatMap.isTexture&&(n.clearcoatMap=this.clearcoatMap.toJSON(t).uuid),this.clearcoatRoughnessMap&&this.clearcoatRoughnessMap.isTexture&&(n.clearcoatRoughnessMap=this.clearcoatRoughnessMap.toJSON(t).uuid),this.clearcoatNormalMap&&this.clearcoatNormalMap.isTexture&&(n.clearcoatNormalMap=this.clearcoatNormalMap.toJSON(t).uuid,n.clearcoatNormalScale=this.clearcoatNormalScale.toArray()),this.sheenColorMap&&this.sheenColorMap.isTexture&&(n.sheenColorMap=this.sheenColorMap.toJSON(t).uuid),this.sheenRoughnessMap&&this.sheenRoughnessMap.isTexture&&(n.sheenRoughnessMap=this.sheenRoughnessMap.toJSON(t).uuid),this.dispersion!==void 0&&(n.dispersion=this.dispersion),this.retroreflectivity!==void 0&&(n.retroreflectivity=this.retroreflectivity),this.iridescence!==void 0&&(n.iridescence=this.iridescence),this.iridescenceIOR!==void 0&&(n.iridescenceIOR=this.iridescenceIOR),this.iridescenceThicknessRange!==void 0&&(n.iridescenceThicknessRange=this.iridescenceThicknessRange),this.iridescenceMap&&this.iridescenceMap.isTexture&&(n.iridescenceMap=this.iridescenceMap.toJSON(t).uuid),this.iridescenceThicknessMap&&this.iridescenceThicknessMap.isTexture&&(n.iridescenceThicknessMap=this.iridescenceThicknessMap.toJSON(t).uuid),this.anisotropy!==void 0&&(n.anisotropy=this.anisotropy),this.anisotropyRotation!==void 0&&(n.anisotropyRotation=this.anisotropyRotation),this.anisotropyMap&&this.anisotropyMap.isTexture&&(n.anisotropyMap=this.anisotropyMap.toJSON(t).uuid),this.map&&this.map.isTexture&&(n.map=this.map.toJSON(t).uuid),this.matcap&&this.matcap.isTexture&&(n.matcap=this.matcap.toJSON(t).uuid),this.alphaMap&&this.alphaMap.isTexture&&(n.alphaMap=this.alphaMap.toJSON(t).uuid),this.lightMap&&this.lightMap.isTexture&&(n.lightMap=this.lightMap.toJSON(t).uuid,n.lightMapIntensity=this.lightMapIntensity),this.aoMap&&this.aoMap.isTexture&&(n.aoMap=this.aoMap.toJSON(t).uuid,n.aoMapIntensity=this.aoMapIntensity),this.bumpMap&&this.bumpMap.isTexture&&(n.bumpMap=this.bumpMap.toJSON(t).uuid,n.bumpScale=this.bumpScale),this.normalMap&&this.normalMap.isTexture&&(n.normalMap=this.normalMap.toJSON(t).uuid,n.normalMapType=this.normalMapType,n.normalScale=this.normalScale.toArray()),this.displacementMap&&this.displacementMap.isTexture&&(n.displacementMap=this.displacementMap.toJSON(t).uuid,n.displacementScale=this.displacementScale,n.displacementBias=this.displacementBias),this.roughnessMap&&this.roughnessMap.isTexture&&(n.roughnessMap=this.roughnessMap.toJSON(t).uuid),this.metalnessMap&&this.metalnessMap.isTexture&&(n.metalnessMap=this.metalnessMap.toJSON(t).uuid),this.emissiveMap&&this.emissiveMap.isTexture&&(n.emissiveMap=this.emissiveMap.toJSON(t).uuid),this.specularMap&&this.specularMap.isTexture&&(n.specularMap=this.specularMap.toJSON(t).uuid),this.specularIntensityMap&&this.specularIntensityMap.isTexture&&(n.specularIntensityMap=this.specularIntensityMap.toJSON(t).uuid),this.specularColorMap&&this.specularColorMap.isTexture&&(n.specularColorMap=this.specularColorMap.toJSON(t).uuid),this.envMap&&this.envMap.isTexture&&(n.envMap=this.envMap.toJSON(t).uuid,this.combine!==void 0&&(n.combine=this.combine)),this.envMapRotation!==void 0&&(n.envMapRotation=this.envMapRotation.toArray()),this.envMapIntensity!==void 0&&(n.envMapIntensity=this.envMapIntensity),this.reflectivity!==void 0&&(n.reflectivity=this.reflectivity),this.refractionRatio!==void 0&&(n.refractionRatio=this.refractionRatio),this.gradientMap&&this.gradientMap.isTexture&&(n.gradientMap=this.gradientMap.toJSON(t).uuid),this.transmission!==void 0&&(n.transmission=this.transmission),this.transmissionMap&&this.transmissionMap.isTexture&&(n.transmissionMap=this.transmissionMap.toJSON(t).uuid),this.thickness!==void 0&&(n.thickness=this.thickness),this.thicknessMap&&this.thicknessMap.isTexture&&(n.thicknessMap=this.thicknessMap.toJSON(t).uuid),this.attenuationDistance!==void 0&&(n.attenuationDistance=this.attenuationDistance),this.attenuationColor!==void 0&&(n.attenuationColor=this.attenuationColor.getHex()),this.size!==void 0&&(n.size=this.size),this.sizeAttenuation!==void 0&&(n.sizeAttenuation=this.sizeAttenuation),Array.isArray(this.clippingPlanes)&&this.clippingPlanes.length>0&&(n.clippingPlanes=this.clippingPlanes.map(s=>s.toJSON())),this.rotation!==void 0&&(n.rotation=this.rotation),this.depthPacking!==void 0&&(n.depthPacking=this.depthPacking),this.linewidth!==void 0&&(n.linewidth=this.linewidth),this.linecap!==void 0&&(n.linecap=this.linecap),this.linejoin!==void 0&&(n.linejoin=this.linejoin),this.dashSize!==void 0&&(n.dashSize=this.dashSize),this.gapSize!==void 0&&(n.gapSize=this.gapSize),this.scale!==void 0&&(n.scale=this.scale),this.wireframe!==void 0&&(n.wireframe=this.wireframe),this.wireframeLinewidth!==void 0&&(n.wireframeLinewidth=this.wireframeLinewidth),this.wireframeLinecap!==void 0&&(n.wireframeLinecap=this.wireframeLinecap),this.wireframeLinejoin!==void 0&&(n.wireframeLinejoin=this.wireframeLinejoin),this.flatShading!==void 0&&(n.flatShading=this.flatShading),this.fog!==void 0&&(n.fog=this.fog),Object.keys(this.userData).length>0&&(n.userData=this.userData);function r(s){let o=[];for(let a in s){let l=s[a];delete l.metadata,o.push(l)}return o}if(e){let s=r(t.textures),o=r(t.images);s.length>0&&(n.textures=s),o.length>0&&(n.images=o)}return n}fromJSON(t,e){if(t.uuid!==void 0&&(this.uuid=t.uuid),t.name!==void 0&&(this.name=t.name),t.color!==void 0&&this.color!==void 0&&this.color.setHex(t.color),t.roughness!==void 0&&(this.roughness=t.roughness),t.metalness!==void 0&&(this.metalness=t.metalness),t.sheen!==void 0&&(this.sheen=t.sheen),t.sheenColor!==void 0&&(this.sheenColor=new it().setHex(t.sheenColor)),t.sheenRoughness!==void 0&&(this.sheenRoughness=t.sheenRoughness),t.emissive!==void 0&&this.emissive!==void 0&&this.emissive.setHex(t.emissive),t.specular!==void 0&&this.specular!==void 0&&this.specular.setHex(t.specular),t.specularIntensity!==void 0&&(this.specularIntensity=t.specularIntensity),t.specularColor!==void 0&&this.specularColor!==void 0&&this.specularColor.setHex(t.specularColor),t.shininess!==void 0&&(this.shininess=t.shininess),t.clearcoat!==void 0&&(this.clearcoat=t.clearcoat),t.clearcoatRoughness!==void 0&&(this.clearcoatRoughness=t.clearcoatRoughness),t.dispersion!==void 0&&(this.dispersion=t.dispersion),t.retroreflectivity!==void 0&&(this.retroreflectivity=t.retroreflectivity),t.iridescence!==void 0&&(this.iridescence=t.iridescence),t.iridescenceIOR!==void 0&&(this.iridescenceIOR=t.iridescenceIOR),t.iridescenceThicknessRange!==void 0&&(this.iridescenceThicknessRange=t.iridescenceThicknessRange),t.transmission!==void 0&&(this.transmission=t.transmission),t.thickness!==void 0&&(this.thickness=t.thickness),t.attenuationDistance!==void 0&&(this.attenuationDistance=t.attenuationDistance),t.attenuationColor!==void 0&&this.attenuationColor!==void 0&&this.attenuationColor.setHex(t.attenuationColor),t.anisotropy!==void 0&&(this.anisotropy=t.anisotropy),t.anisotropyRotation!==void 0&&(this.anisotropyRotation=t.anisotropyRotation),t.fog!==void 0&&(this.fog=t.fog),t.flatShading!==void 0&&(this.flatShading=t.flatShading),t.blending!==void 0&&(this.blending=t.blending),t.combine!==void 0&&(this.combine=t.combine),t.side!==void 0&&(this.side=t.side),t.shadowSide!==void 0&&(this.shadowSide=t.shadowSide),t.opacity!==void 0&&(this.opacity=t.opacity),t.transparent!==void 0&&(this.transparent=t.transparent),t.alphaTest!==void 0&&(this.alphaTest=t.alphaTest),t.alphaHash!==void 0&&(this.alphaHash=t.alphaHash),t.depthFunc!==void 0&&(this.depthFunc=t.depthFunc),t.depthTest!==void 0&&(this.depthTest=t.depthTest),t.depthWrite!==void 0&&(this.depthWrite=t.depthWrite),t.colorWrite!==void 0&&(this.colorWrite=t.colorWrite),t.clippingPlanes!==void 0&&(this.clippingPlanes=t.clippingPlanes.map(n=>new Rn().fromJSON(n))),t.clipIntersection!==void 0&&(this.clipIntersection=t.clipIntersection),t.clipShadows!==void 0&&(this.clipShadows=t.clipShadows),t.depthPacking!==void 0&&(this.depthPacking=t.depthPacking),t.blendSrc!==void 0&&(this.blendSrc=t.blendSrc),t.blendDst!==void 0&&(this.blendDst=t.blendDst),t.blendEquation!==void 0&&(this.blendEquation=t.blendEquation),t.blendSrcAlpha!==void 0&&(this.blendSrcAlpha=t.blendSrcAlpha),t.blendDstAlpha!==void 0&&(this.blendDstAlpha=t.blendDstAlpha),t.blendEquationAlpha!==void 0&&(this.blendEquationAlpha=t.blendEquationAlpha),t.blendColor!==void 0&&this.blendColor!==void 0&&this.blendColor.setHex(t.blendColor),t.blendAlpha!==void 0&&(this.blendAlpha=t.blendAlpha),t.stencilWriteMask!==void 0&&(this.stencilWriteMask=t.stencilWriteMask),t.stencilFunc!==void 0&&(this.stencilFunc=t.stencilFunc),t.stencilRef!==void 0&&(this.stencilRef=t.stencilRef),t.stencilFuncMask!==void 0&&(this.stencilFuncMask=t.stencilFuncMask),t.stencilFail!==void 0&&(this.stencilFail=t.stencilFail),t.stencilZFail!==void 0&&(this.stencilZFail=t.stencilZFail),t.stencilZPass!==void 0&&(this.stencilZPass=t.stencilZPass),t.stencilWrite!==void 0&&(this.stencilWrite=t.stencilWrite),t.wireframe!==void 0&&(this.wireframe=t.wireframe),t.wireframeLinewidth!==void 0&&(this.wireframeLinewidth=t.wireframeLinewidth),t.wireframeLinecap!==void 0&&(this.wireframeLinecap=t.wireframeLinecap),t.wireframeLinejoin!==void 0&&(this.wireframeLinejoin=t.wireframeLinejoin),t.rotation!==void 0&&(this.rotation=t.rotation),t.linewidth!==void 0&&(this.linewidth=t.linewidth),t.linecap!==void 0&&(this.linecap=t.linecap),t.linejoin!==void 0&&(this.linejoin=t.linejoin),t.dashSize!==void 0&&(this.dashSize=t.dashSize),t.gapSize!==void 0&&(this.gapSize=t.gapSize),t.scale!==void 0&&(this.scale=t.scale),t.polygonOffset!==void 0&&(this.polygonOffset=t.polygonOffset),t.polygonOffsetFactor!==void 0&&(this.polygonOffsetFactor=t.polygonOffsetFactor),t.polygonOffsetUnits!==void 0&&(this.polygonOffsetUnits=t.polygonOffsetUnits),t.dithering!==void 0&&(this.dithering=t.dithering),t.alphaToCoverage!==void 0&&(this.alphaToCoverage=t.alphaToCoverage),t.premultipliedAlpha!==void 0&&(this.premultipliedAlpha=t.premultipliedAlpha),t.forceSinglePass!==void 0&&(this.forceSinglePass=t.forceSinglePass),t.allowOverride!==void 0&&(this.allowOverride=t.allowOverride),t.visible!==void 0&&(this.visible=t.visible),t.toneMapped!==void 0&&(this.toneMapped=t.toneMapped),t.userData!==void 0&&(this.userData=t.userData),t.vertexColors!==void 0&&(typeof t.vertexColors=="number"?this.vertexColors=t.vertexColors>0:this.vertexColors=t.vertexColors),t.size!==void 0&&(this.size=t.size),t.sizeAttenuation!==void 0&&(this.sizeAttenuation=t.sizeAttenuation),t.map!==void 0&&(this.map=e[t.map]||null),t.matcap!==void 0&&(this.matcap=e[t.matcap]||null),t.alphaMap!==void 0&&(this.alphaMap=e[t.alphaMap]||null),t.bumpMap!==void 0&&(this.bumpMap=e[t.bumpMap]||null),t.bumpScale!==void 0&&(this.bumpScale=t.bumpScale),t.normalMap!==void 0&&(this.normalMap=e[t.normalMap]||null),t.normalMapType!==void 0&&(this.normalMapType=t.normalMapType),t.normalScale!==void 0){let n=t.normalScale;Array.isArray(n)===!1&&(n=[n,n]),this.normalScale=new xt().fromArray(n)}return t.displacementMap!==void 0&&(this.displacementMap=e[t.displacementMap]||null),t.displacementScale!==void 0&&(this.displacementScale=t.displacementScale),t.displacementBias!==void 0&&(this.displacementBias=t.displacementBias),t.roughnessMap!==void 0&&(this.roughnessMap=e[t.roughnessMap]||null),t.metalnessMap!==void 0&&(this.metalnessMap=e[t.metalnessMap]||null),t.emissiveMap!==void 0&&(this.emissiveMap=e[t.emissiveMap]||null),t.emissiveIntensity!==void 0&&(this.emissiveIntensity=t.emissiveIntensity),t.specularMap!==void 0&&(this.specularMap=e[t.specularMap]||null),t.specularIntensityMap!==void 0&&(this.specularIntensityMap=e[t.specularIntensityMap]||null),t.specularColorMap!==void 0&&(this.specularColorMap=e[t.specularColorMap]||null),t.envMap!==void 0&&(this.envMap=e[t.envMap]||null),t.envMapRotation!==void 0&&this.envMapRotation.fromArray(t.envMapRotation),t.envMapIntensity!==void 0&&(this.envMapIntensity=t.envMapIntensity),t.reflectivity!==void 0&&(this.reflectivity=t.reflectivity),t.refractionRatio!==void 0&&(this.refractionRatio=t.refractionRatio),t.lightMap!==void 0&&(this.lightMap=e[t.lightMap]||null),t.lightMapIntensity!==void 0&&(this.lightMapIntensity=t.lightMapIntensity),t.aoMap!==void 0&&(this.aoMap=e[t.aoMap]||null),t.aoMapIntensity!==void 0&&(this.aoMapIntensity=t.aoMapIntensity),t.gradientMap!==void 0&&(this.gradientMap=e[t.gradientMap]||null),t.clearcoatMap!==void 0&&(this.clearcoatMap=e[t.clearcoatMap]||null),t.clearcoatRoughnessMap!==void 0&&(this.clearcoatRoughnessMap=e[t.clearcoatRoughnessMap]||null),t.clearcoatNormalMap!==void 0&&(this.clearcoatNormalMap=e[t.clearcoatNormalMap]||null),t.clearcoatNormalScale!==void 0&&(this.clearcoatNormalScale=new xt().fromArray(t.clearcoatNormalScale)),t.iridescenceMap!==void 0&&(this.iridescenceMap=e[t.iridescenceMap]||null),t.iridescenceThicknessMap!==void 0&&(this.iridescenceThicknessMap=e[t.iridescenceThicknessMap]||null),t.transmissionMap!==void 0&&(this.transmissionMap=e[t.transmissionMap]||null),t.thicknessMap!==void 0&&(this.thicknessMap=e[t.thicknessMap]||null),t.anisotropyMap!==void 0&&(this.anisotropyMap=e[t.anisotropyMap]||null),t.sheenColorMap!==void 0&&(this.sheenColorMap=e[t.sheenColorMap]||null),t.sheenRoughnessMap!==void 0&&(this.sheenRoughnessMap=e[t.sheenRoughnessMap]||null),this}clone(){return new this.constructor().copy(this)}copy(t){this.name=t.name,this.blending=t.blending,this.side=t.side,this.vertexColors=t.vertexColors,this.opacity=t.opacity,this.transparent=t.transparent,this.blendSrc=t.blendSrc,this.blendDst=t.blendDst,this.blendEquation=t.blendEquation,this.blendSrcAlpha=t.blendSrcAlpha,this.blendDstAlpha=t.blendDstAlpha,this.blendEquationAlpha=t.blendEquationAlpha,this.blendColor.copy(t.blendColor),this.blendAlpha=t.blendAlpha,this.depthFunc=t.depthFunc,this.depthTest=t.depthTest,this.depthWrite=t.depthWrite,this.stencilWriteMask=t.stencilWriteMask,this.stencilFunc=t.stencilFunc,this.stencilRef=t.stencilRef,this.stencilFuncMask=t.stencilFuncMask,this.stencilFail=t.stencilFail,this.stencilZFail=t.stencilZFail,this.stencilZPass=t.stencilZPass,this.stencilWrite=t.stencilWrite;let e=t.clippingPlanes,n=null;if(e!==null){let r=e.length;n=new Array(r);for(let s=0;s!==r;++s)n[s]=e[s].clone()}return this.clippingPlanes=n,this.clipIntersection=t.clipIntersection,this.clipShadows=t.clipShadows,this.shadowSide=t.shadowSide,this.colorWrite=t.colorWrite,this.precision=t.precision,this.polygonOffset=t.polygonOffset,this.polygonOffsetFactor=t.polygonOffsetFactor,this.polygonOffsetUnits=t.polygonOffsetUnits,this.dithering=t.dithering,this.alphaTest=t.alphaTest,this.alphaHash=t.alphaHash,this.alphaToCoverage=t.alphaToCoverage,this.premultipliedAlpha=t.premultipliedAlpha,this.forceSinglePass=t.forceSinglePass,this.allowOverride=t.allowOverride,this.visible=t.visible,this.toneMapped=t.toneMapped,this.userData=JSON.parse(JSON.stringify(t.userData)),this}dispose(){this.dispatchEvent({type:"dispose"})}set needsUpdate(t){t===!0&&this.version++}};var ni=new w,qc=new w,Fo=new w,Oo=new w,Nr=class{constructor(t=new w,e=new w(0,0,-1)){this.origin=t,this.direction=e}set(t,e){return this.origin.copy(t),this.direction.copy(e),this}copy(t){return this.origin.copy(t.origin),this.direction.copy(t.direction),this}at(t,e){return e.copy(this.origin).addScaledVector(this.direction,t)}lookAt(t){return this.direction.copy(t).sub(this.origin).normalize(),this}recast(t){return this.origin.copy(this.at(t,ni)),this}closestPointToPoint(t,e){e.subVectors(t,this.origin);let n=e.dot(this.direction);return n<0?e.copy(this.origin):e.copy(this.origin).addScaledVector(this.direction,n)}distanceToPoint(t){return Math.sqrt(this.distanceSqToPoint(t))}distanceSqToPoint(t){let e=ni.subVectors(t,this.origin).dot(this.direction);return e<0?this.origin.distanceToSquared(t):(ni.copy(this.origin).addScaledVector(this.direction,e),ni.distanceToSquared(t))}distanceSqToSegment(t,e,n,r){qc.copy(t).add(e).multiplyScalar(.5),Fo.copy(e).sub(t).normalize(),Oo.copy(this.origin).sub(qc);let s=t.distanceTo(e)*.5,o=-this.direction.dot(Fo),a=Oo.dot(this.direction),l=-Oo.dot(Fo),c=Oo.lengthSq(),h=Math.abs(1-o*o),d,u,f,p;if(h>0)if(d=o*l-a,u=o*a-l,p=s*h,d>=0)if(u>=-p)if(u<=p){let _=1/h;d*=_,u*=_,f=d*(d+o*u+2*a)+u*(o*d+u+2*l)+c}else u=s,d=Math.max(0,-(o*u+a)),f=-d*d+u*(u+2*l)+c;else u=-s,d=Math.max(0,-(o*u+a)),f=-d*d+u*(u+2*l)+c;else u<=-p?(d=Math.max(0,-(-o*s+a)),u=d>0?-s:Math.min(Math.max(-s,-l),s),f=-d*d+u*(u+2*l)+c):u<=p?(d=0,u=Math.min(Math.max(-s,-l),s),f=u*(u+2*l)+c):(d=Math.max(0,-(o*s+a)),u=d>0?s:Math.min(Math.max(-s,-l),s),f=-d*d+u*(u+2*l)+c);else u=o>0?-s:s,d=Math.max(0,-(o*u+a)),f=-d*d+u*(u+2*l)+c;return n&&n.copy(this.origin).addScaledVector(this.direction,d),r&&r.copy(qc).addScaledVector(Fo,u),f}intersectSphere(t,e){if(t.radius<0)return null;ni.subVectors(t.center,this.origin);let n=ni.dot(this.direction),r=ni.dot(ni)-n*n,s=t.radius*t.radius;if(r>s)return null;let o=Math.sqrt(s-r),a=n-o,l=n+o;return l<0?null:a<0?this.at(l,e):this.at(a,e)}intersectsSphere(t){return t.radius<0?!1:this.distanceSqToPoint(t.center)<=t.radius*t.radius}distanceToPlane(t){let e=t.normal.dot(this.direction);if(e===0)return t.distanceToPoint(this.origin)===0?0:null;let n=-(this.origin.dot(t.normal)+t.constant)/e;return n>=0?n:null}intersectPlane(t,e){let n=this.distanceToPlane(t);return n===null?null:this.at(n,e)}intersectsPlane(t){let e=t.distanceToPoint(this.origin);return e===0||t.normal.dot(this.direction)*e<0}intersectBox(t,e){let n,r,s,o,a,l,c=1/this.direction.x,h=1/this.direction.y,d=1/this.direction.z,u=this.origin;return c>=0?(n=(t.min.x-u.x)*c,r=(t.max.x-u.x)*c):(n=(t.max.x-u.x)*c,r=(t.min.x-u.x)*c),h>=0?(s=(t.min.y-u.y)*h,o=(t.max.y-u.y)*h):(s=(t.max.y-u.y)*h,o=(t.min.y-u.y)*h),n>o||s>r||((s>n||isNaN(n))&&(n=s),(o<r||isNaN(r))&&(r=o),d>=0?(a=(t.min.z-u.z)*d,l=(t.max.z-u.z)*d):(a=(t.max.z-u.z)*d,l=(t.min.z-u.z)*d),n>l||a>r)||((a>n||n!==n)&&(n=a),(l<r||r!==r)&&(r=l),r<0)?null:this.at(n>=0?n:r,e)}intersectsBox(t){return this.intersectBox(t,ni)!==null}intersectTriangle(t,e,n,r,s){let o=this.origin,a=this.direction,l=a.x,c=a.y,h=a.z,d=t.x-o.x,u=t.y-o.y,f=t.z-o.z,p=e.x-o.x,_=e.y-o.y,g=e.z-o.z,m=n.x-o.x,M=n.y-o.y,S=n.z-o.z,b=Math.abs(l),E=Math.abs(c),T=Math.abs(h),C,y,A,P,F,N,z,D,B,W,j,Q;if(b>=E&&b>=T?(A=l,N=d,B=p,Q=m,l>=0?(C=c,y=h,P=u,F=f,z=_,D=g,W=M,j=S):(C=h,y=c,P=f,F=u,z=g,D=_,W=S,j=M)):E>=T?(A=c,N=u,B=_,Q=M,c>=0?(C=h,y=l,P=f,F=d,z=g,D=p,W=S,j=m):(C=l,y=h,P=d,F=f,z=p,D=g,W=m,j=S)):(A=h,N=f,B=g,Q=S,h>=0?(C=l,y=c,P=d,F=u,z=p,D=_,W=m,j=M):(C=c,y=l,P=u,F=d,z=_,D=p,W=M,j=m)),A===0)return null;let X=C/A,J=y/A,et=1/A,Rt=P-X*N,wt=F-J*N,ce=z-X*B,qt=D-J*B,Jt=W-X*Q,Y=j-J*Q,tt=Jt*qt-Y*ce,bt=Rt*Y-wt*Jt,Ot=ce*wt-qt*Rt;if(r){if(tt<0||bt<0||Ot<0)return null}else if((tt<0||bt<0||Ot<0)&&(tt>0||bt>0||Ot>0))return null;let gt=tt+bt+Ot;if(gt===0)return null;let Ht=et*(tt*N+bt*B+Ot*Q);return(gt>0?Ht<0:Ht>0)?null:this.at(Ht/gt,s)}applyMatrix4(t){return this.origin.applyMatrix4(t),this.direction.transformDirection(t),this}equals(t){return t.origin.equals(this.origin)&&t.direction.equals(this.direction)}clone(){return new this.constructor().copy(this)}},ke=class extends ri{constructor(t){super(),this.isMeshBasicMaterial=!0,this.type="MeshBasicMaterial",this.color=new it(16777215),this.map=null,this.lightMap=null,this.lightMapIntensity=1,this.aoMap=null,this.aoMapIntensity=1,this.specularMap=null,this.alphaMap=null,this.envMap=null,this.envMapRotation=new _e,this.combine=ph,this.reflectivity=1,this.refractionRatio=.98,this.wireframe=!1,this.wireframeLinewidth=1,this.wireframeLinecap="round",this.wireframeLinejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.lightMap=t.lightMap,this.lightMapIntensity=t.lightMapIntensity,this.aoMap=t.aoMap,this.aoMapIntensity=t.aoMapIntensity,this.specularMap=t.specularMap,this.alphaMap=t.alphaMap,this.envMap=t.envMap,this.envMapRotation.copy(t.envMapRotation),this.combine=t.combine,this.reflectivity=t.reflectivity,this.refractionRatio=t.refractionRatio,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.wireframeLinecap=t.wireframeLinecap,this.wireframeLinejoin=t.wireframeLinejoin,this.fog=t.fog,this}},Ad=new Dt,Wi=new Nr,No=new on,Rd=new w,Uo=new w,Bo=new w,ko=new w,Yc=new w,Ho=new w,Cd=new w,zo=new w,Wt=class extends sn{constructor(t=new ae,e=new ke){super(),this.isMesh=!0,this.type="Mesh",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.count=1,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),t.morphTargetInfluences!==void 0&&(this.morphTargetInfluences=t.morphTargetInfluences.slice()),t.morphTargetDictionary!==void 0&&(this.morphTargetDictionary=Object.assign({},t.morphTargetDictionary)),this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}updateMorphTargets(){let e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){let r=e[n[0]];if(r!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let s=0,o=r.length;s<o;s++){let a=r[s].name||String(s);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=s}}}}getVertexPosition(t,e){let n=this.geometry,r=n.attributes.position,s=n.morphAttributes.position,o=n.morphTargetsRelative;e.fromBufferAttribute(r,t);let a=this.morphTargetInfluences;if(s&&a){Ho.set(0,0,0);for(let l=0,c=s.length;l<c;l++){let h=a[l],d=s[l];h!==0&&(Yc.fromBufferAttribute(d,t),o?Ho.addScaledVector(Yc,h):Ho.addScaledVector(Yc.sub(e),h))}e.add(Ho)}return e}intersectsFrustum(t){return t.intersectsObject(this)}raycast(t,e){let n=this.geometry,r=this.material,s=this.matrixWorld;r!==void 0&&(n.boundingSphere===null&&n.computeBoundingSphere(),No.copy(n.boundingSphere),No.applyMatrix4(s),Wi.copy(t.ray).recast(t.near),!(No.containsPoint(Wi.origin)===!1&&(Wi.intersectSphere(No,Rd)===null||Wi.origin.distanceToSquared(Rd)>(t.far-t.near)**2))&&(Ad.copy(s).invert(),Wi.copy(t.ray).applyMatrix4(Ad),!(n.boundingBox!==null&&Wi.intersectsBox(n.boundingBox)===!1)&&this._computeIntersections(t,e,Wi)))}_computeIntersections(t,e,n){let r,s=this.geometry,o=this.material,a=s.index,l=s.attributes.position,c=s.attributes.uv,h=s.attributes.uv1,d=s.attributes.normal,u=s.groups,f=s.drawRange;if(a!==null)if(Array.isArray(o))for(let p=0,_=u.length;p<_;p++){let g=u[p],m=o[g.materialIndex],M=Math.max(g.start,f.start),S=Math.min(a.count,Math.min(g.start+g.count,f.start+f.count));for(let b=M,E=S;b<E;b+=3){let T=a.getX(b),C=a.getX(b+1),y=a.getX(b+2);r=Vo(this,m,t,n,c,h,d,T,C,y),r&&(r.faceIndex=Math.floor(b/3),r.face.materialIndex=g.materialIndex,e.push(r))}}else{let p=Math.max(0,f.start),_=Math.min(a.count,f.start+f.count);for(let g=p,m=_;g<m;g+=3){let M=a.getX(g),S=a.getX(g+1),b=a.getX(g+2);r=Vo(this,o,t,n,c,h,d,M,S,b),r&&(r.faceIndex=Math.floor(g/3),e.push(r))}}else if(l!==void 0)if(Array.isArray(o))for(let p=0,_=u.length;p<_;p++){let g=u[p],m=o[g.materialIndex],M=Math.max(g.start,f.start),S=Math.min(l.count,Math.min(g.start+g.count,f.start+f.count));for(let b=M,E=S;b<E;b+=3){let T=b,C=b+1,y=b+2;r=Vo(this,m,t,n,c,h,d,T,C,y),r&&(r.faceIndex=Math.floor(b/3),r.face.materialIndex=g.materialIndex,e.push(r))}}else{let p=Math.max(0,f.start),_=Math.min(l.count,f.start+f.count);for(let g=p,m=_;g<m;g+=3){let M=g,S=g+1,b=g+2;r=Vo(this,o,t,n,c,h,d,M,S,b),r&&(r.faceIndex=Math.floor(g/3),e.push(r))}}}};function c_(i,t,e,n,r,s,o,a){let l;if(t.side===Ke?l=n.intersectTriangle(o,s,r,!0,a):l=n.intersectTriangle(r,s,o,t.side===Ln,a),l===null)return null;zo.copy(a),zo.applyMatrix4(i.matrixWorld);let c=e.ray.origin.distanceTo(zo);return c<e.near||c>e.far?null:{distance:c,point:zo.clone(),object:i}}function Vo(i,t,e,n,r,s,o,a,l,c){i.getVertexPosition(a,Uo),i.getVertexPosition(l,Bo),i.getVertexPosition(c,ko);let h=c_(i,t,e,n,Uo,Bo,ko,Cd);if(h){let d=new w;Si.getBarycoord(Cd,Uo,Bo,ko,d),r&&(h.uv=Si.getInterpolatedAttribute(r,a,l,c,d,new xt)),s&&(h.uv1=Si.getInterpolatedAttribute(s,a,l,c,d,new xt)),o&&(h.normal=Si.getInterpolatedAttribute(o,a,l,c,d,new w),h.normal.dot(n.direction)>0&&h.normal.multiplyScalar(-1));let u={a,b:l,c,normal:new w,materialIndex:0};Si.getNormal(Uo,Bo,ko,u.normal),h.face=u,h.barycoord=d}return h}var Ur=class extends qe{constructor(t=null,e=1,n=1,r,s,o,a,l,c=Be,h=Be,d,u){super(null,o,a,l,c,h,r,s,d,u),this.isDataTexture=!0,this.image={data:t,width:e,height:n},this.generateMipmaps=!1,this.flipY=!1,this.unpackAlignment=1}};var an=class extends oe{constructor(t,e,n,r=1){super(t,e,n),this.isInstancedBufferAttribute=!0,this.meshPerAttribute=r}copy(t){return super.copy(t),this.meshPerAttribute=t.meshPerAttribute,this}toJSON(){let t=super.toJSON();return t.meshPerAttribute=this.meshPerAttribute,t.isInstancedBufferAttribute=!0,t}};var ji=new on,h_=new xt(.5,.5),Go=new w,Yi=class{constructor(t=new Rn,e=new Rn,n=new Rn,r=new Rn,s=new Rn,o=new Rn){this.planes=[t,e,n,r,s,o]}set(t,e,n,r,s,o){let a=this.planes;return a[0].copy(t),a[1].copy(e),a[2].copy(n),a[3].copy(r),a[4].copy(s),a[5].copy(o),this}copy(t){let e=this.planes;for(let n=0;n<6;n++)e[n].copy(t.planes[n]);return this}setFromProjectionMatrix(t,e=Pn,n=!1){let r=this.planes,s=t.elements,o=s[0],a=s[1],l=s[2],c=s[3],h=s[4],d=s[5],u=s[6],f=s[7],p=s[8],_=s[9],g=s[10],m=s[11],M=s[12],S=s[13],b=s[14],E=s[15];if(r[0].setComponents(c-o,f-h,m-p,E-M).normalize(),r[1].setComponents(c+o,f+h,m+p,E+M).normalize(),r[2].setComponents(c+a,f+d,m+_,E+S).normalize(),r[3].setComponents(c-a,f-d,m-_,E-S).normalize(),n)r[4].setComponents(l,u,g,b).normalize(),r[5].setComponents(c-l,f-u,m-g,E-b).normalize();else if(r[4].setComponents(c-l,f-u,m-g,E-b).normalize(),e===Pn)r[5].setComponents(c+l,f+u,m+g,E+b).normalize();else if(e===Ms)r[5].setComponents(l,u,g,b).normalize();else throw new Error("THREE.Frustum.setFromProjectionMatrix(): Invalid coordinate system: "+e);return this}intersectsObject(t){if(t.boundingSphere!==void 0)t.boundingSphere===null&&t.computeBoundingSphere(),ji.copy(t.boundingSphere).applyMatrix4(t.matrixWorld);else{let e=t.geometry;e.boundingSphere===null&&e.computeBoundingSphere(),ji.copy(e.boundingSphere).applyMatrix4(t.matrixWorld)}return this.intersectsSphere(ji)}intersectsSprite(t){ji.center.set(0,0,0);let e=h_.distanceTo(t.center);return ji.radius=.7071067811865476+e,ji.applyMatrix4(t.matrixWorld),this.intersectsSphere(ji)}intersectsSphere(t){let e=this.planes,n=t.center,r=-t.radius;for(let s=0;s<6;s++)if(e[s].distanceToPoint(n)<r)return!1;return!0}intersectsBox(t){let e=this.planes;for(let n=0;n<6;n++){let r=e[n];if(Go.x=r.normal.x>0?t.max.x:t.min.x,Go.y=r.normal.y>0?t.max.y:t.min.y,Go.z=r.normal.z>0?t.max.z:t.min.z,r.distanceToPoint(Go)<0)return!1}return!0}containsPoint(t){let e=this.planes;for(let n=0;n<6;n++)if(e[n].distanceToPoint(t)<0)return!1;return!0}clone(){return new this.constructor().copy(this)}};var ma=class extends ri{constructor(t){super(),this.isLineBasicMaterial=!0,this.type="LineBasicMaterial",this.color=new it(16777215),this.map=null,this.linewidth=1,this.linecap="round",this.linejoin="round",this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.linewidth=t.linewidth,this.linecap=t.linecap,this.linejoin=t.linejoin,this.fog=t.fog,this}},ga=new w,_a=new w,Pd=new Dt,fs=new Nr,Wo=new on,Zc=new w,Id=new w,Rs=class extends sn{constructor(t=new ae,e=new ma){super(),this.isLine=!0,this.type="Line",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}computeLineDistances(){let t=this.geometry;if(t.index===null){let e=t.attributes.position,n=[0];for(let r=1,s=e.count;r<s;r++)ga.fromBufferAttribute(e,r-1),_a.fromBufferAttribute(e,r),n[r]=n[r-1],n[r]+=ga.distanceTo(_a);t.setAttribute("lineDistance",new pe(n,1))}else Ct("Line.computeLineDistances(): Computation only possible with non-indexed BufferGeometry.");return this}intersectsFrustum(t){return t.intersectsObject(this)}raycast(t,e){let n=this.geometry,r=this.matrixWorld,s=t.params.Line.threshold,o=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),Wo.copy(n.boundingSphere),Wo.applyMatrix4(r),Wo.radius+=s,t.ray.intersectsSphere(Wo)===!1)return;Pd.copy(r).invert(),fs.copy(t.ray).applyMatrix4(Pd);let a=s/((this.scale.x+this.scale.y+this.scale.z)/3),l=a*a,c=this.isLineSegments?2:1,h=n.index,u=n.attributes.position;if(h!==null){let f=Math.max(0,o.start),p=Math.min(h.count,o.start+o.count);for(let _=f,g=p-1;_<g;_+=c){let m=h.getX(_),M=h.getX(_+1),S=jo(this,t,fs,l,m,M,_);S&&e.push(S)}if(this.isLineLoop){let _=h.getX(p-1),g=h.getX(f),m=jo(this,t,fs,l,_,g,p-1);m&&e.push(m)}}else{let f=Math.max(0,o.start),p=Math.min(u.count,o.start+o.count);for(let _=f,g=p-1;_<g;_+=c){let m=jo(this,t,fs,l,_,_+1,_);m&&e.push(m)}if(this.isLineLoop){let _=jo(this,t,fs,l,p-1,f,p-1);_&&e.push(_)}}}updateMorphTargets(){let e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){let r=e[n[0]];if(r!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let s=0,o=r.length;s<o;s++){let a=r[s].name||String(s);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=s}}}}};function jo(i,t,e,n,r,s,o){let a=i.geometry.attributes.position;if(ga.fromBufferAttribute(a,r),_a.fromBufferAttribute(a,s),e.distanceSqToSegment(ga,_a,Zc,Id)>n)return;Zc.applyMatrix4(i.matrixWorld);let c=t.ray.origin.distanceTo(Zc);if(!(c<t.near||c>t.far))return{distance:c,point:Id.clone().applyMatrix4(i.matrixWorld),index:o,face:null,faceIndex:null,barycoord:null,object:i}}var xa=class extends ri{constructor(t){super(),this.isPointsMaterial=!0,this.type="PointsMaterial",this.color=new it(16777215),this.map=null,this.alphaMap=null,this.size=1,this.sizeAttenuation=!0,this.fog=!0,this.setValues(t)}copy(t){return super.copy(t),this.color.copy(t.color),this.map=t.map,this.alphaMap=t.alphaMap,this.size=t.size,this.sizeAttenuation=t.sizeAttenuation,this.fog=t.fog,this}},Ld=new Dt,sh=new Nr,Xo=new on,qo=new w,Br=class extends sn{constructor(t=new ae,e=new xa){super(),this.isPoints=!0,this.type="Points",this.geometry=t,this.material=e,this.morphTargetDictionary=void 0,this.morphTargetInfluences=void 0,this.updateMorphTargets()}copy(t,e){return super.copy(t,e),this.material=Array.isArray(t.material)?t.material.slice():t.material,this.geometry=t.geometry,this}intersectsFrustum(t){return t.intersectsObject(this)}raycast(t,e){let n=this.geometry,r=this.matrixWorld,s=t.params.Points.threshold,o=n.drawRange;if(n.boundingSphere===null&&n.computeBoundingSphere(),Xo.copy(n.boundingSphere),Xo.applyMatrix4(r),Xo.radius+=s,t.ray.intersectsSphere(Xo)===!1)return;Ld.copy(r).invert(),sh.copy(t.ray).applyMatrix4(Ld);let a=s/((this.scale.x+this.scale.y+this.scale.z)/3),l=a*a,c=n.index,d=n.attributes.position;if(c!==null){let u=Math.max(0,o.start),f=Math.min(c.count,o.start+o.count);for(let p=u,_=f;p<_;p++){let g=c.getX(p);qo.fromBufferAttribute(d,g),Dd(qo,g,l,r,t,e,this)}}else{let u=Math.max(0,o.start),f=Math.min(d.count,o.start+o.count);for(let p=u,_=f;p<_;p++)qo.fromBufferAttribute(d,p),Dd(qo,p,l,r,t,e,this)}}updateMorphTargets(){let e=this.geometry.morphAttributes,n=Object.keys(e);if(n.length>0){let r=e[n[0]];if(r!==void 0){this.morphTargetInfluences=[],this.morphTargetDictionary={};for(let s=0,o=r.length;s<o;s++){let a=r[s].name||String(s);this.morphTargetInfluences.push(0),this.morphTargetDictionary[a]=s}}}}};function Dd(i,t,e,n,r,s,o){let a=sh.distanceSqToPoint(i);if(a<e){let l=new w;sh.closestPointToPoint(i,l),l.applyMatrix4(n);let c=r.ray.origin.distanceTo(l);if(c<r.near||c>r.far)return;s.push({distance:c,distanceToRay:Math.sqrt(a),point:l,index:t,face:null,faceIndex:null,barycoord:null,object:o})}}var Cs=class extends qe{constructor(t=[],e=Ii,n,r,s,o,a,l,c,h){super(t,e,n,r,s,o,a,l,c,h),this.isCubeTexture=!0,this.flipY=!1}get images(){return this.image}set images(t){this.image=t}},Ei=class extends qe{constructor(t,e,n,r,s,o,a,l,c){super(t,e,n,r,s,o,a,l,c),this.isCanvasTexture=!0,this.needsUpdate=!0}};var Ti=class extends qe{constructor(t,e,n=Fn,r,s,o,a=Be,l=Be,c,h=Gn,d=1){if(h!==Gn&&h!==Li)throw new Error("THREE.DepthTexture: format must be either THREE.DepthFormat or THREE.DepthStencilFormat");let u={width:t,height:e,depth:d};super(u,r,s,o,a,l,h,n,c),this.isDepthTexture=!0,this.flipY=!1,this.generateMipmaps=!1,this.compareFunction=null}copy(t){return super.copy(t),this.source=new Fr(Object.assign({},t.image)),this.compareFunction=t.compareFunction,this}toJSON(t){let e=super.toJSON(t);return e.compareFunction=this.compareFunction,e}},ba=class extends Ti{constructor(t,e=Fn,n=Ii,r,s,o=Be,a=Be,l,c=Gn){let h={width:t,height:t,depth:1},d=[h,h,h,h,h,h];super(t,t,e,n,r,s,o,a,l,c),this.image=d,this.isCubeDepthTexture=!0,this.isCubeTexture=!0}get images(){return this.image}set images(t){this.image=t}},Ps=class extends qe{constructor(t=null){super(),this.sourceTexture=t,this.isExternalTexture=!0}copy(t){return super.copy(t),this.sourceTexture=t.sourceTexture,this}},kr=class i extends ae{constructor(t=1,e=1,n=1,r=1,s=1,o=1){super(),this.type="BoxGeometry",this.parameters={width:t,height:e,depth:n,widthSegments:r,heightSegments:s,depthSegments:o};let a=this;r=Math.floor(r),s=Math.floor(s),o=Math.floor(o);let l=[],c=[],h=[],d=[],u=0,f=0;p("z","y","x",-1,-1,n,e,t,o,s,0),p("z","y","x",1,-1,n,e,-t,o,s,1),p("x","z","y",1,1,t,n,e,r,o,2),p("x","z","y",1,-1,t,n,-e,r,o,3),p("x","y","z",1,-1,t,e,n,r,s,4),p("x","y","z",-1,-1,t,e,-n,r,s,5),this.setIndex(l),this.setAttribute("position",new pe(c,3)),this.setAttribute("normal",new pe(h,3)),this.setAttribute("uv",new pe(d,2));function p(_,g,m,M,S,b,E,T,C,y,A){let P=b/C,F=E/y,N=b/2,z=E/2,D=T/2,B=C+1,W=y+1,j=0,Q=0,X=new w;for(let J=0;J<W;J++){let et=J*F-z;for(let Rt=0;Rt<B;Rt++){let wt=Rt*P-N;X[_]=wt*M,X[g]=et*S,X[m]=D,c.push(X.x,X.y,X.z),X[_]=0,X[g]=0,X[m]=T>0?1:-1,h.push(X.x,X.y,X.z),d.push(Rt/C),d.push(1-J/y),j+=1}}for(let J=0;J<y;J++)for(let et=0;et<C;et++){let Rt=u+et+B*J,wt=u+et+B*(J+1),ce=u+(et+1)+B*(J+1),qt=u+(et+1)+B*J;l.push(Rt,wt,qt),l.push(wt,ce,qt),Q+=6}a.addGroup(f,Q,A),f+=Q,u+=j}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new i(t.width,t.height,t.depth,t.widthSegments,t.heightSegments,t.depthSegments)}};var un=class{constructor(){this.type="Curve",this.arcLengthDivisions=200,this.needsUpdate=!1,this.cacheArcLengths=null}getPoint(){Ct("Curve: .getPoint() not implemented.")}getPointAt(t,e){let n=this.getUtoTmapping(t);return this.getPoint(n,e)}getPoints(t=5){let e=[];for(let n=0;n<=t;n++)e.push(this.getPoint(n/t));return e}getSpacedPoints(t=5){let e=[];for(let n=0;n<=t;n++)e.push(this.getPointAt(n/t));return e}getLength(){let t=this.getLengths();return t[t.length-1]}getLengths(t=this.arcLengthDivisions){if(this.cacheArcLengths&&this.cacheArcLengths.length===t+1&&!this.needsUpdate)return this.cacheArcLengths;this.needsUpdate=!1;let e=[],n,r=this.getPoint(0),s=0;e.push(0);for(let o=1;o<=t;o++)n=this.getPoint(o/t),s+=n.distanceTo(r),e.push(s),r=n;return this.cacheArcLengths=e,e}updateArcLengths(){this.needsUpdate=!0,this.getLengths()}getUtoTmapping(t,e=null){let n=this.getLengths(),r=0,s=n.length,o;e?o=e:o=t*n[s-1];let a=0,l=s-1,c;for(;a<=l;)if(r=Math.floor(a+(l-a)/2),c=n[r]-o,c<0)a=r+1;else if(c>0)l=r-1;else{l=r;break}if(r=l,n[r]===o)return r/(s-1);let h=n[r],u=n[r+1]-h,f=(o-h)/u;return(r+f)/(s-1)}getTangent(t,e){let r=t-1e-4,s=t+1e-4;r<0&&(r=0),s>1&&(s=1);let o=this.getPoint(r),a=this.getPoint(s),l=e||(o.isVector2?new xt:new w);return l.copy(a).sub(o).normalize(),l}getTangentAt(t,e){let n=this.getUtoTmapping(t);return this.getTangent(n,e)}computeFrenetFrames(t,e=!1){let n=new w,r=[],s=[],o=[],a=new w,l=new Dt;for(let f=0;f<=t;f++){let p=f/t;r[f]=this.getTangentAt(p,new w)}s[0]=new w,o[0]=new w;let c=Number.MAX_VALUE,h=Math.abs(r[0].x),d=Math.abs(r[0].y),u=Math.abs(r[0].z);h<=c&&(c=h,n.set(1,0,0)),d<=c&&(c=d,n.set(0,1,0)),u<=c&&n.set(0,0,1),a.crossVectors(r[0],n).normalize(),s[0].crossVectors(r[0],a),o[0].crossVectors(r[0],s[0]);for(let f=1;f<=t;f++){if(s[f]=s[f-1].clone(),o[f]=o[f-1].clone(),a.crossVectors(r[f-1],r[f]),a.length()>Number.EPSILON){a.normalize();let p=Math.acos(Nt(r[f-1].dot(r[f]),-1,1));s[f].applyMatrix4(l.makeRotationAxis(a,p))}o[f].crossVectors(r[f],s[f])}if(e===!0){let f=Math.acos(Nt(s[0].dot(s[t]),-1,1));f/=t,r[0].dot(a.crossVectors(s[0],s[t]))>0&&(f=-f);for(let p=1;p<=t;p++)s[p].applyMatrix4(l.makeRotationAxis(r[p],f*p)),o[p].crossVectors(r[p],s[p])}return{tangents:r,normals:s,binormals:o}}clone(){return new this.constructor().copy(this)}copy(t){return this.arcLengthDivisions=t.arcLengthDivisions,this}toJSON(){let t={metadata:{version:4.7,type:"Curve",generator:"Curve.toJSON"}};return t.arcLengthDivisions=this.arcLengthDivisions,t.type=this.type,t}fromJSON(t){return this.arcLengthDivisions=t.arcLengthDivisions,this}},Hr=class extends un{constructor(t=0,e=0,n=1,r=1,s=0,o=Math.PI*2,a=!1,l=0){super(),this.isEllipseCurve=!0,this.type="EllipseCurve",this.aX=t,this.aY=e,this.xRadius=n,this.yRadius=r,this.aStartAngle=s,this.aEndAngle=o,this.aClockwise=a,this.aRotation=l}getPoint(t,e=new xt){let n=e,r=Math.PI*2,s=this.aEndAngle-this.aStartAngle,o=Math.abs(s)<Number.EPSILON;for(;s<0;)s+=r;for(;s>r;)s-=r;s<Number.EPSILON&&(o?s=0:s=r),this.aClockwise===!0&&!o&&(s===r?s=-r:s=s-r);let a=this.aStartAngle+t*s,l=this.aX+this.xRadius*Math.cos(a),c=this.aY+this.yRadius*Math.sin(a);if(this.aRotation!==0){let h=Math.cos(this.aRotation),d=Math.sin(this.aRotation),u=l-this.aX,f=c-this.aY;l=u*h-f*d+this.aX,c=u*d+f*h+this.aY}return n.set(l,c)}copy(t){return super.copy(t),this.aX=t.aX,this.aY=t.aY,this.xRadius=t.xRadius,this.yRadius=t.yRadius,this.aStartAngle=t.aStartAngle,this.aEndAngle=t.aEndAngle,this.aClockwise=t.aClockwise,this.aRotation=t.aRotation,this}toJSON(){let t=super.toJSON();return t.aX=this.aX,t.aY=this.aY,t.xRadius=this.xRadius,t.yRadius=this.yRadius,t.aStartAngle=this.aStartAngle,t.aEndAngle=this.aEndAngle,t.aClockwise=this.aClockwise,t.aRotation=this.aRotation,t}fromJSON(t){return super.fromJSON(t),this.aX=t.aX,this.aY=t.aY,this.xRadius=t.xRadius,this.yRadius=t.yRadius,this.aStartAngle=t.aStartAngle,this.aEndAngle=t.aEndAngle,this.aClockwise=t.aClockwise,this.aRotation=t.aRotation,this}},ya=class extends Hr{constructor(t,e,n,r,s,o){super(t,e,n,n,r,s,o),this.isArcCurve=!0,this.type="ArcCurve"}};function Nh(){let i=0,t=0,e=0,n=0;function r(s,o,a,l){i=s,t=a,e=-3*s+3*o-2*a-l,n=2*s-2*o+a+l}return{initCatmullRom:function(s,o,a,l,c){r(o,a,c*(a-s),c*(l-o))},initNonuniformCatmullRom:function(s,o,a,l,c,h,d){let u=(o-s)/c-(a-s)/(c+h)+(a-o)/h,f=(a-o)/h-(l-o)/(h+d)+(l-a)/d;u*=h,f*=h,r(o,a,u,f)},calc:function(s){let o=s*s,a=o*s;return i+t*s+e*o+n*a}}}var Fd=new w,Od=new w,$c=new Nh,Jc=new Nh,Kc=new Nh,va=class extends un{constructor(t=[],e=!1,n="centripetal",r=.5){super(),this.isCatmullRomCurve3=!0,this.type="CatmullRomCurve3",this.points=t,this.closed=e,this.curveType=n,this.tension=r}getPoint(t,e=new w){let n=e,r=this.points,s=r.length,o=(s-(this.closed?0:1))*t,a=Math.floor(o),l=o-a;this.closed?a+=a>0?0:(Math.floor(Math.abs(a)/s)+1)*s:l===0&&a===s-1&&(a=s-2,l=1);let c,h;this.closed||a>0?c=r[(a-1)%s]:(Od.subVectors(r[0],r[1]).add(r[0]),c=Od);let d=r[a%s],u=r[(a+1)%s];if(this.closed||a+2<s?h=r[(a+2)%s]:(Fd.subVectors(r[s-1],r[s-2]).add(r[s-1]),h=Fd),this.curveType==="centripetal"||this.curveType==="chordal"){let f=this.curveType==="chordal"?.5:.25,p=Math.pow(c.distanceToSquared(d),f),_=Math.pow(d.distanceToSquared(u),f),g=Math.pow(u.distanceToSquared(h),f);_<1e-4&&(_=1),p<1e-4&&(p=_),g<1e-4&&(g=_),$c.initNonuniformCatmullRom(c.x,d.x,u.x,h.x,p,_,g),Jc.initNonuniformCatmullRom(c.y,d.y,u.y,h.y,p,_,g),Kc.initNonuniformCatmullRom(c.z,d.z,u.z,h.z,p,_,g)}else this.curveType==="catmullrom"&&($c.initCatmullRom(c.x,d.x,u.x,h.x,this.tension),Jc.initCatmullRom(c.y,d.y,u.y,h.y,this.tension),Kc.initCatmullRom(c.z,d.z,u.z,h.z,this.tension));return n.set($c.calc(l),Jc.calc(l),Kc.calc(l)),n}copy(t){super.copy(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){let r=t.points[e];this.points.push(r.clone())}return this.closed=t.closed,this.curveType=t.curveType,this.tension=t.tension,this}toJSON(){let t=super.toJSON();t.points=[];for(let e=0,n=this.points.length;e<n;e++){let r=this.points[e];t.points.push(r.toArray())}return t.closed=this.closed,t.curveType=this.curveType,t.tension=this.tension,t}fromJSON(t){super.fromJSON(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){let r=t.points[e];this.points.push(new w().fromArray(r))}return this.closed=t.closed,this.curveType=t.curveType,this.tension=t.tension,this}};function Nd(i,t,e,n,r){let s=(n-t)*.5,o=(r-e)*.5,a=i*i,l=i*a;return(2*e-2*n+s+o)*l+(-3*e+3*n-2*s-o)*a+s*i+e}function u_(i,t){let e=1-i;return e*e*t}function d_(i,t){return 2*(1-i)*i*t}function f_(i,t){return i*i*t}function _s(i,t,e,n){return u_(i,t)+d_(i,e)+f_(i,n)}function p_(i,t){let e=1-i;return e*e*e*t}function m_(i,t){let e=1-i;return 3*e*e*i*t}function g_(i,t){return 3*(1-i)*i*i*t}function __(i,t){return i*i*i*t}function xs(i,t,e,n,r){return p_(i,t)+m_(i,e)+g_(i,n)+__(i,r)}var Is=class extends un{constructor(t=new xt,e=new xt,n=new xt,r=new xt){super(),this.isCubicBezierCurve=!0,this.type="CubicBezierCurve",this.v0=t,this.v1=e,this.v2=n,this.v3=r}getPoint(t,e=new xt){let n=e,r=this.v0,s=this.v1,o=this.v2,a=this.v3;return n.set(xs(t,r.x,s.x,o.x,a.x),xs(t,r.y,s.y,o.y,a.y)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this.v3.copy(t.v3),this}toJSON(){let t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t.v3=this.v3.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this.v3.fromArray(t.v3),this}},zr=class extends un{constructor(t=new w,e=new w,n=new w,r=new w){super(),this.isCubicBezierCurve3=!0,this.type="CubicBezierCurve3",this.v0=t,this.v1=e,this.v2=n,this.v3=r}getPoint(t,e=new w){let n=e,r=this.v0,s=this.v1,o=this.v2,a=this.v3;return n.set(xs(t,r.x,s.x,o.x,a.x),xs(t,r.y,s.y,o.y,a.y),xs(t,r.z,s.z,o.z,a.z)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this.v3.copy(t.v3),this}toJSON(){let t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t.v3=this.v3.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this.v3.fromArray(t.v3),this}},Ls=class extends un{constructor(t=new xt,e=new xt){super(),this.isLineCurve=!0,this.type="LineCurve",this.v1=t,this.v2=e}getPoint(t,e=new xt){let n=e;return t===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(t).add(this.v1)),n}getPointAt(t,e){return this.getPoint(t,e)}getTangent(t,e=new xt){return e.subVectors(this.v2,this.v1).normalize()}getTangentAt(t,e){return this.getTangent(t,e)}copy(t){return super.copy(t),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){let t=super.toJSON();return t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}},Vr=class extends un{constructor(t=new w,e=new w){super(),this.isLineCurve3=!0,this.type="LineCurve3",this.v1=t,this.v2=e}getPoint(t,e=new w){let n=e;return t===1?n.copy(this.v2):(n.copy(this.v2).sub(this.v1),n.multiplyScalar(t).add(this.v1)),n}getPointAt(t,e){return this.getPoint(t,e)}getTangent(t,e=new w){return e.subVectors(this.v2,this.v1).normalize()}getTangentAt(t,e){return this.getTangent(t,e)}copy(t){return super.copy(t),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){let t=super.toJSON();return t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}},Ds=class extends un{constructor(t=new xt,e=new xt,n=new xt){super(),this.isQuadraticBezierCurve=!0,this.type="QuadraticBezierCurve",this.v0=t,this.v1=e,this.v2=n}getPoint(t,e=new xt){let n=e,r=this.v0,s=this.v1,o=this.v2;return n.set(_s(t,r.x,s.x,o.x),_s(t,r.y,s.y,o.y)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){let t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}},Ma=class extends un{constructor(t=new w,e=new w,n=new w){super(),this.isQuadraticBezierCurve3=!0,this.type="QuadraticBezierCurve3",this.v0=t,this.v1=e,this.v2=n}getPoint(t,e=new w){let n=e,r=this.v0,s=this.v1,o=this.v2;return n.set(_s(t,r.x,s.x,o.x),_s(t,r.y,s.y,o.y),_s(t,r.z,s.z,o.z)),n}copy(t){return super.copy(t),this.v0.copy(t.v0),this.v1.copy(t.v1),this.v2.copy(t.v2),this}toJSON(){let t=super.toJSON();return t.v0=this.v0.toArray(),t.v1=this.v1.toArray(),t.v2=this.v2.toArray(),t}fromJSON(t){return super.fromJSON(t),this.v0.fromArray(t.v0),this.v1.fromArray(t.v1),this.v2.fromArray(t.v2),this}},Fs=class extends un{constructor(t=[]){super(),this.isSplineCurve=!0,this.type="SplineCurve",this.points=t}getPoint(t,e=new xt){let n=e,r=this.points,s=(r.length-1)*t,o=Math.floor(s),a=s-o,l=r[o===0?o:o-1],c=r[o],h=r[o>r.length-2?r.length-1:o+1],d=r[o>r.length-3?r.length-1:o+2];return n.set(Nd(a,l.x,c.x,h.x,d.x),Nd(a,l.y,c.y,h.y,d.y)),n}copy(t){super.copy(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){let r=t.points[e];this.points.push(r.clone())}return this}toJSON(){let t=super.toJSON();t.points=[];for(let e=0,n=this.points.length;e<n;e++){let r=this.points[e];t.points.push(r.toArray())}return t}fromJSON(t){super.fromJSON(t),this.points=[];for(let e=0,n=t.points.length;e<n;e++){let r=t.points[e];this.points.push(new xt().fromArray(r))}return this}},Ud=Object.freeze({__proto__:null,ArcCurve:ya,CatmullRomCurve3:va,CubicBezierCurve:Is,CubicBezierCurve3:zr,EllipseCurve:Hr,LineCurve:Ls,LineCurve3:Vr,QuadraticBezierCurve:Ds,QuadraticBezierCurve3:Ma,SplineCurve:Fs}),Gr=class extends un{constructor(){super(),this.type="CurvePath",this.curves=[],this.autoClose=!1}add(t){this.curves.push(t)}closePath(){let t=this.curves[0].getPoint(0),e=this.curves[this.curves.length-1].getPoint(1);if(!t.equals(e)){let n=t.isVector2===!0?"LineCurve":"LineCurve3";this.curves.push(new Ud[n](e,t))}return this}getPoint(t,e){let n=t*this.getLength(),r=this.getCurveLengths(),s=0;for(;s<r.length;){if(r[s]>=n){let o=r[s]-n,a=this.curves[s],l=a.getLength(),c=l===0?0:1-o/l;return a.getPointAt(c,e)}s++}return null}getLength(){let t=this.getCurveLengths();return t[t.length-1]}updateArcLengths(){this.needsUpdate=!0,this.cacheLengths=null,this.getCurveLengths()}getCurveLengths(){if(this.cacheLengths&&this.cacheLengths.length===this.curves.length)return this.cacheLengths;let t=[],e=0;for(let n=0,r=this.curves.length;n<r;n++)e+=this.curves[n].getLength(),t.push(e);return this.cacheLengths=t,t}getSpacedPoints(t=40){let e=[];for(let n=0;n<=t;n++)e.push(this.getPoint(n/t));return this.autoClose&&e.push(e[0]),e}getPoints(t=12){let e=[],n;for(let r=0,s=this.curves;r<s.length;r++){let o=s[r],a=o.isEllipseCurve?t*2:o.isLineCurve||o.isLineCurve3?1:o.isSplineCurve?t*o.points.length:t,l=o.getPoints(a);for(let c=0;c<l.length;c++){let h=l[c];n&&n.equals(h)||(e.push(h),n=h)}}return this.autoClose&&e.length>1&&!e[e.length-1].equals(e[0])&&e.push(e[0]),e}copy(t){super.copy(t),this.curves=[];for(let e=0,n=t.curves.length;e<n;e++){let r=t.curves[e];this.curves.push(r.clone())}return this.autoClose=t.autoClose,this}toJSON(){let t=super.toJSON();t.autoClose=this.autoClose,t.curves=[];for(let e=0,n=this.curves.length;e<n;e++){let r=this.curves[e];t.curves.push(r.toJSON())}return t}fromJSON(t){super.fromJSON(t),this.autoClose=t.autoClose,this.curves=[];for(let e=0,n=t.curves.length;e<n;e++){let r=t.curves[e];this.curves.push(new Ud[r.type]().fromJSON(r))}return this}},Os=class extends Gr{constructor(t){super(),this.type="Path",this.currentPoint=new xt,t&&this.setFromPoints(t)}setFromPoints(t){this.moveTo(t[0].x,t[0].y);for(let e=1,n=t.length;e<n;e++)this.lineTo(t[e].x,t[e].y);return this}moveTo(t,e){return this.currentPoint.set(t,e),this}lineTo(t,e){let n=new Ls(this.currentPoint.clone(),new xt(t,e));return this.curves.push(n),this.currentPoint.set(t,e),this}quadraticCurveTo(t,e,n,r){let s=new Ds(this.currentPoint.clone(),new xt(t,e),new xt(n,r));return this.curves.push(s),this.currentPoint.set(n,r),this}bezierCurveTo(t,e,n,r,s,o){let a=new Is(this.currentPoint.clone(),new xt(t,e),new xt(n,r),new xt(s,o));return this.curves.push(a),this.currentPoint.set(s,o),this}splineThru(t){let e=[this.currentPoint.clone()].concat(t),n=new Fs(e);return this.curves.push(n),this.currentPoint.copy(t[t.length-1]),this}arc(t,e,n,r,s,o){let a=this.currentPoint.x,l=this.currentPoint.y;return this.absarc(t+a,e+l,n,r,s,o),this}absarc(t,e,n,r,s,o){return this.absellipse(t,e,n,n,r,s,o),this}ellipse(t,e,n,r,s,o,a,l){let c=this.currentPoint.x,h=this.currentPoint.y;return this.absellipse(t+c,e+h,n,r,s,o,a,l),this}absellipse(t,e,n,r,s,o,a,l){let c=new Hr(t,e,n,r,s,o,a,l);if(this.curves.length>0){let d=c.getPoint(0);d.equals(this.currentPoint)||this.lineTo(d.x,d.y)}this.curves.push(c);let h=c.getPoint(1);return this.currentPoint.copy(h),this}copy(t){return super.copy(t),this.currentPoint.copy(t.currentPoint),this}toJSON(){let t=super.toJSON();return t.currentPoint=this.currentPoint.toArray(),t}fromJSON(t){return super.fromJSON(t),this.currentPoint.fromArray(t.currentPoint),this}},Wr=class extends Os{constructor(t){super(t),this.uuid=Vn(),this.type="Shape",this.holes=[]}getPointsHoles(t){let e=[];for(let n=0,r=this.holes.length;n<r;n++)e[n]=this.holes[n].getPoints(t);return e}extractPoints(t){return{shape:this.getPoints(t),holes:this.getPointsHoles(t)}}copy(t){super.copy(t),this.holes=[];for(let e=0,n=t.holes.length;e<n;e++){let r=t.holes[e];this.holes.push(r.clone())}return this}toJSON(){let t=super.toJSON();t.uuid=this.uuid,t.holes=[];for(let e=0,n=this.holes.length;e<n;e++){let r=this.holes[e];t.holes.push(r.toJSON())}return t}fromJSON(t){super.fromJSON(t),this.uuid=t.uuid,this.holes=[];for(let e=0,n=t.holes.length;e<n;e++){let r=t.holes[e];this.holes.push(new Os().fromJSON(r))}return this}};function x_(i,t,e=2){let n=t&&t.length,r=n?t[0]*e:i.length,s=Cf(i,0,r,e,!0),o=[];if(!s||s.next===s.prev)return o;let a,l,c;if(n&&(s=S_(i,t,s,e)),i.length>80*e){a=i[0],l=i[1];let h=a,d=l;for(let u=e;u<r;u+=e){let f=i[u],p=i[u+1];f<a&&(a=f),p<l&&(l=p),f>h&&(h=f),p>d&&(d=p)}c=Math.max(h-a,d-l),c=c!==0?32767/c:0}return Ns(s,o,e,a,l,c,0),o}function Cf(i,t,e,n,r){let s;if(r===F_(i,t,e,n)>0)for(let o=t;o<e;o+=n)s=Bd(o/n|0,i[o],i[o+1],s);else for(let o=e-n;o>=t;o-=n)s=Bd(o/n|0,i[o],i[o+1],s);return s&&jr(s,s.next)&&(Bs(s),s=s.next),s}function Zi(i,t){if(!i)return i;t||(t=i);let e=i,n;do if(n=!1,!e.steiner&&(jr(e,e.next)||Me(e.prev,e,e.next)===0)){if(Bs(e),e=t=e.prev,e===e.next)break;n=!0}else e=e.next;while(n||e!==t);return t}function Ns(i,t,e,n,r,s,o){if(!i)return;!o&&s&&R_(i,n,r,s);let a=i;for(;i.prev!==i.next;){let l=i.prev,c=i.next;if(s?y_(i,n,r,s):b_(i)){t.push(l.i,i.i,c.i),Bs(i),i=c.next,a=c.next;continue}if(i=c,i===a){o?o===1?(i=v_(Zi(i),t),Ns(i,t,e,n,r,s,2)):o===2&&M_(i,t,e,n,r,s):Ns(Zi(i),t,e,n,r,s,1);break}}}function b_(i){let t=i.prev,e=i,n=i.next;if(Me(t,e,n)>=0)return!1;let r=t.x,s=e.x,o=n.x,a=t.y,l=e.y,c=n.y,h=Math.min(r,s,o),d=Math.min(a,l,c),u=Math.max(r,s,o),f=Math.max(a,l,c),p=n.next;for(;p!==t;){if(p.x>=h&&p.x<=u&&p.y>=d&&p.y<=f&&ps(r,a,s,l,o,c,p.x,p.y)&&Me(p.prev,p,p.next)>=0)return!1;p=p.next}return!0}function y_(i,t,e,n){let r=i.prev,s=i,o=i.next;if(Me(r,s,o)>=0)return!1;let a=r.x,l=s.x,c=o.x,h=r.y,d=s.y,u=o.y,f=Math.min(a,l,c),p=Math.min(h,d,u),_=Math.max(a,l,c),g=Math.max(h,d,u),m=oh(f,p,t,e,n),M=oh(_,g,t,e,n),S=i.prevZ,b=i.nextZ;for(;S&&S.z>=m&&b&&b.z<=M;){if(S.x>=f&&S.x<=_&&S.y>=p&&S.y<=g&&S!==r&&S!==o&&ps(a,h,l,d,c,u,S.x,S.y)&&Me(S.prev,S,S.next)>=0||(S=S.prevZ,b.x>=f&&b.x<=_&&b.y>=p&&b.y<=g&&b!==r&&b!==o&&ps(a,h,l,d,c,u,b.x,b.y)&&Me(b.prev,b,b.next)>=0))return!1;b=b.nextZ}for(;S&&S.z>=m;){if(S.x>=f&&S.x<=_&&S.y>=p&&S.y<=g&&S!==r&&S!==o&&ps(a,h,l,d,c,u,S.x,S.y)&&Me(S.prev,S,S.next)>=0)return!1;S=S.prevZ}for(;b&&b.z<=M;){if(b.x>=f&&b.x<=_&&b.y>=p&&b.y<=g&&b!==r&&b!==o&&ps(a,h,l,d,c,u,b.x,b.y)&&Me(b.prev,b,b.next)>=0)return!1;b=b.nextZ}return!0}function v_(i,t){let e=i;do{let n=e.prev,r=e.next.next;!jr(n,r)&&If(n,e,e.next,r)&&Us(n,r)&&Us(r,n)&&(t.push(n.i,e.i,r.i),Bs(e),Bs(e.next),e=i=r),e=e.next}while(e!==i);return Zi(e)}function M_(i,t,e,n,r,s){let o=i;do{let a=o.next.next;for(;a!==o.prev;){if(o.i!==a.i&&I_(o,a)){let l=Lf(o,a);o=Zi(o,o.next),l=Zi(l,l.next),Ns(o,t,e,n,r,s,0),Ns(l,t,e,n,r,s,0);return}a=a.next}o=o.next}while(o!==i)}function S_(i,t,e,n){let r=[];for(let s=0,o=t.length;s<o;s++){let a=t[s]*n,l=s<o-1?t[s+1]*n:i.length,c=Cf(i,a,l,n,!1);c===c.next&&(c.steiner=!0),r.push(P_(c))}r.sort(E_);for(let s=0;s<r.length;s++)e=T_(r[s],e);return e}function E_(i,t){let e=i.x-t.x;if(e===0&&(e=i.y-t.y,e===0)){let n=(i.next.y-i.y)/(i.next.x-i.x),r=(t.next.y-t.y)/(t.next.x-t.x);e=n-r}return e}function T_(i,t){let e=w_(i,t);if(!e)return t;let n=Lf(e,i);return Zi(n,n.next),Zi(e,e.next)}function w_(i,t){let e=t,n=i.x,r=i.y,s=-1/0,o;if(jr(i,e))return e;do{if(jr(i,e.next))return e.next;if(r<=e.y&&r>=e.next.y&&e.next.y!==e.y){let d=e.x+(r-e.y)*(e.next.x-e.x)/(e.next.y-e.y);if(d<=n&&d>s&&(s=d,o=e.x<e.next.x?e:e.next,d===n))return o}e=e.next}while(e!==t);if(!o)return null;let a=o,l=o.x,c=o.y,h=1/0;e=o;do{if(n>=e.x&&e.x>=l&&n!==e.x&&Pf(r<c?n:s,r,l,c,r<c?s:n,r,e.x,e.y)){let d=Math.abs(r-e.y)/(n-e.x);Us(e,i)&&(d<h||d===h&&(e.x>o.x||e.x===o.x&&A_(o,e)))&&(o=e,h=d)}e=e.next}while(e!==a);return o}function A_(i,t){return Me(i.prev,i,t.prev)<0&&Me(t.next,i,i.next)<0}function R_(i,t,e,n){let r=i;do r.z===0&&(r.z=oh(r.x,r.y,t,e,n)),r.prevZ=r.prev,r.nextZ=r.next,r=r.next;while(r!==i);r.prevZ.nextZ=null,r.prevZ=null,C_(r)}function C_(i){let t,e=1;do{let n=i,r;i=null;let s=null;for(t=0;n;){t++;let o=n,a=0;for(let c=0;c<e&&(a++,o=o.nextZ,!!o);c++);let l=e;for(;a>0||l>0&&o;)a!==0&&(l===0||!o||n.z<=o.z)?(r=n,n=n.nextZ,a--):(r=o,o=o.nextZ,l--),s?s.nextZ=r:i=r,r.prevZ=s,s=r;n=o}s.nextZ=null,e*=2}while(t>1);return i}function oh(i,t,e,n,r){return i=(i-e)*r|0,t=(t-n)*r|0,i=(i|i<<8)&16711935,i=(i|i<<4)&252645135,i=(i|i<<2)&858993459,i=(i|i<<1)&1431655765,t=(t|t<<8)&16711935,t=(t|t<<4)&252645135,t=(t|t<<2)&858993459,t=(t|t<<1)&1431655765,i|t<<1}function P_(i){let t=i,e=i;do(t.x<e.x||t.x===e.x&&t.y<e.y)&&(e=t),t=t.next;while(t!==i);return e}function Pf(i,t,e,n,r,s,o,a){return(r-o)*(t-a)>=(i-o)*(s-a)&&(i-o)*(n-a)>=(e-o)*(t-a)&&(e-o)*(s-a)>=(r-o)*(n-a)}function ps(i,t,e,n,r,s,o,a){return!(i===o&&t===a)&&Pf(i,t,e,n,r,s,o,a)}function I_(i,t){return i.next.i!==t.i&&i.prev.i!==t.i&&!L_(i,t)&&(Us(i,t)&&Us(t,i)&&D_(i,t)&&(Me(i.prev,i,t.prev)||Me(i,t.prev,t))||jr(i,t)&&Me(i.prev,i,i.next)>0&&Me(t.prev,t,t.next)>0)}function Me(i,t,e){return(t.y-i.y)*(e.x-t.x)-(t.x-i.x)*(e.y-t.y)}function jr(i,t){return i.x===t.x&&i.y===t.y}function If(i,t,e,n){let r=Zo(Me(i,t,e)),s=Zo(Me(i,t,n)),o=Zo(Me(e,n,i)),a=Zo(Me(e,n,t));return!!(r!==s&&o!==a||r===0&&Yo(i,e,t)||s===0&&Yo(i,n,t)||o===0&&Yo(e,i,n)||a===0&&Yo(e,t,n))}function Yo(i,t,e){return t.x<=Math.max(i.x,e.x)&&t.x>=Math.min(i.x,e.x)&&t.y<=Math.max(i.y,e.y)&&t.y>=Math.min(i.y,e.y)}function Zo(i){return i>0?1:i<0?-1:0}function L_(i,t){let e=i;do{if(e.i!==i.i&&e.next.i!==i.i&&e.i!==t.i&&e.next.i!==t.i&&If(e,e.next,i,t))return!0;e=e.next}while(e!==i);return!1}function Us(i,t){return Me(i.prev,i,i.next)<0?Me(i,t,i.next)>=0&&Me(i,i.prev,t)>=0:Me(i,t,i.prev)<0||Me(i,i.next,t)<0}function D_(i,t){let e=i,n=!1,r=(i.x+t.x)/2,s=(i.y+t.y)/2;do e.y>s!=e.next.y>s&&e.next.y!==e.y&&r<(e.next.x-e.x)*(s-e.y)/(e.next.y-e.y)+e.x&&(n=!n),e=e.next;while(e!==i);return n}function Lf(i,t){let e=ah(i.i,i.x,i.y),n=ah(t.i,t.x,t.y),r=i.next,s=t.prev;return i.next=t,t.prev=i,e.next=r,r.prev=e,n.next=e,e.prev=n,s.next=n,n.prev=s,n}function Bd(i,t,e,n){let r=ah(i,t,e);return n?(r.next=n.next,r.prev=n,n.next.prev=r,n.next=r):(r.prev=r,r.next=r),r}function Bs(i){i.next.prev=i.prev,i.prev.next=i.next,i.prevZ&&(i.prevZ.nextZ=i.nextZ),i.nextZ&&(i.nextZ.prevZ=i.prevZ)}function ah(i,t,e){return{i,x:t,y:e,prev:null,next:null,z:0,prevZ:null,nextZ:null,steiner:!1}}function F_(i,t,e,n){let r=0;for(let s=t,o=e-n;s<e;s+=n)r+=(i[o]-i[s])*(i[s+1]+i[o+1]),o=s;return r}var lh=class{static triangulate(t,e,n=2){return x_(t,e,n)}},Cr=class i{static area(t){let e=t.length,n=0;for(let r=e-1,s=0;s<e;r=s++)n+=t[r].x*t[s].y-t[s].x*t[r].y;return n*.5}static isClockWise(t){return i.area(t)<0}static triangulateShape(t,e){let n=[],r=[],s=[];kd(t),Hd(n,t);let o=t.length;e.forEach(kd);for(let l=0;l<e.length;l++)r.push(o),o+=e[l].length,Hd(n,e[l]);let a=lh.triangulate(n,r);for(let l=0;l<a.length;l+=3)s.push(a.slice(l,l+3));return s}};function kd(i){let t=i.length;t>2&&i[t-1].equals(i[0])&&i.pop()}function Hd(i,t){for(let e=0;e<t.length;e++)i.push(t[e].x),i.push(t[e].y)}var ln=class i extends ae{constructor(t=1,e=1,n=1,r=1){super(),this.type="PlaneGeometry",this.parameters={width:t,height:e,widthSegments:n,heightSegments:r};let s=t/2,o=e/2,a=Math.floor(n),l=Math.floor(r),c=a+1,h=l+1,d=t/a,u=e/l,f=[],p=[],_=[],g=[];for(let m=0;m<h;m++){let M=m*u-o;for(let S=0;S<c;S++){let b=S*d-s;p.push(b,-M,0),_.push(0,0,1),g.push(S/a),g.push(1-m/l)}}for(let m=0;m<l;m++)for(let M=0;M<a;M++){let S=M+c*m,b=M+c*(m+1),E=M+1+c*(m+1),T=M+1+c*m;f.push(S,b,T),f.push(b,E,T)}this.setIndex(f),this.setAttribute("position",new pe(p,3)),this.setAttribute("normal",new pe(_,3)),this.setAttribute("uv",new pe(g,2))}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}static fromJSON(t){return new i(t.width,t.height,t.widthSegments,t.heightSegments)}};var ks=class i extends ae{constructor(t=new Wr([new xt(0,.5),new xt(-.5,-.5),new xt(.5,-.5)]),e=12){super(),this.type="ShapeGeometry",this.parameters={shapes:t,curveSegments:e};let n=[],r=[],s=[],o=[],a=0,l=0;if(Array.isArray(t)===!1)c(t);else for(let h=0;h<t.length;h++)c(t[h]),this.addGroup(a,l,h),a+=l,l=0;this.setIndex(n),this.setAttribute("position",new pe(r,3)),this.setAttribute("normal",new pe(s,3)),this.setAttribute("uv",new pe(o,2));function c(h){let d=r.length/3,u=h.extractPoints(e),f=u.shape,p=u.holes;Cr.isClockWise(f)===!1&&(f=f.reverse());for(let g=0,m=p.length;g<m;g++){let M=p[g];Cr.isClockWise(M)===!0&&(p[g]=M.reverse())}let _=Cr.triangulateShape(f,p);for(let g=0,m=p.length;g<m;g++){let M=p[g];f=f.concat(M)}for(let g=0,m=f.length;g<m;g++){let M=f[g];r.push(M.x,M.y,0),s.push(0,0,1),o.push(M.x,M.y)}for(let g=0,m=_.length;g<m;g++){let M=_[g],S=M[0]+d,b=M[1]+d,E=M[2]+d;n.push(S,b,E),l+=3}}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}toJSON(){let t=super.toJSON(),e=this.parameters.shapes;return O_(e,t)}static fromJSON(t,e){let n=[];for(let r=0,s=t.shapes.length;r<s;r++){let o=e[t.shapes[r]];n.push(o)}return new i(n,t.curveSegments)}};function O_(i,t){if(t.shapes=[],Array.isArray(i))for(let e=0,n=i.length;e<n;e++){let r=i[e];t.shapes.push(r.uuid)}else t.shapes.push(i.uuid);return t}var Hs=class extends ae{constructor(t=null){if(super(),this.type="WireframeGeometry",this.parameters={geometry:t},t!==null){let e=[],n=new Set,r=new w,s=new w;if(t.index!==null){let o=t.attributes.position,a=t.index,l=t.groups;l.length===0&&(l=[{start:0,count:a.count,materialIndex:0}]);for(let c=0,h=l.length;c<h;++c){let d=l[c],u=d.start,f=d.count;for(let p=u,_=u+f;p<_;p+=3)for(let g=0;g<3;g++){let m=a.getX(p+g),M=a.getX(p+(g+1)%3);r.fromBufferAttribute(o,m),s.fromBufferAttribute(o,M),zd(r,s,n)===!0&&(e.push(r.x,r.y,r.z),e.push(s.x,s.y,s.z))}}}else{let o=t.attributes.position;for(let a=0,l=o.count/3;a<l;a++)for(let c=0;c<3;c++){let h=3*a+c,d=3*a+(c+1)%3;r.fromBufferAttribute(o,h),s.fromBufferAttribute(o,d),zd(r,s,n)===!0&&(e.push(r.x,r.y,r.z),e.push(s.x,s.y,s.z))}}this.setAttribute("position",new pe(e,3))}}copy(t){return super.copy(t),this.parameters=Object.assign({},t.parameters),this}};function zd(i,t,e){let n=`${i.x},${i.y},${i.z}-${t.x},${t.y},${t.z}`,r=`${t.x},${t.y},${t.z}-${i.x},${i.y},${i.z}`;return e.has(n)===!0||e.has(r)===!0?!1:(e.add(n),e.add(r),!0)}function nr(i){let t={};for(let e in i){t[e]={};for(let n in i[e]){let r=i[e][n];if(Vd(r))r.isRenderTargetTexture?(Ct("UniformsUtils: Textures of render targets cannot be cloned via cloneUniforms() or mergeUniforms()."),t[e][n]=null):t[e][n]=r.clone();else if(Array.isArray(r))if(Vd(r[0])){let s=[];for(let o=0,a=r.length;o<a;o++)s[o]=r[o].clone();t[e][n]=s}else t[e][n]=r.slice();else t[e][n]=r}}return t}function Ye(i){let t={};for(let e=0;e<i.length;e++){let n=nr(i[e]);for(let r in n)t[r]=n[r]}return t}function Vd(i){return i&&(i.isColor||i.isMatrix3||i.isMatrix4||i.isVector2||i.isVector3||i.isVector4||i.isTexture||i.isQuaternion)}function N_(i){let t=[];for(let e=0;e<i.length;e++)t.push(i[e].clone());return t}function Uh(i){let t=i.getRenderTarget();return t===null?i.outputColorSpace:t.isXRRenderTarget===!0?t.texture.colorSpace:Xt.workingColorSpace}var no={clone:nr,merge:Ye},U_=`void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`,B_=`void main() {
	gl_FragColor = vec4( 1.0, 0.0, 0.0, 1.0 );
}`,xe=class extends ri{constructor(t){super(),this.isShaderMaterial=!0,this.type="ShaderMaterial",this.defines={},this.uniforms={},this.uniformsGroups=[],this.vertexShader=U_,this.fragmentShader=B_,this.linewidth=1,this.wireframe=!1,this.wireframeLinewidth=1,this.fog=!1,this.lights=!1,this.clipping=!1,this.forceSinglePass=!0,this.extensions={clipCullDistance:!1,multiDraw:!1},this.defaultAttributeValues={color:[1,1,1],uv:[0,0],uv1:[0,0]},this.index0AttributeName=void 0,this.uniformsNeedUpdate=!1,this.glslVersion=null,t!==void 0&&this.setValues(t)}copy(t){return super.copy(t),this.fragmentShader=t.fragmentShader,this.vertexShader=t.vertexShader,this.uniforms=nr(t.uniforms),this.uniformsGroups=N_(t.uniformsGroups),this.defines=Object.assign({},t.defines),this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this.fog=t.fog,this.lights=t.lights,this.clipping=t.clipping,this.extensions=Object.assign({},t.extensions),this.glslVersion=t.glslVersion,this.defaultAttributeValues=Object.assign({},t.defaultAttributeValues),this.index0AttributeName=t.index0AttributeName,this.uniformsNeedUpdate=t.uniformsNeedUpdate,this}toJSON(t){let e=super.toJSON(t);e.glslVersion=this.glslVersion,e.uniforms={};for(let r in this.uniforms){let o=this.uniforms[r].value;o&&o.isTexture?e.uniforms[r]={type:"t",value:o.toJSON(t).uuid}:o&&o.isColor?e.uniforms[r]={type:"c",value:o.getHex()}:o&&o.isVector2?e.uniforms[r]={type:"v2",value:o.toArray()}:o&&o.isVector3?e.uniforms[r]={type:"v3",value:o.toArray()}:o&&o.isVector4?e.uniforms[r]={type:"v4",value:o.toArray()}:o&&o.isMatrix3?e.uniforms[r]={type:"m3",value:o.toArray()}:o&&o.isMatrix4?e.uniforms[r]={type:"m4",value:o.toArray()}:e.uniforms[r]={value:o}}Object.keys(this.defines).length>0&&(e.defines=this.defines),e.vertexShader=this.vertexShader,e.fragmentShader=this.fragmentShader,e.lights=this.lights,e.clipping=this.clipping;let n={};for(let r in this.extensions)this.extensions[r]===!0&&(n[r]=!0);return Object.keys(n).length>0&&(e.extensions=n),e}fromJSON(t,e){if(super.fromJSON(t,e),t.uniforms!==void 0)for(let n in t.uniforms){let r=t.uniforms[n];switch(this.uniforms[n]={},r.type){case"t":this.uniforms[n].value=e[r.value]||null;break;case"c":this.uniforms[n].value=new it().setHex(r.value);break;case"v2":this.uniforms[n].value=new xt().fromArray(r.value);break;case"v3":this.uniforms[n].value=new w().fromArray(r.value);break;case"v4":this.uniforms[n].value=new ie().fromArray(r.value);break;case"m3":this.uniforms[n].value=new Ft().fromArray(r.value);break;case"m4":this.uniforms[n].value=new Dt().fromArray(r.value);break;default:this.uniforms[n].value=r.value}}if(t.defines!==void 0&&(this.defines=t.defines),t.vertexShader!==void 0&&(this.vertexShader=t.vertexShader),t.fragmentShader!==void 0&&(this.fragmentShader=t.fragmentShader),t.glslVersion!==void 0&&(this.glslVersion=t.glslVersion),t.extensions!==void 0)for(let n in t.extensions)this.extensions[n]=t.extensions[n];return t.lights!==void 0&&(this.lights=t.lights),t.clipping!==void 0&&(this.clipping=t.clipping),this}},Sa=class extends xe{constructor(t){super(t),this.isRawShaderMaterial=!0,this.type="RawShaderMaterial"}};var Ea=class extends ri{constructor(t){super(),this.isMeshDepthMaterial=!0,this.type="MeshDepthMaterial",this.depthPacking=gf,this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.wireframe=!1,this.wireframeLinewidth=1,this.setValues(t)}copy(t){return super.copy(t),this.depthPacking=t.depthPacking,this.map=t.map,this.alphaMap=t.alphaMap,this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this.wireframe=t.wireframe,this.wireframeLinewidth=t.wireframeLinewidth,this}},Ta=class extends ri{constructor(t){super(),this.isMeshDistanceMaterial=!0,this.type="MeshDistanceMaterial",this.map=null,this.alphaMap=null,this.displacementMap=null,this.displacementScale=1,this.displacementBias=0,this.setValues(t)}copy(t){return super.copy(t),this.map=t.map,this.alphaMap=t.alphaMap,this.displacementMap=t.displacementMap,this.displacementScale=t.displacementScale,this.displacementBias=t.displacementBias,this}};function Mr(i,t){return!i||i.constructor===t?i:typeof t.BYTES_PER_ELEMENT=="number"?new t(i):Array.prototype.slice.call(i)}function Qc(i){return i!==void 0&&i.inTangents!==void 0&&i.outTangents!==void 0}var wi=class{constructor(t,e,n,r){this.parameterPositions=t,this._cachedIndex=0,this.resultBuffer=r!==void 0?r:new e.constructor(n),this.sampleValues=e,this.valueSize=n,this.settings=null,this.DefaultSettings_={}}evaluate(t){let e=this.parameterPositions,n=this._cachedIndex,r=e[n],s=e[n-1];n:{t:{let o;e:{i:if(!(t<r)){for(let a=n+2;;){if(r===void 0){if(t<s)break i;return n=e.length,this._cachedIndex=n,this.copySampleValue_(n-1)}if(n===a)break;if(s=r,r=e[++n],t<r)break t}o=e.length;break e}if(!(t>=s)){let a=e[1];t<a&&(n=2,s=a);for(let l=n-2;;){if(s===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(n===l)break;if(r=s,s=e[--n-1],t>=s)break t}o=n,n=0;break e}break n}for(;n<o;){let a=n+o>>>1;t<e[a]?o=a:n=a+1}if(r=e[n],s=e[n-1],s===void 0)return this._cachedIndex=0,this.copySampleValue_(0);if(r===void 0)return n=e.length,this._cachedIndex=n,this.copySampleValue_(n-1)}this._cachedIndex=n,this.intervalChanged_(n,s,r)}return this.interpolate_(n,s,t,r)}getSettings_(){return this.settings||this.DefaultSettings_}copySampleValue_(t){let e=this.resultBuffer,n=this.sampleValues,r=this.valueSize,s=t*r;for(let o=0;o!==r;++o)e[o]=n[s+o];return e}interpolate_(){throw new Error("THREE.Interpolant: Call to abstract method.")}intervalChanged_(){}},wa=class extends wi{constructor(t,e,n,r){super(t,e,n,r),this._weightPrev=-0,this._offsetPrev=-0,this._weightNext=-0,this._offsetNext=-0,this.DefaultSettings_={endingStart:nh,endingEnd:nh}}intervalChanged_(t,e,n){let r=this.parameterPositions,s=t-2,o=t+1,a=r[s],l=r[o];if(a===void 0)switch(this.getSettings_().endingStart){case ih:s=t,a=2*e-n;break;case rh:s=r.length-2,a=e+r[s]-r[s+1];break;default:s=t,a=n}if(l===void 0)switch(this.getSettings_().endingEnd){case ih:o=t,l=2*n-e;break;case rh:o=1,l=n+r[1]-r[0];break;default:o=t-1,l=e}let c=(n-e)*.5,h=this.valueSize;this._weightPrev=c/(e-a),this._weightNext=c/(l-n),this._offsetPrev=s*h,this._offsetNext=o*h}interpolate_(t,e,n,r){let s=this.resultBuffer,o=this.sampleValues,a=this.valueSize,l=t*a,c=l-a,h=this._offsetPrev,d=this._offsetNext,u=this._weightPrev,f=this._weightNext,p=(n-e)/(r-e),_=p*p,g=_*p,m=-u*g+2*u*_-u*p,M=(1+u)*g+(-1.5-2*u)*_+(-.5+u)*p+1,S=(-1-f)*g+(1.5+f)*_+.5*p,b=f*g-f*_;for(let E=0;E!==a;++E)s[E]=m*o[h+E]+M*o[c+E]+S*o[l+E]+b*o[d+E];return s}},Aa=class extends wi{constructor(t,e,n,r){super(t,e,n,r)}interpolate_(t,e,n,r){let s=this.resultBuffer,o=this.sampleValues,a=this.valueSize,l=t*a,c=l-a,h=(n-e)/(r-e),d=1-h;for(let u=0;u!==a;++u)s[u]=o[c+u]*d+o[l+u]*h;return s}},Ra=class extends wi{constructor(t,e,n,r){super(t,e,n,r)}interpolate_(t){return this.copySampleValue_(t-1)}},Ca=class extends wi{interpolate_(t,e,n,r){let s=this.resultBuffer,o=this.sampleValues,a=this.valueSize,l=t*a,c=l-a,h=this.inTangents,d=this.outTangents;if(!h||!d){let p=(n-e)/(r-e),_=1-p;for(let g=0;g!==a;++g)s[g]=o[c+g]*_+o[l+g]*p;return s}let u=a*2,f=t-1;for(let p=0;p!==a;++p){let _=o[c+p],g=o[l+p],m=f*u+p*2,M=d[m],S=d[m+1],b=t*u+p*2,E=h[b],T=h[b+1],C=H_(n,e,M,E,r);s[p]=Df(C,_,S,T,g)}return s}};function Df(i,t,e,n,r){let s=1-i;return s*s*s*t+3*s*s*i*e+3*s*i*i*n+i*i*i*r}function k_(i,t,e,n,r){let s=1-i;return 3*s*s*(e-t)+6*s*i*(n-e)+3*i*i*(r-n)}function H_(i,t,e,n,r){let s=(i-t)/(r-t);for(let o=0;o<8;o++){let a=Df(s,t,e,n,r)-i;if(Math.abs(a)<1e-10)break;let l=k_(s,t,e,n,r);if(Math.abs(l)<1e-10)break;s=Math.max(0,Math.min(1,s-a/l))}return s}var dn=class{constructor(t,e,n,r){if(t===void 0)throw new Error("THREE.KeyframeTrack: track name is undefined");if(e===void 0||e.length===0)throw new Error("THREE.KeyframeTrack: no keyframes in track named "+t);this.name=t,this.times=Mr(e,this.TimeBufferType),this.values=Mr(n,this.ValueBufferType),this.setInterpolation(r||this.DefaultInterpolation)}static toJSON(t){let e=t.constructor,n;if(e.toJSON!==this.toJSON)n=e.toJSON(t);else{n={name:t.name,times:Mr(t.times,Array),values:Mr(t.values,Array)};let r=t.getInterpolation();r!==t.DefaultInterpolation&&(n.interpolation=r),Qc(t.settings)&&(n.settings={inTangents:Mr(t.settings.inTangents,Array),outTangents:Mr(t.settings.outTangents,Array)})}return n.type=t.ValueTypeName,n}InterpolantFactoryMethodDiscrete(t){return new Ra(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodLinear(t){return new Aa(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodSmooth(t){return new wa(this.times,this.values,this.getValueSize(),t)}InterpolantFactoryMethodBezier(t){let e=new Ca(this.times,this.values,this.getValueSize(),t);return this.settings&&(e.inTangents=this.settings.inTangents,e.outTangents=this.settings.outTangents),e}setInterpolation(t){let e;switch(t){case bs:e=this.InterpolantFactoryMethodDiscrete;break;case ha:e=this.InterpolantFactoryMethodLinear;break;case Qo:e=this.InterpolantFactoryMethodSmooth;break;case eh:e=this.InterpolantFactoryMethodBezier;break}if(e===void 0){let n="unsupported interpolation for "+this.ValueTypeName+" keyframe track named "+this.name;if(this.createInterpolant===void 0)if(t!==this.DefaultInterpolation)this.setInterpolation(this.DefaultInterpolation);else throw new Error(n);return Ct("KeyframeTrack:",n),this}return this.createInterpolant=e,this}getInterpolation(){switch(this.createInterpolant){case this.InterpolantFactoryMethodDiscrete:return bs;case this.InterpolantFactoryMethodLinear:return ha;case this.InterpolantFactoryMethodSmooth:return Qo;case this.InterpolantFactoryMethodBezier:return eh}}getValueSize(){return this.values.length/this.times.length}shift(t){if(t!==0){let e=this.times;for(let n=0,r=e.length;n!==r;++n)e[n]+=t}return this}scale(t){if(t!==1){let e=this.times;for(let n=0,r=e.length;n!==r;++n)e[n]*=t;Qc(this.settings)&&(Gd(this.settings.inTangents,t),Gd(this.settings.outTangents,t))}return this}trim(t,e){let n=this.times,r=n.length,s=0,o=r-1;for(;s!==r&&n[s]<t;)++s;for(;o!==-1&&n[o]>e;)--o;if(++o,s!==0||o!==r){s>=o&&(o=Math.max(o,1),s=o-1);let a=this.getValueSize();this.times=n.slice(s,o),this.values=this.values.slice(s*a,o*a)}return this}validate(){let t=!0,e=this.getValueSize();e-Math.floor(e)!==0&&(It("KeyframeTrack: Invalid value size in track.",this),t=!1);let n=this.times,r=this.values,s=n.length;s===0&&(It("KeyframeTrack: Track is empty.",this),t=!1);let o=null;for(let a=0;a!==s;a++){let l=n[a];if(typeof l=="number"&&isNaN(l)){It("KeyframeTrack: Time is not a valid number.",this,a,l),t=!1;break}if(o!==null&&o>l){It("KeyframeTrack: Out of order keys.",this,a,l,o),t=!1;break}o=l}if(r!==void 0&&Pg(r))for(let a=0,l=r.length;a!==l;++a){let c=r[a];if(isNaN(c)){It("KeyframeTrack: Value is not a valid number.",this,a,c),t=!1;break}}return t}optimize(){let t=this.times.slice(),e=this.values.slice(),n=this.getValueSize(),r=this.getInterpolation()===Qo,s=t.length-1,o=1;for(let a=1;a<s;++a){let l=!1,c=t[a],h=t[a+1];if(c!==h&&(a!==1||c!==t[0]))if(r)l=!0;else{let d=a*n,u=d-n,f=d+n;for(let p=0;p!==n;++p){let _=e[d+p];if(_!==e[u+p]||_!==e[f+p]){l=!0;break}}}if(l){if(a!==o){t[o]=t[a];let d=a*n,u=o*n;for(let f=0;f!==n;++f)e[u+f]=e[d+f]}++o}}if(s>0){t[o]=t[s];for(let a=s*n,l=o*n,c=0;c!==n;++c)e[l+c]=e[a+c];++o}return o!==t.length?(this.times=t.slice(0,o),this.values=e.slice(0,o*n)):(this.times=t,this.values=e),this}clone(){let t=this.times.slice(),e=this.values.slice(),n=this.constructor,r=new n(this.name,t,e);return r.createInterpolant=this.createInterpolant,Qc(this.settings)&&(r.settings={inTangents:this.settings.inTangents.slice(),outTangents:this.settings.outTangents.slice()}),r}};function Gd(i,t){for(let e=0,n=i.length;e!==n;e+=2)i[e]*=t}dn.prototype.ValueTypeName="";dn.prototype.TimeBufferType=Float32Array;dn.prototype.ValueBufferType=Float32Array;dn.prototype.DefaultInterpolation=ha;var Ai=class extends dn{constructor(t,e,n){super(t,e,n)}};Ai.prototype.ValueTypeName="bool";Ai.prototype.ValueBufferType=Array;Ai.prototype.DefaultInterpolation=bs;Ai.prototype.InterpolantFactoryMethodLinear=void 0;Ai.prototype.InterpolantFactoryMethodSmooth=void 0;var Pa=class extends dn{constructor(t,e,n,r){super(t,e,n,r)}};Pa.prototype.ValueTypeName="color";var Ia=class extends dn{constructor(t,e,n,r){super(t,e,n,r)}};Ia.prototype.ValueTypeName="number";var La=class extends wi{constructor(t,e,n,r){super(t,e,n,r)}interpolate_(t,e,n,r){let s=this.resultBuffer,o=this.sampleValues,a=this.valueSize,l=(n-e)/(r-e),c=t*a;for(let h=c+a;c!==h;c+=4)Gt.slerpFlat(s,0,o,c-a,o,c,l);return s}},zs=class extends dn{constructor(t,e,n,r){super(t,e,n,r)}InterpolantFactoryMethodLinear(t){return new La(this.times,this.values,this.getValueSize(),t)}};zs.prototype.ValueTypeName="quaternion";zs.prototype.InterpolantFactoryMethodSmooth=void 0;var Ri=class extends dn{constructor(t,e,n){super(t,e,n)}};Ri.prototype.ValueTypeName="string";Ri.prototype.ValueBufferType=Array;Ri.prototype.DefaultInterpolation=bs;Ri.prototype.InterpolantFactoryMethodLinear=void 0;Ri.prototype.InterpolantFactoryMethodSmooth=void 0;var Da=class extends dn{constructor(t,e,n,r){super(t,e,n,r)}};Da.prototype.ValueTypeName="vector";var ta={enabled:!1,files:{},add:function(i,t){this.enabled!==!1&&(Wd(i)||(this.files[i]=t))},get:function(i){if(this.enabled!==!1&&!Wd(i))return this.files[i]},remove:function(i){delete this.files[i]},clear:function(){this.files={}}};function Wd(i){try{let t=i.slice(i.indexOf(":")+1);return new URL(t).protocol==="blob:"}catch{return!1}}var Fa=class{constructor(t,e,n){let r=this,s=!1,o=0,a=0,l,c=[];this.onStart=void 0,this.onLoad=t,this.onProgress=e,this.onError=n,this._abortController=null,this.itemStart=function(h){a++,s===!1&&r.onStart!==void 0&&r.onStart(h,o,a),s=!0},this.itemEnd=function(h){o++,r.onProgress!==void 0&&r.onProgress(h,o,a),o===a&&(s=!1,r.onLoad!==void 0&&r.onLoad())},this.itemError=function(h){r.onError!==void 0&&r.onError(h)},this.resolveURL=function(h){return h=h.normalize("NFC"),l?l(h):h},this.setURLModifier=function(h){return l=h,this},this.addHandler=function(h,d){return c.push(h,d),this},this.removeHandler=function(h){let d=c.indexOf(h);return d!==-1&&c.splice(d,2),this},this.getHandler=function(h){for(let d=0,u=c.length;d<u;d+=2){let f=c[d],p=c[d+1];if(f.global&&(f.lastIndex=0),f.test(h))return p}return null},this.abort=function(){return this.abortController.abort(),this._abortController=null,this}}get abortController(){return this._abortController||(this._abortController=new AbortController),this._abortController}},Ff=new Fa,Xr=class{constructor(t){this.manager=t!==void 0?t:Ff,this.crossOrigin="anonymous",this.withCredentials=!1,this.path="",this.resourcePath="",this.requestHeader={},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}load(){}loadAsync(t,e){let n=this;return new Promise(function(r,s){n.load(t,r,e,s)})}parse(){}setCrossOrigin(t){return this.crossOrigin=t,this}setWithCredentials(t){return this.withCredentials=t,this}setPath(t){return this.path=t,this}setResourcePath(t){return this.resourcePath=t,this}setRequestHeader(t){return this.requestHeader=t,this}abort(){return this}};Xr.DEFAULT_MATERIAL_NAME="__DEFAULT";var Sr=new WeakMap,Oa=class extends Xr{constructor(t){super(t)}load(t,e,n,r){this.path!==void 0&&(t=this.path+t),t=this.manager.resolveURL(t);let s=this,o=ta.get(`image:${t}`);if(o!==void 0){if(o.complete===!0)s.manager.itemStart(t),setTimeout(function(){e&&e(o),s.manager.itemEnd(t)},0);else{let d=Sr.get(o);d===void 0&&(d=[],Sr.set(o,d)),d.push({onLoad:e,onError:r})}return o}let a=Ir("img");function l(){h(),e&&e(this);let d=Sr.get(this)||[];for(let u=0;u<d.length;u++){let f=d[u];f.onLoad&&f.onLoad(this)}Sr.delete(this),s.manager.itemEnd(t)}function c(d){h(),r&&r(d),ta.remove(`image:${t}`);let u=Sr.get(this)||[];for(let f=0;f<u.length;f++){let p=u[f];p.onError&&p.onError(d)}Sr.delete(this),s.manager.itemError(t),s.manager.itemEnd(t)}function h(){a.removeEventListener("load",l,!1),a.removeEventListener("error",c,!1)}return a.addEventListener("load",l,!1),a.addEventListener("error",c,!1),t.slice(0,5)!=="data:"&&this.crossOrigin!==void 0&&(a.crossOrigin=this.crossOrigin),ta.add(`image:${t}`,a),s.manager.itemStart(t),a.src=t,a}};var Vs=class extends Xr{constructor(t){super(t)}load(t,e,n,r){let s=new qe,o=new Oa(this.manager);return o.setCrossOrigin(this.crossOrigin),o.setPath(this.path),o.load(t,function(a){s.image=a,s.needsUpdate=!0,e!==void 0&&e(s)},n,r),s}};var $o=new w,Jo=new Gt,Hn=new w,Gs=class extends sn{constructor(){super(),this.isCamera=!0,this.type="Camera",this.matrixWorldInverse=new Dt,this.projectionMatrix=new Dt,this.projectionMatrixInverse=new Dt,this.coordinateSystem=Pn,this._reversedDepth=!1}get reversedDepth(){return this._reversedDepth}copy(t,e){return super.copy(t,e),this.matrixWorldInverse.copy(t.matrixWorldInverse),this.projectionMatrix.copy(t.projectionMatrix),this.projectionMatrixInverse.copy(t.projectionMatrixInverse),this.coordinateSystem=t.coordinateSystem,this}getWorldDirection(t){return super.getWorldDirection(t).negate()}updateMatrixWorld(t){super.updateMatrixWorld(t),this.matrixWorld.decompose($o,Jo,Hn),Hn.x===1&&Hn.y===1&&Hn.z===1?this.matrixWorldInverse.copy(this.matrixWorld).invert():this.matrixWorldInverse.compose($o,Jo,Hn.set(1,1,1)).invert()}updateWorldMatrix(t,e,n=!1){super.updateWorldMatrix(t,e,n),this.matrixWorld.decompose($o,Jo,Hn),Hn.x===1&&Hn.y===1&&Hn.z===1?this.matrixWorldInverse.copy(this.matrixWorld).invert():this.matrixWorldInverse.compose($o,Jo,Hn.set(1,1,1)).invert()}clone(){return new this.constructor().copy(this)}},Mi=new w,jd=new xt,Xd=new xt,Je=class extends Gs{constructor(t=50,e=1,n=.1,r=2e3){super(),this.isPerspectiveCamera=!0,this.type="PerspectiveCamera",this.fov=t,this.zoom=1,this.near=n,this.far=r,this.focus=10,this.aspect=e,this.view=null,this.filmGauge=35,this.filmOffset=0,this.updateProjectionMatrix()}copy(t,e){return super.copy(t,e),this.fov=t.fov,this.zoom=t.zoom,this.near=t.near,this.far=t.far,this.focus=t.focus,this.aspect=t.aspect,this.view=t.view===null?null:Object.assign({},t.view),this.filmGauge=t.filmGauge,this.filmOffset=t.filmOffset,this}setFocalLength(t){let e=.5*this.getFilmHeight()/t;this.fov=Dr*2*Math.atan(e),this.updateProjectionMatrix()}getFocalLength(){let t=Math.tan(ms*.5*this.fov);return .5*this.getFilmHeight()/t}getEffectiveFOV(){return Dr*2*Math.atan(Math.tan(ms*.5*this.fov)/this.zoom)}getFilmWidth(){return this.filmGauge*Math.min(this.aspect,1)}getFilmHeight(){return this.filmGauge/Math.max(this.aspect,1)}getViewBounds(t,e,n){Mi.set(-1,-1,.5).applyMatrix4(this.projectionMatrixInverse),e.set(Mi.x,Mi.y).multiplyScalar(-t/Mi.z),Mi.set(1,1,.5).applyMatrix4(this.projectionMatrixInverse),n.set(Mi.x,Mi.y).multiplyScalar(-t/Mi.z)}getViewSize(t,e){return this.getViewBounds(t,jd,Xd),e.subVectors(Xd,jd)}setViewOffset(t,e,n,r,s,o){this.aspect=t/e,this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=t,this.view.fullHeight=e,this.view.offsetX=n,this.view.offsetY=r,this.view.width=s,this.view.height=o,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let t=this.near,e=t*Math.tan(ms*.5*this.fov)/this.zoom,n=2*e,r=this.aspect*n,s=-.5*r,o=this.view;if(this.view!==null&&this.view.enabled){let l=o.fullWidth,c=o.fullHeight;s+=o.offsetX*r/l,e-=o.offsetY*n/c,r*=o.width/l,n*=o.height/c}let a=this.filmOffset;a!==0&&(s+=t*a/this.getFilmWidth()),this.projectionMatrix.makePerspective(s,s+r,e,e-n,t,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(t){let e=super.toJSON(t);return e.object.fov=this.fov,e.object.zoom=this.zoom,e.object.near=this.near,e.object.far=this.far,e.object.focus=this.focus,e.object.aspect=this.aspect,this.view!==null&&(e.object.view=Object.assign({},this.view)),e.object.filmGauge=this.filmGauge,e.object.filmOffset=this.filmOffset,e}};var $i=class extends Gs{constructor(t=-1,e=1,n=1,r=-1,s=.1,o=2e3){super(),this.isOrthographicCamera=!0,this.type="OrthographicCamera",this.zoom=1,this.view=null,this.left=t,this.right=e,this.top=n,this.bottom=r,this.near=s,this.far=o,this.updateProjectionMatrix()}copy(t,e){return super.copy(t,e),this.left=t.left,this.right=t.right,this.top=t.top,this.bottom=t.bottom,this.near=t.near,this.far=t.far,this.zoom=t.zoom,this.view=t.view===null?null:Object.assign({},t.view),this}setViewOffset(t,e,n,r,s,o){this.view===null&&(this.view={enabled:!0,fullWidth:1,fullHeight:1,offsetX:0,offsetY:0,width:1,height:1}),this.view.enabled=!0,this.view.fullWidth=t,this.view.fullHeight=e,this.view.offsetX=n,this.view.offsetY=r,this.view.width=s,this.view.height=o,this.updateProjectionMatrix()}clearViewOffset(){this.view!==null&&(this.view.enabled=!1),this.updateProjectionMatrix()}updateProjectionMatrix(){let t=(this.right-this.left)/(2*this.zoom),e=(this.top-this.bottom)/(2*this.zoom),n=(this.right+this.left)/2,r=(this.top+this.bottom)/2,s=n-t,o=n+t,a=r+e,l=r-e;if(this.view!==null&&this.view.enabled){let c=(this.right-this.left)/this.view.fullWidth/this.zoom,h=(this.top-this.bottom)/this.view.fullHeight/this.zoom;s+=c*this.view.offsetX,o=s+c*this.view.width,a-=h*this.view.offsetY,l=a-h*this.view.height}this.projectionMatrix.makeOrthographic(s,o,a,l,this.near,this.far,this.coordinateSystem,this.reversedDepth),this.projectionMatrixInverse.copy(this.projectionMatrix).invert()}toJSON(t){let e=super.toJSON(t);return e.object.zoom=this.zoom,e.object.left=this.left,e.object.right=this.right,e.object.top=this.top,e.object.bottom=this.bottom,e.object.near=this.near,e.object.far=this.far,this.view!==null&&(e.object.view=Object.assign({},this.view)),e}};var Ji=class extends ae{constructor(){super(),this.isInstancedBufferGeometry=!0,this.type="InstancedBufferGeometry",this.instanceCount=1/0}copy(t){return super.copy(t),this.instanceCount=t.instanceCount,this}toJSON(){let t=super.toJSON();return t.instanceCount=this.instanceCount,t.isInstancedBufferGeometry=!0,t}};var Er=-90,Tr=1,Na=class extends sn{constructor(t,e,n){super(),this.type="CubeCamera",this.renderTarget=n,this.coordinateSystem=null,this.activeMipmapLevel=0;let r=new Je(Er,Tr,t,e);r.layers=this.layers,this.add(r);let s=new Je(Er,Tr,t,e);s.layers=this.layers,this.add(s);let o=new Je(Er,Tr,t,e);o.layers=this.layers,this.add(o);let a=new Je(Er,Tr,t,e);a.layers=this.layers,this.add(a);let l=new Je(Er,Tr,t,e);l.layers=this.layers,this.add(l);let c=new Je(Er,Tr,t,e);c.layers=this.layers,this.add(c)}updateCoordinateSystem(){let t=this.coordinateSystem,e=this.children.concat(),[n,r,s,o,a,l]=e;for(let c of e)this.remove(c);if(t===Pn)n.up.set(0,1,0),n.lookAt(1,0,0),r.up.set(0,1,0),r.lookAt(-1,0,0),s.up.set(0,0,-1),s.lookAt(0,1,0),o.up.set(0,0,1),o.lookAt(0,-1,0),a.up.set(0,1,0),a.lookAt(0,0,1),l.up.set(0,1,0),l.lookAt(0,0,-1);else if(t===Ms)n.up.set(0,-1,0),n.lookAt(-1,0,0),r.up.set(0,-1,0),r.lookAt(1,0,0),s.up.set(0,0,1),s.lookAt(0,1,0),o.up.set(0,0,-1),o.lookAt(0,-1,0),a.up.set(0,-1,0),a.lookAt(0,0,1),l.up.set(0,-1,0),l.lookAt(0,0,-1);else throw new Error("THREE.CubeCamera.updateCoordinateSystem(): Invalid coordinate system: "+t);for(let c of e)this.add(c),c.updateMatrixWorld()}update(t,e){this.parent===null&&this.updateMatrixWorld();let{renderTarget:n,activeMipmapLevel:r}=this;this.coordinateSystem!==t.coordinateSystem&&(this.coordinateSystem=t.coordinateSystem,this.updateCoordinateSystem());let[s,o,a,l,c,h]=this.children,d=t.getRenderTarget(),u=t.getActiveCubeFace(),f=t.getActiveMipmapLevel(),p=t.xr.enabled;t.xr.enabled=!1;let _=n.texture.generateMipmaps;n.texture.generateMipmaps=!1;let g=!1;t.isWebGLRenderer===!0?g=t.state.buffers.depth.getReversed():g=t.reversedDepthBuffer,t.setRenderTarget(n,0,r),g&&t.autoClear===!1&&t.clearDepth(),t.render(e,s),t.setRenderTarget(n,1,r),g&&t.autoClear===!1&&t.clearDepth(),t.render(e,o),t.setRenderTarget(n,2,r),g&&t.autoClear===!1&&t.clearDepth(),t.render(e,a),t.setRenderTarget(n,3,r),g&&t.autoClear===!1&&t.clearDepth(),t.render(e,l),t.setRenderTarget(n,4,r),g&&t.autoClear===!1&&t.clearDepth(),t.render(e,c),n.texture.generateMipmaps=_,t.setRenderTarget(n,5,r),g&&t.autoClear===!1&&t.clearDepth(),t.render(e,h),t.setRenderTarget(d,u,f),t.xr.enabled=p,n.texture.needsPMREMUpdate=!0}},Ua=class extends Je{constructor(t=[]){super(),this.isArrayCamera=!0,this.isMultiViewCamera=!1,this.cameras=t}};var Bh="\\[\\]\\.:\\/",z_=new RegExp("["+Bh+"]","g"),kh="[^"+Bh+"]",V_="[^"+Bh.replace("\\.","")+"]",G_=/((?:WC+[\/:])*)/.source.replace("WC",kh),W_=/(WCOD+)?/.source.replace("WCOD",V_),j_=/(?:\.(WC+)(?:\[(.+)\])?)?/.source.replace("WC",kh),X_=/\.(WC+)(?:\[(.+)\])?/.source.replace("WC",kh),q_=new RegExp("^"+G_+W_+j_+X_+"$"),Y_=["material","materials","bones","map"],ch=class{constructor(t,e,n){let r=n||ge.parseTrackName(e);this._targetGroup=t,this._bindings=t.subscribe_(e,r)}getValue(t,e){this.bind();let n=this._targetGroup.nCachedObjects_,r=this._bindings[n];r!==void 0&&r.getValue(t,e)}setValue(t,e){let n=this._bindings;for(let r=this._targetGroup.nCachedObjects_,s=n.length;r!==s;++r)n[r].setValue(t,e)}bind(){let t=this._bindings;for(let e=this._targetGroup.nCachedObjects_,n=t.length;e!==n;++e)t[e].bind()}unbind(){let t=this._bindings;for(let e=this._targetGroup.nCachedObjects_,n=t.length;e!==n;++e)t[e].unbind()}},ge=class i{constructor(t,e,n){this.path=e,this.parsedPath=n||i.parseTrackName(e),this.node=i.findNode(t,this.parsedPath.nodeName),this.rootNode=t,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}static create(t,e,n){return t&&t.isAnimationObjectGroup?new i.Composite(t,e,n):new i(t,e,n)}static sanitizeNodeName(t){return t.replace(/\s/g,"_").replace(z_,"")}static parseTrackName(t){let e=q_.exec(t);if(e===null)throw new Error("THREE.PropertyBinding: Cannot parse trackName: "+t);let n={nodeName:e[2],objectName:e[3],objectIndex:e[4],propertyName:e[5],propertyIndex:e[6]},r=n.nodeName&&n.nodeName.lastIndexOf(".");if(r!==void 0&&r!==-1){let s=n.nodeName.substring(r+1);Y_.indexOf(s)!==-1&&(n.nodeName=n.nodeName.substring(0,r),n.objectName=s)}if(n.propertyName===null||n.propertyName.length===0)throw new Error("THREE.PropertyBinding: can not parse propertyName from trackName: "+t);return n}static findNode(t,e){if(e===void 0||e===""||e==="."||e===-1||e===t.name||e===t.uuid)return t;if(t.skeleton){let n=t.skeleton.getBoneByName(e);if(n!==void 0)return n}if(t.children){let n=function(s){for(let o=0;o<s.length;o++){let a=s[o];if(a.name===e||a.uuid===e)return a;let l=n(a.children);if(l)return l}return null},r=n(t.children);if(r)return r}return null}_getValue_unavailable(){}_setValue_unavailable(){}_getValue_direct(t,e){t[e]=this.targetObject[this.propertyName]}_getValue_array(t,e){let n=this.resolvedProperty;for(let r=0,s=n.length;r!==s;++r)t[e++]=n[r]}_getValue_arrayElement(t,e){t[e]=this.resolvedProperty[this.propertyIndex]}_getValue_toArray(t,e){this.resolvedProperty.toArray(t,e)}_setValue_direct(t,e){this.targetObject[this.propertyName]=t[e]}_setValue_direct_setNeedsUpdate(t,e){this.targetObject[this.propertyName]=t[e],this.targetObject.needsUpdate=!0}_setValue_direct_setMatrixWorldNeedsUpdate(t,e){this.targetObject[this.propertyName]=t[e],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_array(t,e){let n=this.resolvedProperty;for(let r=0,s=n.length;r!==s;++r)n[r]=t[e++]}_setValue_array_setNeedsUpdate(t,e){let n=this.resolvedProperty;for(let r=0,s=n.length;r!==s;++r)n[r]=t[e++];this.targetObject.needsUpdate=!0}_setValue_array_setMatrixWorldNeedsUpdate(t,e){let n=this.resolvedProperty;for(let r=0,s=n.length;r!==s;++r)n[r]=t[e++];this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_arrayElement(t,e){this.resolvedProperty[this.propertyIndex]=t[e]}_setValue_arrayElement_setNeedsUpdate(t,e){this.resolvedProperty[this.propertyIndex]=t[e],this.targetObject.needsUpdate=!0}_setValue_arrayElement_setMatrixWorldNeedsUpdate(t,e){this.resolvedProperty[this.propertyIndex]=t[e],this.targetObject.matrixWorldNeedsUpdate=!0}_setValue_fromArray(t,e){this.resolvedProperty.fromArray(t,e)}_setValue_fromArray_setNeedsUpdate(t,e){this.resolvedProperty.fromArray(t,e),this.targetObject.needsUpdate=!0}_setValue_fromArray_setMatrixWorldNeedsUpdate(t,e){this.resolvedProperty.fromArray(t,e),this.targetObject.matrixWorldNeedsUpdate=!0}_getValue_unbound(t,e){this.bind(),this.getValue(t,e)}_setValue_unbound(t,e){this.bind(),this.setValue(t,e)}bind(){let t=this.node,e=this.parsedPath,n=e.objectName,r=e.propertyName,s=e.propertyIndex;if(t||(t=i.findNode(this.rootNode,e.nodeName),this.node=t),this.getValue=this._getValue_unavailable,this.setValue=this._setValue_unavailable,!t){Ct("PropertyBinding: No target node found for track: "+this.path+".");return}if(n){let c=e.objectIndex;switch(n){case"materials":if(!t.material){It("PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!t.material.materials){It("PropertyBinding: Can not bind to material.materials as node.material does not have a materials array.",this);return}t=t.material.materials;break;case"bones":if(!t.skeleton){It("PropertyBinding: Can not bind to bones as node does not have a skeleton.",this);return}t=t.skeleton.bones;for(let h=0;h<t.length;h++)if(t[h].name===c){c=h;break}break;case"map":if("map"in t){t=t.map;break}if(!t.material){It("PropertyBinding: Can not bind to material as node does not have a material.",this);return}if(!t.material.map){It("PropertyBinding: Can not bind to material.map as node.material does not have a map.",this);return}t=t.material.map;break;default:if(t[n]===void 0){It("PropertyBinding: Can not bind to objectName of node undefined.",this);return}t=t[n]}if(c!==void 0){if(t[c]===void 0){It("PropertyBinding: Trying to bind to objectIndex of objectName, but is undefined.",this,t);return}t=t[c]}}let o=t[r];if(o===void 0){let c=e.nodeName;It("PropertyBinding: Trying to update property for track: "+c+"."+r+" but it wasn't found.",t);return}let a=this.Versioning.None;this.targetObject=t,t.isMaterial===!0?a=this.Versioning.NeedsUpdate:t.isObject3D===!0&&(a=this.Versioning.MatrixWorldNeedsUpdate);let l=this.BindingType.Direct;if(s!==void 0){if(r==="morphTargetInfluences"){if(!t.geometry){It("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.",this);return}if(!t.geometry.morphAttributes){It("PropertyBinding: Can not bind to morphTargetInfluences because node does not have a geometry.morphAttributes.",this);return}t.morphTargetDictionary[s]!==void 0&&(s=t.morphTargetDictionary[s])}l=this.BindingType.ArrayElement,this.resolvedProperty=o,this.propertyIndex=s}else o.fromArray!==void 0&&o.toArray!==void 0?(l=this.BindingType.HasFromToArray,this.resolvedProperty=o):Array.isArray(o)?(l=this.BindingType.EntireArray,this.resolvedProperty=o):this.propertyName=r;this.getValue=this.GetterByBindingType[l],this.setValue=this.SetterByBindingTypeAndVersioning[l][a]}unbind(){this.node=null,this.getValue=this._getValue_unbound,this.setValue=this._setValue_unbound}};ge.Composite=ch;ge.prototype.BindingType={Direct:0,EntireArray:1,ArrayElement:2,HasFromToArray:3};ge.prototype.Versioning={None:0,NeedsUpdate:1,MatrixWorldNeedsUpdate:2};ge.prototype.GetterByBindingType=[ge.prototype._getValue_direct,ge.prototype._getValue_array,ge.prototype._getValue_arrayElement,ge.prototype._getValue_toArray];ge.prototype.SetterByBindingTypeAndVersioning=[[ge.prototype._setValue_direct,ge.prototype._setValue_direct_setNeedsUpdate,ge.prototype._setValue_direct_setMatrixWorldNeedsUpdate],[ge.prototype._setValue_array,ge.prototype._setValue_array_setNeedsUpdate,ge.prototype._setValue_array_setMatrixWorldNeedsUpdate],[ge.prototype._setValue_arrayElement,ge.prototype._setValue_arrayElement_setNeedsUpdate,ge.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate],[ge.prototype._setValue_fromArray,ge.prototype._setValue_fromArray_setNeedsUpdate,ge.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate]];var VS=new Float32Array(1);var Ci=class extends pa{constructor(t,e,n=1){super(t,e),this.isInstancedInterleavedBuffer=!0,this.meshPerAttribute=n}copy(t){return super.copy(t),this.meshPerAttribute=t.meshPerAttribute,this}clone(t){let e=super.clone(t);return e.meshPerAttribute=this.meshPerAttribute,e}toJSON(t){let e=super.toJSON(t);return e.isInstancedInterleavedBuffer=!0,e.meshPerAttribute=this.meshPerAttribute,e}};var hh=class i{static{i.prototype.isMatrix2=!0}constructor(t,e,n,r){this.elements=[1,0,0,1],t!==void 0&&this.set(t,e,n,r)}identity(){return this.set(1,0,0,1),this}fromArray(t,e=0){for(let n=0;n<4;n++)this.elements[n]=t[n+e];return this}set(t,e,n,r){let s=this.elements;return s[0]=t,s[2]=e,s[1]=n,s[3]=r,this}};var qd=new w,Ko=new w,wr=new w,Ar=new w,th=new w,Z_=new w,$_=new w,Ws=class{constructor(t=new w,e=new w){this.start=t,this.end=e}set(t,e){return this.start.copy(t),this.end.copy(e),this}copy(t){return this.start.copy(t.start),this.end.copy(t.end),this}getCenter(t){return t.addVectors(this.start,this.end).multiplyScalar(.5)}delta(t){return t.subVectors(this.end,this.start)}distanceSq(){return this.start.distanceToSquared(this.end)}distance(){return this.start.distanceTo(this.end)}at(t,e){return this.delta(e).multiplyScalar(t).add(this.start)}closestPointToPointParameter(t,e){qd.subVectors(t,this.start),Ko.subVectors(this.end,this.start);let n=Ko.dot(Ko);if(n===0)return 0;let s=Ko.dot(qd)/n;return e&&(s=Nt(s,0,1)),s}closestPointToPoint(t,e,n){let r=this.closestPointToPointParameter(t,e);return this.delta(n).multiplyScalar(r).add(this.start)}distanceSqToLine3(t,e=Z_,n=$_){let r=10000000000000001e-32,s,o,a=this.start,l=t.start,c=this.end,h=t.end;wr.subVectors(c,a),Ar.subVectors(h,l),th.subVectors(a,l);let d=wr.dot(wr),u=Ar.dot(Ar),f=Ar.dot(th);if(d<=r&&u<=r)return e.copy(a),n.copy(l),e.sub(n),e.dot(e);if(d<=r)s=0,o=f/u,o=Nt(o,0,1);else{let p=wr.dot(th);if(u<=r)o=0,s=Nt(-p/d,0,1);else{let _=wr.dot(Ar),g=d*u-_*_;g!==0?s=Nt((_*f-p*u)/g,0,1):s=0,o=(_*s+f)/u,o<0?(o=0,s=Nt(-p/d,0,1)):o>1&&(o=1,s=Nt((_-p)/d,0,1))}}return e.copy(a).addScaledVector(wr,s),n.copy(l).addScaledVector(Ar,o),e.distanceToSquared(n)}applyMatrix4(t){return this.start.applyMatrix4(t),this.end.applyMatrix4(t),this}equals(t){return t.start.equals(this.start)&&t.end.equals(this.end)}clone(){return new this.constructor().copy(this)}};function Hh(i,t,e,n){let r=J_(n);switch(e){case Ah:return i*t;case Ch:return i*t/r.components*r.byteLength;case qa:return i*t/r.components*r.byteLength;case Di:return i*t*2/r.components*r.byteLength;case Ya:return i*t*2/r.components*r.byteLength;case Rh:return i*t*3/r.components*r.byteLength;case vn:return i*t*4/r.components*r.byteLength;case Za:return i*t*4/r.components*r.byteLength;case $s:case Js:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*8;case Ks:case Qs:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*16;case Ja:case Qa:return Math.max(i,16)*Math.max(t,8)/4;case $a:case Ka:return Math.max(i,8)*Math.max(t,8)/2;case tl:case el:case il:case rl:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*8;case nl:case to:case sl:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*16;case ol:return Math.floor((i+3)/4)*Math.floor((t+3)/4)*16;case al:return Math.floor((i+4)/5)*Math.floor((t+3)/4)*16;case ll:return Math.floor((i+4)/5)*Math.floor((t+4)/5)*16;case cl:return Math.floor((i+5)/6)*Math.floor((t+4)/5)*16;case hl:return Math.floor((i+5)/6)*Math.floor((t+5)/6)*16;case ul:return Math.floor((i+7)/8)*Math.floor((t+4)/5)*16;case dl:return Math.floor((i+7)/8)*Math.floor((t+5)/6)*16;case fl:return Math.floor((i+7)/8)*Math.floor((t+7)/8)*16;case pl:return Math.floor((i+9)/10)*Math.floor((t+4)/5)*16;case ml:return Math.floor((i+9)/10)*Math.floor((t+5)/6)*16;case gl:return Math.floor((i+9)/10)*Math.floor((t+7)/8)*16;case _l:return Math.floor((i+9)/10)*Math.floor((t+9)/10)*16;case xl:return Math.floor((i+11)/12)*Math.floor((t+9)/10)*16;case bl:return Math.floor((i+11)/12)*Math.floor((t+11)/12)*16;case yl:case vl:case Ml:return Math.ceil(i/4)*Math.ceil(t/4)*16;case Sl:case El:return Math.ceil(i/4)*Math.ceil(t/4)*8;case eo:case Tl:return Math.ceil(i/4)*Math.ceil(t/4)*16}throw new Error(`Unable to determine texture byte length for ${e} format.`)}function J_(i){switch(i){case pn:case Sh:return{byteLength:1,components:1};case Yr:case Eh:case Nn:return{byteLength:2,components:1};case ja:case Xa:return{byteLength:2,components:4};case Fn:case Wa:case On:return{byteLength:4,components:1};case Th:case wh:return{byteLength:4,components:3}}throw new Error(`THREE.TextureUtils: Unknown texture type ${i}.`)}typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("register",{detail:{revision:"186"}}));typeof window<"u"&&(window.__THREE__?Ct("WARNING: Multiple instances of Three.js being imported."):window.__THREE__="186");function np(){let i=null,t=!1,e=null,n=null;function r(s,o){n=i.requestAnimationFrame(r),e(s,o)}return{start:function(){t!==!0&&e!==null&&i!==null&&(n=i.requestAnimationFrame(r),t=!0)},stop:function(){i!==null&&i.cancelAnimationFrame(n),t=!1},setAnimationLoop:function(s){e=s},setContext:function(s){i=s}}}function Q_(i){let t=new WeakMap;function e(a,l){let c=a.array,h=a.usage,d=c.byteLength,u=i.createBuffer();i.bindBuffer(l,u),i.bufferData(l,c,h),a.onUploadCallback();let f;if(c instanceof Float32Array)f=i.FLOAT;else if(typeof Float16Array<"u"&&c instanceof Float16Array)f=i.HALF_FLOAT;else if(c instanceof Uint16Array)a.isFloat16BufferAttribute?f=i.HALF_FLOAT:f=i.UNSIGNED_SHORT;else if(c instanceof Int16Array)f=i.SHORT;else if(c instanceof Uint32Array)f=i.UNSIGNED_INT;else if(c instanceof Int32Array)f=i.INT;else if(c instanceof Int8Array)f=i.BYTE;else if(c instanceof Uint8Array)f=i.UNSIGNED_BYTE;else if(c instanceof Uint8ClampedArray)f=i.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+c);return{buffer:u,type:f,bytesPerElement:c.BYTES_PER_ELEMENT,version:a.version,size:d}}function n(a,l,c){let h=l.array,d=l.updateRanges;if(i.bindBuffer(c,a),d.length===0)i.bufferSubData(c,0,h);else{d.sort((f,p)=>f.start-p.start);let u=0;for(let f=1;f<d.length;f++){let p=d[u],_=d[f];_.start<=p.start+p.count+1?p.count=Math.max(p.count,_.start+_.count-p.start):(++u,d[u]=_)}d.length=u+1;for(let f=0,p=d.length;f<p;f++){let _=d[f];i.bufferSubData(c,_.start*h.BYTES_PER_ELEMENT,h,_.start,_.count)}l.clearUpdateRanges()}l.onUploadCallback()}function r(a){return a.isInterleavedBufferAttribute&&(a=a.data),t.get(a)}function s(a){a.isInterleavedBufferAttribute&&(a=a.data);let l=t.get(a);l&&(i.deleteBuffer(l.buffer),t.delete(a))}function o(a,l){if(a.isInterleavedBufferAttribute&&(a=a.data),a.isGLBufferAttribute){let h=t.get(a);(!h||h.version<a.version)&&t.set(a,{buffer:a.buffer,type:a.type,bytesPerElement:a.elementSize,version:a.version});return}let c=t.get(a);if(c===void 0)t.set(a,e(a,l));else if(c.version<a.version){if(c.size!==a.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");n(c.buffer,a,l),c.version=a.version}}return{get:r,remove:s,update:o}}var t0=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,e0=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,n0=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,i0=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,r0=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,s0=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,o0=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,a0=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,l0=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec4 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 );
	}
#endif`,c0=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,h0=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,u0=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,d0=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,f0=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,p0=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,m0=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,g0=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,_0=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,x0=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,b0=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#endif`,y0=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#endif`,v0=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec4 vColor;
#endif`,M0=`#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec4( 1.0 );
#endif
#ifdef USE_COLOR_ALPHA
	vColor *= color;
#elif defined( USE_COLOR )
	vColor.rgb *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.rgb *= instanceColor.rgb;
#endif
#ifdef USE_BATCHING_COLOR
	vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );
#endif`,S0=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
#define inverseTransformDirection transformDirectionByInverseViewMatrix
vec3 transformNormalByInverseViewMatrix( in vec3 normal, in mat4 viewMatrix ) {
	return normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
}
vec3 transformDirectionByInverseViewMatrix( in vec3 dir, in mat4 viewMatrix ) {
	return normalize( ( vec4( dir, 0.0 ) * viewMatrix ).xyz );
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,E0=`#ifdef ENVMAP_TYPE_CUBE_UV
	#define cubeUV_minMipLevel 4.0
	#define cubeUV_minTileSize 16.0
	float getFace( vec3 direction ) {
		vec3 absDirection = abs( direction );
		float face = - 1.0;
		if ( absDirection.x > absDirection.z ) {
			if ( absDirection.x > absDirection.y )
				face = direction.x > 0.0 ? 0.0 : 3.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		} else {
			if ( absDirection.z > absDirection.y )
				face = direction.z > 0.0 ? 2.0 : 5.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		}
		return face;
	}
	vec2 getUV( vec3 direction, float face ) {
		vec2 uv;
		if ( face == 0.0 ) {
			uv = vec2( direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 1.0 ) {
			uv = vec2( - direction.x, - direction.z ) / abs( direction.y );
		} else if ( face == 2.0 ) {
			uv = vec2( - direction.x, direction.y ) / abs( direction.z );
		} else if ( face == 3.0 ) {
			uv = vec2( - direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 4.0 ) {
			uv = vec2( - direction.x, direction.z ) / abs( direction.y );
		} else {
			uv = vec2( direction.x, direction.y ) / abs( direction.z );
		}
		return 0.5 * ( uv + 1.0 );
	}
	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {
		float face = getFace( direction );
		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
		mipInt = max( mipInt, cubeUV_minMipLevel );
		float faceSize = exp2( mipInt );
		highp vec2 uv = getUV( direction, face ) * ( faceSize - 2.0 ) + 1.0;
		if ( face > 2.0 ) {
			uv.y += faceSize;
			face -= 3.0;
		}
		uv.x += face * faceSize;
		uv.x += filterInt * 3.0 * cubeUV_minTileSize;
		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );
		uv.x *= CUBEUV_TEXEL_WIDTH;
		uv.y *= CUBEUV_TEXEL_HEIGHT;
		#ifdef texture2DGradEXT
			return texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) ).rgb;
		#else
			return texture2D( envMap, uv ).rgb;
		#endif
	}
	#define cubeUV_r0 1.0
	#define cubeUV_m0 - 2.0
	#define cubeUV_r1 0.8
	#define cubeUV_m1 - 1.0
	#define cubeUV_r4 0.4
	#define cubeUV_m4 2.0
	#define cubeUV_r5 0.305
	#define cubeUV_m5 3.0
	#define cubeUV_r6 0.21
	#define cubeUV_m6 4.0
	float roughnessToMip( float roughness ) {
		float mip = 0.0;
		if ( roughness >= cubeUV_r1 ) {
			mip = ( cubeUV_r0 - roughness ) * ( cubeUV_m1 - cubeUV_m0 ) / ( cubeUV_r0 - cubeUV_r1 ) + cubeUV_m0;
		} else if ( roughness >= cubeUV_r4 ) {
			mip = ( cubeUV_r1 - roughness ) * ( cubeUV_m4 - cubeUV_m1 ) / ( cubeUV_r1 - cubeUV_r4 ) + cubeUV_m1;
		} else if ( roughness >= cubeUV_r5 ) {
			mip = ( cubeUV_r4 - roughness ) * ( cubeUV_m5 - cubeUV_m4 ) / ( cubeUV_r4 - cubeUV_r5 ) + cubeUV_m4;
		} else if ( roughness >= cubeUV_r6 ) {
			mip = ( cubeUV_r5 - roughness ) * ( cubeUV_m6 - cubeUV_m5 ) / ( cubeUV_r5 - cubeUV_r6 ) + cubeUV_m5;
		} else {
			mip = - 2.0 * log2( 1.16 * roughness );		}
		return mip;
	}
	vec4 textureCubeUV( sampler2D envMap, vec3 sampleDir, float roughness ) {
		float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
		float mipF = fract( mip );
		float mipInt = floor( mip );
		vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );
		if ( mipF == 0.0 ) {
			return vec4( color0, 1.0 );
		} else {
			vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );
			return vec4( mix( color0, color1, mipF ), 1.0 );
		}
	}
#endif`,T0=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
#endif`,w0=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,A0=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,R0=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,C0=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,P0="gl_FragColor = linearToOutputTexel( gl_FragColor );",I0=`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,L0=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * reflectVec );
		#ifdef ENVMAP_BLENDING_MULTIPLY
			outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_MIX )
			outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
		#elif defined( ENVMAP_BLENDING_ADD )
			outgoingLight += envColor.xyz * specularStrength * reflectivity;
		#endif
	#endif
#endif`,D0=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform mat3 envMapRotation;
	#ifdef ENVMAP_TYPE_CUBE
		uniform samplerCube envMap;
	#else
		uniform sampler2D envMap;
	#endif
#endif`,F0=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,O0=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,N0=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,U0=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,B0=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,k0=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,H0=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,z0=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,V0=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,G0=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,W0=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,j0=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_SUN_LIGHTS > 0
	struct SunLight {
		vec3 direction;
		vec3 color;
	};
	uniform SunLight sunLights[ NUM_SUN_LIGHTS ];
	void getSunLightInfo( const in SunLight sunLight, out IncidentLight light ) {
		light.color = sunLight.color;
		light.direction = sunLight.direction;
		light.visible = true;
	}
#endif
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif
#include <lightprobes_pars_fragment>`,X0=`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 worldNormal = transformNormalByInverseViewMatrix( normal, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, pow4( roughness ) ) );
			reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_RETROREFLECTION
		vec3 getIBLRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
			#ifdef ENVMAP_TYPE_CUBE_UV
				vec3 retroVec = normalize( mix( viewDir, normal, pow4( roughness ) ) );
				retroVec = transformDirectionByInverseViewMatrix( retroVec, viewMatrix );
				vec4 envMapColor = textureCubeUV( envMap, envMapRotation * retroVec, roughness );
				return envMapColor.rgb * envMapIntensity;
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_CUBE_UV
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
		#ifdef USE_RETROREFLECTION
			vec3 getIBLAnisotropyRetroRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
				#ifdef ENVMAP_TYPE_CUBE_UV
					vec3 bentNormal = cross( bitangent, viewDir );
					bentNormal = normalize( cross( bentNormal, bitangent ) );
					bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
					return getIBLRetroRadiance( viewDir, bentNormal, roughness );
				#else
					return vec3( 0.0 );
				#endif
			}
		#endif
	#endif
#endif`,q0=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,Y0=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,Z0=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,$0=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,J0=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.diffuseContribution = diffuseColor.rgb * ( 1.0 - metalnessFactor );
material.metalness = metalnessFactor;
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.0525 );material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor;
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = vec3( 0.04 );
	material.specularColorBlended = mix( material.specularColor, diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_RETROREFLECTION
	material.retroreflectivity = retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.0001, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,K0=`uniform sampler2D dfgLUT;
struct PhysicalMaterial {
	vec3 diffuseColor;
	vec3 diffuseContribution;
	vec3 specularColor;
	vec3 specularColorBlended;
	float roughness;
	float metalness;
	float specularF90;
	float dispersion;
	vec2 dfg;
	vec3 multiScatteringCompensation;
	#ifdef USE_RETROREFLECTION
		float retroreflectivity;
	#endif
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0Dielectric;
		vec3 iridescenceF0Metallic;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		return 0.5 / max( gv + gl, EPSILON );
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = material.clearcoatRoughness;
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColorBlended;
	float f90 = material.specularF90;
	float roughness = material.roughness;
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float V = V_GGX_SmithCorrelated_Anisotropic( material.alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( material.alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transpose( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float rInv = 1.0 / ( roughness + 0.1 );
	float a = -1.9362 + 1.0678 * roughness + 0.4573 * r2 - 0.8469 * rInv;
	float b = -0.6014 + 0.5538 * roughness - 0.4670 * r2 - 0.1255 * rInv;
	float DG = exp( a * dotNV + b );
	return saturate( DG );
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	vec2 fab = texture2D( dfgLUT, vec2( roughness, dotNV ) ).rg;
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec2 fab, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec2 fab, const in vec3 specularColor, const in float specularF90, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColorBlended * t2.x + ( material.specularF90 - material.specularColorBlended ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseContribution * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
		#ifdef USE_CLEARCOAT
			vec3 Ncc = geometryClearcoatNormal;
			vec2 uvClearcoat = LTC_Uv( Ncc, viewDir, material.clearcoatRoughness );
			vec4 t1Clearcoat = texture2D( ltc_1, uvClearcoat );
			vec4 t2Clearcoat = texture2D( ltc_2, uvClearcoat );
			mat3 mInvClearcoat = mat3(
				vec3( t1Clearcoat.x, 0, t1Clearcoat.y ),
				vec3(             0, 1,             0 ),
				vec3( t1Clearcoat.z, 0, t1Clearcoat.w )
			);
			vec3 fresnelClearcoat = material.clearcoatF0 * t2Clearcoat.x + ( material.clearcoatF90 - material.clearcoatF0 ) * t2Clearcoat.y;
			clearcoatSpecularDirect += lightColor * fresnelClearcoat * LTC_Evaluate( Ncc, viewDir, position, mInvClearcoat, rectCoords );
		#endif
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
 
 		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
 
 		float sheenAlbedoV = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
 		float sheenAlbedoL = IBLSheenBRDF( geometryNormal, directLight.direction, material.sheenRoughness );
 
 		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * max( sheenAlbedoV, sheenAlbedoL );
 
 		irradiance *= sheenEnergyComp;
 
 	#endif
	vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	#ifdef USE_RETROREFLECTION
		vec3 retroViewDir = reflect( - geometryViewDir, geometryNormal );
		vec3 retroSpecularBRDF = BRDF_GGX( directLight.direction, retroViewDir, geometryNormal, material );
		specularBRDF = mix( specularBRDF, retroSpecularBRDF, saturate( material.retroreflectivity ) );
	#endif
	reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;
	vec3 halfDir = normalize( directLight.direction + geometryViewDir );
	float dotVH = saturate( dot( geometryViewDir, halfDir ) );
	vec3 F = F_Schlick( material.specularColor, material.specularF90, dotVH );
	#ifdef USE_RETROREFLECTION
		vec3 retroHalfDir = normalize( directLight.direction + retroViewDir );
		float dotRetroVH = saturate( dot( retroViewDir, retroHalfDir ) );
		vec3 retroF = F_Schlick( material.specularColor, material.specularF90, dotRetroVH );
		F = mix( F, retroF, saturate( material.retroreflectivity ) );
	#endif
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScattering, multiScattering );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScattering, multiScattering );
	#endif
	vec3 diffuse = irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - singleScattering - multiScattering );
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		sheenSpecularIndirect += irradiance * material.sheenColor * sheenAlbedo * RECIPROCAL_PI;
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		diffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectDiffuse += diffuse;
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness ) * RECIPROCAL_PI;
 	#endif
	vec3 singleScatteringDielectric = vec3( 0.0 );
	vec3 multiScatteringDielectric = vec3( 0.0 );
	vec3 singleScatteringMetallic = vec3( 0.0 );
	vec3 multiScatteringMetallic = vec3( 0.0 );
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( material.dfg, material.specularColor, material.specularF90, material.iridescence, material.iridescenceF0Dielectric, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscatteringIridescence( material.dfg, material.diffuseColor, material.specularF90, material.iridescence, material.iridescenceF0Metallic, singleScatteringMetallic, multiScatteringMetallic );
	#else
		computeMultiscattering( material.dfg, material.specularColor, material.specularF90, singleScatteringDielectric, multiScatteringDielectric );
		computeMultiscattering( material.dfg, material.diffuseColor, material.specularF90, singleScatteringMetallic, multiScatteringMetallic );
	#endif
	vec3 singleScattering = mix( singleScatteringDielectric, singleScatteringMetallic, material.metalness );
	vec3 multiScattering = mix( multiScatteringDielectric, multiScatteringMetallic, material.metalness );
	vec3 totalScatteringDielectric = singleScatteringDielectric + multiScatteringDielectric;
	vec3 diffuse = material.diffuseContribution * ( 1.0 - totalScatteringDielectric );
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	vec3 indirectSpecular = radiance * singleScattering;
	indirectSpecular += multiScattering * cosineWeightedIrradiance;
	vec3 indirectDiffuse = diffuse * cosineWeightedIrradiance;
	#ifdef USE_SHEEN
		float sheenAlbedo = IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
		float sheenEnergyComp = 1.0 - max3( material.sheenColor ) * sheenAlbedo;
		indirectSpecular *= sheenEnergyComp;
		indirectDiffuse *= sheenEnergyComp;
	#endif
	reflectedLight.indirectSpecular += indirectSpecular;
	reflectedLight.indirectDiffuse += indirectDiffuse;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,Q0=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		vec3 iridescenceFresnelDielectric = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		vec3 iridescenceFresnelMetallic = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.diffuseColor );
		material.iridescenceFresnel = mix( iridescenceFresnelDielectric, iridescenceFresnelMetallic, material.metalness );
		material.iridescenceF0Dielectric = Schlick_to_F0( iridescenceFresnelDielectric, 1.0, dotNVi );
		material.iridescenceF0Metallic = Schlick_to_F0( iridescenceFresnelMetallic, 1.0, dotNVi );
	}
#endif
#ifdef STANDARD
	float dotNVms = saturate( dot( geometryNormal, geometryViewDir ) );
	material.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;
	#if ( NUM_SUN_LIGHTS > 0 || NUM_DIR_LIGHTS > 0 || NUM_POINT_LIGHTS > 0 || NUM_SPOT_LIGHTS > 0 )
		float EssMs = material.dfg.x + material.dfg.y;
		material.multiScatteringCompensation = 1.0 + material.specularColorBlended * ( 1.0 / EssMs - 1.0 );
	#endif
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS ) && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )
	SunLight sunLight;
	#if defined( USE_SHADOWMAP ) && NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHTS; i ++ ) {
		sunLight = sunLights[ i ];
		getSunLightInfo( sunLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SUN_LIGHT_SHADOWS )
		sunLightShadow = sunLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getSunShadow( sunShadowMap[ i ], sunLightShadow, UNROLLED_LOOP_INDEX ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
	#ifdef USE_LIGHT_PROBES_GRID
		vec3 probeWorldPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		vec3 probeWorldNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
		irradiance += getLightProbeGridIrradiance( probeWorldPos, probeWorldNormal );
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,tx=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_CUBE_UV )
		#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG )
			iblIrradiance += getIBLIrradiance( geometryNormal );
		#endif
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		vec3 iblRadiance = getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_RETROREFLECTION
		#ifdef USE_ANISOTROPY
			vec3 retroIBLRadiance = getIBLAnisotropyRetroRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
		#else
			vec3 retroIBLRadiance = getIBLRetroRadiance( geometryViewDir, geometryNormal, material.roughness );
		#endif
		iblRadiance = mix( iblRadiance, retroIBLRadiance, saturate( material.retroreflectivity ) );
	#endif
	radiance += iblRadiance;
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,ex=`#if defined( RE_IndirectDiffuse )
	#if defined( LAMBERT ) || defined( PHONG )
		irradiance += iblIrradiance;
	#endif
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,nx=`#ifdef USE_LIGHT_PROBES_GRID
uniform highp sampler3D probesSH;
uniform vec3 probesMin;
uniform vec3 probesMax;
uniform vec3 probesResolution;
vec3 getLightProbeGridIrradiance( vec3 worldPos, vec3 worldNormal ) {
	vec3 res = probesResolution;
	vec3 gridRange = probesMax - probesMin;
	vec3 resMinusOne = res - 1.0;
	vec3 probeSpacing = gridRange / resMinusOne;
	vec3 samplePos = worldPos + worldNormal * probeSpacing * 0.5;
	vec3 uvw = clamp( ( samplePos - probesMin ) / gridRange, 0.0, 1.0 );
	uvw = uvw * resMinusOne / res + 0.5 / res;
	float nz          = res.z;
	float paddedSlices = nz + 2.0;
	float atlasDepth  = 7.0 * paddedSlices;
	float uvZBase     = uvw.z * nz + 1.0;
	vec4 s0 = texture( probesSH, vec3( uvw.xy, ( uvZBase                       ) / atlasDepth ) );
	vec4 s1 = texture( probesSH, vec3( uvw.xy, ( uvZBase +       paddedSlices   ) / atlasDepth ) );
	vec4 s2 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 2.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s3 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 3.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s4 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 4.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s5 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 5.0 * paddedSlices   ) / atlasDepth ) );
	vec4 s6 = texture( probesSH, vec3( uvw.xy, ( uvZBase + 6.0 * paddedSlices   ) / atlasDepth ) );
	vec3 c0 = s0.xyz;
	vec3 c1 = vec3( s0.w, s1.xy );
	vec3 c2 = vec3( s1.zw, s2.x );
	vec3 c3 = s2.yzw;
	vec3 c4 = s3.xyz;
	vec3 c5 = vec3( s3.w, s4.xy );
	vec3 c6 = vec3( s4.zw, s5.x );
	vec3 c7 = s5.yzw;
	vec3 c8 = s6.xyz;
	float x = worldNormal.x, y = worldNormal.y, z = worldNormal.z;
	vec3 result = c0 * 0.886227;
	result += c1 * 2.0 * 0.511664 * y;
	result += c2 * 2.0 * 0.511664 * z;
	result += c3 * 2.0 * 0.511664 * x;
	result += c4 * 2.0 * 0.429043 * x * y;
	result += c5 * 2.0 * 0.429043 * y * z;
	result += c6 * ( 0.743125 * z * z - 0.247708 );
	result += c7 * 2.0 * 0.429043 * x * z;
	result += c8 * 0.429043 * ( x * x - y * y );
	return max( result, vec3( 0.0 ) );
}
#endif`,ix=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,rx=`#if defined( USE_LOGARITHMIC_DEPTH_BUFFER )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,sx=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,ox=`#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,ax=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,lx=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,cx=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,hx=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,ux=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,dx=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,fx=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,px=`#if defined( USE_MORPHCOLORS )
	vColor *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,mx=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,gx=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,_x=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,xx=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#ifdef DOUBLE_SIDED
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#ifdef DOUBLE_SIDED
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,bx=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#if defined( USE_PACKED_NORMALMAP )
		mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
	#endif
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,yx=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,vx=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Mx=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
		#ifdef FLIP_SIDED
			vBitangent = - vBitangent;
		#endif
	#endif
#endif`,Sx=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,Ex=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,Tx=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,wx=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,Ax=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,Rx=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,Cx=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	#ifdef USE_REVERSED_DEPTH_BUFFER
	
		return depth * ( far - near ) - far;
	#else
		return depth * ( near - far ) - near;
	#endif
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	
	#ifdef USE_REVERSED_DEPTH_BUFFER
		return ( near * far ) / ( ( near - far ) * depth - near );
	#else
		return ( near * far ) / ( ( far - near ) * depth - far );
	#endif
}`,Px=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,Ix=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,Lx=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,Dx=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,Fx=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,Ox=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,Nx=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		#define SUN_LIGHT_CASCADES 2
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#else
			uniform sampler2D sunShadowMap[ NUM_SUN_LIGHT_SHADOWS ];
		#endif
		uniform mat4 sunShadowMatrix[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		uniform vec4 sunShadowCascade[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
		struct SunLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SunLightShadow sunLightShadows[ NUM_SUN_LIGHT_SHADOWS ];
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#else
			uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		#endif
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform sampler2DShadow spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#else
			uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		#endif
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#if defined( SHADOWMAP_TYPE_PCF )
			uniform samplerCubeShadow pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#elif defined( SHADOWMAP_TYPE_BASIC )
			uniform samplerCube pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		#endif
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float interleavedGradientNoise( vec2 position ) {
			return fract( 52.9829189 * fract( dot( position, vec2( 0.06711056, 0.00583715 ) ) ) );
		}
		vec2 vogelDiskSample( int sampleIndex, int samplesCount, float phi ) {
			const float goldenAngle = 2.399963229728653;
			float r = sqrt( ( float( sampleIndex ) + 0.5 ) / float( samplesCount ) );
			float theta = float( sampleIndex ) * goldenAngle + phi;
			return vec2( cos( theta ), sin( theta ) ) * r;
		}
	#endif
	#if defined( SHADOWMAP_TYPE_PCF )
		float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			shadowCoord.z += shadowBias;
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
				float radius = shadowRadius * texelSize.x;
				float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
				shadow = (
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 1, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 2, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 3, 5, phi ) * radius, shadowCoord.z ) ) +
					texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 4, 5, phi ) * radius, shadowCoord.z ) )
				) * 0.2;
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#elif defined( SHADOWMAP_TYPE_VSM )
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				vec2 distribution = texture2D( shadowMap, shadowCoord.xy ).rg;
				float mean = distribution.x;
				float variance = distribution.y * distribution.y;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					float hard_shadow = step( mean, shadowCoord.z );
				#else
					float hard_shadow = step( shadowCoord.z, mean );
				#endif
				
				if ( hard_shadow == 1.0 ) {
					shadow = 1.0;
				} else {
					variance = max( variance, 0.0000001 );
					float d = shadowCoord.z - mean;
					float p_max = variance / ( variance + d * d );
					p_max = clamp( ( p_max - 0.3 ) / 0.65, 0.0, 1.0 );
					shadow = max( hard_shadow, p_max );
				}
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#else
		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				float depth = texture2D( shadowMap, shadowCoord.xy ).r;
				#ifdef USE_REVERSED_DEPTH_BUFFER
					shadow = step( depth, shadowCoord.z );
				#else
					shadow = step( shadowCoord.z, depth );
				#endif
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#endif
	#if NUM_SUN_LIGHT_SHADOWS > 0
		float getSunShadow(
			#if defined( SHADOWMAP_TYPE_PCF )
				sampler2DShadow shadowMap,
			#else
				sampler2D shadowMap,
			#endif
			SunLightShadow sunLightShadow,
			int shadowIndex
		) {
			vec4 shadowWorldPosition = vec4( vSunShadowWorldPosition.xyz + vSunShadowWorldNormal * sunLightShadow.shadowNormalBias, 1.0 );
			float viewDepth = vSunShadowWorldPosition.w;
			int cascadeOffset = shadowIndex * SUN_LIGHT_CASCADES;
			float shadow = 1.0;
			for ( int i = SUN_LIGHT_CASCADES - 1; i >= 0; i -- ) {
				vec4 cascade = sunShadowCascade[ cascadeOffset + i ];
				if ( viewDepth >= cascade.x && viewDepth < cascade.y ) {
					float cascadeShadow = getShadow(
						shadowMap,
						sunLightShadow.shadowMapSize,
						sunLightShadow.shadowIntensity,
						sunLightShadow.shadowBias,
						sunLightShadow.shadowRadius,
						sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition
					);
					shadow = mix( cascadeShadow, shadow, smoothstep( cascade.z, cascade.y, viewDepth ) );
				}
			}
			return shadow;
		}
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	#if defined( SHADOWMAP_TYPE_PCF )
	float getPointShadow( samplerCubeShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 bd3D = normalize( lightToPosition );
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			#ifdef USE_REVERSED_DEPTH_BUFFER
				float dp = ( shadowCameraNear * ( shadowCameraFar - viewSpaceZ ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );
				dp -= shadowBias;
			#else
				float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );
				dp += shadowBias;
			#endif
			float texelSize = shadowRadius / shadowMapSize.x;
			vec3 absDir = abs( bd3D );
			vec3 tangent = absDir.x > absDir.z ? vec3( 0.0, 1.0, 0.0 ) : vec3( 1.0, 0.0, 0.0 );
			tangent = normalize( cross( bd3D, tangent ) );
			vec3 bitangent = cross( bd3D, tangent );
			float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
			vec2 sample0 = vogelDiskSample( 0, 5, phi );
			vec2 sample1 = vogelDiskSample( 1, 5, phi );
			vec2 sample2 = vogelDiskSample( 2, 5, phi );
			vec2 sample3 = vogelDiskSample( 3, 5, phi );
			vec2 sample4 = vogelDiskSample( 4, 5, phi );
			shadow = (
				texture( shadowMap, vec4( bd3D + ( tangent * sample0.x + bitangent * sample0.y ) * texelSize, dp ) ) +
				texture( shadowMap, vec4( bd3D + ( tangent * sample1.x + bitangent * sample1.y ) * texelSize, dp ) ) +
				texture( shadowMap, vec4( bd3D + ( tangent * sample2.x + bitangent * sample2.y ) * texelSize, dp ) ) +
				texture( shadowMap, vec4( bd3D + ( tangent * sample3.x + bitangent * sample3.y ) * texelSize, dp ) ) +
				texture( shadowMap, vec4( bd3D + ( tangent * sample4.x + bitangent * sample4.y ) * texelSize, dp ) )
			) * 0.2;
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#elif defined( SHADOWMAP_TYPE_BASIC )
	float getPointShadow( samplerCube shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		vec3 absVec = abs( lightToPosition );
		float viewSpaceZ = max( max( absVec.x, absVec.y ), absVec.z );
		if ( viewSpaceZ - shadowCameraFar <= 0.0 && viewSpaceZ - shadowCameraNear >= 0.0 ) {
			float dp = ( shadowCameraFar * ( viewSpaceZ - shadowCameraNear ) ) / ( viewSpaceZ * ( shadowCameraFar - shadowCameraNear ) );
			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			float depth = textureCube( shadowMap, bd3D ).r;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				depth = 1.0 - depth;
			#endif
			shadow = step( dp, depth );
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	#endif
	#endif
#endif`,Ux=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
		varying vec4 vSunShadowWorldPosition;
		varying vec3 vSunShadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,Bx=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_SUN_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	#ifdef HAS_NORMAL
		vec3 shadowWorldNormal = transformNormalByInverseViewMatrix( transformedNormal, viewMatrix );
	#else
		vec3 shadowWorldNormal = vec3( 0.0 );
	#endif
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_SUN_LIGHT_SHADOWS > 0
		vSunShadowWorldPosition = vec4( worldPosition.xyz, - mvPosition.z );
		vSunShadowWorldNormal = shadowWorldNormal;
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,kx=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_SUN_LIGHT_SHADOWS > 0
	SunLightShadow sunLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SUN_LIGHT_SHADOWS; i ++ ) {
		sunLight = sunLightShadows[ i ];
		shadow *= receiveShadow ? getSunShadow( sunShadowMap[ i ], sunLight, UNROLLED_LOOP_INDEX ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0 && ( defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_BASIC ) )
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,Hx=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,zx=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,Vx=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,Gx=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,Wx=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,jx=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,Xx=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,qx=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,Yx=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = transformNormalByInverseViewMatrix( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseContribution, material.specularColorBlended, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,Zx=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		#else
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,$x=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Jx=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Kx=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,Qx=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`,tb=`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,eb=`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,nb=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,ib=`#ifdef ENVMAP_TYPE_CUBE
	uniform samplerCube envMap;
#elif defined( ENVMAP_TYPE_CUBE_UV )
	uniform sampler2D envMap;
#endif
uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <cube_uv_reflection_fragment>
void main() {
	#ifdef ENVMAP_TYPE_CUBE
		vec4 texColor = textureCube( envMap, backgroundRotation * vWorldDirection );
	#elif defined( ENVMAP_TYPE_CUBE_UV )
		vec4 texColor = textureCubeUV( envMap, backgroundRotation * vWorldDirection, backgroundBlurriness );
	#else
		vec4 texColor = vec4( 0.0, 0.0, 0.0, 1.0 );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,rb=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,sb=`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,ob=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,ab=`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	#ifdef USE_REVERSED_DEPTH_BUFFER
		float fragCoordZ = vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ];
	#else
		float fragCoordZ = 0.5 * vHighPrecisionZW[ 0 ] / vHighPrecisionZW[ 1 ] + 0.5;
	#endif
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,lb=`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,cb=`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = vec4( dist, 0.0, 0.0, 1.0 );
}`,hb=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,ub=`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,db=`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,fb=`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,pb=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,mb=`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,gb=`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,_b=`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,xb=`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,bb=`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,yb=`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,vb=`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,Mb=`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Sb=`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Eb=`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,Tb=`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_RETROREFLECTION
	uniform float retroreflectivity;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
 
		outgoingLight = outgoingLight + sheenSpecularDirect + sheenSpecularIndirect;
 
 	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,wb=`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Ab=`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Rb=`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,Cb=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,Pb=`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Ib=`uniform vec3 color;
uniform float opacity;
#include <common>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,Lb=`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,Db=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,kt={alphahash_fragment:t0,alphahash_pars_fragment:e0,alphamap_fragment:n0,alphamap_pars_fragment:i0,alphatest_fragment:r0,alphatest_pars_fragment:s0,aomap_fragment:o0,aomap_pars_fragment:a0,batching_pars_vertex:l0,batching_vertex:c0,begin_vertex:h0,beginnormal_vertex:u0,bsdfs:d0,iridescence_fragment:f0,bumpmap_pars_fragment:p0,clipping_planes_fragment:m0,clipping_planes_pars_fragment:g0,clipping_planes_pars_vertex:_0,clipping_planes_vertex:x0,color_fragment:b0,color_pars_fragment:y0,color_pars_vertex:v0,color_vertex:M0,common:S0,cube_uv_reflection_fragment:E0,defaultnormal_vertex:T0,displacementmap_pars_vertex:w0,displacementmap_vertex:A0,emissivemap_fragment:R0,emissivemap_pars_fragment:C0,colorspace_fragment:P0,colorspace_pars_fragment:I0,envmap_fragment:L0,envmap_common_pars_fragment:D0,envmap_pars_fragment:F0,envmap_pars_vertex:O0,envmap_physical_pars_fragment:X0,envmap_vertex:N0,fog_vertex:U0,fog_pars_vertex:B0,fog_fragment:k0,fog_pars_fragment:H0,gradientmap_pars_fragment:z0,lightmap_pars_fragment:V0,lights_lambert_fragment:G0,lights_lambert_pars_fragment:W0,lights_pars_begin:j0,lights_toon_fragment:q0,lights_toon_pars_fragment:Y0,lights_phong_fragment:Z0,lights_phong_pars_fragment:$0,lights_physical_fragment:J0,lights_physical_pars_fragment:K0,lights_fragment_begin:Q0,lights_fragment_maps:tx,lights_fragment_end:ex,lightprobes_pars_fragment:nx,logdepthbuf_fragment:ix,logdepthbuf_pars_fragment:rx,logdepthbuf_pars_vertex:sx,logdepthbuf_vertex:ox,map_fragment:ax,map_pars_fragment:lx,map_particle_fragment:cx,map_particle_pars_fragment:hx,metalnessmap_fragment:ux,metalnessmap_pars_fragment:dx,morphinstance_vertex:fx,morphcolor_vertex:px,morphnormal_vertex:mx,morphtarget_pars_vertex:gx,morphtarget_vertex:_x,normal_fragment_begin:xx,normal_fragment_maps:bx,normal_pars_fragment:yx,normal_pars_vertex:vx,normal_vertex:Mx,normalmap_pars_fragment:Sx,clearcoat_normal_fragment_begin:Ex,clearcoat_normal_fragment_maps:Tx,clearcoat_pars_fragment:wx,iridescence_pars_fragment:Ax,opaque_fragment:Rx,packing:Cx,premultiplied_alpha_fragment:Px,project_vertex:Ix,dithering_fragment:Lx,dithering_pars_fragment:Dx,roughnessmap_fragment:Fx,roughnessmap_pars_fragment:Ox,shadowmap_pars_fragment:Nx,shadowmap_pars_vertex:Ux,shadowmap_vertex:Bx,shadowmask_pars_fragment:kx,skinbase_vertex:Hx,skinning_pars_vertex:zx,skinning_vertex:Vx,skinnormal_vertex:Gx,specularmap_fragment:Wx,specularmap_pars_fragment:jx,tonemapping_fragment:Xx,tonemapping_pars_fragment:qx,transmission_fragment:Yx,transmission_pars_fragment:Zx,uv_pars_fragment:$x,uv_pars_vertex:Jx,uv_vertex:Kx,worldpos_vertex:Qx,background_vert:tb,background_frag:eb,backgroundCube_vert:nb,backgroundCube_frag:ib,cube_vert:rb,cube_frag:sb,depth_vert:ob,depth_frag:ab,distance_vert:lb,distance_frag:cb,equirect_vert:hb,equirect_frag:ub,linedashed_vert:db,linedashed_frag:fb,meshbasic_vert:pb,meshbasic_frag:mb,meshlambert_vert:gb,meshlambert_frag:_b,meshmatcap_vert:xb,meshmatcap_frag:bb,meshnormal_vert:yb,meshnormal_frag:vb,meshphong_vert:Mb,meshphong_frag:Sb,meshphysical_vert:Eb,meshphysical_frag:Tb,meshtoon_vert:wb,meshtoon_frag:Ab,points_vert:Rb,points_frag:Cb,shadow_vert:Pb,shadow_frag:Ib,sprite_vert:Lb,sprite_frag:Db},st={common:{diffuse:{value:new it(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new Ft},alphaMap:{value:null},alphaMapTransform:{value:new Ft},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new Ft}},envmap:{envMap:{value:null},envMapRotation:{value:new Ft},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98},dfgLUT:{value:null}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new Ft}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new Ft}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new Ft},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new Ft},normalScale:{value:new xt(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new Ft},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new Ft}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new Ft}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new Ft}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new it(16777215)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},sunLights:{value:[],properties:{direction:{},color:{}}},sunLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},sunShadowMatrix:{value:[]},sunShadowCascade:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null},probesSH:{value:null},probesMin:{value:new w},probesMax:{value:new w},probesResolution:{value:new w}},points:{diffuse:{value:new it(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new Ft},alphaTest:{value:0},uvTransform:{value:new Ft}},sprite:{diffuse:{value:new it(16777215)},opacity:{value:1},center:{value:new xt(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new Ft},alphaMap:{value:null},alphaMapTransform:{value:new Ft},alphaTest:{value:0}}},Qe={basic:{uniforms:Ye([st.common,st.specularmap,st.envmap,st.aomap,st.lightmap,st.fog]),vertexShader:kt.meshbasic_vert,fragmentShader:kt.meshbasic_frag},lambert:{uniforms:Ye([st.common,st.specularmap,st.envmap,st.aomap,st.lightmap,st.emissivemap,st.bumpmap,st.normalmap,st.displacementmap,st.fog,st.lights,{emissive:{value:new it(0)},envMapIntensity:{value:1}}]),vertexShader:kt.meshlambert_vert,fragmentShader:kt.meshlambert_frag},phong:{uniforms:Ye([st.common,st.specularmap,st.envmap,st.aomap,st.lightmap,st.emissivemap,st.bumpmap,st.normalmap,st.displacementmap,st.fog,st.lights,{emissive:{value:new it(0)},specular:{value:new it(1118481)},shininess:{value:30},envMapIntensity:{value:1}}]),vertexShader:kt.meshphong_vert,fragmentShader:kt.meshphong_frag},standard:{uniforms:Ye([st.common,st.envmap,st.aomap,st.lightmap,st.emissivemap,st.bumpmap,st.normalmap,st.displacementmap,st.roughnessmap,st.metalnessmap,st.fog,st.lights,{emissive:{value:new it(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:kt.meshphysical_vert,fragmentShader:kt.meshphysical_frag},toon:{uniforms:Ye([st.common,st.aomap,st.lightmap,st.emissivemap,st.bumpmap,st.normalmap,st.displacementmap,st.gradientmap,st.fog,st.lights,{emissive:{value:new it(0)}}]),vertexShader:kt.meshtoon_vert,fragmentShader:kt.meshtoon_frag},matcap:{uniforms:Ye([st.common,st.bumpmap,st.normalmap,st.displacementmap,st.fog,{matcap:{value:null}}]),vertexShader:kt.meshmatcap_vert,fragmentShader:kt.meshmatcap_frag},points:{uniforms:Ye([st.points,st.fog]),vertexShader:kt.points_vert,fragmentShader:kt.points_frag},dashed:{uniforms:Ye([st.common,st.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:kt.linedashed_vert,fragmentShader:kt.linedashed_frag},depth:{uniforms:Ye([st.common,st.displacementmap]),vertexShader:kt.depth_vert,fragmentShader:kt.depth_frag},normal:{uniforms:Ye([st.common,st.bumpmap,st.normalmap,st.displacementmap,{opacity:{value:1}}]),vertexShader:kt.meshnormal_vert,fragmentShader:kt.meshnormal_frag},sprite:{uniforms:Ye([st.sprite,st.fog]),vertexShader:kt.sprite_vert,fragmentShader:kt.sprite_frag},background:{uniforms:{uvTransform:{value:new Ft},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:kt.background_vert,fragmentShader:kt.background_frag},backgroundCube:{uniforms:{envMap:{value:null},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new Ft}},vertexShader:kt.backgroundCube_vert,fragmentShader:kt.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:kt.cube_vert,fragmentShader:kt.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:kt.equirect_vert,fragmentShader:kt.equirect_frag},distance:{uniforms:Ye([st.common,st.displacementmap,{referencePosition:{value:new w},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:kt.distance_vert,fragmentShader:kt.distance_frag},shadow:{uniforms:Ye([st.lights,st.fog,{color:{value:new it(0)},opacity:{value:1}}]),vertexShader:kt.shadow_vert,fragmentShader:kt.shadow_frag}};Qe.physical={uniforms:Ye([Qe.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new Ft},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new Ft},clearcoatNormalScale:{value:new xt(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new Ft},dispersion:{value:0},retroreflectivity:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new Ft},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new Ft},sheen:{value:0},sheenColor:{value:new it(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new Ft},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new Ft},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new Ft},transmissionSamplerSize:{value:new xt},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new Ft},attenuationDistance:{value:0},attenuationColor:{value:new it(0)},specularColor:{value:new it(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new Ft},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new Ft},anisotropyVector:{value:new xt},anisotropyMap:{value:null},anisotropyMapTransform:{value:new Ft}}]),vertexShader:kt.meshphysical_vert,fragmentShader:kt.meshphysical_frag};var Rl={r:0,b:0,g:0},Fb=new Dt,ip=new Ft;ip.set(-1,0,0,0,1,0,0,0,1);function Ob(i,t,e,n,r,s){let o=new it(0),a=r===!0?0:1,l,c,h=null,d=0,u=null;function f(M){let S=M.isScene===!0?M.background:null;if(S&&S.isTexture){let b=M.backgroundBlurriness>0;S=t.get(S,b)}return S}function p(M){let S=!1,b=f(M);b===null?g(o,a):b&&b.isColor&&(g(b,1),S=!0);let E=i.xr.getEnvironmentBlendMode();E==="additive"?e.buffers.color.setClear(0,0,0,1,s):E==="alpha-blend"&&e.buffers.color.setClear(0,0,0,0,s),(i.autoClear||S)&&(e.buffers.depth.setTest(!0),e.buffers.depth.setMask(!0),e.buffers.color.setMask(!0),i.clear(i.autoClearColor,i.autoClearDepth,i.autoClearStencil))}function _(M,S){let b=f(S);b&&(b.isCubeTexture||b.mapping===Ys)?(c===void 0&&(c=new Wt(new kr(1,1,1),new xe({name:"BackgroundCubeMaterial",uniforms:nr(Qe.backgroundCube.uniforms),vertexShader:Qe.backgroundCube.vertexShader,fragmentShader:Qe.backgroundCube.fragmentShader,side:Ke,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),c.geometry.deleteAttribute("normal"),c.geometry.deleteAttribute("uv"),c.onBeforeRender=function(E,T,C){this.matrixWorld.copyPosition(C.matrixWorld)},Object.defineProperty(c.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),n.update(c)),c.material.uniforms.envMap.value=b,c.material.uniforms.backgroundBlurriness.value=S.backgroundBlurriness,c.material.uniforms.backgroundIntensity.value=S.backgroundIntensity,c.material.uniforms.backgroundRotation.value.setFromMatrix4(Fb.makeRotationFromEuler(S.backgroundRotation)).transpose(),b.isCubeTexture&&b.isRenderTargetTexture===!1&&c.material.uniforms.backgroundRotation.value.premultiply(ip),c.material.toneMapped=Xt.getTransfer(b.colorSpace)!==te,(h!==b||d!==b.version||u!==i.toneMapping)&&(c.material.needsUpdate=!0,h=b,d=b.version,u=i.toneMapping),c.layers.enableAll(),M.unshift(c,c.geometry,c.material,0,0,null)):b&&b.isTexture&&(l===void 0&&(l=new Wt(new ln(2,2),new xe({name:"BackgroundMaterial",uniforms:nr(Qe.background.uniforms),vertexShader:Qe.background.vertexShader,fragmentShader:Qe.background.fragmentShader,side:Ln,depthTest:!1,depthWrite:!1,fog:!1,allowOverride:!1})),l.geometry.deleteAttribute("normal"),Object.defineProperty(l.material,"map",{get:function(){return this.uniforms.t2D.value}}),n.update(l)),l.material.uniforms.t2D.value=b,l.material.uniforms.backgroundIntensity.value=S.backgroundIntensity,l.material.toneMapped=Xt.getTransfer(b.colorSpace)!==te,b.matrixAutoUpdate===!0&&b.updateMatrix(),l.material.uniforms.uvTransform.value.copy(b.matrix),(h!==b||d!==b.version||u!==i.toneMapping)&&(l.material.needsUpdate=!0,h=b,d=b.version,u=i.toneMapping),l.layers.enableAll(),M.unshift(l,l.geometry,l.material,0,0,null))}function g(M,S){M.getRGB(Rl,Uh(i)),e.buffers.color.setClear(Rl.r,Rl.g,Rl.b,S,s)}function m(){c!==void 0&&(c.geometry.dispose(),c.material.dispose(),c=void 0),l!==void 0&&(l.geometry.dispose(),l.material.dispose(),l=void 0)}return{getClearColor:function(){return o},setClearColor:function(M,S=1){o.set(M),a=S,g(o,a)},getClearAlpha:function(){return a},setClearAlpha:function(M){a=M,g(o,a)},render:p,addToRenderList:_,dispose:m}}function Nb(i,t){let e=i.getParameter(i.MAX_VERTEX_ATTRIBS),n={},r=u(null),s=r,o=!1;function a(F,N,z,D,B){let W=!1,j=d(F,D,z,N);s!==j&&(s=j,c(s.object)),W=f(F,D,z,B),W&&p(F,D,z,B),B!==null&&t.update(B,i.ELEMENT_ARRAY_BUFFER),(W||o)&&(o=!1,b(F,N,z,D),B!==null&&i.bindBuffer(i.ELEMENT_ARRAY_BUFFER,t.get(B).buffer))}function l(){return i.createVertexArray()}function c(F){return i.bindVertexArray(F)}function h(F){return i.deleteVertexArray(F)}function d(F,N,z,D){let B=D.wireframe===!0,W=n[N.id];W===void 0&&(W={},n[N.id]=W);let j=F.isInstancedMesh===!0?F.id:0,Q=W[j];Q===void 0&&(Q={},W[j]=Q);let X=Q[z.id];X===void 0&&(X={},Q[z.id]=X);let J=X[B];return J===void 0&&(J=u(l()),X[B]=J),J}function u(F){let N=[],z=[],D=[];for(let B=0;B<e;B++)N[B]=0,z[B]=0,D[B]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:N,enabledAttributes:z,attributeDivisors:D,object:F,attributes:{},index:null}}function f(F,N,z,D){let B=s.attributes,W=N.attributes,j=0,Q=z.getAttributes();for(let X in Q)if(Q[X].location>=0){let et=B[X],Rt=W[X];if(Rt===void 0&&(X==="instanceMatrix"&&F.instanceMatrix&&(Rt=F.instanceMatrix),X==="instanceColor"&&F.instanceColor&&(Rt=F.instanceColor)),et===void 0||et.attribute!==Rt||Rt&&et.data!==Rt.data)return!0;j++}return s.attributesNum!==j||s.index!==D}function p(F,N,z,D){let B={},W=N.attributes,j=0,Q=z.getAttributes();for(let X in Q)if(Q[X].location>=0){let et=W[X];et===void 0&&(X==="instanceMatrix"&&F.instanceMatrix&&(et=F.instanceMatrix),X==="instanceColor"&&F.instanceColor&&(et=F.instanceColor));let Rt={};Rt.attribute=et,et&&et.data&&(Rt.data=et.data),B[X]=Rt,j++}s.attributes=B,s.attributesNum=j,s.index=D}function _(){let F=s.newAttributes;for(let N=0,z=F.length;N<z;N++)F[N]=0}function g(F){m(F,0)}function m(F,N){let z=s.newAttributes,D=s.enabledAttributes,B=s.attributeDivisors;z[F]=1,D[F]===0&&(i.enableVertexAttribArray(F),D[F]=1),B[F]!==N&&(i.vertexAttribDivisor(F,N),B[F]=N)}function M(){let F=s.newAttributes,N=s.enabledAttributes;for(let z=0,D=N.length;z<D;z++)N[z]!==F[z]&&(i.disableVertexAttribArray(z),N[z]=0)}function S(F,N,z,D,B,W,j){j===!0?i.vertexAttribIPointer(F,N,z,B,W):i.vertexAttribPointer(F,N,z,D,B,W)}function b(F,N,z,D){_();let B=D.attributes,W=z.getAttributes(),j=N.defaultAttributeValues;for(let Q in W){let X=W[Q];if(X.location>=0){let J=B[Q];if(J===void 0&&(Q==="instanceMatrix"&&F.instanceMatrix&&(J=F.instanceMatrix),Q==="instanceColor"&&F.instanceColor&&(J=F.instanceColor)),J!==void 0){let et=J.normalized,Rt=J.itemSize,wt=t.get(J);if(wt===void 0)continue;let ce=wt.buffer,qt=wt.type,Jt=wt.bytesPerElement,Y=qt===i.INT||qt===i.UNSIGNED_INT||J.gpuType===Wa;if(J.isInterleavedBufferAttribute){let tt=J.data,bt=tt.stride,Ot=J.offset;if(tt.isInstancedInterleavedBuffer){for(let gt=0;gt<X.locationSize;gt++)m(X.location+gt,tt.meshPerAttribute);F.isInstancedMesh!==!0&&D._maxInstanceCount===void 0&&(D._maxInstanceCount=tt.meshPerAttribute*tt.count)}else for(let gt=0;gt<X.locationSize;gt++)g(X.location+gt);i.bindBuffer(i.ARRAY_BUFFER,ce);for(let gt=0;gt<X.locationSize;gt++)S(X.location+gt,Rt/X.locationSize,qt,et,bt*Jt,(Ot+Rt/X.locationSize*gt)*Jt,Y)}else{if(J.isInstancedBufferAttribute){for(let tt=0;tt<X.locationSize;tt++)m(X.location+tt,J.meshPerAttribute);F.isInstancedMesh!==!0&&D._maxInstanceCount===void 0&&(D._maxInstanceCount=J.meshPerAttribute*J.count)}else for(let tt=0;tt<X.locationSize;tt++)g(X.location+tt);i.bindBuffer(i.ARRAY_BUFFER,ce);for(let tt=0;tt<X.locationSize;tt++)S(X.location+tt,Rt/X.locationSize,qt,et,Rt*Jt,Rt/X.locationSize*tt*Jt,Y)}}else if(j!==void 0){let et=j[Q];if(et!==void 0)switch(et.length){case 2:i.vertexAttrib2fv(X.location,et);break;case 3:i.vertexAttrib3fv(X.location,et);break;case 4:i.vertexAttrib4fv(X.location,et);break;default:i.vertexAttrib1fv(X.location,et)}}}}M()}function E(){A();for(let F in n){let N=n[F];for(let z in N){let D=N[z];for(let B in D){let W=D[B];for(let j in W)h(W[j].object),delete W[j];delete D[B]}}delete n[F]}}function T(F){if(n[F.id]===void 0)return;let N=n[F.id];for(let z in N){let D=N[z];for(let B in D){let W=D[B];for(let j in W)h(W[j].object),delete W[j];delete D[B]}}delete n[F.id]}function C(F){for(let N in n){let z=n[N];for(let D in z){let B=z[D];if(B[F.id]===void 0)continue;let W=B[F.id];for(let j in W)h(W[j].object),delete W[j];delete B[F.id]}}}function y(F){for(let N in n){let z=n[N],D=F.isInstancedMesh===!0?F.id:0,B=z[D];if(B!==void 0){for(let W in B){let j=B[W];for(let Q in j)h(j[Q].object),delete j[Q];delete B[W]}delete z[D],Object.keys(z).length===0&&delete n[N]}}}function A(){P(),o=!0,s!==r&&(s=r,c(s.object))}function P(){r.geometry=null,r.program=null,r.wireframe=!1}return{setup:a,reset:A,resetDefaultState:P,dispose:E,releaseStatesOfGeometry:T,releaseStatesOfObject:y,releaseStatesOfProgram:C,initAttributes:_,enableAttribute:g,disableUnusedAttributes:M}}function Ub(i,t,e){let n;function r(l){n=l}function s(l,c){i.drawArrays(n,l,c),e.update(c,n,1)}function o(l,c,h){h!==0&&(i.drawArraysInstanced(n,l,c,h),e.update(c,n,h))}function a(l,c,h){if(h===0)return;t.get("WEBGL_multi_draw").multiDrawArraysWEBGL(n,l,0,c,0,h);let u=0;for(let f=0;f<h;f++)u+=c[f];e.update(u,n,1)}this.setMode=r,this.render=s,this.renderInstances=o,this.renderMultiDraw=a}function Bb(i,t,e,n){let r;function s(){if(r!==void 0)return r;if(t.has("EXT_texture_filter_anisotropic")===!0){let C=t.get("EXT_texture_filter_anisotropic");r=i.getParameter(C.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else r=0;return r}function o(C){return!(C!==vn&&n.convert(C)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_FORMAT))}function a(C){let y=C===Nn&&(t.has("EXT_color_buffer_half_float")||t.has("EXT_color_buffer_float"));return!(C!==pn&&C!==On&&!y&&n.convert(C)!==i.getParameter(i.IMPLEMENTATION_COLOR_READ_TYPE))}function l(C){if(C==="highp"){if(i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.HIGH_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.HIGH_FLOAT).precision>0)return"highp";C="mediump"}return C==="mediump"&&i.getShaderPrecisionFormat(i.VERTEX_SHADER,i.MEDIUM_FLOAT).precision>0&&i.getShaderPrecisionFormat(i.FRAGMENT_SHADER,i.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let c=e.precision!==void 0?e.precision:"highp",h=l(c);h!==c&&(Ct("WebGLRenderer:",c,"not supported, using",h,"instead."),c=h);let d=e.logarithmicDepthBuffer===!0,u=e.reversedDepthBuffer===!0&&t.has("EXT_clip_control");e.reversedDepthBuffer===!0&&u===!1&&Ct("WebGLRenderer: Unable to use reversed depth buffer due to missing EXT_clip_control extension. Fallback to default depth buffer.");let f=i.getParameter(i.MAX_TEXTURE_IMAGE_UNITS),p=i.getParameter(i.MAX_VERTEX_TEXTURE_IMAGE_UNITS),_=i.getParameter(i.MAX_TEXTURE_SIZE),g=i.getParameter(i.MAX_CUBE_MAP_TEXTURE_SIZE),m=i.getParameter(i.MAX_VERTEX_ATTRIBS),M=i.getParameter(i.MAX_VERTEX_UNIFORM_VECTORS),S=i.getParameter(i.MAX_VARYING_VECTORS),b=i.getParameter(i.MAX_FRAGMENT_UNIFORM_VECTORS),E=i.getParameter(i.MAX_SAMPLES),T=i.getParameter(i.SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:s,getMaxPrecision:l,textureFormatReadable:o,textureTypeReadable:a,precision:c,logarithmicDepthBuffer:d,reversedDepthBuffer:u,maxTextures:f,maxVertexTextures:p,maxTextureSize:_,maxCubemapSize:g,maxAttributes:m,maxVertexUniforms:M,maxVaryings:S,maxFragmentUniforms:b,maxSamples:E,samples:T}}function kb(i){let t=this,e=null,n=0,r=!1,s=!1,o=new Rn,a=new Ft,l={value:null,needsUpdate:!1};this.uniform=l,this.numPlanes=0,this.numIntersection=0,this.init=function(d,u){let f=d.length!==0||u||n!==0||r;return r=u,n=d.length,f},this.beginShadows=function(){s=!0,h(null)},this.endShadows=function(){s=!1},this.setGlobalState=function(d,u){e=h(d,u,0)},this.setState=function(d,u,f){let p=d.clippingPlanes,_=d.clipIntersection,g=d.clipShadows,m=i.get(d);if(!r||p===null||p.length===0||s&&!g)s?h(null):c();else{let M=s?0:n,S=M*4,b=m.clippingState||null;l.value=b,b=h(p,u,S,f);for(let E=0;E!==S;++E)b[E]=e[E];m.clippingState=b,this.numIntersection=_?this.numPlanes:0,this.numPlanes+=M}};function c(){l.value!==e&&(l.value=e,l.needsUpdate=n>0),t.numPlanes=n,t.numIntersection=0}function h(d,u,f,p){let _=d!==null?d.length:0,g=null;if(_!==0){if(g=l.value,p!==!0||g===null){let m=f+_*4,M=u.matrixWorldInverse;a.getNormalMatrix(M),(g===null||g.length<m)&&(g=new Float32Array(m));for(let S=0,b=f;S!==_;++S,b+=4)o.copy(d[S]).applyMatrix4(M,a),o.normal.toArray(g,b),g[b+3]=o.constant}l.value=g,l.needsUpdate=!0}return t.numPlanes=_,t.numIntersection=0,g}}var Jr=4,Hb=6,zb=20,Vb=256,io=new $i,Of=new it,zh=null,Vh=0,Gh=0,Wh=!1,Gb=new w,ir=new w,Pl=class{constructor(t){this._renderer=t,this._pingPongRenderTarget=null,this._lodMax=0,this._cubeSize=0,this._sizeLods=[],this._lodMeshes=[],this._backgroundBox=null,this._cubemapMaterial=null,this._equirectMaterial=null,this._blurMaterial=null,this._ggxMaterial=null}fromScene(t,e=0,n=.1,r=100,s={}){let{size:o=256,position:a=Gb}=s;zh=this._renderer.getRenderTarget(),Vh=this._renderer.getActiveCubeFace(),Gh=this._renderer.getActiveMipmapLevel(),Wh=this._renderer.xr.enabled,this._renderer.xr.enabled=!1,this._setSize(o);let l=this._allocateTargets();return l.depthBuffer=!0,this._sceneToCubeUV(t,n,r,l,a),e>0&&this._blur(l,0,0,e),this._applyPMREM(l),this._cleanup(l),l}fromEquirectangular(t,e=null){return this._fromTexture(t,e)}fromCubemap(t,e=null){return this._fromTexture(t,e)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=Bf(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=Uf(),this._compileMaterial(this._equirectMaterial))}dispose(){this._dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose(),this._backgroundBox!==null&&(this._backgroundBox.geometry.dispose(),this._backgroundBox.material.dispose())}_setSize(t){this._lodMax=Math.floor(Math.log2(t)),this._cubeSize=Math.pow(2,this._lodMax)}_dispose(){this._blurMaterial!==null&&this._blurMaterial.dispose(),this._ggxMaterial!==null&&this._ggxMaterial.dispose(),this._pingPongRenderTarget!==null&&this._pingPongRenderTarget.dispose();for(let t=0;t<this._lodMeshes.length;t++)this._lodMeshes[t].geometry.dispose()}_cleanup(t){this._renderer.setRenderTarget(zh,Vh,Gh),this._renderer.xr.enabled=Wh,t.scissorTest=!1,$r(t,0,0,t.width,t.height)}_fromTexture(t,e){t.mapping===Ii||t.mapping===Ki?this._setSize(t.image.length===0?16:t.image[0].width||t.image[0].image.width):this._setSize(t.image.width/4),zh=this._renderer.getRenderTarget(),Vh=this._renderer.getActiveCubeFace(),Gh=this._renderer.getActiveMipmapLevel(),Wh=this._renderer.xr.enabled,this._renderer.xr.enabled=!1;let n=e||this._allocateTargets();return this._textureToCubeUV(t,n),this._applyPMREM(n),this._cleanup(n),n}_allocateTargets(){let t=3*Math.max(this._cubeSize,112),e=4*this._cubeSize,n={magFilter:ye,minFilter:ye,generateMipmaps:!1,type:Nn,format:vn,colorSpace:ys,depthBuffer:!1},r=Nf(t,e,n);if(this._pingPongRenderTarget===null||this._pingPongRenderTarget.width!==t||this._pingPongRenderTarget.height!==e){this._pingPongRenderTarget!==null&&this._dispose(),this._pingPongRenderTarget=Nf(t,e,n);let{_lodMax:s}=this;({lodMeshes:this._lodMeshes,sizeLods:this._sizeLods}=Wb(s)),this._blurMaterial=Xb(s,t,e),this._ggxMaterial=jb(s,t,e)}return r}_compileMaterial(t){let e=new Wt(new ae,t);this._renderer.compile(e,io)}_sceneToCubeUV(t,e,n,r,s){let l=new Je(90,1,e,n),c=[1,-1,1,1,1,1],h=[1,1,1,-1,-1,-1],d=this._renderer,u=d.autoClear,f=d.toneMapping;d.getClearColor(Of),d.toneMapping=Dn,d.autoClear=!1,d.state.buffers.depth.getReversed()&&(d.setRenderTarget(r),d.clearDepth(),d.setRenderTarget(null)),this._backgroundBox===null&&(this._backgroundBox=new Wt(new kr,new ke({name:"PMREM.Background",side:Ke,depthWrite:!1,depthTest:!1})));let _=this._backgroundBox,g=_.material,m=!1,M=t.background;M?M.isColor&&(g.color.copy(M),t.background=null,m=!0):(g.color.copy(Of),m=!0);for(let S=0;S<6;S++){let b=S%3;b===0?(l.up.set(0,c[S],0),l.position.set(s.x,s.y,s.z),l.lookAt(s.x+h[S],s.y,s.z)):b===1?(l.up.set(0,0,c[S]),l.position.set(s.x,s.y,s.z),l.lookAt(s.x,s.y+h[S],s.z)):(l.up.set(0,c[S],0),l.position.set(s.x,s.y,s.z),l.lookAt(s.x,s.y,s.z+h[S]));let E=this._cubeSize;$r(r,b*E,S>2?E:0,E,E),d.setRenderTarget(r),m&&d.render(_,l),d.render(t,l)}d.toneMapping=f,d.autoClear=u,t.background=M}_textureToCubeUV(t,e){let n=this._renderer,r=t.mapping===Ii||t.mapping===Ki;r?(this._cubemapMaterial===null&&(this._cubemapMaterial=Bf()),this._cubemapMaterial.uniforms.flipEnvMap.value=t.isRenderTargetTexture===!1?-1:1):this._equirectMaterial===null&&(this._equirectMaterial=Uf());let s=r?this._cubemapMaterial:this._equirectMaterial,o=this._lodMeshes[0];o.material=s;let a=s.uniforms;a.envMap.value=t;let l=this._cubeSize;$r(e,0,0,3*l,2*l),n.setRenderTarget(e),n.render(o,io)}_applyPMREM(t){let e=this._renderer,n=e.autoClear;e.autoClear=!1;let r=this._lodMeshes.length;for(let s=1;s<r;s++)this._applyGGXFilter(t,s-1,s);e.autoClear=n}_applyGGXFilter(t,e,n){let r=this._renderer,s=this._pingPongRenderTarget,o=this._ggxMaterial,a=this._lodMeshes[n];a.material=o;let l=o.uniforms,c=n/(this._lodMeshes.length-1),h=e/(this._lodMeshes.length-1),d=Math.sqrt(c*c-h*h),u=c*1.25,f=d*u,{_lodMax:p}=this,_=this._sizeLods[n],g=3*_*(n>p-Jr?n-p+Jr:0),m=4*(this._cubeSize-_);l.envMap.value=t.texture,l.roughness.value=f,l.mipInt.value=p-e,$r(s,g,m,3*_,2*_),r.setRenderTarget(s),r.render(a,io),l.envMap.value=s.texture,l.roughness.value=0,l.mipInt.value=p-n,$r(t,g,m,3*_,2*_),r.setRenderTarget(t),r.render(a,io)}_blur(t,e,n,r){let s=this._pingPongRenderTarget,o=Math.min(r,Math.PI)/Math.SQRT2;this._blurPass(t,s,e,n,o),this._blurPass(s,t,n,n,o)}_blurPass(t,e,n,r,s){let o=this._renderer,a=this._blurMaterial,l=this._lodMeshes[r];l.material=a;let c=a.uniforms;c.envMap.value=t.texture,c.sigma.value=s,c.mipInt.value=this._lodMax-n;let h=this._sizeLods[r],d=3*h*(r>this._lodMax-Jr?r-this._lodMax+Jr:0),u=4*(this._cubeSize-h);$r(e,d,u,3*h,2*h),o.setRenderTarget(e),o.render(l,io)}};function Wb(i){let t=[],e=[],n=i,r=i-Jr+1+Hb;for(let s=0;s<r;s++){let o=Math.pow(2,n);t.push(o);let a=1/(o-2),l=-a,c=1+a,h=[l,l,c,l,c,c,l,l,c,c,l,c],d=6,u=6,f=3,p=new Float32Array(f*u*d),_=new Float32Array(f*u*d);for(let m=0;m<d;m++){let M=m%3*2/3-1,S=m>2?0:-1,b=[M,S,0,M+2/3,S,0,M+2/3,S+1,0,M,S,0,M+2/3,S+1,0,M,S+1,0];p.set(b,f*u*m);for(let E=0;E<u;E++){let T=h[E*2]*2-1,C=h[E*2+1]*2-1;m===0?ir.set(1,C,T):m===1?ir.set(-T,1,-C):m===2?ir.set(-T,C,1):m===3?ir.set(-1,C,-T):m===4?ir.set(-T,-1,C):ir.set(T,C,-1),ir.toArray(_,(m*u+E)*f)}}let g=new ae;g.setAttribute("position",new oe(p,f)),g.setAttribute("outputDirection",new oe(_,f)),e.push(new Wt(g,null)),n>Jr&&n--}return{lodMeshes:e,sizeLods:t}}function Nf(i,t,e){let n=new rn(i,t,e);return n.texture.mapping=Ys,n.texture.name="PMREM.cubeUv",n.scissorTest=!0,n}function $r(i,t,e,n,r){i.viewport.set(t,e,n,r),i.scissor.set(t,e,n,r)}function jb(i,t,e){return new xe({name:"PMREMGGXConvolution",defines:{GGX_SAMPLES:Vb,CUBEUV_TEXEL_WIDTH:1/t,CUBEUV_TEXEL_HEIGHT:1/e,CUBEUV_MAX_MIP:`${i}.0`},uniforms:{envMap:{value:null},roughness:{value:0},mipInt:{value:0}},vertexShader:Dl(),fragmentShader:`

			precision highp float;
			precision highp int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;
			uniform float roughness;
			uniform float mipInt;

			#define ENVMAP_TYPE_CUBE_UV
			#include <cube_uv_reflection_fragment>

			#define PI 3.14159265359

			// Van der Corput radical inverse
			float radicalInverse_VdC(uint bits) {
				bits = (bits << 16u) | (bits >> 16u);
				bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
				bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
				bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
				bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
				return float(bits) * 2.3283064365386963e-10; // / 0x100000000
			}

			// Hammersley sequence
			vec2 hammersley(uint i, uint N) {
				return vec2(float(i) / float(N), radicalInverse_VdC(i));
			}

			// GGX VNDF importance sampling (Eric Heitz 2018)
			// "Sampling the GGX Distribution of Visible Normals"
			// https://jcgt.org/published/0007/04/01/
			vec3 importanceSampleGGX_VNDF(vec2 Xi, vec3 V, float roughness) {
				float alpha = roughness * roughness;

				// Section 4.1: Orthonormal basis
				vec3 T1 = vec3(1.0, 0.0, 0.0);
				vec3 T2 = cross(V, T1);

				// Section 4.2: Parameterization of projected area
				float r = sqrt(Xi.x);
				float phi = 2.0 * PI * Xi.y;
				float t1 = r * cos(phi);
				float t2 = r * sin(phi);
				float s = 0.5 * (1.0 + V.z);
				t2 = (1.0 - s) * sqrt(1.0 - t1 * t1) + s * t2;

				// Section 4.3: Reprojection onto hemisphere
				vec3 Nh = t1 * T1 + t2 * T2 + sqrt(max(0.0, 1.0 - t1 * t1 - t2 * t2)) * V;

				// Section 3.4: Transform back to ellipsoid configuration
				return normalize(vec3(alpha * Nh.x, alpha * Nh.y, max(0.0, Nh.z)));
			}

			void main() {
				vec3 N = normalize(vOutputDirection);
				vec3 V = N; // Assume view direction equals normal for pre-filtering

				vec3 prefilteredColor = vec3(0.0);
				float totalWeight = 0.0;

				// For very low roughness, just sample the environment directly
				if (roughness < 0.001) {
					gl_FragColor = vec4(bilinearCubeUV(envMap, N, mipInt), 1.0);
					return;
				}

				// Tangent space basis for VNDF sampling
				vec3 up = abs(N.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
				vec3 tangent = normalize(cross(up, N));
				vec3 bitangent = cross(N, tangent);

				for(uint i = 0u; i < uint(GGX_SAMPLES); i++) {
					vec2 Xi = hammersley(i, uint(GGX_SAMPLES));

					// For PMREM, V = N, so in tangent space V is always (0, 0, 1)
					vec3 H_tangent = importanceSampleGGX_VNDF(Xi, vec3(0.0, 0.0, 1.0), roughness);

					// Transform H back to world space
					vec3 H = normalize(tangent * H_tangent.x + bitangent * H_tangent.y + N * H_tangent.z);
					vec3 L = normalize(2.0 * dot(V, H) * H - V);

					float NdotL = max(dot(N, L), 0.0);

					if(NdotL > 0.0) {
						// Sample environment at fixed mip level
						// VNDF importance sampling handles the distribution filtering
						vec3 sampleColor = bilinearCubeUV(envMap, L, mipInt);

						// Weight by NdotL for the split-sum approximation
						// VNDF PDF naturally accounts for the visible microfacet distribution
						prefilteredColor += sampleColor * NdotL;
						totalWeight += NdotL;
					}
				}

				if (totalWeight > 0.0) {
					prefilteredColor = prefilteredColor / totalWeight;
				}

				gl_FragColor = vec4(prefilteredColor, 1.0);
			}
		`,blending:jn,depthTest:!1,depthWrite:!1})}function Xb(i,t,e){return new xe({name:"SphericalGaussianBlur",defines:{SAMPLES:zb,CUBEUV_TEXEL_WIDTH:1/t,CUBEUV_TEXEL_HEIGHT:1/e,CUBEUV_MAX_MIP:`${i}.0`},uniforms:{envMap:{value:null},sigma:{value:0},mipInt:{value:0}},vertexShader:Dl(),fragmentShader:`

			precision highp float;
			precision highp int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;
			uniform float sigma;
			uniform float mipInt;

			#define ENVMAP_TYPE_CUBE_UV
			#include <cube_uv_reflection_fragment>

			#define PI 3.14159265359
			#define GOLDEN_ANGLE 2.39996322973

			void main() {

				if ( sigma == 0.0 ) {

					gl_FragColor = vec4( bilinearCubeUV( envMap, vOutputDirection, mipInt ), 1.0 );
					return;

				}

				vec3 outputDirection = normalize( vOutputDirection );

				vec3 up = abs( outputDirection.z ) < 0.999 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
				vec3 tangent = normalize( cross( up, outputDirection ) );
				vec3 bitangent = cross( outputDirection, tangent );

				// Truncate the kernel at three standard deviations or at the antipode.
				float thetaMax = min( 3.0 * sigma, PI );
				float truncation = 1.0 - exp( - 0.5 * thetaMax * thetaMax / ( sigma * sigma ) );

				vec3 accumColor = vec3( 0.0 );
				float accumWeight = 0.0;

				for ( int i = 0; i < SAMPLES; i ++ ) {

					// Stratified inverse-CDF sampling of the Gaussian, placed on a golden-angle spiral.
					float stratum = ( float( i ) + 0.5 ) / float( SAMPLES );
					float theta = sigma * sqrt( - 2.0 * log( 1.0 - stratum * truncation ) );
					float phi = float( i ) * GOLDEN_ANGLE;

					vec3 offset = cos( phi ) * tangent + sin( phi ) * bitangent;
					vec3 sampleDirection = cos( theta ) * outputDirection + sin( theta ) * offset;

					// Correct the planar sample density to solid angle.
					float weight = sin( theta ) / theta;

					accumColor += weight * bilinearCubeUV( envMap, sampleDirection, mipInt );
					accumWeight += weight;

				}

				gl_FragColor = vec4( accumColor / accumWeight, 1.0 );

			}
		`,blending:jn,depthTest:!1,depthWrite:!1})}function Uf(){return new xe({name:"EquirectangularToCubeUV",uniforms:{envMap:{value:null}},vertexShader:Dl(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;

			#include <common>

			void main() {

				vec3 outputDirection = normalize( vOutputDirection );
				vec2 uv = equirectUv( outputDirection );

				gl_FragColor = vec4( texture2D ( envMap, uv ).rgb, 1.0 );

			}
		`,blending:jn,depthTest:!1,depthWrite:!1})}function Bf(){return new xe({name:"CubemapToCubeUV",uniforms:{envMap:{value:null},flipEnvMap:{value:-1}},vertexShader:Dl(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			uniform float flipEnvMap;

			varying vec3 vOutputDirection;

			uniform samplerCube envMap;

			void main() {

				gl_FragColor = textureCube( envMap, vec3( flipEnvMap * vOutputDirection.x, vOutputDirection.yz ) );

			}
		`,blending:jn,depthTest:!1,depthWrite:!1})}function Dl(){return`

		precision mediump float;
		precision mediump int;

		attribute vec3 outputDirection;

		varying vec3 vOutputDirection;

		void main() {

			vOutputDirection = outputDirection;
			gl_Position = vec4( position, 1.0 );

		}
	`}var Il=class extends rn{constructor(t=1,e={}){super(t,t,e),this.isWebGLCubeRenderTarget=!0;let n={width:t,height:t,depth:1},r=[n,n,n,n,n,n];this.texture=new Cs(r),this._setTextureOptions(e),this.texture.isRenderTargetTexture=!0}fromEquirectangularTexture(t,e){this.texture.type=e.type,this.texture.colorSpace=e.colorSpace,this.texture.generateMipmaps=e.generateMipmaps,this.texture.minFilter=e.minFilter,this.texture.magFilter=e.magFilter;let n={uniforms:{tEquirect:{value:null}},vertexShader:`

				varying vec3 vWorldDirection;

				vec3 transformDirection( in vec3 dir, in mat4 matrix ) {

					return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );

				}

				void main() {

					vWorldDirection = transformDirection( position, modelMatrix );

					#include <begin_vertex>
					#include <project_vertex>

				}
			`,fragmentShader:`

				uniform sampler2D tEquirect;

				varying vec3 vWorldDirection;

				#include <common>

				void main() {

					vec3 direction = normalize( vWorldDirection );

					vec2 sampleUV = equirectUv( direction );

					gl_FragColor = texture2D( tEquirect, sampleUV );

				}
			`},r=new kr(5,5,5),s=new xe({name:"CubemapFromEquirect",uniforms:nr(n.uniforms),vertexShader:n.vertexShader,fragmentShader:n.fragmentShader,side:Ke,blending:jn});s.uniforms.tEquirect.value=e;let o=new Wt(r,s),a=e.minFilter;return e.minFilter===yn&&(e.minFilter=ye),new Na(1,10,this).update(t,o),e.minFilter=a,o.geometry.dispose(),o.material.dispose(),this}clear(t,e=!0,n=!0,r=!0){let s=t.getRenderTarget();for(let o=0;o<6;o++)t.setRenderTarget(this,o),t.clear(e,n,r);t.setRenderTarget(s)}};function qb(i){let t=new WeakMap,e=new WeakMap,n=null;function r(u,f=!1){return u==null?null:f?o(u):s(u)}function s(u){if(u&&u.isTexture){let f=u.mapping;if(f===za||f===Va)if(t.has(u)){let p=t.get(u).texture;return a(p,u.mapping)}else{let p=u.image;if(p&&p.height>0){let _=new Il(p.height);return _.fromEquirectangularTexture(i,u),t.set(u,_),u.addEventListener("dispose",c),a(_.texture,u.mapping)}else return null}}return u}function o(u){if(u&&u.isTexture){let f=u.mapping,p=f===za||f===Va,_=f===Ii||f===Ki;if(p||_){let g=e.get(u),m=g!==void 0?g.texture.pmremVersion:0;if(u.isRenderTargetTexture&&u.pmremVersion!==m)return n===null&&(n=new Pl(i)),g=p?n.fromEquirectangular(u,g):n.fromCubemap(u,g),g.texture.pmremVersion=u.pmremVersion,e.set(u,g),g.texture;if(g!==void 0)return g.texture;{let M=u.image;return p&&M&&M.height>0||_&&M&&l(M)?(n===null&&(n=new Pl(i)),g=p?n.fromEquirectangular(u):n.fromCubemap(u),g.texture.pmremVersion=u.pmremVersion,e.set(u,g),u.addEventListener("dispose",h),g.texture):null}}}return u}function a(u,f){return f===za?u.mapping=Ii:f===Va&&(u.mapping=Ki),u}function l(u){let f=0,p=6;for(let _=0;_<p;_++)u[_]!==void 0&&f++;return f===p}function c(u){let f=u.target;f.removeEventListener("dispose",c);let p=t.get(f);p!==void 0&&(t.delete(f),p.dispose())}function h(u){let f=u.target;f.removeEventListener("dispose",h);let p=e.get(f);p!==void 0&&(e.delete(f),p.dispose())}function d(){t=new WeakMap,e=new WeakMap,n!==null&&(n.dispose(),n=null)}return{get:r,dispose:d}}function Yb(i){let t={};function e(n){if(t[n]!==void 0)return t[n];let r=i.getExtension(n);return t[n]=r,r}return{has:function(n){return e(n)!==null},init:function(){e("EXT_color_buffer_float"),e("WEBGL_clip_cull_distance"),e("OES_texture_float_linear"),e("EXT_color_buffer_half_float"),e("WEBGL_multisampled_render_to_texture"),e("WEBGL_render_shared_exponent")},get:function(n){let r=e(n);return r===null&&Xi("WebGLRenderer: "+n+" extension not supported."),r}}}function Zb(i,t,e,n){let r={},s=new WeakMap;function o(d){let u=d.target;u.index!==null&&t.remove(u.index);for(let p in u.attributes)t.remove(u.attributes[p]);u.removeEventListener("dispose",o),delete r[u.id];let f=s.get(u);f&&(t.remove(f),s.delete(u)),n.releaseStatesOfGeometry(u),u.isInstancedBufferGeometry===!0&&delete u._maxInstanceCount,e.memory.geometries--}function a(d,u){return r[u.id]===!0||(u.addEventListener("dispose",o),r[u.id]=!0,e.memory.geometries++),u}function l(d){let u=d.attributes;for(let f in u)t.update(u[f],i.ARRAY_BUFFER)}function c(d){let u=[],f=d.index,p=d.attributes.position,_=0;if(p===void 0)return;if(f!==null){let M=f.array;_=f.version;for(let S=0,b=M.length;S<b;S+=3){let E=M[S+0],T=M[S+1],C=M[S+2];u.push(E,T,T,C,C,E)}}else{let M=p.array;_=p.version;for(let S=0,b=M.length/3-1;S<b;S+=3){let E=S+0,T=S+1,C=S+2;u.push(E,T,T,C,C,E)}}let g=new(p.count>=65535?As:qi)(u,1);g.version=_;let m=s.get(d);m&&t.remove(m),s.set(d,g)}function h(d){let u=s.get(d);if(u){let f=d.index;f!==null&&u.version<f.version&&c(d)}else c(d);return s.get(d)}return{get:a,update:l,getWireframeAttribute:h}}function $b(i,t,e){let n;function r(d){n=d}let s,o;function a(d){s=d.type,o=d.bytesPerElement}function l(d,u){i.drawElements(n,u,s,d*o),e.update(u,n,1)}function c(d,u,f){f!==0&&(i.drawElementsInstanced(n,u,s,d*o,f),e.update(u,n,f))}function h(d,u,f){if(f===0)return;t.get("WEBGL_multi_draw").multiDrawElementsWEBGL(n,u,0,s,d,0,f);let _=0;for(let g=0;g<f;g++)_+=u[g];e.update(_,n,1)}this.setMode=r,this.setIndex=a,this.render=l,this.renderInstances=c,this.renderMultiDraw=h}function Jb(i){let t={geometries:0,textures:0},e={frame:0,calls:0,triangles:0,points:0,lines:0};function n(s,o,a){switch(e.calls++,o){case i.TRIANGLES:e.triangles+=a*(s/3);break;case i.LINES:e.lines+=a*(s/2);break;case i.LINE_STRIP:e.lines+=a*(s-1);break;case i.LINE_LOOP:e.lines+=a*s;break;case i.POINTS:e.points+=a*s;break;default:It("WebGLInfo: Unknown draw mode:",o);break}}function r(){e.calls=0,e.triangles=0,e.points=0,e.lines=0}return{memory:t,render:e,programs:null,autoReset:!0,reset:r,update:n}}function Kb(i,t,e){let n=new WeakMap,r=new ie;function s(o,a,l){let c=o.morphTargetInfluences,h=a.morphAttributes.position||a.morphAttributes.normal||a.morphAttributes.color,d=h!==void 0?h.length:0,u=n.get(a);if(u===void 0||u.count!==d){let A=function(){C.dispose(),n.delete(a),a.removeEventListener("dispose",A)};u!==void 0&&u.texture.dispose();let f=a.morphAttributes.position!==void 0,p=a.morphAttributes.normal!==void 0,_=a.morphAttributes.color!==void 0,g=a.morphAttributes.position||[],m=a.morphAttributes.normal||[],M=a.morphAttributes.color||[],S=0;f===!0&&(S=1),p===!0&&(S=2),_===!0&&(S=3);let b=a.attributes.position.count*S,E=1;b>t.maxTextureSize&&(E=Math.ceil(b/t.maxTextureSize),b=t.maxTextureSize);let T=new Float32Array(b*E*4*d),C=new Es(T,b,E,d);C.type=On,C.needsUpdate=!0;let y=S*4;for(let P=0;P<d;P++){let F=g[P],N=m[P],z=M[P],D=b*E*4*P;for(let B=0;B<F.count;B++){let W=B*y;f===!0&&(r.fromBufferAttribute(F,B),T[D+W+0]=r.x,T[D+W+1]=r.y,T[D+W+2]=r.z,T[D+W+3]=0),p===!0&&(r.fromBufferAttribute(N,B),T[D+W+4]=r.x,T[D+W+5]=r.y,T[D+W+6]=r.z,T[D+W+7]=0),_===!0&&(r.fromBufferAttribute(z,B),T[D+W+8]=r.x,T[D+W+9]=r.y,T[D+W+10]=r.z,T[D+W+11]=z.itemSize===4?r.w:1)}}u={count:d,texture:C,size:new xt(b,E)},n.set(a,u),a.addEventListener("dispose",A)}if(o.isInstancedMesh===!0&&o.morphTexture!==null)l.getUniforms().setValue(i,"morphTexture",o.morphTexture,e);else{let f=0;for(let _=0;_<c.length;_++)f+=c[_];let p=a.morphTargetsRelative?1:1-f;l.getUniforms().setValue(i,"morphTargetBaseInfluence",p),l.getUniforms().setValue(i,"morphTargetInfluences",c)}l.getUniforms().setValue(i,"morphTargetsTexture",u.texture,e),l.getUniforms().setValue(i,"morphTargetsTextureSize",u.size)}return{update:s}}function Qb(i,t,e,n,r){let s=new WeakMap;function o(c){let h=r.render.frame,d=c.geometry,u=t.get(c,d);if(s.get(u)!==h&&(t.update(u),s.set(u,h)),c.isInstancedMesh&&(c.hasEventListener("dispose",l)===!1&&c.addEventListener("dispose",l),s.get(c)!==h&&(e.update(c.instanceMatrix,i.ARRAY_BUFFER),c.instanceColor!==null&&e.update(c.instanceColor,i.ARRAY_BUFFER),s.set(c,h))),c.isSkinnedMesh){let f=c.skeleton;s.get(f)!==h&&(f.update(),s.set(f,h))}return u}function a(){s=new WeakMap}function l(c){let h=c.target;h.removeEventListener("dispose",l),n.releaseStatesOfObject(h),e.remove(h.instanceMatrix),h.instanceColor!==null&&e.remove(h.instanceColor)}return{update:o,dispose:a}}var ty={[mh]:"LINEAR_TONE_MAPPING",[gh]:"REINHARD_TONE_MAPPING",[_h]:"CINEON_TONE_MAPPING",[xh]:"ACES_FILMIC_TONE_MAPPING",[yh]:"AGX_TONE_MAPPING",[vh]:"NEUTRAL_TONE_MAPPING",[bh]:"CUSTOM_TONE_MAPPING"};function ey(i,t,e,n,r,s){let o=new rn(t,e,{type:i,depthBuffer:r,stencilBuffer:s,samples:n?4:0,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,resolveDepthBuffer:!1,resolveStencilBuffer:!1}),a=null,l=null,c=new ae;c.setAttribute("position",new pe([-1,3,0,-1,-1,0,3,-1,0],3)),c.setAttribute("uv",new pe([0,2,0,0,2,0],2));let h=new Sa({uniforms:{tDiffuse:{value:null}},vertexShader:`
			precision highp float;

			uniform mat4 modelViewMatrix;
			uniform mat4 projectionMatrix;

			attribute vec3 position;
			attribute vec2 uv;

			varying vec2 vUv;

			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
			}`,fragmentShader:`
			precision highp float;

			uniform sampler2D tDiffuse;

			varying vec2 vUv;

			#include <tonemapping_pars_fragment>
			#include <colorspace_pars_fragment>

			void main() {
				gl_FragColor = texture2D( tDiffuse, vUv );

				#ifdef LINEAR_TONE_MAPPING
					gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );
				#elif defined( REINHARD_TONE_MAPPING )
					gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );
				#elif defined( CINEON_TONE_MAPPING )
					gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );
				#elif defined( ACES_FILMIC_TONE_MAPPING )
					gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );
				#elif defined( AGX_TONE_MAPPING )
					gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );
				#elif defined( NEUTRAL_TONE_MAPPING )
					gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );
				#elif defined( CUSTOM_TONE_MAPPING )
					gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );
				#endif

				#ifdef SRGB_TRANSFER
					gl_FragColor = sRGBTransferOETF( gl_FragColor );
				#endif
			}`,depthTest:!1,depthWrite:!1}),d=new Wt(c,h),u=new $i(-1,1,1,-1,0,1),f=null,p=null,_=!1,g,m=null,M=[],S=!1;this.setSize=function(b,E){o.setSize(b,E),a!==null&&a.setSize(b,E),l!==null&&l.setSize(b,E);for(let T=0;T<M.length;T++){let C=M[T];C.setSize&&C.setSize(b,E)}},this.setEffects=function(b){M=b,S=M.length>0&&M[0].isRenderPass===!0;let E=o.width,T=o.height;M.length>0&&a===null&&(a=new rn(E,T,{type:Nn,depthBuffer:!1,stencilBuffer:!1}),l=new rn(E,T,{type:Nn,depthBuffer:!1,stencilBuffer:!1}));for(let C=0;C<M.length;C++){let y=M[C];y.setSize&&y.setSize(E,T)}},this.begin=function(b,E){if(_||b.toneMapping===Dn&&M.length===0)return!1;if(m=E,E!==null){let T=E.width,C=E.height;(o.width!==T||o.height!==C)&&this.setSize(T,C)}return S===!1&&b.setRenderTarget(o),g=b.toneMapping,b.toneMapping=Dn,!0},this.hasRenderPass=function(){return S},this.end=function(b,E){b.toneMapping=g,_=!0;let T=o,C=a;for(let y=0;y<M.length;y++){let A=M[y];A.enabled!==!1&&(A.render(b,C,T,E),A.needsSwap!==!1&&(T=C,C=C===a?l:a))}if(f!==b.outputColorSpace||p!==b.toneMapping){f=b.outputColorSpace,p=b.toneMapping,h.defines={},Xt.getTransfer(f)===te&&(h.defines.SRGB_TRANSFER="");let y=ty[p];y&&(h.defines[y]=""),h.needsUpdate=!0}h.uniforms.tDiffuse.value=T.texture,b.setRenderTarget(m),b.render(d,u),m=null,_=!1},this.isCompositing=function(){return _},this.dispose=function(){o.dispose(),a!==null&&a.dispose(),l!==null&&l.dispose(),c.dispose(),h.dispose()}}var rp=new qe,qh=new Ti(1,1),sp=new Es,op=new fa,ap=new Cs,kf=[],Hf=[],zf=new Float32Array(16),Vf=new Float32Array(9),Gf=new Float32Array(4);function Qr(i,t,e){let n=i[0];if(n<=0||n>0)return i;let r=t*e,s=kf[r];if(s===void 0&&(s=new Float32Array(r),kf[r]=s),t!==0){n.toArray(s,0);for(let o=1,a=0;o!==t;++o)a+=e,i[o].toArray(s,a)}return s}function Fe(i,t){if(i.length!==t.length)return!1;for(let e=0,n=i.length;e<n;e++)if(i[e]!==t[e])return!1;return!0}function Oe(i,t){for(let e=0,n=t.length;e<n;e++)i[e]=t[e]}function Fl(i,t){let e=Hf[t];e===void 0&&(e=new Int32Array(t),Hf[t]=e);for(let n=0;n!==t;++n)e[n]=i.allocateTextureUnit();return e}function ny(i,t){let e=this.cache;e[0]!==t&&(i.uniform1f(this.addr,t),e[0]=t)}function iy(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y)&&(i.uniform2f(this.addr,t.x,t.y),e[0]=t.x,e[1]=t.y);else{if(Fe(e,t))return;i.uniform2fv(this.addr,t),Oe(e,t)}}function ry(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z)&&(i.uniform3f(this.addr,t.x,t.y,t.z),e[0]=t.x,e[1]=t.y,e[2]=t.z);else if(t.r!==void 0)(e[0]!==t.r||e[1]!==t.g||e[2]!==t.b)&&(i.uniform3f(this.addr,t.r,t.g,t.b),e[0]=t.r,e[1]=t.g,e[2]=t.b);else{if(Fe(e,t))return;i.uniform3fv(this.addr,t),Oe(e,t)}}function sy(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z||e[3]!==t.w)&&(i.uniform4f(this.addr,t.x,t.y,t.z,t.w),e[0]=t.x,e[1]=t.y,e[2]=t.z,e[3]=t.w);else{if(Fe(e,t))return;i.uniform4fv(this.addr,t),Oe(e,t)}}function oy(i,t){let e=this.cache,n=t.elements;if(n===void 0){if(Fe(e,t))return;i.uniformMatrix2fv(this.addr,!1,t),Oe(e,t)}else{if(Fe(e,n))return;Gf.set(n),i.uniformMatrix2fv(this.addr,!1,Gf),Oe(e,n)}}function ay(i,t){let e=this.cache,n=t.elements;if(n===void 0){if(Fe(e,t))return;i.uniformMatrix3fv(this.addr,!1,t),Oe(e,t)}else{if(Fe(e,n))return;Vf.set(n),i.uniformMatrix3fv(this.addr,!1,Vf),Oe(e,n)}}function ly(i,t){let e=this.cache,n=t.elements;if(n===void 0){if(Fe(e,t))return;i.uniformMatrix4fv(this.addr,!1,t),Oe(e,t)}else{if(Fe(e,n))return;zf.set(n),i.uniformMatrix4fv(this.addr,!1,zf),Oe(e,n)}}function cy(i,t){let e=this.cache;e[0]!==t&&(i.uniform1i(this.addr,t),e[0]=t)}function hy(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y)&&(i.uniform2i(this.addr,t.x,t.y),e[0]=t.x,e[1]=t.y);else{if(Fe(e,t))return;i.uniform2iv(this.addr,t),Oe(e,t)}}function uy(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z)&&(i.uniform3i(this.addr,t.x,t.y,t.z),e[0]=t.x,e[1]=t.y,e[2]=t.z);else{if(Fe(e,t))return;i.uniform3iv(this.addr,t),Oe(e,t)}}function dy(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z||e[3]!==t.w)&&(i.uniform4i(this.addr,t.x,t.y,t.z,t.w),e[0]=t.x,e[1]=t.y,e[2]=t.z,e[3]=t.w);else{if(Fe(e,t))return;i.uniform4iv(this.addr,t),Oe(e,t)}}function fy(i,t){let e=this.cache;e[0]!==t&&(i.uniform1ui(this.addr,t),e[0]=t)}function py(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y)&&(i.uniform2ui(this.addr,t.x,t.y),e[0]=t.x,e[1]=t.y);else{if(Fe(e,t))return;i.uniform2uiv(this.addr,t),Oe(e,t)}}function my(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z)&&(i.uniform3ui(this.addr,t.x,t.y,t.z),e[0]=t.x,e[1]=t.y,e[2]=t.z);else{if(Fe(e,t))return;i.uniform3uiv(this.addr,t),Oe(e,t)}}function gy(i,t){let e=this.cache;if(t.x!==void 0)(e[0]!==t.x||e[1]!==t.y||e[2]!==t.z||e[3]!==t.w)&&(i.uniform4ui(this.addr,t.x,t.y,t.z,t.w),e[0]=t.x,e[1]=t.y,e[2]=t.z,e[3]=t.w);else{if(Fe(e,t))return;i.uniform4uiv(this.addr,t),Oe(e,t)}}function _y(i,t,e){let n=this.cache,r=e.allocateTextureUnit();n[0]!==r&&(i.uniform1i(this.addr,r),n[0]=r);let s;this.type===i.SAMPLER_2D_SHADOW?(qh.compareFunction=e.isReversedDepthBuffer()?Al:wl,s=qh):s=rp,e.setTexture2D(t||s,r)}function xy(i,t,e){let n=this.cache,r=e.allocateTextureUnit();n[0]!==r&&(i.uniform1i(this.addr,r),n[0]=r),e.setTexture3D(t||op,r)}function by(i,t,e){let n=this.cache,r=e.allocateTextureUnit();n[0]!==r&&(i.uniform1i(this.addr,r),n[0]=r),e.setTextureCube(t||ap,r)}function yy(i,t,e){let n=this.cache,r=e.allocateTextureUnit();n[0]!==r&&(i.uniform1i(this.addr,r),n[0]=r),e.setTexture2DArray(t||sp,r)}function vy(i){switch(i){case 5126:return ny;case 35664:return iy;case 35665:return ry;case 35666:return sy;case 35674:return oy;case 35675:return ay;case 35676:return ly;case 5124:case 35670:return cy;case 35667:case 35671:return hy;case 35668:case 35672:return uy;case 35669:case 35673:return dy;case 5125:return fy;case 36294:return py;case 36295:return my;case 36296:return gy;case 35678:case 36198:case 36298:case 36306:case 35682:return _y;case 35679:case 36299:case 36307:return xy;case 35680:case 36300:case 36308:case 36293:return by;case 36289:case 36303:case 36311:case 36292:return yy}}function My(i,t){i.uniform1fv(this.addr,t)}function Sy(i,t){let e=Qr(t,this.size,2);i.uniform2fv(this.addr,e)}function Ey(i,t){let e=Qr(t,this.size,3);i.uniform3fv(this.addr,e)}function Ty(i,t){let e=Qr(t,this.size,4);i.uniform4fv(this.addr,e)}function wy(i,t){let e=Qr(t,this.size,4);i.uniformMatrix2fv(this.addr,!1,e)}function Ay(i,t){let e=Qr(t,this.size,9);i.uniformMatrix3fv(this.addr,!1,e)}function Ry(i,t){let e=Qr(t,this.size,16);i.uniformMatrix4fv(this.addr,!1,e)}function Cy(i,t){i.uniform1iv(this.addr,t)}function Py(i,t){i.uniform2iv(this.addr,t)}function Iy(i,t){i.uniform3iv(this.addr,t)}function Ly(i,t){i.uniform4iv(this.addr,t)}function Dy(i,t){i.uniform1uiv(this.addr,t)}function Fy(i,t){i.uniform2uiv(this.addr,t)}function Oy(i,t){i.uniform3uiv(this.addr,t)}function Ny(i,t){i.uniform4uiv(this.addr,t)}function Uy(i,t,e){let n=this.cache,r=t.length,s=Fl(e,r);Fe(n,s)||(i.uniform1iv(this.addr,s),Oe(n,s));let o;this.type===i.SAMPLER_2D_SHADOW?o=qh:o=rp;for(let a=0;a!==r;++a)e.setTexture2D(t[a]||o,s[a])}function By(i,t,e){let n=this.cache,r=t.length,s=Fl(e,r);Fe(n,s)||(i.uniform1iv(this.addr,s),Oe(n,s));for(let o=0;o!==r;++o)e.setTexture3D(t[o]||op,s[o])}function ky(i,t,e){let n=this.cache,r=t.length,s=Fl(e,r);Fe(n,s)||(i.uniform1iv(this.addr,s),Oe(n,s));for(let o=0;o!==r;++o)e.setTextureCube(t[o]||ap,s[o])}function Hy(i,t,e){let n=this.cache,r=t.length,s=Fl(e,r);Fe(n,s)||(i.uniform1iv(this.addr,s),Oe(n,s));for(let o=0;o!==r;++o)e.setTexture2DArray(t[o]||sp,s[o])}function zy(i){switch(i){case 5126:return My;case 35664:return Sy;case 35665:return Ey;case 35666:return Ty;case 35674:return wy;case 35675:return Ay;case 35676:return Ry;case 5124:case 35670:return Cy;case 35667:case 35671:return Py;case 35668:case 35672:return Iy;case 35669:case 35673:return Ly;case 5125:return Dy;case 36294:return Fy;case 36295:return Oy;case 36296:return Ny;case 35678:case 36198:case 36298:case 36306:case 35682:return Uy;case 35679:case 36299:case 36307:return By;case 35680:case 36300:case 36308:case 36293:return ky;case 36289:case 36303:case 36311:case 36292:return Hy}}var Yh=class{constructor(t,e,n){this.id=t,this.addr=n,this.cache=[],this.type=e.type,this.setValue=vy(e.type)}},Zh=class{constructor(t,e,n){this.id=t,this.addr=n,this.cache=[],this.type=e.type,this.size=e.size,this.setValue=zy(e.type)}},$h=class{constructor(t){this.id=t,this.seq=[],this.map={}}setValue(t,e,n){let r=this.seq;for(let s=0,o=r.length;s!==o;++s){let a=r[s];a.setValue(t,e[a.id],n)}}},jh=/(\w+)(\])?(\[|\.)?/g;function Wf(i,t){i.seq.push(t),i.map[t.id]=t}function Vy(i,t,e){let n=i.name,r=n.length;for(jh.lastIndex=0;;){let s=jh.exec(n),o=jh.lastIndex,a=s[1],l=s[2]==="]",c=s[3];if(l&&(a=a|0),c===void 0||c==="["&&o+2===r){Wf(e,c===void 0?new Yh(a,i,t):new Zh(a,i,t));break}else{let d=e.map[a];d===void 0&&(d=new $h(a),Wf(e,d)),e=d}}}var Kr=class{constructor(t,e){this.seq=[],this.map={};let n=t.getProgramParameter(e,t.ACTIVE_UNIFORMS);for(let o=0;o<n;++o){let a=t.getActiveUniform(e,o),l=t.getUniformLocation(e,a.name);Vy(a,l,this)}let r=[],s=[];for(let o of this.seq)o.type===t.SAMPLER_2D_SHADOW||o.type===t.SAMPLER_CUBE_SHADOW||o.type===t.SAMPLER_2D_ARRAY_SHADOW?r.push(o):s.push(o);r.length>0&&(this.seq=r.concat(s))}setValue(t,e,n,r){let s=this.map[e];s!==void 0&&s.setValue(t,n,r)}setOptional(t,e,n){let r=e[n];r!==void 0&&this.setValue(t,n,r)}static upload(t,e,n,r){for(let s=0,o=e.length;s!==o;++s){let a=e[s],l=n[a.id];l.needsUpdate!==!1&&a.setValue(t,l.value,r)}}static seqWithValue(t,e){let n=[];for(let r=0,s=t.length;r!==s;++r){let o=t[r];o.id in e&&n.push(o)}return n}};function jf(i,t,e){let n=i.createShader(t);return i.shaderSource(n,e),i.compileShader(n),n}var Gy=37297,Wy=0;function jy(i,t){let e=i.split(`
`),n=[],r=Math.max(t-6,0),s=Math.min(t+6,e.length);for(let o=r;o<s;o++){let a=o+1;n.push(`${a===t?">":" "} ${a}: ${e[o]}`)}return n.join(`
`)}var Xf=new Ft;function Xy(i){Xt._getMatrix(Xf,Xt.workingColorSpace,i);let t=`mat3( ${Xf.elements.map(e=>e.toFixed(4))} )`;switch(Xt.getTransfer(i)){case vs:return[t,"LinearTransferOETF"];case te:return[t,"sRGBTransferOETF"];default:return Ct("WebGLProgram: Unsupported color space: ",i),[t,"LinearTransferOETF"]}}function qf(i,t,e){let n=i.getShaderParameter(t,i.COMPILE_STATUS),s=(i.getShaderInfoLog(t)||"").trim();if(n&&s==="")return"";let o=/ERROR: 0:(\d+)/.exec(s);if(o){let a=parseInt(o[1]);return e.toUpperCase()+`

`+s+`

`+jy(i.getShaderSource(t),a)}else return s}function qy(i,t){let e=Xy(t);return[`vec4 ${i}( vec4 value ) {`,`	return ${e[1]}( vec4( value.rgb * ${e[0]}, value.a ) );`,"}"].join(`
`)}var Yy={[mh]:"Linear",[gh]:"Reinhard",[_h]:"Cineon",[xh]:"ACESFilmic",[yh]:"AgX",[vh]:"Neutral",[bh]:"Custom"};function Zy(i,t){let e=Yy[t];return e===void 0?(Ct("WebGLProgram: Unsupported toneMapping:",t),"vec3 "+i+"( vec3 color ) { return LinearToneMapping( color ); }"):"vec3 "+i+"( vec3 color ) { return "+e+"ToneMapping( color ); }"}var Cl=new w;function $y(){Xt.getLuminanceCoefficients(Cl);let i=Cl.x.toFixed(4),t=Cl.y.toFixed(4),e=Cl.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${i}, ${t}, ${e} );`,"	return dot( weights, rgb );","}"].join(`
`)}function Jy(i){return[i.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",i.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter(so).join(`
`)}function Ky(i){let t=[];for(let e in i){let n=i[e];n!==!1&&t.push("#define "+e+" "+n)}return t.join(`
`)}function Qy(i,t){let e={},n=i.getProgramParameter(t,i.ACTIVE_ATTRIBUTES);for(let r=0;r<n;r++){let s=i.getActiveAttrib(t,r),o=s.name,a=1;s.type===i.FLOAT_MAT2&&(a=2),s.type===i.FLOAT_MAT3&&(a=3),s.type===i.FLOAT_MAT4&&(a=4),e[o]={type:s.type,location:i.getAttribLocation(t,o),locationSize:a}}return e}function so(i){return i!==""}function Yf(i,t){let e=t.numSpotLightShadows+t.numSpotLightMaps-t.numSpotLightShadowsWithMaps;return i.replace(/NUM_SUN_LIGHTS/g,t.numSunLights).replace(/NUM_DIR_LIGHTS/g,t.numDirLights).replace(/NUM_SPOT_LIGHTS/g,t.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,t.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,e).replace(/NUM_RECT_AREA_LIGHTS/g,t.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,t.numPointLights).replace(/NUM_HEMI_LIGHTS/g,t.numHemiLights).replace(/NUM_SUN_LIGHT_SHADOWS/g,t.numSunLightShadows).replace(/NUM_DIR_LIGHT_SHADOWS/g,t.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,t.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,t.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,t.numPointLightShadows)}function Zf(i,t){return i.replace(/NUM_CLIPPING_PLANES/g,t.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,t.numClippingPlanes-t.numClipIntersection)}var tv=/^[ \t]*#include +<([\w\d./]+)>/gm;function Jh(i){return i.replace(tv,nv)}var ev=new Map;function nv(i,t){let e=kt[t];if(e===void 0){let n=ev.get(t);if(n!==void 0)e=kt[n],Ct('WebGLRenderer: Shader chunk "%s" has been deprecated. Use "%s" instead.',t,n);else throw new Error("THREE.WebGLProgram: Can not resolve #include <"+t+">")}return Jh(e)}var iv=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function $f(i){return i.replace(iv,rv)}function rv(i,t,e,n){let r="";for(let s=parseInt(t);s<parseInt(e);s++)r+=n.replace(/\[\s*i\s*\]/g,"[ "+s+" ]").replace(/UNROLLED_LOOP_INDEX/g,s);return r}function Jf(i){let t=`precision ${i.precision} float;
	precision ${i.precision} int;
	precision ${i.precision} sampler2D;
	precision ${i.precision} samplerCube;
	precision ${i.precision} sampler3D;
	precision ${i.precision} sampler2DArray;
	precision ${i.precision} sampler2DShadow;
	precision ${i.precision} samplerCubeShadow;
	precision ${i.precision} sampler2DArrayShadow;
	precision ${i.precision} isampler2D;
	precision ${i.precision} isampler3D;
	precision ${i.precision} isamplerCube;
	precision ${i.precision} isampler2DArray;
	precision ${i.precision} usampler2D;
	precision ${i.precision} usampler3D;
	precision ${i.precision} usamplerCube;
	precision ${i.precision} usampler2DArray;
	`;return i.precision==="highp"?t+=`
#define HIGH_PRECISION`:i.precision==="mediump"?t+=`
#define MEDIUM_PRECISION`:i.precision==="lowp"&&(t+=`
#define LOW_PRECISION`),t}var sv={[js]:"SHADOWMAP_TYPE_PCF",[qr]:"SHADOWMAP_TYPE_VSM"};function ov(i){return sv[i.shadowMapType]||"SHADOWMAP_TYPE_BASIC"}var av={[Ii]:"ENVMAP_TYPE_CUBE",[Ki]:"ENVMAP_TYPE_CUBE",[Ys]:"ENVMAP_TYPE_CUBE_UV"};function lv(i){return i.envMap===!1?"ENVMAP_TYPE_CUBE":av[i.envMapMode]||"ENVMAP_TYPE_CUBE"}var cv={[Ki]:"ENVMAP_MODE_REFRACTION"};function hv(i){return i.envMap===!1?"ENVMAP_MODE_REFLECTION":cv[i.envMapMode]||"ENVMAP_MODE_REFLECTION"}var uv={[ph]:"ENVMAP_BLENDING_MULTIPLY",[ff]:"ENVMAP_BLENDING_MIX",[pf]:"ENVMAP_BLENDING_ADD"};function dv(i){return i.envMap===!1?"ENVMAP_BLENDING_NONE":uv[i.combine]||"ENVMAP_BLENDING_NONE"}function fv(i){let t=i.envMapCubeUVHeight;if(t===null)return null;let e=Math.log2(t)-2,n=1/t;return{texelWidth:1/(3*Math.max(Math.pow(2,e),112)),texelHeight:n,maxMip:e}}function pv(i,t,e,n){let r=i.getContext(),s=e.defines,o=e.vertexShader,a=e.fragmentShader,l=ov(e),c=lv(e),h=hv(e),d=dv(e),u=fv(e),f=Jy(e),p=Ky(s),_=r.createProgram(),g,m,M=e.glslVersion?"#version "+e.glslVersion+`
`:"";e.isRawShaderMaterial?(g=["#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,p].filter(so).join(`
`),g.length>0&&(g+=`
`),m=["#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,p].filter(so).join(`
`),m.length>0&&(m+=`
`)):(g=[Jf(e),"#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,p,e.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",e.batching?"#define USE_BATCHING":"",e.batchingColor?"#define USE_BATCHING_COLOR":"",e.instancing?"#define USE_INSTANCING":"",e.instancingColor?"#define USE_INSTANCING_COLOR":"",e.instancingMorph?"#define USE_INSTANCING_MORPH":"",e.useFog&&e.fog?"#define USE_FOG":"",e.useFog&&e.fogExp2?"#define FOG_EXP2":"",e.map?"#define USE_MAP":"",e.envMap?"#define USE_ENVMAP":"",e.envMap?"#define "+h:"",e.lightMap?"#define USE_LIGHTMAP":"",e.aoMap?"#define USE_AOMAP":"",e.bumpMap?"#define USE_BUMPMAP":"",e.normalMap?"#define USE_NORMALMAP":"",e.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",e.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",e.displacementMap?"#define USE_DISPLACEMENTMAP":"",e.emissiveMap?"#define USE_EMISSIVEMAP":"",e.anisotropy?"#define USE_ANISOTROPY":"",e.anisotropyMap?"#define USE_ANISOTROPYMAP":"",e.clearcoatMap?"#define USE_CLEARCOATMAP":"",e.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",e.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",e.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",e.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",e.specularMap?"#define USE_SPECULARMAP":"",e.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",e.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",e.roughnessMap?"#define USE_ROUGHNESSMAP":"",e.metalnessMap?"#define USE_METALNESSMAP":"",e.alphaMap?"#define USE_ALPHAMAP":"",e.alphaHash?"#define USE_ALPHAHASH":"",e.transmission?"#define USE_TRANSMISSION":"",e.transmissionMap?"#define USE_TRANSMISSIONMAP":"",e.thicknessMap?"#define USE_THICKNESSMAP":"",e.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",e.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",e.mapUv?"#define MAP_UV "+e.mapUv:"",e.alphaMapUv?"#define ALPHAMAP_UV "+e.alphaMapUv:"",e.lightMapUv?"#define LIGHTMAP_UV "+e.lightMapUv:"",e.aoMapUv?"#define AOMAP_UV "+e.aoMapUv:"",e.emissiveMapUv?"#define EMISSIVEMAP_UV "+e.emissiveMapUv:"",e.bumpMapUv?"#define BUMPMAP_UV "+e.bumpMapUv:"",e.normalMapUv?"#define NORMALMAP_UV "+e.normalMapUv:"",e.displacementMapUv?"#define DISPLACEMENTMAP_UV "+e.displacementMapUv:"",e.metalnessMapUv?"#define METALNESSMAP_UV "+e.metalnessMapUv:"",e.roughnessMapUv?"#define ROUGHNESSMAP_UV "+e.roughnessMapUv:"",e.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+e.anisotropyMapUv:"",e.clearcoatMapUv?"#define CLEARCOATMAP_UV "+e.clearcoatMapUv:"",e.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+e.clearcoatNormalMapUv:"",e.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+e.clearcoatRoughnessMapUv:"",e.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+e.iridescenceMapUv:"",e.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+e.iridescenceThicknessMapUv:"",e.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+e.sheenColorMapUv:"",e.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+e.sheenRoughnessMapUv:"",e.specularMapUv?"#define SPECULARMAP_UV "+e.specularMapUv:"",e.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+e.specularColorMapUv:"",e.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+e.specularIntensityMapUv:"",e.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+e.transmissionMapUv:"",e.thicknessMapUv?"#define THICKNESSMAP_UV "+e.thicknessMapUv:"",e.vertexTangents&&e.flatShading===!1?"#define USE_TANGENT":"",e.vertexNormals?"#define HAS_NORMAL":"",e.vertexColors?"#define USE_COLOR":"",e.vertexAlphas?"#define USE_COLOR_ALPHA":"",e.vertexUv1s?"#define USE_UV1":"",e.vertexUv2s?"#define USE_UV2":"",e.vertexUv3s?"#define USE_UV3":"",e.pointsUvs?"#define USE_POINTS_UV":"",e.flatShading?"#define FLAT_SHADED":"",e.skinning?"#define USE_SKINNING":"",e.morphTargets?"#define USE_MORPHTARGETS":"",e.morphNormals&&e.flatShading===!1?"#define USE_MORPHNORMALS":"",e.morphColors?"#define USE_MORPHCOLORS":"",e.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+e.morphTextureStride:"",e.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+e.morphTargetsCount:"",e.doubleSided?"#define DOUBLE_SIDED":"",e.flipSided?"#define FLIP_SIDED":"",e.shadowMapEnabled?"#define USE_SHADOWMAP":"",e.shadowMapEnabled?"#define "+l:"",e.sizeAttenuation?"#define USE_SIZEATTENUATION":"",e.numLightProbes>0?"#define USE_LIGHT_PROBES":"",e.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",e.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter(so).join(`
`),m=[Jf(e),"#define SHADER_TYPE "+e.shaderType,"#define SHADER_NAME "+e.shaderName,p,e.useFog&&e.fog?"#define USE_FOG":"",e.useFog&&e.fogExp2?"#define FOG_EXP2":"",e.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",e.map?"#define USE_MAP":"",e.matcap?"#define USE_MATCAP":"",e.envMap?"#define USE_ENVMAP":"",e.envMap?"#define "+c:"",e.envMap?"#define "+h:"",e.envMap?"#define "+d:"",u?"#define CUBEUV_TEXEL_WIDTH "+u.texelWidth:"",u?"#define CUBEUV_TEXEL_HEIGHT "+u.texelHeight:"",u?"#define CUBEUV_MAX_MIP "+u.maxMip+".0":"",e.lightMap?"#define USE_LIGHTMAP":"",e.aoMap?"#define USE_AOMAP":"",e.bumpMap?"#define USE_BUMPMAP":"",e.normalMap?"#define USE_NORMALMAP":"",e.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",e.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",e.packedNormalMap?"#define USE_PACKED_NORMALMAP":"",e.emissiveMap?"#define USE_EMISSIVEMAP":"",e.anisotropy?"#define USE_ANISOTROPY":"",e.anisotropyMap?"#define USE_ANISOTROPYMAP":"",e.clearcoat?"#define USE_CLEARCOAT":"",e.clearcoatMap?"#define USE_CLEARCOATMAP":"",e.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",e.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",e.dispersion?"#define USE_DISPERSION":"",e.retroreflection?"#define USE_RETROREFLECTION":"",e.iridescence?"#define USE_IRIDESCENCE":"",e.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",e.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",e.specularMap?"#define USE_SPECULARMAP":"",e.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",e.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",e.roughnessMap?"#define USE_ROUGHNESSMAP":"",e.metalnessMap?"#define USE_METALNESSMAP":"",e.alphaMap?"#define USE_ALPHAMAP":"",e.alphaTest?"#define USE_ALPHATEST":"",e.alphaHash?"#define USE_ALPHAHASH":"",e.sheen?"#define USE_SHEEN":"",e.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",e.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",e.transmission?"#define USE_TRANSMISSION":"",e.transmissionMap?"#define USE_TRANSMISSIONMAP":"",e.thicknessMap?"#define USE_THICKNESSMAP":"",e.vertexTangents&&e.flatShading===!1?"#define USE_TANGENT":"",e.vertexColors||e.instancingColor?"#define USE_COLOR":"",e.vertexAlphas||e.batchingColor?"#define USE_COLOR_ALPHA":"",e.vertexUv1s?"#define USE_UV1":"",e.vertexUv2s?"#define USE_UV2":"",e.vertexUv3s?"#define USE_UV3":"",e.pointsUvs?"#define USE_POINTS_UV":"",e.gradientMap?"#define USE_GRADIENTMAP":"",e.flatShading?"#define FLAT_SHADED":"",e.doubleSided?"#define DOUBLE_SIDED":"",e.flipSided?"#define FLIP_SIDED":"",e.shadowMapEnabled?"#define USE_SHADOWMAP":"",e.shadowMapEnabled?"#define "+l:"",e.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",e.numLightProbes>0?"#define USE_LIGHT_PROBES":"",e.numLightProbeGrids>0?"#define USE_LIGHT_PROBES_GRID":"",e.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",e.decodeVideoTextureEmissive?"#define DECODE_VIDEO_TEXTURE_EMISSIVE":"",e.logarithmicDepthBuffer?"#define USE_LOGARITHMIC_DEPTH_BUFFER":"",e.reversedDepthBuffer?"#define USE_REVERSED_DEPTH_BUFFER":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",e.toneMapping!==Dn?"#define TONE_MAPPING":"",e.toneMapping!==Dn?kt.tonemapping_pars_fragment:"",e.toneMapping!==Dn?Zy("toneMapping",e.toneMapping):"",e.dithering?"#define DITHERING":"",e.opaque?"#define OPAQUE":"",kt.colorspace_pars_fragment,qy("linearToOutputTexel",e.outputColorSpace),$y(),e.useDepthPacking?"#define DEPTH_PACKING "+e.depthPacking:"",`
`].filter(so).join(`
`)),o=Jh(o),o=Yf(o,e),o=Zf(o,e),a=Jh(a),a=Yf(a,e),a=Zf(a,e),o=$f(o),a=$f(a),e.isRawShaderMaterial!==!0&&(M=`#version 300 es
`,g=[f,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+g,m=["#define varying in",e.glslVersion===Dh?"":"layout(location = 0) out highp vec4 pc_fragColor;",e.glslVersion===Dh?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+m);let S=M+g+o,b=M+m+a,E=jf(r,r.VERTEX_SHADER,S),T=jf(r,r.FRAGMENT_SHADER,b);r.attachShader(_,E),r.attachShader(_,T),e.index0AttributeName!==void 0?r.bindAttribLocation(_,0,e.index0AttributeName):e.hasPositionAttribute===!0&&r.bindAttribLocation(_,0,"position"),r.linkProgram(_);function C(F){if(i.debug.checkShaderErrors){let N=r.getProgramInfoLog(_)||"",z=r.getShaderInfoLog(E)||"",D=r.getShaderInfoLog(T)||"",B=N.trim(),W=z.trim(),j=D.trim(),Q=!0,X=!0;if(r.getProgramParameter(_,r.LINK_STATUS)===!1)if(Q=!1,typeof i.debug.onShaderError=="function")i.debug.onShaderError(r,_,E,T);else{let J=qf(r,E,"vertex"),et=qf(r,T,"fragment");It("WebGLProgram: Shader Error "+r.getError()+" - VALIDATE_STATUS "+r.getProgramParameter(_,r.VALIDATE_STATUS)+`

Material Name: `+F.name+`
Material Type: `+F.type+`

Program Info Log: `+B+`
`+J+`
`+et)}else B!==""?Ct("WebGLProgram: Program Info Log:",B):(W===""||j==="")&&(X=!1);X&&(F.diagnostics={runnable:Q,programLog:B,vertexShader:{log:W,prefix:g},fragmentShader:{log:j,prefix:m}})}r.deleteShader(E),r.deleteShader(T),y=new Kr(r,_),A=Qy(r,_)}let y;this.getUniforms=function(){return y===void 0&&C(this),y};let A;this.getAttributes=function(){return A===void 0&&C(this),A};let P=e.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return P===!1&&(P=r.getProgramParameter(_,Gy)),P},this.destroy=function(){n.releaseStatesOfProgram(this),r.deleteProgram(_),this.program=void 0},this.type=e.shaderType,this.name=e.shaderName,this.id=Wy++,this.cacheKey=t,this.usedTimes=1,this.program=_,this.vertexShader=E,this.fragmentShader=T,this}var mv=0,Kh=class{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(t,e,n){let r=this._getShaderCacheForMaterial(t);return r.has(e)===!1&&(r.add(e),e.usedTimes++),r.has(n)===!1&&(r.add(n),n.usedTimes++),this}remove(t){let e=this.materialCache.get(t);for(let n of e)n.usedTimes--,n.usedTimes===0&&this.shaderCache.delete(n.code);return this.materialCache.delete(t),this}getVertexShaderStage(t){return this._getShaderStage(t.vertexShader)}getFragmentShaderStage(t){return this._getShaderStage(t.fragmentShader)}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(t){let e=this.materialCache,n=e.get(t);return n===void 0&&(n=new Set,e.set(t,n)),n}_getShaderStage(t){let e=this.shaderCache,n=e.get(t);return n===void 0&&(n=new Qh(t),e.set(t,n)),n}},Qh=class{constructor(t){this.id=mv++,this.code=t,this.usedTimes=0}};function gv(i){return i===Di||i===to||i===eo}function _v(i,t,e,n,r,s){let o=new Ts,a=new Kh,l=new Set,c=[],h=new Map,d=n.logarithmicDepthBuffer,u=n.precision,f={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distance",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function p(y){return l.add(y),y===0?"uv":`uv${y}`}function _(y,A,P,F,N,z){let D=F.fog,B=N.geometry,W=y.isMeshStandardMaterial||y.isMeshLambertMaterial||y.isMeshPhongMaterial?F.environment:null,j=y.isMeshStandardMaterial||y.isMeshLambertMaterial&&!y.envMap||y.isMeshPhongMaterial&&!y.envMap,Q=t.get(y.envMap||W,j),X=Q&&Q.mapping===Ys?Q.image.height:null,J=f[y.type];y.precision!==null&&(u=n.getMaxPrecision(y.precision),u!==y.precision&&Ct("WebGLProgram.getParameters:",y.precision,"not supported, using",u,"instead."));let et=B.morphAttributes.position||B.morphAttributes.normal||B.morphAttributes.color,Rt=et!==void 0?et.length:0,wt=0;B.morphAttributes.position!==void 0&&(wt=1),B.morphAttributes.normal!==void 0&&(wt=2),B.morphAttributes.color!==void 0&&(wt=3);let ce,qt,Jt,Y;if(J){let ue=Qe[J];ce=ue.vertexShader,qt=ue.fragmentShader}else{ce=y.vertexShader,qt=y.fragmentShader;let ue=a.getVertexShaderStage(y),Kt=a.getFragmentShaderStage(y);a.update(y,ue,Kt),Jt=ue.id,Y=Kt.id}let tt=i.getRenderTarget(),bt=i.state.buffers.depth.getReversed(),Ot=N.isInstancedMesh===!0,gt=N.isBatchedMesh===!0,Ht=!!y.map,Le=!!y.matcap,zt=!!Q,Zt=!!y.aoMap,he=!!y.lightMap,jt=!!y.bumpMap&&y.wireframe===!1,be=!!y.normalMap,Ne=!!y.displacementMap,nn=!!y.emissiveMap,ve=!!y.metalnessMap,Re=!!y.roughnessMap,O=y.anisotropy>0,Ge=y.clearcoat>0,ee=y.dispersion>0,R=y.retroreflectivity>0,x=y.iridescence>0,U=y.sheen>0,V=y.transmission>0,q=O&&!!y.anisotropyMap,rt=Ge&&!!y.clearcoatMap,ot=Ge&&!!y.clearcoatNormalMap,Z=Ge&&!!y.clearcoatRoughnessMap,K=x&&!!y.iridescenceMap,at=x&&!!y.iridescenceThicknessMap,Et=U&&!!y.sheenColorMap,ut=U&&!!y.sheenRoughnessMap,lt=!!y.specularMap,Tt=!!y.specularColorMap,Pt=!!y.specularIntensityMap,Ut=V&&!!y.transmissionMap,L=V&&!!y.thicknessMap,ct=!!y.gradientMap,$=!!y.alphaMap,ht=y.alphaTest>0,pt=!!y.alphaHash,nt=!!y.extensions,At=Dn;y.toneMapped&&(tt===null||tt.isXRRenderTarget===!0)&&(At=i.toneMapping);let Mt={shaderID:J,shaderType:y.type,shaderName:y.name,vertexShader:ce,fragmentShader:qt,defines:y.defines,customVertexShaderID:Jt,customFragmentShaderID:Y,isRawShaderMaterial:y.isRawShaderMaterial===!0,glslVersion:y.glslVersion,precision:u,batching:gt,batchingColor:gt&&N._colorsTexture!==null,instancing:Ot,instancingColor:Ot&&N.instanceColor!==null,instancingMorph:Ot&&N.morphTexture!==null,outputColorSpace:tt===null?i.outputColorSpace:tt.isXRRenderTarget===!0?tt.texture.colorSpace:Xt.workingColorSpace,alphaToCoverage:!!y.alphaToCoverage,map:Ht,matcap:Le,envMap:zt,envMapMode:zt&&Q.mapping,envMapCubeUVHeight:X,aoMap:Zt,lightMap:he,bumpMap:jt,normalMap:be,displacementMap:Ne,emissiveMap:nn,normalMapObjectSpace:be&&y.normalMapType===_f,normalMapTangentSpace:be&&y.normalMapType===Ph,packedNormalMap:be&&y.normalMapType===Ph&&gv(y.normalMap.format),metalnessMap:ve,roughnessMap:Re,anisotropy:O,anisotropyMap:q,clearcoat:Ge,clearcoatMap:rt,clearcoatNormalMap:ot,clearcoatRoughnessMap:Z,dispersion:ee,retroreflection:R,iridescence:x,iridescenceMap:K,iridescenceThicknessMap:at,sheen:U,sheenColorMap:Et,sheenRoughnessMap:ut,specularMap:lt,specularColorMap:Tt,specularIntensityMap:Pt,transmission:V,transmissionMap:Ut,thicknessMap:L,gradientMap:ct,opaque:y.transparent===!1&&y.blending===fn&&y.alphaToCoverage===!1,alphaMap:$,alphaTest:ht,alphaHash:pt,combine:y.combine,mapUv:Ht&&p(y.map.channel),aoMapUv:Zt&&p(y.aoMap.channel),lightMapUv:he&&p(y.lightMap.channel),bumpMapUv:jt&&p(y.bumpMap.channel),normalMapUv:be&&p(y.normalMap.channel),displacementMapUv:Ne&&p(y.displacementMap.channel),emissiveMapUv:nn&&p(y.emissiveMap.channel),metalnessMapUv:ve&&p(y.metalnessMap.channel),roughnessMapUv:Re&&p(y.roughnessMap.channel),anisotropyMapUv:q&&p(y.anisotropyMap.channel),clearcoatMapUv:rt&&p(y.clearcoatMap.channel),clearcoatNormalMapUv:ot&&p(y.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:Z&&p(y.clearcoatRoughnessMap.channel),iridescenceMapUv:K&&p(y.iridescenceMap.channel),iridescenceThicknessMapUv:at&&p(y.iridescenceThicknessMap.channel),sheenColorMapUv:Et&&p(y.sheenColorMap.channel),sheenRoughnessMapUv:ut&&p(y.sheenRoughnessMap.channel),specularMapUv:lt&&p(y.specularMap.channel),specularColorMapUv:Tt&&p(y.specularColorMap.channel),specularIntensityMapUv:Pt&&p(y.specularIntensityMap.channel),transmissionMapUv:Ut&&p(y.transmissionMap.channel),thicknessMapUv:L&&p(y.thicknessMap.channel),alphaMapUv:$&&p(y.alphaMap.channel),vertexTangents:!!B.attributes.tangent&&(be||O),vertexNormals:!!B.attributes.normal,vertexColors:y.vertexColors,vertexAlphas:y.vertexColors===!0&&!!B.attributes.color&&B.attributes.color.itemSize===4,pointsUvs:N.isPoints===!0&&!!B.attributes.uv&&(Ht||$),fog:!!D,useFog:y.fog===!0,fogExp2:!!D&&D.isFogExp2,flatShading:y.wireframe===!1&&(y.flatShading===!0||B.attributes.normal===void 0&&be===!1&&(y.isMeshLambertMaterial||y.isMeshPhongMaterial||y.isMeshStandardMaterial||y.isMeshPhysicalMaterial)),sizeAttenuation:y.sizeAttenuation===!0,logarithmicDepthBuffer:d,reversedDepthBuffer:bt,skinning:N.isSkinnedMesh===!0,hasPositionAttribute:B.attributes.position!==void 0,morphTargets:B.morphAttributes.position!==void 0,morphNormals:B.morphAttributes.normal!==void 0,morphColors:B.morphAttributes.color!==void 0,morphTargetsCount:Rt,morphTextureStride:wt,numSunLights:A.sun.length,numDirLights:A.directional.length,numPointLights:A.point.length,numSpotLights:A.spot.length,numSpotLightMaps:A.spotLightMap.length,numRectAreaLights:A.rectArea.length,numHemiLights:A.hemi.length,numSunLightShadows:A.sunShadowMap.length,numDirLightShadows:A.directionalShadowMap.length,numPointLightShadows:A.pointShadowMap.length,numSpotLightShadows:A.spotShadowMap.length,numSpotLightShadowsWithMaps:A.numSpotLightShadowsWithMaps,numLightProbes:A.numLightProbes,numLightProbeGrids:z.length,numClippingPlanes:s.numPlanes,numClipIntersection:s.numIntersection,dithering:y.dithering,shadowMapEnabled:i.shadowMap.enabled&&P.length>0,shadowMapType:i.shadowMap.type,toneMapping:At,decodeVideoTexture:Ht&&y.map.isVideoTexture===!0&&Xt.getTransfer(y.map.colorSpace)===te,decodeVideoTextureEmissive:nn&&y.emissiveMap.isVideoTexture===!0&&Xt.getTransfer(y.emissiveMap.colorSpace)===te,premultipliedAlpha:y.premultipliedAlpha,doubleSided:y.side===Se,flipSided:y.side===Ke,useDepthPacking:y.depthPacking>=0,depthPacking:y.depthPacking||0,index0AttributeName:y.index0AttributeName,extensionClipCullDistance:nt&&y.extensions.clipCullDistance===!0&&e.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(nt&&y.extensions.multiDraw===!0||gt)&&e.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:e.has("KHR_parallel_shader_compile"),customProgramCacheKey:y.customProgramCacheKey()};return Mt.vertexUv1s=l.has(1),Mt.vertexUv2s=l.has(2),Mt.vertexUv3s=l.has(3),l.clear(),Mt}function g(y){let A=[];if(y.shaderID?A.push(y.shaderID):(A.push(y.customVertexShaderID),A.push(y.customFragmentShaderID)),y.defines!==void 0)for(let P in y.defines)A.push(P),A.push(y.defines[P]);return y.isRawShaderMaterial===!1&&(m(A,y),M(A,y),A.push(i.outputColorSpace)),A.push(y.customProgramCacheKey),A.join()}function m(y,A){y.push(A.precision),y.push(A.outputColorSpace),y.push(A.envMapMode),y.push(A.envMapCubeUVHeight),y.push(A.mapUv),y.push(A.alphaMapUv),y.push(A.lightMapUv),y.push(A.aoMapUv),y.push(A.bumpMapUv),y.push(A.normalMapUv),y.push(A.displacementMapUv),y.push(A.emissiveMapUv),y.push(A.metalnessMapUv),y.push(A.roughnessMapUv),y.push(A.anisotropyMapUv),y.push(A.clearcoatMapUv),y.push(A.clearcoatNormalMapUv),y.push(A.clearcoatRoughnessMapUv),y.push(A.iridescenceMapUv),y.push(A.iridescenceThicknessMapUv),y.push(A.sheenColorMapUv),y.push(A.sheenRoughnessMapUv),y.push(A.specularMapUv),y.push(A.specularColorMapUv),y.push(A.specularIntensityMapUv),y.push(A.transmissionMapUv),y.push(A.thicknessMapUv),y.push(A.combine),y.push(A.fogExp2),y.push(A.sizeAttenuation),y.push(A.morphTargetsCount),y.push(A.morphAttributeCount),y.push(A.numSunLights),y.push(A.numDirLights),y.push(A.numPointLights),y.push(A.numSpotLights),y.push(A.numSpotLightMaps),y.push(A.numHemiLights),y.push(A.numRectAreaLights),y.push(A.numSunLightShadows),y.push(A.numDirLightShadows),y.push(A.numPointLightShadows),y.push(A.numSpotLightShadows),y.push(A.numSpotLightShadowsWithMaps),y.push(A.numLightProbes),y.push(A.shadowMapType),y.push(A.toneMapping),y.push(A.numClippingPlanes),y.push(A.numClipIntersection),y.push(A.depthPacking)}function M(y,A){o.disableAll(),A.instancing&&o.enable(0),A.instancingColor&&o.enable(1),A.instancingMorph&&o.enable(2),A.matcap&&o.enable(3),A.envMap&&o.enable(4),A.normalMapObjectSpace&&o.enable(5),A.normalMapTangentSpace&&o.enable(6),A.clearcoat&&o.enable(7),A.iridescence&&o.enable(8),A.alphaTest&&o.enable(9),A.vertexColors&&o.enable(10),A.vertexAlphas&&o.enable(11),A.vertexUv1s&&o.enable(12),A.vertexUv2s&&o.enable(13),A.vertexUv3s&&o.enable(14),A.vertexTangents&&o.enable(15),A.anisotropy&&o.enable(16),A.alphaHash&&o.enable(17),A.batching&&o.enable(18),A.dispersion&&o.enable(19),A.retroreflection&&o.enable(24),A.batchingColor&&o.enable(20),A.gradientMap&&o.enable(21),A.packedNormalMap&&o.enable(22),A.vertexNormals&&o.enable(23),y.push(o.mask),o.disableAll(),A.fog&&o.enable(0),A.useFog&&o.enable(1),A.flatShading&&o.enable(2),A.logarithmicDepthBuffer&&o.enable(3),A.reversedDepthBuffer&&o.enable(4),A.skinning&&o.enable(5),A.morphTargets&&o.enable(6),A.morphNormals&&o.enable(7),A.morphColors&&o.enable(8),A.premultipliedAlpha&&o.enable(9),A.shadowMapEnabled&&o.enable(10),A.doubleSided&&o.enable(11),A.flipSided&&o.enable(12),A.useDepthPacking&&o.enable(13),A.dithering&&o.enable(14),A.transmission&&o.enable(15),A.sheen&&o.enable(16),A.opaque&&o.enable(17),A.pointsUvs&&o.enable(18),A.decodeVideoTexture&&o.enable(19),A.decodeVideoTextureEmissive&&o.enable(20),A.alphaToCoverage&&o.enable(21),A.numLightProbeGrids>0&&o.enable(22),A.hasPositionAttribute&&o.enable(23),y.push(o.mask)}function S(y){let A=f[y.type],P;if(A){let F=Qe[A];P=no.clone(F.uniforms)}else P=y.uniforms;return P}function b(y,A){let P=h.get(A);return P!==void 0?++P.usedTimes:(P=new pv(i,A,y,r),c.push(P),h.set(A,P)),P}function E(y){if(--y.usedTimes===0){let A=c.indexOf(y);c[A]=c[c.length-1],c.pop(),h.delete(y.cacheKey),y.destroy()}}function T(y){a.remove(y)}function C(){a.dispose()}return{getParameters:_,getProgramCacheKey:g,getUniforms:S,acquireProgram:b,releaseProgram:E,releaseShaderCache:T,programs:c,dispose:C}}function xv(){let i=new WeakMap;function t(o){return i.has(o)}function e(o){let a=i.get(o);return a===void 0&&(a={},i.set(o,a)),a}function n(o){i.delete(o)}function r(o,a,l){i.get(o)[a]=l}function s(){i=new WeakMap}return{has:t,get:e,remove:n,update:r,dispose:s}}function bv(i,t){return i.groupOrder!==t.groupOrder?i.groupOrder-t.groupOrder:i.renderOrder!==t.renderOrder?i.renderOrder-t.renderOrder:i.material.id!==t.material.id?i.material.id-t.material.id:i.materialVariant!==t.materialVariant?i.materialVariant-t.materialVariant:i.z!==t.z?i.z-t.z:i.id-t.id}function Kf(i,t){return i.groupOrder!==t.groupOrder?i.groupOrder-t.groupOrder:i.renderOrder!==t.renderOrder?i.renderOrder-t.renderOrder:i.z!==t.z?t.z-i.z:i.id-t.id}function Qf(){let i=[],t=0,e=[],n=[],r=[];function s(){t=0,e.length=0,n.length=0,r.length=0}function o(u){let f=0;return u.isInstancedMesh&&(f+=2),u.isSkinnedMesh&&(f+=1),f}function a(u,f,p,_,g,m){let M=i[t];return M===void 0?(M={id:u.id,object:u,geometry:f,material:p,materialVariant:o(u),groupOrder:_,renderOrder:u.renderOrder,z:g,group:m},i[t]=M):(M.id=u.id,M.object=u,M.geometry=f,M.material=p,M.materialVariant=o(u),M.groupOrder=_,M.renderOrder=u.renderOrder,M.z=g,M.group=m),t++,M}function l(u,f,p,_,g,m,M){M.reversedDepth===!0&&(g=-g);let S=a(u,f,p,_,g,m);p.transmission>0?n.push(S):p.transparent===!0?r.push(S):e.push(S)}function c(u,f,p,_,g,m){let M=a(u,f,p,_,g,m);p.transmission>0?n.unshift(M):p.transparent===!0?r.unshift(M):e.unshift(M)}function h(u,f){e.length>1&&e.sort(u||bv),n.length>1&&n.sort(f||Kf),r.length>1&&r.sort(f||Kf)}function d(){for(let u=t,f=i.length;u<f;u++){let p=i[u];if(p.id===null)break;p.id=null,p.object=null,p.geometry=null,p.material=null,p.group=null}}return{opaque:e,transmissive:n,transparent:r,init:s,push:l,unshift:c,finish:d,sort:h}}function yv(){let i=new WeakMap;function t(n,r){let s=i.get(n),o;return s===void 0?(o=new Qf,i.set(n,[o])):r>=s.length?(o=new Qf,s.push(o)):o=s[r],o}function e(){i=new WeakMap}return{get:t,dispose:e}}function vv(){let i={};return{get:function(t){if(i[t.id]!==void 0)return i[t.id];let e;switch(t.type){case"SunLight":case"DirectionalLight":e={direction:new w,color:new it};break;case"SpotLight":e={position:new w,direction:new w,color:new it,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":e={position:new w,color:new it,distance:0,decay:0};break;case"HemisphereLight":e={direction:new w,skyColor:new it,groundColor:new it};break;case"RectAreaLight":e={color:new it,position:new w,halfWidth:new w,halfHeight:new w};break}return i[t.id]=e,e}}}function Mv(){let i={};return{get:function(t){if(i[t.id]!==void 0)return i[t.id];let e;switch(t.type){case"SunLight":case"DirectionalLight":e={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new xt};break;case"SpotLight":e={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new xt};break;case"PointLight":e={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new xt,shadowCameraNear:1,shadowCameraFar:1e3};break}return i[t.id]=e,e}}}var Sv=0;function Ev(i,t){return(t.castShadow?2:0)-(i.castShadow?2:0)+(t.map?1:0)-(i.map?1:0)}function Tv(i){let t=new vv,e=Mv(),n={version:0,hash:{sunLength:-1,directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numSunShadows:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],sun:[],sunShadow:[],sunShadowMap:[],sunShadowMatrix:[],sunShadowCascade:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let c=0;c<9;c++)n.probe.push(new w);let r=new w,s=new Dt,o=new Dt;function a(c){let h=0,d=0,u=0;for(let N=0;N<9;N++)n.probe[N].set(0,0,0);let f=0,p=0,_=0,g=0,m=0,M=0,S=0,b=0,E=0,T=0,C=0,y=0,A=0,P=0;c.sort(Ev);for(let N=0,z=c.length;N<z;N++){let D=c[N],B=D.color,W=D.intensity,j=D.distance,Q=null;if(D.shadow&&D.shadow.map&&(D.shadow.map.texture.format===Di?Q=D.shadow.map.texture:Q=D.shadow.map.depthTexture||D.shadow.map.texture),D.isAmbientLight)h+=B.r*W,d+=B.g*W,u+=B.b*W;else if(D.isLightProbe){for(let X=0;X<9;X++)n.probe[X].addScaledVector(D.sh.coefficients[X],W);P++}else if(D.isSunLight){let X=t.get(D);if(X.color.copy(D.color).multiplyScalar(D.intensity),D.castShadow){let J=D.shadow,et=e.get(D);et.shadowIntensity=J.intensity,et.shadowBias=J.bias,et.shadowNormalBias=J.normalBias,et.shadowRadius=J.radius,et.shadowMapSize.copy(J.mapSize).multiply(J.getFrameExtents()),n.sunShadow[p]=et,n.sunShadowMap[p]=Q;let Rt=J.getViewportCount();for(let wt=0;wt<Rt;wt++)n.sunShadowMatrix[_+wt]=J.getMatrix(wt),n.sunShadowCascade[_+wt]=J._cascadeData[wt];_+=Rt,p++}n.sun[f]=X,f++}else if(D.isDirectionalLight){let X=t.get(D);if(X.color.copy(D.color).multiplyScalar(D.intensity),D.castShadow){let J=D.shadow,et=e.get(D);et.shadowIntensity=J.intensity,et.shadowBias=J.bias,et.shadowNormalBias=J.normalBias,et.shadowRadius=J.radius,et.shadowMapSize=J.mapSize,n.directionalShadow[g]=et,n.directionalShadowMap[g]=Q,n.directionalShadowMatrix[g]=D.shadow.matrix,E++}n.directional[g]=X,g++}else if(D.isSpotLight){let X=t.get(D);X.position.setFromMatrixPosition(D.matrixWorld),X.color.copy(B).multiplyScalar(W),X.distance=j,X.coneCos=Math.cos(D.angle),X.penumbraCos=Math.cos(D.angle*(1-D.penumbra)),X.decay=D.decay,n.spot[M]=X;let J=D.shadow;if(D.map&&(n.spotLightMap[y]=D.map,y++,J.updateMatrices(D),D.castShadow&&A++),n.spotLightMatrix[M]=J.matrix,D.castShadow){let et=e.get(D);et.shadowIntensity=J.intensity,et.shadowBias=J.bias,et.shadowNormalBias=J.normalBias,et.shadowRadius=J.radius,et.shadowMapSize=J.mapSize,n.spotShadow[M]=et,n.spotShadowMap[M]=Q,C++}M++}else if(D.isRectAreaLight){let X=t.get(D);X.color.copy(B).multiplyScalar(W),X.halfWidth.set(D.width*.5,0,0),X.halfHeight.set(0,D.height*.5,0),n.rectArea[S]=X,S++}else if(D.isPointLight){let X=t.get(D);if(X.color.copy(D.color).multiplyScalar(D.intensity),X.distance=D.distance,X.decay=D.decay,D.castShadow){let J=D.shadow,et=e.get(D);et.shadowIntensity=J.intensity,et.shadowBias=J.bias,et.shadowNormalBias=J.normalBias,et.shadowRadius=J.radius,et.shadowMapSize=J.mapSize,et.shadowCameraNear=J.camera.near,et.shadowCameraFar=J.camera.far,n.pointShadow[m]=et,n.pointShadowMap[m]=Q,n.pointShadowMatrix[m]=D.shadow.matrix,T++}n.point[m]=X,m++}else if(D.isHemisphereLight){let X=t.get(D);X.skyColor.copy(D.color).multiplyScalar(W),X.groundColor.copy(D.groundColor).multiplyScalar(W),n.hemi[b]=X,b++}}S>0&&(i.has("OES_texture_float_linear")===!0?(n.rectAreaLTC1=st.LTC_FLOAT_1,n.rectAreaLTC2=st.LTC_FLOAT_2):(n.rectAreaLTC1=st.LTC_HALF_1,n.rectAreaLTC2=st.LTC_HALF_2)),n.ambient[0]=h,n.ambient[1]=d,n.ambient[2]=u;let F=n.hash;(F.sunLength!==f||F.directionalLength!==g||F.pointLength!==m||F.spotLength!==M||F.rectAreaLength!==S||F.hemiLength!==b||F.numSunShadows!==p||F.numDirectionalShadows!==E||F.numPointShadows!==T||F.numSpotShadows!==C||F.numSpotMaps!==y||F.numLightProbes!==P)&&(n.sun.length=f,n.directional.length=g,n.spot.length=M,n.rectArea.length=S,n.point.length=m,n.hemi.length=b,n.sunShadow.length=p,n.sunShadowMap.length=p,n.sunShadowMatrix.length=_,n.sunShadowCascade.length=_,n.directionalShadow.length=E,n.directionalShadowMap.length=E,n.directionalShadowMatrix.length=E,n.pointShadow.length=T,n.pointShadowMap.length=T,n.pointShadowMatrix.length=T,n.spotShadow.length=C,n.spotShadowMap.length=C,n.spotLightMatrix.length=C+y-A,n.spotLightMap.length=y,n.numSpotLightShadowsWithMaps=A,n.numLightProbes=P,F.sunLength=f,F.directionalLength=g,F.pointLength=m,F.spotLength=M,F.rectAreaLength=S,F.hemiLength=b,F.numSunShadows=p,F.numDirectionalShadows=E,F.numPointShadows=T,F.numSpotShadows=C,F.numSpotMaps=y,F.numLightProbes=P,n.version=Sv++)}function l(c,h){let d=0,u=0,f=0,p=0,_=0,g=0,m=h.matrixWorldInverse;for(let M=0,S=c.length;M<S;M++){let b=c[M];if(b.isSunLight){let E=n.sun[d];E.direction.setFromMatrixPosition(b.matrixWorld),E.direction.transformDirection(m),d++}else if(b.isDirectionalLight){let E=n.directional[u];E.direction.setFromMatrixPosition(b.matrixWorld),r.setFromMatrixPosition(b.target.matrixWorld),E.direction.sub(r),E.direction.transformDirection(m),u++}else if(b.isSpotLight){let E=n.spot[p];E.position.setFromMatrixPosition(b.matrixWorld),E.position.applyMatrix4(m),E.direction.setFromMatrixPosition(b.matrixWorld),r.setFromMatrixPosition(b.target.matrixWorld),E.direction.sub(r),E.direction.transformDirection(m),p++}else if(b.isRectAreaLight){let E=n.rectArea[_];E.position.setFromMatrixPosition(b.matrixWorld),E.position.applyMatrix4(m),o.identity(),s.copy(b.matrixWorld),s.premultiply(m),o.extractRotation(s),E.halfWidth.set(b.width*.5,0,0),E.halfHeight.set(0,b.height*.5,0),E.halfWidth.applyMatrix4(o),E.halfHeight.applyMatrix4(o),_++}else if(b.isPointLight){let E=n.point[f];E.position.setFromMatrixPosition(b.matrixWorld),E.position.applyMatrix4(m),f++}else if(b.isHemisphereLight){let E=n.hemi[g];E.direction.setFromMatrixPosition(b.matrixWorld),E.direction.transformDirection(m),g++}}}return{setup:a,setupView:l,state:n}}function tp(i){let t=new Tv(i),e=[],n=[],r=[];function s(u){d.camera=u,e.length=0,n.length=0,r.length=0}function o(u){e.push(u)}function a(u){n.push(u)}function l(u){r.push(u)}function c(){t.setup(e)}function h(u){t.setupView(e,u)}let d={lightsArray:e,shadowsArray:n,lightProbeGridArray:r,camera:null,lights:t,transmissionRenderTarget:{},textureUnits:0};return{init:s,state:d,setupLights:c,setupLightsView:h,pushLight:o,pushShadow:a,pushLightProbeGrid:l}}function wv(i){let t=new WeakMap;function e(r,s=0){let o=t.get(r),a;return o===void 0?(a=new tp(i),t.set(r,[a])):s>=o.length?(a=new tp(i),o.push(a)):a=o[s],a}function n(){t=new WeakMap}return{get:e,dispose:n}}var Av=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,Rv=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ).rg;
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ).r;
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( max( 0.0, squared_mean - mean * mean ) );
	gl_FragColor = vec4( mean, std_dev, 0.0, 1.0 );
}`,Cv=[new w(1,0,0),new w(-1,0,0),new w(0,1,0),new w(0,-1,0),new w(0,0,1),new w(0,0,-1)],Pv=[new w(0,-1,0),new w(0,-1,0),new w(0,0,1),new w(0,0,-1),new w(0,-1,0),new w(0,-1,0)],ep=new Dt,ro=new w,Xh=new w;function Iv(i,t,e){let n=new Yi,r=new xt,s=new xt,o=new ie,a=new Ea,l=new Ta,c={},h=e.maxTextureSize,d={[Ln]:Ke,[Ke]:Ln,[Se]:Se},u=new xe({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new xt},radius:{value:4}},vertexShader:Av,fragmentShader:Rv}),f=u.clone();f.defines.HORIZONTAL_PASS=1;let p=new ae;p.setAttribute("position",new oe(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));let _=new Wt(p,u),g=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=js;let m=this.type;this.render=function(T,C,y){if(g.enabled===!1||g.autoUpdate===!1&&g.needsUpdate===!1||T.length===0)return;this.type===$d&&(Ct("WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead."),this.type=js);let A=i.getRenderTarget(),P=i.getActiveCubeFace(),F=i.getActiveMipmapLevel(),N=i.state;N.setBlending(jn),N.buffers.depth.getReversed()===!0?N.buffers.color.setClear(0,0,0,0):N.buffers.color.setClear(1,1,1,1),N.buffers.depth.setTest(!0),N.setScissorTest(!1);let z=m!==this.type;z&&C.traverse(function(D){D.material&&(Array.isArray(D.material)?D.material.forEach(B=>B.needsUpdate=!0):D.material.needsUpdate=!0)});for(let D=0,B=T.length;D<B;D++){let W=T[D],j=W.shadow;if(j===void 0){Ct("WebGLShadowMap:",W,"has no shadow.");continue}if(j.autoUpdate===!1&&j.needsUpdate===!1)continue;r.copy(j.mapSize);let Q=j.getFrameExtents();r.multiply(Q),s.copy(j.mapSize),(r.x>h||r.y>h)&&(r.x>h&&(s.x=Math.floor(h/Q.x),r.x=s.x*Q.x,j.mapSize.x=s.x),r.y>h&&(s.y=Math.floor(h/Q.y),r.y=s.y*Q.y,j.mapSize.y=s.y));let X=i.state.buffers.depth.getReversed();if(j.camera._reversedDepth=X,j.map===null||z===!0){if(j.map!==null&&(j.map.depthTexture!==null&&(j.map.depthTexture.dispose(),j.map.depthTexture=null),j.map.dispose()),this.type===qr){if(W.isPointLight){Ct("WebGLShadowMap: VSM shadow maps are not supported for PointLights. Use PCF or BasicShadowMap instead.");continue}j.map=new rn(r.x,r.y,{format:Di,type:Nn,minFilter:ye,magFilter:ye,generateMipmaps:!1}),j.map.texture.name=W.name+".shadowMap",j.map.depthTexture=new Ti(r.x,r.y,On),j.map.depthTexture.name=W.name+".shadowMapDepth",j.map.depthTexture.format=Gn,j.map.depthTexture.compareFunction=null,j.map.depthTexture.minFilter=Be,j.map.depthTexture.magFilter=Be}else W.isPointLight?(j.map=new Il(r.x),j.map.depthTexture=new ba(r.x,Fn)):(j.map=new rn(r.x,r.y),j.map.depthTexture=new Ti(r.x,r.y,Fn)),j.map.depthTexture.name=W.name+".shadowMap",j.map.depthTexture.format=Gn,this.type===js?(j.map.depthTexture.compareFunction=X?Al:wl,j.map.depthTexture.minFilter=ye,j.map.depthTexture.magFilter=ye):(j.map.depthTexture.compareFunction=null,j.map.depthTexture.minFilter=Be,j.map.depthTexture.magFilter=Be);j.camera.updateProjectionMatrix()}j.map.isWebGLCubeRenderTarget!==!0&&(j.map.width!==r.x||j.map.height!==r.y)&&j.map.setSize(r.x,r.y);let J=j.map.isWebGLCubeRenderTarget?6:j.getViewportCount();W.isPointLight!==!0&&j.updateMatrices(W,y);for(let et=0;et<J;et++){let Rt=j.getCamera(et);if(W.isPointLight){let wt=j.camera,ce=j.matrix,qt=W.distance||wt.far;qt!==wt.far&&(wt.far=qt,wt.updateProjectionMatrix()),ro.setFromMatrixPosition(W.matrixWorld),wt.position.copy(ro),Xh.copy(wt.position),Xh.add(Cv[et]),wt.up.copy(Pv[et]),wt.lookAt(Xh),wt.updateMatrixWorld(),ce.makeTranslation(-ro.x,-ro.y,-ro.z),ep.multiplyMatrices(wt.projectionMatrix,wt.matrixWorldInverse),j._frustum.setFromProjectionMatrix(ep,wt.coordinateSystem,wt.reversedDepth)}if(j.map.isWebGLCubeRenderTarget)i.setRenderTarget(j.map,et),i.clear();else{et===0&&(i.setRenderTarget(j.map),i.clear());let wt=j.getViewport(et);o.set(s.x*wt.x,s.y*wt.y,s.x*wt.z,s.y*wt.w),N.viewport(o)}n=j.getFrustum(et),b(C,y,Rt,W,this.type)}j.isPointLightShadow!==!0&&this.type===qr&&M(j,y),j.needsUpdate=!1}m=this.type,g.needsUpdate=!1,i.setRenderTarget(A,P,F)};function M(T,C){let y=t.update(_);u.defines.VSM_SAMPLES!==T.blurSamples&&(u.defines.VSM_SAMPLES=T.blurSamples,f.defines.VSM_SAMPLES=T.blurSamples,u.needsUpdate=!0,f.needsUpdate=!0),T.mapPass===null?T.mapPass=new rn(r.x,r.y,{format:Di,type:Nn}):(T.mapPass.width!==T.map.width||T.mapPass.height!==T.map.height)&&T.mapPass.setSize(T.map.width,T.map.height),u.uniforms.shadow_pass.value=T.map.depthTexture,u.uniforms.resolution.value.set(T.map.width,T.map.height),u.uniforms.radius.value=T.radius,i.setRenderTarget(T.mapPass),i.clear(),i.renderBufferDirect(C,null,y,u,_,null),f.uniforms.shadow_pass.value=T.mapPass.texture,f.uniforms.resolution.value.set(T.map.width,T.map.height),f.uniforms.radius.value=T.radius,i.setRenderTarget(T.map),i.clear(),i.renderBufferDirect(C,null,y,f,_,null)}function S(T,C,y,A){let P=null,F=y.isPointLight===!0?T.customDistanceMaterial:T.customDepthMaterial;if(F!==void 0)P=F;else if(P=y.isPointLight===!0?l:a,i.localClippingEnabled&&C.clipShadows===!0&&Array.isArray(C.clippingPlanes)&&C.clippingPlanes.length!==0||C.displacementMap&&C.displacementScale!==0||C.alphaMap&&C.alphaTest>0||C.map&&C.alphaTest>0||C.alphaToCoverage===!0){let N=P.uuid,z=C.uuid,D=c[N];D===void 0&&(D={},c[N]=D);let B=D[z];B===void 0&&(B=P.clone(),D[z]=B,C.addEventListener("dispose",E)),P=B}if(P.visible=C.visible,P.wireframe=C.wireframe,A===qr?P.side=C.shadowSide!==null?C.shadowSide:C.side:P.side=C.shadowSide!==null?C.shadowSide:d[C.side],P.alphaMap=C.alphaMap,P.alphaTest=C.alphaToCoverage===!0?.5:C.alphaTest,P.map=C.map,P.clipShadows=C.clipShadows,P.clippingPlanes=C.clippingPlanes,P.clipIntersection=C.clipIntersection,P.displacementMap=C.displacementMap,P.displacementScale=C.displacementScale,P.displacementBias=C.displacementBias,P.wireframeLinewidth=C.wireframeLinewidth,P.linewidth=C.linewidth,y.isPointLight===!0&&P.isMeshDistanceMaterial===!0){let N=i.properties.get(P);N.light=y}return P}function b(T,C,y,A,P){if(T.visible===!1)return;if(T.layers.test(C.layers)&&(T.isMesh||T.isLine||T.isPoints)&&(T.castShadow||T.receiveShadow&&P===qr)&&(!T.frustumCulled||T.intersectsFrustum(n))){T.modelViewMatrix.multiplyMatrices(y.matrixWorldInverse,T.matrixWorld);let z=t.update(T),D=T.material;if(Array.isArray(D)){let B=z.groups;for(let W=0,j=B.length;W<j;W++){let Q=B[W],X=D[Q.materialIndex];if(X&&X.visible){let J=S(T,X,A,P);T.onBeforeShadow(i,T,C,y,z,J,Q),i.renderBufferDirect(y,null,z,J,T,Q),T.onAfterShadow(i,T,C,y,z,J,Q)}}}else if(D.visible){let B=S(T,D,A,P);T.onBeforeShadow(i,T,C,y,z,B,null),i.renderBufferDirect(y,null,z,B,T,null),T.onAfterShadow(i,T,C,y,z,B,null)}}let N=T.children;for(let z=0,D=N.length;z<D;z++)b(N[z],C,y,A,P)}function E(T){T.target.removeEventListener("dispose",E);for(let y in c){let A=c[y],P=T.target.uuid;P in A&&(A[P].dispose(),delete A[P])}}}function Lv(i,t){function e(){let L=!1,ct=new ie,$=null,ht=new ie(0,0,0,0);return{setMask:function(pt){$!==pt&&!L&&(i.colorMask(pt,pt,pt,pt),$=pt)},setLocked:function(pt){L=pt},setClear:function(pt,nt,At,Mt,ue){ue===!0&&(pt*=Mt,nt*=Mt,At*=Mt),ct.set(pt,nt,At,Mt),ht.equals(ct)===!1&&(i.clearColor(pt,nt,At,Mt),ht.copy(ct))},reset:function(){L=!1,$=null,ht.set(-1,0,0,0)}}}function n(){let L=!1,ct=!1,$=null,ht=null,pt=null;return{setReversed:function(nt){if(ct!==nt){let At=t.get("EXT_clip_control");nt?At.clipControlEXT(At.LOWER_LEFT_EXT,At.ZERO_TO_ONE_EXT):At.clipControlEXT(At.LOWER_LEFT_EXT,At.NEGATIVE_ONE_TO_ONE_EXT),ct=nt;let Mt=pt;pt=null,this.setClear(Mt)}},getReversed:function(){return ct},setTest:function(nt){nt?tt(i.DEPTH_TEST):bt(i.DEPTH_TEST)},setMask:function(nt){$!==nt&&!L&&(i.depthMask(nt),$=nt)},setFunc:function(nt){if(ct&&(nt=Af[nt]),ht!==nt){switch(nt){case ea:i.depthFunc(i.NEVER);break;case na:i.depthFunc(i.ALWAYS);break;case ia:i.depthFunc(i.LESS);break;case Pr:i.depthFunc(i.LEQUAL);break;case ra:i.depthFunc(i.EQUAL);break;case sa:i.depthFunc(i.GEQUAL);break;case oa:i.depthFunc(i.GREATER);break;case aa:i.depthFunc(i.NOTEQUAL);break;default:i.depthFunc(i.LEQUAL)}ht=nt}},setLocked:function(nt){L=nt},setClear:function(nt){pt!==nt&&(pt=nt,ct&&(nt=1-nt),i.clearDepth(nt))},reset:function(){L=!1,$=null,ht=null,pt=null,ct=!1}}}function r(){let L=!1,ct=null,$=null,ht=null,pt=null,nt=null,At=null,Mt=null,ue=null;return{setTest:function(Kt){L||(Kt?tt(i.STENCIL_TEST):bt(i.STENCIL_TEST))},setMask:function(Kt){ct!==Kt&&!L&&(i.stencilMask(Kt),ct=Kt)},setFunc:function(Kt,En,Bn){($!==Kt||ht!==En||pt!==Bn)&&(i.stencilFunc(Kt,En,Bn),$=Kt,ht=En,pt=Bn)},setOp:function(Kt,En,Bn){(nt!==Kt||At!==En||Mt!==Bn)&&(i.stencilOp(Kt,En,Bn),nt=Kt,At=En,Mt=Bn)},setLocked:function(Kt){L=Kt},setClear:function(Kt){ue!==Kt&&(i.clearStencil(Kt),ue=Kt)},reset:function(){L=!1,ct=null,$=null,ht=null,pt=null,nt=null,At=null,Mt=null,ue=null}}}let s=new e,o=new n,a=new r,l=new WeakMap,c=new WeakMap,h={},d={},u={},f=new WeakMap,p=[],_=null,g=!1,m=null,M=null,S=null,b=null,E=null,T=null,C=null,y=new it(0,0,0),A=0,P=!1,F=null,N=null,z=null,D=null,B=null,W=i.getParameter(i.MAX_COMBINED_TEXTURE_IMAGE_UNITS),j=!1,Q=0,X=i.getParameter(i.VERSION);X.indexOf("WebGL")!==-1?(Q=parseFloat(/^WebGL (\d)/.exec(X)[1]),j=Q>=1):X.indexOf("OpenGL ES")!==-1&&(Q=parseFloat(/^OpenGL ES (\d)/.exec(X)[1]),j=Q>=2);let J=null,et={},Rt=i.getParameter(i.SCISSOR_BOX),wt=i.getParameter(i.VIEWPORT),ce=new ie().fromArray(Rt),qt=new ie().fromArray(wt);function Jt(L,ct,$,ht){let pt=new Uint8Array(4),nt=i.createTexture();i.bindTexture(L,nt),i.texParameteri(L,i.TEXTURE_MIN_FILTER,i.NEAREST),i.texParameteri(L,i.TEXTURE_MAG_FILTER,i.NEAREST);for(let At=0;At<$;At++)L===i.TEXTURE_3D||L===i.TEXTURE_2D_ARRAY?i.texImage3D(ct,0,i.RGBA,1,1,ht,0,i.RGBA,i.UNSIGNED_BYTE,pt):i.texImage2D(ct+At,0,i.RGBA,1,1,0,i.RGBA,i.UNSIGNED_BYTE,pt);return nt}let Y={};Y[i.TEXTURE_2D]=Jt(i.TEXTURE_2D,i.TEXTURE_2D,1),Y[i.TEXTURE_CUBE_MAP]=Jt(i.TEXTURE_CUBE_MAP,i.TEXTURE_CUBE_MAP_POSITIVE_X,6),Y[i.TEXTURE_2D_ARRAY]=Jt(i.TEXTURE_2D_ARRAY,i.TEXTURE_2D_ARRAY,1,1),Y[i.TEXTURE_3D]=Jt(i.TEXTURE_3D,i.TEXTURE_3D,1,1),s.setClear(0,0,0,1),o.setClear(1),a.setClear(0),tt(i.DEPTH_TEST),o.setFunc(Pr),jt(!1),be(uh),tt(i.CULL_FACE),Zt(jn);function tt(L){h[L]!==!0&&(i.enable(L),h[L]=!0)}function bt(L){h[L]!==!1&&(i.disable(L),h[L]=!1)}function Ot(L,ct){return u[L]!==ct?(i.bindFramebuffer(L,ct),u[L]=ct,L===i.DRAW_FRAMEBUFFER&&(u[i.FRAMEBUFFER]=ct),L===i.FRAMEBUFFER&&(u[i.DRAW_FRAMEBUFFER]=ct),!0):!1}function gt(L,ct){let $=p,ht=!1;if(L){$=f.get(ct),$===void 0&&($=[],f.set(ct,$));let pt=L.textures;if($.length!==pt.length||$[0]!==i.COLOR_ATTACHMENT0){for(let nt=0,At=pt.length;nt<At;nt++)$[nt]=i.COLOR_ATTACHMENT0+nt;$.length=pt.length,ht=!0}}else $[0]!==i.BACK&&($[0]=i.BACK,ht=!0);ht&&i.drawBuffers($)}function Ht(L){return _!==L?(i.useProgram(L),_=L,!0):!1}let Le={[si]:i.FUNC_ADD,[Jd]:i.FUNC_SUBTRACT,[Kd]:i.FUNC_REVERSE_SUBTRACT};Le[Qd]=i.MIN,Le[tf]=i.MAX;let zt={[ef]:i.ZERO,[ka]:i.ONE,[nf]:i.SRC_COLOR,[dh]:i.SRC_ALPHA,[lf]:i.SRC_ALPHA_SATURATE,[of]:i.DST_COLOR,[rf]:i.DST_ALPHA,[Ha]:i.ONE_MINUS_SRC_COLOR,[fh]:i.ONE_MINUS_SRC_ALPHA,[af]:i.ONE_MINUS_DST_COLOR,[sf]:i.ONE_MINUS_DST_ALPHA,[cf]:i.CONSTANT_COLOR,[hf]:i.ONE_MINUS_CONSTANT_COLOR,[uf]:i.CONSTANT_ALPHA,[df]:i.ONE_MINUS_CONSTANT_ALPHA};function Zt(L,ct,$,ht,pt,nt,At,Mt,ue,Kt){if(L===jn){g===!0&&(bt(i.BLEND),g=!1);return}if(g===!1&&(tt(i.BLEND),g=!0),L!==Ba){if(L!==m||Kt!==P){if((M!==si||E!==si)&&(i.blendEquation(i.FUNC_ADD),M=si,E=si),Kt)switch(L){case fn:i.blendFuncSeparate(i.ONE,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case Pi:i.blendFunc(i.ONE,i.ONE);break;case Xs:i.blendFuncSeparate(i.ZERO,i.ONE_MINUS_SRC_COLOR,i.ZERO,i.ONE);break;case qs:i.blendFuncSeparate(i.DST_COLOR,i.ONE_MINUS_SRC_ALPHA,i.ZERO,i.ONE);break;default:It("WebGLState: Invalid blending: ",L);break}else switch(L){case fn:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE_MINUS_SRC_ALPHA,i.ONE,i.ONE_MINUS_SRC_ALPHA);break;case Pi:i.blendFuncSeparate(i.SRC_ALPHA,i.ONE,i.ONE,i.ONE);break;case Xs:It("WebGLState: SubtractiveBlending requires material.premultipliedAlpha = true");break;case qs:It("WebGLState: MultiplyBlending requires material.premultipliedAlpha = true");break;default:It("WebGLState: Invalid blending: ",L);break}S=null,b=null,T=null,C=null,y.set(0,0,0),A=0,m=L,P=Kt}return}pt=pt||ct,nt=nt||$,At=At||ht,(ct!==M||pt!==E)&&(i.blendEquationSeparate(Le[ct],Le[pt]),M=ct,E=pt),($!==S||ht!==b||nt!==T||At!==C)&&(i.blendFuncSeparate(zt[$],zt[ht],zt[nt],zt[At]),S=$,b=ht,T=nt,C=At),(Mt.equals(y)===!1||ue!==A)&&(i.blendColor(Mt.r,Mt.g,Mt.b,ue),y.copy(Mt),A=ue),m=L,P=!1}function he(L,ct){L.side===Se?bt(i.CULL_FACE):tt(i.CULL_FACE);let $=L.side===Ke;ct&&($=!$),jt($),L.blending===fn&&L.transparent===!1?Zt(jn):Zt(L.blending,L.blendEquation,L.blendSrc,L.blendDst,L.blendEquationAlpha,L.blendSrcAlpha,L.blendDstAlpha,L.blendColor,L.blendAlpha,L.premultipliedAlpha),o.setFunc(L.depthFunc),o.setTest(L.depthTest),o.setMask(L.depthWrite),s.setMask(L.colorWrite);let ht=L.stencilWrite;a.setTest(ht),ht&&(a.setMask(L.stencilWriteMask),a.setFunc(L.stencilFunc,L.stencilRef,L.stencilFuncMask),a.setOp(L.stencilFail,L.stencilZFail,L.stencilZPass)),nn(L.polygonOffset,L.polygonOffsetFactor,L.polygonOffsetUnits),L.alphaToCoverage===!0?tt(i.SAMPLE_ALPHA_TO_COVERAGE):bt(i.SAMPLE_ALPHA_TO_COVERAGE)}function jt(L){F!==L&&(L?i.frontFace(i.CW):i.frontFace(i.CCW),F=L)}function be(L){L!==Yd?(tt(i.CULL_FACE),L!==N&&(L===uh?i.cullFace(i.BACK):L===Zd?i.cullFace(i.FRONT):i.cullFace(i.FRONT_AND_BACK))):bt(i.CULL_FACE),N=L}function Ne(L){L!==z&&(j&&i.lineWidth(L),z=L)}function nn(L,ct,$){L?(tt(i.POLYGON_OFFSET_FILL),(D!==ct||B!==$)&&(D=ct,B=$,o.getReversed()&&(ct=-ct),i.polygonOffset(ct,$))):bt(i.POLYGON_OFFSET_FILL)}function ve(L){L?tt(i.SCISSOR_TEST):bt(i.SCISSOR_TEST)}function Re(L){L===void 0&&(L=i.TEXTURE0+W-1),J!==L&&(i.activeTexture(L),J=L)}function O(L,ct,$){$===void 0&&(J===null?$=i.TEXTURE0+W-1:$=J);let ht=et[$];ht===void 0&&(ht={type:void 0,texture:void 0},et[$]=ht),(ht.type!==L||ht.texture!==ct)&&(J!==$&&(i.activeTexture($),J=$),i.bindTexture(L,ct||Y[L]),ht.type=L,ht.texture=ct)}function Ge(){let L=et[J];L!==void 0&&L.type!==void 0&&(i.bindTexture(L.type,null),L.type=void 0,L.texture=void 0)}function ee(){try{i.compressedTexImage2D(...arguments)}catch(L){It("WebGLState:",L)}}function R(){try{i.compressedTexImage3D(...arguments)}catch(L){It("WebGLState:",L)}}function x(){try{i.texSubImage2D(...arguments)}catch(L){It("WebGLState:",L)}}function U(){try{i.texSubImage3D(...arguments)}catch(L){It("WebGLState:",L)}}function V(){try{i.compressedTexSubImage2D(...arguments)}catch(L){It("WebGLState:",L)}}function q(){try{i.compressedTexSubImage3D(...arguments)}catch(L){It("WebGLState:",L)}}function rt(){try{i.texStorage2D(...arguments)}catch(L){It("WebGLState:",L)}}function ot(){try{i.texStorage3D(...arguments)}catch(L){It("WebGLState:",L)}}function Z(){try{i.texImage2D(...arguments)}catch(L){It("WebGLState:",L)}}function K(){try{i.texImage3D(...arguments)}catch(L){It("WebGLState:",L)}}function at(L){return d[L]!==void 0?d[L]:i.getParameter(L)}function Et(L,ct){d[L]!==ct&&(i.pixelStorei(L,ct),d[L]=ct)}function ut(L){ce.equals(L)===!1&&(i.scissor(L.x,L.y,L.z,L.w),ce.copy(L))}function lt(L){qt.equals(L)===!1&&(i.viewport(L.x,L.y,L.z,L.w),qt.copy(L))}function Tt(L,ct){let $=c.get(ct);$===void 0&&($=new WeakMap,c.set(ct,$));let ht=$.get(L);ht===void 0&&(ht=i.getUniformBlockIndex(ct,L.name),$.set(L,ht))}function Pt(L,ct){let ht=c.get(ct).get(L);l.get(ct)!==ht&&(i.uniformBlockBinding(ct,ht,L.__bindingPointIndex),l.set(ct,ht))}function Ut(){i.disable(i.BLEND),i.disable(i.CULL_FACE),i.disable(i.DEPTH_TEST),i.disable(i.POLYGON_OFFSET_FILL),i.disable(i.SCISSOR_TEST),i.disable(i.STENCIL_TEST),i.disable(i.SAMPLE_ALPHA_TO_COVERAGE),i.blendEquation(i.FUNC_ADD),i.blendFunc(i.ONE,i.ZERO),i.blendFuncSeparate(i.ONE,i.ZERO,i.ONE,i.ZERO),i.blendColor(0,0,0,0),i.colorMask(!0,!0,!0,!0),i.clearColor(0,0,0,0),i.depthMask(!0),i.depthFunc(i.LESS),o.setReversed(!1),i.clearDepth(1),i.stencilMask(4294967295),i.stencilFunc(i.ALWAYS,0,4294967295),i.stencilOp(i.KEEP,i.KEEP,i.KEEP),i.clearStencil(0),i.cullFace(i.BACK),i.frontFace(i.CCW),i.polygonOffset(0,0),i.activeTexture(i.TEXTURE0),i.bindFramebuffer(i.FRAMEBUFFER,null),i.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),i.bindFramebuffer(i.READ_FRAMEBUFFER,null),i.useProgram(null),i.lineWidth(1),i.scissor(0,0,i.canvas.width,i.canvas.height),i.viewport(0,0,i.canvas.width,i.canvas.height),i.pixelStorei(i.PACK_ALIGNMENT,4),i.pixelStorei(i.UNPACK_ALIGNMENT,4),i.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,!1),i.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!1),i.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,i.BROWSER_DEFAULT_WEBGL),i.pixelStorei(i.PACK_ROW_LENGTH,0),i.pixelStorei(i.PACK_SKIP_PIXELS,0),i.pixelStorei(i.PACK_SKIP_ROWS,0),i.pixelStorei(i.UNPACK_ROW_LENGTH,0),i.pixelStorei(i.UNPACK_IMAGE_HEIGHT,0),i.pixelStorei(i.UNPACK_SKIP_PIXELS,0),i.pixelStorei(i.UNPACK_SKIP_ROWS,0),i.pixelStorei(i.UNPACK_SKIP_IMAGES,0),h={},d={},J=null,et={},u={},f=new WeakMap,p=[],_=null,g=!1,m=null,M=null,S=null,b=null,E=null,T=null,C=null,y=new it(0,0,0),A=0,P=!1,F=null,N=null,z=null,D=null,B=null,ce.set(0,0,i.canvas.width,i.canvas.height),qt.set(0,0,i.canvas.width,i.canvas.height),s.reset(),o.reset(),a.reset()}return{buffers:{color:s,depth:o,stencil:a},enable:tt,disable:bt,bindFramebuffer:Ot,drawBuffers:gt,useProgram:Ht,setBlending:Zt,setMaterial:he,setFlipSided:jt,setCullFace:be,setLineWidth:Ne,setPolygonOffset:nn,setScissorTest:ve,activeTexture:Re,bindTexture:O,unbindTexture:Ge,compressedTexImage2D:ee,compressedTexImage3D:R,texImage2D:Z,texImage3D:K,pixelStorei:Et,getParameter:at,updateUBOMapping:Tt,uniformBlockBinding:Pt,texStorage2D:rt,texStorage3D:ot,texSubImage2D:x,texSubImage3D:U,compressedTexSubImage2D:V,compressedTexSubImage3D:q,scissor:ut,viewport:lt,reset:Ut}}function Dv(i,t,e,n,r,s,o){let a=t.has("WEBGL_multisampled_render_to_texture")?t.get("WEBGL_multisampled_render_to_texture"):null,l=typeof navigator>"u"?!1:/OculusBrowser/g.test(navigator.userAgent),c=new xt,h=new WeakMap,d=new Set,u,f=new WeakMap,p=!1;try{p=typeof OffscreenCanvas<"u"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function _(R,x){return p?new OffscreenCanvas(R,x):Ir("canvas")}function g(R,x,U){let V=1,q=ee(R);if((q.width>U||q.height>U)&&(V=U/Math.max(q.width,q.height)),V<1)if(typeof HTMLImageElement<"u"&&R instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&R instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&R instanceof ImageBitmap||typeof VideoFrame<"u"&&R instanceof VideoFrame){let rt=Math.floor(V*q.width),ot=Math.floor(V*q.height);u===void 0&&(u=_(rt,ot));let Z=x?_(rt,ot):u;return Z.width=rt,Z.height=ot,Z.getContext("2d").drawImage(R,0,0,rt,ot),Ct("WebGLRenderer: Texture has been resized from ("+q.width+"x"+q.height+") to ("+rt+"x"+ot+")."),Z}else return"data"in R&&Ct("WebGLRenderer: Image in DataTexture is too big ("+q.width+"x"+q.height+")."),R;return R}function m(R){return R.generateMipmaps}function M(R){i.generateMipmap(R)}function S(R){return R.isWebGLCubeRenderTarget?i.TEXTURE_CUBE_MAP:R.isWebGL3DRenderTarget?i.TEXTURE_3D:R.isWebGLArrayRenderTarget||R.isCompressedArrayTexture?i.TEXTURE_2D_ARRAY:i.TEXTURE_2D}function b(R,x,U,V,q,rt=!1){if(R!==null){if(i[R]!==void 0)return i[R];Ct("WebGLRenderer: Attempt to use non-existing WebGL internal format '"+R+"'")}let ot;V&&(ot=t.get("EXT_texture_norm16"),ot||Ct("WebGLRenderer: Unable to use normalized textures without EXT_texture_norm16 extension"));let Z=x;if(x===i.RED&&(U===i.FLOAT&&(Z=i.R32F),U===i.HALF_FLOAT&&(Z=i.R16F),U===i.UNSIGNED_BYTE&&(Z=i.R8),U===i.UNSIGNED_SHORT&&ot&&(Z=ot.R16_EXT),U===i.SHORT&&ot&&(Z=ot.R16_SNORM_EXT)),x===i.RED_INTEGER&&(U===i.UNSIGNED_BYTE&&(Z=i.R8UI),U===i.UNSIGNED_SHORT&&(Z=i.R16UI),U===i.UNSIGNED_INT&&(Z=i.R32UI),U===i.BYTE&&(Z=i.R8I),U===i.SHORT&&(Z=i.R16I),U===i.INT&&(Z=i.R32I)),x===i.RG&&(U===i.FLOAT&&(Z=i.RG32F),U===i.HALF_FLOAT&&(Z=i.RG16F),U===i.UNSIGNED_BYTE&&(Z=i.RG8),U===i.UNSIGNED_SHORT&&ot&&(Z=ot.RG16_EXT),U===i.SHORT&&ot&&(Z=ot.RG16_SNORM_EXT)),x===i.RG_INTEGER&&(U===i.UNSIGNED_BYTE&&(Z=i.RG8UI),U===i.UNSIGNED_SHORT&&(Z=i.RG16UI),U===i.UNSIGNED_INT&&(Z=i.RG32UI),U===i.BYTE&&(Z=i.RG8I),U===i.SHORT&&(Z=i.RG16I),U===i.INT&&(Z=i.RG32I)),x===i.RGB_INTEGER&&(U===i.UNSIGNED_BYTE&&(Z=i.RGB8UI),U===i.UNSIGNED_SHORT&&(Z=i.RGB16UI),U===i.UNSIGNED_INT&&(Z=i.RGB32UI),U===i.BYTE&&(Z=i.RGB8I),U===i.SHORT&&(Z=i.RGB16I),U===i.INT&&(Z=i.RGB32I)),x===i.RGBA_INTEGER&&(U===i.UNSIGNED_BYTE&&(Z=i.RGBA8UI),U===i.UNSIGNED_SHORT&&(Z=i.RGBA16UI),U===i.UNSIGNED_INT&&(Z=i.RGBA32UI),U===i.BYTE&&(Z=i.RGBA8I),U===i.SHORT&&(Z=i.RGBA16I),U===i.INT&&(Z=i.RGBA32I)),x===i.RGB&&(U===i.UNSIGNED_SHORT&&ot&&(Z=ot.RGB16_EXT),U===i.SHORT&&ot&&(Z=ot.RGB16_SNORM_EXT),U===i.UNSIGNED_INT_5_9_9_9_REV&&(Z=i.RGB9_E5),U===i.UNSIGNED_INT_10F_11F_11F_REV&&(Z=i.R11F_G11F_B10F)),x===i.RGBA){let K=rt?vs:Xt.getTransfer(q);U===i.FLOAT&&(Z=i.RGBA32F),U===i.HALF_FLOAT&&(Z=i.RGBA16F),U===i.UNSIGNED_BYTE&&(Z=K===te?i.SRGB8_ALPHA8:i.RGBA8),U===i.UNSIGNED_SHORT&&ot&&(Z=ot.RGBA16_EXT),U===i.SHORT&&ot&&(Z=ot.RGBA16_SNORM_EXT),U===i.UNSIGNED_SHORT_4_4_4_4&&(Z=i.RGBA4),U===i.UNSIGNED_SHORT_5_5_5_1&&(Z=i.RGB5_A1)}return(Z===i.R16F||Z===i.R32F||Z===i.RG16F||Z===i.RG32F||Z===i.RGBA16F||Z===i.RGBA32F)&&t.get("EXT_color_buffer_float"),Z}function E(R,x){let U;return R?x===null||x===Fn||x===Zr?U=i.DEPTH24_STENCIL8:x===On?U=i.DEPTH32F_STENCIL8:x===Yr&&(U=i.DEPTH24_STENCIL8,Ct("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):x===null||x===Fn||x===Zr?U=i.DEPTH_COMPONENT24:x===On?U=i.DEPTH_COMPONENT32F:x===Yr&&(U=i.DEPTH_COMPONENT16),U}function T(R,x){return m(R)===!0||R.isFramebufferTexture&&R.minFilter!==Be&&R.minFilter!==ye?Math.log2(Math.max(x.width,x.height))+1:R.mipmaps!==void 0&&R.mipmaps.length>0?R.mipmaps.length:R.isCompressedTexture&&Array.isArray(R.image)?x.mipmaps.length:1}function C(R){let x=R.target;x.removeEventListener("dispose",C),A(x),x.isVideoTexture&&h.delete(x),x.isHTMLTexture&&d.delete(x)}function y(R){let x=R.target;x.removeEventListener("dispose",y),F(x)}function A(R){let x=n.get(R);if(x.__webglInit===void 0)return;let U=R.source,V=f.get(U);if(V){let q=V[x.__cacheKey];q.usedTimes--,q.usedTimes===0&&P(R),Object.keys(V).length===0&&f.delete(U)}n.remove(R)}function P(R){let x=n.get(R);i.deleteTexture(x.__webglTexture);let U=R.source,V=f.get(U);delete V[x.__cacheKey],o.memory.textures--}function F(R){let x=n.get(R);if(R.depthTexture&&(R.depthTexture.dispose(),n.remove(R.depthTexture)),R.isWebGLCubeRenderTarget)for(let V=0;V<6;V++){if(Array.isArray(x.__webglFramebuffer[V]))for(let q=0;q<x.__webglFramebuffer[V].length;q++)i.deleteFramebuffer(x.__webglFramebuffer[V][q]);else i.deleteFramebuffer(x.__webglFramebuffer[V]);x.__webglDepthbuffer&&i.deleteRenderbuffer(x.__webglDepthbuffer[V])}else{if(Array.isArray(x.__webglFramebuffer))for(let V=0;V<x.__webglFramebuffer.length;V++)i.deleteFramebuffer(x.__webglFramebuffer[V]);else i.deleteFramebuffer(x.__webglFramebuffer);if(x.__webglDepthbuffer&&i.deleteRenderbuffer(x.__webglDepthbuffer),x.__webglMultisampledFramebuffer&&i.deleteFramebuffer(x.__webglMultisampledFramebuffer),x.__webglColorRenderbuffer)for(let V=0;V<x.__webglColorRenderbuffer.length;V++)x.__webglColorRenderbuffer[V]&&i.deleteRenderbuffer(x.__webglColorRenderbuffer[V]);x.__webglDepthRenderbuffer&&i.deleteRenderbuffer(x.__webglDepthRenderbuffer)}let U=R.textures;for(let V=0,q=U.length;V<q;V++){let rt=n.get(U[V]);rt.__webglTexture&&(i.deleteTexture(rt.__webglTexture),o.memory.textures--),n.remove(U[V])}n.remove(R)}let N=0;function z(){N=0}function D(){return N}function B(R){N=R}function W(){let R=N;return R>=r.maxTextures&&Ct("WebGLTextures: Trying to use "+(R+1)+" texture units while this GPU supports only "+r.maxTextures),N+=1,R}function j(R){let x=[];return x.push(R.wrapS),x.push(R.wrapT),x.push(R.wrapR||0),x.push(R.magFilter),x.push(R.minFilter),x.push(R.anisotropy),x.push(R.internalFormat),x.push(R.format),x.push(R.type),x.push(R.generateMipmaps),x.push(R.premultiplyAlpha),x.push(R.flipY),x.push(R.unpackAlignment),x.push(R.colorSpace),x.join()}function Q(R,x){let U=n.get(R);if(R.isVideoTexture&&O(R),R.isRenderTargetTexture===!1&&R.isExternalTexture!==!0&&R.version>0&&U.__version!==R.version){let V=R.image;if(V===null)Ct("WebGLRenderer: Texture marked for update but no image data found.");else if(V.complete===!1)Ct("WebGLRenderer: Texture marked for update but image is incomplete");else{bt(U,R,x);return}}else R.isExternalTexture&&(U.__webglTexture=R.sourceTexture?R.sourceTexture:null);e.bindTexture(i.TEXTURE_2D,U.__webglTexture,i.TEXTURE0+x)}function X(R,x){let U=n.get(R);if(R.isRenderTargetTexture===!1&&R.version>0&&U.__version!==R.version){bt(U,R,x);return}else R.isExternalTexture&&(U.__webglTexture=R.sourceTexture?R.sourceTexture:null);e.bindTexture(i.TEXTURE_2D_ARRAY,U.__webglTexture,i.TEXTURE0+x)}function J(R,x){let U=n.get(R);if(R.isRenderTargetTexture===!1&&R.version>0&&U.__version!==R.version){bt(U,R,x);return}e.bindTexture(i.TEXTURE_3D,U.__webglTexture,i.TEXTURE0+x)}function et(R,x){let U=n.get(R);if(R.isCubeDepthTexture!==!0&&R.version>0&&U.__version!==R.version){Ot(U,R,x);return}e.bindTexture(i.TEXTURE_CUBE_MAP,U.__webglTexture,i.TEXTURE0+x)}let Rt={[la]:i.REPEAT,[zn]:i.CLAMP_TO_EDGE,[ca]:i.MIRRORED_REPEAT},wt={[Be]:i.NEAREST,[mf]:i.NEAREST_MIPMAP_NEAREST,[Zs]:i.NEAREST_MIPMAP_LINEAR,[ye]:i.LINEAR,[Ga]:i.LINEAR_MIPMAP_NEAREST,[yn]:i.LINEAR_MIPMAP_LINEAR},ce={[xf]:i.NEVER,[Sf]:i.ALWAYS,[bf]:i.LESS,[wl]:i.LEQUAL,[yf]:i.EQUAL,[Al]:i.GEQUAL,[vf]:i.GREATER,[Mf]:i.NOTEQUAL};function qt(R,x){if(x.type===On&&t.has("OES_texture_float_linear")===!1&&(x.magFilter===ye||x.magFilter===Ga||x.magFilter===Zs||x.magFilter===yn||x.minFilter===ye||x.minFilter===Ga||x.minFilter===Zs||x.minFilter===yn)&&Ct("WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."),i.texParameteri(R,i.TEXTURE_WRAP_S,Rt[x.wrapS]),i.texParameteri(R,i.TEXTURE_WRAP_T,Rt[x.wrapT]),(R===i.TEXTURE_3D||R===i.TEXTURE_2D_ARRAY)&&i.texParameteri(R,i.TEXTURE_WRAP_R,Rt[x.wrapR]),i.texParameteri(R,i.TEXTURE_MAG_FILTER,wt[x.magFilter]),i.texParameteri(R,i.TEXTURE_MIN_FILTER,wt[x.minFilter]),x.compareFunction&&(i.texParameteri(R,i.TEXTURE_COMPARE_MODE,i.COMPARE_REF_TO_TEXTURE),i.texParameteri(R,i.TEXTURE_COMPARE_FUNC,ce[x.compareFunction])),t.has("EXT_texture_filter_anisotropic")===!0){if(x.magFilter===Be||x.minFilter!==Zs&&x.minFilter!==yn||x.type===On&&t.has("OES_texture_float_linear")===!1)return;if(x.anisotropy>1||n.get(x).__currentAnisotropy){let U=t.get("EXT_texture_filter_anisotropic");i.texParameterf(R,U.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(x.anisotropy,r.getMaxAnisotropy())),n.get(x).__currentAnisotropy=x.anisotropy}}}function Jt(R,x){let U=!1;R.__webglInit===void 0&&(R.__webglInit=!0,x.addEventListener("dispose",C));let V=x.source,q=f.get(V);q===void 0&&(q={},f.set(V,q));let rt=j(x);if(rt!==R.__cacheKey){q[rt]===void 0&&(q[rt]={texture:i.createTexture(),usedTimes:0},o.memory.textures++,U=!0),q[rt].usedTimes++;let ot=q[R.__cacheKey];ot!==void 0&&(q[R.__cacheKey].usedTimes--,ot.usedTimes===0&&P(x)),R.__cacheKey=rt,R.__webglTexture=q[rt].texture}return U}function Y(R,x,U){return Math.floor(Math.floor(R/U)/x)}function tt(R,x,U,V){let rt=R.updateRanges;if(rt.length===0)e.texSubImage2D(i.TEXTURE_2D,0,0,0,x.width,x.height,U,V,x.data);else{rt.sort((Et,ut)=>Et.start-ut.start);let ot=0;for(let Et=1;Et<rt.length;Et++){let ut=rt[ot],lt=rt[Et],Tt=ut.start+ut.count,Pt=Y(lt.start,x.width,4),Ut=Y(ut.start,x.width,4);lt.start<=Tt+1&&Pt===Ut&&Y(lt.start+lt.count-1,x.width,4)===Pt?ut.count=Math.max(ut.count,lt.start+lt.count-ut.start):(++ot,rt[ot]=lt)}rt.length=ot+1;let Z=e.getParameter(i.UNPACK_ROW_LENGTH),K=e.getParameter(i.UNPACK_SKIP_PIXELS),at=e.getParameter(i.UNPACK_SKIP_ROWS);e.pixelStorei(i.UNPACK_ROW_LENGTH,x.width);for(let Et=0,ut=rt.length;Et<ut;Et++){let lt=rt[Et],Tt=Math.floor(lt.start/4),Pt=Math.ceil(lt.count/4),Ut=Tt%x.width,L=Math.floor(Tt/x.width),ct=Pt,$=1;e.pixelStorei(i.UNPACK_SKIP_PIXELS,Ut),e.pixelStorei(i.UNPACK_SKIP_ROWS,L),e.texSubImage2D(i.TEXTURE_2D,0,Ut,L,ct,$,U,V,x.data)}R.clearUpdateRanges(),e.pixelStorei(i.UNPACK_ROW_LENGTH,Z),e.pixelStorei(i.UNPACK_SKIP_PIXELS,K),e.pixelStorei(i.UNPACK_SKIP_ROWS,at)}}function bt(R,x,U){let V=i.TEXTURE_2D;(x.isDataArrayTexture||x.isCompressedArrayTexture)&&(V=i.TEXTURE_2D_ARRAY),x.isData3DTexture&&(V=i.TEXTURE_3D);let q=Jt(R,x),rt=x.source;e.bindTexture(V,R.__webglTexture,i.TEXTURE0+U);let ot=n.get(rt);if(rt.version!==ot.__version||q===!0){if(e.activeTexture(i.TEXTURE0+U),(typeof ImageBitmap<"u"&&x.image instanceof ImageBitmap)===!1){let $=Xt.getPrimaries(Xt.workingColorSpace),ht=x.colorSpace===oi?null:Xt.getPrimaries(x.colorSpace),pt=x.colorSpace===oi||$===ht?i.NONE:i.BROWSER_DEFAULT_WEBGL;e.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,x.flipY),e.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,x.premultiplyAlpha),e.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,pt)}e.pixelStorei(i.UNPACK_ALIGNMENT,x.unpackAlignment);let K=g(x.image,!1,r.maxTextureSize);K=Ge(x,K);let at=s.convert(x.format,x.colorSpace),Et=s.convert(x.type),ut=b(x.internalFormat,at,Et,x.normalized,x.colorSpace,x.isVideoTexture);qt(V,x);let lt,Tt=x.mipmaps,Pt=x.isVideoTexture!==!0,Ut=ot.__version===void 0||q===!0,L=rt.dataReady,ct=T(x,K);if(x.isDepthTexture)ut=E(x.format===Li,x.type),Ut&&(Pt?e.texStorage2D(i.TEXTURE_2D,1,ut,K.width,K.height):e.texImage2D(i.TEXTURE_2D,0,ut,K.width,K.height,0,at,Et,null));else if(x.isDataTexture)if(Tt.length>0){Pt&&Ut&&e.texStorage2D(i.TEXTURE_2D,ct,ut,Tt[0].width,Tt[0].height);for(let $=0,ht=Tt.length;$<ht;$++)lt=Tt[$],Pt?L&&e.texSubImage2D(i.TEXTURE_2D,$,0,0,lt.width,lt.height,at,Et,lt.data):e.texImage2D(i.TEXTURE_2D,$,ut,lt.width,lt.height,0,at,Et,lt.data);x.generateMipmaps=!1}else Pt?(Ut&&e.texStorage2D(i.TEXTURE_2D,ct,ut,K.width,K.height),L&&tt(x,K,at,Et)):e.texImage2D(i.TEXTURE_2D,0,ut,K.width,K.height,0,at,Et,K.data);else if(x.isCompressedTexture)if(x.isCompressedArrayTexture){Pt&&Ut&&e.texStorage3D(i.TEXTURE_2D_ARRAY,ct,ut,Tt[0].width,Tt[0].height,K.depth);for(let $=0,ht=Tt.length;$<ht;$++)if(lt=Tt[$],x.format!==vn)if(at!==null)if(Pt){if(L)if(x.layerUpdates.size>0){let pt=Hh(lt.width,lt.height,x.format,x.type);for(let nt of x.layerUpdates){let At=lt.data.subarray(nt*pt/lt.data.BYTES_PER_ELEMENT,(nt+1)*pt/lt.data.BYTES_PER_ELEMENT);e.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,$,0,0,nt,lt.width,lt.height,1,at,At)}}else e.compressedTexSubImage3D(i.TEXTURE_2D_ARRAY,$,0,0,0,lt.width,lt.height,K.depth,at,lt.data)}else e.compressedTexImage3D(i.TEXTURE_2D_ARRAY,$,ut,lt.width,lt.height,K.depth,0,lt.data,0,0);else Ct("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else Pt?L&&e.texSubImage3D(i.TEXTURE_2D_ARRAY,$,0,0,0,lt.width,lt.height,K.depth,at,Et,lt.data):e.texImage3D(i.TEXTURE_2D_ARRAY,$,ut,lt.width,lt.height,K.depth,0,at,Et,lt.data);x.layerUpdates.size>0&&x.clearLayerUpdates()}else{Pt&&Ut&&e.texStorage2D(i.TEXTURE_2D,ct,ut,Tt[0].width,Tt[0].height);for(let $=0,ht=Tt.length;$<ht;$++)lt=Tt[$],x.format!==vn?at!==null?Pt?L&&e.compressedTexSubImage2D(i.TEXTURE_2D,$,0,0,lt.width,lt.height,at,lt.data):e.compressedTexImage2D(i.TEXTURE_2D,$,ut,lt.width,lt.height,0,lt.data):Ct("WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):Pt?L&&e.texSubImage2D(i.TEXTURE_2D,$,0,0,lt.width,lt.height,at,Et,lt.data):e.texImage2D(i.TEXTURE_2D,$,ut,lt.width,lt.height,0,at,Et,lt.data)}else if(x.isDataArrayTexture)if(Pt){if(Ut&&e.texStorage3D(i.TEXTURE_2D_ARRAY,ct,ut,K.width,K.height,K.depth),L)if(x.layerUpdates.size>0){let $=Hh(K.width,K.height,x.format,x.type);for(let ht of x.layerUpdates){let pt=K.data.subarray(ht*$/K.data.BYTES_PER_ELEMENT,(ht+1)*$/K.data.BYTES_PER_ELEMENT);e.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,ht,K.width,K.height,1,at,Et,pt)}x.clearLayerUpdates()}else e.texSubImage3D(i.TEXTURE_2D_ARRAY,0,0,0,0,K.width,K.height,K.depth,at,Et,K.data)}else e.texImage3D(i.TEXTURE_2D_ARRAY,0,ut,K.width,K.height,K.depth,0,at,Et,K.data);else if(x.isData3DTexture)Pt?(Ut&&e.texStorage3D(i.TEXTURE_3D,ct,ut,K.width,K.height,K.depth),L&&e.texSubImage3D(i.TEXTURE_3D,0,0,0,0,K.width,K.height,K.depth,at,Et,K.data)):e.texImage3D(i.TEXTURE_3D,0,ut,K.width,K.height,K.depth,0,at,Et,K.data);else if(x.isFramebufferTexture){if(Ut)if(Pt)e.texStorage2D(i.TEXTURE_2D,ct,ut,K.width,K.height);else{let $=K.width,ht=K.height;for(let pt=0;pt<ct;pt++)e.texImage2D(i.TEXTURE_2D,pt,ut,$,ht,0,at,Et,null),$>>=1,ht>>=1}}else if(x.isHTMLTexture){if("texElementImage2D"in i){let $=i.canvas;if($.hasAttribute("layoutsubtree")||$.setAttribute("layoutsubtree","true"),K.parentNode!==$){$.appendChild(K),d.add(x),$.onpaint=ht=>{let pt=ht.changedElements;for(let nt of d)pt.includes(nt.image)&&(nt.needsUpdate=!0)},$.requestPaint();return}if(i.texElementImage2D.length===3)i.texElementImage2D(i.TEXTURE_2D,i.RGBA8,K);else{let pt=i.RGBA,nt=i.RGBA,At=i.UNSIGNED_BYTE;i.texElementImage2D(i.TEXTURE_2D,0,pt,nt,At,K)}i.texParameteri(i.TEXTURE_2D,i.TEXTURE_MIN_FILTER,i.LINEAR),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_WRAP_S,i.CLAMP_TO_EDGE),i.texParameteri(i.TEXTURE_2D,i.TEXTURE_WRAP_T,i.CLAMP_TO_EDGE)}}else if(Tt.length>0){if(Pt&&Ut){let $=ee(Tt[0]);e.texStorage2D(i.TEXTURE_2D,ct,ut,$.width,$.height)}for(let $=0,ht=Tt.length;$<ht;$++)lt=Tt[$],Pt?L&&e.texSubImage2D(i.TEXTURE_2D,$,0,0,at,Et,lt):e.texImage2D(i.TEXTURE_2D,$,ut,at,Et,lt);x.generateMipmaps=!1}else if(Pt){if(Ut){let $=ee(K);e.texStorage2D(i.TEXTURE_2D,ct,ut,$.width,$.height)}L&&e.texSubImage2D(i.TEXTURE_2D,0,0,0,at,Et,K)}else e.texImage2D(i.TEXTURE_2D,0,ut,at,Et,K);m(x)&&M(V),ot.__version=rt.version,x.onUpdate&&x.onUpdate(x)}R.__version=x.version}function Ot(R,x,U){if(x.image.length!==6)return;let V=Jt(R,x),q=x.source;e.bindTexture(i.TEXTURE_CUBE_MAP,R.__webglTexture,i.TEXTURE0+U);let rt=n.get(q);if(q.version!==rt.__version||V===!0){e.activeTexture(i.TEXTURE0+U);let ot=Xt.getPrimaries(Xt.workingColorSpace),Z=x.colorSpace===oi?null:Xt.getPrimaries(x.colorSpace),K=x.colorSpace===oi||ot===Z?i.NONE:i.BROWSER_DEFAULT_WEBGL;e.pixelStorei(i.UNPACK_FLIP_Y_WEBGL,x.flipY),e.pixelStorei(i.UNPACK_PREMULTIPLY_ALPHA_WEBGL,x.premultiplyAlpha),e.pixelStorei(i.UNPACK_ALIGNMENT,x.unpackAlignment),e.pixelStorei(i.UNPACK_COLORSPACE_CONVERSION_WEBGL,K);let at=x.isCompressedTexture||x.image[0].isCompressedTexture,Et=x.image[0]&&x.image[0].isDataTexture,ut=[];for(let nt=0;nt<6;nt++)!at&&!Et?ut[nt]=g(x.image[nt],!0,r.maxCubemapSize):ut[nt]=Et?x.image[nt].image:x.image[nt],ut[nt]=Ge(x,ut[nt]);let lt=ut[0],Tt=s.convert(x.format,x.colorSpace),Pt=s.convert(x.type),Ut=b(x.internalFormat,Tt,Pt,x.normalized,x.colorSpace),L=x.isVideoTexture!==!0,ct=rt.__version===void 0||V===!0,$=q.dataReady,ht=T(x,lt);qt(i.TEXTURE_CUBE_MAP,x);let pt;if(at){L&&ct&&e.texStorage2D(i.TEXTURE_CUBE_MAP,ht,Ut,lt.width,lt.height);for(let nt=0;nt<6;nt++){pt=ut[nt].mipmaps;for(let At=0;At<pt.length;At++){let Mt=pt[At];x.format!==vn?Tt!==null?L?$&&e.compressedTexSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At,0,0,Mt.width,Mt.height,Tt,Mt.data):e.compressedTexImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At,Ut,Mt.width,Mt.height,0,Mt.data):Ct("WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):L?$&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At,0,0,Mt.width,Mt.height,Tt,Pt,Mt.data):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At,Ut,Mt.width,Mt.height,0,Tt,Pt,Mt.data)}}}else{if(pt=x.mipmaps,L&&ct){pt.length>0&&ht++;let nt=ee(ut[0]);e.texStorage2D(i.TEXTURE_CUBE_MAP,ht,Ut,nt.width,nt.height)}for(let nt=0;nt<6;nt++)if(Et){L?$&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,0,0,0,ut[nt].width,ut[nt].height,Tt,Pt,ut[nt].data):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,0,Ut,ut[nt].width,ut[nt].height,0,Tt,Pt,ut[nt].data);for(let At=0;At<pt.length;At++){let ue=pt[At].image[nt].image;L?$&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At+1,0,0,ue.width,ue.height,Tt,Pt,ue.data):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At+1,Ut,ue.width,ue.height,0,Tt,Pt,ue.data)}}else{L?$&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,0,0,0,Tt,Pt,ut[nt]):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,0,Ut,Tt,Pt,ut[nt]);for(let At=0;At<pt.length;At++){let Mt=pt[At];L?$&&e.texSubImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At+1,0,0,Tt,Pt,Mt.image[nt]):e.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+nt,At+1,Ut,Tt,Pt,Mt.image[nt])}}}m(x)&&M(i.TEXTURE_CUBE_MAP),rt.__version=q.version,x.onUpdate&&x.onUpdate(x)}R.__version=x.version}function gt(R,x,U,V,q,rt){let ot=s.convert(U.format,U.colorSpace),Z=s.convert(U.type),K=b(U.internalFormat,ot,Z,U.normalized,U.colorSpace),at=n.get(x),Et=n.get(U);if(Et.__renderTarget=x,!at.__hasExternalTextures){let ut=Math.max(1,x.width>>rt),lt=Math.max(1,x.height>>rt);q===i.TEXTURE_3D||q===i.TEXTURE_2D_ARRAY?e.texImage3D(q,rt,K,ut,lt,x.depth,0,ot,Z,null):e.texImage2D(q,rt,K,ut,lt,0,ot,Z,null)}e.bindFramebuffer(i.FRAMEBUFFER,R),Re(x)?a.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,V,q,Et.__webglTexture,0,ve(x)):(q===i.TEXTURE_2D||q>=i.TEXTURE_CUBE_MAP_POSITIVE_X&&q<=i.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&i.framebufferTexture2D(i.FRAMEBUFFER,V,q,Et.__webglTexture,rt),e.bindFramebuffer(i.FRAMEBUFFER,null)}function Ht(R,x,U){if(i.bindRenderbuffer(i.RENDERBUFFER,R),x.depthBuffer){let V=x.depthTexture,q=V&&V.isDepthTexture?V.type:null,rt=E(x.stencilBuffer,q),ot=x.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;Re(x)?a.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,ve(x),rt,x.width,x.height):U?i.renderbufferStorageMultisample(i.RENDERBUFFER,ve(x),rt,x.width,x.height):i.renderbufferStorage(i.RENDERBUFFER,rt,x.width,x.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,ot,i.RENDERBUFFER,R)}else{let V=x.textures;for(let q=0;q<V.length;q++){let rt=V[q],ot=s.convert(rt.format,rt.colorSpace),Z=s.convert(rt.type),K=b(rt.internalFormat,ot,Z,rt.normalized,rt.colorSpace);Re(x)?a.renderbufferStorageMultisampleEXT(i.RENDERBUFFER,ve(x),K,x.width,x.height):U?i.renderbufferStorageMultisample(i.RENDERBUFFER,ve(x),K,x.width,x.height):i.renderbufferStorage(i.RENDERBUFFER,K,x.width,x.height)}}i.bindRenderbuffer(i.RENDERBUFFER,null)}function Le(R,x,U){let V=x.isWebGLCubeRenderTarget===!0;if(e.bindFramebuffer(i.FRAMEBUFFER,R),!(x.depthTexture&&x.depthTexture.isDepthTexture))throw new Error("THREE.WebGLTextures: renderTarget.depthTexture must be an instance of THREE.DepthTexture.");let q=n.get(x.depthTexture);if(q.__renderTarget=x,(!q.__webglTexture||x.depthTexture.image.width!==x.width||x.depthTexture.image.height!==x.height)&&(x.depthTexture.image.width=x.width,x.depthTexture.image.height=x.height,x.depthTexture.needsUpdate=!0),V){if(q.__webglInit===void 0&&(q.__webglInit=!0,x.depthTexture.addEventListener("dispose",C)),q.__webglTexture===void 0){q.__webglTexture=i.createTexture(),e.bindTexture(i.TEXTURE_CUBE_MAP,q.__webglTexture),qt(i.TEXTURE_CUBE_MAP,x.depthTexture);let at=s.convert(x.depthTexture.format),Et=s.convert(x.depthTexture.type),ut;x.depthTexture.format===Gn?ut=i.DEPTH_COMPONENT24:x.depthTexture.format===Li&&(ut=i.DEPTH24_STENCIL8);for(let lt=0;lt<6;lt++)i.texImage2D(i.TEXTURE_CUBE_MAP_POSITIVE_X+lt,0,ut,x.width,x.height,0,at,Et,null)}}else Q(x.depthTexture,0);let rt=q.__webglTexture,ot=ve(x),Z=V?i.TEXTURE_CUBE_MAP_POSITIVE_X+U:i.TEXTURE_2D,K=x.depthTexture.format===Li?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;if(x.depthTexture.format===Gn)Re(x)?a.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,K,Z,rt,0,ot):i.framebufferTexture2D(i.FRAMEBUFFER,K,Z,rt,0);else if(x.depthTexture.format===Li)Re(x)?a.framebufferTexture2DMultisampleEXT(i.FRAMEBUFFER,K,Z,rt,0,ot):i.framebufferTexture2D(i.FRAMEBUFFER,K,Z,rt,0);else throw new Error("THREE.WebGLTextures: Unknown depthTexture format.")}function zt(R){let x=n.get(R),U=R.isWebGLCubeRenderTarget===!0;if(x.__boundDepthTexture!==R.depthTexture){let V=R.depthTexture;if(x.__depthDisposeCallback&&x.__depthDisposeCallback(),V){let q=()=>{delete x.__boundDepthTexture,delete x.__depthDisposeCallback,V.removeEventListener("dispose",q)};V.addEventListener("dispose",q),x.__depthDisposeCallback=q}x.__boundDepthTexture=V}if(R.depthTexture&&!x.__autoAllocateDepthBuffer)if(U)for(let V=0;V<6;V++)Le(x.__webglFramebuffer[V],R,V);else{let V=R.texture.mipmaps;V&&V.length>0?Le(x.__webglFramebuffer[0],R,0):Le(x.__webglFramebuffer,R,0)}else if(U){x.__webglDepthbuffer=[];for(let V=0;V<6;V++)if(e.bindFramebuffer(i.FRAMEBUFFER,x.__webglFramebuffer[V]),x.__webglDepthbuffer[V]===void 0)x.__webglDepthbuffer[V]=i.createRenderbuffer(),Ht(x.__webglDepthbuffer[V],R,!1);else{let q=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,rt=x.__webglDepthbuffer[V];i.bindRenderbuffer(i.RENDERBUFFER,rt),i.framebufferRenderbuffer(i.FRAMEBUFFER,q,i.RENDERBUFFER,rt)}}else{let V=R.texture.mipmaps;if(V&&V.length>0?e.bindFramebuffer(i.FRAMEBUFFER,x.__webglFramebuffer[0]):e.bindFramebuffer(i.FRAMEBUFFER,x.__webglFramebuffer),x.__webglDepthbuffer===void 0)x.__webglDepthbuffer=i.createRenderbuffer(),Ht(x.__webglDepthbuffer,R,!1);else{let q=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,rt=x.__webglDepthbuffer;i.bindRenderbuffer(i.RENDERBUFFER,rt),i.framebufferRenderbuffer(i.FRAMEBUFFER,q,i.RENDERBUFFER,rt)}}e.bindFramebuffer(i.FRAMEBUFFER,null)}function Zt(R,x,U){let V=n.get(R);x!==void 0&&gt(V.__webglFramebuffer,R,R.texture,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,0),U!==void 0&&zt(R)}function he(R){let x=R.texture,U=n.get(R),V=n.get(x);R.addEventListener("dispose",y);let q=R.textures,rt=R.isWebGLCubeRenderTarget===!0,ot=q.length>1;if(ot||(V.__webglTexture===void 0&&(V.__webglTexture=i.createTexture()),V.__version=x.version,o.memory.textures++),rt){U.__webglFramebuffer=[];for(let Z=0;Z<6;Z++)if(x.mipmaps&&x.mipmaps.length>0){U.__webglFramebuffer[Z]=[];for(let K=0;K<x.mipmaps.length;K++)U.__webglFramebuffer[Z][K]=i.createFramebuffer()}else U.__webglFramebuffer[Z]=i.createFramebuffer()}else{if(x.mipmaps&&x.mipmaps.length>0){U.__webglFramebuffer=[];for(let Z=0;Z<x.mipmaps.length;Z++)U.__webglFramebuffer[Z]=i.createFramebuffer()}else U.__webglFramebuffer=i.createFramebuffer();if(ot)for(let Z=0,K=q.length;Z<K;Z++){let at=n.get(q[Z]);at.__webglTexture===void 0&&(at.__webglTexture=i.createTexture(),o.memory.textures++)}if(R.samples>0&&Re(R)===!1){U.__webglMultisampledFramebuffer=i.createFramebuffer(),U.__webglColorRenderbuffer=[],e.bindFramebuffer(i.FRAMEBUFFER,U.__webglMultisampledFramebuffer);for(let Z=0;Z<q.length;Z++){let K=q[Z];U.__webglColorRenderbuffer[Z]=i.createRenderbuffer(),i.bindRenderbuffer(i.RENDERBUFFER,U.__webglColorRenderbuffer[Z]);let at=s.convert(K.format,K.colorSpace),Et=s.convert(K.type),ut=b(K.internalFormat,at,Et,K.normalized,K.colorSpace,R.isXRRenderTarget===!0),lt=ve(R);i.renderbufferStorageMultisample(i.RENDERBUFFER,lt,ut,R.width,R.height),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+Z,i.RENDERBUFFER,U.__webglColorRenderbuffer[Z])}i.bindRenderbuffer(i.RENDERBUFFER,null),R.depthBuffer&&(U.__webglDepthRenderbuffer=i.createRenderbuffer(),Ht(U.__webglDepthRenderbuffer,R,!0)),e.bindFramebuffer(i.FRAMEBUFFER,null)}}if(rt){e.bindTexture(i.TEXTURE_CUBE_MAP,V.__webglTexture),qt(i.TEXTURE_CUBE_MAP,x);for(let Z=0;Z<6;Z++)if(x.mipmaps&&x.mipmaps.length>0)for(let K=0;K<x.mipmaps.length;K++)gt(U.__webglFramebuffer[Z][K],R,x,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+Z,K);else gt(U.__webglFramebuffer[Z],R,x,i.COLOR_ATTACHMENT0,i.TEXTURE_CUBE_MAP_POSITIVE_X+Z,0);m(x)&&M(i.TEXTURE_CUBE_MAP),e.unbindTexture()}else if(ot){for(let Z=0,K=q.length;Z<K;Z++){let at=q[Z],Et=n.get(at),ut=i.TEXTURE_2D;(R.isWebGL3DRenderTarget||R.isWebGLArrayRenderTarget)&&(ut=R.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),e.bindTexture(ut,Et.__webglTexture),qt(ut,at),gt(U.__webglFramebuffer,R,at,i.COLOR_ATTACHMENT0+Z,ut,0),m(at)&&M(ut)}e.unbindTexture()}else{let Z=i.TEXTURE_2D;if((R.isWebGL3DRenderTarget||R.isWebGLArrayRenderTarget)&&(Z=R.isWebGL3DRenderTarget?i.TEXTURE_3D:i.TEXTURE_2D_ARRAY),e.bindTexture(Z,V.__webglTexture),qt(Z,x),x.mipmaps&&x.mipmaps.length>0)for(let K=0;K<x.mipmaps.length;K++)gt(U.__webglFramebuffer[K],R,x,i.COLOR_ATTACHMENT0,Z,K);else gt(U.__webglFramebuffer,R,x,i.COLOR_ATTACHMENT0,Z,0);m(x)&&M(Z),e.unbindTexture()}R.depthBuffer&&zt(R)}function jt(R){let x=R.textures;for(let U=0,V=x.length;U<V;U++){let q=x[U];if(m(q)){let rt=S(R),ot=n.get(q).__webglTexture;e.bindTexture(rt,ot),M(rt),e.unbindTexture()}}}let be=[],Ne=[];function nn(R){if(R.samples>0){if(Re(R)===!1){let x=R.textures,U=R.width,V=R.height,q=i.COLOR_BUFFER_BIT,rt=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT,ot=n.get(R),Z=x.length>1;if(Z)for(let at=0;at<x.length;at++)e.bindFramebuffer(i.FRAMEBUFFER,ot.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+at,i.RENDERBUFFER,null),e.bindFramebuffer(i.FRAMEBUFFER,ot.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+at,i.TEXTURE_2D,null,0);e.bindFramebuffer(i.READ_FRAMEBUFFER,ot.__webglMultisampledFramebuffer);let K=R.texture.mipmaps;K&&K.length>0?e.bindFramebuffer(i.DRAW_FRAMEBUFFER,ot.__webglFramebuffer[0]):e.bindFramebuffer(i.DRAW_FRAMEBUFFER,ot.__webglFramebuffer);for(let at=0;at<x.length;at++){if(R.resolveDepthBuffer&&(R.depthBuffer&&(q|=i.DEPTH_BUFFER_BIT),R.stencilBuffer&&R.resolveStencilBuffer&&(q|=i.STENCIL_BUFFER_BIT)),Z){i.framebufferRenderbuffer(i.READ_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.RENDERBUFFER,ot.__webglColorRenderbuffer[at]);let Et=n.get(x[at]).__webglTexture;i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0,i.TEXTURE_2D,Et,0)}i.blitFramebuffer(0,0,U,V,0,0,U,V,q,i.NEAREST),l===!0&&(be.length=0,Ne.length=0,be.push(i.COLOR_ATTACHMENT0+at),R.depthBuffer&&R.storeMultisampledDepthBuffer===!1&&(be.push(rt),Ne.push(rt),i.invalidateFramebuffer(i.DRAW_FRAMEBUFFER,Ne)),i.invalidateFramebuffer(i.READ_FRAMEBUFFER,be))}if(e.bindFramebuffer(i.READ_FRAMEBUFFER,null),e.bindFramebuffer(i.DRAW_FRAMEBUFFER,null),Z)for(let at=0;at<x.length;at++){e.bindFramebuffer(i.FRAMEBUFFER,ot.__webglMultisampledFramebuffer),i.framebufferRenderbuffer(i.FRAMEBUFFER,i.COLOR_ATTACHMENT0+at,i.RENDERBUFFER,ot.__webglColorRenderbuffer[at]);let Et=n.get(x[at]).__webglTexture;e.bindFramebuffer(i.FRAMEBUFFER,ot.__webglFramebuffer),i.framebufferTexture2D(i.DRAW_FRAMEBUFFER,i.COLOR_ATTACHMENT0+at,i.TEXTURE_2D,Et,0)}e.bindFramebuffer(i.DRAW_FRAMEBUFFER,ot.__webglMultisampledFramebuffer)}else if(R.depthBuffer&&R.storeMultisampledDepthBuffer===!1&&l){let x=R.stencilBuffer?i.DEPTH_STENCIL_ATTACHMENT:i.DEPTH_ATTACHMENT;i.invalidateFramebuffer(i.DRAW_FRAMEBUFFER,[x])}}}function ve(R){return Math.min(r.maxSamples,R.samples)}function Re(R){let x=n.get(R);return R.samples>0&&t.has("WEBGL_multisampled_render_to_texture")===!0&&x.__useRenderToTexture!==!1}function O(R){let x=o.render.frame;h.get(R)!==x&&(h.set(R,x),R.update())}function Ge(R,x){let U=R.colorSpace,V=R.format,q=R.type;return R.isCompressedTexture===!0||R.isVideoTexture===!0||U!==ys&&U!==oi&&(Xt.getTransfer(U)===te?(V!==vn||q!==pn)&&Ct("WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):It("WebGLTextures: Unsupported texture color space:",U)),x}function ee(R){return typeof HTMLImageElement<"u"&&R instanceof HTMLImageElement?(c.width=R.naturalWidth||R.width,c.height=R.naturalHeight||R.height):typeof VideoFrame<"u"&&R instanceof VideoFrame?(c.width=R.displayWidth,c.height=R.displayHeight):(c.width=R.width,c.height=R.height),c}this.allocateTextureUnit=W,this.resetTextureUnits=z,this.getTextureUnits=D,this.setTextureUnits=B,this.setTexture2D=Q,this.setTexture2DArray=X,this.setTexture3D=J,this.setTextureCube=et,this.rebindTextures=Zt,this.setupRenderTarget=he,this.updateRenderTargetMipmap=jt,this.updateMultisampleRenderTarget=nn,this.setupDepthRenderbuffer=zt,this.setupFrameBufferTexture=gt,this.useMultisampledRTT=Re,this.isReversedDepthBuffer=function(){return e.buffers.depth.getReversed()}}function Fv(i,t){function e(n,r=oi){let s,o=Xt.getTransfer(r);if(n===pn)return i.UNSIGNED_BYTE;if(n===ja)return i.UNSIGNED_SHORT_4_4_4_4;if(n===Xa)return i.UNSIGNED_SHORT_5_5_5_1;if(n===Th)return i.UNSIGNED_INT_5_9_9_9_REV;if(n===wh)return i.UNSIGNED_INT_10F_11F_11F_REV;if(n===Sh)return i.BYTE;if(n===Eh)return i.SHORT;if(n===Yr)return i.UNSIGNED_SHORT;if(n===Wa)return i.INT;if(n===Fn)return i.UNSIGNED_INT;if(n===On)return i.FLOAT;if(n===Nn)return i.HALF_FLOAT;if(n===Ah)return i.ALPHA;if(n===Rh)return i.RGB;if(n===vn)return i.RGBA;if(n===Gn)return i.DEPTH_COMPONENT;if(n===Li)return i.DEPTH_STENCIL;if(n===Ch)return i.RED;if(n===qa)return i.RED_INTEGER;if(n===Di)return i.RG;if(n===Ya)return i.RG_INTEGER;if(n===Za)return i.RGBA_INTEGER;if(n===$s||n===Js||n===Ks||n===Qs)if(o===te)if(s=t.get("WEBGL_compressed_texture_s3tc_srgb"),s!==null){if(n===$s)return s.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(n===Js)return s.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(n===Ks)return s.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(n===Qs)return s.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(s=t.get("WEBGL_compressed_texture_s3tc"),s!==null){if(n===$s)return s.COMPRESSED_RGB_S3TC_DXT1_EXT;if(n===Js)return s.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(n===Ks)return s.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(n===Qs)return s.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(n===$a||n===Ja||n===Ka||n===Qa)if(s=t.get("WEBGL_compressed_texture_pvrtc"),s!==null){if(n===$a)return s.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(n===Ja)return s.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(n===Ka)return s.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(n===Qa)return s.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(n===tl||n===el||n===nl||n===il||n===rl||n===to||n===sl)if(s=t.get("WEBGL_compressed_texture_etc"),s!==null){if(n===tl||n===el)return o===te?s.COMPRESSED_SRGB8_ETC2:s.COMPRESSED_RGB8_ETC2;if(n===nl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:s.COMPRESSED_RGBA8_ETC2_EAC;if(n===il)return s.COMPRESSED_R11_EAC;if(n===rl)return s.COMPRESSED_SIGNED_R11_EAC;if(n===to)return s.COMPRESSED_RG11_EAC;if(n===sl)return s.COMPRESSED_SIGNED_RG11_EAC}else return null;if(n===ol||n===al||n===ll||n===cl||n===hl||n===ul||n===dl||n===fl||n===pl||n===ml||n===gl||n===_l||n===xl||n===bl)if(s=t.get("WEBGL_compressed_texture_astc"),s!==null){if(n===ol)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:s.COMPRESSED_RGBA_ASTC_4x4_KHR;if(n===al)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:s.COMPRESSED_RGBA_ASTC_5x4_KHR;if(n===ll)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:s.COMPRESSED_RGBA_ASTC_5x5_KHR;if(n===cl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:s.COMPRESSED_RGBA_ASTC_6x5_KHR;if(n===hl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:s.COMPRESSED_RGBA_ASTC_6x6_KHR;if(n===ul)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:s.COMPRESSED_RGBA_ASTC_8x5_KHR;if(n===dl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:s.COMPRESSED_RGBA_ASTC_8x6_KHR;if(n===fl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:s.COMPRESSED_RGBA_ASTC_8x8_KHR;if(n===pl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:s.COMPRESSED_RGBA_ASTC_10x5_KHR;if(n===ml)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:s.COMPRESSED_RGBA_ASTC_10x6_KHR;if(n===gl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:s.COMPRESSED_RGBA_ASTC_10x8_KHR;if(n===_l)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:s.COMPRESSED_RGBA_ASTC_10x10_KHR;if(n===xl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:s.COMPRESSED_RGBA_ASTC_12x10_KHR;if(n===bl)return o===te?s.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:s.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(n===yl||n===vl||n===Ml)if(s=t.get("EXT_texture_compression_bptc"),s!==null){if(n===yl)return o===te?s.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:s.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(n===vl)return s.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(n===Ml)return s.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(n===Sl||n===El||n===eo||n===Tl)if(s=t.get("EXT_texture_compression_rgtc"),s!==null){if(n===Sl)return s.COMPRESSED_RED_RGTC1_EXT;if(n===El)return s.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(n===eo)return s.COMPRESSED_RED_GREEN_RGTC2_EXT;if(n===Tl)return s.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return n===Zr?i.UNSIGNED_INT_24_8:i[n]!==void 0?i[n]:null}return{convert:e}}var Ov=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,Nv=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`,tu=class{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(t,e){if(this.texture===null){let n=new Ps(t.texture);(t.depthNear!==e.depthNear||t.depthFar!==e.depthFar)&&(this.depthNear=t.depthNear,this.depthFar=t.depthFar),this.texture=n}}getMesh(t){if(this.texture!==null&&this.mesh===null){let e=t.cameras[0].viewport,n=new xe({vertexShader:Ov,fragmentShader:Nv,uniforms:{depthColor:{value:this.texture},depthWidth:{value:e.z},depthHeight:{value:e.w}}});this.mesh=new Wt(new ln(20,20),n)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}},eu=class extends Wn{constructor(t,e){super();let n=this,r=null,s=1,o=null,a="local-floor",l=1,c=null,h=null,d=null,u=null,f=null,p=null,_=typeof XRWebGLBinding<"u",g=new tu,m={},M=e.getContextAttributes(),S=null,b=null,E=[],T=[],C=new xt,y=null,A=null,P=new Je;P.viewport=new ie;let F=new Je;F.viewport=new ie;let N=[P,F],z=new Ua,D=null,B=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(Y){let tt=E[Y];return tt===void 0&&(tt=new Or,E[Y]=tt),tt.getTargetRaySpace()},this.getControllerGrip=function(Y){let tt=E[Y];return tt===void 0&&(tt=new Or,E[Y]=tt),tt.getGripSpace()},this.getHand=function(Y){let tt=E[Y];return tt===void 0&&(tt=new Or,E[Y]=tt),tt.getHandSpace()};function W(Y){let tt=T.indexOf(Y.inputSource);if(tt===-1)return;let bt=E[tt];bt!==void 0&&(bt.update(Y.inputSource,Y.frame,c||o),bt.dispatchEvent({type:Y.type,data:Y.inputSource}))}function j(){r.removeEventListener("select",W),r.removeEventListener("selectstart",W),r.removeEventListener("selectend",W),r.removeEventListener("squeeze",W),r.removeEventListener("squeezestart",W),r.removeEventListener("squeezeend",W),r.removeEventListener("end",j),r.removeEventListener("inputsourceschange",Q);for(let Y=0;Y<E.length;Y++){let tt=T[Y];tt!==null&&(T[Y]=null,E[Y].disconnect(tt))}D=null,B=null,g.reset();for(let Y in m)delete m[Y];if(t.setRenderTarget(S),f=null,u=null,d=null,r=null,b=null,Jt.stop(),n.isPresenting=!1,t.setPixelRatio(y),t.setSize(C.width,C.height,!1),A!==null){let Y=A.camera;Y.fov=A.fov,Y.zoom=A.zoom,Y.updateProjectionMatrix(),A=null}n.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(Y){s=Y,n.isPresenting===!0&&Ct("WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(Y){a=Y,n.isPresenting===!0&&Ct("WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return c||o},this.setReferenceSpace=function(Y){c=Y},this.getBaseLayer=function(){return u!==null?u:f},this.getBinding=function(){return d===null&&_&&(d=new XRWebGLBinding(r,e)),d},this.getFrame=function(){return p},this.getSession=function(){return r},this.setSession=async function(Y){if(r=Y,r!==null){if(S=t.getRenderTarget(),r.addEventListener("select",W),r.addEventListener("selectstart",W),r.addEventListener("selectend",W),r.addEventListener("squeeze",W),r.addEventListener("squeezestart",W),r.addEventListener("squeezeend",W),r.addEventListener("end",j),r.addEventListener("inputsourceschange",Q),M.xrCompatible!==!0&&await e.makeXRCompatible(),y=t.getPixelRatio(),t.getSize(C),_&&"createProjectionLayer"in XRWebGLBinding.prototype){let bt=null,Ot=null,gt=null;M.depth&&(gt=M.stencil?e.DEPTH24_STENCIL8:e.DEPTH_COMPONENT24,bt=M.stencil?Li:Gn,Ot=M.stencil?Zr:Fn);let Ht={colorFormat:e.RGBA8,depthFormat:gt,scaleFactor:s};d=this.getBinding(),u=d.createProjectionLayer(Ht),r.updateRenderState({layers:[u]}),t.setPixelRatio(1),t.setSize(u.textureWidth,u.textureHeight,!1),b=new rn(u.textureWidth,u.textureHeight,{format:vn,type:pn,depthTexture:new Ti(u.textureWidth,u.textureHeight,Ot,void 0,void 0,void 0,void 0,void 0,void 0,bt),stencilBuffer:M.stencil,colorSpace:t.outputColorSpace,samples:M.antialias?4:0,resolveDepthBuffer:u.ignoreDepthValues===!1,resolveStencilBuffer:u.ignoreDepthValues===!1,storeMultisampledDepthBuffer:u.ignoreDepthValues===!1,storeMultisampledStencilBuffer:u.ignoreDepthValues===!1})}else{let bt={antialias:M.antialias,alpha:!0,depth:M.depth,stencil:M.stencil,framebufferScaleFactor:s};f=new XRWebGLLayer(r,e,bt),r.updateRenderState({baseLayer:f}),t.setPixelRatio(1),t.setSize(f.framebufferWidth,f.framebufferHeight,!1),b=new rn(f.framebufferWidth,f.framebufferHeight,{format:vn,type:pn,colorSpace:t.outputColorSpace,stencilBuffer:M.stencil,resolveDepthBuffer:f.ignoreDepthValues===!1,resolveStencilBuffer:f.ignoreDepthValues===!1,storeMultisampledDepthBuffer:f.ignoreDepthValues===!1,storeMultisampledStencilBuffer:f.ignoreDepthValues===!1})}b.isXRRenderTarget=!0,this.setFoveation(l),c=null,o=await r.requestReferenceSpace(a),Jt.setContext(r),Jt.start(),n.isPresenting=!0,n.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(r!==null)return r.environmentBlendMode},this.getDepthTexture=function(){return g.getDepthTexture()};function Q(Y){for(let tt=0;tt<Y.removed.length;tt++){let bt=Y.removed[tt],Ot=T.indexOf(bt);Ot>=0&&(T[Ot]=null,E[Ot].disconnect(bt))}for(let tt=0;tt<Y.added.length;tt++){let bt=Y.added[tt],Ot=T.indexOf(bt);if(Ot===-1){for(let Ht=0;Ht<E.length;Ht++)if(Ht>=T.length){T.push(bt),Ot=Ht;break}else if(T[Ht]===null){T[Ht]=bt,Ot=Ht;break}if(Ot===-1)break}let gt=E[Ot];gt&&gt.connect(bt)}}let X=new w,J=new w;function et(Y,tt,bt){X.setFromMatrixPosition(tt.matrixWorld),J.setFromMatrixPosition(bt.matrixWorld);let Ot=X.distanceTo(J),gt=tt.projectionMatrix.elements,Ht=bt.projectionMatrix.elements,Le=gt[14]/(gt[10]-1),zt=gt[14]/(gt[10]+1),Zt=(gt[9]+1)/gt[5],he=(gt[9]-1)/gt[5],jt=(gt[8]-1)/gt[0],be=(Ht[8]+1)/Ht[0],Ne=Le*jt,nn=Le*be,ve=Ot/(-jt+be),Re=ve*-jt;if(tt.matrixWorld.decompose(Y.position,Y.quaternion,Y.scale),Y.translateX(Re),Y.translateZ(ve),Y.matrixWorld.compose(Y.position,Y.quaternion,Y.scale),Y.matrixWorldInverse.copy(Y.matrixWorld).invert(),gt[10]===-1)Y.projectionMatrix.copy(tt.projectionMatrix),Y.projectionMatrixInverse.copy(tt.projectionMatrixInverse);else{let O=Le+ve,Ge=zt+ve,ee=Ne-Re,R=nn+(Ot-Re),x=Zt*zt/Ge*O,U=he*zt/Ge*O;Y.projectionMatrix.makePerspective(ee,R,x,U,O,Ge),Y.projectionMatrixInverse.copy(Y.projectionMatrix).invert()}}function Rt(Y,tt){tt===null?Y.matrixWorld.copy(Y.matrix):Y.matrixWorld.multiplyMatrices(tt.matrixWorld,Y.matrix),Y.matrixWorldInverse.copy(Y.matrixWorld).invert()}this.updateCamera=function(Y){if(r===null)return;let tt=Y.near,bt=Y.far;g.texture!==null&&(g.depthNear>0&&(tt=g.depthNear),g.depthFar>0&&(bt=g.depthFar)),z.near=F.near=P.near=tt,z.far=F.far=P.far=bt,(D!==z.near||B!==z.far)&&(r.updateRenderState({depthNear:z.near,depthFar:z.far}),D=z.near,B=z.far),z.layers.mask=Y.layers.mask|6,P.layers.mask=z.layers.mask&-5,F.layers.mask=z.layers.mask&-3;let Ot=Y.parent,gt=z.cameras;Rt(z,Ot);for(let Ht=0;Ht<gt.length;Ht++)Rt(gt[Ht],Ot);gt.length===2?et(z,P,F):z.projectionMatrix.copy(P.projectionMatrix),A===null&&Y.isPerspectiveCamera&&(A={camera:Y,fov:Y.fov,zoom:Y.zoom}),wt(Y,z,Ot)};function wt(Y,tt,bt){bt===null?Y.matrix.copy(tt.matrixWorld):(Y.matrix.copy(bt.matrixWorld),Y.matrix.invert(),Y.matrix.multiply(tt.matrixWorld)),Y.matrix.decompose(Y.position,Y.quaternion,Y.scale),Y.updateMatrixWorld(!0),Y.projectionMatrix.copy(tt.projectionMatrix),Y.projectionMatrixInverse.copy(tt.projectionMatrixInverse),Y.isPerspectiveCamera&&(Y.fov=Dr*2*Math.atan(1/Y.projectionMatrix.elements[5]),Y.zoom=1)}this.getCamera=function(){return z},this.getFoveation=function(){if(!(u===null&&f===null))return l},this.setFoveation=function(Y){l=Y,u!==null&&(u.fixedFoveation=Y),f!==null&&f.fixedFoveation!==void 0&&(f.fixedFoveation=Y)},this.hasDepthSensing=function(){return g.texture!==null},this.getDepthSensingMesh=function(){return g.getMesh(z)},this.getCameraTexture=function(Y){return m[Y]};let ce=null;function qt(Y,tt){if(h=tt.getViewerPose(c||o),p=tt,h!==null){let bt=h.views;f!==null&&(t.setRenderTargetFramebuffer(b,f.framebuffer),t.setRenderTarget(b));let Ot=!1;bt.length!==z.cameras.length&&(z.cameras.length=0,Ot=!0);for(let zt=0;zt<bt.length;zt++){let Zt=bt[zt],he=null;if(f!==null)he=f.getViewport(Zt);else{let be=d.getViewSubImage(u,Zt);he=be.viewport,zt===0&&(t.setRenderTargetTextures(b,be.colorTexture,be.depthStencilTexture),t.setRenderTarget(b))}let jt=N[zt];jt===void 0&&(jt=new Je,jt.layers.enable(zt),jt.viewport=new ie,N[zt]=jt),jt.matrix.fromArray(Zt.transform.matrix),jt.matrix.decompose(jt.position,jt.quaternion,jt.scale),jt.projectionMatrix.fromArray(Zt.projectionMatrix),jt.projectionMatrixInverse.copy(jt.projectionMatrix).invert(),jt.viewport.set(he.x,he.y,he.width,he.height),zt===0&&(z.matrix.copy(jt.matrix),z.matrix.decompose(z.position,z.quaternion,z.scale)),Ot===!0&&z.cameras.push(jt)}let gt=r.enabledFeatures;if(gt&&gt.includes("depth-sensing")&&r.depthUsage=="gpu-optimized"&&_){d=n.getBinding();let zt=d.getDepthInformation(bt[0]);zt&&zt.isValid&&zt.texture&&g.init(zt,r.renderState)}if(gt&&gt.includes("camera-access")&&_){t.state.unbindTexture(),d=n.getBinding();for(let zt=0;zt<bt.length;zt++){let Zt=bt[zt].camera;if(Zt){let he=m[Zt];he||(he=new Ps,m[Zt]=he);let jt=d.getCameraImage(Zt);he.sourceTexture=jt}}}}for(let bt=0;bt<E.length;bt++){let Ot=T[bt],gt=E[bt];Ot!==null&&gt!==void 0&&gt.update(Ot,tt,c||o)}ce&&ce(Y,tt),tt.detectedPlanes&&n.dispatchEvent({type:"planesdetected",data:tt}),p=null}let Jt=new np;Jt.setAnimationLoop(qt),this.setAnimationLoop=function(Y){ce=Y},this.dispose=function(){}}},Uv=new Dt,lp=new Ft;lp.set(-1,0,0,0,1,0,0,0,1);function Bv(i,t){function e(g,m){g.matrixAutoUpdate===!0&&g.updateMatrix(),m.value.copy(g.matrix)}function n(g,m){m.color.getRGB(g.fogColor.value,Uh(i)),m.isFog?(g.fogNear.value=m.near,g.fogFar.value=m.far):m.isFogExp2&&(g.fogDensity.value=m.density)}function r(g,m,M,S,b){m.isNodeMaterial?m.uniformsNeedUpdate=!1:m.isMeshBasicMaterial?s(g,m):m.isMeshLambertMaterial?(s(g,m),m.envMap&&(g.envMapIntensity.value=m.envMapIntensity)):m.isMeshToonMaterial?(s(g,m),d(g,m)):m.isMeshPhongMaterial?(s(g,m),h(g,m),m.envMap&&(g.envMapIntensity.value=m.envMapIntensity)):m.isMeshStandardMaterial?(s(g,m),u(g,m),m.isMeshPhysicalMaterial&&f(g,m,b)):m.isMeshMatcapMaterial?(s(g,m),p(g,m)):m.isMeshDepthMaterial?s(g,m):m.isMeshDistanceMaterial?(s(g,m),_(g,m)):m.isMeshNormalMaterial?s(g,m):m.isLineBasicMaterial?(o(g,m),m.isLineDashedMaterial&&a(g,m)):m.isPointsMaterial?l(g,m,M,S):m.isSpriteMaterial?c(g,m):m.isShadowMaterial?(g.color.value.copy(m.color),g.opacity.value=m.opacity):m.isShaderMaterial&&(m.uniformsNeedUpdate=!1)}function s(g,m){g.opacity.value=m.opacity,m.color&&g.diffuse.value.copy(m.color),m.emissive&&g.emissive.value.copy(m.emissive).multiplyScalar(m.emissiveIntensity),m.map&&(g.map.value=m.map,e(m.map,g.mapTransform)),m.alphaMap&&(g.alphaMap.value=m.alphaMap,e(m.alphaMap,g.alphaMapTransform)),m.bumpMap&&(g.bumpMap.value=m.bumpMap,e(m.bumpMap,g.bumpMapTransform),g.bumpScale.value=m.bumpScale,m.side===Ke&&(g.bumpScale.value*=-1)),m.normalMap&&(g.normalMap.value=m.normalMap,e(m.normalMap,g.normalMapTransform),g.normalScale.value.copy(m.normalScale),m.side===Ke&&g.normalScale.value.negate()),m.displacementMap&&(g.displacementMap.value=m.displacementMap,e(m.displacementMap,g.displacementMapTransform),g.displacementScale.value=m.displacementScale,g.displacementBias.value=m.displacementBias),m.emissiveMap&&(g.emissiveMap.value=m.emissiveMap,e(m.emissiveMap,g.emissiveMapTransform)),m.specularMap&&(g.specularMap.value=m.specularMap,e(m.specularMap,g.specularMapTransform)),m.alphaTest>0&&(g.alphaTest.value=m.alphaTest);let M=t.get(m),S=M.envMap,b=M.envMapRotation;S&&(g.envMap.value=S,g.envMapRotation.value.setFromMatrix4(Uv.makeRotationFromEuler(b)).transpose(),S.isCubeTexture&&S.isRenderTargetTexture===!1&&g.envMapRotation.value.premultiply(lp),g.reflectivity.value=m.reflectivity,g.ior.value=m.ior,g.refractionRatio.value=m.refractionRatio),m.lightMap&&(g.lightMap.value=m.lightMap,g.lightMapIntensity.value=m.lightMapIntensity,e(m.lightMap,g.lightMapTransform)),m.aoMap&&(g.aoMap.value=m.aoMap,g.aoMapIntensity.value=m.aoMapIntensity,e(m.aoMap,g.aoMapTransform))}function o(g,m){g.diffuse.value.copy(m.color),g.opacity.value=m.opacity,m.map&&(g.map.value=m.map,e(m.map,g.mapTransform))}function a(g,m){g.dashSize.value=m.dashSize,g.totalSize.value=m.dashSize+m.gapSize,g.scale.value=m.scale}function l(g,m,M,S){g.diffuse.value.copy(m.color),g.opacity.value=m.opacity,g.size.value=m.size*M,g.scale.value=S*.5,m.map&&(g.map.value=m.map,e(m.map,g.uvTransform)),m.alphaMap&&(g.alphaMap.value=m.alphaMap,e(m.alphaMap,g.alphaMapTransform)),m.alphaTest>0&&(g.alphaTest.value=m.alphaTest)}function c(g,m){g.diffuse.value.copy(m.color),g.opacity.value=m.opacity,g.rotation.value=m.rotation,m.map&&(g.map.value=m.map,e(m.map,g.mapTransform)),m.alphaMap&&(g.alphaMap.value=m.alphaMap,e(m.alphaMap,g.alphaMapTransform)),m.alphaTest>0&&(g.alphaTest.value=m.alphaTest)}function h(g,m){g.specular.value.copy(m.specular),g.shininess.value=Math.max(m.shininess,1e-4)}function d(g,m){m.gradientMap&&(g.gradientMap.value=m.gradientMap)}function u(g,m){g.metalness.value=m.metalness,m.metalnessMap&&(g.metalnessMap.value=m.metalnessMap,e(m.metalnessMap,g.metalnessMapTransform)),g.roughness.value=m.roughness,m.roughnessMap&&(g.roughnessMap.value=m.roughnessMap,e(m.roughnessMap,g.roughnessMapTransform)),m.envMap&&(g.envMapIntensity.value=m.envMapIntensity)}function f(g,m,M){g.ior.value=m.ior,m.sheen>0&&(g.sheenColor.value.copy(m.sheenColor).multiplyScalar(m.sheen),g.sheenRoughness.value=m.sheenRoughness,m.sheenColorMap&&(g.sheenColorMap.value=m.sheenColorMap,e(m.sheenColorMap,g.sheenColorMapTransform)),m.sheenRoughnessMap&&(g.sheenRoughnessMap.value=m.sheenRoughnessMap,e(m.sheenRoughnessMap,g.sheenRoughnessMapTransform))),m.clearcoat>0&&(g.clearcoat.value=m.clearcoat,g.clearcoatRoughness.value=m.clearcoatRoughness,m.clearcoatMap&&(g.clearcoatMap.value=m.clearcoatMap,e(m.clearcoatMap,g.clearcoatMapTransform)),m.clearcoatRoughnessMap&&(g.clearcoatRoughnessMap.value=m.clearcoatRoughnessMap,e(m.clearcoatRoughnessMap,g.clearcoatRoughnessMapTransform)),m.clearcoatNormalMap&&(g.clearcoatNormalMap.value=m.clearcoatNormalMap,e(m.clearcoatNormalMap,g.clearcoatNormalMapTransform),g.clearcoatNormalScale.value.copy(m.clearcoatNormalScale),m.side===Ke&&g.clearcoatNormalScale.value.negate())),m.dispersion>0&&(g.dispersion.value=m.dispersion),m.retroreflectivity>0&&(g.retroreflectivity.value=m.retroreflectivity),m.iridescence>0&&(g.iridescence.value=m.iridescence,g.iridescenceIOR.value=m.iridescenceIOR,g.iridescenceThicknessMinimum.value=m.iridescenceThicknessRange[0],g.iridescenceThicknessMaximum.value=m.iridescenceThicknessRange[1],m.iridescenceMap&&(g.iridescenceMap.value=m.iridescenceMap,e(m.iridescenceMap,g.iridescenceMapTransform)),m.iridescenceThicknessMap&&(g.iridescenceThicknessMap.value=m.iridescenceThicknessMap,e(m.iridescenceThicknessMap,g.iridescenceThicknessMapTransform))),m.transmission>0&&(g.transmission.value=m.transmission,g.transmissionSamplerMap.value=M.texture,g.transmissionSamplerSize.value.set(M.width,M.height),m.transmissionMap&&(g.transmissionMap.value=m.transmissionMap,e(m.transmissionMap,g.transmissionMapTransform)),g.thickness.value=m.thickness,m.thicknessMap&&(g.thicknessMap.value=m.thicknessMap,e(m.thicknessMap,g.thicknessMapTransform)),g.attenuationDistance.value=m.attenuationDistance,g.attenuationColor.value.copy(m.attenuationColor)),m.anisotropy>0&&(g.anisotropyVector.value.set(m.anisotropy*Math.cos(m.anisotropyRotation),m.anisotropy*Math.sin(m.anisotropyRotation)),m.anisotropyMap&&(g.anisotropyMap.value=m.anisotropyMap,e(m.anisotropyMap,g.anisotropyMapTransform))),g.specularIntensity.value=m.specularIntensity,g.specularColor.value.copy(m.specularColor),m.specularColorMap&&(g.specularColorMap.value=m.specularColorMap,e(m.specularColorMap,g.specularColorMapTransform)),m.specularIntensityMap&&(g.specularIntensityMap.value=m.specularIntensityMap,e(m.specularIntensityMap,g.specularIntensityMapTransform))}function p(g,m){m.matcap&&(g.matcap.value=m.matcap)}function _(g,m){let M=t.get(m).light;g.referencePosition.value.setFromMatrixPosition(M.matrixWorld),g.nearDistance.value=M.shadow.camera.near,g.farDistance.value=M.shadow.camera.far}return{refreshFogUniforms:n,refreshMaterialUniforms:r}}function kv(i,t,e,n){let r={},s={},o=[],a=i.getParameter(i.MAX_UNIFORM_BUFFER_BINDINGS);function l(b,E){let T=E.program;n.uniformBlockBinding(b,T)}function c(b,E){let T=r[b.id];T===void 0&&(g(b),T=h(b),r[b.id]=T,b.addEventListener("dispose",M));let C=E.program;n.updateUBOMapping(b,C);let y=t.render.frame;s[b.id]!==y&&(u(b),s[b.id]=y)}function h(b){let E=d();b.__bindingPointIndex=E;let T=i.createBuffer(),C=b.__size,y=b.usage;return i.bindBuffer(i.UNIFORM_BUFFER,T),i.bufferData(i.UNIFORM_BUFFER,C,y),i.bindBuffer(i.UNIFORM_BUFFER,null),i.bindBufferBase(i.UNIFORM_BUFFER,E,T),T}function d(){for(let b=0;b<a;b++)if(o.indexOf(b)===-1)return o.push(b),b;return It("WebGLRenderer: Maximum number of simultaneously usable uniforms groups reached."),0}function u(b){let E=r[b.id],T=b.uniforms,C=b.__cache;i.bindBuffer(i.UNIFORM_BUFFER,E);for(let y=0,A=T.length;y<A;y++){let P=T[y];if(Array.isArray(P))for(let F=0,N=P.length;F<N;F++)f(P[F],y,F,C);else f(P,y,0,C)}i.bindBuffer(i.UNIFORM_BUFFER,null)}function f(b,E,T,C){if(_(b,E,T,C)===!0){let y=b.__offset,A=b.value;if(Array.isArray(A)){let P=0;for(let F=0;F<A.length;F++){let N=A[F],z=m(N);p(N,b.__data,P),typeof N!="number"&&typeof N!="boolean"&&!N.isMatrix3&&!ArrayBuffer.isView(N)&&(P+=z.storage/Float32Array.BYTES_PER_ELEMENT)}}else p(A,b.__data,0);i.bufferSubData(i.UNIFORM_BUFFER,y,b.__data)}}function p(b,E,T){typeof b=="number"||typeof b=="boolean"?E[0]=b:b.isMatrix3?(E[0]=b.elements[0],E[1]=b.elements[1],E[2]=b.elements[2],E[3]=0,E[4]=b.elements[3],E[5]=b.elements[4],E[6]=b.elements[5],E[7]=0,E[8]=b.elements[6],E[9]=b.elements[7],E[10]=b.elements[8],E[11]=0):ArrayBuffer.isView(b)?E.set(new b.constructor(b.buffer,b.byteOffset,E.length)):b.toArray(E,T)}function _(b,E,T,C){let y=b.value,A=E+"_"+T;if(C[A]===void 0)return typeof y=="number"||typeof y=="boolean"?C[A]=y:ArrayBuffer.isView(y)?C[A]=y.slice():C[A]=y.clone(),!0;{let P=C[A];if(typeof y=="number"||typeof y=="boolean"){if(P!==y)return C[A]=y,!0}else{if(ArrayBuffer.isView(y))return!0;if(P.equals(y)===!1)return P.copy(y),!0}}return!1}function g(b){let E=b.uniforms,T=0,C=16;for(let A=0,P=E.length;A<P;A++){let F=Array.isArray(E[A])?E[A]:[E[A]];for(let N=0,z=F.length;N<z;N++){let D=F[N],B=Array.isArray(D.value)?D.value:[D.value];for(let W=0,j=B.length;W<j;W++){let Q=B[W],X=m(Q),J=T%C,et=J%X.boundary,Rt=J+et;T+=et,Rt!==0&&C-Rt<X.storage&&(T+=C-Rt),D.__data=new Float32Array(X.storage/Float32Array.BYTES_PER_ELEMENT),D.__offset=T,T+=X.storage}}}let y=T%C;return y>0&&(T+=C-y),b.__size=T,b.__cache={},this}function m(b){let E={boundary:0,storage:0};return typeof b=="number"||typeof b=="boolean"?(E.boundary=4,E.storage=4):b.isVector2?(E.boundary=8,E.storage=8):b.isVector3||b.isColor?(E.boundary=16,E.storage=12):b.isVector4?(E.boundary=16,E.storage=16):b.isMatrix3?(E.boundary=48,E.storage=48):b.isMatrix4?(E.boundary=64,E.storage=64):b.isTexture?Ct("WebGLRenderer: Texture samplers can not be part of an uniforms group."):ArrayBuffer.isView(b)?(E.boundary=16,E.storage=b.byteLength):Ct("WebGLRenderer: Unsupported uniform value type.",b),E}function M(b){let E=b.target;E.removeEventListener("dispose",M);let T=o.indexOf(E.__bindingPointIndex);o.splice(T,1),i.deleteBuffer(r[E.id]),delete r[E.id],delete s[E.id]}function S(){for(let b in r)i.deleteBuffer(r[b]);o=[],r={},s={}}return{bind:l,update:c,dispose:S}}var Hv=new Uint16Array([12469,15057,12620,14925,13266,14620,13807,14376,14323,13990,14545,13625,14713,13328,14840,12882,14931,12528,14996,12233,15039,11829,15066,11525,15080,11295,15085,10976,15082,10705,15073,10495,13880,14564,13898,14542,13977,14430,14158,14124,14393,13732,14556,13410,14702,12996,14814,12596,14891,12291,14937,11834,14957,11489,14958,11194,14943,10803,14921,10506,14893,10278,14858,9960,14484,14039,14487,14025,14499,13941,14524,13740,14574,13468,14654,13106,14743,12678,14818,12344,14867,11893,14889,11509,14893,11180,14881,10751,14852,10428,14812,10128,14765,9754,14712,9466,14764,13480,14764,13475,14766,13440,14766,13347,14769,13070,14786,12713,14816,12387,14844,11957,14860,11549,14868,11215,14855,10751,14825,10403,14782,10044,14729,9651,14666,9352,14599,9029,14967,12835,14966,12831,14963,12804,14954,12723,14936,12564,14917,12347,14900,11958,14886,11569,14878,11247,14859,10765,14828,10401,14784,10011,14727,9600,14660,9289,14586,8893,14508,8533,15111,12234,15110,12234,15104,12216,15092,12156,15067,12010,15028,11776,14981,11500,14942,11205,14902,10752,14861,10393,14812,9991,14752,9570,14682,9252,14603,8808,14519,8445,14431,8145,15209,11449,15208,11451,15202,11451,15190,11438,15163,11384,15117,11274,15055,10979,14994,10648,14932,10343,14871,9936,14803,9532,14729,9218,14645,8742,14556,8381,14461,8020,14365,7603,15273,10603,15272,10607,15267,10619,15256,10631,15231,10614,15182,10535,15118,10389,15042,10167,14963,9787,14883,9447,14800,9115,14710,8665,14615,8318,14514,7911,14411,7507,14279,7198,15314,9675,15313,9683,15309,9712,15298,9759,15277,9797,15229,9773,15166,9668,15084,9487,14995,9274,14898,8910,14800,8539,14697,8234,14590,7790,14479,7409,14367,7067,14178,6621,15337,8619,15337,8631,15333,8677,15325,8769,15305,8871,15264,8940,15202,8909,15119,8775,15022,8565,14916,8328,14804,8009,14688,7614,14569,7287,14448,6888,14321,6483,14088,6171,15350,7402,15350,7419,15347,7480,15340,7613,15322,7804,15287,7973,15229,8057,15148,8012,15046,7846,14933,7611,14810,7357,14682,7069,14552,6656,14421,6316,14251,5948,14007,5528,15356,5942,15356,5977,15353,6119,15348,6294,15332,6551,15302,6824,15249,7044,15171,7122,15070,7050,14949,6861,14818,6611,14679,6349,14538,6067,14398,5651,14189,5311,13935,4958,15359,4123,15359,4153,15356,4296,15353,4646,15338,5160,15311,5508,15263,5829,15188,6042,15088,6094,14966,6001,14826,5796,14678,5543,14527,5287,14377,4985,14133,4586,13869,4257,15360,1563,15360,1642,15358,2076,15354,2636,15341,3350,15317,4019,15273,4429,15203,4732,15105,4911,14981,4932,14836,4818,14679,4621,14517,4386,14359,4156,14083,3795,13808,3437,15360,122,15360,137,15358,285,15355,636,15344,1274,15322,2177,15281,2765,15215,3223,15120,3451,14995,3569,14846,3567,14681,3466,14511,3305,14344,3121,14037,2800,13753,2467,15360,0,15360,1,15359,21,15355,89,15346,253,15325,479,15287,796,15225,1148,15133,1492,15008,1749,14856,1882,14685,1886,14506,1783,14324,1608,13996,1398,13702,1183]),Xn=null;function zv(){return Xn===null&&(Xn=new Ur(Hv,16,16,Di,Nn),Xn.name="DFG_LUT",Xn.minFilter=ye,Xn.magFilter=ye,Xn.wrapS=zn,Xn.wrapT=zn,Xn.generateMipmaps=!1,Xn.needsUpdate=!0),Xn}var Ll=class{constructor(t={}){let{canvas:e=Ef(),context:n=null,depth:r=!0,stencil:s=!1,alpha:o=!1,antialias:a=!1,premultipliedAlpha:l=!0,preserveDrawingBuffer:c=!1,powerPreference:h="default",failIfMajorPerformanceCaveat:d=!1,reversedDepthBuffer:u=!1,outputBufferType:f=pn}=t;this.isWebGLRenderer=!0;let p;if(n!==null){if(typeof WebGLRenderingContext<"u"&&n instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");p=n.getContextAttributes().alpha}else p=o;let _=f,g=new Set([Za,Ya,qa]),m=new Set([pn,Fn,Yr,Zr,ja,Xa]),M=new Uint32Array(4),S=new Int32Array(4),b=new w,E=null,T=null,C=[],y=[],A=null;this.domElement=e,this.debug={checkShaderErrors:!0,diagnostics:{keywords:!1},onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this.toneMapping=Dn,this.toneMappingExposure=1,this.transmissionResolutionScale=1;let P=this,F=!1,N=null,z=null,D=null,B=null;this._outputColorSpace=we;let W=0,j=0,Q=null,X=-1,J=null,et=new ie,Rt=new ie,wt=null,ce=new it(0),qt=0,Jt=e.width,Y=e.height,tt=1,bt=null,Ot=null,gt=new ie(0,0,Jt,Y),Ht=new ie(0,0,Jt,Y),Le=!1,zt=new Yi,Zt=!1,he=!1,jt=new Dt,be=new w,Ne=new ie,nn={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0},ve=!1;function Re(){return Q===null?tt:1}let O=n;function Ge(v,I){return e.getContext(v,I)}let ee,R,x,U,V,q,rt,ot,Z,K,at,Et,ut,lt,Tt,Pt,Ut,L,ct,$,ht,pt,nt;try{let v={alpha:!0,depth:r,stencil:s,antialias:a,premultipliedAlpha:l,preserveDrawingBuffer:c,powerPreference:h,failIfMajorPerformanceCaveat:d};if("setAttribute"in e&&e.setAttribute("data-engine",`three.js r${"186"}`),e.addEventListener("webglcontextlost",ue,!1),e.addEventListener("webglcontextrestored",Kt,!1),e.addEventListener("webglcontextcreationerror",En,!1),O===null){let I="webgl2";if(O=Ge(I,v),O===null)throw Ge(I)?new Error("THREE.WebGLRenderer: Error creating WebGL context with your selected attributes."):new Error("THREE.WebGLRenderer: Error creating WebGL context.")}At()}catch(v){throw e.removeEventListener("webglcontextlost",ue,!1),e.removeEventListener("webglcontextrestored",Kt,!1),e.removeEventListener("webglcontextcreationerror",En,!1),It("WebGLRenderer: "+v.message),v}function At(){ee=new Yb(O),ee.init(),ht=new Fv(O,ee),R=new Bb(O,ee,t,ht),x=new Lv(O,ee),R.reversedDepthBuffer&&u&&x.buffers.depth.setReversed(!0),z=O.createFramebuffer(),D=O.createFramebuffer(),B=O.createFramebuffer(),U=new Jb(O),V=new xv,q=new Dv(O,ee,x,V,R,ht,U),rt=new qb(P),ot=new Q_(O),pt=new Nb(O,ot),Z=new Zb(O,ot,U,pt),K=new Qb(O,Z,ot,pt,U),L=new Kb(O,R,q),Tt=new kb(V),at=new _v(P,rt,ee,R,pt,Tt),Et=new Bv(P,V),ut=new yv,lt=new wv(ee),Ut=new Ob(P,rt,x,K,p,l),Pt=new Iv(P,K,R),nt=new kv(O,U,R,x),ct=new Ub(O,ee,U),$=new $b(O,ee,U),U.programs=at.programs,P.capabilities=R,P.extensions=ee,P.properties=V,P.renderLists=ut,P.shadowMap=Pt,P.state=x,P.info=U}_!==pn&&(A=new ey(_,e.width,e.height,a,r,s));let Mt=new eu(P,O);this.xr=Mt,this.getContext=function(){return O},this.getContextAttributes=function(){return O.getContextAttributes()},this.forceContextLoss=function(){let v=ee.get("WEBGL_lose_context");v&&v.loseContext()},this.forceContextRestore=function(){let v=ee.get("WEBGL_lose_context");v&&v.restoreContext()},this.getPixelRatio=function(){return tt},this.setPixelRatio=function(v){v!==void 0&&(tt=v,this.setSize(Jt,Y,!1))},this.getSize=function(v){return v.set(Jt,Y)},this.setSize=function(v,I,G=!0){if(Mt.isPresenting){Ct("WebGLRenderer: Can't change size while VR device is presenting.");return}Jt=v,Y=I,e.width=Math.floor(v*tt),e.height=Math.floor(I*tt),G===!0&&(e.style.width=v+"px",e.style.height=I+"px"),A!==null&&A.setSize(e.width,e.height),this.setViewport(0,0,v,I)},this.getDrawingBufferSize=function(v){return v.set(Jt*tt,Y*tt).floor()},this.setDrawingBufferSize=function(v,I,G){Jt=v,Y=I,tt=G,e.width=Math.floor(v*G),e.height=Math.floor(I*G),this.setViewport(0,0,v,I)},this.setEffects=function(v){if(_===pn){It("WebGLRenderer: setEffects() requires outputBufferType set to HalfFloatType or FloatType.");return}if(v){for(let I=0;I<v.length;I++)if(v[I].isOutputPass===!0){Ct("WebGLRenderer: OutputPass is not needed in setEffects(). Tone mapping and color space conversion are applied automatically.");break}}A.setEffects(v||[])},this.getCurrentViewport=function(v){return v.copy(et)},this.getViewport=function(v){return v.copy(gt)},this.setViewport=function(v,I,G,k){v.isVector4?gt.set(v.x,v.y,v.z,v.w):gt.set(v,I,G,k),x.viewport(et.copy(gt).multiplyScalar(tt).round())},this.getScissor=function(v){return v.copy(Ht)},this.setScissor=function(v,I,G,k){v.isVector4?Ht.set(v.x,v.y,v.z,v.w):Ht.set(v,I,G,k),x.scissor(Rt.copy(Ht).multiplyScalar(tt).round())},this.getScissorTest=function(){return Le},this.setScissorTest=function(v){x.setScissorTest(Le=v)},this.setOpaqueSort=function(v){bt=v},this.setTransparentSort=function(v){Ot=v},this.getClearColor=function(v){return v.copy(Ut.getClearColor())},this.setClearColor=function(){Ut.setClearColor(...arguments)},this.getClearAlpha=function(){return Ut.getClearAlpha()},this.setClearAlpha=function(){Ut.setClearAlpha(...arguments)},this.clear=function(v=!0,I=!0,G=!0){let k=0;if(v){let H=!1;if(Q!==null){let ft=Q.texture.format;H=g.has(ft)}if(H){let ft=Q.texture.type,_t=m.has(ft),dt=Ut.getClearColor(),yt=Ut.getClearAlpha(),St=dt.r,Bt=dt.g,Vt=dt.b;_t?(M[0]=St,M[1]=Bt,M[2]=Vt,M[3]=yt,O.clearBufferuiv(O.COLOR,0,M)):(S[0]=St,S[1]=Bt,S[2]=Vt,S[3]=yt,O.clearBufferiv(O.COLOR,0,S))}else k|=O.COLOR_BUFFER_BIT}I&&(k|=O.DEPTH_BUFFER_BIT,this.state.buffers.depth.setMask(!0)),G&&(k|=O.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),k!==0&&O.clear(k)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.setNodesHandler=function(v){v.setRenderer(this),N=v},this.dispose=function(){e.removeEventListener("webglcontextlost",ue,!1),e.removeEventListener("webglcontextrestored",Kt,!1),e.removeEventListener("webglcontextcreationerror",En,!1),Ut.dispose(),ut.dispose(),lt.dispose(),V.dispose(),rt.dispose(),K.dispose(),pt.dispose(),nt.dispose(),at.dispose(),Mt.dispose(),Mt.removeEventListener("sessionstart",sd),Mt.removeEventListener("sessionend",od),zi.stop()};function ue(v){v.preventDefault(),Ss("WebGLRenderer: Context Lost."),F=!0}function Kt(){Ss("WebGLRenderer: Context Restored."),F=!1;let v=U.autoReset,I=Pt.enabled,G=Pt.autoUpdate,k=Pt.needsUpdate,H=Pt.type;At(),U.autoReset=v,Pt.enabled=I,Pt.autoUpdate=G,Pt.needsUpdate=k,Pt.type=H}function En(v){It("WebGLRenderer: A WebGL context could not be created. Reason: ",v.statusMessage)}function Bn(v){let I=v.target;I.removeEventListener("dispose",Bn),Mg(I)}function Mg(v){Sg(v),V.remove(v)}function Sg(v){let I=V.get(v).programs;I!==void 0&&(I.forEach(function(G){at.releaseProgram(G)}),v.isShaderMaterial&&at.releaseShaderCache(v))}this.renderBufferDirect=function(v,I,G,k,H,ft){I===null&&(I=nn);let _t=H.isMesh&&H.matrixWorld.determinantAffine()<0,dt=wg(v,I,G,k,H);x.setMaterial(k,_t);let yt=G.index,St=1;if(k.wireframe===!0){if(yt=Z.getWireframeAttribute(G),yt===void 0)return;St=2}let Bt=G.drawRange,Vt=G.attributes.position,vt=Bt.start*St,Qt=(Bt.start+Bt.count)*St;ft!==null&&(vt=Math.max(vt,ft.start*St),Qt=Math.min(Qt,(ft.start+ft.count)*St)),yt!==null?(vt=Math.max(vt,0),Qt=Math.min(Qt,yt.count)):Vt!=null&&(vt=Math.max(vt,0),Qt=Math.min(Qt,Vt.count));let Ce=Qt-vt;if(Ce<0||Ce===1/0)return;pt.setup(H,k,dt,G,yt);let me,le=ct;if(yt!==null&&(me=ot.get(yt),le=$,le.setIndex(me)),H.isMesh)k.wireframe===!0?(x.setLineWidth(k.wireframeLinewidth*Re()),le.setMode(O.LINES)):le.setMode(O.TRIANGLES);else if(H.isLine){let We=k.linewidth;We===void 0&&(We=1),x.setLineWidth(We*Re()),H.isLineSegments?le.setMode(O.LINES):H.isLineLoop?le.setMode(O.LINE_LOOP):le.setMode(O.LINE_STRIP)}else H.isPoints?le.setMode(O.POINTS):H.isSprite&&le.setMode(O.TRIANGLES);if(H.isBatchedMesh)if(ee.get("WEBGL_multi_draw"))le.renderMultiDraw(H._multiDrawStarts,H._multiDrawCounts,H._multiDrawCount);else{let We=H._multiDrawStarts,mt=H._multiDrawCounts,Ze=H._multiDrawCount,Yt=yt?ot.get(yt).bytesPerElement:1,xn=V.get(k).currentProgram.getUniforms();for(let kn=0;kn<Ze;kn++)xn.setValue(O,"_gl_DrawID",kn),le.render(We[kn]/Yt,mt[kn])}else if(H.isInstancedMesh)le.renderInstances(vt,Ce,H.count);else if(G.isInstancedBufferGeometry){let We=G._maxInstanceCount!==void 0?G._maxInstanceCount:1/0,mt=Math.min(G.instanceCount,We);le.renderInstances(vt,Ce,mt)}else le.render(vt,Ce)};function rd(v,I,G,k){N!==null&&v.isNodeMaterial&&N.setObject(k,v),Zt===!0&&Tt.setState(v,G,!1),v.transparent===!0&&v.side===Se&&v.forceSinglePass===!1?(v.side=Ke,v.needsUpdate=!0,wo(v,I,k),v.side=Ln,v.needsUpdate=!0,wo(v,I,k),v.side=Se):wo(v,I,k)}this.compile=function(v,I,G=null){G===null&&(G=v),N!==null&&N.renderStart(v,I,G),T=lt.get(G),T.init(I),y.push(T),G.traverseVisible(function(H){H.isLight&&H.layers.test(I.layers)&&(T.pushLight(H),H.castShadow&&T.pushShadow(H))}),v!==G&&v.traverseVisible(function(H){H.isLight&&H.layers.test(I.layers)&&(T.pushLight(H),H.castShadow&&T.pushShadow(H))}),T.setupLights(),N!==null&&N.updateLights(T.state.lightsArray),he=this.localClippingEnabled,Zt=Tt.init(this.clippingPlanes,he),Zt===!0&&Tt.setGlobalState(this.clippingPlanes,I),N!==null&&Pt.render(T.state.shadowsArray,G,I);let k=new Set;return v.traverse(function(H){if(!(H.isMesh||H.isPoints||H.isLine||H.isSprite))return;let ft=H.material;if(ft)if(Array.isArray(ft))for(let _t=0;_t<ft.length;_t++){let dt=ft[_t];rd(dt,G,I,H),k.add(dt)}else rd(ft,G,I,H),k.add(ft)}),T=y.pop(),N!==null&&N.renderEnd(),k},this.compileAsync=function(v,I,G=null){let k=this.compile(v,I,G);return new Promise(H=>{function ft(){if(k.forEach(function(_t){let yt=V.get(_t).currentProgram;(yt===void 0||yt.isReady())&&k.delete(_t)}),k.size===0){H(v);return}setTimeout(ft,10)}ee.get("KHR_parallel_shader_compile")!==null?ft():setTimeout(ft,10)})};let Rc=null;function Eg(v){Rc&&Rc(v)}function sd(){zi.stop()}function od(){zi.start()}let zi=new np;zi.setAnimationLoop(Eg),typeof self<"u"&&zi.setContext(self),this.setAnimationLoop=function(v){Rc=v,Mt.setAnimationLoop(v),v===null?zi.stop():zi.start()},Mt.addEventListener("sessionstart",sd),Mt.addEventListener("sessionend",od),this.render=function(v,I){if(I!==void 0&&I.isCamera!==!0){It("WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(F===!0)return;N!==null&&N.renderStart(v,I);let G=Mt.enabled===!0&&Mt.isPresenting===!0,k=A!==null&&(Q===null||G)&&A.begin(P,Q);if(v.matrixWorldAutoUpdate===!0&&v.updateMatrixWorld(),I.parent===null&&I.matrixWorldAutoUpdate===!0&&I.updateMatrixWorld(),Mt.enabled===!0&&Mt.isPresenting===!0&&(A===null||A.isCompositing()===!1)&&(Mt.cameraAutoUpdate===!0&&Mt.updateCamera(I),I=Mt.getCamera()),v.isScene===!0&&v.onBeforeRender(P,v,I,Q),T=lt.get(v,y.length),T.init(I),T.state.textureUnits=q.getTextureUnits(),y.push(T),jt.multiplyMatrices(I.projectionMatrix,I.matrixWorldInverse),zt.setFromProjectionMatrix(jt,Pn,I.reversedDepth),he=this.localClippingEnabled,Zt=Tt.init(this.clippingPlanes,he),E=ut.get(v,C.length),E.init(),C.push(E),Mt.enabled===!0&&Mt.isPresenting===!0){let _t=P.xr.getDepthSensingMesh();_t!==null&&Cc(_t,I,-1/0,P.sortObjects)}Cc(v,I,0,P.sortObjects),E.finish(),N!==null&&N.updateLights(T.state.lightsArray),P.sortObjects===!0&&E.sort(bt,Ot),ve=Mt.enabled===!1||Mt.isPresenting===!1||Mt.hasDepthSensing()===!1,ve&&Ut.addToRenderList(E,v),this.info.render.frame++,this.info.autoReset===!0&&this.info.reset(),Zt===!0&&Tt.beginShadows();let H=T.state.shadowsArray;if(Pt.render(H,v,I),Zt===!0&&Tt.endShadows(),(k&&A.hasRenderPass())===!1){let _t=E.opaque,dt=E.transmissive;if(T.setupLights(),I.isArrayCamera){let yt=I.cameras;if(dt.length>0)for(let St=0,Bt=yt.length;St<Bt;St++){let Vt=yt[St];ld(_t,dt,v,Vt)}ve&&Ut.render(v);for(let St=0,Bt=yt.length;St<Bt;St++){let Vt=yt[St];ad(E,v,Vt,Vt.viewport)}}else dt.length>0&&ld(_t,dt,v,I),ve&&Ut.render(v),ad(E,v,I)}Q!==null&&j===0&&(q.updateMultisampleRenderTarget(Q),q.updateRenderTargetMipmap(Q)),k&&A.end(P),v.isScene===!0&&v.onAfterRender(P,v,I),pt.resetDefaultState(),X=-1,J=null,y.pop(),y.length>0?(T=y[y.length-1],q.setTextureUnits(T.state.textureUnits),Zt===!0&&Tt.setGlobalState(P.clippingPlanes,T.state.camera)):T=null,C.pop(),C.length>0?E=C[C.length-1]:E=null,N!==null&&N.renderEnd()};function Cc(v,I,G,k){if(v.visible===!1)return;if(v.layers.test(I.layers)){if(v.isGroup)G=v.renderOrder;else if(v.isLOD)v.autoUpdate===!0&&v.update(I);else if(v.isLightProbeGrid)T.pushLightProbeGrid(v);else if(v.isLight)T.pushLight(v),v.castShadow&&T.pushShadow(v);else if(v.isSprite){if(!v.frustumCulled||v.intersectsFrustum(zt)){k&&Ne.setFromMatrixPosition(v.matrixWorld).applyMatrix4(jt);let _t=K.update(v),dt=v.material;dt.visible&&E.push(v,_t,dt,G,Ne.z,null,I)}}else if((v.isMesh||v.isLine||v.isPoints)&&(!v.frustumCulled||v.intersectsFrustum(zt))){let _t=K.update(v),dt=v.material;if(k&&(v.boundingSphere!==void 0?(v.boundingSphere===null&&v.computeBoundingSphere(),Ne.copy(v.boundingSphere.center)):(_t.boundingSphere===null&&_t.computeBoundingSphere(),Ne.copy(_t.boundingSphere.center)),Ne.applyMatrix4(v.matrixWorld).applyMatrix4(jt)),Array.isArray(dt)){let yt=_t.groups;for(let St=0,Bt=yt.length;St<Bt;St++){let Vt=yt[St],vt=dt[Vt.materialIndex];vt&&vt.visible&&E.push(v,_t,vt,G,Ne.z,Vt,I)}}else dt.visible&&E.push(v,_t,dt,G,Ne.z,null,I)}}let ft=v.children;for(let _t=0,dt=ft.length;_t<dt;_t++)Cc(ft[_t],I,G,k)}function ad(v,I,G,k){let{opaque:H,transmissive:ft,transparent:_t}=v;T.setupLightsView(G),Zt===!0&&Tt.setGlobalState(P.clippingPlanes,G),k&&x.viewport(et.copy(k)),H.length>0&&To(H,I,G),ft.length>0&&To(ft,I,G),_t.length>0&&To(_t,I,G),x.buffers.depth.setTest(!0),x.buffers.depth.setMask(!0),x.buffers.color.setMask(!0),x.setPolygonOffset(!1)}function ld(v,I,G,k){if((G.isScene===!0?G.overrideMaterial:null)!==null)return;if(T.state.transmissionRenderTarget[k.id]===void 0){let vt=ee.has("EXT_color_buffer_half_float")||ee.has("EXT_color_buffer_float");T.state.transmissionRenderTarget[k.id]=new rn(1,1,{generateMipmaps:!0,type:vt?Nn:pn,minFilter:yn,samples:Math.max(4,R.samples),stencilBuffer:s,resolveDepthBuffer:!1,resolveStencilBuffer:!1,storeMultisampledDepthBuffer:!1,storeMultisampledStencilBuffer:!1,colorSpace:Xt.workingColorSpace})}let ft=T.state.transmissionRenderTarget[k.id],_t=k.viewport||et;ft.setSize(_t.z*P.transmissionResolutionScale,_t.w*P.transmissionResolutionScale);let dt=P.getRenderTarget(),yt=P.getActiveCubeFace(),St=P.getActiveMipmapLevel();P.setRenderTarget(ft),P.getClearColor(ce),qt=P.getClearAlpha(),qt<1&&P.setClearColor(16777215,.5),P.clear(),ve&&Ut.render(G);let Bt=P.toneMapping;P.toneMapping=Dn;let Vt=k.viewport;if(k.viewport!==void 0&&(k.viewport=void 0),T.setupLightsView(k),Zt===!0&&Tt.setGlobalState(P.clippingPlanes,k),To(v,G,k),q.updateMultisampleRenderTarget(ft),q.updateRenderTargetMipmap(ft),ee.has("WEBGL_multisampled_render_to_texture")===!1){let vt=!1;for(let Qt=0,Ce=I.length;Qt<Ce;Qt++){let me=I[Qt],{object:le,geometry:We,material:mt,group:Ze}=me;if(mt.side===Se&&le.layers.test(k.layers)){let Yt=mt.side;mt.side=Ke,mt.needsUpdate=!0,cd(le,G,k,We,mt,Ze),mt.side=Yt,mt.needsUpdate=!0,vt=!0}}vt===!0&&(q.updateMultisampleRenderTarget(ft),q.updateRenderTargetMipmap(ft))}P.setRenderTarget(dt,yt,St),P.setClearColor(ce,qt),Vt!==void 0&&(k.viewport=Vt),P.toneMapping=Bt}function To(v,I,G){let k=I.isScene===!0?I.overrideMaterial:null;for(let H=0,ft=v.length;H<ft;H++){let _t=v[H],{object:dt,geometry:yt,group:St}=_t,Bt=_t.material;Bt.allowOverride===!0&&k!==null&&(Bt=k),dt.layers.test(G.layers)&&cd(dt,I,G,yt,Bt,St)}}function cd(v,I,G,k,H,ft){N!==null&&H.isNodeMaterial&&N.setObject(v,H),v.onBeforeRender(P,I,G,k,H,ft),v.modelViewMatrix.multiplyMatrices(G.matrixWorldInverse,v.matrixWorld),v.normalMatrix.getNormalMatrix(v.modelViewMatrix),H.onBeforeRender(P,I,G,k,v,ft),H.transparent===!0&&H.side===Se&&H.forceSinglePass===!1?(H.side=Ke,H.needsUpdate=!0,P.renderBufferDirect(G,I,k,H,v,ft),H.side=Ln,H.needsUpdate=!0,P.renderBufferDirect(G,I,k,H,v,ft),H.side=Se):P.renderBufferDirect(G,I,k,H,v,ft),v.onAfterRender(P,I,G,k,H,ft)}function wo(v,I,G){I.isScene!==!0&&(I=nn);let k=V.get(v),H=T.state.lights,ft=T.state.shadowsArray,_t=H.state.version,dt=at.getParameters(v,H.state,ft,I,G,T.state.lightProbeGridArray),yt=at.getProgramCacheKey(dt),St=k.programs;k.environment=v.isMeshStandardMaterial||v.isMeshLambertMaterial||v.isMeshPhongMaterial?I.environment:null,k.fog=I.fog;let Bt=v.isMeshStandardMaterial||v.isMeshLambertMaterial&&!v.envMap||v.isMeshPhongMaterial&&!v.envMap;k.envMap=rt.get(v.envMap||k.environment,Bt),k.envMapRotation=k.environment!==null&&v.envMap===null?I.environmentRotation:v.envMapRotation,St===void 0&&(v.addEventListener("dispose",Bn),St=new Map,k.programs=St);let Vt=St.get(yt);if(Vt!==void 0){if(k.currentProgram===Vt&&k.lightsStateVersion===_t)return ud(v,dt),Vt}else dt.uniforms=at.getUniforms(v),N!==null&&v.isNodeMaterial&&N.build(v,G,dt),v.onBeforeCompile(dt,P),Vt=at.acquireProgram(dt,yt),St.set(yt,Vt),k.uniforms=dt.uniforms;let vt=k.uniforms;return(!v.isShaderMaterial&&!v.isRawShaderMaterial||v.clipping===!0)&&(vt.clippingPlanes=Tt.uniform),ud(v,dt),k.needsLights=Rg(v),k.lightsStateVersion=_t,k.needsLights&&(vt.ambientLightColor.value=H.state.ambient,vt.lightProbe.value=H.state.probe,vt.sunLights.value=H.state.sun,vt.sunLightShadows.value=H.state.sunShadow,vt.directionalLights.value=H.state.directional,vt.directionalLightShadows.value=H.state.directionalShadow,vt.spotLights.value=H.state.spot,vt.spotLightShadows.value=H.state.spotShadow,vt.rectAreaLights.value=H.state.rectArea,vt.ltc_1.value=H.state.rectAreaLTC1,vt.ltc_2.value=H.state.rectAreaLTC2,vt.pointLights.value=H.state.point,vt.pointLightShadows.value=H.state.pointShadow,vt.hemisphereLights.value=H.state.hemi,vt.sunShadowMatrix.value=H.state.sunShadowMatrix,vt.sunShadowCascade.value=H.state.sunShadowCascade,vt.directionalShadowMatrix.value=H.state.directionalShadowMatrix,vt.spotLightMatrix.value=H.state.spotLightMatrix,vt.spotLightMap.value=H.state.spotLightMap,vt.pointShadowMatrix.value=H.state.pointShadowMatrix),k.lightProbeGrid=T.state.lightProbeGridArray.length>0,k.currentProgram=Vt,k.uniformsList=null,Vt}function hd(v){if(v.uniformsList===null){let I=v.currentProgram.getUniforms();v.uniformsList=Kr.seqWithValue(I.seq,v.uniforms)}return v.uniformsList}function ud(v,I){let G=V.get(v);G.outputColorSpace=I.outputColorSpace,G.batching=I.batching,G.batchingColor=I.batchingColor,G.instancing=I.instancing,G.instancingColor=I.instancingColor,G.instancingMorph=I.instancingMorph,G.skinning=I.skinning,G.morphTargets=I.morphTargets,G.morphNormals=I.morphNormals,G.morphColors=I.morphColors,G.morphTargetsCount=I.morphTargetsCount,G.numClippingPlanes=I.numClippingPlanes,G.numIntersection=I.numClipIntersection,G.vertexAlphas=I.vertexAlphas,G.vertexTangents=I.vertexTangents,G.toneMapping=I.toneMapping}function Tg(v,I){if(v.length===0)return null;if(v.length===1)return v[0].texture!==null?v[0]:null;b.setFromMatrixPosition(I.matrixWorld);for(let G=0,k=v.length;G<k;G++){let H=v[G];if(H.texture!==null&&H.boundingBox.containsPoint(b))return H}return null}function wg(v,I,G,k,H){I.isScene!==!0&&(I=nn),q.resetTextureUnits();let ft=I.fog,_t=k.isMeshStandardMaterial||k.isMeshLambertMaterial||k.isMeshPhongMaterial?I.environment:null,dt=Q===null?P.outputColorSpace:Q.isXRRenderTarget===!0?Q.texture.colorSpace:Xt.workingColorSpace,yt=k.isMeshStandardMaterial||k.isMeshLambertMaterial&&!k.envMap||k.isMeshPhongMaterial&&!k.envMap,St=rt.get(k.envMap||_t,yt),Bt=k.vertexColors===!0&&!!G.attributes.color&&G.attributes.color.itemSize===4,Vt=!!G.attributes.tangent&&(!!k.normalMap||k.anisotropy>0),vt=!!G.morphAttributes.position,Qt=!!G.morphAttributes.normal,Ce=!!G.morphAttributes.color,me=Dn;k.toneMapped&&(Q===null||Q.isXRRenderTarget===!0)&&(me=P.toneMapping);let le=G.morphAttributes.position||G.morphAttributes.normal||G.morphAttributes.color,We=le!==void 0?le.length:0,mt=V.get(k),Ze=T.state.lights;if(Zt===!0&&(he===!0||v!==J)){let de=v===J&&k.id===X;Tt.setState(k,v,de)}let Yt=!1;k.version===mt.__version?(mt.needsLights&&mt.lightsStateVersion!==Ze.state.version||mt.outputColorSpace!==dt||H.isBatchedMesh&&mt.batching===!1||!H.isBatchedMesh&&mt.batching===!0||H.isBatchedMesh&&mt.batchingColor===!0&&H._colorsTexture===null||H.isBatchedMesh&&mt.batchingColor===!1&&H._colorsTexture!==null||H.isInstancedMesh&&mt.instancing===!1||!H.isInstancedMesh&&mt.instancing===!0||H.isSkinnedMesh&&mt.skinning===!1||!H.isSkinnedMesh&&mt.skinning===!0||H.isInstancedMesh&&mt.instancingColor===!0&&H.instanceColor===null||H.isInstancedMesh&&mt.instancingColor===!1&&H.instanceColor!==null||H.isInstancedMesh&&mt.instancingMorph===!0&&H.morphTexture===null||H.isInstancedMesh&&mt.instancingMorph===!1&&H.morphTexture!==null||mt.envMap!==St||k.fog===!0&&mt.fog!==ft||mt.numClippingPlanes!==void 0&&(mt.numClippingPlanes!==Tt.numPlanes||mt.numIntersection!==Tt.numIntersection)||mt.vertexAlphas!==Bt||mt.vertexTangents!==Vt||mt.morphTargets!==vt||mt.morphNormals!==Qt||mt.morphColors!==Ce||mt.toneMapping!==me||mt.morphTargetsCount!==We||!!mt.lightProbeGrid!=T.state.lightProbeGridArray.length>0)&&(Yt=!0):(Yt=!0,mt.__version=k.version);let xn=mt.currentProgram;Yt===!0&&(xn=wo(k,I,H),N&&k.isNodeMaterial&&N.onUpdateProgram(k,xn,mt));let kn=!1,mi=!1,hr=!1,se=xn.getUniforms(),Te=mt.uniforms;if(x.useProgram(xn.program)&&(kn=!0,mi=!0,hr=!0),k.id!==X&&(X=k.id,mi=!0),mt.needsLights){let de=Tg(T.state.lightProbeGridArray,H);mt.lightProbeGrid!==de&&(mt.lightProbeGrid=de,mi=!0)}if(kn||J!==v){x.buffers.depth.getReversed()&&v.reversedDepth!==!0&&(v._reversedDepth=!0,v.updateProjectionMatrix()),se.setValue(O,"projectionMatrix",v.projectionMatrix),se.setValue(O,"viewMatrix",v.matrixWorldInverse);let _i=se.map.cameraPosition;_i!==void 0&&_i.setValue(O,be.setFromMatrixPosition(v.matrixWorld)),R.logarithmicDepthBuffer&&se.setValue(O,"logDepthBufFC",2/(Math.log(v.far+1)/Math.LN2)),(k.isMeshPhongMaterial||k.isMeshToonMaterial||k.isMeshLambertMaterial||k.isMeshBasicMaterial||k.isMeshStandardMaterial||k.isShaderMaterial)&&se.setValue(O,"isOrthographic",v.isOrthographicCamera===!0),J!==v&&(J=v,mi=!0,hr=!0)}if(mt.needsLights&&(Ze.state.sunShadowMap.length>0&&se.setValue(O,"sunShadowMap",Ze.state.sunShadowMap,q),Ze.state.directionalShadowMap.length>0&&se.setValue(O,"directionalShadowMap",Ze.state.directionalShadowMap,q),Ze.state.spotShadowMap.length>0&&se.setValue(O,"spotShadowMap",Ze.state.spotShadowMap,q),Ze.state.pointShadowMap.length>0&&se.setValue(O,"pointShadowMap",Ze.state.pointShadowMap,q)),H.isSkinnedMesh){se.setOptional(O,H,"bindMatrix"),se.setOptional(O,H,"bindMatrixInverse");let de=H.skeleton;de&&(de.boneTexture===null&&de.computeBoneTexture(),se.setValue(O,"boneTexture",de.boneTexture,q))}H.isBatchedMesh&&(se.setOptional(O,H,"batchingTexture"),se.setValue(O,"batchingTexture",H._matricesTexture,q),se.setOptional(O,H,"batchingIdTexture"),se.setValue(O,"batchingIdTexture",H._indirectTexture,q),se.setOptional(O,H,"batchingColorTexture"),H._colorsTexture!==null&&se.setValue(O,"batchingColorTexture",H._colorsTexture,q));let gi=G.morphAttributes;if((gi.position!==void 0||gi.normal!==void 0||gi.color!==void 0)&&L.update(H,G,xn),(mi||mt.receiveShadow!==H.receiveShadow)&&(mt.receiveShadow=H.receiveShadow,se.setValue(O,"receiveShadow",H.receiveShadow)),(k.isMeshStandardMaterial||k.isMeshLambertMaterial||k.isMeshPhongMaterial)&&k.envMap===null&&I.environment!==null&&(Te.envMapIntensity.value=I.environmentIntensity),Te.dfgLUT!==void 0&&(Te.dfgLUT.value=zv()),mi){if(se.setValue(O,"toneMappingExposure",P.toneMappingExposure),mt.needsLights&&Ag(Te,hr),ft&&k.fog===!0&&Et.refreshFogUniforms(Te,ft),Et.refreshMaterialUniforms(Te,k,tt,Y,T.state.transmissionRenderTarget[v.id]),mt.needsLights&&mt.lightProbeGrid){let de=mt.lightProbeGrid;Te.probesSH.value=de.texture,Te.probesMin.value.copy(de.boundingBox.min),Te.probesMax.value.copy(de.boundingBox.max),Te.probesResolution.value.copy(de.resolution)}Kr.upload(O,hd(mt),Te,q)}if(k.isShaderMaterial&&k.uniformsNeedUpdate===!0&&(Kr.upload(O,hd(mt),Te,q),k.uniformsNeedUpdate=!1),k.isSpriteMaterial&&se.setValue(O,"center",H.center),se.setValue(O,"modelViewMatrix",H.modelViewMatrix),se.setValue(O,"normalMatrix",H.normalMatrix),se.setValue(O,"modelMatrix",H.matrixWorld),k.uniformsGroups!==void 0){let de=k.uniformsGroups;for(let _i=0,ur=de.length;_i<ur;_i++){let fd=de[_i];nt.update(fd,xn),nt.bind(fd,xn)}}return xn}function Ag(v,I){v.ambientLightColor.needsUpdate=I,v.lightProbe.needsUpdate=I,v.sunLights.needsUpdate=I,v.sunLightShadows.needsUpdate=I,v.directionalLights.needsUpdate=I,v.directionalLightShadows.needsUpdate=I,v.pointLights.needsUpdate=I,v.pointLightShadows.needsUpdate=I,v.spotLights.needsUpdate=I,v.spotLightShadows.needsUpdate=I,v.rectAreaLights.needsUpdate=I,v.hemisphereLights.needsUpdate=I}function Rg(v){return v.isMeshLambertMaterial||v.isMeshToonMaterial||v.isMeshPhongMaterial||v.isMeshStandardMaterial||v.isShadowMaterial||v.isShaderMaterial&&v.lights===!0}this.getActiveCubeFace=function(){return W},this.getActiveMipmapLevel=function(){return j},this.getRenderTarget=function(){return Q},this.setRenderTargetTextures=function(v,I,G){let k=V.get(v);k.__autoAllocateDepthBuffer=v.resolveDepthBuffer===!1,k.__autoAllocateDepthBuffer===!1&&(k.__useRenderToTexture=!1),V.get(v.texture).__webglTexture=I,V.get(v.depthTexture).__webglTexture=k.__autoAllocateDepthBuffer?void 0:G,k.__hasExternalTextures=!0},this.setRenderTargetFramebuffer=function(v,I){let G=V.get(v);G.__webglFramebuffer=I,G.__useDefaultFramebuffer=I===void 0},this.setRenderTarget=function(v,I=0,G=0){Q=v,W=I,j=G;let k=null,H=!1,ft=!1;if(v){let dt=V.get(v);if(dt.__useDefaultFramebuffer!==void 0){x.bindFramebuffer(O.FRAMEBUFFER,dt.__webglFramebuffer),et.copy(v.viewport),Rt.copy(v.scissor),wt=v.scissorTest,x.viewport(et),x.scissor(Rt),x.setScissorTest(wt),X=-1;return}else if(dt.__webglFramebuffer===void 0)q.setupRenderTarget(v);else if(dt.__hasExternalTextures)q.rebindTextures(v,V.get(v.texture).__webglTexture,V.get(v.depthTexture).__webglTexture);else if(v.depthBuffer){let Bt=v.depthTexture;if(dt.__boundDepthTexture!==Bt){if(Bt!==null&&V.has(Bt)&&(v.width!==Bt.image.width||v.height!==Bt.image.height))throw new Error("THREE.WebGLRenderer: Attached DepthTexture is initialized to the incorrect size.");q.setupDepthRenderbuffer(v)}}let yt=v.texture;(yt.isData3DTexture||yt.isDataArrayTexture||yt.isCompressedArrayTexture)&&(ft=!0);let St=V.get(v).__webglFramebuffer;v.isWebGLCubeRenderTarget?(Array.isArray(St[I])?k=St[I][G]:k=St[I],H=!0):v.samples>0&&q.useMultisampledRTT(v)===!1?k=V.get(v).__webglMultisampledFramebuffer:Array.isArray(St)?k=St[G]:k=St,et.copy(v.viewport),Rt.copy(v.scissor),wt=v.scissorTest}else et.copy(gt).multiplyScalar(tt).floor(),Rt.copy(Ht).multiplyScalar(tt).floor(),wt=Le;if(G!==0&&(k=z),x.bindFramebuffer(O.FRAMEBUFFER,k)&&x.drawBuffers(v,k),x.viewport(et),x.scissor(Rt),x.setScissorTest(wt),H){let dt=V.get(v.texture);O.framebufferTexture2D(O.FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_CUBE_MAP_POSITIVE_X+I,dt.__webglTexture,G)}else if(ft){let dt=I;for(let yt=0;yt<v.textures.length;yt++){let St=V.get(v.textures[yt]);O.framebufferTextureLayer(O.FRAMEBUFFER,O.COLOR_ATTACHMENT0+yt,St.__webglTexture,G,dt)}}else if(v!==null&&G!==0){let dt=V.get(v.texture);O.framebufferTexture2D(O.FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_2D,dt.__webglTexture,G)}X=-1};function dd(v){let I=V.get(v);return(I.__readFormat!==v.format||I.__readType!==v.type)&&(I.__readFormat=v.format,I.__readType=v.type,I.__formatReadable=R.textureFormatReadable(v.format),I.__typeReadable=R.textureTypeReadable(v.type)),I}this.readRenderTargetPixels=function(v,I,G,k,H,ft,_t,dt=0){if(!(v&&v.isWebGLRenderTarget)){It("WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let yt=V.get(v).__webglFramebuffer;if(v.isWebGLCubeRenderTarget&&_t!==void 0&&(yt=yt[_t]),yt){x.bindFramebuffer(O.FRAMEBUFFER,yt);try{let St=v.textures[dt],Bt=St.format,Vt=St.type;v.textures.length>1&&O.readBuffer(O.COLOR_ATTACHMENT0+dt);let vt=dd(St);if(vt.__formatReadable===!1){It("WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(vt.__typeReadable===!1){It("WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}I>=0&&I<=v.width-k&&G>=0&&G<=v.height-H&&O.readPixels(I,G,k,H,ht.convert(Bt),ht.convert(Vt),ft)}finally{let St=Q!==null?V.get(Q).__webglFramebuffer:null;x.bindFramebuffer(O.FRAMEBUFFER,St)}}},this.readRenderTargetPixelsAsync=async function(v,I,G,k,H,ft,_t,dt=0){if(!(v&&v.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let yt=V.get(v).__webglFramebuffer;if(v.isWebGLCubeRenderTarget&&_t!==void 0&&(yt=yt[_t]),yt)if(I>=0&&I<=v.width-k&&G>=0&&G<=v.height-H){x.bindFramebuffer(O.FRAMEBUFFER,yt);let St=v.textures[dt],Bt=St.format,Vt=St.type;v.textures.length>1&&O.readBuffer(O.COLOR_ATTACHMENT0+dt);let vt=dd(St);if(vt.__formatReadable===!1)throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(vt.__typeReadable===!1)throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");let Qt=O.createBuffer();O.bindBuffer(O.PIXEL_PACK_BUFFER,Qt),O.bufferData(O.PIXEL_PACK_BUFFER,ft.byteLength,O.STREAM_READ),O.readPixels(I,G,k,H,ht.convert(Bt),ht.convert(Vt),0),O.bindBuffer(O.PIXEL_PACK_BUFFER,null);let Ce=Q!==null?V.get(Q).__webglFramebuffer:null;x.bindFramebuffer(O.FRAMEBUFFER,Ce);let me=O.fenceSync(O.SYNC_GPU_COMMANDS_COMPLETE,0);return O.flush(),await wf(O,me,4),O.bindBuffer(O.PIXEL_PACK_BUFFER,Qt),O.getBufferSubData(O.PIXEL_PACK_BUFFER,0,ft),O.bindBuffer(O.PIXEL_PACK_BUFFER,null),O.deleteBuffer(Qt),O.deleteSync(me),ft}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")},this.copyFramebufferToTexture=function(v,I=null,G=0){let k=Math.pow(2,-G),H=Math.floor(v.image.width*k),ft=Math.floor(v.image.height*k),_t=I!==null?I.x:0,dt=I!==null?I.y:0;q.setTexture2D(v,0),O.copyTexSubImage2D(O.TEXTURE_2D,G,0,0,_t,dt,H,ft),x.unbindTexture()},this.copyTextureToTexture=function(v,I,G=null,k=null,H=0,ft=0){let _t,dt,yt,St,Bt,Vt,vt,Qt,Ce,me=v.isCompressedTexture?v.mipmaps[ft]:v.image;if(G!==null)_t=G.max.x-G.min.x,dt=G.max.y-G.min.y,yt=G.isBox3?G.max.z-G.min.z:1,St=G.min.x,Bt=G.min.y,Vt=G.isBox3?G.min.z:0;else{let Te=Math.pow(2,-H);_t=Math.floor(me.width*Te),dt=Math.floor(me.height*Te),v.isDataArrayTexture?yt=me.depth:v.isData3DTexture?yt=Math.floor(me.depth*Te):yt=1,St=0,Bt=0,Vt=0}k!==null?(vt=k.x,Qt=k.y,Ce=k.z):(vt=0,Qt=0,Ce=0);let le=ht.convert(I.format),We=ht.convert(I.type),mt;I.isData3DTexture?(q.setTexture3D(I,0),mt=O.TEXTURE_3D):I.isDataArrayTexture||I.isCompressedArrayTexture?(q.setTexture2DArray(I,0),mt=O.TEXTURE_2D_ARRAY):(q.setTexture2D(I,0),mt=O.TEXTURE_2D),x.activeTexture(O.TEXTURE0),x.pixelStorei(O.UNPACK_FLIP_Y_WEBGL,I.flipY),x.pixelStorei(O.UNPACK_PREMULTIPLY_ALPHA_WEBGL,I.premultiplyAlpha),x.pixelStorei(O.UNPACK_ALIGNMENT,I.unpackAlignment);let Ze=x.getParameter(O.UNPACK_ROW_LENGTH),Yt=x.getParameter(O.UNPACK_IMAGE_HEIGHT),xn=x.getParameter(O.UNPACK_SKIP_PIXELS),kn=x.getParameter(O.UNPACK_SKIP_ROWS),mi=x.getParameter(O.UNPACK_SKIP_IMAGES);x.pixelStorei(O.UNPACK_ROW_LENGTH,me.width),x.pixelStorei(O.UNPACK_IMAGE_HEIGHT,me.height),x.pixelStorei(O.UNPACK_SKIP_PIXELS,St),x.pixelStorei(O.UNPACK_SKIP_ROWS,Bt),x.pixelStorei(O.UNPACK_SKIP_IMAGES,Vt);let hr=v.isDataArrayTexture||v.isData3DTexture,se=I.isDataArrayTexture||I.isData3DTexture;if(v.isDepthTexture){let Te=V.get(v),gi=V.get(I),de=V.get(Te.__renderTarget),_i=V.get(gi.__renderTarget);x.bindFramebuffer(O.READ_FRAMEBUFFER,de.__webglFramebuffer),x.bindFramebuffer(O.DRAW_FRAMEBUFFER,_i.__webglFramebuffer);for(let ur=0;ur<yt;ur++)hr&&(O.framebufferTextureLayer(O.READ_FRAMEBUFFER,O.COLOR_ATTACHMENT0,V.get(v).__webglTexture,H,Vt+ur),O.framebufferTextureLayer(O.DRAW_FRAMEBUFFER,O.COLOR_ATTACHMENT0,V.get(I).__webglTexture,ft,Ce+ur)),O.blitFramebuffer(St,Bt,_t,dt,vt,Qt,_t,dt,O.DEPTH_BUFFER_BIT,O.NEAREST);x.bindFramebuffer(O.READ_FRAMEBUFFER,null),x.bindFramebuffer(O.DRAW_FRAMEBUFFER,null)}else if(H!==0||v.isRenderTargetTexture||V.has(v)){let Te=V.get(v),gi=V.get(I);x.bindFramebuffer(O.READ_FRAMEBUFFER,D),x.bindFramebuffer(O.DRAW_FRAMEBUFFER,B);for(let de=0;de<yt;de++)hr?O.framebufferTextureLayer(O.READ_FRAMEBUFFER,O.COLOR_ATTACHMENT0,Te.__webglTexture,H,Vt+de):O.framebufferTexture2D(O.READ_FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_2D,Te.__webglTexture,H),se?O.framebufferTextureLayer(O.DRAW_FRAMEBUFFER,O.COLOR_ATTACHMENT0,gi.__webglTexture,ft,Ce+de):O.framebufferTexture2D(O.DRAW_FRAMEBUFFER,O.COLOR_ATTACHMENT0,O.TEXTURE_2D,gi.__webglTexture,ft),H!==0?O.blitFramebuffer(St,Bt,_t,dt,vt,Qt,_t,dt,O.COLOR_BUFFER_BIT,O.NEAREST):se?O.copyTexSubImage3D(mt,ft,vt,Qt,Ce+de,St,Bt,_t,dt):O.copyTexSubImage2D(mt,ft,vt,Qt,St,Bt,_t,dt);x.bindFramebuffer(O.READ_FRAMEBUFFER,null),x.bindFramebuffer(O.DRAW_FRAMEBUFFER,null)}else se?v.isDataTexture||v.isData3DTexture?O.texSubImage3D(mt,ft,vt,Qt,Ce,_t,dt,yt,le,We,me.data):I.isCompressedArrayTexture?O.compressedTexSubImage3D(mt,ft,vt,Qt,Ce,_t,dt,yt,le,me.data):O.texSubImage3D(mt,ft,vt,Qt,Ce,_t,dt,yt,le,We,me):v.isDataTexture?O.texSubImage2D(O.TEXTURE_2D,ft,vt,Qt,_t,dt,le,We,me.data):v.isCompressedTexture?O.compressedTexSubImage2D(O.TEXTURE_2D,ft,vt,Qt,me.width,me.height,le,me.data):O.texSubImage2D(O.TEXTURE_2D,ft,vt,Qt,_t,dt,le,We,me);x.pixelStorei(O.UNPACK_ROW_LENGTH,Ze),x.pixelStorei(O.UNPACK_IMAGE_HEIGHT,Yt),x.pixelStorei(O.UNPACK_SKIP_PIXELS,xn),x.pixelStorei(O.UNPACK_SKIP_ROWS,kn),x.pixelStorei(O.UNPACK_SKIP_IMAGES,mi),ft===0&&I.generateMipmaps&&O.generateMipmap(mt),x.unbindTexture()},this.initRenderTarget=function(v){V.get(v).__webglFramebuffer===void 0&&q.setupRenderTarget(v)},this.initTexture=function(v){v.isCubeTexture?q.setTextureCube(v,0):v.isData3DTexture?q.setTexture3D(v,0):v.isDataArrayTexture||v.isCompressedArrayTexture?q.setTexture2DArray(v,0):q.setTexture2D(v,0),x.unbindTexture()},this.resetState=function(){W=0,j=0,Q=null,x.reset(),pt.reset()},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return Pn}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(t){this._outputColorSpace=t;let e=this.getContext();e.drawingBufferColorSpace=Xt._getDrawingBufferColorSpace(t),e.unpackColorSpace=Xt._getUnpackColorSpace()}};var ru={debug:0,info:1,warn:2,error:3},nu=typeof process<"u"?process.env?.LOG_LEVEL:void 0,Vv=nu&&Object.prototype.hasOwnProperty.call(ru,nu)?nu:"info";function Gv(i){return ru[i]>=ru[Vv]}var dp="[REDACTED]",Wv=[/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,/eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,/AKIA[0-9A-Z]{16}/g,/gh[pousr]_[A-Za-z0-9_]{36,}/g,/[sp]k_(live|test)_[A-Za-z0-9]{24,}/g,/(?:api[_-]?key|api[_-]?secret|access[_-]?token|auth[_-]?token|secret[_-]?key|password)\s*[:=]\s*['"]?[A-Za-z0-9\-._~+/]{8,}['"]?/gi,/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],jv=/pass(?:word|wd)|secret|token|authorization|api[_-]?key|access[_-]?key|private[_-]?key|credential/i;function su(i){let t=i;for(let e of Wv)e.lastIndex=0,t=t.replace(e,dp);return t}function Nl(i,t=new WeakSet){if(typeof i=="string")return su(i);if(i instanceof Error)return su(i.stack??`${i.name}: ${i.message}`);if(Array.isArray(i)){if(t.has(i))return"[Circular]";t.add(i);try{return i.map(e=>Nl(e,t))}finally{t.delete(i)}}if(i!==null&&typeof i=="object"){if(t.has(i))return"[Circular]";t.add(i);try{let e={};for(let[n,r]of Object.entries(i))e[n]=jv.test(n)?dp:Nl(r,t);return e}finally{t.delete(i)}}return i}function Xv(i){return i.map(t=>Nl(t))}var cp=new Set,iu=!1;function qv(i){let t=new WeakSet;try{return JSON.stringify(i,(n,r)=>{if(typeof r=="bigint")return r.toString();if(typeof r=="object"&&r!==null){if(t.has(r))return"[Circular]";t.add(r)}return r})??String(i)}catch{return String(i)}}function hp(i){return typeof i=="string"?i:i instanceof Error?i.stack??`${i.name}: ${i.message}`:i!==null&&typeof i=="object"?qv(i):String(i)}function up(i){let t=i.map(e=>e instanceof Error?hp(e):hp(Nl(e)));return su(t.join(" "))}function Yv(i,t){if(cp.size===0||iu)return;iu=!0;let e={level:i,message:up(t),timestamp:Date.now()};try{for(let n of cp)try{n(e)}catch(r){console.error("[manim-web] log listener threw:",up([r]))}}finally{iu=!1}}function Ol(i,t){Gv(i)&&(console[i]("[manim-web]",...Xv(t)),Yv(i,t))}var tn={debug:(...i)=>Ol("debug",i),info:(...i)=>Ol("info",i),warn:(...i)=>Ol("warn",i),error:(...i)=>Ol("error",i)};var Ul=class{_renderer;_width;_height;_backgroundColor;_backgroundOpacity;_alpha;_contextLost=!1;_autoPixelRatio;_maxPixelRatio;constructor(t,e={}){let{width:n=t.clientWidth||800,height:r=t.clientHeight||450,backgroundColor:s="#000000",antialias:o=!0,maxPixelRatio:a=3,pixelRatio:l=typeof window<"u"?Math.min(window.devicePixelRatio||1,a):1,powerPreference:c="high-performance",alpha:h=!1,backgroundOpacity:d=1,preserveDrawingBuffer:u=!0,canvas:f}=e;this._maxPixelRatio=a,this._autoPixelRatio=e.pixelRatio==null,this._backgroundOpacity=Math.max(0,Math.min(1,d)),this._alpha=h||this._backgroundOpacity<1,this._width=n,this._height=r,this._backgroundColor=new it(s),this._renderer=new Ll({canvas:f,antialias:o,alpha:this._alpha,preserveDrawingBuffer:u,powerPreference:c,stencil:!0}),this._renderer.setSize(this._width,this._height),this._renderer.setPixelRatio(Math.min(l,this._maxPixelRatio)),this._renderer.setClearColor(this._backgroundColor,this._backgroundOpacity),this._renderer.sortObjects=!0;let p=this._renderer.domElement;p.addEventListener("webglcontextlost",_=>{_.preventDefault(),this._contextLost=!0,tn.warn("Renderer: WebGL context lost. Rendering suspended.")}),p.addEventListener("webglcontextrestored",()=>{this._contextLost=!1,tn.warn("Renderer: WebGL context restored.")}),f||t.appendChild(this._renderer.domElement)}get isContextLost(){return this._contextLost}get width(){return this._width}get height(){return this._height}get backgroundColor(){return this._backgroundColor}set backgroundColor(t){this._backgroundColor=t instanceof it?t:new it(t),this._renderer.setClearColor(this._backgroundColor,this._backgroundOpacity)}get backgroundOpacity(){return this._backgroundOpacity}set backgroundOpacity(t){let e=Math.max(0,Math.min(1,t));!this._alpha&&e<1&&tn.warn("Renderer: backgroundOpacity < 1 has no effect because the WebGL context was created without alpha. Set backgroundOpacity < 1 in the initial options."),this._backgroundOpacity=e,this._renderer.setClearColor(this._backgroundColor,this._backgroundOpacity)}render(t,e){this._contextLost||this._renderer.render(t,e)}resize(t,e){this._width=t,this._height=e,this._autoPixelRatio&&typeof window<"u"&&this._renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,this._maxPixelRatio)),this._renderer.setSize(t,e)}getCanvas(){return this._renderer.domElement}getThreeRenderer(){return this._renderer}dispose(){let t=this._renderer.domElement;t.parentElement&&t.parentElement.removeChild(t),this._renderer.dispose()}};var oo=class{_width;_height;_backgroundColor;_backgroundOpacity;constructor(t={}){this._width=t.width??800,this._height=t.height??450,this._backgroundColor=new it(t.backgroundColor??"#000000"),this._backgroundOpacity=t.backgroundOpacity??1}get isContextLost(){return!1}get width(){return this._width}get height(){return this._height}get backgroundColor(){return this._backgroundColor}set backgroundColor(t){this._backgroundColor=t instanceof it?t:new it(t)}get backgroundOpacity(){return this._backgroundOpacity}set backgroundOpacity(t){this._backgroundOpacity=Math.max(0,Math.min(1,t))}render(t,e){}resize(t,e){this._width=t,this._height=e}getCanvas(){throw new Error("getCanvas() is not available in headless mode. Create a Scene with a container for rendering.")}getThreeRenderer(){throw new Error("getThreeRenderer() is not available in headless mode. Create a Scene with a container for rendering.")}dispose(){}};var ou=[0,1,0],au=[0,-1,0],lu=[-1,0,0],ts=[1,0,0];function ai(i){return i._isVMobject}var fp=new re,Bl=new w,es=class extends Ji{constructor(){super(),this.isLineSegmentsGeometry=!0,this.type="LineSegmentsGeometry";let t=[-1,2,0,1,2,0,-1,1,0,1,1,0,-1,0,0,1,0,0,-1,-1,0,1,-1,0],e=[-1,2,1,2,-1,1,1,1,-1,-1,1,-1,-1,-2,1,-2],n=[0,2,1,2,3,1,2,4,3,4,5,3,4,6,5,6,7,5];this.setIndex(n),this.setAttribute("position",new pe(t,3)),this.setAttribute("uv",new pe(e,2))}applyMatrix4(t){let e=this.attributes.instanceStart,n=this.attributes.instanceEnd;return e!==void 0&&(e.applyMatrix4(t),n.applyMatrix4(t),e.needsUpdate=!0),this.boundingBox!==null&&this.computeBoundingBox(),this.boundingSphere!==null&&this.computeBoundingSphere(),this}setPositions(t){let e;t instanceof Float32Array?e=t:Array.isArray(t)&&(e=new Float32Array(t));let n=new Ci(e,6,1);return this.setAttribute("instanceStart",new In(n,3,0)),this.setAttribute("instanceEnd",new In(n,3,3)),this.instanceCount=this.attributes.instanceStart.count,this.computeBoundingBox(),this.computeBoundingSphere(),this}setColors(t){let e;t instanceof Float32Array?e=t:Array.isArray(t)&&(e=new Float32Array(t));let n=new Ci(e,6,1);return this.setAttribute("instanceColorStart",new In(n,3,0)),this.setAttribute("instanceColorEnd",new In(n,3,3)),this}fromWireframeGeometry(t){return this.setPositions(t.attributes.position.array),this}fromEdgesGeometry(t){return this.setPositions(t.attributes.position.array),this}fromMesh(t){return this.fromWireframeGeometry(new Hs(t.geometry)),this}fromLineSegments(t){let e=t.geometry;return this.setPositions(e.attributes.position.array),this}computeBoundingBox(){this.boundingBox===null&&(this.boundingBox=new re);let t=this.attributes.instanceStart,e=this.attributes.instanceEnd;t!==void 0&&e!==void 0&&(this.boundingBox.setFromBufferAttribute(t),fp.setFromBufferAttribute(e),this.boundingBox.union(fp))}computeBoundingSphere(){this.boundingSphere===null&&(this.boundingSphere=new on),this.boundingBox===null&&this.computeBoundingBox();let t=this.attributes.instanceStart,e=this.attributes.instanceEnd;if(t!==void 0&&e!==void 0){let n=this.boundingSphere.center;this.boundingBox.getCenter(n);let r=0;for(let s=0,o=t.count;s<o;s++)Bl.fromBufferAttribute(t,s),r=Math.max(r,n.distanceToSquared(Bl)),Bl.fromBufferAttribute(e,s),r=Math.max(r,n.distanceToSquared(Bl));this.boundingSphere.radius=Math.sqrt(r),isNaN(this.boundingSphere.radius)&&console.error("THREE.LineSegmentsGeometry.computeBoundingSphere(): Computed radius is NaN. The instanced position data is likely to have NaN values.",this)}}toJSON(){}};st.line={worldUnits:{value:1},linewidth:{value:1},resolution:{value:new xt},dashOffset:{value:0},dashScale:{value:1},dashSize:{value:1},gapSize:{value:1}};Qe.line={uniforms:no.merge([st.common,st.fog,st.line]),vertexShader:`
		#include <common>
		#include <color_pars_vertex>
		#include <fog_pars_vertex>
		#include <logdepthbuf_pars_vertex>
		#include <clipping_planes_pars_vertex>

		uniform float linewidth;
		uniform vec2 resolution;

		attribute vec3 instanceStart;
		attribute vec3 instanceEnd;

		attribute vec3 instanceColorStart;
		attribute vec3 instanceColorEnd;

		#ifdef WORLD_UNITS

			varying vec4 worldPos;
			varying vec3 worldStart;
			varying vec3 worldEnd;

			#ifdef USE_DASH

				varying vec2 vUv;

			#endif

		#else

			varying vec2 vUv;

		#endif

		#ifdef USE_DASH

			uniform float dashScale;
			attribute float instanceDistanceStart;
			attribute float instanceDistanceEnd;
			varying float vLineDistance;

		#endif

		float trimSegmentAlpha( const in vec4 start, const in vec4 end ) {

			// compute the interpolation factor needed to trim the segment so it terminates
			// between the camera plane and the near plane

			// conservative estimate of the near plane
			float a = projectionMatrix[ 2 ][ 2 ]; // 3nd entry in 3th column
			float b = projectionMatrix[ 3 ][ 2 ]; // 3nd entry in 4th column

			// we need different nearEstimate formula for reversed and default depth buffer
			// a is positive with a reversed depth buffer so it can be used for controlling the code flow
			float nearEstimate = ( a > 0.0 ) ? ( - b / ( a + 1.0 ) ) : ( - 0.5 * b / a );

			return ( nearEstimate - start.z ) / ( end.z - start.z );

		}

		void main() {

			#ifdef USE_COLOR

				vColor.xyz = ( position.y < 0.5 ) ? instanceColorStart : instanceColorEnd;

			#endif

			float aspect = resolution.x / resolution.y;

			// camera space
			vec4 start = modelViewMatrix * vec4( instanceStart, 1.0 );
			vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );

			#ifdef USE_DASH

				float lineDistanceStart = dashScale * instanceDistanceStart;
				float lineDistanceEnd = dashScale * instanceDistanceEnd;

			#endif

			#ifdef WORLD_UNITS

				worldStart = start.xyz;
				worldEnd = end.xyz;

			#else

				vUv = uv;

			#endif

			// special case for perspective projection, and segments that terminate either in, or behind, the camera plane
			// clearly the gpu firmware has a way of addressing this issue when projecting into ndc space
			// but we need to perform ndc-space calculations in the shader, so we must address this issue directly
			// perhaps there is a more elegant solution -- WestLangley

			bool perspective = ( projectionMatrix[ 2 ][ 3 ] == - 1.0 ); // 4th entry in the 3rd column

			if ( perspective ) {

				if ( start.z < 0.0 && end.z >= 0.0 ) {

					float alpha = trimSegmentAlpha( start, end );
					end.xyz = mix( start.xyz, end.xyz, alpha );

					#ifdef USE_DASH

						lineDistanceEnd = mix( lineDistanceStart, lineDistanceEnd, alpha );

					#endif

				} else if ( end.z < 0.0 && start.z >= 0.0 ) {

					float alpha = trimSegmentAlpha( end, start );
					start.xyz = mix( end.xyz, start.xyz, alpha );

					#ifdef USE_DASH

						lineDistanceStart = mix( lineDistanceEnd, lineDistanceStart, alpha );

					#endif

				}

			}

			#ifdef USE_DASH

				vLineDistance = ( position.y < 0.5 ) ? lineDistanceStart : lineDistanceEnd;
				vUv = uv;

			#endif

			// clip space
			vec4 clipStart = projectionMatrix * start;
			vec4 clipEnd = projectionMatrix * end;

			// ndc space
			vec3 ndcStart = clipStart.xyz / clipStart.w;
			vec3 ndcEnd = clipEnd.xyz / clipEnd.w;

			// direction
			vec2 dir = ndcEnd.xy - ndcStart.xy;

			// account for clip-space aspect ratio
			dir.x *= aspect;
			dir = normalize( dir );

			#ifdef WORLD_UNITS

				vec3 worldDir = normalize( end.xyz - start.xyz );
				vec3 tmpFwd = normalize( mix( start.xyz, end.xyz, 0.5 ) );
				vec3 worldUp = normalize( cross( worldDir, tmpFwd ) );
				vec3 worldFwd = cross( worldDir, worldUp );
				worldPos = position.y < 0.5 ? start: end;

				// height offset
				float hw = linewidth * 0.5;
				worldPos.xyz += position.x < 0.0 ? hw * worldUp : - hw * worldUp;

				// don't extend the line if we're rendering dashes because we
				// won't be rendering the endcaps
				#ifndef USE_DASH

					// cap extension
					worldPos.xyz += position.y < 0.5 ? - hw * worldDir : hw * worldDir;

					// add width to the box
					worldPos.xyz += worldFwd * hw;

					// endcaps
					if ( position.y > 1.0 || position.y < 0.0 ) {

						worldPos.xyz -= worldFwd * 2.0 * hw;

					}

				#endif

				// project the worldpos
				vec4 clip = projectionMatrix * worldPos;

				// shift the depth of the projected points so the line
				// segments overlap neatly
				vec3 clipPose = ( position.y < 0.5 ) ? ndcStart : ndcEnd;
				clip.z = clipPose.z * clip.w;

			#else

				vec2 offset = vec2( dir.y, - dir.x );
				// undo aspect ratio adjustment
				dir.x /= aspect;
				offset.x /= aspect;

				// sign flip
				if ( position.x < 0.0 ) offset *= - 1.0;

				// endcaps
				if ( position.y < 0.0 ) {

					offset += - dir;

				} else if ( position.y > 1.0 ) {

					offset += dir;

				}

				// adjust for linewidth
				offset *= linewidth;

				// adjust for clip-space to screen-space conversion // maybe resolution should be based on viewport ...
				offset /= resolution.y;

				// select end
				vec4 clip = ( position.y < 0.5 ) ? clipStart : clipEnd;

				// back to clip space
				offset *= clip.w;

				clip.xy += offset;

			#endif

			gl_Position = clip;

			vec4 mvPosition = ( position.y < 0.5 ) ? start : end; // this is an approximation

			#include <logdepthbuf_vertex>
			#include <clipping_planes_vertex>
			#include <fog_vertex>

		}
		`,fragmentShader:`
		uniform vec3 diffuse;
		uniform float opacity;
		uniform float linewidth;

		#ifdef USE_DASH

			uniform float dashOffset;
			uniform float dashSize;
			uniform float gapSize;

		#endif

		varying float vLineDistance;

		#ifdef WORLD_UNITS

			varying vec4 worldPos;
			varying vec3 worldStart;
			varying vec3 worldEnd;

			#ifdef USE_DASH

				varying vec2 vUv;

			#endif

		#else

			varying vec2 vUv;

		#endif

		#include <common>
		#include <color_pars_fragment>
		#include <fog_pars_fragment>
		#include <logdepthbuf_pars_fragment>
		#include <clipping_planes_pars_fragment>

		vec2 closestLineToLine(vec3 p1, vec3 p2, vec3 p3, vec3 p4) {

			float mua;
			float mub;

			vec3 p13 = p1 - p3;
			vec3 p43 = p4 - p3;

			vec3 p21 = p2 - p1;

			float d1343 = dot( p13, p43 );
			float d4321 = dot( p43, p21 );
			float d1321 = dot( p13, p21 );
			float d4343 = dot( p43, p43 );
			float d2121 = dot( p21, p21 );

			float denom = d2121 * d4343 - d4321 * d4321;

			float numer = d1343 * d4321 - d1321 * d4343;

			mua = numer / denom;
			mua = clamp( mua, 0.0, 1.0 );
			mub = ( d1343 + d4321 * ( mua ) ) / d4343;
			mub = clamp( mub, 0.0, 1.0 );

			return vec2( mua, mub );

		}

		void main() {

			float alpha = opacity;
			vec4 diffuseColor = vec4( diffuse, alpha );

			#include <clipping_planes_fragment>

			#ifdef USE_DASH

				if ( vUv.y < - 1.0 || vUv.y > 1.0 ) discard; // discard endcaps

				if ( mod( vLineDistance + dashOffset, dashSize + gapSize ) > dashSize ) discard; // todo - FIX

			#endif

			#ifdef WORLD_UNITS

				// Find the closest points on the view ray and the line segment
				vec3 rayEnd = normalize( worldPos.xyz ) * 1e5;
				vec3 lineDir = worldEnd - worldStart;
				vec2 params = closestLineToLine( worldStart, worldEnd, vec3( 0.0, 0.0, 0.0 ), rayEnd );

				vec3 p1 = worldStart + lineDir * params.x;
				vec3 p2 = rayEnd * params.y;
				vec3 delta = p1 - p2;
				float len = length( delta );
				float norm = len / linewidth;

				#ifndef USE_DASH

					#ifdef USE_ALPHA_TO_COVERAGE

						float dnorm = fwidth( norm );
						alpha = 1.0 - smoothstep( 0.5 - dnorm, 0.5 + dnorm, norm );

					#else

						if ( norm > 0.5 ) {

							discard;

						}

					#endif

				#endif

			#else

				#ifdef USE_ALPHA_TO_COVERAGE

					// artifacts appear on some hardware if a derivative is taken within a conditional
					float a = vUv.x;
					float b = ( vUv.y > 0.0 ) ? vUv.y - 1.0 : vUv.y + 1.0;
					float len2 = a * a + b * b;
					float dlen = fwidth( len2 );

					if ( abs( vUv.y ) > 1.0 ) {

						alpha = 1.0 - smoothstep( 1.0 - dlen, 1.0 + dlen, len2 );

					}

				#else

					if ( abs( vUv.y ) > 1.0 ) {

						float a = vUv.x;
						float b = ( vUv.y > 0.0 ) ? vUv.y - 1.0 : vUv.y + 1.0;
						float len2 = a * a + b * b;

						if ( len2 > 1.0 ) discard;

					}

				#endif

			#endif

			#include <logdepthbuf_fragment>
			#include <color_fragment>

			gl_FragColor = vec4( diffuseColor.rgb, alpha );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>
			#include <fog_fragment>
			#include <premultiplied_alpha_fragment>

		}
		`};var Fi=class extends xe{constructor(t){super({type:"LineMaterial",uniforms:no.clone(Qe.line.uniforms),vertexShader:Qe.line.vertexShader,fragmentShader:Qe.line.fragmentShader,clipping:!0}),this.isLineMaterial=!0,this.setValues(t)}get color(){return this.uniforms.diffuse.value}set color(t){this.uniforms.diffuse.value=t}get worldUnits(){return"WORLD_UNITS"in this.defines}set worldUnits(t){t===!0!==this.worldUnits&&(this.needsUpdate=!0),t===!0?this.defines.WORLD_UNITS="":delete this.defines.WORLD_UNITS}get linewidth(){return this.uniforms.linewidth.value}set linewidth(t){this.uniforms.linewidth&&(this.uniforms.linewidth.value=t)}get dashed(){return"USE_DASH"in this.defines}set dashed(t){t===!0!==this.dashed&&(this.needsUpdate=!0),t===!0?this.defines.USE_DASH="":delete this.defines.USE_DASH}get dashScale(){return this.uniforms.dashScale.value}set dashScale(t){this.uniforms.dashScale.value=t}get dashSize(){return this.uniforms.dashSize.value}set dashSize(t){this.uniforms.dashSize.value=t}get dashOffset(){return this.uniforms.dashOffset.value}set dashOffset(t){this.uniforms.dashOffset.value=t}get gapSize(){return this.uniforms.gapSize.value}set gapSize(t){this.uniforms.gapSize.value=t}get opacity(){return this.uniforms.opacity.value}set opacity(t){this.uniforms&&(this.uniforms.opacity.value=t)}get resolution(){return this.uniforms.resolution.value}set resolution(t){this.uniforms.resolution.value.copy(t)}get alphaToCoverage(){return"USE_ALPHA_TO_COVERAGE"in this.defines}set alphaToCoverage(t){this.defines&&(t===!0!==this.alphaToCoverage&&(this.needsUpdate=!0),t===!0?this.defines.USE_ALPHA_TO_COVERAGE="":delete this.defines.USE_ALPHA_TO_COVERAGE)}};var cu=new ie,pp=new w,mp=new w,He=new ie,ze=new ie,qn=new ie,hu=new w,uu=new Dt,Ve=new Ws,gp=new w,kl=new re,Hl=new on,Yn=new ie,Zn,rr;function _p(i,t,e){return Yn.set(0,0,-t,1).applyMatrix4(i.projectionMatrix),Yn.multiplyScalar(1/Yn.w),Yn.x=rr/e.width,Yn.y=rr/e.height,Yn.applyMatrix4(i.projectionMatrixInverse),Yn.multiplyScalar(1/Yn.w),Math.abs(Math.max(Yn.x,Yn.y))}function Zv(i,t){let e=i.matrixWorld,n=i.geometry,r=n.attributes.instanceStart,s=n.attributes.instanceEnd,o=Math.min(n.instanceCount,r.count);for(let a=0,l=o;a<l;a++){Ve.start.fromBufferAttribute(r,a),Ve.end.fromBufferAttribute(s,a),Ve.applyMatrix4(e);let c=new w,h=new w;Zn.distanceSqToSegment(Ve.start,Ve.end,h,c),h.distanceTo(c)<rr*.5&&t.push({point:h,pointOnLine:c,distance:Zn.origin.distanceTo(h),object:i,face:null,faceIndex:a,uv:null,uv1:null})}}function $v(i,t,e){let n=t.projectionMatrix,s=i.material.resolution,o=i.matrixWorld,a=i.geometry,l=a.attributes.instanceStart,c=a.attributes.instanceEnd,h=Math.min(a.instanceCount,l.count),d=-t.near;Zn.at(1,qn),qn.w=1,qn.applyMatrix4(t.matrixWorldInverse),qn.applyMatrix4(n),qn.multiplyScalar(1/qn.w),qn.x*=s.x/2,qn.y*=s.y/2,qn.z=0,hu.copy(qn),uu.multiplyMatrices(t.matrixWorldInverse,o);for(let u=0,f=h;u<f;u++){if(He.fromBufferAttribute(l,u),ze.fromBufferAttribute(c,u),He.w=1,ze.w=1,He.applyMatrix4(uu),ze.applyMatrix4(uu),He.z>d&&ze.z>d)continue;if(He.z>d){let S=He.z-ze.z,b=(He.z-d)/S;He.lerp(ze,b)}else if(ze.z>d){let S=ze.z-He.z,b=(ze.z-d)/S;ze.lerp(He,b)}He.applyMatrix4(n),ze.applyMatrix4(n),He.multiplyScalar(1/He.w),ze.multiplyScalar(1/ze.w),He.x*=s.x/2,He.y*=s.y/2,ze.x*=s.x/2,ze.y*=s.y/2,Ve.start.copy(He),Ve.start.z=0,Ve.end.copy(ze),Ve.end.z=0;let _=Ve.closestPointToPointParameter(hu,!0);Ve.at(_,gp);let g=Oh.lerp(He.z,ze.z,_),m=g>=-1&&g<=1,M=hu.distanceTo(gp)<rr*.5;if(m&&M){Ve.start.fromBufferAttribute(l,u),Ve.end.fromBufferAttribute(c,u),Ve.start.applyMatrix4(o),Ve.end.applyMatrix4(o);let S=new w,b=new w;Zn.distanceSqToSegment(Ve.start,Ve.end,b,S),e.push({point:b,pointOnLine:S,distance:Zn.origin.distanceTo(b),object:i,face:null,faceIndex:u,uv:null,uv1:null})}}}var zl=class extends Wt{constructor(t=new es,e=new Fi({color:Math.random()*16777215})){super(t,e),this.isLineSegments2=!0,this.type="LineSegments2"}computeLineDistances(){let t=this.geometry,e=t.attributes.instanceStart,n=t.attributes.instanceEnd,r=new Float32Array(2*e.count);for(let o=0,a=0,l=e.count;o<l;o++,a+=2)pp.fromBufferAttribute(e,o),mp.fromBufferAttribute(n,o),r[a]=a===0?0:r[a-1],r[a+1]=r[a]+pp.distanceTo(mp);let s=new Ci(r,2,1);return t.setAttribute("instanceDistanceStart",new In(s,1,0)),t.setAttribute("instanceDistanceEnd",new In(s,1,1)),this}raycast(t,e){let n=this.material.worldUnits,r=t.camera;if(r===null&&!n&&console.error('LineSegments2: "Raycaster.camera" needs to be set in order to raycast against LineSegments2 while worldUnits is set to false.'),n===!1&&(this.material.resolution.x===0||this.material.resolution.y===0))return;let s=t.params.Line2!==void 0&&t.params.Line2.threshold||0;Zn=t.ray;let o=this.matrixWorld,a=this.geometry,l=this.material;rr=l.linewidth+s,a.boundingSphere===null&&a.computeBoundingSphere(),Hl.copy(a.boundingSphere).applyMatrix4(o);let c;if(n)c=rr*.5;else{let d=Math.max(r.near,Hl.distanceToPoint(Zn.origin));c=_p(r,d,l.resolution)}if(Hl.radius+=c,Zn.intersectsSphere(Hl)===!1)return;a.boundingBox===null&&a.computeBoundingBox(),kl.copy(a.boundingBox).applyMatrix4(o);let h;if(n)h=rr*.5;else{let d=Math.max(r.near,kl.distanceToPoint(Zn.origin));h=_p(r,d,l.resolution)}kl.expandByScalar(h),Zn.intersectsBox(kl)!==!1&&(n?Zv(this,e):$v(this,r,e))}onBeforeRender(t){let e=this.material.uniforms;e&&e.resolution&&(t.getViewport(cu),this.material.uniforms.resolution.value.set(cu.z,cu.w))}};var li=class extends es{constructor(){super(),this.isLineGeometry=!0,this.type="LineGeometry"}setPositions(t){let e=t.length-3,n=new Float32Array(2*e);for(let r=0;r<e;r+=3)n[2*r]=t[r],n[2*r+1]=t[r+1],n[2*r+2]=t[r+2],n[2*r+3]=t[r+3],n[2*r+4]=t[r+4],n[2*r+5]=t[r+5];return super.setPositions(n),this}setColors(t){let e=t.length-3,n=new Float32Array(2*e);for(let r=0;r<e;r+=3)n[2*r]=t[r],n[2*r+1]=t[r+1],n[2*r+2]=t[r+2],n[2*r+3]=t[r+3],n[2*r+4]=t[r+4],n[2*r+5]=t[r+5];return super.setColors(n),this}setFromPoints(t){let e=t.length-1,n=new Float32Array(6*e);for(let r=0;r<e;r++)n[6*r]=t[r].x,n[6*r+1]=t[r].y,n[6*r+2]=t[r].z||0,n[6*r+3]=t[r+1].x,n[6*r+4]=t[r+1].y,n[6*r+5]=t[r+1].z||0;return super.setPositions(n),this}fromLine(t){let e=t.geometry;return this.setPositions(e.attributes.position.array),this}};var ns=class extends zl{constructor(t=new li,e=new Fi({color:Math.random()*16777215})){super(t,e),this.isLine2=!0,this.type="Line2"}};var Vl=new w,xp=new re;function bp(i){let t=i.getBounds();return[(t.min.x+t.max.x)/2,(t.min.y+t.max.y)/2,(t.min.z+t.max.z)/2]}function yp(i){let t=i._syncWorldMatrices();return xp.setFromObject(t),xp.getSize(Vl),{width:Vl.x,height:Vl.y,depth:Vl.z}}function vp(i,t){let e=i.getCenter(),n=i.getBoundingBox();return[e[0]+Math.sign(t[0])*n.width/2,e[1]+Math.sign(t[1])*n.height/2,e[2]+Math.sign(t[2])*n.depth/2]}function Mp(i,t,e,n){let r=n?.[0]??14,s=n?.[1]??8,o=i.getBoundingBox(),a=t[0]!==0?t[0]*(r/2-e-o.width/2):i.position.x,l=t[1]!==0?t[1]*(s/2-e-o.height/2):i.position.y;i.moveTo([a,l,i.position.z])}function ao(i,t){return(i[0]??0)*(t[0]??0)+(i[1]??0)*(t[1]??0)+(i[2]??0)*(t[2]??0)}function lo(i){let t=i[0]??0,e=i[1]??0,n=i[2]??0;return Math.sqrt(t*t+e*e+n*n)}function Gl(i,t=[0,0,0],e=1e-15){let n=lo(i);return n<e?t:[(i[0]??0)/n,(i[1]??0)/n,(i[2]??0)/n]}function Un(i,t,e){return i+(t-i)*e}function mn(i,t,e){return[i[0]+(t[0]-i[0])*e,i[1]+(t[1]-i[1])*e,i[2]+(t[2]-i[2])*e]}function Oi(i,t=1){let e=[];for(let r=0;r<i.length;r+=t)e.push(i[r]);if(e.length<3)return 0;let n=0;for(let r=0;r<e.length;r++){let s=(r+1)%e.length;n+=e[r][0]*e[s][1]-e[s][0]*e[r][1]}return n/2}function Sp(i,t,e=[0,0,0]){let n=i[0]-e[0],r=i[1]-e[1],s=i[2]-e[2],o,a,l;if(t.length===2&&t[0].length===2)o=t[0][0]*n+t[0][1]*r,a=t[1][0]*n+t[1][1]*r,l=s;else if(t.length===3&&t[0].length===3)o=t[0][0]*n+t[0][1]*r+t[0][2]*s,a=t[1][0]*n+t[1][1]*r+t[1][2]*s,l=t[2][0]*n+t[2][1]*r+t[2][2]*s;else return i;return[o+e[0],a+e[1],l+e[2]]}function Mn(i,t,e,n,r){let s=1-r,o=s*s,a=o*s,l=r*r,c=l*r;return[a*i[0]+3*o*r*t[0]+3*s*l*e[0]+c*n[0],a*i[1]+3*o*r*t[1]+3*s*l*e[1]+c*n[1],(i[2]??0)*a+(t[2]??0)*3*o*r+(e[2]??0)*3*s*l+(n[2]??0)*c]}function Ep(i){let t=i.length;if(t<3)return t===0?[]:t===1?[0]:[0,1];let e=(s,o)=>{let a=i[s][0]-i[o][0],l=i[s][1]-i[o][1],c=(i[s][2]??0)-(i[o][2]??0);return a*a+l*l+c*c},n=1;for(let s=2;s<t;s++)e(0,s)>e(0,n)&&(n=s);let r=n===0?1:0;for(let s=0;s<t;s++)s===0||s===n||e(0,s)+e(n,s)>e(0,r)+e(n,r)&&(r=s);return[0,n,r]}function Tp(i){if(i.length<3)return null;let[t,e,n]=i;return{v1:[e[0]-t[0],e[1]-t[1],(e[2]??0)-(t[2]??0)],v2:[n[0]-t[0],n[1]-t[1],(n[2]??0)-(t[2]??0)]}}function du(i,t,e,n){let r=[i[0]-t[0],i[1]-t[1],(i[2]??0)-(t[2]??0)];return[ao(r,e),ao(r,n)]}function wp(i,t){if(lo(i)<1e-10)return{v1:[1,0,0],v2:[0,1,0]};let e=Gl(i),n=ao(t,e),r=[t[0]-n*e[0],t[1]-n*e[1],(t[2]??0)-n*e[2]];if(lo(r)<1e-10){let s=Math.abs(e[2])<.9?[0,0,1]:[1,0,0],o=ao(s,e),a=[s[0]-o*e[0],s[1]-o*e[1],s[2]-o*e[2]];return{v1:e,v2:Gl(a)}}return{v1:e,v2:Gl(r)}}function Ap(i,t){i.position.copy(t.position),i.rotation.copy(t.rotation),i.scaleVector.copy(t.scaleVector),i.color=t.color;let e=i,n=t;e._opacity=n._opacity,i.strokeWidth=t.strokeWidth,i.fillOpacity=t.fillOpacity,e._style={...n._style},e._zIndex=n._zIndex,e._blendMode=n._blendMode,e._blendModeActive=n._blendModeActive,i.visible!==t.visible&&(i.visible=t.visible)}function Jv(i,t,e,n){for(let r of i.getFamily())r._setSceneContext?.(t,e,n)}function Rp(i){let t=i.copy();for(let e of t.getFamily())e.clearUpdaters();i.savedState=t,i.__savedMobjectState={position:[i.position.x,i.position.y,i.position.z],rotation:[i.rotation.x,i.rotation.y,i.rotation.z,i.rotation.order],scale:[i.scaleVector.x,i.scaleVector.y,i.scaleVector.z],color:i.color,opacity:i.opacity,strokeWidth:i.strokeWidth,fillOpacity:i.fillOpacity,zIndex:i.zIndex,visible:i.visible,style:{...i._style}}}function Cp(i){let t=i.savedState;if(!t)return!1;if(i.children.length===0&&t.children.length===0)return i.become(t),!0;if(Ap(i,t),ai(i)&&ai(t)&&(i._points3D=t._points3D.map(e=>[...e]),i._visiblePointCount=t._visiblePointCount,i._baseSubpathLengths=t._baseSubpathLengths?[...t._baseSubpathLengths]:void 0,i._transformSubpathLengths=t._transformSubpathLengths?[...t._transformSubpathLengths]:void 0,i._geometryDirty=!0),i.children.length===t.children.length)for(let e=0;e<i.children.length;e++){let n=i.children[e],r=n.savedState;n.savedState=t.children[e];try{n.restoreState()}finally{n.savedState=r}}else return i.become(t),!0;return i._markDirty(),!0}function Pp(i,t){if(i!==t){if(Ap(i,t),ai(i)&&ai(t)&&(i._points3D=t._points3D.map(e=>[...e]),i._visiblePointCount=t._visiblePointCount,i._baseSubpathLengths=t._baseSubpathLengths?[...t._baseSubpathLengths]:void 0,i._transformSubpathLengths=t._transformSubpathLengths?[...t._transformSubpathLengths]:void 0,i._geometryDirty=!0),i.children.length>0||t.children.length>0){let e=i,n=[...i.children],r=t.children.map(c=>c.copy());for(let c of n)i.remove(c),c.dispose();let s=e._disableChildZLayering,o=e._sceneRendererWidth,a=e._sceneRendererHeight,l=e._sceneFrameWidth;for(let c of r)o!=null&&a!=null&&l!=null&&Jv(c,o,a,l),i.add(c),s&&c.disableChildZLayering?.()}i._markDirty()}}function Ip(i,t,e){let n=t.getBoundingBox(),r=i.getBoundingBox();if(e){let o=r.width>1e-4?n.width/r.width:1,a=r.height>1e-4?n.height/r.height:1;i.scaleVector.x*=o,i.scaleVector.y*=a}else{let o=r.width>1e-4?n.width/r.width:1;i.scaleVector.multiplyScalar(o)}let s=t.getCenter();i.position.set(s[0],s[1],s[2]),i._markDirty()}function Kv(i){let t=1/0,e=1/0,n=1/0,r=-1/0,s=-1/0,o=-1/0,a=!1;for(let l of i.getFamily())if(ai(l))for(let c of l.getLocalPoints())a=!0,c[0]<t&&(t=c[0]),c[0]>r&&(r=c[0]),c[1]<e&&(e=c[1]),c[1]>s&&(s=c[1]),c[2]<n&&(n=c[2]),c[2]>o&&(o=c[2]);if(!a){let l=i.getCenter(),c=i.getBoundingBox();return{center:l,...c}}return{center:[(t+r)/2,(e+s)/2,(n+o)/2],width:r-t,height:s-e,depth:o-n}}function is(i,t){if(t?.aboutPoint&&t?.aboutEdge)throw new Error("Cannot specify both aboutPoint and aboutEdge");if(t?.aboutPoint)return t.aboutPoint;if(t?.aboutEdge){let e=Kv(i);return[e.center[0]+Math.sign(t.aboutEdge[0])*e.width/2,e.center[1]+Math.sign(t.aboutEdge[1])*e.height/2,e.center[2]+Math.sign(t.aboutEdge[2])*e.depth/2]}}function jl(i,t,e){let n=is(i,e)??[0,0,0];i.applyFunctionAboutPoint(r=>r.map(s=>t([...s])),n)}function Lp(i,t,e){let n=is(i,e)??[0,0,0];jl(i,r=>Sp(r,t,n))}function Wl(i,t,e,n,r){let s=1-r,o=[];for(let a=0;a<i.length;a++)o.push(s*s*s*i[a]+3*s*s*r*t[a]+3*s*r*r*e[a]+r*r*r*n[a]);return o}function Dp(i,t){for(let e of i.getFamily()){if(!ai(e))continue;let n=e.getLocalPoints();if(n.length<4)continue;let r=[];for(let s=0;s+3<n.length;s+=3){let o=n[s],a=n[s+1],l=n[s+2],c=n[s+3];for(let h=0;h<t;h++){let d=h/t,u=(h+1)/t,f=Wl(o,a,l,c,d),p=Wl(o,a,l,c,u),_=d+(u-d)/3,g=d+2*(u-d)/3,m=Wl(o,a,l,c,_),M=Wl(o,a,l,c,g);h===0&&s===0&&r.push(f),r.push(m,M,p)}}e.setPoints(r)}}function Fp(i){let t=i.material;return Array.isArray(t)?t[0]:t}function Qv(i){let t=i;return!!(t.isMeshStandardMaterial||t.isMeshPhongMaterial||t.isMeshLambertMaterial||t.isMeshToonMaterial)}function fu(i){Qv(i)||i.userData.depthPrepass||i.userData.isLitSurfaceShader||(i.depthTest=!1,i.depthWrite=!1)}var gn="#FFFFFF";var Xl="#000000";var tM="#58C4DD";var ql=tM;var eM="#FFFF00";var Op=eM;var Np="#1C1C1C";var nM="#000000",Up={default:{strokeColor:gn,fillColor:gn,background:Np},dark:{strokeColor:gn,fillColor:gn,background:Xl},light:{strokeColor:Xl,fillColor:Xl,background:gn},"3b1b":{strokeColor:gn,fillColor:ql,background:nM}},pu=new Map,Bp="default";function iM(){pu.clear();for(let[i,t]of Object.entries(Up))pu.set(i,{...t});Bp="default"}iM();function rs(){return{...pu.get(Bp)??Up.default}}function rM(i){switch(i){case"additive":return Pi;case"multiply":return qs;case"subtractive":return Xs;case"screen":return Ba;case"normal":default:return fn}}function mu(i,t){let e=rM(t),n=i.blending!==e;i.blending=e,t==="screen"&&(i.blendEquation=si,i.blendSrc=ka,i.blendDst=Ha),n&&(i.needsUpdate=!0)}var co=128,kp=-1e6;function gu(i,t){i.traverse(e=>{let r=e.material;if(r)if(Array.isArray(r))for(let s of r)t(s);else t(r)})}function Hp(i,t){i.renderOrder=t,i.traverse(e=>{e.renderOrder=t}),gu(i,e=>{e.stencilWrite=!0,e.stencilFunc=er,e.stencilRef=co,e.stencilFuncMask=co,e.stencilWriteMask=co,e.stencilFail=De,e.stencilZFail=De,e.stencilZPass=Qi,e.colorWrite=!1,e.depthWrite=!1,e.depthTest=!1})}function zp(i,t){gu(i,e=>{e.stencilWrite=!0,e.stencilFunc=t?tr:Ih,e.stencilRef=co,e.stencilFuncMask=co,e.stencilWriteMask=0,e.stencilFail=De,e.stencilZFail=De,e.stencilZPass=De})}function _u(i){gu(i,t=>{t.stencilWrite=!1,t.stencilFunc=er,t.stencilRef=0,t.stencilFuncMask=255,t.stencilWriteMask=255,t.stencilFail=De,t.stencilZFail=De,t.stencilZPass=De,t.colorWrite=!0})}var xu=null,Vp=new Gt;function Gp(i){xu=i}var en=class i{id;_userId;parent=null;children=[];position;rotation;scaleVector;createdAtBeginning=!1;_color="#ffffff";get color(){return this._color}set color(t){this._color=t,this._style&&(this._style.strokeColor=t,this._style.fillColor=t)}_opacity=1;strokeWidth=4;fillOpacity=0;_zIndex=0;_visible=!0;_visibleDirty=!1;_blendMode="normal";_blendModeActive=!1;_disableChildZLayering=!1;_style;_threeObject=null;_maskMobject=null;_maskInvert=!1;_maskSavedFillOpacity=null;_maskUpdater=null;_dirty=!0;_isVMobject=!1;_updaters=[];_updatingSuspended=!1;savedState=null;targetCopy=null;__savedMobjectState=null;static _idCounter=0;constructor(t={}){this.id=`mobject_${i._idCounter++}`,this._userId=t.userId,this.position=new w(0,0,0),this.rotation=new _e(0,0,0,"XYZ"),this.scaleVector=new w(1,1,1);let e=rs();this._color=e.strokeColor,this._style={fillColor:e.fillColor,fillOpacity:0,strokeColor:e.strokeColor,strokeOpacity:1,strokeWidth:4}}get userId(){return this._userId}setUserId(t){return this._userId=t,this}get opacity(){return this._opacity}set opacity(t){this.setStrokeOpacity(t)}get style(){return{...this._style}}setStyle(t){return this._style={...this._style,...t},t.strokeColor!==void 0&&(this.color=t.strokeColor),t.fillOpacity!==void 0&&(this.fillOpacity=t.fillOpacity),t.strokeOpacity!==void 0&&(this._opacity=t.strokeOpacity),t.strokeWidth!==void 0&&(this.strokeWidth=t.strokeWidth),this._markDirty(),this}get submobjects(){return[...this.children]}setColor(t){return this._color!==t&&(this.color=t,this._markDirty()),this}_getColorState(){return{color:this._color,strokeColor:this._style.strokeColor,fillColor:this._style.fillColor}}_setColorState(t){this.children.length===0&&this.setColor(t.color),this._color=t.color,this._style.strokeColor=t.strokeColor,this._style.fillColor=t.fillColor,this._markDirty()}_setOwnColor(t){if(this.children.length===0){this.setColor(t);return}this.color=t,this._markDirty()}setBlendMode(t){for(let e of this.getFamily())e._blendMode=t,e._blendModeActive=!0,e._markDirty();return this}getBlendMode(){return this._blendMode}_applyBlendModeToThree(){let t=this._threeObject;if(!t)return;let e=new Set;for(let s of this.children)s._threeObject&&e.add(s._threeObject);let n=this._blendMode,r=s=>{let a=s.material;if(a)if(Array.isArray(a))for(let l of a)mu(l,n);else mu(a,n);for(let l of s.children)e.has(l)||r(l)};r(t)}setStrokeOpacity(t){let e=Math.max(0,Math.min(1,t));return this._opacity!==e&&(this._opacity=e,this._style.strokeOpacity=e,this._markDirty()),this}setStrokeWidth(t){let e=Math.max(0,t);return this.strokeWidth!==e&&(this.strokeWidth=e,this._style.strokeWidth=e,this._markDirty()),this}setFillOpacity(t){let e=Math.max(0,Math.min(1,t));return this.fillOpacity!==e&&(this.fillOpacity=e,this._style.fillOpacity=e,this._markDirty()),this}setFill(t,e){return t!==void 0&&(this.fillColor=t),e!==void 0&&this.setFillOpacity(e),this}get zIndex(){return this._zIndex}set zIndex(t){this.setZIndex(t)}setZIndex(t,e=!1){if(this._zIndex!==t&&(this._zIndex=t,this._markDirty()),e)for(let n of this.children)n.setZIndex(t,!0);return this}getZIndex(){return this._zIndex}get visible(){return this._threeObject?this._threeObject.visible:this._visible}set visible(t){this._visible=t,this._visibleDirty=!0,this._threeObject&&(this._threeObject.visible=t,this._visibleDirty=!1),this._markDirty()}setMask(t,e={}){if(t===this)return tn.warn("Mobject.setMask: a mobject cannot mask itself; ignoring."),this;this._maskMobject&&this._maskMobject!==t&&this.clearMask(),this._maskMobject=t,this._maskInvert=e.invert??!1,this._maskSavedFillOpacity=t.fillOpacity,t.fillOpacity<=0&&t.setFillOpacity(1);let n=()=>this._applyMaskToThree();return this._maskUpdater=n,this.addUpdater(n),this._markDirty(),this._applyMaskToThree(),this}clearMask(){let t=this._maskMobject;if(!t)return this;this._maskUpdater&&(this.removeUpdater(this._maskUpdater),this._maskUpdater=null);let e=t._threeObject;return e&&(_u(e),e.parent?.remove(e)),this._threeObject&&_u(this._threeObject),this._maskSavedFillOpacity!==null&&t.setFillOpacity(this._maskSavedFillOpacity),this._maskMobject=null,this._maskInvert=!1,this._maskSavedFillOpacity=null,this._markDirty(),this}getMask(){return this._maskMobject}_applyMaskToThree(){let t=this._maskMobject;if(!t)return;let e=t.getThreeObject();if(Hp(e,kp),!this._threeObject)return;let n=this._threeObject.parent;n&&e.parent!==n&&n.add(e),zp(this._threeObject,this._maskInvert)}get fillColor(){return this._style.fillColor}set fillColor(t){this._style.fillColor!==t&&(this._style.fillColor=t,this._markDirty())}get strokeColor(){return this._style.strokeColor}set strokeColor(t){this._style.strokeColor!==t&&(this._style.strokeColor=t,this._markDirty())}shift(t){return this.position.x+=t[0],this.position.y+=t[1],this.position.z+=t[2],this._markDirty(),this}moveTo(t,e){let n=this.getCenter(),r;if(Array.isArray(t)?r=t:r=t.getCenter(),e){let l=Array.isArray(t)?t:t._getEdgeInDirection(e),c=this._getEdgeInDirection(e);r=[l[0]-c[0]+n[0],l[1]-c[1]+n[1],l[2]-c[2]+n[2]]}let s=this.parent===null?r:this.parent._worldToLocal(r),o=this.parent===null?n:this.parent._worldToLocal(n),a=[s[0]-o[0],s[1]-o[1],s[2]-o[2]];return this.shift(a),this._markDirty(),this}rotate(t,e){if(typeof t!="number")throw new TypeError("Mobject.rotate: angle must be a number");if(e!==void 0){let a=l=>Array.isArray(l)&&l.length===3&&typeof l[0]=="number"&&typeof l[1]=="number"&&typeof l[2]=="number";if(Array.isArray(e)){if(!a(e))throw new TypeError("Mobject.rotate: axis must be a [number, number, number] tuple")}else{if(typeof e!="object"||e===null)throw new TypeError("Mobject.rotate: options must be an object or Vector3Tuple");if(e.axis!==void 0&&!a(e.axis))throw new TypeError("Mobject.rotate: options.axis must be a [number, number, number] tuple");if(e.aboutPoint!==void 0&&!a(e.aboutPoint))throw new TypeError("Mobject.rotate: options.aboutPoint must be a [number, number, number] tuple");if(e.aboutEdge!==void 0&&!a(e.aboutEdge))throw new TypeError("Mobject.rotate: options.aboutEdge must be a [number, number, number] tuple");let l=is(this,e);l&&(e={axis:e.axis,aboutPoint:l})}}let n=[0,0,1],r;e&&(Array.isArray(e)?n=e:(n=e.axis??[0,0,1],r=e.aboutPoint));let s=r??this.getCenter(),o=this.parent===null?s:this.parent._worldToLocal(s);return this._rotateAboutParentLocalPoint(t,n,o),this}rotateAboutOrigin(t,e=[0,0,1]){return this.rotate(t,{axis:e,aboutPoint:[0,0,0]})}_rotateAboutParentLocalPoint(t,e,n){let r=new Gt().setFromAxisAngle(new w(e[0],e[1],e[2]).normalize(),t),s=new w(this.position.x-n[0],this.position.y-n[1],this.position.z-n[2]).applyQuaternion(r);this.position.set(n[0]+s.x,n[1]+s.y,n[2]+s.z);let o=new Gt().setFromEuler(this.rotation);o.multiply(r),this.rotation.setFromQuaternion(o),this._markDirty()}_localToWorld(t){let e=new w(t[0],t[1],t[2]).applyMatrix4(this._worldMatrix());return[e.x,e.y,e.z]}_worldToLocal(t){let e=this._worldMatrix().invert(),n=new w(t[0],t[1],t[2]).applyMatrix4(e);return[n.x,n.y,n.z]}flip(t=[1,0,0],e){let n=is(this,e);return n?(jl(this,r=>[t[0]!==0?-r[0]:r[0],t[1]!==0?-r[1]:r[1],t[2]!==0?-r[2]:r[2]],{aboutPoint:n}),this):(t[0]!==0&&(this.scaleVector.x*=-1),t[1]!==0&&(this.scaleVector.y*=-1),t[2]!==0&&(this.scaleVector.z*=-1),this._markDirty(),this)}scale(t,e){let n=typeof t=="number"?t:t[0],r=typeof t=="number"?t:t[1],s=typeof t=="number"?t:t[2]===0?1:t[2],o=is(this,e),a=o===void 0?this.getCenter():o,l=this.parent===null?a:this.parent._worldToLocal(a);return this.scaleVector.x*=n,this.scaleVector.y*=r,this.scaleVector.z*=s,this.position.x=l[0]+n*(this.position.x-l[0]),this.position.y=l[1]+r*(this.position.y-l[1]),this.position.z=l[2]+s*(this.position.z-l[2]),this._markDirty(),this}stretch(t,e,n){if(e<0||e>2||!Number.isInteger(e))throw new Error(`stretch dim must be 0, 1, or 2, got ${e}`);if(n?.aboutPoint||n?.aboutEdge)throw new Error("Mobject.stretch(): aboutPoint/aboutEdge is not supported in deferred-transform mode. Use applyFunction/applyMatrix or normalize first.");let r=[1,1,1];return r[e]=t,this.scale(r)}add(...t){for(let e of t)if(e.parent&&e.parent.remove(e),e.parent=this,this.children.push(e),this._threeObject){let n=e.getThreeObject();this._threeObject.children.includes(n)||this._threeObject.add(n)}return this._markDirty(),this}remove(...t){for(let e of t){let n=this.children.indexOf(e);n!==-1&&(this.children.splice(n,1),e.parent=null,this._threeObject&&e._threeObject&&this._threeObject.remove(e._threeObject))}return this._markDirty(),this}isTransformNormalized(){return this.rotation.x===0&&this.rotation.y===0&&this.rotation.z===0&&this.scaleVector.x===1&&this.scaleVector.y===1&&this.scaleVector.z===1}_copyBaseAttributesInto(t,e){if(t===this)throw new Error(`${this.constructor.name}._copyBaseAttributesInto(): clone must be a distinct instance, not the source itself.`);let n=e?.copyPosition??!0,r=e?.copyChildren??!0;if(n&&t.position.copy(this.position),t.rotation.copy(this.rotation),t.scaleVector.copy(this.scaleVector),t.color=this.color,t._opacity=this._opacity,t.strokeWidth=this.strokeWidth,t.fillOpacity=this.fillOpacity,t._style={...this._style},t._zIndex=this._zIndex,t._blendMode=this._blendMode,t._blendModeActive=this._blendModeActive,t.visible!==this.visible&&(t.visible=this.visible),r)for(let s of[...this.children])t.add(s.copy())}become(t){return Pp(this,t),this}replace(t,e=!1){return Ip(this,t,e),this}isEmpty(){return!1}getCenter(){return this.isEmpty()?(tn.warn("Mobject.getCenter: computing center of an empty mobject (no geometry); falling back to world position. This value is not stable across normalizeTransform()."),this._localToWorld([0,0,0])):bp(this)}getLocalCenter(){return this.parent===null?this.getCenter():this.parent._worldToLocal(this.getCenter())}_syncWorldMatrices(){this._root()._syncToThree();let t=this.getThreeObject();return t.updateWorldMatrix(!0,!0),t}getBounds(){let t=this._syncWorldMatrices(),e=new re().setFromObject(t);if(e.isEmpty())throw new Error(`Mobject.getBounds(): ${this.constructor.name} (${this.id}) produced empty Three.js bounds.`);return{min:{x:e.min.x,y:e.min.y,z:e.min.z},max:{x:e.max.x,y:e.max.y,z:e.max.z}}}nextTo(t,e=ts,n=.25){let r=Array.isArray(t)?t:t.getCenter(),s=this._getEdgeInDirection([-e[0],-e[1],-e[2]]),o=Array.isArray(t)?r:t._getEdgeInDirection(e),a=Math.sqrt(e[0]**2+e[1]**2+e[2]**2)||1,l=[e[0]/a,e[1]/a,e[2]/a];return this.shift([o[0]+l[0]*n-s[0],o[1]+l[1]*n-s[1],o[2]+l[2]*n-s[2]])}alignTo(t,e){let n=Array.isArray(t)?t:t._getEdgeInDirection(e),r=this._getEdgeInDirection(e);return this.shift([e[0]!==0?n[0]-r[0]:0,e[1]!==0?n[1]-r[1]:0,e[2]!==0?n[2]-r[2]:0])}moveToAligned(t,e){return e?this.alignTo(t,e):this.moveTo(Array.isArray(t)?t:t.getCenter())}_getEdgeInDirection(t){return vp(this,t)}getBoundingBox(){return yp(this)}getWidth(){return this.getBoundingBox().width}getHeight(){return this.getBoundingBox().height}getDepth(){return this.getBoundingBox().depth}_getBoundingBox(){return this.getBoundingBox()}getEdge(t){return this._getEdgeInDirection(t)}getTop(){return this._getEdgeInDirection(ou)}getBottom(){return this._getEdgeInDirection(au)}getLeft(){return this._getEdgeInDirection(lu)}getRight(){return this._getEdgeInDirection(ts)}setX(t){let e=this.getCenter();return this.shift([t-e[0],0,0])}setY(t){let e=this.getCenter();return this.shift([0,t-e[1],0])}setZ(t){let e=this.getCenter();return this.shift([0,0,t-e[2]])}center(){return this.moveTo([0,0,0])}scaleToFitWidth(t){let e=this.getWidth();return e===0?this:this.scale(t/e)}scaleToFitHeight(t){let e=this.getHeight();return e===0?this:this.scale(t/e)}scaleToFitDepth(t){let e=this.getDepth();return e===0?this:this.scale(t/e)}setWidth(t){return this.scaleToFitWidth(t)}setHeight(t){return this.scaleToFitHeight(t)}setDepth(t){return this.scaleToFitDepth(t)}matchWidth(t){return this.scaleToFitWidth(t.getWidth())}matchHeight(t){return this.scaleToFitHeight(t.getHeight())}matchDepth(t){return this.scaleToFitDepth(t.getDepth())}matchX(t){return this.setX(t.getCenter()[0])}matchY(t){return this.setY(t.getCenter()[1])}matchZ(t){return this.setZ(t.getCenter()[2])}get animate(){if(!xu)throw new Error("AnimateProxy not registered. Ensure AnimateProxy module is imported.");return xu(this)}get always(){let t=this;return new Proxy({},{get(e,n){if(!(typeof n!="string"||typeof t[n]!="function"))return(...s)=>(t.addUpdater(o=>{let a=o[n];typeof a=="function"&&a.apply(o,s)}),t)}})}toEdge(t,e=.5,n){return Mp(this,t,e,n),this}toCorner(t=[1,1,0],e=.5,n){return this.toEdge(t,e,n)}_normalizeChildrenInto(t){for(let e of this.children)e.normalizeTransform(t.clone().multiply(e._ownMatrix()))}_flattenAsContainer(t){return this._normalizeChildrenInto(t),this.position.set(0,0,0),this.rotation.set(0,0,0),this.scaleVector.set(1,1,1),this._markDirty(),this}_flattenAsMesh(t){return t.decompose(this.position,Vp,this.scaleVector),this.rotation.setFromQuaternion(Vp),this._markDirty(),this}_syncToThree(){if(!this._dirty)return;let t=!this._threeObject;if(this._threeObject||(this._threeObject=this._createThreeObject()),(t||this._visibleDirty)&&(this._threeObject.visible=this._visible,this._visibleDirty=!1),this._threeObject.position.copy(this.position),this._threeObject.rotation.copy(this.rotation),this._threeObject.scale.copy(this.scaleVector),this.parent&&!this.parent._disableChildZLayering){let e=this.parent.children.indexOf(this);e>0&&(this._threeObject.position.z+=e*.01)}this._syncMaterialToThree(),this._blendModeActive&&this._applyBlendModeToThree();for(let e of this.children)e._syncToThree(),e._threeObject&&!this._threeObject.children.includes(e._threeObject)&&this._threeObject.add(e._threeObject);this._applyMaskToThree(),this._dirty=!1}_syncMaterialToThree(){}disableChildZLayering(){this._disableChildZLayering=!0,this._markDirty();for(let t of this.children)t.disableChildZLayering();return this}_markDirty(){this._dirty||(this._dirty=!0,this.parent&&this.parent._markDirty())}_markDirtyUpward(){this._markDirty()}get isDirty(){return this._dirty}_root(){return this.parent?this.parent._root():this}getThreeObject(){return this._threeObject||(this._threeObject=this._createThreeObject()),this._syncToThree(),this._threeObject}getMesh(){return this._threeObject instanceof Wt?this._threeObject:null}getMeshMaterial(){let t=this.getMesh();return t?Fp(t):null}_ownMatrix(){let t=new Gt().setFromEuler(this.rotation);return new Dt().compose(this.position,t,this.scaleVector)}_worldMatrix(){let t=this._ownMatrix();for(let e=this.parent;e;e=e.parent)t.premultiply(e._ownMatrix());return t}getDisplayMeshLength(){return 0}getDisplayMeshes(){return[]}applyToFamily(t){t(this);for(let e of this.children)e.applyToFamily(t);return this}getFamily(){let t=[this];for(let e of this.children)t.push(...e.getFamily());return t}addUpdater(t,e=!1){return this._updaters.push(t),e&&t(this,0),this}removeUpdater(t){let e=this._updaters.indexOf(t);return e!==-1&&this._updaters.splice(e,1),this}clearUpdaters(){return this._updaters=[],this}hasUpdaters(){return this._updaters.length>0}getUpdaters(){return[...this._updaters]}suspendUpdating(t=!1){if(this._updatingSuspended=!0,t)for(let e of this.children)e.suspendUpdating(!0);return this}resumeUpdating(t=!1){if(this._updatingSuspended=!1,t)for(let e of this.children)e.resumeUpdating(!0);return this}isUpdatingSuspended(){return this._updatingSuspended}get updatingSuspended(){return this._updatingSuspended}update(t){if(!this._updatingSuspended)for(let e of[...this._updaters])e(this,t);for(let e of this.children)e.update(t)}applyFunctionAboutPoint(t,e=[0,0,0]){for(let n of this.getFamily())n._applyFunctionAboutPoint(t,e);return this}_applyFunctionAboutPoint(t,e){}applyFunction(t,e){return jl(this,t,e),this}applyMatrix(t,e){return Lp(this,t,e),this}prepareForNonlinearTransform(t=50){return Dp(this,t),this}generateTarget(){return this.targetCopy=this.copy(),this.targetCopy}saveState(){return Rp(this),this}restoreState(){return Cp(this)}restore(){return this.restoreState(),this}_setSceneContext(t,e,n){}dispose(){this._maskMobject&&this.clearMask();for(let t of this.children)t.dispose();if(this._threeObject){let t=new Set;for(let n of this.children)n._threeObject&&t.add(n._threeObject);let e=n=>{n instanceof Wt&&(n.geometry?.dispose(),Array.isArray(n.material)?n.material.forEach(r=>r.dispose()):n.material?.dispose());for(let r of n.children)t.has(r)||e(r)};e(this._threeObject)}}};var Zl=127,jp=127,sM=.01;function Xp(i){switch(i){case"butt":return 0;case"square":return 2;case"round":case"auto":default:return 1}}var oM=`
// Per-vertex strip coordinate (intentionally not named 'position' so Three.js
// Box3.setFromObject never mistakes normalized strip coords for world bounds)
attribute vec3 aStripCoord;

// Per-instance attributes (one instance per cubic Bezier segment)
attribute vec3 aP0;
attribute vec3 aP1;
attribute vec3 aP2;
attribute vec3 aP3;
attribute vec3 aPrevPt;
attribute vec3 aNextPt;
attribute vec4 aWidths;      // (w0, w1, w2, w3) in Manim strokeWidth units
attribute vec4 aColor;       // (r, g, b, a)
attribute vec2 aArcRange;    // (arcStart, arcEnd) normalized cumulative arc length in [0, 1]
attribute vec2 aJoinFlags;   // (hasPrevJoin, hasNextJoin) in {0, 1}

// Uniforms
uniform vec2 uResolution;       // Viewport CSS pixels (width, height)
uniform float uPixelRatio;      // Device pixel ratio (DPR)
uniform float uStrokeWidthScale;// World units per Manim strokeWidth unit (0.01)
uniform float uOpacity;         // Mobject-level opacity multiplier [0, 1]
uniform vec2 uRevealRange;      // Progressive draw window [start, end] in [0, 1]
uniform float uJointRoundness;  // Joint blend in [0, 1] (0 = sharp miter, 1 = round)
uniform float uCapStyle;        // 0 = butt, 1 = round/auto, 2 = square

// Varyings
varying float vPerpDist;        // Signed perpendicular distance in physical pixels
varying float vCapDist;         // Signed longitudinal distance outside [0, 1] in physical pixels
varying float vHalfWidthPx;     // Half stroke width in physical pixels
varying float vArcT;            // Cumulative normalized arc-length parameter in [0, 1]
varying vec4 vColor;            // Final RGBA color
varying vec2 vJoinFlags;        // (hasPrevJoin, hasNextJoin)
varying float vCosHalf;         // Joint half-angle cosine (valid on join extensions)

vec2 clipToPhys(vec4 clip, vec2 physRes) {
  float invW = 1.0 / max(abs(clip.w), 1e-5);
  vec2 ndc = clip.xy * invW;
  return (ndc * 0.5 + 0.5) * physRes;
}

vec2 projectTangentToPhys(vec3 d3D, vec4 clipPos, vec2 physRes) {
  vec4 clipTan = projectionMatrix * modelViewMatrix * vec4(d3D, 0.0);
  // Exact quotient rule on ndc = clipPos.xy / clipPos.w
  vec2 tanPhys = (clipTan.xy * clipPos.w - clipPos.xy * clipTan.w) * (0.5 * physRes);
  float len2 = dot(tanPhys, tanPhys);
  if (len2 < 1e-12) {
    return vec2(1.0, 0.0);
  }
  return tanPhys * inversesqrt(len2);
}

void main() {
  // Collapse completely invisible or culled segments offscreen (zero fragment cost)
  float maxW = max(max(aWidths.x, aWidths.y), max(aWidths.z, aWidths.w));
  float effectiveOpacity = aColor.a * uOpacity;
  if (
    effectiveOpacity <= 0.001 ||
    maxW <= 1e-5 ||
    uRevealRange.y <= uRevealRange.x + 1e-7 ||
    aArcRange.y < uRevealRange.x - 1e-6 ||
    aArcRange.x > uRevealRange.y + 1e-6
  ) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vPerpDist = 0.0;
    vCapDist = 0.0;
    vHalfWidthPx = 0.0;
    vArcT = 0.0;
    vColor = vec4(0.0);
    vJoinFlags = vec2(0.0);
    vCosHalf = 1.0;
    return;
  }

  // Work consistently in physical framebuffer pixels (uResolution * uPixelRatio).
  // Both screen positions and stroke half-widths share the exact same physical
  // pixel space, eliminating any 2x Retina DPR thickness doubling.
  vec2 physRes = max(uResolution * max(uPixelRatio, 0.5), vec2(1.0));

  float t = aStripCoord.x;
  float side = aStripCoord.y;
  float capOffset = aStripCoord.z;

  float s = 1.0 - t;
  float s2 = s * s;
  float s3 = s2 * s;
  float t2 = t * t;
  float t3 = t2 * t;

  // Exact cubic Bezier 3D position B(t) -> true per-vertex 3D clip depth
  vec3 pos3D = s3 * aP0 + 3.0 * s2 * t * aP1 + 3.0 * s * t2 * aP2 + t3 * aP3;
  vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(pos3D, 1.0);
  vec2 centerPhys = clipToPhys(clipPos, physRes);

  // Exact analytic cubic Bezier derivative B'(t) with degeneracy fallbacks
  vec3 d3D = 3.0 * s2 * (aP1 - aP0) + 6.0 * s * t * (aP2 - aP1) + 3.0 * t2 * (aP3 - aP2);
  if (dot(d3D, d3D) < 1e-10) {
    if (t < 0.5) {
      vec3 dAlt = aP2 - aP0;
      d3D = dot(dAlt, dAlt) > 1e-10 ? dAlt : (aP3 - aP0);
    } else {
      vec3 dAlt = aP3 - aP1;
      d3D = dot(dAlt, dAlt) > 1e-10 ? dAlt : (aP3 - aP0);
    }
  }

  vec2 tangent = projectTangentToPhys(d3D, clipPos, physRes);
  vec2 normal = vec2(-tangent.y, tangent.x);

  // Cubic Bernstein interpolation of per-point stroke width
  float widthManim = max(
    0.0,
    s3 * aWidths.x + 3.0 * s2 * t * aWidths.y + 3.0 * s * t2 * aWidths.z + t3 * aWidths.w
  );

  // Exact physical pixels per world unit at clipPos.w
  float physPxPerUnit = (abs(projectionMatrix[0][0]) / max(abs(clipPos.w), 1e-4)) * 0.5 * physRes.x;
  float halfWidthPx = 0.5 * widthManim * uStrokeWidthScale * physPxPerUnit;

  // Joint & cap extension sizing
  bool isStartCap = capOffset < -0.5;
  bool isEndCap = capOffset > 0.5;
  bool isJoin = (isStartCap && aJoinFlags.x > 0.5) || (isEndCap && aJoinFlags.y > 0.5);

  float cosHalf = 1.0;
  float capExtentScale = 0.0;

  if (isStartCap || isEndCap) {
    if (isJoin) {
      vec3 adj3D = isStartCap ? (aP0 - aPrevPt) : (aNextPt - aP3);
      vec2 adjTan = dot(adj3D, adj3D) > 1e-10
        ? projectTangentToPhys(adj3D, clipPos, physRes)
        : tangent;
      float cosTheta = clamp(dot(tangent, adjTan), -1.0, 1.0);
      cosHalf = sqrt(max(0.5 * (1.0 + cosTheta), 0.0));
      float sinHalf = sqrt(max(0.0, 1.0 - cosHalf * cosHalf));
      float tanHalf = min(sinHalf / max(cosHalf, 1e-3), 2.5);
      // Enough longitudinal room for either miter tip or semicircular round join
      capExtentScale = mix(max(tanHalf, 1.0), 1.0, clamp(uJointRoundness, 0.0, 1.0));
    } else if (uCapStyle < 0.5) {
      // Butt cap: only AA margin past endpoint
      capExtentScale = 0.0;
    } else {
      // Round / auto / square cap
      capExtentScale = 1.0;
    }
  }

  // Expand strip tightly around stroke width + 1.5 physical px AA guard
  float aaPad = 1.5;
  float expandHalf = max(halfWidthPx, 0.5) + aaPad;
  float capExpand = (isStartCap || isEndCap) ? (max(halfWidthPx, 0.5) * capExtentScale + aaPad) : 0.0;

  vec2 offsetPhys = normal * (side * expandHalf) + tangent * (capOffset * capExpand);
  vec2 finalPhys = centerPhys + offsetPhys;
  vec2 finalNdc = (finalPhys / physRes) * 2.0 - 1.0;

  gl_Position = vec4(finalNdc * clipPos.w, clipPos.z, clipPos.w);

  vPerpDist = side * expandHalf;
  vCapDist = capOffset * capExpand;
  vHalfWidthPx = halfWidthPx;
  vArcT = mix(aArcRange.x, aArcRange.y, t);
  vColor = vec4(aColor.rgb, effectiveOpacity);
  vJoinFlags = aJoinFlags;
  vCosHalf = cosHalf;
}
`,aM=`
uniform vec2 uRevealRange;
uniform float uJointRoundness;
uniform float uCapStyle;

varying float vPerpDist;
varying float vCapDist;
varying float vHalfWidthPx;
varying float vArcT;
varying vec4 vColor;
varying vec2 vJoinFlags;
varying float vCosHalf;

void main() {
  if (vHalfWidthPx <= 1e-5) discard;

  // Hairline energy-conserving coverage for sub-pixel strokes
  float effectiveHalf = max(vHalfWidthPx, 0.5);
  float hairlineCoverage = clamp(vHalfWidthPx / 0.5, 0.0, 1.0);

  float across = abs(vPerpDist);
  float along = abs(vCapDist);
  float aaHalf = max(0.5, 0.5 * fwidth(across));

  float shapeAlpha = 1.0;

  if (along > 1e-4) {
    bool isJoin = (vCapDist < 0.0) ? (vJoinFlags.x > 0.5) : (vJoinFlags.y > 0.5);
    if (isJoin) {
      float roundDist = length(vec2(along, across));
      float sinHalf = sqrt(max(0.0, 1.0 - vCosHalf * vCosHalf));
      float tanHalf = min(sinHalf / max(vCosHalf, 1e-3), 2.5);
      float miterDist = max(across, along / max(tanHalf, 0.05));
      float dist = mix(miterDist, roundDist, clamp(uJointRoundness, 0.0, 1.0));
      float dAA = max(0.5, 0.5 * fwidth(dist));
      shapeAlpha = smoothstep(effectiveHalf + dAA, effectiveHalf - dAA, dist);
    } else if (uCapStyle < 0.5) {
      // Butt / flat cap
      float perpAlpha = smoothstep(effectiveHalf + aaHalf, effectiveHalf - aaHalf, across);
      float endAA = max(0.5, 0.5 * fwidth(along));
      float capAlpha = 1.0 - smoothstep(0.0, endAA * 2.0, along);
      shapeAlpha = perpAlpha * capAlpha;
    } else if (uCapStyle > 1.5) {
      // Square cap
      float dist = max(along, across);
      float dAA = max(0.5, 0.5 * fwidth(dist));
      shapeAlpha = smoothstep(effectiveHalf + dAA, effectiveHalf - dAA, dist);
    } else {
      // Round / auto cap
      float dist = length(vec2(along, across));
      float dAA = max(0.5, 0.5 * fwidth(dist));
      shapeAlpha = smoothstep(effectiveHalf + dAA, effectiveHalf - dAA, dist);
    }
  } else {
    // Curve interior: crisp 1-physical-pixel analytic AA
    shapeAlpha = smoothstep(effectiveHalf + aaHalf, effectiveHalf - aaHalf, across);
  }

  // Native GPU progressive draw clipping against uRevealRange = (start, end)
  float revealAlpha = 1.0;
  if (uRevealRange.x > 1e-6 || uRevealRange.y < 1.0 - 1e-6) {
    float arcAA = max(0.5 * fwidth(vArcT), 1e-5);
    if (uRevealRange.x > 1e-6) {
      revealAlpha *= smoothstep(uRevealRange.x - arcAA, uRevealRange.x + arcAA, vArcT);
    }
    if (uRevealRange.y < 1.0 - 1e-6) {
      revealAlpha *= 1.0 - smoothstep(uRevealRange.y - arcAA, uRevealRange.y + arcAA, vArcT);
    }
  }

  float finalAlpha = vColor.a * shapeAlpha * hairlineCoverage * revealAlpha;
  if (finalAlpha < 0.004) discard;

  gl_FragColor = vec4(vColor.rgb, finalAlpha);
  #include <colorspace_fragment>
}
`,Wp=-1,Yl=1;function ho(i,t,e=1){let n=t>=.99;if(i.depthWrite=n,!(i.stencilWrite&&i.stencilWriteMask===0))if(n)i.stencilWrite=!1,i.stencilFunc=er,i.stencilRef=0;else{let r=(Math.max(1,Math.floor(e))-1)%jp+1;i.stencilWrite=!0,i.stencilFunc=tr,i.stencilRef=r,i.stencilFuncMask=Zl,i.stencilWriteMask=Zl,i.stencilFail=De,i.stencilZFail=De,i.stencilZPass=Qi}}function qp(i){i.onBeforeRender=t=>{let e=i.material;if(!(e instanceof xe)||!e.stencilWrite||e.stencilWriteMask!==Zl)return;let n=t?.info?.render?.frame??0;if(n!==Wp&&(Wp=n,Yl=1),Yl>jp){let r=t?.getContext?.();r&&typeof r.stencilMask=="function"&&(r.stencilMask(Zl),r.clearStencil(0),r.clear(r.STENCIL_BUFFER_BIT),r.stencilMask(255)),Yl=1}e.stencilRef=Yl++}}function $l(i={}){let{transparent:t=!0,depthTest:e=!0,opacity:n=1,depthWrite:r=n>=.99,blending:s=fn,side:o=Se,pixelRatio:a=1,resolution:l=[800,450],strokeWidthScale:c=sM,revealRange:h=[0,1],jointRoundness:d=.7,capStyle:u="auto"}=i,f=new xe({vertexShader:oM,fragmentShader:aM,uniforms:{uResolution:{value:new xt(l[0],l[1])},uPixelRatio:{value:a},uStrokeWidthScale:{value:c},uOpacity:{value:n},uRevealRange:{value:new xt(h[0],h[1])},uJointRoundness:{value:Math.max(0,Math.min(1,d))},uCapStyle:{value:Xp(u)}},transparent:t,depthTest:e,depthWrite:r,blending:s,side:o,forceSinglePass:!0});return f.userData.isBezierShaderMaterial=!0,n<.99&&ho(f,n,1),f}function uo(i,t,e,n=1){i.uniforms.uResolution&&i.uniforms.uResolution.value.set(t,e),i.uniforms.uPixelRatio&&(i.uniforms.uPixelRatio.value=n)}function ss(i,t,e){i.uniforms.uRevealRange&&i.uniforms.uRevealRange.value.set(t,e)}function sr(i,t,e){i.uniforms.uJointRoundness&&(i.uniforms.uJointRoundness.value=Math.max(0,Math.min(1,t))),i.uniforms.uCapStyle&&(i.uniforms.uCapStyle.value=Xp(e))}var lM=[.046910077030668004,.23076534494715845,.5,.7692346550528415,.953089922969332],cM=[.11846344252809454,.23931433524968324,.28444444444444444,.23931433524968324,.11846344252809454];function hM(i,t,e,n){let r=i[2]??0,s=t[2]??0,o=e[2]??0,a=n[2]??0,l=t[0]-i[0],c=t[1]-i[1],h=s-r,d=e[0]-t[0],u=e[1]-t[1],f=o-s,p=n[0]-e[0],_=n[1]-e[1],g=a-o,m=0;for(let M=0;M<5;M++){let S=lM[M],b=1-S,E=3*b*b,T=6*b*S,C=3*S*S,y=E*l+T*d+C*p,A=E*c+T*u+C*_,P=E*h+T*f+C*g;m+=cM[M]*Math.sqrt(y*y+A*A+P*P)}return m}function fo(i,t){let e=i[0]-t[0],n=i[1]-t[1],r=(i[2]??0)-(t[2]??0);return e*e+n*n+r*r}function Ni(i,t){let e=i.length;if(e===0)return 0;if(e===1)return i[0];let r=Math.max(0,Math.min(1,t))*(e-1),s=Math.floor(r),o=Math.min(e-1,s+1),a=r-s;return i[s]+(i[o]-i[s])*a}var Yp=new Map;function uM(i=16){let t=Math.max(2,Math.min(128,Math.floor(i))),e=Yp.get(t);if(e)return e;let n=t+3,r=n*2,s=new Float32Array(r*3),o=0,a=(u,f)=>{s[o++]=u,s[o++]=-1,s[o++]=f,s[o++]=u,s[o++]=1,s[o++]=f};a(0,-1);for(let u=0;u<=t;u++)a(u/t,0);a(1,1);let l=n-1,c=new Uint16Array(l*6),h=0;for(let u=0;u<l;u++){let f=u*2,p=f+1,_=f+2,g=f+3;c[h++]=f,c[h++]=_,c[h++]=p,c[h++]=p,c[h++]=_,c[h++]=g}let d={stripCoords:new oe(s,3),indices:new qi(c,1)};return Yp.set(t,d),d}var dM=16,Ui=class i{_material;_pixelRatio;_subdivisions;constructor(t={}){let{resolution:e=[800,450],pixelRatio:n=1,subdivisions:r=dM,materialOptions:s={}}=t;this._pixelRatio=n,this._subdivisions=Math.max(2,Math.floor(r)),this._material=$l({...s,pixelRatio:n,resolution:e})}get material(){return this._material}get subdivisions(){return this._subdivisions}updateResolution(t,e,n){n!==void 0&&(this._pixelRatio=n),uo(this._material,t,e,this._pixelRatio)}setRevealRange(t,e){ss(this._material,t,e)}setStyle(t,e){sr(this._material,t,e)}static extractSegments(t,e,n,r="#ffffff",s=1,o,a){let l=[];if(t.length<4)return l;let c=new it(r),h=[c.r,c.g,c.b,s],d=[];if(a&&a.length>0){let M=0;for(let S of a){if(M>=t.length)break;let b=Math.min(t.length,M+S);b-M>=4&&d.push({startOffset:M,pts:t.slice(M,b)}),M+=S}}else d.push({startOffset:0,pts:t});let u=[],f=0;for(let M of d){let S=M.pts,b=Math.floor((S.length-1)/3);if(b<=0)continue;let E=S[b*3],T=fo(S[0],E)<1e-8;for(let C=0;C<b;C++){let y=C*3,A=S[y],P=S[y+1],F=S[y+2],N=S[y+3],z=C>0||T?1:0,D=C<b-1||T?1:0,B=A;if(z){let Q=C>0?(C-1)*3:(b-1)*3,X=S[Q+2],J=S[Q+1],et=S[Q];B=fo(X,A)>1e-10?X:fo(J,A)>1e-10?J:et}let W=N;if(D){let Q=C<b-1?(C+1)*3:0,X=S[Q+1],J=S[Q+2],et=S[Q+3];W=fo(X,N)>1e-10?X:fo(J,N)>1e-10?J:et}let j=hM(A,P,F,N);f+=j,u.push({globalIdx:M.startOffset+y,p0:A,p1:P,p2:F,p3:N,prevPt:B,nextPt:W,hasPrevJoin:z,hasNextJoin:D,length:j})}}let p=u.length;if(p===0)return l;let _=Array.isArray(o)&&o.length>0,g=n??e,m=0;for(let M=0;M<p;M++){let S=u[M],b=f>1e-10?m/f:M/p;m+=S.length;let E=f>1e-10?M===p-1?1:m/f:(M+1)/p,T;if(_&&o){let C=o.length;if(C===t.length&&S.globalIdx+3<C)T=[o[S.globalIdx],o[S.globalIdx+1],o[S.globalIdx+2],o[S.globalIdx+3]];else if(C===p+1){let y=o[M],A=o[M+1];T=[y,y+(A-y)/3,y+2*(A-y)/3,A]}else if(C===p){let y=o[M];T=[y,y,y,y]}else if(C===1){let y=o[0];T=[y,y,y,y]}else{let y=E-b;T=[Ni(o,b),Ni(o,b+y/3),Ni(o,b+2*y/3),Ni(o,E)]}}else{let C=e+(g-e)*b,y=e+(g-e)*E;T=[C,C+(y-C)/3,C+2*(y-C)/3,y]}l.push({p0:S.p0,p1:S.p1,p2:S.p2,p3:S.p3,widthStart:T[0],widthEnd:T[3],widths:T,color:h,arcStart:b,arcEnd:E,prevPt:S.prevPt,nextPt:S.nextPt,hasPrevJoin:S.hasPrevJoin,hasNextJoin:S.hasNextJoin})}return l}buildMeshFromSegments(t,e){let n=e??this._material,r=t.length;if(r===0){let M=new ae,S=new Wt(M,n);return S.visible=!1,S.userData.isBezierStrokeMesh=!0,S}let s=new Ji;s.instanceCount=r;let o=uM(this._subdivisions);s.setAttribute("aStripCoord",o.stripCoords),s.setIndex(o.indices);let a=new Float32Array(r*3),l=new Float32Array(r*3),c=new Float32Array(r*3),h=new Float32Array(r*3),d=new Float32Array(r*3),u=new Float32Array(r*3),f=new Float32Array(r*4),p=new Float32Array(r*4),_=new Float32Array(r*2),g=new Float32Array(r*2);this._packSegmentsIntoArrays(t,a,l,c,h,d,u,f,p,_,g),s.setAttribute("aP0",new an(a,3)),s.setAttribute("aP1",new an(l,3)),s.setAttribute("aP2",new an(c,3)),s.setAttribute("aP3",new an(h,3)),s.setAttribute("aPrevPt",new an(d,3)),s.setAttribute("aNextPt",new an(u,3)),s.setAttribute("aWidths",new an(f,4)),s.setAttribute("aColor",new an(p,4)),s.setAttribute("aArcRange",new an(_,2)),s.setAttribute("aJoinFlags",new an(g,2)),this._installBoundsMethods(s),s.computeBoundingBox(),s.computeBoundingSphere();let m=new Wt(s,n);return m.frustumCulled=!1,m.userData.isBezierStrokeMesh=!0,qp(m),m}_installBoundsMethods(t){t.computeBoundingBox=function(){this.boundingBox===null&&(this.boundingBox=new re),this.boundingBox.makeEmpty();let e=this.getAttribute("aP0"),n=this.getAttribute("aP1"),r=this.getAttribute("aP2"),s=this.getAttribute("aP3");if(!e||!n||!r||!s)return;let o=this.instanceCount,a=e.array,l=n.array,c=r.array,h=s.array,d=new w,u=[0,.25,.5,.75,1];for(let f=0;f<o;f++){let p=f*3,_=a[p],g=a[p+1],m=a[p+2],M=l[p],S=l[p+1],b=l[p+2],E=c[p],T=c[p+1],C=c[p+2],y=h[p],A=h[p+1],P=h[p+2];for(let F=0;F<5;F++){let N=u[F],z=1-N,D=z*z*z,B=3*z*z*N,W=3*z*N*N,j=N*N*N;d.set(D*_+B*M+W*E+j*y,D*g+B*S+W*T+j*A,D*m+B*b+W*C+j*P),this.boundingBox.expandByPoint(d)}}},t.computeBoundingSphere=function(){this.boundingSphere===null&&(this.boundingSphere=new on),this.boundingBox===null&&this.computeBoundingBox(),this.boundingBox&&!this.boundingBox.isEmpty()?this.boundingBox.getBoundingSphere(this.boundingSphere):(this.boundingSphere.center.set(0,0,0),this.boundingSphere.radius=0)}}_packSegmentsIntoArrays(t,e,n,r,s,o,a,l,c,h,d){let u=t.length;for(let f=0;f<u;f++){let p=t[f],_=f*2,g=f*3,m=f*4;e[g]=p.p0[0],e[g+1]=p.p0[1],e[g+2]=p.p0[2]??0,n[g]=p.p1[0],n[g+1]=p.p1[1],n[g+2]=p.p1[2]??0,r[g]=p.p2[0],r[g+1]=p.p2[1],r[g+2]=p.p2[2]??0,s[g]=p.p3[0],s[g+1]=p.p3[1],s[g+2]=p.p3[2]??0;let M=p.prevPt??p.p0;o[g]=M[0],o[g+1]=M[1],o[g+2]=M[2]??0;let S=p.nextPt??p.p3;if(a[g]=S[0],a[g+1]=S[1],a[g+2]=S[2]??0,p.widths)l[m]=p.widths[0],l[m+1]=p.widths[1],l[m+2]=p.widths[2],l[m+3]=p.widths[3];else{let b=p.widthStart,E=p.widthEnd;l[m]=b,l[m+1]=b+(E-b)/3,l[m+2]=b+2*(E-b)/3,l[m+3]=E}c[m]=p.color[0],c[m+1]=p.color[1],c[m+2]=p.color[2],c[m+3]=p.color[3],h[_]=p.arcStart??f/u,h[_+1]=p.arcEnd??(f+1)/u,d[_]=p.hasPrevJoin??0,d[_+1]=p.hasNextJoin??0}}buildMesh(t,e,n="#ffffff",r=1,s,o,a,l){let c=i.extractSegments(t,e,s,n,r,o,a);return this.buildMeshFromSegments(c,l)}updateMeshFromSegments(t,e,n){let r=t.geometry,s=e.length;if(n&&t.material!==n&&(t.material=n),!r.isInstancedBufferGeometry||r.instanceCount!==s){r.dispose();let g=n??(t.material instanceof xe?t.material:this._material),m=this.buildMeshFromSegments(e,g);return m.position.copy(t.position),m.rotation.copy(t.rotation),m.scale.copy(t.scale),m}if(s===0)return t.visible=!1,t;t.visible=!0;let o=r.getAttribute("aP0"),a=r.getAttribute("aP1"),l=r.getAttribute("aP2"),c=r.getAttribute("aP3"),h=r.getAttribute("aPrevPt"),d=r.getAttribute("aNextPt"),u=r.getAttribute("aWidths"),f=r.getAttribute("aColor"),p=r.getAttribute("aArcRange"),_=r.getAttribute("aJoinFlags");return this._packSegmentsIntoArrays(e,o.array,a.array,l.array,c.array,h.array,d.array,u.array,f.array,p.array,_.array),o.needsUpdate=!0,a.needsUpdate=!0,l.needsUpdate=!0,c.needsUpdate=!0,h.needsUpdate=!0,d.needsUpdate=!0,u.needsUpdate=!0,f.needsUpdate=!0,p.needsUpdate=!0,_.needsUpdate=!0,r.computeBoundingBox(),r.computeBoundingSphere(),t}static updateMeshColorInPlace(t,e,n=1){let r=t.geometry;if(!r.isInstancedBufferGeometry)return!1;let s=r.getAttribute("aColor");if(!s)return!1;let o=new it(e),a=s.array,l=r.instanceCount;for(let c=0;c<l;c++){let h=c*4;a[h]=o.r,a[h+1]=o.g,a[h+2]=o.b,a[h+3]=n}return s.needsUpdate=!0,!0}static updateMeshWidthsInPlace(t,e,n,r){let s=t.geometry;if(!s.isInstancedBufferGeometry)return!1;let o=s.getAttribute("aWidths"),a=s.getAttribute("aArcRange");if(!o)return!1;let l=o.array,c=s.instanceCount;if(!(Array.isArray(n)&&n.length>0)||!n){for(let f=0;f<c;f++){let p=f*4;l[p]=e,l[p+1]=e,l[p+2]=e,l[p+3]=e}return o.needsUpdate=!0,!0}let d=n.length,u=a?a.array:null;for(let f=0;f<c;f++){let p=f*4;if(r!==void 0&&d===r&&f*3+3<d){let _=f*3;l[p]=n[_],l[p+1]=n[_+1],l[p+2]=n[_+2],l[p+3]=n[_+3]}else if(d===c+1){let _=n[f],g=n[f+1];l[p]=_,l[p+1]=_+(g-_)/3,l[p+2]=_+2*(g-_)/3,l[p+3]=g}else if(d===c){let _=n[f];l[p]=_,l[p+1]=_,l[p+2]=_,l[p+3]=_}else if(d===1){let _=n[0];l[p]=_,l[p+1]=_,l[p+2]=_,l[p+3]=_}else{let _=u?u[f*2]:f/c,g=u?u[f*2+1]:(f+1)/c,m=g-_;l[p]=Ni(n,_),l[p+1]=Ni(n,_+m/3),l[p+2]=Ni(n,_+2*m/3),l[p+3]=Ni(n,g)}}return o.needsUpdate=!0,!0}updateMesh(t,e,n,r="#ffffff",s=1,o,a,l){let c=i.extractSegments(e,n,o,r,s,a,l);return this.updateMeshFromSegments(t,c)}dispose(){this._material.dispose()}};var Zp=new w,$p=new w;function Jp(i,t){if(i.index!==null||t.index!==null)return!1;let e=Object.keys(t.attributes);if(e.length!==Object.keys(i.attributes).length)return!1;for(let n of e){let r=t.attributes[n],s=i.attributes[n];if(!(r instanceof oe)||!(s instanceof oe)||r.itemSize!==s.itemSize||r.array.length!==s.array.length||r.array.constructor!==s.array.constructor)return!1}for(let n of e){let r=i.attributes[n];r.array.set(t.attributes[n].array),r.needsUpdate=!0}return i.boundingBox=null,i.boundingSphere=null,!0}function bu(i,t){let e=i.attributes.instanceStart,n=i.attributes.instanceDistanceStart;if(!e||!n)return!1;let r=t.length/3-1,s=e.data.array,o=n.data.array;if(r<1||s.length!==r*6||o.length!==r*2)return!1;for(let l=0,c=0;l<r*3;l+=3,c+=6)s[c]=t[l],s[c+1]=t[l+1],s[c+2]=t[l+2],s[c+3]=t[l+3],s[c+4]=t[l+4],s[c+5]=t[l+5];e.data.needsUpdate=!0;let a=i.attributes.instanceEnd;for(let l=0,c=0;l<r;l++,c+=2)Zp.fromBufferAttribute(e,l),$p.fromBufferAttribute(a,l),o[c]=c===0?0:o[c-1],o[c+1]=o[c]+Zp.distanceTo($p);return n.data.needsUpdate=!0,i.boundingBox=null,i.boundingSphere=null,!0}var go=new Set,yu=!1;function Au(i,t,e=2){let n=t&&t.length,r=n?t[0]*e:i.length;go.size&&go.clear();let s=em(i,0,r,e,!0),o=[];if(!s||s.next===s.prev)return o;let a=0,l=0,c=0;if(n&&(s=_M(i,t,s,e)),i.length>80*e){a=i[0],l=i[1];let h=a,d=l;for(let u=e;u<r;u+=e){let f=i[u],p=i[u+1];f<a&&(a=f),p<l&&(l=p),f>h&&(h=f),p>d&&(d=p)}c=Math.max(h-a,d-l),c=c!==0?32767/c:0}return vu(s,o,a,l,c),o}function em(i,t,e,n,r){let s=null;if(r===PM(i,t,e,n)>0)for(let o=t;o<e;o+=n)s=tm(o/n|0,i[o],i[o+1],s);else for(let o=e-n;o>=t;o-=n)s=tm(o/n|0,i[o],i[o+1],s);return s&&_o(s,s.next)&&(bo(s),s=s.next),s}function ar(i,t=i){let e=t===i,n=i,r;do r=!1,n!==n.next&&(go.size===0||!go.has(n))&&(_o(n,n.next)||Ie(n.prev,n,n.next)===0)?((e||n===t)&&(t=n.prev),yu=!0,bo(n),n=n.prev,r=!0):(e||n!==t)&&(n=n.next,r=!e);while(r||n!==t);return t}function vu(i,t,e,n,r){r&&EM(i,e,n,r);let s=i,o=!1;for(;i.prev!==i.next;){let a=i.prev,l=i.next;if(Ie(a,i,l)<0&&(r?pM(i,e,n,r):fM(i))){t.push(a.i,i.i,l.i),bo(i),i=l,s=l;continue}if(i=l,i===s){if(yu=!1,i=ar(i),yu){s=i;continue}if(!o){i=mM(i,t),s=i,o=!0;continue}gM(i,t,e,n,r);break}}}function fM(i){let t=i.prev,e=i,n=i.next,r=t.x,s=e.x,o=n.x,a=t.y,l=e.y,c=n.y,h=Math.min(r,s,o),d=Math.min(a,l,c),u=Math.max(r,s,o),f=Math.max(a,l,c),p=n.next;for(;p!==t;){if(p.x>=h&&p.x<=u&&p.y>=d&&p.y<=f&&!(r===p.x&&a===p.y)&&tc(r,a,s,l,o,c,p.x,p.y)&&Ie(p.prev,p,p.next)>=0)return!1;p=p.next}return!0}function pM(i,t,e,n){let r=i.prev,s=i,o=i.next,a=r.x,l=s.x,c=o.x,h=r.y,d=s.y,u=o.y,f=Math.min(a,l,c),p=Math.min(h,d,u),_=Math.max(a,l,c),g=Math.max(h,d,u),m=Tu(f,p,t,e,n),M=Tu(_,g,t,e,n),S=i.prevZ;for(;S&&S.z>=m;){if(S.x>=f&&S.x<=_&&S.y>=p&&S.y<=g&&S!==o&&!(a===S.x&&h===S.y)&&tc(a,h,l,d,c,u,S.x,S.y)&&Ie(S.prev,S,S.next)>=0)return!1;S=S.prevZ}let b=i.nextZ;for(;b&&b.z<=M;){if(b.x>=f&&b.x<=_&&b.y>=p&&b.y<=g&&b!==o&&!(a===b.x&&h===b.y)&&tc(a,h,l,d,c,u,b.x,b.y)&&Ie(b.prev,b,b.next)>=0)return!1;b=b.nextZ}return!0}function mM(i,t){let e=i,n=!1;do{let r=e.prev,s=e.next.next;rm(r,e,e.next,s,!1)&&xo(r,s)&&xo(s,r)&&(t.push(r.i,e.i,s.i),bo(e),bo(e.next),e=i=s,n=!0),e=e.next}while(e!==i);return n?ar(e):e}function gM(i,t,e,n,r){let s=i;do{let o=s.next.next;for(;o!==s.prev;){if(s.i!==o.i&&AM(s,o)){let a=sm(s,o);s=ar(s,s.next),a=ar(a,a.next),vu(s,t,e,n,r),vu(a,t,e,n,r);return}o=o.next}s=s.next}while(s!==i)}var Mu=!1;function _M(i,t,e,n){let r=[];for(let s=0,o=t.length;s<o;s++){let a=t[s]*n,l=s<o-1?t[s+1]*n:i.length,c=em(i,a,l,n,!1);c===c.next&&go.add(c),r.push(wM(c))}r.sort(xM),yM(i.length/n,t.length),im(e,e),Mu=!0;for(let s=0;s<r.length;s++)e=bM(r[s],e);return Mu=!1,ar(e)}function xM(i,t){return i.x-t.x||i.y-t.y||(i.next.y-i.y)/(i.next.x-i.x)-(t.next.y-t.y)/(t.next.x-t.x)}function bM(i,t){let e=MM(i,t);if(!e)return t;let n=sm(e,i),r=n.next;return im(e,r.next),ar(n,n.next),ar(e,e.next)}var nm=16,Ee=new Float64Array(0),Ql=0,Su=[],Eu=[];function yM(i,t){let e=Math.ceil((i+2*t)/nm)+t+2;Ee.length<e*4&&(Ee=new Float64Array(e*4)),Ql=0}function im(i,t){let e=i;do{let n=Ql++;Su[n]=e;let r=e.x,s=e.y,o=e.x,a=e.y,l=0;do{let h=e.next;e.z=n,h.x<r&&(r=h.x),h.x>o&&(o=h.x),h.y<s&&(s=h.y),h.y>a&&(a=h.y),e=h}while(++l<nm&&e!==t);Eu[n]=e;let c=n*4;Ee[c]=r,Ee[c+1]=s,Ee[c+2]=o,Ee[c+3]=a}while(e!==t)}function vM(i,t){let e=i.z*4;t.x<Ee[e]&&(Ee[e]=t.x),t.y<Ee[e+1]&&(Ee[e+1]=t.y),t.x>Ee[e+2]&&(Ee[e+2]=t.x),t.y>Ee[e+3]&&(Ee[e+3]=t.y)}function Kp(i){let t=Eu[i];for(;t.prev.next!==t;)t=t.next;return Eu[i]=t,t}function Qp(i){let t=Su[i];for(;t.prev.next!==t;)t=t.next;return Su[i]=t,t}function MM(i,t){let e=t,n=i.x,r=i.y,s=-1/0,o;if(_o(i,e))return e;for(let u=0,f=0;u<Ql;u++,f+=4){if(r<Ee[f+1]||r>Ee[f+3]||Ee[f]>n||Ee[f+2]<=s)continue;let p=Kp(u);e=Qp(u);do{if(e.prev.next===e){if(_o(i,e.next))return e.next;if(r<=e.y&&r>=e.next.y&&e.next.y!==e.y){let _=e.x+(r-e.y)*(e.next.x-e.x)/(e.next.y-e.y);if(_<=n&&_>s&&(s=_,o=e.x<e.next.x?e:e.next,_===n))return o}}e=e.next}while(e!==p)}if(!o)return null;let a=o.x,l=o.y,c=Math.min(r,l),h=Math.max(r,l),d=1/0;for(let u=0,f=0;u<Ql;u++,f+=4){if(Ee[f+2]<a||Ee[f]>n||Ee[f+3]<c||Ee[f+1]>h)continue;let p=Kp(u);e=Qp(u);do{if(e.prev.next===e&&n>=e.x&&e.x>=a&&n!==e.x&&tc(r<l?n:s,r,a,l,r<l?s:n,r,e.x,e.y)){let _=Math.abs(r-e.y)/(n-e.x);(xo(e,i)||e.y===r&&e.next.y===r&&e.next.x>n)&&(_<d||_===d&&(e.x>o.x||e.x===o.x&&SM(o,e)))&&(o=e,d=_)}e=e.next}while(e!==p)}return o}function SM(i,t){return Ie(i.prev,i,t.prev)<0&&Ie(t.next,i,i.next)<0}var _n=[],os=[],or=new Uint32Array(0),po=new Uint32Array(0),mo=new Uint32Array(256);function EM(i,t,e,n){let r=i,s=0;do r.z=Tu(r.x,r.y,t,e,n),_n[s++]=r,r=r.next;while(r!==i);TM(s);let o=null;for(let a=0;a<s;a++){let l=_n[a];l.prevZ=o,o&&(o.nextZ=l),o=l}o.nextZ=null,_n.fill(null,0,s),os.fill(null,0,s)}function TM(i){if(i<=32){for(let t=1;t<i;t++){let e=_n[t],n=e.z,r=t-1;for(;r>=0&&_n[r].z>n;)_n[r+1]=_n[r],r--;_n[r+1]=e}return}or.length<i&&(or=new Uint32Array(i),po=new Uint32Array(i),os=new Array(i));for(let t=0;t<i;t++)or[t]=_n[t].z;Jl(i,_n,or,os,po,0),Jl(i,os,po,_n,or,8),Jl(i,_n,or,os,po,16),Jl(i,os,po,_n,or,24)}function Jl(i,t,e,n,r,s){mo.fill(0);for(let a=0;a<i;a++)mo[e[a]>>>s&255]++;let o=0;for(let a=0;a<256;a++){let l=mo[a];mo[a]=o,o+=l}for(let a=0;a<i;a++){let l=e[a],c=mo[l>>>s&255]++;n[c]=t[a],r[c]=l}}function Tu(i,t,e,n,r){return i=(i-e)*r|0,t=(t-n)*r|0,i=(i|i<<8)&16711935,i=(i|i<<4)&252645135,i=(i|i<<2)&858993459,i=(i|i<<1)&1431655765,t=(t|t<<8)&16711935,t=(t|t<<4)&252645135,t=(t|t<<2)&858993459,t=(t|t<<1)&1431655765,i|t<<1}function wM(i){let t=i,e=i;do(t.x<e.x||t.x===e.x&&t.y<e.y)&&(e=t),t=t.next;while(t!==i);return e}function tc(i,t,e,n,r,s,o,a){return(r-o)*(t-a)>=(i-o)*(s-a)&&(i-o)*(n-a)>=(e-o)*(t-a)&&(e-o)*(s-a)>=(r-o)*(n-a)}function AM(i,t){let e=_o(i,t)&&Ie(i.prev,i,i.next)>0&&Ie(t.prev,t,t.next)>0;return i.next.i!==t.i&&(e||xo(i,t)&&xo(t,i)&&(Ie(i.prev,i,t.prev)!==0||Ie(i,t.prev,t)!==0))&&!RM(i,t)&&(e||CM(i,t))}function Ie(i,t,e){return(t.y-i.y)*(e.x-t.x)-(t.x-i.x)*(e.y-t.y)}function _o(i,t){return i.x===t.x&&i.y===t.y}function rm(i,t,e,n,r=!0){let s=Ie(i,t,e),o=Ie(i,t,n),a=Ie(e,n,i),l=Ie(e,n,t);return(s>0&&o<0||s<0&&o>0)&&(a>0&&l<0||a<0&&l>0)?!0:r?!!(s===0&&Kl(i,e,t)||o===0&&Kl(i,n,t)||a===0&&Kl(e,i,n)||l===0&&Kl(e,t,n)):!1}function Kl(i,t,e){return t.x<=Math.max(i.x,e.x)&&t.x>=Math.min(i.x,e.x)&&t.y<=Math.max(i.y,e.y)&&t.y>=Math.min(i.y,e.y)}function RM(i,t){let e=Math.min(i.x,t.x),n=Math.max(i.x,t.x),r=Math.min(i.y,t.y),s=Math.max(i.y,t.y),o=i;do{let a=o.next;if(o.x>n&&a.x>n||o.x<e&&a.x<e||o.y>s&&a.y>s||o.y<r&&a.y<r){o=a;continue}if(o.i!==i.i&&a.i!==i.i&&o.i!==t.i&&a.i!==t.i&&rm(o,a,i,t))return!0;o=a}while(o!==i);return!1}function xo(i,t){return Ie(i.prev,i,i.next)<0?Ie(i,t,i.next)>=0&&Ie(i,i.prev,t)>=0:Ie(i,t,i.prev)<0||Ie(i,i.next,t)<0}function CM(i,t){let e=i,n=!1,r=(i.x+t.x)/2,s=(i.y+t.y)/2;do{let o=e.next;e.y>s!=o.y>s&&r<(o.x-e.x)*(s-e.y)/(o.y-e.y)+e.x&&(n=!n),e=o}while(e!==i);return n}function sm(i,t){let e=wu(i.i,i.x,i.y),n=wu(t.i,t.x,t.y),r=i.next,s=t.prev;return i.next=t,t.prev=i,e.next=r,r.prev=e,n.next=e,e.prev=n,s.next=n,n.prev=s,n}function tm(i,t,e,n){let r=wu(i,t,e);return n?(r.next=n.next,r.prev=n,n.next.prev=r,n.next=r):(r.prev=r,r.next=r),r}function bo(i){i.next.prev=i.prev,i.prev.next=i.next,i.prevZ&&(i.prevZ.nextZ=i.nextZ),i.nextZ&&(i.nextZ.prevZ=i.prevZ),Mu&&vM(i.prev,i.next)}function wu(i,t,e){return{i,x:t,y:e,prev:null,next:null,z:0,prevZ:null,nextZ:null}}function PM(i,t,e,n){let r=0;for(let s=t,o=e-n;s<e;s+=n)r+=(i[o]-i[s])*(i[s+1]+i[o+1]),o=s;return r}function Ru(i,t){if(!i||i.length<3)return[];let e=[],n=[];for(let s of i)e.push(s[0],s[1]);if(t&&t.length>0){for(let s of t)if(!(!s||s.length<3)){n.push(e.length/2);for(let o of s)e.push(o[0],o[1])}}return Au(e,n.length>0?n:void 0,2)}var om=16;function ec(i,t=4){let e=[];for(let n=0;n+3<i.length;n+=3){let r=i[n],s=i[n+1],o=i[n+2],a=i[n+3],l=n===0?0:1;for(let c=l;c<=t;c++)e.push(Mn(r,s,o,a,c/t))}return e.length===0&&i.length>=2?i:e}function am(i,t){let e=[];for(let n=0;n+3<i.length;n+=3){let r=i[n],s=i[n+1],o=i[n+2],a=i[n+3],l=t,c=n===0?0:1;for(let h=c;h<=l;h++){let d=h/l,u=Mn(r,s,o,a,d);e.push(u)}}if(e.length===0&&i.length>=2)for(let n of i)e.push([n[0],n[1],n[2]??0]);if(e.length>1){let n=e[0],r=e[e.length-1],s=n[0]-r[0],o=n[1]-r[1],a=(n[2]??0)-(r[2]??0);s*s+o*o+a*a<1e-8&&e.pop()}return e}function lm(i){if(i.length<3)return{outline2D:i.map(h=>[h[0],h[1]]),origin:[0,0,0],v1:[1,0,0],v2:[0,1,0]};let t=i[0][2]??0,e=t;for(let h=1;h<i.length;h++){let d=i[h][2]??0;d<t&&(t=d),d>e&&(e=d)}if(e-t<1e-6)return{outline2D:i.map(h=>[h[0],h[1]]),origin:[0,0,t],v1:[1,0,0],v2:[0,1,0]};let r=Ep(i).map(h=>i[h]),s=Tp(r);if(!s)return{outline2D:i.map(h=>[h[0],h[1]]),origin:[0,0,0],v1:[1,0,0],v2:[0,1,0]};let{v1:o,v2:a}=wp(s.v1,s.v2),l=r[0];return{outline2D:i.map(h=>du(h,l,o,a)),origin:l,v1:o,v2:a}}function IM(i,t){let[e,n]=i,r=!1;for(let s=0,o=t.length-1;s<t.length;o=s++){let a=t[s][0],l=t[s][1],c=t[o][0],h=t[o][1];l>n!=h>n&&e<(c-a)*(n-l)/(h-l)+a&&(r=!r)}return r}function Cu(i){let t=new Wr;if(i.length===0)return t;t.moveTo(i[0].x,i[0].y);let e=0;for(;e+3<i.length;){let n=i[e+1],r=i[e+2],s=i[e+3];t.bezierCurveTo(n.x,n.y,r.x,r.y,s.x,s.y),e+=3}for(;e<i.length;)t.lineTo(i[e].x,i[e].y),e++;return t}function cm(i){let t=new Gr;if(i.length<2)return t;let e=0;for(;e+3<i.length;){let n=new w(i[e][0],i[e][1],i[e][2]),r=new w(i[e+1][0],i[e+1][1],i[e+1][2]),s=new w(i[e+2][0],i[e+2][1],i[e+2][2]),o=new w(i[e+3][0],i[e+3][1],i[e+3][2]);t.add(new zr(n,r,s,o)),e+=3}for(;e+1<i.length;){let n=new w(i[e][0],i[e][1],i[e][2]),r=new w(i[e+1][0],i[e+1][1],i[e+1][2]);t.add(new Vr(n,r)),e++}return t}function Pu(i,t,e){let n=e?.();if(n&&n.length>1)return LM(i,n,t);let r=am(i,om);if(r.length<3)return null;let{outline2D:s}=lm(r),o=Ru(s);if(o.length===0){let c=Cu(t);return new ks(c)}let a=new Float32Array(o.length*3);for(let c=0;c<o.length;c++){let h=r[o[c]];a[c*3]=h[0],a[c*3+1]=h[1],a[c*3+2]=h[2]??0}let l=new ae;return l.setAttribute("position",new oe(a,3)),l}function LM(i,t,e){let n=0,r=[],s=[],o=[];for(let M of t){let S=i.slice(n,n+M);n+=M;let b=am(S,om);b.length>=3&&(r.push(b),s.push(S),o.push(...b))}if(r.length===0)return null;let{origin:a,v1:l,v2:c}=lm(o),h=r.map(M=>M.map(S=>du(S,a,l,c))),d=h.map(M=>Oi(M,1)),f=d.reduce((M,S)=>M+S,0)>=0?1:-1,p=d.map(M=>Math.abs(M)<1e-12?!1:Math.sign(M)===-f),_=new Array(h.length).fill(-1);for(let M=0;M<h.length;M++)if(p[M]){for(let S=0;S<h.length;S++)if(!(M===S||p[S])&&IM(h[M][0],h[S])){_[M]=S;break}}let g=[];for(let M=0;M<h.length;M++){if(p[M])continue;let S=h[M],b=r[M],E=[],T=[];for(let P=0;P<h.length;P++)_[P]===M&&(E.push(h[P]),T.push(r[P]));let C=Ru(S,E.length>0?E:void 0);if(C.length===0)continue;let y=[...S],A=[...b];for(let P=0;P<E.length;P++)y.push(...E[P]),A.push(...T[P]);for(let P of C){let F=A[P];g.push(F[0],F[1],F[2]??0)}}if(g.length===0)return null;let m=new ae;return m.setAttribute("position",new oe(new Float32Array(g),3)),m}function $n(i){if(i.length<4)return!1;let t=i[0],e=i[i.length-1],n=t[0]-e[0],r=t[1]-e[1],s=t[2]-e[2];return n*n+r*r+s*s<1e-6}function hm(i,t,e,n){if(e<=0||t.length<3)return null;let r=[t[0]];for(let m=1;m<t.length;m++){let M=r[r.length-1],S=t[m][0]-M[0],b=t[m][1]-M[1],E=t[m][2]-M[2];S*S+b*b+E*E>1e-8&&r.push(t[m])}if(r.length>=2){let m=r[0],M=r[r.length-1],S=m[0]-M[0],b=m[1]-M[1],E=m[2]-M[2];S*S+b*b+E*E<1e-6&&r.pop()}let s=r.length;if(s<3)return null;i.updateWorldMatrix(!0,!1);let o=i.matrixWorld,a=new Dt().copy(o).invert(),l=new w,c=r.map(m=>(l.set(m[0],m[1],m[2]).applyMatrix4(o),[l.x,l.y,l.z])),h=e*.005,d=0;for(let m=0;m<s;m++){let M=(m+1)%s;d+=c[m][0]*c[M][1]-c[M][0]*c[m][1]}let u=d<0?1:-1,f=[];for(let m=0;m<s;m++){let M=c[(m-1+s)%s],S=c[m],b=c[(m+1)%s],E=S[0]-M[0],T=S[1]-M[1],C=b[0]-S[0],y=b[1]-S[1],A=Math.sqrt(E*E+T*T)||1,P=Math.sqrt(C*C+y*y)||1,F=u*(-T/A),N=u*(E/A),z=u*(-y/P),D=u*(C/P),B=F+z,W=N+D,j=Math.sqrt(B*B+W*W);j>1e-10?(B/=j,W/=j):(B=F,W=N);let Q=F*B+N*W,X=(Q>.1?h/Q:h*2)+.005;f.push(S[0]+B*X,S[1]+W*X,S[2])}for(let m=0;m<s;m++){let M=c[(m-1+s)%s],S=c[m],b=c[(m+1)%s],E=S[0]-M[0],T=S[1]-M[1],C=b[0]-S[0],y=b[1]-S[1],A=Math.sqrt(E*E+T*T)||1,P=Math.sqrt(C*C+y*y)||1,F=u*(-T/A),N=u*(E/A),z=u*(-y/P),D=u*(C/P),B=F+z,W=N+D,j=Math.sqrt(B*B+W*W);j>1e-10?(B/=j,W/=j):(B=F,W=N);let Q=F*B+N*W,X=Q>.1?h/Q:h*2;f.push(S[0]-B*X,S[1]-W*X,S[2])}let p=[];for(let m=0;m<f.length;m+=3)l.set(f[m],f[m+1],f[m+2]).applyMatrix4(a),p.push(l.x,l.y,l.z);let _=[];for(let m=0;m<s;m++){let M=(m+1)%s;_.push(m,M,s+M),_.push(m,s+M,s+m)}let g=new ae;return g.setAttribute("position",new pe(p,3)),g.setIndex(_),{geometry:g}}function Bi(i){return i.length<4?0:Math.floor((i.length-1)/3)}function nc(i,t){let e=i[0]-t[0],n=i[1]-t[1],r=(i[2]??0)-(t[2]??0);return Math.sqrt(e*e+n*n+r*r)}function fm(i,t=10){let e=Bi(i),n=[],r=0;for(let s=0;s<e;s++){let o=s*3,a=i[o],l=i[o+1],c=i[o+2],h=i[o+3],d=0,u=Mn(a,l,c,h,0);for(let f=1;f<=t;f++){let p=Mn(a,l,c,h,f/t);d+=nc(u,p),u=p}n.push(d),r+=d}return{lengths:n,total:r}}function pm(i,t,e=10){if(i.length===0)throw new Error("pointFromProportionOnPath: empty point chain");let n=Bi(i),r=i[0],s=i[i.length-1];if(n===0||t<=0)return[r[0],r[1],r[2]??0];if(t>=1)return[s[0],s[1],s[2]??0];let{lengths:o,total:a}=fm(i,e);if(a===0)return[r[0],r[1],r[2]??0];let l=t*a,c=0;for(let h=0;h<n;h++){let d=o[h];if(c+d>=l){let u=d!==0?(l-c)/d:0,f=h*3,p=Mn(i[f],i[f+1],i[f+2],i[f+3],u);return[p[0],p[1],p[2]]}c+=d}return[s[0],s[1],s[2]??0]}function mm(i,t,e=10){if(t<=0)return 0;if(t>=1)return 1;let n=Bi(i);if(n===0)return t;let{lengths:r,total:s}=fm(i,e);if(s===0)return t;let o=t*s,a=0;for(let l=0;l<n;l++){let c=r[l];if(a+c>=o){let h=c!==0?(o-a)/c:0;return(l+h)/n}a+=c}return 1}function gm(i,t,e=10){let n=Bi(i);if(i.length===0||n===0)return 0;let r=0,s=nc(i[0],t),o=0;for(let a=0;a<n;a++){let l=a*3,c=i[l],h=i[l+1],d=i[l+2],u=i[l+3],f=Mn(c,h,d,u,0);for(let p=1;p<=e;p++){let _=Mn(c,h,d,u,p/e);r+=nc(f,_);let g=nc(_,t);g<s&&(s=g,o=r),f=_}}return r===0?0:o/r}function um(i,t){let e=i.map(n=>[n[0],n[1],n[2]??0]);for(;e.length>1;){let n=[];for(let r=0;r<e.length-1;r++)n.push(mn(e[r],e[r+1],t));e=n}return e[0]}function ic(i,t,e){let n=i.length;if(t===1){let a=i[n-1];return i.map(()=>[a[0],a[1],a[2]??0])}let r=[];for(let a=0;a<n;a++)r.push(um(i.slice(a),t));let s=(e-t)/(1-t),o=[];for(let a=0;a<n;a++)o.push(um(r.slice(0,a+1),s));return o}function dm(i,t,e){if(e>=1)return[t-1,1];if(e<=0)return[i,0];let n=Math.floor(i+(t-i)*e),r=(t-i)*e%1;return[n,r]}function rc(i,t,e){if(t<=0&&e>=1)return i.map(d=>[...d]);let n=Bi(i);if(n===0)return[];let r=d=>i.slice(d*3,d*3+4),[s,o]=dm(0,n,t),[a,l]=dm(0,n,e),c=[],h=d=>{let u=c.length===0?0:1;for(let f=u;f<d.length;f++)c.push([d[f][0],d[f][1],d[f][2]??0])};if(s===a)h(ic(r(s),o,l));else{h(ic(r(s),o,1));for(let d=s+1;d<a;d++)h(r(d));h(ic(r(a),0,l))}return c}function yo(i){let t=Bi(i);if(t===0)return i.map(n=>[n[0],n[1],n[2]??0]);let e=[];for(let n=0;n<=t;n++){let r=i[n*3];e.push([r[0],r[1],r[2]??0])}return e}function _m(i){let t=i.length-1;if(t<1)return{h1:[],h2:[]};if(t===1)return{h1:[mn(i[0],i[1],1/3)],h2:[mn(i[0],i[1],2/3)]};let e=Array.from({length:t},()=>[0,0,0]),n=Array.from({length:t},()=>[0,0,0]);for(let r=0;r<3;r++){let s=i.map(u=>u[r]??0),o=new Array(t).fill(0),a=new Array(t).fill(0),l=new Array(t).fill(0),c=new Array(t).fill(0);a[0]=2,l[0]=1,c[0]=s[0]+2*s[1];for(let u=1;u<t-1;u++)o[u]=1,a[u]=4,l[u]=1,c[u]=4*s[u]+2*s[u+1];o[t-1]=2,a[t-1]=7,c[t-1]=8*s[t-1]+s[t];for(let u=1;u<t;u++){let f=o[u]/a[u-1];a[u]-=f*l[u-1],c[u]-=f*c[u-1]}let h=new Array(t);h[t-1]=c[t-1]/a[t-1];for(let u=t-2;u>=0;u--)h[u]=(c[u]-l[u]*h[u+1])/a[u];let d=new Array(t);for(let u=0;u<t-1;u++)d[u]=2*s[u+1]-h[u+1];d[t-1]=(s[t]+h[t-1])/2;for(let u=0;u<t;u++)e[u][r]=h[u],n[u][r]=d[u]}return{h1:e,h2:n}}function ki(i){return[i[0],i[1],i[2]??0]}function xm(i,t){return t.length===0?i.map(ki):i.length===0?t.map(ki):i.map(ki).concat(t.slice(1).map(ki))}function DM(i,t){let e=new Array(i).fill(0);for(let n=0;n<t;n++)e[Math.floor(n*i/t)]+=1;return e}function bm(i,t){if(i<=0)return t.map(ki);if(t.length===1)return Array.from({length:3*i+1},()=>ki(t[0]));let e=Bi(t);if(e===0)return t.map(ki);let n=DM(e,e+i),r=[];for(let s=0;s<e;s++){let o=t.slice(s*3,s*3+4),a=n[s];for(let l=0;l<a;l++){let c=ic(o,l/a,(l+1)/a),h=r.length===0?0:1;for(let d=h;d<c.length;d++)r.push(ki(c[d]))}}return r}function ym(i,t,e){let n=[[i[0][0],i[0][1],i[0][2]??0]];for(let r=0;r<t.length;r++)n.push([...t[r]],[...e[r]],[i[r+1][0],i[r+1][1],i[r+1][2]??0]);return n}var FM=3e4,OM=5;function Iu(i){if(i.stops.length===0)throw new Error("setFillGradient: at least one stop is required");let t=i.stops.map(e=>({offset:Math.max(0,Math.min(1,e.offset)),color:e.color})).sort((e,n)=>e.offset-n.offset);return i.type==="linear"?{type:"linear",stops:t,angle:i.angle??0}:{type:"radial",stops:t,center:[i.center?.[0]??.5,i.center?.[1]??.5],radius:i.radius??.5}}function NM(i){let t=new it;return i.map(e=>{t.set(e.color);let n={r:0,g:0,b:0};return t.getRGB(n,we),[n.r,n.g,n.b]})}function UM(i,t,e){let n=i.length-1;if(e<=i[0])return t[0];if(e>=i[n])return t[n];let r=0;for(;r<n-1&&e>i[r+1];)r++;let s=i[r+1]-i[r],o=s>0?(e-i[r])/s:1,a=t[r],l=t[r+1];return[a[0]+(l[0]-a[0])*o,a[1]+(l[1]-a[1])*o,a[2]+(l[2]-a[2])*o]}function BM(i){let t=Math.floor(i.length/9),e=0;for(;e<OM&&t*4**(e+1)<=FM;)e++;let n=i;for(let r=0;r<e;r++)n=kM(n);return n}function kM(i){let t=Math.floor(i.length/9),e=new Float32Array(t*36),n=0,r=s=>{e[n++]=s[0],e[n++]=s[1],e[n++]=s[2]};for(let s=0;s<t;s++){let o=s*9,a=[i[o],i[o+1],i[o+2]],l=[i[o+3],i[o+4],i[o+5]],c=[i[o+6],i[o+7],i[o+8]],h=[(a[0]+l[0])/2,(a[1]+l[1])/2,(a[2]+l[2])/2],d=[(l[0]+c[0])/2,(l[1]+c[1])/2,(l[2]+c[2])/2],u=[(c[0]+a[0])/2,(c[1]+a[1])/2,(c[2]+a[2])/2];for(let f of[a,h,u,h,l,d,u,d,c,h,d,u])r(f)}return e}function HM(i,t){let e=Math.floor(i.length/3),n=1/0,r=1/0,s=-1/0,o=-1/0;for(let f=0;f<e;f++)n=Math.min(n,i[f*3]),s=Math.max(s,i[f*3]),r=Math.min(r,i[f*3+1]),o=Math.max(o,i[f*3+1]);let a=s-n,l=o-r,c=t.stops.map(f=>f.offset),h=NM(t.stops),d=new Float32Array(e*3),u=new it;for(let f=0;f<e;f++){let p=i[f*3],_=i[f*3+1],g=zM(t,p-n,_-r,a,l),m=UM(c,h,g);u.setRGB(m[0],m[1],m[2],we),d[f*3]=u.r,d[f*3+1]=u.g,d[f*3+2]=u.b}return d}function zM(i,t,e,n,r){if(i.type==="linear"){let h=Math.cos(i.angle??0),d=Math.sin(i.angle??0),u=n*Math.abs(h)+r*Math.abs(d);if(u<1e-9)return 0;let f=(t-n/2)*h+(e-r/2)*d;return Math.max(0,Math.min(1,f/u+.5))}let s=n>1e-9?t/n:.5,o=r>1e-9?e/r:.5,a=i.radius??.5;if(a<=0)return 1;let l=i.center?.[0]??.5,c=i.center?.[1]??.5;return Math.max(0,Math.min(1,Math.hypot(s-l,o-c)/a))}function vm(i,t){let e=i.index?i.toNonIndexed():i,n=e.getAttribute("position"),r=new Float32Array(n.count*3);for(let a=0;a<n.count;a++)r[a*3]=n.getX(a),r[a*3+1]=n.getY(a),r[a*3+2]=n.getZ(a);let s=BM(r),o=new ae;return o.setAttribute("position",new oe(s,3)),o.setAttribute("color",new oe(HM(s,t),3)),e!==i&&e.dispose(),i.dispose(),o}var sc=class i extends en{_strokeMaterial=null;_fillMaterial=null;_fillGradient=null;_geometryDirty=!0;_wasOpaque=!0;_cachedLine2=null;_cachedLine2Array=[];_cachedFillMesh=null;_fillRevealProgress=null;static _stencilCounter=0;_stencilRef=i._stencilCounter++%254+1;static _rendererWidth=800;static _rendererHeight=450;static _frameWidth=14;_sceneRendererWidth=null;_sceneRendererHeight=null;_sceneFrameWidth=null;_scenePixelRatio=null;get _Cls(){return this.constructor}_getRendererWidth(){return this._sceneRendererWidth??this._Cls._rendererWidth}_getRendererHeight(){return this._sceneRendererHeight??this._Cls._rendererHeight}_getFrameWidth(){return this._sceneFrameWidth??this._Cls._frameWidth}_getPixelRatio(){return this._scenePixelRatio!==null?this._scenePixelRatio:typeof window<"u"?Math.min(window.devicePixelRatio||1,3):1}_computeLinewidth(t){return t*.01*(this._getRendererWidth()/this._getFrameWidth())}_setSceneContext(t,e,n,r){this._sceneRendererWidth=t,this._sceneRendererHeight=e,this._sceneFrameWidth=n,r!==void 0&&(this._scenePixelRatio=r)}static _toLinewidth(t){return t*.01*(this._rendererWidth/this._frameWidth)}static useShaderCurves=!0;static _sharedBezierRenderer=null;_cachedBezierMesh=null;_bezierMaterial=null;_useShaderCurvesOverride=null;_jointRoundness=.7;_capStyle="auto";_strokeWidths=null;_revealRange=[0,1];_lastBezierColor=null;_lastBezierStrokeWidth=-1;_bezierWidthsDirty=!1;useStrokeMesh=!1;_cachedStrokeMesh=null;_strokeMeshMaterial=null;static _getBezierRenderer(t){return i._sharedBezierRenderer||(i._sharedBezierRenderer=new Ui({resolution:[t._rendererWidth,t._rendererHeight],pixelRatio:typeof window<"u"?Math.min(window.devicePixelRatio||1,3):1})),i._sharedBezierRenderer}_ensureBezierMaterial(){return this._bezierMaterial||(this._bezierMaterial=$l({resolution:[this._getRendererWidth(),this._getRendererHeight()],pixelRatio:this._getPixelRatio(),opacity:this._opacity,revealRange:[this._revealRange[0],this._revealRange[1]],jointRoundness:this._jointRoundness,capStyle:this._capStyle}),ho(this._bezierMaterial,this._opacity,this._stencilRef)),this._bezierMaterial}get shaderCurves(){return this._useShaderCurvesOverride??this._Cls.useShaderCurves}set shaderCurves(t){this._useShaderCurvesOverride=t,this._geometryDirty=!0,this._markDirty()}get jointRoundness(){return this._jointRoundness}set jointRoundness(t){this.setJointRoundness(t)}setJointRoundness(t){return this._jointRoundness=Math.max(0,Math.min(1,t)),this._bezierMaterial&&sr(this._bezierMaterial,this._jointRoundness,this._capStyle),this._markDirty(),this}get capStyle(){return this._capStyle}set capStyle(t){this.setCapStyle(t)}setCapStyle(t){return this._capStyle=t,this._bezierMaterial&&sr(this._bezierMaterial,this._jointRoundness,this._capStyle),this._markDirty(),this}setStrokeWidths(t){let e=this._strokeWidths!==null;return!t||t.length===0?this._strokeWidths=null:this._strokeWidths=t.slice(),this._bezierWidthsDirty=!0,this.shaderCurves&&!this._cachedBezierMesh&&this._strokeWidths!==null?this._geometryDirty=!0:e&&this._strokeWidths===null&&this.strokeWidth<=0?this._geometryDirty=!0:this._cachedBezierMesh&&!this._geometryDirty&&(Ui.updateMeshWidthsInPlace(this._cachedBezierMesh,this.strokeWidth,this._strokeWidths,this.getVisiblePoints3D().length),this._lastBezierStrokeWidth=this.strokeWidth,this._bezierWidthsDirty=!1),this._markDirty(),this}getStrokeWidths(){return this._strokeWidths?this._strokeWidths.slice():null}setStrokeWidth(t){let e=this.strokeWidth<=0;return super.setStrokeWidth(t),this._strokeWidths=null,this._bezierWidthsDirty=!0,e!==this.strokeWidth<=0&&(this._geometryDirty=!0),this}setStrokeRevealRange(t,e){let n=Math.max(0,Math.min(1,t)),r=Math.max(0,Math.min(1,e));return this._revealRange[0]=n,this._revealRange[1]=r,this._bezierMaterial&&ss(this._bezierMaterial,n,r),this._cachedBezierMesh&&(this._cachedBezierMesh.visible=r>n+1e-7),this}getStrokeRevealRange(){return[this._revealRange[0],this._revealRange[1]]}getOwnBezierMesh(){return this.getThreeObject(),this._cachedBezierMesh}getOwnBezierMaterial(){return this.getThreeObject(),this._bezierMaterial}markGeometryDirty(){this._geometryDirty=!0,this._markDirty()}getOwnStrokeLines(){return this.getThreeObject(),this._cachedLine2?[this._cachedLine2]:[...this._cachedLine2Array]}_markDirtyUpward(){this._geometryDirty=!0,super._markDirtyUpward()}_pointsToShape(){return Cu(this.getVisiblePoints())}_pointsToCurvePath(){return cm(this.getVisiblePoints3D())}_buildEarcutFillGeometry(t){let e=this.getEffectiveSubpathLengths?.(),n=e?()=>e:void 0;return Pu(t,this.getVisiblePoints(),n)}_createThreeObject(){let t=new fe;return this._strokeMaterial=new Fi({color:new it(this.color).getHex(),linewidth:this._computeLinewidth(this.strokeWidth),opacity:this._opacity,transparent:this._opacity<1,depthWrite:this._opacity>=1,resolution:new xt(this._getRendererWidth(),this._getRendererHeight()),dashed:!1}),this._fillMaterial=new ke({color:new it(this._style.fillColor||this.color),transparent:!0,depthWrite:!1,opacity:this._opacity*this.fillOpacity,side:Se,forceSinglePass:!0}),this._updateGeometry(t),this._geometryDirty=!1,this._wasOpaque=this._opacity>=1,t}_updateGeometry(t,e){let n=this.getVisiblePoints3D();if(n.length<2){this._disposeGroupChildren(t),this._cachedLine2=null,this._cachedLine2Array=[],this._cachedFillMesh=null,this._cachedBezierMesh=null,this._cachedStrokeMesh=null;return}let r=this.shaderCurves,s=!r&&this.useStrokeMesh&&$n(n);if(r)this._updateBezierStroke(t,n),this._cachedLine2&&(this._cachedLine2.geometry.dispose(),t.remove(this._cachedLine2),this._cachedLine2=null),this._clearCachedLine2Array(t),this._removeMeshStroke(t);else if(s){let o=ec(n,16);this._updateMeshStroke(t,o),this._cachedLine2&&(this._cachedLine2.geometry.dispose(),t.remove(this._cachedLine2),this._cachedLine2=null),this._clearCachedLine2Array(t),this._cachedBezierMesh&&(this._cachedBezierMesh.geometry.dispose(),t.remove(this._cachedBezierMesh),this._cachedBezierMesh=null)}else this._updateLine2Stroke(t,n),this._cachedBezierMesh&&(this._cachedBezierMesh.geometry.dispose(),t.remove(this._cachedBezierMesh),this._cachedBezierMesh=null),this._removeMeshStroke(t);e?.strokeOnly||this._updateFillGeometry(t,n)}setFillGradient(t){return this._fillGradient=t?Iu(t):null,this._geometryDirty=!0,this._syncFillGradientMaterial(),this._markDirty(),this}getFillGradient(){return this._fillGradient?Iu(this._fillGradient):null}_copyFillGradientInto(t){t.setFillGradient(this._fillGradient)}_copyRenderingStyleFrom(t){(this._fillGradient!==null||t._fillGradient!==null)&&this.setFillGradient(t._fillGradient),this.useStrokeMesh=t.useStrokeMesh,this._useShaderCurvesOverride=t._useShaderCurvesOverride,this._jointRoundness=t._jointRoundness,this._capStyle=t._capStyle,this._strokeWidths=t._strokeWidths?t._strokeWidths.slice():null,this._bezierWidthsDirty=!0,this._revealRange=[t._revealRange[0],t._revealRange[1]]}_syncFillGradientMaterial(){let t=this._fillMaterial;if(!t)return;let e=this._fillGradient!==null;t.vertexColors!==e&&(t.vertexColors=e,t.needsUpdate=!0),e?t.color.set("#ffffff"):t.color.set(this._style.fillColor||this.color)}supportsPartialFill(){let t=this.getEffectiveSubpathLengths?.();return!t||t.length<=1}setFillRevealProgress(t){return this._fillRevealProgress=t===null?null:Math.max(0,Math.min(1,t)),this._threeObject instanceof fe&&this._updateFillGeometry(this._threeObject,this.getVisiblePoints3D()),this}_buildPartialFillGeometry(t,e){if(e<=0)return null;let n=rc(t,0,mm(t,e));if(n.length<4)return null;let r=n.map(s=>({x:s[0],y:s[1]}));return Pu(n,r)}_updateFillGeometry(t,e){if(this.fillOpacity>0&&e.length>=4){let n=this._fillRevealProgress,r=n!==null&&n<1?this._buildPartialFillGeometry(e,n):this._buildEarcutFillGeometry(e);if(r&&this._fillGradient&&(r=vm(r,this._fillGradient)),this._cachedFillMesh&&(this._cachedFillMesh.visible=r!==null||n===null),r)if(this._cachedFillMesh)Jp(this._cachedFillMesh.geometry,r)?r.dispose():(this._cachedFillMesh.geometry.dispose(),this._cachedFillMesh.geometry=r);else{let s=new Wt(r,this._fillMaterial);s.position.z=-.001,s.frustumCulled=!1,t.add(s),this._cachedFillMesh=s}}else this._cachedFillMesh&&(this._cachedFillMesh.geometry.dispose(),t.remove(this._cachedFillMesh),this._cachedFillMesh=null)}_updateLine2Stroke(t,e){let n=this.getEffectiveSubpathLengths?.();if(n&&n.length>1){this._updateLine2StrokeMulti(t,e,n);return}this._clearCachedLine2Array(t);let r=ec(e,16);if(this.strokeWidth>0&&r.length>=2){let s=this._buildLine2Positions(r);if(this._cachedLine2){if(!bu(this._cachedLine2.geometry,s)){this._cachedLine2.geometry.dispose();let o=new li;o.setPositions(s),this._cachedLine2.geometry=o,this._cachedLine2.computeLineDistances()}}else{let o=new li;o.setPositions(s);let a=new ns(o,this._strokeMaterial);a.computeLineDistances(),a.frustumCulled=!1,t.add(a),this._cachedLine2=a}}else this._cachedLine2&&(this._cachedLine2.geometry.dispose(),t.remove(this._cachedLine2),this._cachedLine2=null)}_updateLine2StrokeMulti(t,e,n){this._cachedLine2&&(this._cachedLine2.geometry.dispose(),t.remove(this._cachedLine2),this._cachedLine2=null);let r=[],s=0;for(let o of n)r.push(e.slice(s,s+o)),s+=o;for(;this._cachedLine2Array.length>r.length;){let o=this._cachedLine2Array.pop();o.geometry.dispose(),o.material!==this._strokeMaterial&&o.material.dispose(),t.remove(o)}for(let o=0;o<r.length;o++){let a=r[o],l=ec(a,16);if(this.strokeWidth>0&&l.length>=2){let c=this._buildLine2Positions(l),h=this._cachedLine2Array[o];if(h){if(!bu(h.geometry,c)){h.geometry.dispose();let d=new li;d.setPositions(c),h.geometry=d,h.computeLineDistances()}}else{let d=new li;d.setPositions(c);let u=new ns(d,this._strokeMaterial.clone());u.computeLineDistances(),u.frustumCulled=!1,t.add(u),this._cachedLine2Array[o]=u}}}}_buildLine2Positions(t){let e=[];for(let n of t)e.push(n[0],n[1],n[2]);if(this._opacity>=1&&t.length>=3){let n=t[0],r=t[t.length-1],s=n[0]-r[0],o=n[1]-r[1],a=n[2]-r[2];if(s*s+o*o+a*a<1e-6){let l=Math.min(2,t.length-1);for(let c=1;c<=l;c++){let h=t[c];e.push(h[0],h[1],h[2])}}}return e}_updateMeshStroke(t,e){let n=hm(t,e,this.strokeWidth,this._opacity);if(!n){this._removeMeshStroke(t);return}this._cachedStrokeMesh?(this._cachedStrokeMesh.geometry.dispose(),this._cachedStrokeMesh.geometry=n.geometry,this._strokeMeshMaterial&&(this._strokeMeshMaterial.color.set(this.color),this._strokeMeshMaterial.opacity=this._opacity,this._strokeMeshMaterial.transparent=this._opacity<1,this._strokeMeshMaterial.depthWrite=this._opacity>=1)):(this._strokeMeshMaterial=this._strokeMeshMaterial||new ke({color:new it(this.color),side:Se,forceSinglePass:!0,depthTest:!1,transparent:this._opacity<1,depthWrite:this._opacity>=1,opacity:this._opacity}),this._strokeMeshMaterial.color.set(this.color),this._strokeMeshMaterial.opacity=this._opacity,this._strokeMeshMaterial.transparent=this._opacity<1,this._strokeMeshMaterial.depthWrite=this._opacity>=1,this._cachedStrokeMesh=new Wt(n.geometry,this._strokeMeshMaterial),this._cachedStrokeMesh.frustumCulled=!1,t.add(this._cachedStrokeMesh))}_removeMeshStroke(t){this._cachedStrokeMesh&&(this._cachedStrokeMesh.geometry.dispose(),t.remove(this._cachedStrokeMesh),this._cachedStrokeMesh=null)}_clearCachedLine2Array(t){for(let e of this._cachedLine2Array)e.geometry.dispose(),e.material!==this._strokeMaterial&&e.material.dispose(),t.remove(e);this._cachedLine2Array=[]}_updateBezierStroke(t,e){if(!(this.strokeWidth>0||this._strokeWidths!==null&&this._strokeWidths.length>0)||e.length<4){this._cachedBezierMesh&&(this._cachedBezierMesh.geometry.dispose(),t.remove(this._cachedBezierMesh),this._cachedBezierMesh=null);return}let r=i._getBezierRenderer(this._Cls),s=this._ensureBezierMaterial();uo(s,this._getRendererWidth(),this._getRendererHeight(),this._getPixelRatio()),sr(s,this._jointRoundness,this._capStyle),ss(s,this._revealRange[0],this._revealRange[1]),s.uniforms.uOpacity&&(s.uniforms.uOpacity.value=this._opacity),ho(s,this._opacity,this._stencilRef);let o=this.getEffectiveSubpathLengths?.(),a=Ui.extractSegments(e,this.strokeWidth,void 0,this.color,1,this._strokeWidths,o);if(a.length===0){this._cachedBezierMesh&&(this._cachedBezierMesh.geometry.dispose(),t.remove(this._cachedBezierMesh),this._cachedBezierMesh=null);return}if(this._cachedBezierMesh){let l=r.updateMeshFromSegments(this._cachedBezierMesh,a,s);l!==this._cachedBezierMesh&&(t.remove(this._cachedBezierMesh),t.add(l),this._cachedBezierMesh=l)}else this._cachedBezierMesh=r.buildMeshFromSegments(a,s),t.add(this._cachedBezierMesh);this._cachedBezierMesh.visible=this._revealRange[1]>this._revealRange[0]+1e-7,this._lastBezierColor=this.color,this._lastBezierStrokeWidth=this.strokeWidth,this._bezierWidthsDirty=!1}_disposeGroupChildren(t){for(;t.children.length>0;){let e=t.children[0];t.remove(e),(e instanceof Wt||e instanceof Rs||e instanceof ns)&&e.geometry?.dispose()}}_applyStrokeMaterialVisual(t){t.color.set(this.color),t.opacity=this._opacity,t.transparent=this._opacity<1,t.depthWrite=this._opacity>=1,t.linewidth=this._computeLinewidth(this.strokeWidth),t.resolution.set(this._getRendererWidth(),this._getRendererHeight()),this._opacity<1?(t.stencilWrite=!0,t.stencilFunc=tr,t.stencilRef=this._stencilRef,t.stencilFuncMask=255,t.stencilFail=De,t.stencilZFail=De,t.stencilZPass=Qi):t.stencilWrite=!1}_syncMaterialToThree(){if(this._strokeMaterial){this._applyStrokeMaterialVisual(this._strokeMaterial);for(let t of this._cachedLine2Array)t.material!==this._strokeMaterial&&this._applyStrokeMaterialVisual(t.material)}if(this._fillMaterial&&(this._syncFillGradientMaterial(),this._fillMaterial.opacity=this._opacity*this.fillOpacity),this._strokeMeshMaterial&&(this._strokeMeshMaterial.color.set(this.color),this._strokeMeshMaterial.opacity=this._opacity,this._strokeMeshMaterial.transparent=this._opacity<1,this._strokeMeshMaterial.depthWrite=this._opacity>=1),this._bezierMaterial&&(uo(this._bezierMaterial,this._getRendererWidth(),this._getRendererHeight(),this._getPixelRatio()),this._bezierMaterial.uniforms.uOpacity&&(this._bezierMaterial.uniforms.uOpacity.value=this._opacity),sr(this._bezierMaterial,this._jointRoundness,this._capStyle),ss(this._bezierMaterial,this._revealRange[0],this._revealRange[1]),ho(this._bezierMaterial,this._opacity,this._stencilRef)),this.shaderCurves&&!this._geometryDirty&&this._threeObject instanceof fe){let t=this.strokeWidth>0||this._strokeWidths!==null&&this._strokeWidths.length>0;t&&!this._cachedBezierMesh&&this.getVisiblePoints3D().length>=4?this._updateBezierStroke(this._threeObject,this.getVisiblePoints3D()):!t&&this._cachedBezierMesh?(this._cachedBezierMesh.geometry.dispose(),this._threeObject.remove(this._cachedBezierMesh),this._cachedBezierMesh=null):this._cachedBezierMesh&&(this._lastBezierColor!==this.color&&(Ui.updateMeshColorInPlace(this._cachedBezierMesh,this.color,1),this._lastBezierColor=this.color),(this._bezierWidthsDirty||this._strokeWidths===null&&this._lastBezierStrokeWidth!==this.strokeWidth)&&(Ui.updateMeshWidthsInPlace(this._cachedBezierMesh,this.strokeWidth,this._strokeWidths,this.getVisiblePoints3D().length),this._lastBezierStrokeWidth=this.strokeWidth,this._bezierWidthsDirty=!1),this._cachedBezierMesh.visible=this._revealRange[1]>this._revealRange[0]+1e-7)}i._sharedBezierRenderer&&i._sharedBezierRenderer.updateResolution(this._getRendererWidth(),this._getRendererHeight(),this._getPixelRatio()),this._syncGeometryForOpacity()}_syncGeometryForOpacity(){if(this._geometryDirty&&this._threeObject instanceof fe){this._updateGeometry(this._threeObject),this._geometryDirty=!1,this._wasOpaque=this._opacity>=1;return}let t=this._opacity>=1;if(t!==this._wasOpaque){this._wasOpaque=t,this._strokeMaterial&&(this._strokeMaterial.needsUpdate=!0);for(let e of this._cachedLine2Array)e.material!==this._strokeMaterial&&(e.material.needsUpdate=!0);this._strokeMeshMaterial&&(this._strokeMeshMaterial.needsUpdate=!0),this._threeObject instanceof fe&&this._strokeGeometryDependsOnOpacity()&&this._updateGeometry(this._threeObject,{strokeOnly:!0})}}_strokeGeometryDependsOnOpacity(){if(this.shaderCurves)return!1;let t=this.getVisiblePoints3D();return this.useStrokeMesh&&$n(t)?!1:$n(t)}_disposeRenderingResources(){let t=this._threeObject instanceof fe?this._threeObject:null;this._cachedLine2&&(this._cachedLine2.geometry.dispose(),t?.remove(this._cachedLine2),this._cachedLine2=null);for(let e of this._cachedLine2Array)e.geometry.dispose(),e.material!==this._strokeMaterial&&e.material.dispose(),t?.remove(e);this._cachedLine2Array=[],this._cachedFillMesh&&(this._cachedFillMesh.geometry.dispose(),t?.remove(this._cachedFillMesh),this._cachedFillMesh=null),this._cachedBezierMesh&&(this._cachedBezierMesh.geometry.dispose(),t?.remove(this._cachedBezierMesh),this._cachedBezierMesh=null),this._bezierMaterial?.dispose(),this._bezierMaterial=null,this._cachedStrokeMesh&&(this._cachedStrokeMesh.geometry.dispose(),t?.remove(this._cachedStrokeMesh),this._cachedStrokeMesh=null),this._strokeMaterial?.dispose(),this._strokeMaterial=null,this._fillMaterial?.dispose(),this._fillMaterial=null,this._strokeMeshMaterial?.dispose(),this._strokeMeshMaterial=null}};function VM(i,t){let e=[],n=0;for(let r of t)e.push(i.slice(n,n+r)),n+=r;return e}function Mm(i,t){let e=[t[0],t[1],t[2]??0];return i.map(()=>[...e])}function oc(i,t){if(t<=0)return[];if(i.length===0)throw new Error("resamplePointList3D: empty point list is a metadata bug");if(t===1)return[[...i[0]??[0,0,0]]];if(i.length===1)return Array.from({length:t},()=>[...i[0]]);if(GM(i)&&t>=4&&(t-1)%3===0){let r=(t-1)/3,s=KM(i,r);if(s.length===t)return s}if(i.length===t)return i.map(r=>[...r]);let e=[],n=(i.length-1)/(t-1);for(let r=0;r<t;r++){let s=r*n,o=Math.floor(s),a=s-o;o>=i.length-1?e.push([...i[i.length-1]]):e.push(mn(i[o],i[o+1],a))}return e}function GM(i){return i.length>=4&&(i.length-1)%3===0}function Du(i,t,e,n,r){let s=1-r,o=[],a=Math.max(i.length,t.length,e.length,n.length);for(let l=0;l<a;l++){let c=i[l]??0,h=t[l]??0,d=e[l]??0,u=n[l]??0;o.push(3*s*s*(h-c)+6*s*r*(d-h)+3*r*r*(u-d))}return o}function WM(i,t,e,n,r){let s=new Array(r+1),o=new Array(r+1);s[0]=0,o[0]=0;let a=i;for(let l=1;l<=r;l++){let c=l/r;s[l]=c;let h=Mn(i,t,e,n,c),d=(h[0]??0)-(a[0]??0),u=(h[1]??0)-(a[1]??0),f=(h[2]??0)-(a[2]??0);o[l]=o[l-1]+Math.sqrt(d*d+u*u+f*f),a=h}return{ts:s,ls:o,total:o[r]}}function jM(i,t){let{ts:e,ls:n,total:r}=i;if(r<=0||t<=0)return 0;if(t>=r)return 1;let s=0,o=n.length-1;for(;s<o;){let h=s+o>>1;n[h]<t?s=h+1:o=h}let a=Math.max(0,s-1),l=n[a+1]-n[a],c=l>0?(t-n[a])/l:0;return e[a]+c*(e[a+1]-e[a])}function XM(i){let t=[],e=[],n=[0],r=0;for(let s=0;s+3<i.length;s+=3){let o=[i[s],i[s+1],i[s+2],i[s+3]];t.push(o);let a=WM(o[0],o[1],o[2],o[3],32);e.push(a),r+=a.total,n.push(r)}return{curves:t,tables:e,cumulative:n,totalLen:r}}function Rm(i,t){if(t<=0)return{curveIdx:0,t:0};if(t>=i.totalLen)return{curveIdx:i.curves.length-1,t:1};let e=0,n=i.cumulative.length-1;for(;e<n;){let o=e+n>>1;i.cumulative[o]<t?e=o+1:n=o}let r=Math.max(0,e-1),s=t-i.cumulative[r];return{curveIdx:r,t:jM(i.tables[r],s)}}function Lu(i,t){let e=Rm(i,t);return e.t>1-1e-9&&e.curveIdx<i.curves.length-1?{curveIdx:e.curveIdx+1,t:0}:e}function qM(i,t){let e=[[...i]];for(let n=0;n<t;n++)e.push([...i],[...i],[...i]);return e}function ac(i,t){let e=Du(i[0],i[1],i[2],i[3],t),n=Math.hypot(e[0]??0,e[1]??0,e[2]??0);return n<1e-12?e.map(()=>0):e.map(r=>r/n)}function YM(i,t,e,n,r,s,o){if(s.curveIdx===o.curveIdx){let d=i.curves[s.curveIdx],u=o.t-s.t,f=Du(d[0],d[1],d[2],d[3],s.t),p=Du(d[0],d[1],d[2],d[3],o.t);return{h1:t.map((_,g)=>_+u/3*(f[g]??0)),h2:e.map((_,g)=>_-u/3*(p[g]??0))}}let a=(e[0]??0)-(t[0]??0),l=(e[1]??0)-(t[1]??0),c=(e[2]??0)-(t[2]??0),h=Math.sqrt(a*a+l*l+c*c)/3;return{h1:t.map((d,u)=>d+h*(n[u]??0)),h2:e.map((d,u)=>d-h*(r[u]??0))}}var ZM=Math.cos(15*Math.PI/180);function $M(i){let t=[];for(let e=1;e<i.curves.length;e++){let n=ac(i.curves[e-1],1),r=ac(i.curves[e],0);(n[0]??0)*(r[0]??0)+(n[1]??0)*(r[1]??0)+(n[2]??0)*(r[2]??0)<ZM&&t.push(i.cumulative[e])}return t}function JM(i,t){let e=i.totalLen,n=()=>Array.from({length:t+1},(d,u)=>u/t*e),r=$M(i);if(r.length===0)return n();let s=[0,...r,e],o=s.length-1;if(t<o)return n();let a=Array.from({length:o},(d,u)=>s[u+1]-s[u]),l=a.map(d=>Math.max(1,Math.round(t*d/e))),c=t-l.reduce((d,u)=>d+u,0);for(;c!==0;){let d=-1,u=-1/0;for(let f=0;f<o;f++)c<0&&l[f]<=1||a[f]>u&&(u=a[f],d=f);if(d<0)break;l[d]+=c>0?1:-1,c+=c>0?-1:1}let h=[];for(let d=0;d<o;d++){let u=s[d],f=s[d+1];for(let p=0;p<l[d];p++)h.push(u+(f-u)*p/l[d])}return h.push(e),h}function KM(i,t){let e=(i.length-1)/3;if(!Number.isInteger(e)||e<=0||t<=0)return i.map(c=>[...c]);let n=XM(i);if(n.totalLen<=0)return qM(i[0],t);let r=JM(n,t),s=[],o=[],a=[];for(let c=0;c<=t;c++){let h=r[c],d=Rm(n,h),u=Lu(n,h),f=n.curves[u.curveIdx];s.push(Mn(f[0],f[1],f[2],f[3],u.t)),o.push(ac(n.curves[u.curveIdx],u.t)),a.push(ac(n.curves[d.curveIdx],d.t))}let l=[[...s[0]]];for(let c=0;c<t;c++){let h=Lu(n,r[c]),d=Lu(n,r[c+1]),{h1:u,h2:f}=YM(n,s[c],s[c+1],o[c],a[c+1],h,d);l.push(u,f,[...s[c+1]])}return l}function QM(i){if(i.length<2)return!1;let t=i[0],e=i[i.length-1],n=1e-6;return Math.abs((t[0]??0)-(e[0]??0))<n&&Math.abs((t[1]??0)-(e[1]??0))<n&&Math.abs((t[2]??0)-(e[2]??0))<n}function vo(i){return i.map(t=>[...t])}function Sm(i,t){let e=i.length-1;return QM(i)&&e>0&&e%t===0}function tS(i,t,e){if(t===0)return vo(i);let n=[];for(let r=0;r<e;r++)n.push([...i[(r+t)%e]??[0,0,0]]);return n.push([...n[0]]),n}function eS(i,t,e,n,r){let s=0;for(let o=0;o<n;o+=r){let a=i[o],l=t[(o+e)%n],c=(a[0]??0)-(l[0]??0),h=(a[1]??0)-(l[1]??0),d=(a[2]??0)-(l[2]??0);s+=c*c+h*h+d*d}return s}function nS(i,t){if(!Sm(i,3)||!Sm(t,3)||i.length!==t.length)return vo(t);let n=t.length-1,r=n/3;if(r<=1)return vo(t);let s=0,o=1/0;for(let a=0;a<r;a++){let l=a*3,c=eS(i,t,l,n,3);c<o&&(o=c,s=l)}return tS(t,s,n)}function iS(i,t){let e=Math.max(i.length,t.length),n=i.length<e?oc(i,e):i.map(o=>[...o]),r=t.length<e?oc(t,e):t.map(o=>[...o]),s=nS(n,r);return{srcAligned:n,tgtAligned:s}}function Em(i){if(i.length===0)return[0,0,0];let t=[0,0,0];for(let e of i)t[0]+=e[0]??0,t[1]+=e[1]??0,t[2]+=e[2]??0;return[t[0]/i.length,t[1]/i.length,t[2]/i.length]}function Tm(i,t,e){let n=t.reduce((r,s)=>r+s,0);if(n!==i.length)throw new Error(`alignCompoundPathsForTransform: ${e} subpath lengths sum (${n}) does not match ${e} point count (${i.length})`)}function rS(i){return Oi(i,3)<0?-1:1}function wm(i,t,e){return VM(i,t).map((r,s)=>({chunk:r,len:t[s],sign:e?.[s]??rS(r)}))}function Am(i,t,e,n,r){let s=[...i].sort((l,c)=>c.len-l.len),o=[...t].sort((l,c)=>c.len-l.len),a=Math.max(s.length,o.length);for(let l=0;l<a;l++){let c=s[l]?.chunk,h=o[l]?.chunk,d,u;c&&h?(d=c,u=h):h&&!c?(d=Mm(h,Em(h)),u=h):(d=c,u=Mm(c,Em(c)));let{srcAligned:f,tgtAligned:p}=iS(d,u);e.push(...f),n.push(...p),r.push(f.length)}}function Cm(i,t,e,n,r,s){if(t&&Tm(i,t,"source"),n&&Tm(e,n,"target"),r&&t&&r.length!==t.length)throw new Error(`alignCompoundPathsForTransform: srcSigns length (${r.length}) must match srcLengths length (${t.length})`);if(s&&n&&s.length!==n.length)throw new Error(`alignCompoundPathsForTransform: tgtSigns length (${s.length}) must match tgtLengths length (${n.length})`);if(!t||!n||t.length<=1&&n.length<=1)return null;let o=[],a=[],l=[],c=wm(i,t,r),h=wm(e,n,s);return Am(c.filter(d=>d.sign===-1),h.filter(d=>d.sign===-1),o,a,l),Am(c.filter(d=>d.sign===1),h.filter(d=>d.sign===1),o,a,l),{srcAlignedPoints:o,tgtAlignedPoints:a,alignedSubpathLengths:l}}function lc(i){if(i.length===0)return null;let t=1/0,e=1/0,n=1/0,r=-1/0,s=-1/0,o=-1/0;for(let a of i)a[0]<t&&(t=a[0]),a[0]>r&&(r=a[0]),a[1]<e&&(e=a[1]),a[1]>s&&(s=a[1]),a[2]<n&&(n=a[2]),a[2]>o&&(o=a[2]);return{min:{x:t,y:e,z:n},max:{x:r,y:s,z:o}}}function Pm(i,t){if(t<=0)return[];if(i.length===0)return[];if(i.length===1||t===1){let o=new it(i[0]);return Array.from({length:t},()=>`#${o.getHexString()}`)}let e=i.map(o=>new it(o)),n=e.length,r=[],s=new it;for(let o=0;o<t;o++){let a=o*(n-1)/(t-1),l=Math.floor(a),c=a-l;l===n-1&&(l=n-2,c=1),s.copy(e[l]).lerp(e[l+1],c),r.push(`#${s.getHexString()}`)}return r}var sS=2,Im=1e-9,Lm=1e-7;function Jn(i){return[i[0],i[1],i[2]??0]}function Dm(i,t,e){return[i[0]+(t[0]-i[0])*e,i[1]+(t[1]-i[1])*e,(i[2]??0)+((t[2]??0)-(i[2]??0))*e]}function oS(i,t,e,n,r){let s=Jn(t),o=s[0]-i[0],a=s[1]-i[1],l=e[0]-s[0],c=e[1]-s[1],h=Math.hypot(o,a),d=Math.hypot(l,c);if(h<Im||d<Im)return[s];let u=o/h,f=a/h,p=l/d,_=c/d,g=u*_-f*p,m=u*p+f*_,M=Math.atan2(g,m),S=Math.abs(M);if(S<Lm||S>Math.PI-Lm)return[s];let b=Math.tan(S/2),E=.5*Math.min(h,d),T=Math.min(n*b,E),C=T/b,y=[s[0]-u*T,s[1]-f*T,s[2]],A=[s[0]+p*T,s[1]+_*T,s[2]],P=Math.sign(M),F=y[0]+C*P*-f,N=y[1]+C*P*u,z=Math.atan2(y[1]-N,y[0]-F);return aS(y,A,F,N,C,z,M,s[2],r)}function aS(i,t,e,n,r,s,o,a,l){let c=o/l,h=4/3*Math.tan(c/4),d=[];for(let u=0;u<l;u++){let f=s+u*c,p=s+(u+1)*c,_=e+r*Math.cos(f),g=n+r*Math.sin(f),m=e+r*Math.cos(p),M=n+r*Math.sin(p),S=_-h*r*Math.sin(f),b=g+h*r*Math.cos(f),E=m+h*r*Math.sin(p),T=M-h*r*Math.cos(p);u===0&&d.push([_,g,a]),d.push([S,b,a],[E,T,a],[m,M,a])}return d[0]=Jn(i),d[d.length-1]=Jn(t),d}function Fm(i,t){let e=i[i.length-1];i.push(Dm(e,t,1/3)),i.push(Dm(e,t,2/3)),i.push(Jn(t))}function lS(i,t){for(let e=1;e<t.length;e++)i.push(Jn(t[e]))}function Om(i,t,e=sS){if(t<=0||i.length<4)return i.map(Jn);let n=$n(i),r=yo(i).map(Jn),s=n?r.slice(0,-1):r,o=s.length;if(o<3)return i.map(Jn);let a=Math.max(1,Math.floor(e)),l=[];for(let h=0;h<o;h++){if(!n&&(h===0||h===o-1)){l.push([Jn(s[h])]);continue}let d=s[(h-1+o)%o],u=s[(h+1)%o];l.push(oS(d,s[h],u,t,a))}let c=l[0].map(Jn);for(let h=1;h<o;h++)Fm(c,l[h][0]),lS(c,l[h]);return n&&Fm(c,c[0]),c}var Lt=class i extends sc{_points3D=[];_visiblePointCount=null;_baseSubpathLengths;_transformSubpathLengths;constructor(){super(),this._isVMobject=!0,this.fillOpacity=.5,this._style.fillOpacity=.5,this._style.strokeOpacity=1}isEmpty(){return this.getLocalPoints().length>0?!1:this.children.every(t=>t.isEmpty())}get points(){return this._points3D.map(t=>({x:t[0],y:t[1]}))}setPoints(t){if(t.length===0)this._points3D=[];else if(Array.isArray(t[0])){let e=t;this._points3D=e.map(n=>[...n])}else{let e=t;this._points3D=e.map(n=>[n.x,n.y,0])}return this._visiblePointCount=null,this._geometryDirty=!0,this._markDirtyUpward(),this}setPoints3D(t){return this.setPoints(t)}getLocalPoints(){return this._points3D.map(t=>[...t])}_hasOwnPoints(){return this._points3D.length>0}hasOwnPoints(){return this._hasOwnPoints()}getPoints(){let t=this._worldMatrix(),e=new w;return this._points3D.map(n=>(e.set(n[0],n[1],n[2]).applyMatrix4(t),[e.x,e.y,e.z]))}getAllPoints(){let t=[],e=n=>{n instanceof i&&t.push(...n.getPoints());for(let r of n.children)e(r)};return e(this),t}familyMembersWithPoints(){return this.getFamily().filter(t=>t instanceof i&&t._hasOwnPoints())}_applyFunctionAboutPoint(t,e){let n=this.getPoints();if(n.length===0)return;let r=n.map(c=>[c[0]-e[0],c[1]-e[1],c[2]-e[2]]),s=t(r).map(c=>[c[0]+e[0],c[1]+e[1],c[2]+e[2]]),o=this._worldMatrix().clone().invert(),a=new w,l=s.map(c=>(a.set(c[0],c[1],c[2]).applyMatrix4(o),[a.x,a.y,a.z]));this.setPoints(l)}get numPoints(){return this._points3D.length}get visiblePointCount(){return this._visiblePointCount??this._points3D.length}set visiblePointCount(t){this._visiblePointCount=Math.max(0,Math.min(this._points3D.length,t)),this._geometryDirty=!0,this._markDirty()}getVisiblePoints(){let t=this.visiblePointCount;return this._points3D.slice(0,t).map(e=>({x:e[0],y:e[1]}))}getVisiblePoints3D(){let t=this.visiblePointCount;return this._points3D.slice(0,t).map(e=>[...e])}setVisiblePointCount(t){this._visiblePointCount=t,this._geometryDirty=!0,this._markDirty()}getVisiblePointCount(){return this._visiblePointCount}addPoints(...t){return this._points3D.push(...t.map(e=>[e.x,e.y,0])),this._geometryDirty=!0,this._markDirty(),this}setPointsAsCorners(t){if(t.length<2)return t.length===1?this.setPoints([t[0]]):this.setPoints([]);let e=[];for(let n=0;n<t.length-1;n++){let r=t[n],s=t[n+1];n===0&&e.push([r[0],r[1],r[2]||0]),e.push([r[0]+(s[0]-r[0])/3,r[1]+(s[1]-r[1])/3,(r[2]||0)+((s[2]||0)-(r[2]||0))/3]),e.push([r[0]+2*(s[0]-r[0])/3,r[1]+2*(s[1]-r[1])/3,(r[2]||0)+2*((s[2]||0)-(r[2]||0))/3]),e.push([s[0],s[1],s[2]||0])}return this.setPoints(e)}addPointsAsCorners(t){for(let e of t){if(this._points3D.length===0){this.setPointsAsCorners([e]);continue}let n=this._points3D[this._points3D.length-1],r=e[2]||0,s=n[2]||0,o=[n[0]+(e[0]-n[0])/3,n[1]+(e[1]-n[1])/3,s+(r-s)/3],a=[n[0]+2*(e[0]-n[0])/3,n[1]+2*(e[1]-n[1])/3,s+2*(r-s)/3],l=[e[0],e[1],r];this._points3D.push(o,a,l),this._geometryDirty=!0,this._markDirtyUpward()}return this}appendPoints(t){return this._points3D=xm(this._points3D,t),this._geometryDirty=!0,this._markDirtyUpward(),this}insertNCurves(t){return this.setPoints(this.insertNCurvesToPointList(t,this._points3D))}insertNCurvesToPointList(t,e){return bm(t,e)}clearPoints(){return this._points3D=[],this._visiblePointCount=null,this._geometryDirty=!0,this._markDirty(),this}normalizeTransform(t=this._ownMatrix()){if(this._points3D.length>0){let e=new w;for(let n of this._points3D)e.set(n[0],n[1],n[2]).applyMatrix4(t),n[0]=e.x,n[1]=e.y,n[2]=e.z;this._geometryDirty=!0}return this._flattenAsContainer(t),this._markDirtyUpward(),this}setBaseSubpathLengths(t){this._baseSubpathLengths=t?[...t]:void 0,this._markDirtyUpward()}getSubpathLengths(){return this._baseSubpathLengths?[...this._baseSubpathLengths]:void 0}setTransformSubpathLengths(t){t===void 0?this._transformSubpathLengths=void 0:this._transformSubpathLengths=[...t],this._markDirtyUpward()}getEffectiveSubpathLengths(){let t=this._transformSubpathLengths!==void 0?[...this._transformSubpathLengths]:this.getSubpathLengths?.();if(!(t===void 0||t.reduce((n,r)=>n+r,0)!==this._points3D.length))return t}getSubpathOrientationSigns(t){let e=t??this.getEffectiveSubpathLengths();if(!e||e.length===0)return;let n=[],r=0;for(let s of e){if(s<=0||r+s>this._points3D.length)throw new Error(`getSubpathOrientationSigns: invalid subpath at offset ${r} len ${s} (points=${this._points3D.length})`);let o=this._points3D.slice(r,r+s),a=Oi(o,3);n.push(a<0?-1:1),r+=s}if(r!==this._points3D.length)throw new Error(`getSubpathOrientationSigns: lengths sum (${r}) != points length (${this._points3D.length})`);return n}getSubpathOrientationSign(t){let e=this.getSubpathOrientationSigns();if(!e||t<0||t>=e.length)throw new RangeError(`getSubpathOrientationSign: index ${t} out of range [0, ${e?.length??0})`);return e[t]}interpolate(t,e){this._points3D.length!==t._points3D.length&&this.alignPoints(t);for(let n=0;n<this._points3D.length;n++)this._points3D[n]=mn(this._points3D[n],t._points3D[n],e);return this._opacity=Un(this._opacity,t._opacity,e),this.fillOpacity=Un(this.fillOpacity,t.fillOpacity,e),this.strokeWidth=Un(this.strokeWidth,t.strokeWidth,e),this._style.fillOpacity!==void 0&&t._style.fillOpacity!==void 0&&(this._style.fillOpacity=Un(this._style.fillOpacity,t._style.fillOpacity,e)),this._style.strokeOpacity!==void 0&&t._style.strokeOpacity!==void 0&&(this._style.strokeOpacity=Un(this._style.strokeOpacity,t._style.strokeOpacity,e)),this._style.strokeWidth!==void 0&&t._style.strokeWidth!==void 0&&(this._style.strokeWidth=Un(this._style.strokeWidth,t._style.strokeWidth,e)),this.position.lerp(t.position,e),this.scaleVector.lerp(t.scaleVector,e),this._geometryDirty=!0,this._markDirty(),this}alignPoints(t){let e=this._points3D.length,n=t._points3D.length,r=Math.max(e,n);if(e<r&&(this._points3D=this._interpolatePointList3D(this._points3D,r)),n<r&&(t._points3D=this._interpolatePointList3D(t._points3D,r)),this._points3D.length<4||!$n(this._points3D)||!$n(t._points3D))return;let s=Oi(this._points3D,3),o=Oi(t._points3D,3);s*o<0&&(t._points3D=i._reverseBezierPath(t._points3D)),t._points3D=i._bestRotation(this._points3D,t._points3D)}static _reverseBezierPath(t){return t.length<2?t.map(e=>[...e]):[...t].reverse().map(e=>[...e])}static _bestRotation(t,e){let n=e.length;if(n<4)return e;let r=e[0],s=e[n-1],o=Math.abs(r[0]-s[0])<1e-6&&Math.abs(r[1]-s[1])<1e-6,a=o?n-1:n,l=3,c=Math.floor(a/l);if(c<=1)return e;let h=1/0,d=0;for(let f=0;f<c;f++){let p=f*l,_=0;for(let g=0;g<a;g++){let m=t[g],M=e[(g+p)%a],S=m[0]-M[0],b=m[1]-M[1];_+=S*S+b*b}_<h&&(h=_,d=p)}if(d===0)return e;let u=[];for(let f=0;f<a;f++){let p=(f+d)%a;u.push([...e[p]])}return o&&u.push([...u[0]]),u}_interpolatePointList3D(t,e){return t.length===0?Array(e).fill(null).map(()=>[0,0,0]):oc(t,e)}_copyBaseAttributesInto(t,e){super._copyBaseAttributesInto(t,e),t._points3D=this._points3D.map(n=>[...n]),t._visiblePointCount=this._visiblePointCount,this._baseSubpathLengths!==void 0&&(t._baseSubpathLengths=[...this._baseSubpathLengths]),this._transformSubpathLengths!==void 0&&(t._transformSubpathLengths=[...this._transformSubpathLengths]),t._copyRenderingStyleFrom(this),t._geometryDirty=!0}copy(){let t=new i;return this._copyBaseAttributesInto(t),t}become(t){return t===this?this:(super.become(t),t instanceof i&&(this._points3D=t._points3D.map(e=>[...e]),this._visiblePointCount=t._visiblePointCount,this._baseSubpathLengths=t._baseSubpathLengths?[...t._baseSubpathLengths]:void 0,this._transformSubpathLengths=t._transformSubpathLengths?[...t._transformSubpathLengths]:void 0,this._copyRenderingStyleFrom(t),this._geometryDirty=!0,this._markDirtyUpward()),this)}getUnitVector(){let t=this._points3D;if(t.length<2)return[1,0,0];let e=t[0],n=t[t.length-1],r=n[0]-e[0],s=n[1]-e[1],o=n[2]-e[2],a=Math.sqrt(r*r+s*s+o*o);if(a<1e-10)return[1,0,0];let l=new w(r/a,s/a,o/a),c=new Gt().setFromEuler(this.rotation);return l.applyQuaternion(c),[l.x,l.y,l.z]}getBounds(){let t=new re,e=new re,n=new w,r=new w;for(let s of this.getAllPoints())t.expandByPoint(n.set(s[0],s[1],s[2]));for(let s of this.children)if(!(s instanceof i)){let o=s.getBounds();t.union(e.set(n.set(o.min.x,o.min.y,o.min.z),r.set(o.max.x,o.max.y,o.max.z)))}if(t.isEmpty())throw new Error(`VMobject.getBounds(): ${this.constructor.name} (${this.id}) has no points.`);return{min:{x:t.min.x,y:t.min.y,z:t.min.z},max:{x:t.max.x,y:t.max.y,z:t.max.z}}}getCenter(){let t=this.getAllPoints(),e=lc(t);return e?[(e.min.x+e.max.x)/2,(e.min.y+e.max.y)/2,(e.min.z+e.max.z)/2]:[this.position.x,this.position.y,this.position.z]}getCenterOfMass(){let t=this.getAllPoints();if(t.length===0)throw new Error("getCenterOfMass: VMobject has 0 points");let e=0,n=0,r=0;for(let o of t)e+=o[0],n+=o[1],r+=o[2];let s=t.length;return[e/s,n/s,r/s]}moveCenterOfMassTo(t){return this.shift([t[0]-this.getCenterOfMass()[0],t[1]-this.getCenterOfMass()[1],t[2]-this.getCenterOfMass()[2]]),this}_familyPointsCenter(){let t=1/0,e=-1/0,n=1/0,r=-1/0,s=1/0,o=-1/0,a=!1;for(let l of this.getFamily())if(ai(l))for(let c of l.getLocalPoints())a=!0,c[0]<t&&(t=c[0]),c[0]>e&&(e=c[0]),c[1]<n&&(n=c[1]),c[1]>r&&(r=c[1]),c[2]<s&&(s=c[2]),c[2]>o&&(o=c[2]);return a?[(t+e)/2,(n+r)/2,(s+o)/2]:null}centerPointsAroundPosition(){let t=this._familyPointsCenter();if(!t)return this;for(let e of this.getFamily())if(e instanceof i){for(let n of e._points3D)n[0]-=t[0],n[1]-=t[1],n[2]-=t[2];e._geometryDirty=!0,e._markDirty()}return this.position.x+=t[0],this.position.y+=t[1],this.position.z+=t[2],this._markDirtyUpward(),this}getPointFromProportion(t){return pm(this._points3D,t)}proportionFromPoint(t){return gm(this._points3D,t)}pointwiseBecomePartial(t,e,n){return this.setPoints(rc(t.getLocalPoints(),e,n)),this}getSubcurve(t,e){if(t>e&&$n(this._points3D)){let r=this.copy();r.pointwiseBecomePartial(this,t,1);let s=this.copy();s.pointwiseBecomePartial(this,0,e);let o=r.getLocalPoints(),a=s.getLocalPoints();return r.setPoints(o.concat(a.length>0?a.slice(1):[])),r}let n=this.copy();return n.pointwiseBecomePartial(this,t,e),n}makeSmooth(){for(let t of this.familyMembersWithPoints()){let e=yo(t.getLocalPoints());if(e.length<2)continue;let{h1:n,h2:r}=_m(e);t.setPoints(ym(e,n,r))}return this}makeJagged(){for(let t of this.familyMembersWithPoints()){let e=yo(t.getLocalPoints());e.length<2||t.setPointsAsCorners(e)}return this}roundCorners(t){if(t<=0)return this;for(let e of this.familyMembersWithPoints())e.setPoints(Om(e.getLocalPoints(),t));return this}setColorByGradient(...t){if(t.length===0)return this;if(t.length===1)return this.setColor(t[0]);let e=this.familyMembersWithPoints();if(e.length===0)return this;let n=Pm(t,e.length);return e.forEach((r,s)=>r.setColor(n[s])),this}dispose(){this._disposeRenderingResources(),super.dispose()}};var cc=class i extends Lt{_camera;_baseFrameWidth;_baseFrameHeight;_isPrimary;constructor(t,e=!0){if(super(),this._camera=t,this._isPrimary=e,this._baseFrameWidth=t.frameWidth,this._baseFrameHeight=t.frameHeight,this.opacity=0,this.fillOpacity=0,this.strokeWidth=0,this.setPoints3D([[0,0,0],[.33,0,0],[.66,0,0],[1,0,0],[1,.33,0],[1,.66,0],[1,1,0],[.66,1,0],[.33,1,0],[0,1,0],[0,.66,0],[0,.33,0],[0,0,0]]),e){let n=t.position;this.position.set(n.x,n.y,0)}}_syncToCamera(){this._camera.frameWidth=this._baseFrameWidth*this.scaleVector.x,this._camera.frameHeight=this._baseFrameHeight*this.scaleVector.y,this._camera.moveTo([this.position.x,this.position.y,this._camera.position.z])}_markDirty(){super._markDirty(),this._isPrimary&&this._syncToCamera()}getCenter(){return[this.position.x,this.position.y,this.position.z]}moveTo(t,e){if(Array.isArray(t))return this.position.set(t[0],t[1],t[2]??0),this._markDirty(),this;let n=t.getCenter();return this.position.set(n[0],n[1],0),this._markDirty(),this}autoZoom(t,e=.15){let n=Array.isArray(t)?t:[t];if(n.length===0)return this;let r=1/0,s=1/0,o=-1/0,a=-1/0;for(let u of n){if(u.isEmpty()){let[p,_]=u.getCenter();Number.isFinite(p)&&Number.isFinite(_)&&(r=Math.min(r,p),o=Math.max(o,p),s=Math.min(s,_),a=Math.max(a,_));continue}let f=u.getBounds();Number.isFinite(f.min.x)&&Number.isFinite(f.max.x)&&Number.isFinite(f.min.y)&&Number.isFinite(f.max.y)&&(r=Math.min(r,f.min.x),o=Math.max(o,f.max.x),s=Math.min(s,f.min.y),a=Math.max(a,f.max.y))}if(!Number.isFinite(r)||!Number.isFinite(o))return this;let l=(r+o)/2,c=(s+a)/2,h=o-r,d=a-s;if(this.position.set(l,c,0),h>1e-6||d>1e-6){let u=1+2*Math.max(0,e),f=h*u/Math.max(this._baseFrameWidth,1e-6),p=d*u/Math.max(this._baseFrameHeight,1e-6),_=Math.max(f,p,1e-4);this.scaleVector.set(_,_,1)}return this._markDirty(),this}copy(){let t=new i(this._camera,!1);this._copyBaseAttributesInto(t),t._baseFrameWidth=this._baseFrameWidth,t._baseFrameHeight=this._baseFrameHeight,t.scaleVector.copy(this.scaleVector),t.rotation.copy(this.rotation);let e=this.getLocalPoints();return e.length>0&&t.setPoints3D(e),t}};var WA=new w,jA=new w,XA=new w,qA=new w,YA=new Dt;var hc=class{_camera;_frameWidth;_frameHeight;_userFrameWidth;_userFrameHeight;_aspectMode;_frame=null;constructor(t={}){let{frameWidth:e=14,frameHeight:n=8,position:r=[0,0,10],aspectMode:s="fill"}=t;this._frameWidth=e,this._frameHeight=n,this._userFrameWidth=e,this._userFrameHeight=n,this._aspectMode=s;let o=e/2,a=n/2;this._camera=new $i(-o,o,a,-a,.1,1e3),this._camera.position.set(r[0],r[1],r[2]),this._camera.lookAt(r[0],r[1],0)}get frameWidth(){return this._frameWidth}set frameWidth(t){this._frameWidth=t,this._userFrameWidth=t,this._updateProjection()}get frameHeight(){return this._frameHeight}set frameHeight(t){this._frameHeight=t,this._userFrameHeight=t,this._updateProjection()}get aspectMode(){return this._aspectMode}set aspectMode(t){if(t===this._aspectMode)return;this._aspectMode=t;let e=this._frameWidth/this._frameHeight;this.setAspectRatio(e)}get position(){return this._camera.position}moveTo(t){this._camera.position.set(t[0],t[1],t[2]),this._camera.lookAt(t[0],t[1],0)}getCamera(){return this._camera}setAspectRatio(t){if(this._aspectMode==="contain"){let e=this._userFrameWidth/this._userFrameHeight;t>=e?(this._frameHeight=this._userFrameHeight,this._frameWidth=this._userFrameHeight*t):(this._frameWidth=this._userFrameWidth,this._frameHeight=this._userFrameWidth/t)}else this._frameWidth=this._frameHeight*t;this._updateProjection()}get frame(){return this._frame||(this._frame=new cc(this)),this._frame}updateFrame(t){this._frame&&this._frame.update(t)}_updateProjection(){let t=this._frameWidth/2,e=this._frameHeight/2;this._camera.left=-t,this._camera.right=t,this._camera.top=e,this._camera.bottom=-e,this._camera.updateProjectionMatrix()}};var Fu=i=>Math.max(0,Math.min(1,i));var uc=(i,t,e)=>{let n=1-3*e+3*t,r=3*e-6*t,s=3*t;return((n*i+r)*i+s)*i},cS=(i,t,e)=>{let n=1-3*e+3*t,r=3*e-6*t,s=3*t;return(3*n*i+2*r)*i+s},hS=(i,t,e)=>{let n=i;for(let a=0;a<8;a++){let l=cS(n,t,e);if(l<.001)break;let c=uc(n,t,e)-i;n-=c/l}let r=0,s=1;n=Fu(n);let o=uc(n,t,e);if(Math.abs(o-i)<=1e-7)return n;for(let a=0;a<32&&(o<i?r=n:s=n,n=(r+s)/2,o=uc(n,t,e),!(Math.abs(o-i)<=1e-7));a++);return n},Mo=(i,t,e,n)=>{let r=Fu(i),s=Fu(e),o=r===t&&s===n;return a=>{if(a<=0)return 0;if(a>=1)return 1;if(o)return a;let l=hS(a,r,s);return uc(l,t,n)}},uS=Mo(.25,.1,.25,1),dS=Mo(.42,0,1,1),fS=Mo(0,0,.58,1),pS=Mo(.42,0,.58,1);var Ou=i=>i,dc=i=>{let e=1/(1+Math.exp(5)),n=1/(1+Math.exp(-10*(i-.5)));return Math.max(0,Math.min(1,(n-e)/(1-2*e)))};var mS=(i,t=.4,e=.6)=>n=>n<t?i(0):n>e?i(1):i((n-t)/(e-t));var tR=mS(Ou,0,.8);var Nm=1.70158,eR=Nm*1.525,nR=Nm+1;var iR=2*Math.PI/3,rR=2*Math.PI/4.5;var ci=class{mobject;duration;rateFunc;_startTime=null;_isFinished=!1;_hasBegun=!1;remover=!1;_preAnimationState=null;constructor(t,e={}){if(typeof e!="object"||e===null)throw new TypeError("Animation: options must be an object");if(e.duration!==void 0&&typeof e.duration!="number")throw new TypeError("Animation: options.duration must be a number");if(e.rateFunc!==void 0&&typeof e.rateFunc!="function")throw new TypeError("Animation: options.rateFunc must be a function");this.mobject=t,this.duration=e.duration??1,this.rateFunc=e.rateFunc??dc}begin(){if(!this._preAnimationState)if(!(typeof this.mobject.copy=="function"))this._preAnimationState=this._captureMinimalState();else try{this._preAnimationState=this.mobject.copy()}catch(e){tn.warn("Animation.begin(): mobject.copy() failed, using minimal state snapshot. Backward seeking may not fully restore this mobject.",e),this._preAnimationState=this._captureMinimalState()}this._hasBegun=!0,this._isFinished=!1}_captureMinimalState(){let t=this.mobject,e=Object.create(null);return e.position=t.position.clone(),e.rotation=t.rotation.clone(),e.scaleVector=t.scaleVector.clone(),e.color=t.color,e.opacity=t.opacity,e.strokeWidth=t.strokeWidth,e.fillOpacity=t.fillOpacity,e}finish(){this._isFinished=!0}cleanUpFromScene(t){this.remover&&t.remove(this.mobject)}_linearAlpha=null;interpolateAt(t){this._linearAlpha=t;try{this.interpolate(this.rateFunc(t))}finally{this._linearAlpha=null}}getSubAlpha(t,e,n,r){if(r<=0||n<=1)return t;let s=(n-1)*r+1,o=t*s,a=e*r;return Math.max(0,Math.min(1,o-a))}getRatedSubAlpha(t,e,n,r){let s=this._linearAlpha;return s===null||r<=0||n<=1?this.getSubAlpha(t,e,n,r):this.rateFunc(this.getSubAlpha(s,e,n,r))}update(t,e){this._startTime===null&&(this._startTime=e),this._hasBegun||this.begin();let n=e-this._startTime,r=this.duration>0?Math.min(1,Math.max(0,n/this.duration)):1;this.interpolateAt(r),r>=1&&!this._isFinished&&this.finish()}isFinished(){return this._isFinished}reset(){if(this._preAnimationState){let t=this._preAnimationState;if(this.mobject.position.copy(t.position),this.mobject.rotation.copy(t.rotation),this.mobject.scaleVector.copy(t.scaleVector),this._restoreFamilyColors(t),this.mobject.opacity=t.opacity,this.mobject.strokeWidth=t.strokeWidth,this.mobject.fillOpacity=t.fillOpacity,this.mobject instanceof Lt&&t instanceof Lt)if(t.hasOwnPoints()){let e=t.getLocalPoints();e&&e.length>0&&(this.mobject.setPoints(e),this.mobject.setTransformSubpathLengths(void 0))}else this._restoreLeafGeometry(t);this.mobject._markDirty()}this._startTime=null,this._isFinished=!1,this._hasBegun=!1}_restoreLeafGeometry(t){let e=this.mobject.getFamily(),n=t.getFamily();if(e.length===n.length)for(let r=1;r<e.length;r++){let s=e[r],o=n[r];if(s.position.copy(o.position),s.rotation.copy(o.rotation),s.scaleVector.copy(o.scaleVector),s.opacity=o.opacity,s.strokeWidth=o.strokeWidth,s.fillOpacity=o.fillOpacity,s instanceof Lt&&o instanceof Lt&&o.hasOwnPoints()){let a=o.getLocalPoints();a.length>0&&s.setPoints(a),s.setTransformSubpathLengths(void 0)}s._markDirty()}}_restoreFamilyColors(t){if(typeof t.getFamily!="function"){this.mobject.color=t.color;return}let e=this.mobject.getFamily(),n=t.getFamily();if(e.length!==n.length){this.mobject._setColorState(t._getColorState());return}for(let r=0;r<e.length;r++)e[r]._setColorState(n[r]._getColorState())}get startTime(){return this._startTime}set startTime(t){this._startTime=t}};var Nu=class i extends en{normalizeTransform(t=this._ownMatrix()){return this._flattenAsContainer(t)}_createThreeObject(){return new fe}copy(){let t=new i;return this._copyBaseAttributesInto(t),t}};function gS(i,t){if(i.length===0)return 0;if(t===0)return Math.max(...i.map(e=>e.duration));if(t>=1)return i.reduce((e,n)=>e+n.duration,0);{let e=0,n=0;for(let r=0;r<i.length;r++){let s=n+i[r].duration;e=Math.max(e,s),r<i.length-1&&(n+=i[r].duration*t)}return e}}var fc=class extends ci{animations;lagRatio;_startTimes=[];_endTimes=[];constructor(t,e={}){let n=new Nu,r=e.lagRatio??0,s=gS(t,r);super(n,{duration:s,rateFunc:e.rateFunc??Ou}),this.animations=t,this.lagRatio=r}begin(){super.begin(),this._startTimes=[],this._endTimes=[];let t=0;for(let e=0;e<this.animations.length;e++){let n=this.animations[e];this._startTimes.push(t),this._endTimes.push(t+n.duration),n.begin(),this.lagRatio===0?t=0:this.lagRatio>=1?t+=n.duration:t+=n.duration*this.lagRatio}}interpolate(t){let e=t*this.duration;for(let n=0;n<this.animations.length;n++){let r=this.animations[n],s=this._startTimes[n],o=this._endTimes[n],a;if(e<s)a=0;else if(e>=o)a=1;else{let l=e-s,c=r.duration;a=c>0?l/c:1}r.interpolateAt(a)}}finish(){for(let t of this.animations)t.finish();super.finish()}isFinished(){return this._isFinished||this.animations.every(t=>t.isFinished())}reset(){super.reset();for(let t of this.animations)t.reset()}};var pc=class{_animations=[];_duration=0;_currentTime=0;_isPlaying=!1;_startedAnimations=new Set;add(t,e=">"){let n=this._resolvePosition(e),r=n+t.duration;return this._animations.push({animation:t,startTime:n,endTime:r}),this._duration=Math.max(this._duration,r),this}addParallel(t,e=">"){let n=this._resolvePosition(e);for(let r of t){let s=n+r.duration;this._animations.push({animation:r,startTime:n,endTime:s}),this._duration=Math.max(this._duration,s)}return this}_resolvePosition(t){if(typeof t=="number")return Math.max(0,t);let e=this._animations[this._animations.length-1],n=e?.endTime??0,r=e?.startTime??0;if(t===">")return n;if(t==="<")return r;let s=t.match(/^\+=(\d*\.?\d+)$/);if(s){let a=parseFloat(s[1]);return n+a}let o=t.match(/^-=(\d*\.?\d+)$/);if(o){let a=parseFloat(o[1]);return Math.max(0,n-a)}return tn.warn(`Invalid position parameter: "${t}", using ">" instead`),n}seek(t){let e=this._currentTime;if(this._currentTime=Math.max(0,Math.min(t,this._duration)),t<e)for(let n of this._animations)n.startTime>this._currentTime&&(n.animation.reset(),this._startedAnimations.delete(n.animation));return this._updateAnimationsAtTime(this._currentTime),this}update(t){this._isPlaying&&(this._currentTime+=t,this._currentTime>this._duration&&(this._currentTime=this._duration,this._isPlaying=!1),this._updateAnimationsAtTime(this._currentTime))}_updateAnimationsAtTime(t){for(let e of this._animations){let{animation:n,startTime:r,endTime:s}=e;t<r||(this._startedAnimations.has(n)||(n.startTime=r,this._startedAnimations.add(n)),(t<=s||!n.isFinished())&&n.update(0,t))}}play(){return this._isPlaying=!0,this}pause(){return this._isPlaying=!1,this}reset(){this._currentTime=0,this._isPlaying=!1,this._startedAnimations.clear();for(let t of this._animations)t.animation.reset();return this}isFinished(){return this._currentTime>=this._duration}isPlaying(){return this._isPlaying}getDuration(){return this._duration}getCurrentTime(){return this._currentTime}get length(){return this._animations.length}clear(){return this._animations=[],this._duration=0,this._currentTime=0,this._isPlaying=!1,this._startedAnimations.clear(),this}};function Um(i){let t={id:i.id,position:[i.position.x,i.position.y,i.position.z],rotation:[i.rotation.x,i.rotation.y,i.rotation.z,i.rotation.order],scale:[i.scaleVector.x,i.scaleVector.y,i.scaleVector.z],color:i.color,opacity:i.opacity,strokeWidth:i.strokeWidth,fillOpacity:i.fillOpacity,style:{...i.style},children:[]};i instanceof Lt&&(t.points2D=i.points.map(e=>({x:e.x,y:e.y})),t.points3D=i.getLocalPoints().map(e=>[...e]),t.visiblePointCount=i.getVisiblePointCount());for(let e of i.children)t.children.push(Um(e));return t}function Bm(i,t){i.position.set(t.position[0],t.position[1],t.position[2]),i.rotation.set(t.rotation[0],t.rotation[1],t.rotation[2],t.rotation[3]),i.scaleVector.set(t.scale[0],t.scale[1],t.scale[2]),i.color=t.color,i.setStrokeOpacity(t.opacity),i.strokeWidth=t.strokeWidth,i.fillOpacity=t.fillOpacity,i.setStyle(t.style),i instanceof Lt&&(t.points3D&&t.points3D.length>0?i.setPoints(t.points3D):t.points2D&&t.points2D.length>0&&i.setPoints(t.points2D),t.visiblePointCount!==void 0&&i.setVisiblePointCount(t.visiblePointCount));let e=Math.min(i.children.length,t.children.length);for(let n=0;n<e;n++)Bm(i.children[n],t.children[n]);i._markDirty()}var mc=class{maxDepth;_undoStack=[];_redoStack=[];_getMobjects;constructor(t,e=50){this._getMobjects=t,this.maxDepth=e}save(t){let e=this._captureSnapshot(t);return this._undoStack.push(e),this._undoStack.length>this.maxDepth&&this._undoStack.shift(),this._redoStack=[],e}undo(){if(this._undoStack.length===0)return!1;let t=this._captureSnapshot("(pre-undo)");this._redoStack.push(t);let e=this._undoStack.pop();return this._applySnapshot(e),!0}redo(){if(this._redoStack.length===0)return!1;let t=this._captureSnapshot("(pre-redo)");this._undoStack.push(t),this._undoStack.length>this.maxDepth&&this._undoStack.shift();let e=this._redoStack.pop();return this._applySnapshot(e),!0}getState(t){return this._captureSnapshot(t)}setState(t){this._applySnapshot(t)}clearHistory(){this._undoStack=[],this._redoStack=[]}get undoCount(){return this._undoStack.length}get redoCount(){return this._redoStack.length}get canUndo(){return this._undoStack.length>0}get canRedo(){return this._redoStack.length>0}get undoStack(){return this._undoStack}get redoStack(){return this._redoStack}_captureSnapshot(t){let e=this._getMobjects();return{label:t,timestamp:Date.now(),mobjects:e.map(n=>Um(n))}}_applySnapshot(t){let e=this._getMobjects(),n=Math.min(e.length,t.mobjects.length);for(let r=0;r<n;r++)Bm(e[r],t.mobjects[r])}};var gc=class i extends Lt{isEmpty(){return this.children.length===0||this.children.every(t=>t.isEmpty())}getCenter(){if(this.isEmpty())throw new Error("VGroup.getCenter: cannot compute center of an empty group (no geometry)");return super.getCenter()}constructor(...t){super(),this.fillOpacity=0,this._style.fillOpacity=0;for(let e of t)this.add(e);this.isEmpty()||this.normalizeTransform()}addVMobjects(...t){for(let e of t)if(Array.isArray(e))for(let n of e)this._addSingleVMobject(n);else this._addSingleVMobject(e);return this}add(...t){for(let e of t)e instanceof Lt?this._addSingleVMobject(e):super.add(e);return this}_addSingleVMobject(t){if(t.parent&&t.parent.remove(t),t.parent=this,this.children.push(t),this._threeObject){let e=t.getThreeObject();this._threeObject.children.includes(e)||this._threeObject.add(e)}this._markDirty()}removeVMobjects(...t){for(let e of t){let n=this.children.indexOf(e);n!==-1&&(this.children.splice(n,1),e.parent=null,this._threeObject&&e._threeObject&&this._threeObject.remove(e._threeObject))}return this._markDirty(),this}remove(...t){for(let e of t){let n=this.children.indexOf(e);n!==-1&&(this.children.splice(n,1),e.parent=null,this._threeObject&&e._threeObject&&this._threeObject.remove(e._threeObject))}return this._markDirty(),this}setColor(t){super.setColor(t);for(let e of this.children)e.setColor(t);return this}setStrokeOpacity(t){super.setStrokeOpacity(t);for(let e of this.children)e.setStrokeOpacity(t);return this}setStrokeWidth(t){super.setStrokeWidth(t);for(let e of this.children)e.setStrokeWidth(t);return this}setFillOpacity(t){super.setFillOpacity(t);for(let e of this.children)e instanceof Lt&&e.setFillOpacity(t);return this}setFill(t,e){for(let n of this.children)n instanceof Lt&&(t!==void 0&&n.setColor(t),e!==void 0&&n.setFillOpacity(e));return this}setStroke(t,e,n){for(let r of this.children)r instanceof Lt&&(t!==void 0&&r.setColor(t),e!==void 0&&r.setStrokeWidth(e),n!==void 0&&r.setStrokeOpacity(n));return this}arrange(t=ts,e=.25,n=!0){if(this.children.length===0)return this;let r=n?this.getCenter():null,s=this.children[0];for(let o=1;o<this.children.length;o++){let a=this.children[o];a.nextTo(s,t,e),s=a}return r&&this._recenterChildrenTo(r),this._markDirty(),this}_recenterChildrenTo(t){let e=this.getCenter(),n=[t[0]-e[0],t[1]-e[1],t[2]-e[2]];if(n[0]===0&&n[1]===0&&n[2]===0)return;let r=this._worldMatrix().clone().invert(),s=new w(...t).applyMatrix4(r),o=new w(...e).applyMatrix4(r),a=[s.x-o.x,s.y-o.y,s.z-o.z];for(let l of this.children)l.shift(a)}arrangeInGrid(t,e,n=.25,r=.25){let s=this.children.length;if(s===0)return this;t===void 0&&e===void 0?(e=Math.ceil(Math.sqrt(s)),t=Math.ceil(s/e)):t===void 0?t=Math.ceil(s/e):e===void 0&&(e=Math.ceil(s/t));let o=this.getCenter(),a=0,l=0;for(let d of this.children){let u=d.getThreeObject(),f=new re().setFromObject(u),p=new w;f.getSize(p),a=Math.max(a,p.x||1),l=Math.max(l,p.y||1)}let c=a+n,h=l+r;for(let d=0;d<s;d++){let u=Math.floor(d/e),f=d%e,p=this.children[d],_=f*c,g=-u*h;p.moveTo([_,g,p.position.z])}return this._recenterChildrenTo(o),this._markDirty(),this}getCombinedPoints(){let t=[];for(let e of this.children)e instanceof Lt&&t.push(...e.getLocalPoints());return t}_syncMaterialToThree(){}_createThreeObject(){let t=new fe;for(let e of this.children)t.add(e.getThreeObject());return t}copy(){let t=new i;return this._copyBaseAttributesInto(t),t}get length(){return this.children.length}getChildrenAs(){return this.children}get _vchildren(){return this.getChildrenAs()}get(t){return this._vchildren[t]}[Symbol.iterator](){return this._vchildren[Symbol.iterator]()}forEach(t){return this._vchildren.forEach(t),this}map(t){return this._vchildren.map(t)}filter(t){let e=this._vchildren.filter(t);return new i(...e.map(n=>n.copy()))}get points(){let t=[];for(let e of this.children)e instanceof Lt&&t.push(...e.points);return t}getLocalPoints(){return this.getCombinedPoints()}getAllPoints(){let t=[],e=n=>{n instanceof Lt&&!(n instanceof i)&&t.push(...n.getPoints());for(let r of n.children)e(r)};for(let n of this.children)e(n);return t}setPoints(t){let e=t.length===0?[]:Array.isArray(t[0])?t.map(a=>[a[0],a[1],a[2]??0]):t.map(a=>[a.x,a.y,0]),n=this.children.filter(a=>a instanceof Lt),r=n.map(a=>a.getLocalPoints().length),s=r.reduce((a,l)=>a+l,0);if(e.length!==s)throw new Error(`VGroup.setPoints: expected ${s} points (sum of children's point counts), got ${e.length}. A VGroup holds no points of its own; the array must partition across its children.`);let o=0;for(let a=0;a<n.length;a++)n[a].setPoints(e.slice(o,o+r[a])),o+=r[a];return this._markDirtyUpward(),this}};var Sn=class i extends en{normalizeTransform(t=this._ownMatrix()){return this._flattenAsContainer(t)}constructor(...t){super();for(let e of t)this.add(e);this.isEmpty()||this.normalizeTransform()}add(t){if(t.parent&&t.parent.remove(t),t.parent=this,this.children.push(t),this._threeObject){let e=t.getThreeObject();this._threeObject.children.includes(e)||this._threeObject.add(e)}return this}remove(t){let e=this.children.indexOf(t);return e!==-1&&(this.children.splice(e,1),t.parent=null,this._threeObject&&t._threeObject&&this._threeObject.remove(t._threeObject)),this}clear(){for(;this.children.length>0;)this.remove(this.children[0]);return this}isEmpty(){return this.children.length===0||this.children.every(t=>t.isEmpty())}getCenter(){if(this.isEmpty())throw new Error("Group.getCenter: cannot compute center of an empty group (no geometry)");let t=new re,e=new re,n=new w,r=new w;for(let s of this.children){if(s.isEmpty())continue;let o=s.getBounds();e.set(n.set(o.min.x,o.min.y,o.min.z),r.set(o.max.x,o.max.y,o.max.z)),t.union(e)}if(t.isEmpty())throw new Error("Group.getCenter: cannot compute center of an empty group (no geometry)");return t.getCenter(n),[n.x,n.y,n.z]}setColor(t){super.setColor(t);for(let e of this.children)e.setColor(t);return this}setStrokeOpacity(t){super.setStrokeOpacity(t);for(let e of this.children)e.setStrokeOpacity(t);return this}setStrokeWidth(t){super.setStrokeWidth(t);for(let e of this.children)e.setStrokeWidth(t);return this}setFillOpacity(t){super.setFillOpacity(t);for(let e of this.children)e.setFillOpacity(t);return this}_createThreeObject(){let t=new fe;for(let e of this.children)t.add(e.getThreeObject());return t}getDisplayMeshLength(){return this.children.reduce((t,e)=>t+e.getDisplayMeshLength(),0)}getDisplayMeshes(){return this.children.flatMap(t=>t.getDisplayMeshes())}copy(){let t=new i;return this._copyBaseAttributesInto(t),t}get length(){return this.children.length}get(t){return this.children[t]}[Symbol.iterator](){return this.children[Symbol.iterator]()}forEach(t){return this.children.forEach(t),this}map(t){return this.children.map(t)}filter(t){let e=this.children.filter(t);return new i(...e.map(n=>n.copy()))}};var _S=2*Math.PI,IR=_S/360;var km=.08;var LR=1/960;var Hm=4;var Hi=class i extends en{_points=[];_pointSize=10;_roundPoints=!0;_geometry=null;_material=null;constructor(t={}){super();let{points:e=[],color:n=gn,opacity:r=1,pointSize:s=10,roundPoints:o=!0}=t;this.color=n,this._opacity=r,this._pointSize=s,this._roundPoints=o;for(let a of e)this.addPoint(a)}addPoint(t){return this._points.push({position:[...t.position],color:t.color??this.color,opacity:t.opacity??this._opacity}),this._markDirty(),this}addPoints(t){for(let e of t)this.addPoint(e);return this}removePoint(t){return t>=0&&t<this._points.length&&(this._points.splice(t,1),this._markDirty()),this}clearPoints(){return this._points=[],this._markDirty(),this}getPoints(){let t=this._worldMatrix(),e=new w;return this._points.map(n=>(e.set(n.position[0],n.position[1],n.position[2]).applyMatrix4(t),[e.x,e.y,e.z]))}getPointsData(){let t=this._worldMatrix(),e=new w;return this._points.map(n=>(e.set(n.position[0],n.position[1],n.position[2]).applyMatrix4(t),{position:[e.x,e.y,e.z],color:n.color,opacity:n.opacity}))}_applyFunctionAboutPoint(t,e){let n=this.getPoints();if(n.length===0)return;let r=n.map(l=>[l[0]-e[0],l[1]-e[1],l[2]-e[2]]),s=t(r).map(l=>[l[0]+e[0],l[1]+e[1],l[2]+e[2]]),o=this._worldMatrix().clone().invert(),a=new w;s.forEach((l,c)=>{a.set(l[0],l[1],l[2]).applyMatrix4(o),this._points[c].position=[a.x,a.y,a.z]}),this._markDirty()}getLocalPoints(){return this._points.map(t=>({position:[...t.position],color:t.color,opacity:t.opacity}))}get numPoints(){return this._points.length}setPointSize(t){return this._pointSize=Math.max(1,t),this._markDirty(),this}getPointSize(){return this._pointSize}setColor(t){super.setColor(t);for(let e of this._points)e.color=t;return this}setStrokeOpacity(t){super.setStrokeOpacity(t);for(let e of this._points)e.opacity=t;return this}getCenter(){let t=this.getPoints(),e=lc(t);return e?[(e.min.x+e.max.x)/2,(e.min.y+e.max.y)/2,(e.min.z+e.max.z)/2]:this._localToWorld([0,0,0])}getLocalCenter(){if(this._points.length===0)return[this.position.x,this.position.y,this.position.z];let t=new Dt,e=new Gt().setFromEuler(this.rotation);t.compose(this.position,e,this.scaleVector);let n=new w,r=0,s=0,o=0;for(let l of this._points)n.set(l.position[0],l.position[1],l.position[2]).applyMatrix4(t),r+=n.x,s+=n.y,o+=n.z;let a=this._points.length;return[r/a,s/a,o/a]}getCenterOfMass(){let t=this.getPoints();if(t.length===0)throw new Error("getCenterOfMass: PMobject has 0 points");let e=0,n=0,r=0;for(let o of t)e+=o[0],n+=o[1],r+=o[2];let s=t.length;return[e/s,n/s,r/s]}moveCenterOfMassTo(t){return this.shift([t[0]-this.getCenterOfMass()[0],t[1]-this.getCenterOfMass()[1],t[2]-this.getCenterOfMass()[2]]),this}normalizeTransform(t=this._ownMatrix()){if(this._points.length>0){let e=new w;for(let n of this._points)e.set(n.position[0],n.position[1],n.position[2]).applyMatrix4(t),n.position[0]=e.x,n.position[1]=e.y,n.position[2]=e.z}return this._flattenAsContainer(t)}_createThreeObject(){return this._updateGeometry(),this._updateMaterial(),new Br(this._geometry,this._material)}_updateGeometry(){let t=[],e=[],n=[],r=new it;for(let s of this._points)t.push(s.position[0],s.position[1],s.position[2]),r.set(s.color??this.color),e.push(r.r,r.g,r.b),n.push(s.opacity??1);this._geometry||(this._geometry=new ae),this._geometry.setAttribute("position",new pe(t,3)),this._geometry.setAttribute("color",new pe(e,3)),this._geometry.setAttribute("pointAlpha",new pe(n,1))}_updateMaterial(){if(!this._material)this._material=new xe({uniforms:{uSize:{value:this._pointSize},uOpacity:{value:this._opacity},uRound:{value:this._roundPoints}},vertexShader:`
          attribute vec3 color;
          attribute float pointAlpha;
          uniform float uSize;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            vColor = color;
            vAlpha = pointAlpha;
            gl_PointSize = uSize;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,fragmentShader:`
          uniform float uOpacity;
          uniform bool uRound;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            if (uRound) {
              vec2 coord = gl_PointCoord - 0.5;
              if (dot(coord, coord) > 0.25) discard;
            }
            gl_FragColor = vec4(vColor, vAlpha * uOpacity);
          }
        `,transparent:!0});else{let t=this._material;t.uniforms.uSize.value=this._pointSize,t.uniforms.uOpacity.value=this._opacity,t.uniforms.uRound.value=this._roundPoints}}_syncMaterialToThree(){this._updateGeometry(),this._updateMaterial(),this._threeObject instanceof Br&&(this._threeObject.geometry=this._geometry,this._threeObject.material=this._material)}copy(){let t=new i({points:this.getLocalPoints(),color:this.color,opacity:this._opacity,pointSize:this._pointSize,roundPoints:this._roundPoints});return this._copyBaseAttributesInto(t,{copyChildren:!1}),t}dispose(){super.dispose(),this._geometry?.dispose(),this._material?.dispose()}};var hi=class extends en{normalizeTransform(t=this._ownMatrix()){return this._flattenAsMesh(t)}_handoffTextureMap(t,e,n){t.map=e,t.needsUpdate=!0,n&&n!==e&&n.dispose()}};var So=class i extends hi{_source;_pixelData;_width;_height;_scaleToFit;_centerPoint;_filters;_doubleSided;_texture=null;_imageLoaded=!1;_naturalWidth=1;_naturalHeight=1;_mesh=null;_loadPromise;_loadResolve=null;_loadReject=null;constructor(t){super();let{source:e="",pixelData:n,width:r,height:s,scaleToFit:o=!0,center:a=[0,0,0],opacity:l=1,filters:c={},doubleSided:h=!1}=t;this._source=e,this._pixelData=n,this._width=r,this._height=s,this._scaleToFit=o,this._centerPoint=[...a],this._filters={grayscale:c.grayscale??!1,invert:c.invert??!1,brightness:c.brightness??1,contrast:c.contrast??1},this._doubleSided=h,this._opacity=l,n&&r===void 0&&s===void 0&&(this._height=2),this.position.set(a[0],a[1],a[2]),this._loadPromise=new Promise((d,u)=>{this._loadResolve=d,this._loadReject=u}),n?this._loadFromPixelData(n):this._loadTexture()}_loadFromPixelData(t){let e=t.length,n=t[0]?.length??0,r=document.createElement("canvas");r.width=n,r.height=e;let s=r.getContext("2d"),o=s.createImageData(n,e),a=o.data;for(let u=0;u<e;u++){let f=t[u];for(let p=0;p<n;p++){let _=Math.max(0,Math.min(255,Math.round(f[p]??0))),g=(u*n+p)*4;a[g]=_,a[g+1]=_,a[g+2]=_,a[g+3]=255}}s.putImageData(o,0,0);let l=128,c=document.createElement("canvas");c.width=n*l,c.height=e*l;let h=c.getContext("2d");h.imageSmoothingEnabled=!0,h.imageSmoothingQuality="high",h.drawImage(r,0,0,c.width,c.height);let d=new Ei(c);d.colorSpace=we,d.magFilter=ye,d.minFilter=yn,d.generateMipmaps=!0,this._texture=d,this._naturalWidth=n,this._naturalHeight=e,this._imageLoaded=!0,this._applyFilters(),this._updateGeometry(),this._markDirty(),this._loadResolve&&(this._loadResolve(),this._loadResolve=null)}_loadTexture(){new Vs().load(this._source,e=>{this._texture=e,this._naturalWidth=e.image.width,this._naturalHeight=e.image.height,this._imageLoaded=!0,this._applyFilters(),this._updateGeometry(),this._markDirty(),this._loadResolve&&(this._loadResolve(),this._loadResolve=null)},void 0,e=>{this._loadReject&&(this._loadReject(new Error(`Failed to load image: ${e}`)),this._loadReject=null,this._loadResolve=null)})}async waitForLoad(){return this._loadPromise}isLoaded(){return this._imageLoaded}_calculateDimensions(){let t=this._naturalWidth/this._naturalHeight;if(this._width!==void 0&&this._height!==void 0)if(this._scaleToFit){let e=this._width/this._height;return t>e?{width:this._width,height:this._width/t}:{width:this._height*t,height:this._height}}else return{width:this._width,height:this._height};else return this._width!==void 0?{width:this._width,height:this._width/t}:this._height!==void 0?{width:this._height*t,height:this._height}:{width:this._naturalWidth*.01,height:this._naturalHeight*.01}}_applyFilters(){if(!this._texture||!this._texture.image)return;let{grayscale:t,invert:e,brightness:n,contrast:r}=this._filters;if(!t&&!e&&n===1&&r===1)return;let s=this._texture.image,o=document.createElement("canvas");o.width=s.width,o.height=s.height;let a=o.getContext("2d");if(!a)return;a.drawImage(s,0,0);let l=a.getImageData(0,0,o.width,o.height),c=l.data;for(let d=0;d<c.length;d+=4){let u=c[d],f=c[d+1],p=c[d+2];n!==1&&(u*=n,f*=n,p*=n),r!==1&&(u=((u/255-.5)*r+.5)*255,f=((f/255-.5)*r+.5)*255,p=((p/255-.5)*r+.5)*255),t&&(u=f=p=.299*u+.587*f+.114*p),e&&(u=255-u,f=255-f,p=255-p),c[d]=Math.max(0,Math.min(255,u)),c[d+1]=Math.max(0,Math.min(255,f)),c[d+2]=Math.max(0,Math.min(255,p))}a.putImageData(l,0,0);let h=new Ei(o);h.colorSpace=we,this._texture&&this._texture.dispose(),this._texture=h}_createThreeObject(){let t=this._calculateDimensions(),e=new ln(1,1),n=new ke({map:this._texture,transparent:!0,opacity:this._opacity,side:this._doubleSided?Se:Ln,forceSinglePass:!0}),r=new Wt(e,n);r.scale.set(t.width,t.height,1),r.frustumCulled=!1,this._mesh=r;let s=new fe;return s.add(r),s}getDisplayMeshLength(){return 1}getDisplayMeshes(){if(!(this.getThreeObject()instanceof fe))throw new Error("ImageMobject.getThreeObject() must return a THREE.Group");if(!this._mesh)throw new Error("ImageMobject.getDisplayMeshes requires _mesh");return[this._mesh]}applyTextureFrom(t){if(!(t instanceof i))throw new Error("ImageMobject.applyTextureFrom requires ImageMobject");let e=this._mesh,n=t.getDisplayMeshes()[0];if(!e)throw new Error("ImageMobject.applyTextureFrom requires mesh");if(!n)throw new Error("ImageMobject.applyTextureFrom requires source mesh");let r=e.material,s=n.material;if(!(r instanceof ke))throw new Error("ImageMobject.applyTextureFrom requires MeshBasicMaterial");if(!(s instanceof ke))throw new Error("ImageMobject.applyTextureFrom requires source MeshBasicMaterial");let o=s.map,a=this._texture;this._handoffTextureMap(r,o,a),this._texture=o}applyVisualSize(t,e){this._width=t,this._height=e,this._scaleToFit=!1,this._updateGeometry()}applyContentFrom(t){if(!(t instanceof i))throw new Error("ImageMobject.applyContentFrom requires ImageMobject");this._source=t._source,this._pixelData=t._pixelData}_updateGeometry(){let t=this._mesh;if(!t)return;let e=this._calculateDimensions();t.scale.set(e.width,e.height,1);let n=t.material;n&&this._texture&&(n.map=this._texture,n.needsUpdate=!0),this._markDirty()}_syncMaterialToThree(){let t=this._mesh;if(t){let e=t.material;e&&(e.opacity=this._opacity,e.transparent=this._opacity<1,e.side=this._doubleSided?Se:Ln,this._texture&&(e.map=this._texture),e.needsUpdate=!0)}}getSource(){return this._source}setSource(t){return this._source=t,this._imageLoaded=!1,this._loadPromise=new Promise((e,n)=>{this._loadResolve=e,this._loadReject=n}),this._loadTexture(),this}getWidth(){return this._calculateDimensions().width}setWidth(t){return this._width=t,this._height=void 0,this._updateGeometry(),this}getHeight(){return this._calculateDimensions().height}setHeight(t){return this._height=t,this._width=void 0,this._updateGeometry(),this}setSize(t,e,n=!0){return this._width=t,this._height=e,this._scaleToFit=n,this._updateGeometry(),this}scaleToFitBox(t,e){return this._width=t,this._height=e,this._scaleToFit=!0,this._updateGeometry(),this}getFilters(){return{...this._filters}}setFilters(t){return this._filters={...this._filters,...t},this._imageLoaded&&this._loadTexture(),this}setGrayscale(t){return this.setFilters({grayscale:t})}setInvert(t){return this.setFilters({invert:t})}setBrightness(t){return this.setFilters({brightness:t})}setContrast(t){return this.setFilters({contrast:t})}isDoubleSided(){return this._doubleSided}setDoubleSided(t){return this._doubleSided=t,this._markDirty(),this}getNaturalSize(){return{width:this._naturalWidth,height:this._naturalHeight}}getAspectRatio(){return this._naturalWidth/this._naturalHeight}getBoundingBox(){let t=this._calculateDimensions();return{width:t.width*this.scaleVector.x,height:t.height*this.scaleVector.y,depth:.01}}copy(){let t=new i({source:this._source||void 0,pixelData:this._pixelData,width:this._width,height:this._height,scaleToFit:this._scaleToFit,center:this._centerPoint,opacity:this._opacity,filters:{...this._filters},doubleSided:this._doubleSided});return t._imageLoaded=this._imageLoaded,t._naturalWidth=this._naturalWidth,t._naturalHeight=this._naturalHeight,this._texture&&(t._texture=this._texture.clone(),t._markDirty()),this._copyBaseAttributesInto(t,{copyChildren:!1}),t}dispose(){super.dispose(),this._texture&&(this._texture.dispose(),this._texture=null)}};var Uu=.6666666666666666;var zm=new WeakMap,xS=2,bS=8;function ui(){let i=typeof window<"u"&&typeof window.devicePixelRatio=="number"?window.devicePixelRatio:1,t=Math.min(Math.max(i,1),2);return xS*t}function yS(i){i.colorSpace=we,i.minFilter=yn,i.magFilter=ye,i.generateMipmaps=!0,i.anisotropy=bS}function Bu(i){let t=new Ei(i);return yS(t),t.needsUpdate=!0,zm.set(t,{width:i.width,height:i.height}),t}function Vm(i,t,e){if(!i||!t||!e)return null;let n=zm.get(e);if(n&&t.width===n.width&&t.height===n.height)return null;let r=i.material;if(!(r instanceof ke))return null;let s=Bu(t);return r.map=s,r.needsUpdate=!0,e.dispose(),s}function Gm(i){return Object.keys(i.t2c??{}).length>0||Object.keys(i.t2w??{}).length>0||Object.keys(i.t2s??{}).length>0}function ku(i,t,e){if(e)for(let[n,r]of Object.entries(e)){if(!n)continue;let s=0;for(;;){let o=t.indexOf(n,s);if(o<0)break;for(let a=o;a<o+n.length;a++)i[a]=r;s=o+n.length}}}function vS(i,t){if(i.length===0)return[];let e=new Array(i.length).fill(null),n=new Array(i.length).fill(null),r=new Array(i.length).fill(null);ku(e,i,t.t2c),ku(n,i,t.t2w),ku(r,i,t.t2s);let s=(l,c)=>e[l]===e[c]&&n[l]===n[c]&&r[l]===r[c],o=[],a=0;for(let l=1;l<=i.length;l++)(l===i.length||!s(l,a))&&(o.push({text:i.slice(a,l),color:e[a],fontWeight:n[a],fontStyle:r[a]}),a=l);return o}function Wm(i,t){return i.split(`
`).map(e=>vS(e,t))}function jm(i,t){let e=i.fontStyle||t.fontStyle||"normal",n=i.fontWeight??t.fontWeight,r=typeof n=="number"?n.toString():n||"normal";return`${e} ${r} ${t.sizePt}pt ${t.fontFamily}`}function MS(i){if(i.length===0)return[];if(i.length===1)return[{offset:0,color:i[0]}];let t=i.length-1;return i.map((e,n)=>({offset:n/t,color:e}))}function Hu(i){return!!i&&i.length>=2}function SS(i,t,e,n){let r=MS(t);if(r.length===0||typeof i.createLinearGradient!="function")return null;let s=i.createLinearGradient(e,0,n,0);for(let o of r)s.addColorStop(o.offset,o.color);return s}var ES=4/3;function Xm(i){let t=ui(),e=i.fontSize*t;return{scaledFontSize:e,scaledLineHeight:e*i.lineHeight,padding:e*.2,base:{fontStyle:i.fontStyle==="italic"?"italic":"normal",fontWeight:i.fontWeight,sizePt:Math.round(e),fontFamily:i.fontFamily}}}function qm(i,t,e){let n=0;for(let r of t)i.font=jm(r,e),n+=i.measureText(r.text).width;return n}function zu(i,t,e){let{scaledLineHeight:n,padding:r,base:s}=Xm(e),o=0;for(let d of t)o=Math.max(o,qm(i,d,s));let a=t.length*n,l=Math.ceil(o+r*2),c=Math.ceil(a+r*2);return{lines:t.map(d=>d.map(u=>u.text).join("")),width:l,height:c}}function Ym(i,t,e,n,r){let s=ui(),{scaledLineHeight:o,padding:a,base:l}=Xm(n),{width:c,height:h}=zu(t,e,n);i.width=c||1,i.height=h||1,t.clearRect(0,0,i.width,i.height),t.textBaseline="top",t.textAlign="left";let d=Hu(n.gradient)?SS(t,n.gradient,a,c-a):null;for(let _=0;_<e.length;_++){let g=e[_],m=a+_*o,M=qm(t,g,l),S;switch(n.textAlign){case"right":S=c-a-M;break;case"center":S=(c-M)/2;break;case"left":default:S=a;break}for(let b of g){t.font=jm(b,l);let E=b.color?b.color:d??n.color,T=t.measureText(b.text).width;n.strokeWidth>0&&(t.strokeStyle=E,t.lineWidth=n.strokeWidth*s,t.strokeText(b.text,S,m)),t.fillStyle=E,t.globalAlpha=n.fillOpacity,t.fillText(b.text,S,m),S+=T}}let u=1/ES*(1/r.defaultFontSizePt)*r.defaultFontSizeInWorld,f=c/s*u,p=h/s*u;return{width:f,height:p}}var TS=4/3,Eo=class i extends hi{_text;_fontSize;_fontFamily;_fontWeight;_fontStyle;_canvasDirty=!0;_lineHeight;_letterSpacing;_textAlign;_fontUrl;_styleMaps={};_gradient=null;_canvas=null;_ctx=null;_texture=null;_mesh=null;_glyphMask=null;_glyphRects=null;_worldWidth=0;_worldHeight=0;constructor(t){super();let{text:e,fontSize:n=48,fontFamily:r="CMU Serif, Georgia, Times New Roman, serif",fontWeight:s="normal",fontStyle:o="normal",color:a=rs().fillColor,fillOpacity:l=1,strokeWidth:c=0,lineHeight:h=1.2,letterSpacing:d=0,textAlign:u="center",fontUrl:f,t2c:p,t2w:_,t2s:g,gradient:m}=t;this._text=e,this._styleMaps={t2c:p,t2w:_,t2s:g},this._gradient=m??null,this._fontSize=n,this._fontFamily=r,this._fontWeight=s,this._fontStyle=o,this._lineHeight=h,this._letterSpacing=d,this._textAlign=u,this._fontUrl=f,this.color=a,this.fillOpacity=l,this.strokeWidth=c,this._initCanvas(),this._renderToCanvas()}_initCanvas(){if(!(typeof document>"u")&&(this._canvas=document.createElement("canvas"),this._ctx=this._canvas.getContext("2d"),!this._ctx))throw new Error("Failed to get 2D context for text rendering")}getText(){return this._text}setText(t){return this._text=t,this._canvasDirty=!0,this._renderToCanvas(),this._updateMesh(),this._markDirty(),this}getStyledTextLines(){return Wm(this._text,this._styleMaps)}getGradient(){return this._gradient?[...this._gradient]:null}_usesStyledPath(){return Gm(this._styleMaps)||Hu(this._gradient)}getFontSize(){return this._fontSize}setFontSize(t){return this._fontSize=t,this._canvasDirty=!0,this._renderToCanvas(),this._updateMesh(),this._markDirty(),this}setColor(t){return this.color!==t&&(this.color=t,this._canvasDirty=!0,this._renderToCanvas(),this._updateMesh(),this._markDirty()),this}getFontFamily(){return this._fontFamily}setFontFamily(t){return this._fontFamily=t,this._canvasDirty=!0,this._renderToCanvas(),this._updateMesh(),this._markDirty(),this}getWidth(){return this._worldWidth}getHeight(){return this._worldHeight}_buildFontString(){let t=ui(),e=this._fontStyle==="italic"?"italic":"normal",n=typeof this._fontWeight=="number"?this._fontWeight.toString():this._fontWeight,r=Math.round(this._fontSize*t);return`${e} ${n} ${r}pt ${this._fontFamily}`}_measureText(){if(!this._ctx)return{lines:[],width:0,height:0};if(this._usesStyledPath())return this._measureStyledText();let t=ui();this._ctx.font=this._buildFontString();let e=this._text.split(`
`),n=this._fontSize*t,r=n*this._lineHeight,s=0;for(let h of e){let u=this._ctx.measureText(h).width+(h.length-1)*this._letterSpacing*t;s=Math.max(s,u)}let o=e.length*r,a=n*.2,l=Math.ceil(s+a*2),c=Math.ceil(o+a*2);return{lines:e,width:l,height:c}}_renderToCanvas(){if(!this._canvas||!this._ctx)return;if(this._usesStyledPath()){this._renderStyledToCanvas();return}let t=ui(),{lines:e,width:n,height:r}=this._measureText();this._canvas.width=n||1,this._canvas.height=r||1,this._ctx.clearRect(0,0,this._canvas.width,this._canvas.height),this._ctx.font=this._buildFontString(),this._ctx.textBaseline="top",this._ctx.textAlign=this._textAlign;let s=this._fontSize*t,o=s*this._lineHeight,a=s*.2,l;switch(this._textAlign){case"left":l=a;break;case"right":l=n-a;break;case"center":default:l=n/2;break}for(let h=0;h<e.length;h++){let d=e[h],u=a+h*o;this._letterSpacing>0?this._drawTextWithLetterSpacing(d,l,u,s):(this.strokeWidth>0&&(this._ctx.strokeStyle=this.color,this._ctx.lineWidth=this.strokeWidth*t,this._ctx.strokeText(d,l,u)),this._ctx.fillStyle=this.color,this._ctx.globalAlpha=this.fillOpacity,this._ctx.fillText(d,l,u))}let c=1/TS*(1/48)*Uu;this._worldWidth=n/t*c,this._worldHeight=r/t*c,this._canvasDirty=!1,this._texture&&(this._texture.needsUpdate=!0)}_drawTextWithLetterSpacing(t,e,n,r){if(!this._ctx)return;let s=ui(),o=this._letterSpacing*s,a=e;if(this._textAlign==="center"){let l=this._ctx.measureText(t).width+(t.length-1)*o;a=e-l/2}else if(this._textAlign==="right"){let l=this._ctx.measureText(t).width+(t.length-1)*o;a=e-l}this._ctx.textAlign="left";for(let l=0;l<t.length;l++){let c=t[l];this.strokeWidth>0&&(this._ctx.strokeStyle=this.color,this._ctx.lineWidth=this.strokeWidth*s,this._ctx.strokeText(c,a,n)),this._ctx.fillStyle=this.color,this._ctx.globalAlpha=this.fillOpacity,this._ctx.fillText(c,a,n),a+=this._ctx.measureText(c).width+o}this._ctx.textAlign=this._textAlign}_styledTextParams(){return{fontSize:this._fontSize,fontFamily:this._fontFamily,fontStyle:this._fontStyle,fontWeight:this._fontWeight,lineHeight:this._lineHeight,textAlign:this._textAlign,color:this.color,fillOpacity:this.fillOpacity,strokeWidth:this.strokeWidth,gradient:this._gradient??void 0}}_measureStyledText(){return this._ctx?zu(this._ctx,this.getStyledTextLines(),this._styledTextParams()):{lines:[],width:0,height:0}}_renderStyledToCanvas(){if(!this._canvas||!this._ctx)return;let t=Ym(this._canvas,this._ctx,this.getStyledTextLines(),this._styledTextParams(),{defaultFontSizePt:48,defaultFontSizeInWorld:Uu});this._worldWidth=t.width,this._worldHeight=t.height,this._canvasDirty=!1,this._texture&&(this._texture.needsUpdate=!0)}_updateMesh(){if(!this._mesh)return;this._mesh.geometry.dispose(),this._mesh.geometry=new ln(this._worldWidth,this._worldHeight);let t=Vm(this._mesh,this._canvas,this._texture);t&&(this._texture=t)}_createThreeObject(){let t=new fe;if(this._renderToCanvas(),!this._canvas)return t;this._texture=Bu(this._canvas);let e=new ke({map:this._texture,transparent:!0,side:Se,forceSinglePass:!0,depthWrite:!1}),n=new ln(this._worldWidth,this._worldHeight);return this._mesh=new Wt(n,e),this._mesh.frustumCulled=!1,t.add(this._mesh),t}getDisplayMeshLength(){return 1}getDisplayMeshes(){if(!(this.getThreeObject()instanceof fe))throw new Error("Text.getThreeObject() must return a THREE.Group");if(!this._mesh)throw new Error("Text.getDisplayMeshes() requires _mesh");return[this._mesh]}applyTextureFrom(t){if(!(t instanceof i))throw new Error("Text.applyTextureFrom requires Text");if(!this._mesh)throw new Error("Text.applyTextureFrom requires _mesh");if(!t._mesh)throw new Error("Text.applyTextureFrom requires source _mesh");let e=this._mesh.material,n=t._mesh.material;if(!(e instanceof ke))throw new Error("Text.applyTextureFrom requires MeshBasicMaterial");if(!(n instanceof ke))throw new Error("Text.applyTextureFrom requires source MeshBasicMaterial");let r=n.map,s=this._texture;this._handoffTextureMap(e,r,s),this._texture=r}applyContentFrom(t){if(!(t instanceof i))throw new Error("Text.applyContentFrom requires Text");this._text=t._text,this._canvasDirty=!1}applyVisualSize(t,e){this._worldWidth=t,this._worldHeight=e,this._updateMesh(),this._mesh&&this._mesh.scale.set(1,1,1),this._canvasDirty=!1}_syncMaterialToThree(){if(this._canvasDirty&&this._renderToCanvas(),this._mesh){let t=this._mesh.material;t&&(t.opacity=this._opacity)}}getGlyphRects(){if(!this._canvas||!this._ctx||this._usesStyledPath()||this._letterSpacing>0)return null;let t=ui(),{lines:e,width:n,height:r}=this._measureText();if(n<=0||r<=0)return null;let s=this._ctx;s.font=this._buildFontString();let o=this._fontSize*t,a=o*this._lineHeight,l=o*.2,c=[];for(let h=0;h<e.length;h++){let d=e[h],u=s.measureText(d).width,f;this._textAlign==="left"?f=l:this._textAlign==="right"?f=n-l-u:f=n/2-u/2;let p=l+h*a;for(let _=0;_<d.length;_++){if(/\s/.test(d[_]))continue;let g=f+s.measureText(d.slice(0,_)).width,m=f+s.measureText(d.slice(0,_+1)).width;c.push([g/n,p/r,m/n,(p+a)/r])}}return c}setGlyphRevealAlphas(t){let e=this._mesh?.material;if(!e)return;if(t===null){e.alphaMap&&(e.alphaMap=null,e.needsUpdate=!0),this._glyphMask?.dispose(),this._glyphMask=null,this._glyphRects=null;return}this._glyphRects??=this.getGlyphRects();let n=this._glyphRects;if(!n||!this._canvas)return;if(!this._glyphMask){let l=Math.max(1,Math.min(1024,Math.ceil(this._canvas.width/4))),c=Math.max(1,Math.min(256,Math.ceil(this._canvas.height/4)));this._glyphMask=new Ur(new Uint8Array(l*c*4),l,c),this._glyphMask.magFilter=ye,this._glyphMask.minFilter=ye}let r=this._glyphMask,{width:s,height:o}=r.image,a=r.image.data;a.fill(0);for(let l=0;l<n.length;l++){let c=Math.round(255*Math.max(0,Math.min(1,t[l]??1)));if(c===0)continue;let[h,d,u,f]=n[l],p=Math.max(0,Math.floor(h*s)),_=Math.min(s,Math.ceil(u*s)),g=Math.max(0,Math.floor((1-f)*o)),m=Math.min(o,Math.ceil((1-d)*o));for(let M=g;M<m;M++)for(let S=p;S<_;S++){let b=(M*s+S)*4,E=Math.max(a[b],c);a[b]=E,a[b+1]=E,a[b+2]=E,a[b+3]=255}}r.needsUpdate=!0,e.alphaMap!==r&&(e.alphaMap=r,e.needsUpdate=!0)}getTextureMesh(){return this._mesh}getCenter(){return[this.position.x,this.position.y,this.position.z]}copy(){let t=new i({text:this._text,fontSize:this._fontSize,fontFamily:this._fontFamily,fontWeight:this._fontWeight,fontStyle:this._fontStyle,color:this.color,fillOpacity:this.fillOpacity,strokeWidth:this.strokeWidth,lineHeight:this._lineHeight,letterSpacing:this._letterSpacing,textAlign:this._textAlign,fontUrl:this._fontUrl,t2c:this._styleMaps.t2c,t2w:this._styleMaps.t2w,t2s:this._styleMaps.t2s,gradient:this._gradient??void 0});return this._copyBaseAttributesInto(t,{copyChildren:!1}),this._carryVisualSizeTo(t),t}_carryVisualSizeTo(t){t.getThreeObject(),t._worldWidth=this._worldWidth,t._worldHeight=this._worldHeight,t._updateMesh(),t._canvasDirty=!1}become(t){return t===this?this:(super.become(t),t instanceof i&&(this._text=t._text,this._fontSize=t._fontSize,this._fontFamily=t._fontFamily,this._fontWeight=t._fontWeight,this._fontStyle=t._fontStyle,this._lineHeight=t._lineHeight,this._letterSpacing=t._letterSpacing,this._textAlign=t._textAlign,this._fontUrl=t._fontUrl,this._styleMaps={t2c:t._styleMaps.t2c?{...t._styleMaps.t2c}:void 0,t2w:t._styleMaps.t2w?{...t._styleMaps.t2w}:void 0,t2s:t._styleMaps.t2s?{...t._styleMaps.t2s}:void 0},this._gradient=t._gradient?[...t._gradient]:null,this._glyphMask&&this.setGlyphRevealAlphas(null),this._canvasDirty=!0,this._canvas&&this._ctx?(this._renderToCanvas(),this._updateMesh()):(this._worldWidth=t._worldWidth,this._worldHeight=t._worldHeight),this._markDirty()),this)}dispose(){this._texture?.dispose(),this._texture=null,this._glyphMask?.dispose(),this._glyphMask=null,this._glyphRects=null,this._mesh&&(this._mesh.geometry.dispose(),this._mesh.material.dispose(),this._threeObject?.remove(this._mesh),this._mesh=null),this._canvas=null,this._ctx=null,super.dispose()}};var _c=class{_sourceSnapshot=null;_targetSnapshot=null;_startPositionX=0;_startPositionY=0;_startPositionZ=0;_targetPositionX=0;_targetPositionY=0;_targetPositionZ=0;_snapshotState(t){return{positionX:t.position.x,positionY:t.position.y,positionZ:t.position.z,opacity:t.opacity}}begin(t,e,n){this._sourceSnapshot=this._snapshotState(e),this._targetSnapshot=this._snapshotState(n),this._startPositionX=this._sourceSnapshot.positionX,this._startPositionY=this._sourceSnapshot.positionY,this._startPositionZ=this._sourceSnapshot.positionZ,this._targetPositionX=this._targetSnapshot.positionX,this._targetPositionY=this._targetSnapshot.positionY,this._targetPositionZ=this._targetSnapshot.positionZ;let r=e.getThreeObject(),s=n.getThreeObject();r.parent&&!s.parent&&r.parent.add(s),n.setStrokeOpacity(0),n._syncToThree()}interpolate(t,e,n,r){if(!this._sourceSnapshot)throw new Error("FadeMorphStrategy.interpolate requires source snapshot");if(!this._targetSnapshot)throw new Error("FadeMorphStrategy.interpolate requires target snapshot");e.position.set(this._startPositionX+(this._targetPositionX-this._startPositionX)*r,this._startPositionY+(this._targetPositionY-this._startPositionY)*r,this._startPositionZ+(this._targetPositionZ-this._startPositionZ)*r),n.position.copy(e.position),e.setStrokeOpacity(this._sourceSnapshot.opacity*(1-r)),n.opacity=this._targetSnapshot.opacity*r,n.setStrokeOpacity(n.opacity),n._syncToThree(),e._markDirty()}finish(t,e,n){if(!this._targetSnapshot)throw new Error("FadeMorphStrategy.finish requires target snapshot");e.position.set(this._targetPositionX,this._targetPositionY,this._targetPositionZ),e.opacity=0,n.position.set(this._targetPositionX,this._targetPositionY,this._targetPositionZ),n.opacity=this._targetSnapshot.opacity,n._syncToThree(),e._markDirty()}};function wS(i){let t=new Dt,e=new Gt().setFromEuler(i.rotation);return t.compose(i.position,e,i.scaleVector),t}function Vu(i){let t=[],e=[{node:i,parentWorldMatrix:new Dt().identity()}];for(;e.length>0;){let{node:n,parentWorldMatrix:r}=e.pop(),s=wS(n),o=new Dt().multiplyMatrices(r,s);if(!n.hasOwnPoints()){for(let h=n.children.length-1;h>=0;h--){let d=n.children[h];d instanceof Lt&&e.push({node:d,parentWorldMatrix:o})}continue}let a=new w,l=new Gt,c=new w;o.decompose(a,l,c),t.push({leaf:n,worldMatrix:o,parentWorldMatrix:r,worldPosition:a,worldRotation:new _e().setFromQuaternion(l,"XYZ"),worldScale:c})}return t}function Gu(i,t){return i.clone().applyMatrix4(t.clone().invert())}function AS(i){let t=0;for(let e of i)t+=e;return t}function $m(i,t,e){if(!t||t.length===0)return;let n=AS(t);if(n!==i.length)throw new Error(`${e}: subpath lengths sum (${n}) does not match point count (${i.length})`)}function Wu(i,t){let e=i.copy(),n=t.copy(),r=n.getLocalPoints(),s=n.getEffectiveSubpathLengths?.()??t.getEffectiveSubpathLengths?.(),o=e.getEffectiveSubpathLengths?.()??i.getEffectiveSubpathLengths?.(),a=s,l=e.getLocalPoints(),c=n.getLocalPoints();$m(l,o,"alignVmobjectPair(source)"),$m(c,a,"alignVmobjectPair(target)");let h=e.getSubpathOrientationSigns?.(o),d=n.getSubpathOrientationSigns?.(a),u=Cm(l,o,c,a,h,d);if(u)return{startPoints:u.srcAlignedPoints,targetPoints:u.tgtAlignedPoints,alignedSubpathLengths:u.alignedSubpathLengths,finalTargetPoints:r,finalTargetSubpathLengths:s};e.alignPoints(n);let f=e.getLocalPoints(),p=n.getLocalPoints();if(f.length!==p.length)throw new Error(`alignVmobjectPair: alignPoints fallback produced mismatched point counts (${f.length} vs ${p.length})`);return{startPoints:f,targetPoints:p,alignedSubpathLengths:void 0,finalTargetPoints:r,finalTargetSubpathLengths:s}}function as(i,t){return i.getLocalPoints().length>0&&t.getLocalPoints().length>0}function di(i){return!i.hasOwnPoints()&&i.familyMembersWithPoints().length>0}function Jm(i){return{leaf:new Lt,worldMatrix:i?.worldMatrix.clone()??new Dt().identity(),parentWorldMatrix:i?.parentWorldMatrix.clone()??new Dt().identity(),worldPosition:i?.worldPosition.clone()??new w,worldRotation:i?.worldRotation.clone()??new _e,worldScale:i?.worldScale.clone()??new w(1,1,1)}}function RS(i){return{leaf:i.leaf.copy(),worldMatrix:i.worldMatrix.clone(),parentWorldMatrix:i.parentWorldMatrix.clone(),worldPosition:i.worldPosition.clone(),worldRotation:i.worldRotation.clone(),worldScale:i.worldScale.clone()}}function Km(i,t){let e=i.length;if(e===0||e>=t)return i.map(s=>({snapshot:s,isNew:!1}));let n=s=>Math.floor(s*e/t),r=[];for(let s=0;s<t;s++){let o=n(s),a=s===0||n(s-1)!==o;r.push(a?{snapshot:i[o],isNew:!1}:{snapshot:RS(i[o]),isNew:!0})}return r}function Qm(i,t){let e=Vu(i),n=Vu(t);if(e.length===0&&n.length===0)throw new Error("pairLeafSnapshotsByIndex: both source and target have zero leaves");if(e.length>0&&n.length>0){let o=Math.max(e.length,n.length),a=Km(e,o),l=Km(n,o),c=[];for(let h=0;h<o;h++)c.push({source:a[h].snapshot,target:l[h].snapshot,sourceIsPlaceholder:!1,targetIsPlaceholder:!1,sourceIsNew:a[h].isNew});return c}let r=Math.max(e.length,n.length),s=[];for(let o=0;o<r;o++){let a=e[o],l=n[o];a?s.push({source:a,target:Jm(a),sourceIsPlaceholder:!1,targetIsPlaceholder:!0,sourceIsNew:!1}):s.push({source:Jm(l),target:l,sourceIsPlaceholder:!0,targetIsPlaceholder:!1,sourceIsNew:!0})}return s}var tg=new it;function eg(i){return{opacity:i.opacity,fillOpacity:i.fillOpacity,strokeWidth:i.strokeWidth,color:i.color,fillColor:i.fillColor||i.color}}function ng(i){return{opacity:0,fillOpacity:0,strokeWidth:i.strokeWidth,color:i.color,fillColor:i.fillColor||i.color}}function CS(i,t){return i.order===t.order&&Math.abs(i.x-t.x)<1e-9&&Math.abs(i.y-t.y)<1e-9&&Math.abs(i.z-t.z)<1e-9}function ig(i,t,e){let n=new Dt().compose(new w,new Gt().setFromEuler(t),e),r=new w;return i.map(s=>(r.set(s[0],s[1],s[2]??0).applyMatrix4(n),[r.x,r.y,r.z]))}var ls=class{_startPoints=[];_targetPoints=[];_finalTargetPoints=[];_finalTargetSubpathLengths;_alignedSubpathLengths;_startOpacity=1;_targetOpacity=1;_startFillOpacity=0;_targetFillOpacity=0;_startStrokeWidth=2;_targetStrokeWidth=2;_startColor=new it;_targetColor=new it;_interpolateColor=!1;_startFillColor=new it;_targetFillColor=new it;_interpolateFillColor=!1;_startPosition=new w;_targetPosition=new w;_startRotation=new _e;_targetRotation=new _e;_startScale=new w(1,1,1);_targetScale=new w(1,1,1);_isVGroupTransform=!1;_bakeRotation=!1;_vgroupLeafStates=[];_addedChildren=[];begin(t,e,n){if(!(e instanceof Lt)||!(n instanceof Lt))throw new Error("PointMorphStrategy requires VMobject inputs");if(di(e)&&di(n)){this._beginVGroup(e,n);return}let r=Wu(e,n);this._startPoints=r.startPoints,this._targetPoints=r.targetPoints,this._alignedSubpathLengths=r.alignedSubpathLengths,this._finalTargetPoints=r.finalTargetPoints,this._finalTargetSubpathLengths=r.finalTargetSubpathLengths,this._startOpacity=e.opacity,this._targetOpacity=n.opacity,this._startFillOpacity=e.fillOpacity,this._targetFillOpacity=n.fillOpacity,this._startStrokeWidth=e.strokeWidth,this._targetStrokeWidth=n.strokeWidth,this._startColor.set(e.color),this._targetColor.set(n.color),this._interpolateColor=e.color!==n.color;let s=e.fillColor||e.color,o=n.fillColor||n.color;this._startFillColor.set(s),this._targetFillColor.set(o),this._interpolateFillColor=s!==o,this._startPosition.copy(e.position),this._targetPosition.copy(n.position),this._startRotation.copy(e.rotation),this._targetRotation.copy(n.rotation),this._startScale.copy(e.scaleVector),this._targetScale.copy(n.scaleVector),this._bakeRotation=!CS(this._startRotation,this._targetRotation),this._bakeRotation&&(this._finalTargetPoints.length===0&&(this._finalTargetPoints=this._targetPoints),this._startPoints=ig(this._startPoints,this._startRotation,this._startScale),this._targetPoints=ig(this._targetPoints,this._targetRotation,this._targetScale),e.rotation.set(0,0,0),e.scaleVector.set(1,1,1)),e.setPoints(this._startPoints),e.setTransformSubpathLengths(this._alignedSubpathLengths)}_beginVGroup(t,e){this._isVGroupTransform=!0,t.normalizeTransform();let n=e.copy();n.normalizeTransform();for(let r of Qm(t,n))this._vgroupLeafStates.push(this._build(t,r));this._startPosition.copy(t.position),this._targetPosition.copy(n.position),this._startRotation.copy(t.rotation),this._targetRotation.copy(n.rotation),this._startScale.copy(t.scaleVector),this._targetScale.copy(n.scaleVector)}_build(t,e){let{source:n,target:r,sourceIsPlaceholder:s,targetIsPlaceholder:o,sourceIsNew:a}=e,l=n.leaf,c=r.leaf,h=l;s?(h=c.copy(),h.opacity=0,h.fillOpacity=0,t.add(h),this._addedChildren.push(h)):a&&(t.add(h),this._addedChildren.push(h));let u=as(l,c)&&!s&&!o?Wu(l,c):void 0,f=u?.startPoints??h.getLocalPoints(),p=u?.targetPoints??h.getLocalPoints(),_=u?.finalTargetPoints??h.getLocalPoints(),g=u?.finalTargetSubpathLengths;u?(h.setPoints(u.startPoints),h.setTransformSubpathLengths(u.alignedSubpathLengths)):h.setTransformSubpathLengths(void 0);let m=s?ng(c):eg(h),M=o?ng(l):eg(c);return{child:h,startPoints:f,targetPoints:p,startPosition:Gu(n.worldPosition,n.parentWorldMatrix),targetPosition:Gu(r.worldPosition,n.parentWorldMatrix),finalTargetPoints:_,finalTargetSubpathLengths:g,startStyle:m,targetStyle:M,strokeColorPair:{start:new it(m.color),target:new it(M.color),interpolate:m.color!==M.color},fillColorPair:{start:new it(m.fillColor),target:new it(M.fillColor),interpolate:m.fillColor!==M.fillColor}}}interpolate(t,e,n,r){if(this._isVGroupTransform){for(let a of this._vgroupLeafStates){let l=[];for(let d=0;d<a.startPoints.length;d++)l.push(mn(a.startPoints[d],a.targetPoints[d],r));a.child.setPoints(l),a.child.position.lerpVectors(a.startPosition,a.targetPosition,r);let c=a.startStyle,h=a.targetStyle;a.child.opacity=c.opacity+(h.opacity-c.opacity)*r,a.child.fillOpacity=c.fillOpacity+(h.fillOpacity-c.fillOpacity)*r,a.child.strokeWidth=c.strokeWidth+(h.strokeWidth-c.strokeWidth)*r,a.strokeColorPair.interpolate&&(a.child.color="#"+tg.lerpColors(a.strokeColorPair.start,a.strokeColorPair.target,r).getHexString()),a.fillColorPair.interpolate&&(a.child.fillColor="#"+tg.lerpColors(a.fillColorPair.start,a.fillColorPair.target,r).getHexString()),a.child._markDirty()}return}let s=e,o=[];for(let a=0;a<this._startPoints.length;a++)o.push(mn(this._startPoints[a],this._targetPoints[a],r));s.setPoints(o),s.setTransformSubpathLengths(this._alignedSubpathLengths),s.opacity=this._startOpacity+(this._targetOpacity-this._startOpacity)*r,s.fillOpacity=this._startFillOpacity+(this._targetFillOpacity-this._startFillOpacity)*r,s.strokeWidth=this._startStrokeWidth+(this._targetStrokeWidth-this._startStrokeWidth)*r,this._interpolateColor&&(s.color="#"+new it().lerpColors(this._startColor,this._targetColor,r).getHexString()),this._interpolateFillColor&&(s.fillColor="#"+new it().lerpColors(this._startFillColor,this._targetFillColor,r).getHexString()),s.position.lerpVectors(this._startPosition,this._targetPosition,r),this._bakeRotation?(s.rotation.set(0,0,0),s.scaleVector.set(1,1,1)):(s.rotation.set(this._startRotation.x+(this._targetRotation.x-this._startRotation.x)*r,this._startRotation.y+(this._targetRotation.y-this._startRotation.y)*r,this._startRotation.z+(this._targetRotation.z-this._startRotation.z)*r),s.scaleVector.lerpVectors(this._startScale,this._targetScale,r)),s._markDirty()}finish(t,e,n){if(this._isVGroupTransform){let o=e,a=new w().subVectors(this._targetPosition,this._startPosition);for(let l of this._vgroupLeafStates){l.child.setPoints(l.finalTargetPoints),l.child.position.copy(l.targetPosition).sub(a);let c=l.targetStyle;l.child.opacity=c.opacity,l.child.fillOpacity=c.fillOpacity,l.child.strokeWidth=c.strokeWidth,l.child.color=c.color,l.child.fillColor=c.fillColor,l.child.setTransformSubpathLengths(l.finalTargetSubpathLengths),l.child._markDirty()}o.position.copy(this._targetPosition),o._markDirty();return}let r=e,s=n;r.setPoints(this._finalTargetPoints.length>0?this._finalTargetPoints:this._targetPoints),r.setTransformSubpathLengths(this._finalTargetSubpathLengths),r.opacity=this._targetOpacity,r.fillOpacity=this._targetFillOpacity,r.strokeWidth=this._targetStrokeWidth,r.color=s.color,this._interpolateFillColor&&(r.fillColor=s.fillColor||s.color),r.position.copy(this._targetPosition),r.rotation.copy(this._targetRotation),r.scaleVector.copy(this._targetScale),r._markDirty()}reset(t,e,n){for(let r of this._addedChildren)r.parent&&r.parent.remove(r),r.dispose();this._addedChildren=[],this._vgroupLeafStates=[],this._isVGroupTransform=!1}};var Ae=1e-9;function bc(i,t){return Math.abs(i.x-t.x)<Ae&&Math.abs(i.y-t.y)<Ae&&Math.abs(i.z-t.z)<Ae}function ju(i,t){return i.order===t.order&&Math.abs(i.x-t.x)<Ae&&Math.abs(i.y-t.y)<Ae&&Math.abs(i.z-t.z)<Ae}function PS(i,t){if(i.length!==t.length)return!1;for(let e=0;e<i.length;e++){let n=i[e],r=t[e];if(Math.abs((n[0]??0)-(r[0]??0))>=Ae||Math.abs((n[1]??0)-(r[1]??0))>=Ae||Math.abs((n[2]??0)-(r[2]??0))>=Ae)return!1}return!0}function sg(i,t){if(!bc(i.position,t.position)||!ju(i.rotation,t.rotation)||!bc(i.scaleVector,t.scaleVector)||i.color!==t.color||(i.fillColor||i.color)!==(t.fillColor||t.color)||Math.abs(i.opacity-t.opacity)>=Ae||Math.abs(i.fillOpacity-t.fillOpacity)>=Ae||Math.abs(i.strokeWidth-t.strokeWidth)>=Ae||!PS(i.getLocalPoints(),t.getLocalPoints())||i.children.length!==t.children.length)return!0;for(let e=0;e<i.children.length;e++){let n=i.children[e],r=t.children[e];if(n instanceof Lt&&r instanceof Lt){if(sg(n,r))return!0}else if(n!==r)return!0}return!1}var xc=new Gt,rg=new it,yc=class i{_startPosition=new w;_targetPosition=new w;_startQuat=new Gt;_targetQuat=new Gt;_interpolateRotation=!1;_targetRotation=new _e;_startScale=new w(1,1,1);_targetScale=new w(1,1,1);_childEntries=[];begin(t,e,n){if(!(e instanceof Sn)||!(n instanceof Sn))throw new Error("GroupMorphStrategy requires Group inputs");this._startPosition.copy(e.position),this._targetPosition.copy(n.position),this._startQuat.setFromEuler(e.rotation),this._targetQuat.setFromEuler(n.rotation),this._targetRotation.copy(n.rotation),this._interpolateRotation=!ju(e.rotation,n.rotation),this._startScale.copy(e.scaleVector),this._targetScale.copy(n.scaleVector),this._childEntries=[];let r=Math.min(e.children.length,n.children.length);for(let s=0;s<r;s++){let o=e.children[s],a=n.children[s];if(o instanceof Sn&&a instanceof Sn&&o.children.length===a.children.length){let _=new i;_.begin(t,o,a),this._childEntries.push({source:o,target:a,strategy:_,startPosition:new w,targetPosition:new w,startQuat:new Gt,targetQuat:new Gt,interpolateRotation:!1,startScale:new w(1,1,1),targetScale:new w(1,1,1),startOpacity:o.opacity,targetOpacity:a.opacity,startFillOpacity:o.fillOpacity,targetFillOpacity:a.fillOpacity,startStrokeWidth:o.strokeWidth,targetStrokeWidth:a.strokeWidth,startColor:new it,targetColor:new it,interpolateColor:!1,targetColorHex:a.color});continue}if(o instanceof Lt&&a instanceof Lt&&(as(o,a)||di(o)&&di(a))){if(!sg(o,a))continue;let _=new ls;_.begin(t,o,a),this._childEntries.push({source:o,target:a,strategy:_,startPosition:new w,targetPosition:new w,startQuat:new Gt,targetQuat:new Gt,interpolateRotation:!1,startScale:new w(1,1,1),targetScale:new w(1,1,1),startOpacity:o.opacity,targetOpacity:a.opacity,startFillOpacity:o.fillOpacity,targetFillOpacity:a.fillOpacity,startStrokeWidth:o.strokeWidth,targetStrokeWidth:a.strokeWidth,startColor:new it,targetColor:new it,interpolateColor:!1,targetColorHex:a.color});continue}let l=!bc(o.position,a.position),c=!ju(o.rotation,a.rotation),h=!bc(o.scaleVector,a.scaleVector),d=Math.abs(o.opacity-a.opacity)>=Ae,u=Math.abs(o.fillOpacity-a.fillOpacity)>=Ae,f=Math.abs(o.strokeWidth-a.strokeWidth)>=Ae,p=o.color!==a.color;!l&&!c&&!h&&!d&&!u&&!f&&!p||this._childEntries.push({source:o,target:a,startPosition:o.position.clone(),targetPosition:a.position.clone(),startQuat:new Gt().setFromEuler(o.rotation),targetQuat:new Gt().setFromEuler(a.rotation),interpolateRotation:c,startScale:o.scaleVector.clone(),targetScale:a.scaleVector.clone(),startOpacity:o.opacity,targetOpacity:a.opacity,startFillOpacity:o.fillOpacity,targetFillOpacity:a.fillOpacity,startStrokeWidth:o.strokeWidth,targetStrokeWidth:a.strokeWidth,startColor:new it(o.color),targetColor:new it(a.color),interpolateColor:p,targetColorHex:a.color})}}interpolate(t,e,n,r){e.position.lerpVectors(this._startPosition,this._targetPosition,r),this._interpolateRotation&&(xc.slerpQuaternions(this._startQuat,this._targetQuat,r),e.rotation.setFromQuaternion(xc)),e.scaleVector.lerpVectors(this._startScale,this._targetScale,r);for(let s of this._childEntries){if(s.strategy){s.strategy.interpolate(t,s.source,s.target,r);continue}s.source.position.lerpVectors(s.startPosition,s.targetPosition,r),s.interpolateRotation&&(xc.slerpQuaternions(s.startQuat,s.targetQuat,r),s.source.rotation.setFromQuaternion(xc)),s.source.scaleVector.lerpVectors(s.startScale,s.targetScale,r),Math.abs(s.startOpacity-s.targetOpacity)>=Ae&&s.source.setStrokeOpacity(Un(s.startOpacity,s.targetOpacity,r)),Math.abs(s.startFillOpacity-s.targetFillOpacity)>=Ae&&s.source.setFillOpacity(Un(s.startFillOpacity,s.targetFillOpacity,r)),Math.abs(s.startStrokeWidth-s.targetStrokeWidth)>=Ae&&s.source.setStrokeWidth(Un(s.startStrokeWidth,s.targetStrokeWidth,r)),s.interpolateColor&&(rg.lerpColors(s.startColor,s.targetColor,r),s.source.setColor("#"+rg.getHexString())),s.source._markDirty()}e._markDirty()}finish(t,e,n){e.position.copy(this._targetPosition),this._interpolateRotation&&e.rotation.copy(this._targetRotation),e.scaleVector.copy(this._targetScale);for(let r of this._childEntries){if(r.strategy){r.strategy.finish(t,r.source,r.target);continue}r.source.position.copy(r.targetPosition),r.interpolateRotation&&r.source.rotation.copy(r.target.rotation),r.source.scaleVector.copy(r.targetScale),Math.abs(r.startOpacity-r.targetOpacity)>=Ae&&r.source.setStrokeOpacity(r.targetOpacity),Math.abs(r.startFillOpacity-r.targetFillOpacity)>=Ae&&r.source.setFillOpacity(r.targetFillOpacity),Math.abs(r.startStrokeWidth-r.targetStrokeWidth)>=Ae&&r.source.setStrokeWidth(r.targetStrokeWidth),r.interpolateColor&&r.source.setColor(r.targetColorHex),r.source._markDirty()}e._markDirty()}};var og=new it,ag=new it;function vc(i){return{position:[...i.position],color:i.color,opacity:i.opacity}}function IS(i,t){let e=Math.max(i.length,t.length),n=r=>{if(r.length===e)return r.map(vc);let s=r.length>0?r[r.length-1]:{position:[0,0,0]},o=r.map(vc);for(;o.length<e;)o.push(vc(s));return o};return[n(i),n(t)]}function LS(i,t,e){let n=mn(i.position,t.position,e),r=t.color??i.color;i.color&&t.color&&i.color!==t.color&&(og.set(i.color),ag.set(t.color),r="#"+og.clone().lerp(ag,e).getHexString());let s=i.opacity??1,o=t.opacity??1,a=s+(o-s)*e;return{position:n,color:r,opacity:a}}var Mc=class{_startPoints=[];_targetPoints=[];_finalTargetPoints=[];_startPosition=new w;_targetPosition=new w;_startRotation=new _e;_targetRotation=new _e;_startScale=new w(1,1,1);_targetScale=new w(1,1,1);begin(t,e,n){if(!(e instanceof Hi)||!(n instanceof Hi))throw new Error("PointCloudMorphStrategy requires PMobject inputs");this._finalTargetPoints=n.getLocalPoints().map(vc);let[r,s]=IS(e.getLocalPoints(),n.getLocalPoints());this._startPoints=r,this._targetPoints=s,this._startPosition.copy(e.position),this._targetPosition.copy(n.position),this._startRotation.copy(e.rotation),this._targetRotation.copy(n.rotation),this._startScale.copy(e.scaleVector),this._targetScale.copy(n.scaleVector),e.clearPoints(),e.addPoints(this._startPoints)}interpolate(t,e,n,r){let s=e,o=this._startPoints.map((a,l)=>LS(a,this._targetPoints[l],r));s.clearPoints(),s.addPoints(o),s.position.lerpVectors(this._startPosition,this._targetPosition,r),s.rotation.set(this._startRotation.x+(this._targetRotation.x-this._startRotation.x)*r,this._startRotation.y+(this._targetRotation.y-this._startRotation.y)*r,this._startRotation.z+(this._targetRotation.z-this._startRotation.z)*r),s.scaleVector.lerpVectors(this._startScale,this._targetScale,r),s._markDirty()}finish(t,e,n){let r=e;r.clearPoints(),r.addPoints(this._finalTargetPoints),r.position.copy(this._targetPosition),r.rotation.copy(this._targetRotation),r.scaleVector.copy(this._targetScale),r._markDirty()}};var Sc=class{_shapeSourceMesh=null;_shapeTargetMesh=null;_startWidth=0;_startHeight=0;_targetWidth=0;_targetHeight=0;_getVisualDims(t,e){let n=t.geometry;if(!(n instanceof ln))throw new Error(`ShapeMorphStrategy requires ${e} geometry to be THREE.PlaneGeometry`);let r=n.parameters;if(typeof r.width!="number"||typeof r.height!="number")throw new Error(`ShapeMorphStrategy requires ${e} plane geometry width/height`);return{width:r.width*t.scale.x,height:r.height*t.scale.y}}_crossFadeTargetOpacity=1;_crossFadeStartOpacity=1;_startPosition=new w;_targetPosition=new w;_startRotation=new _e;_targetRotation=new _e;_startScale=new w(1,1,1);_targetScale=new w(1,1,1);_sourceCopy=null;_targetCopy=null;_sourceTextureMobject=null;_targetTextureMobject=null;_initTexturedMeshes(t,e){if(!(t instanceof hi))throw new Error("ShapeMorphStrategy.begin requires source TexturedMobject");if(!(e instanceof hi))throw new Error("ShapeMorphStrategy.begin requires target TexturedMobject");this._sourceTextureMobject=t,this._targetTextureMobject=e,t.getThreeObject(),e.getThreeObject();let n=t.getDisplayMeshes()[0],r=e.getDisplayMeshes()[0];if(!(n instanceof Wt))throw new Error("ShapeMorphStrategy.begin requires source display mesh");if(!(r instanceof Wt))throw new Error("ShapeMorphStrategy.begin requires target display mesh");this._shapeSourceMesh=n,this._shapeTargetMesh=r}begin(t,e,n){if(this._initTexturedMeshes(e,n),!this._shapeSourceMesh)throw new Error("ShapeMorphStrategy requires _shapeSourceMesh");if(!this._shapeTargetMesh)throw new Error("ShapeMorphStrategy requires _shapeTargetMesh");let r=this._shapeSourceMesh,s=this._shapeTargetMesh;this._sourceCopy=e.copy(),this._targetCopy=n.copy(),this._crossFadeStartOpacity=this._sourceCopy.opacity,this._crossFadeTargetOpacity=this._targetCopy.opacity,this._startPosition.copy(this._sourceCopy.position),this._targetPosition.copy(this._targetCopy.position),this._startRotation.copy(this._sourceCopy.rotation),this._targetRotation.copy(this._targetCopy.rotation),this._startScale.copy(this._sourceCopy.scaleVector),this._targetScale.copy(this._targetCopy.scaleVector);let o=this._getVisualDims(r,"source mesh"),a=this._getVisualDims(s,"target mesh");if(this._startWidth=o.width,this._startHeight=o.height,this._targetWidth=a.width,this._targetHeight=a.height,r.geometry.dispose(),r.geometry=new ln(1,1),s.geometry.dispose(),s.geometry=new ln(1,1),!this._sourceTextureMobject)throw new Error("ShapeMorphStrategy requires source TexturedMobject");if(!this._targetTextureMobject)throw new Error("ShapeMorphStrategy requires target TexturedMobject");this._sourceTextureMobject.applyVisualSize(1,1),this._targetTextureMobject.applyVisualSize(1,1),r.scale.set(this._startWidth,this._startHeight,1),s.scale.set(this._startWidth,this._startHeight,1);let l=e.getThreeObject(),c=n.getThreeObject();l.parent&&!c.parent&&l.parent.add(c),n.opacity=0,n._syncToThree()}interpolate(t,e,n,r){if(!this._shapeSourceMesh)throw new Error("ShapeMorphStrategy requires _shapeSourceMesh");if(!this._shapeTargetMesh)throw new Error("ShapeMorphStrategy requires _shapeTargetMesh");let s=this._startWidth+(this._targetWidth-this._startWidth)*r,o=this._startHeight+(this._targetHeight-this._startHeight)*r;this._shapeSourceMesh.scale.set(s,o,1),this._shapeTargetMesh.scale.set(s,o,1),e.position.lerpVectors(this._startPosition,this._targetPosition,r),n.position.copy(e.position),e.rotation.set(this._startRotation.x+(this._targetRotation.x-this._startRotation.x)*r,this._startRotation.y+(this._targetRotation.y-this._startRotation.y)*r,this._startRotation.z+(this._targetRotation.z-this._startRotation.z)*r),n.rotation.copy(e.rotation),e.scaleVector.lerpVectors(this._startScale,this._targetScale,r),n.scaleVector.copy(e.scaleVector),e.opacity=this._crossFadeStartOpacity*(1-r),n.opacity=this._crossFadeTargetOpacity*r,e.setStrokeOpacity(e.opacity),n.setStrokeOpacity(n.opacity),n._syncToThree(),e._markDirty()}finish(t,e,n){if(!this._shapeSourceMesh)throw new Error("ShapeMorphStrategy requires _shapeSourceMesh");if(!this._shapeTargetMesh)throw new Error("ShapeMorphStrategy requires _shapeTargetMesh");if(!this._sourceTextureMobject)throw new Error("ShapeMorphStrategy requires source TexturedMobject");if(!this._targetTextureMobject)throw new Error("ShapeMorphStrategy requires target TexturedMobject");this._sourceTextureMobject.applyVisualSize(this._targetWidth,this._targetHeight),this._sourceTextureMobject.applyTextureFrom(this._targetTextureMobject),this._sourceTextureMobject.applyContentFrom(this._targetTextureMobject),e.opacity=this._crossFadeTargetOpacity,e.setStrokeOpacity(this._crossFadeTargetOpacity);let r=this._targetTextureMobject.getThreeObject();r.parent&&r.parent.remove(r),e._markDirty()}};var Ec=class extends ci{target;_strategy=null;constructor(t,e,n={}){super(t,n),this.target=e}_shapeMorphEligible(){return(this.mobject instanceof Eo&&this.target instanceof Eo||this.mobject instanceof So&&this.target instanceof So)&&this.mobject.getDisplayMeshLength()===1&&this.target.getDisplayMeshLength()===1}_vmobjectMorphEligible(){return this.mobject instanceof Lt&&this.target instanceof Lt?as(this.mobject,this.target)||di(this.mobject)&&di(this.target):!1}_selectStrategy(){return this._shapeMorphEligible()?new Sc:this._vmobjectMorphEligible()?new ls:this.mobject instanceof Sn&&this.target instanceof Sn&&this.mobject.children.length===this.target.children.length?new yc:this.mobject instanceof Hi&&this.target instanceof Hi?new Mc:new _c}begin(){super.begin(),this._strategy=this._selectStrategy(),this._strategy.begin(this,this.mobject,this.target)}interpolate(t){if(!this._strategy)throw new Error("Transform.interpolate requires strategy");this._strategy.interpolate(this,this.mobject,this.target,t)}finish(){if(!this._strategy)throw new Error("Transform.finish requires strategy");this._strategy.finish(this,this.mobject,this.target),super.finish()}reset(){this._strategy&&(this._strategy.reset?.(this,this.mobject,this.target),this._strategy=null),super.reset()}};var lg=new Map;function cg(i,t){return lg.get(t)?.get(i)}function hg(i,t){return lg.get(t)?.has(i)??!1}function DS(i){return typeof i.interpolateCustomState=="function"}var Xu=class extends ci{_source;_calls=[];_innerTransform=null;_overrideAnimation=null;_originalState=null;_target=null;constructor(t,e={}){return super(t,{duration:e.duration??1,rateFunc:e.rateFunc??dc}),this._source=t,new Proxy(this,{get(n,r,s){return typeof r=="string"&&!(r in n)&&typeof t[r]=="function"?(...a)=>(n._calls.push([r,a]),s):Reflect.get(n,r,s)}})}withDuration(t){return Object.defineProperty(this,"duration",{value:t,writable:!0,configurable:!0}),this}withRateFunc(t){return Object.defineProperty(this,"rateFunc",{value:t,writable:!0,configurable:!0}),this}shift(t){return this._calls.push(["shift",[t]]),this}moveTo(t,e){return this._calls.push(["moveTo",e?[t,e]:[t]]),this}rotate(t,e){return this._calls.push(["rotate",e?[t,e]:[t]]),this}scale(t){return this._calls.push(["scale",[t]]),this}setColor(t){return this._calls.push(["setColor",[t]]),this}setOpacity(t){return this._calls.push(["setOpacity",[t]]),this}setStrokeWidth(t){return this._calls.push(["setStrokeWidth",[t]]),this}setFillOpacity(t){return this._calls.push(["setFillOpacity",[t]]),this}setFill(t,e){return this._calls.push(["setFill",[t,e]]),this}setStyle(t){return this._calls.push(["setStyle",[t]]),this}flip(t){return this._calls.push(["flip",t?[t]:[]]),this}center(){return this._calls.push(["center",[]]),this}nextTo(t,e,n){let r=[t];return e!==void 0&&r.push(e),n!==void 0&&r.push(n),this._calls.push(["nextTo",r]),this}alignTo(t,e){return this._calls.push(["alignTo",[t,e]]),this}toEdge(t,e){return this._calls.push(["toEdge",e!==void 0?[t,e]:[t]]),this}setX(t){return this._calls.push(["setX",[t]]),this}setY(t){return this._calls.push(["setY",[t]]),this}setZ(t){return this._calls.push(["setZ",[t]]),this}_cleanupTempMobjects(){if(this._target){let t=this._target._threeObject;t&&t.parent&&t.parent.remove(t),this._target.dispose(),this._target=null}this._originalState&&(this._originalState.dispose(),this._originalState=null)}begin(){if(super.begin(),this._cleanupTempMobjects(),this._calls.length===1){let[e]=this._calls[0],n=this._source.constructor.className??this._source.constructor.name;if(hg(e,n)){let r=cg(e,n);this._overrideAnimation=r(this._source,{duration:this.duration,rateFunc:this.rateFunc}),this._overrideAnimation.begin();return}}this._originalState=this._source.copy();let t=this._source.copy();for(let[e,n]of this._calls){let r=t[e];if(typeof r!="function")throw new Error(`AnimateProxy: method "${e}" not found on ${t.constructor.name}`);r.apply(t,n)}this._target=t,this._innerTransform=new Ec(this._source,t,{duration:this.duration,rateFunc:this.rateFunc}),this._innerTransform.begin()}interpolate(t){if(this._overrideAnimation){this._overrideAnimation.interpolate(t);return}this._innerTransform&&this._innerTransform.interpolate(t),this._originalState&&this._target&&DS(this._source)&&this._source.interpolateCustomState(this._originalState,this._target,t)}finish(){if(this.interpolate(1),this._overrideAnimation)this._overrideAnimation.finish();else if(this._innerTransform){if(this._innerTransform.finish(),this._originalState&&!(this._source instanceof gc)&&!(this._source instanceof Sn)){this._source.become(this._originalState);for(let[t,e]of this._calls){let n=this._source[t];if(typeof n!="function")throw new Error(`AnimateProxy: method "${t}" not found on ${this._source.constructor.name}`);n.apply(this._source,e)}}this._cleanupTempMobjects()}super.finish()}},ug=!1;function qu(){ug||(Gp(i=>new Xu(i)),ug=!0)}qu();var Tc=class{constructor(t,e){this._onShow=e;typeof IntersectionObserver<"u"&&(this._observer=new IntersectionObserver(n=>{let r=n[n.length-1];r&&(this._onScreen=r.isIntersecting,this._flushIfVisible())}),this._observer.observe(t)),typeof document<"u"&&(this._onVisibilityChange=()=>this._flushIfVisible(),document.addEventListener("visibilitychange",this._onVisibilityChange))}_onScreen=!0;_stale=!1;_observer=null;_onVisibilityChange=null;get isVisible(){let t=typeof document<"u"&&document.visibilityState==="hidden";return this._onScreen&&!t}markStale(){this._stale=!0}dispose(){this._observer?.disconnect(),this._observer=null,this._onVisibilityChange&&typeof document<"u"&&document.removeEventListener("visibilitychange",this._onVisibilityChange),this._onVisibilityChange=null}_flushIfVisible(){!this._stale||!this.isVisible||(this._stale=!1,this._onShow())}};qu();var Yu=class i{_renderer;_camera;_threeScene;_mobjects;_timeline=null;_isPlaying=!1;_currentTime=0;_animationFrameId=null;_backgroundTimerId=null;_lastFrameTime=0;_playPromiseResolve=null;_renderErrorLogged=!1;_disposed=!1;_waitCleanups=[];_activeDragCount=0;_draggableHitTests=new Set;_targetFps=60;_targetFrameTime=1e3/60;_frustumCulling=!0;_frustum=new Yi;_projScreenMatrix=new Dt;static _tempBox3=new re;_autoRender=!0;_pendingRender=!1;_suppressAutoRender=!1;_renderOrderCounter=0;_mobjectOrder=new Map;_foregroundMobjects=new Set;_foregroundOrder=new Map;_zOrderDirty=!1;_stateManager;_multiCamera=null;_container=null;_resizeObserver=null;_resizeRafId=null;_onWindowResize=null;_visibility=null;constructor(t,e={}){let{width:n,height:r,backgroundColor:s=rs().background,frameWidth:o=14,frameHeight:a=8,targetFps:l=60,frustumCulling:c=!0,autoRender:h=!0,backgroundOpacity:d=1,headless:u=!1,autoResize:f=!0,pauseRenderingWhenHidden:p=!0}=e;if(this._targetFps=l,this._targetFrameTime=1e3/l,this._frustumCulling=c,this._autoRender=h,this._threeScene=new ws,u)this._renderer=new oo({width:n??800,height:r??450,backgroundColor:s,backgroundOpacity:d});else{if(!t)throw new Error("container is required for non-headless Scene. Use { headless: true } to create a scene without a DOM container.");let m={width:n,height:r,backgroundColor:s,backgroundOpacity:d,antialias:e.antialias??!0,pixelRatio:e.pixelRatio,maxPixelRatio:e.maxPixelRatio,powerPreference:e.powerPreference,preserveDrawingBuffer:e.preserveDrawingBuffer};this._renderer=new Ul(t,m),this._container=t}let _={frameWidth:o,frameHeight:a,position:[0,0,10]};this._camera=new hc(_);let g=this._renderer.width/this._renderer.height;this._camera.setAspectRatio(g),Lt._rendererWidth=this._renderer.width,Lt._rendererHeight=this._renderer.height,Lt._frameWidth=o,this._mobjects=new Set,this._stateManager=new mc(()=>Array.from(this._mobjects)),this._render(),f&&!u&&this._container&&n==null&&r==null&&this._installAutoResize(),p&&this._installVisibilityGate()}_installVisibilityGate(){this.isHeadless||!this._container||(this._visibility=new Tc(this._container,()=>this._renderSafely()))}get threeScene(){return this._threeScene}get camera(){return this._camera}get renderer(){return this._renderer}get multiCamera(){return this._multiCamera}useMultiCamera(t){if(this._multiCamera=t,t===null){let e=this._renderer.width/this._renderer.height;this._camera.setAspectRatio(e)}return this._render(),this}get isHeadless(){return this._renderer instanceof oo}static createHeadless(t={}){return new i(null,{...t,headless:!0})}get timeline(){return this._timeline}setTimeline(t){this._timeline=t}get isPlaying(){return this._isPlaying}get _hasActiveLoop(){return this._isPlaying||this._waitCleanups.length>0}get isRenderLoopActive(){return this._isPlaying||this._hasActiveLoop&&this._needsPerFrameRendering()}get currentTime(){return this._currentTime}get mobjects(){return this._mobjects}getMobject(t){for(let e of this._mobjects)for(let n of e.getFamily())if(n.userId===t)return n}addForegroundMobject(...t){for(let e of t)if(this._mobjects.has(e)||this.add(e),!this._foregroundMobjects.has(e)){this._foregroundMobjects.add(e);let n=e.getThreeObject(),r=1e4+this._renderOrderCounter++;this._foregroundOrder.set(e,r),n.renderOrder=r,n.traverse(s=>{s.renderOrder=r}),this._zOrderDirty=!0}return this._scheduleRender(),this}add(...t){let e=!1;for(let n of t)if(!this._mobjects.has(n)){this._mobjects.add(n),this._setSceneContextRecursive(n);let r=n.getThreeObject(),s=this._renderOrderCounter++;this._mobjectOrder.set(n,s),this._zOrderDirty=!0,r.renderOrder=s,r.traverse(o=>{o.renderOrder=s;let a=o;if(a.material){let l=Array.isArray(a.material)?a.material:[a.material];for(let c of l)fu(c)}}),!e&&n.getFamily().some(o=>o.zIndex!==0)&&(e=!0),this._isInSceneGraph(r)||this._threeScene.add(r),n._applyMaskToThree(),this._awaitAsyncRenders(n),n.createdAtBeginning=!0}return e&&this._syncRenderOrders(),this._scheduleRender(),this}remove(...t){for(let e of t)if(this._mobjects.has(e)){this._mobjects.delete(e),this._mobjectOrder.delete(e),this._foregroundMobjects.delete(e),this._foregroundOrder.delete(e),this._zOrderDirty=!0;let n=e.getThreeObject();n.parent===this._threeScene&&this._threeScene.remove(n);let r=e.getMask();if(r){let s=r._threeObject;s&&s.parent===this._threeScene&&this._threeScene.remove(s)}}return this._autoRender&&this._render(),this}_setSceneContextRecursive(t){t._setSceneContext(this._renderer.width,this._renderer.height,this._camera.frameWidth);for(let e of t.children)this._setSceneContextRecursive(e)}_isInSceneGraph(t){let e=t.parent;for(;e;){if(e===this._threeScene)return!0;e=e.parent}return!1}clear({render:t=!0}={}){for(let e of this._mobjects){let n=e.getThreeObject();this._threeScene.remove(n),e.dispose()}for(this._mobjects.clear(),this._mobjectOrder.clear(),this._foregroundMobjects.clear(),this._foregroundOrder.clear(),this._renderOrderCounter=0,this._zOrderDirty=!1;this._threeScene.children.length>0;)this._threeScene.remove(this._threeScene.children[0]);return t&&this._autoRender&&this._render(),this}_collectAllAnimations(t){let e=[];for(let n of t)e.push(n),n instanceof fc&&e.push(...this._collectAllAnimations(n.animations));return e}async _runAnimations(t,e){let n=this._collectAllAnimations(t);this._cancelPendingRender(),this._suppressAutoRender=!0;try{let r=[],s=o=>{let a=o;typeof a.waitForRender=="function"&&r.push(a.waitForRender().catch(()=>{}));for(let l of o.children)s(l)};for(let o of n)s(o.mobject);r.length>0&&await Promise.all(r);for(let o of n)o.mobject._dirty&&(o.mobject._syncToThree(),o.mobject._dirty=!1);for(let o of t)o.begin();for(let o of n)this._mobjects.has(o.mobject)||this.add(o.mobject);this._timeline=new pc,e(this._timeline),this._timeline.play(),this._isPlaying=!0,this._currentTime=0,this._startRenderLoop()}finally{this._suppressAutoRender=!1,this._cancelPendingRender()}if(!this._disposed){await new Promise(r=>{this._playPromiseResolve=r});for(let r of n)r.cleanUpFromScene(this)}}async play(...t){if(t.length!==0)return this._runAnimations(t,e=>{e.addParallel(t)})}async playWithTimestamps(t){if(t.length===0)return;for(let{start:n,end:r}of t){if(!Number.isFinite(n)||!Number.isFinite(r))throw new Error(`Invalid animation timing: start and end must be finite (got start=${n}, end=${r})`);if(r<=n)throw new Error(`Invalid animation timing: end (${r}) must be greater than start (${n})`);if(n<0)throw new Error(`Invalid animation timing: start (${n}) must be >= 0`)}for(let{animation:n,start:r,end:s}of t)Object.defineProperty(n,"duration",{value:s-r,writable:!0,configurable:!0});let e=t.map(n=>n.animation);return this._runAnimations(e,n=>{for(let{animation:r,start:s}of t)n.add(r,s)})}async playAll(...t){return this.play(...t)}async wait(t=1){if(!this._disposed)return this._cancelPendingRender(),new Promise(e=>{let n=performance.now(),r=n,s=null,o=null,a=!1,l=()=>{if(a)return;a=!0,s!==null&&cancelAnimationFrame(s),o!==null&&clearInterval(o);let d=this._waitCleanups.indexOf(l);d>=0&&this._waitCleanups.splice(d,1),e()};if(this._waitCleanups.push(l),!this._needsPerFrameRendering()){if(this._render(),t>86400)return;o=setTimeout(()=>{l()},t*1e3);return}let c=d=>{if(a||this._disposed){l();return}if((d-n)/1e3>=t){let p=(d-r)/1e3;if(p>0){for(let _ of this._mobjects)_.update(p);this._render()}l();return}let f=(d-r)/1e3;r=d;for(let p of this._mobjects)p.update(f);this._render()},h=d=>{c(d),a||(s=requestAnimationFrame(h))};s=requestAnimationFrame(h),o=setInterval(()=>{if(a)return;let d=performance.now();d-r>200&&c(d)},100)})}seek(t){return this._timeline&&(this._timeline.seek(t),this._currentTime=t,this.updateMobjects(0),this._render()),this}pause(){return this._isPlaying=!1,this._timeline&&this._timeline.pause(),this}resume(){return this._timeline&&!this._timeline.isFinished()&&(this._isPlaying=!0,this._timeline.play(),this._startRenderLoop()),this}stop(){return this._isPlaying=!1,this._currentTime=0,this._timeline&&this._timeline.reset(),this._stopRenderLoop(),this}_awaitAsyncRenders(t){let e=t;typeof e.waitForRender=="function"&&(typeof e.isRendering!="function"||e.isRendering())&&e.waitForRender().then(()=>{this._scheduleRender()}).catch(r=>{tn.warn("Scene: async mobject render failed for",e.constructor.name,r)});for(let n of t.children)this._awaitAsyncRenders(n)}updateMobjects(t=0){if(this._mobjects)for(let e of[...this._mobjects])e.update(t)}renderIfVisible(){this._visibility&&!this._visibility.isVisible?this._visibility.markStale():this.render()}_needsPerFrameRendering(){for(let t of this._mobjects)for(let e of t.getFamily())if(e.hasUpdaters()&&!e.isUpdatingSuspended())return!0;return!1}_scheduleRender(){!this._autoRender||this._disposed||this._suppressAutoRender||this._pendingRender||(this._pendingRender=!0,queueMicrotask(()=>{this._pendingRender&&(this._pendingRender=!1,!(this._suppressAutoRender||this._disposed)&&this._render())}))}_cancelPendingRender(){this._pendingRender=!1}_render(){if(this._disposed)return;(this._syncDirtyMobjects()||this._zOrderDirty)&&this._syncRenderOrders(),this._frustumCulling&&this._updateFrustum(),this._multiCamera!==null&&!this.isHeadless?this._renderMultiCamera():this._renderer.render(this._threeScene,this._camera.getCamera())}_renderMultiCamera(){let t=this._multiCamera;if(t===null)return;let e=this._renderer.getThreeRenderer();if(e.getContext().isContextLost())return;let n=this._renderer.width,r=this._renderer.height;e.setScissorTest(!1),e.setViewport(0,0,n,r),e.clear();try{t.render(e,this._threeScene,n,r)}finally{e.setScissorTest(!1),e.setViewport(0,0,n,r)}}_syncDirtyMobjects(){let t=!1;for(let e of this._mobjects)e._dirty&&(t=!0,e._syncToThree(),e._dirty=!1,this._onMobjectSynced(e));return t}_onMobjectSynced(t){let e=t._threeObject;e&&e.traverse(n=>{let r=n;if(r.material){let s=Array.isArray(r.material)?r.material:[r.material];for(let o of s)fu(o)}})}_stampOwnRenderOrder(t,e){let n=t._threeObject;if(!n)return;let r=new Set;for(let o of t.children)o._threeObject&&r.add(o._threeObject);let s=o=>{let a=typeof o.userData.renderOrderOffset=="number"?o.userData.renderOrderOffset:0;o.renderOrder=e+a;for(let l of o.children)r.has(l)||s(l)};s(n)}_syncRenderOrders(){if(this._zOrderDirty=!1,this._mobjects.size===0)return;let t=[],e=[],n=0,r=(a,l,c,h)=>{let d=a.zIndex!==0?a.zIndex:l,u={mob:a,zIndex:d,seq:n++,fgBase:h};c?e.push(u):t.push(u);for(let f of a.children)r(f,d,c,h)},s=Array.from(this._mobjects).sort((a,l)=>(this._mobjectOrder.get(a)??0)-(this._mobjectOrder.get(l)??0));for(let a of s){let l=this._foregroundMobjects.has(a),c=this._foregroundOrder.get(a)??1e4;r(a,a.zIndex,l,c)}if(t.some(a=>a.zIndex!==0)){t.sort((a,l)=>a.zIndex-l.zIndex||a.seq-l.seq);for(let a=0;a<t.length;a++)this._stampOwnRenderOrder(t[a].mob,a)}else{let a=0;for(let l of s){if(this._foregroundMobjects.has(l))continue;let c=a++,h=l._threeObject;h&&h.traverse(d=>{let u=typeof d.userData.renderOrderOffset=="number"?d.userData.renderOrderOffset:0;d.renderOrder=c+u})}}if(e.length>0)if(e.some(l=>l.zIndex!==0)){e.sort((l,c)=>l.zIndex-c.zIndex||l.fgBase-c.fgBase||l.seq-c.seq);for(let l=0;l<e.length;l++)this._stampOwnRenderOrder(e[l].mob,1e4+l)}else for(let l of s){if(!this._foregroundMobjects.has(l))continue;let c=this._foregroundOrder.get(l)??1e4,h=l._threeObject;h&&h.traverse(d=>{let u=typeof d.userData.renderOrderOffset=="number"?d.userData.renderOrderOffset:0;d.renderOrder=c+u})}}_updateFrustum(){let t=this._camera.getCamera();this._projScreenMatrix.multiplyMatrices(t.projectionMatrix,t.matrixWorldInverse),this._frustum.setFromProjectionMatrix(this._projScreenMatrix)}isInView(t){if(!this._frustumCulling)return!0;if(t instanceof Wt&&t.geometry?.boundingSphere){t.geometry.boundingSphere||t.geometry.computeBoundingSphere();let e=t.geometry.boundingSphere.clone();return e.applyMatrix4(t.matrixWorld),this._frustum.intersectsSphere(e)}return i._tempBox3.setFromObject(t),this._frustum.intersectsBox(i._tempBox3)}_checkFinished(){this._timeline&&this._timeline.isFinished()&&(this._isPlaying=!1,this._stopRenderLoop(),this._playPromiseResolve&&(this._playPromiseResolve(),this._playPromiseResolve=null))}_tickFrame(t){this._timeline&&(this._timeline.update(t),this._currentTime=this._timeline.getCurrentTime()),this._camera.updateFrame(t),this._multiCamera!==null&&this._multiCamera.update(t),this.updateMobjects(t),this._visibility&&!this._visibility.isVisible?this._visibility.markStale():this._renderSafely(),this._checkFinished()}_renderSafely(){try{this._render()}catch(t){this._renderErrorLogged||(tn.error("Scene: render error during animation frame:",t),this._renderErrorLogged=!0)}}_startRenderLoop(){if(this._renderErrorLogged=!1,this._animationFrameId!==null||this.isHeadless&&this._backgroundTimerId!==null)return;if(this._lastFrameTime=performance.now(),this.isHeadless){this._backgroundTimerId=setInterval(()=>{if(!(!this._isPlaying||!this._timeline))try{let e=performance.now(),n=(e-this._lastFrameTime)/1e3;this._lastFrameTime=e,this._tickFrame(n)}catch(e){tn.error("Scene: headless render loop error, stopping:",e),this._stopRenderLoop(),this._isPlaying=!1,this._playPromiseResolve&&(this._playPromiseResolve(),this._playPromiseResolve=null)}},16);return}let t=e=>{if(this._isPlaying)this._animationFrameId=requestAnimationFrame(t);else{this._animationFrameId=null;return}let n=e-this._lastFrameTime;if(n<this._targetFrameTime*.9)return;let r=n/1e3;this._lastFrameTime=e,this._tickFrame(r)};this._animationFrameId=requestAnimationFrame(t),this._backgroundTimerId===null&&(this._backgroundTimerId=setInterval(()=>{if(!this._isPlaying||!this._timeline)return;let e=performance.now(),n=e-this._lastFrameTime;if(n>200){let r=n/1e3;this._lastFrameTime=e,this._tickFrame(r)}},100))}_stopRenderLoop(){this._animationFrameId!==null&&(typeof cancelAnimationFrame<"u"&&cancelAnimationFrame(this._animationFrameId),this._animationFrameId=null),this._backgroundTimerId!==null&&(clearInterval(this._backgroundTimerId),this._backgroundTimerId=null)}batch(t){let e=this._autoRender;this._autoRender=!1;try{t()}finally{this._autoRender=e,this._syncDirtyMobjects(),this._render()}}setTargetFps(t){return this._targetFps=Math.max(1,Math.min(120,t)),this._targetFrameTime=1e3/this._targetFps,this}getTargetFps(){return this._targetFps}setFrustumCulling(t){return this._frustumCulling=t,this}resize(t,e){this._renderer.resize(t,e);let n=t/e;this._camera.setAspectRatio(n),Lt._rendererWidth=t,Lt._rendererHeight=e;for(let r of this._mobjects)this._setSceneContextRecursive(r);return this._render(),this}setFrameAspect(t,e){if(!(t>0)||!(e>0))throw new Error(`setFrameAspect requires positive dimensions, received ${t}x${e}.`);return this.resize(t,e)}_installAutoResize(){if(typeof window>"u"||!this._container)return;let t=()=>{if(this._resizeRafId=null,this._disposed||!this._container)return;let n=Math.round(this._container.clientWidth),r=Math.round(this._container.clientHeight);n<=0||r<=0||n===this._renderer.width&&r===this._renderer.height||this.resize(n,r)},e=()=>{this._resizeRafId===null&&(this._resizeRafId=requestAnimationFrame(t))};typeof ResizeObserver<"u"&&(this._resizeObserver=new ResizeObserver(e),this._resizeObserver.observe(this._container)),this._onWindowResize=e,window.addEventListener("resize",this._onWindowResize),window.addEventListener("orientationchange",this._onWindowResize)}_disposeAutoResize(){this._resizeRafId!==null&&(cancelAnimationFrame(this._resizeRafId),this._resizeRafId=null),this._resizeObserver&&(this._resizeObserver.disconnect(),this._resizeObserver=null),this._onWindowResize&&typeof window<"u"&&(window.removeEventListener("resize",this._onWindowResize),window.removeEventListener("orientationchange",this._onWindowResize)),this._onWindowResize=null}getCanvas(){return this._renderer.getCanvas()}getContainer(){if(this.isHeadless)throw new Error("getContainer() is not available in headless mode. Create a Scene with a container for rendering.");let t=this._renderer.getCanvas();if(!t.parentElement)throw new Error("Scene canvas is not attached to a container");return t.parentElement}getWidth(){return this._renderer.width}getHeight(){return this._renderer.height}get backgroundColor(){let t=this._renderer.backgroundColor;return t instanceof it?t:new it(t)}set backgroundColor(t){this._renderer.backgroundColor=t}get backgroundOpacity(){return this._renderer.backgroundOpacity}set backgroundOpacity(t){this._renderer.backgroundOpacity=t}getTimelineDuration(){return this._timeline?.getDuration()??0}get stateManager(){return this._stateManager}saveState(t){return this._stateManager.save(t)}undo(){let t=this._stateManager.undo();return t&&this._autoRender&&this._render(),t}redo(){let t=this._stateManager.redo();return t&&this._autoRender&&this._render(),t}getState(t){return this._stateManager.getState(t)}setState(t){this._stateManager.setState(t),this._autoRender&&this._render()}autoZoom(t,e=.15){return this._camera.frame.autoZoom(t,e),this._scheduleRender(),this}get isDraggingMobject(){return(this._activeDragCount??0)>0}_beginMobjectDrag(){this._activeDragCount=(this._activeDragCount??0)+1}_endMobjectDrag(){this._activeDragCount=Math.max(0,(this._activeDragCount??0)-1)}_registerDraggableHitTest(t){return this._draggableHitTests||(this._draggableHitTests=new Set),this._draggableHitTests.add(t),()=>{this._draggableHitTests?.delete(t)}}_hitTestDraggable(t,e){if(!this._draggableHitTests)return!1;for(let n of this._draggableHitTests)if(n(t,e))return!0;return!1}render(){this._render()}exportPNG(){if(this.isHeadless)throw new Error("exportPNG() is not available in headless mode. Create a Scene with a container for rendering and exporting.");return this.render(),this._renderer.getCanvas().toDataURL("image/png")}dispose(){if(!this._disposed){this._disposed=!0,this._disposeAutoResize(),this._visibility?.dispose(),this._visibility=null,this._stopRenderLoop(),this._isPlaying=!1,this._playPromiseResolve&&(this._playPromiseResolve(),this._playPromiseResolve=null);for(let t of[...this._waitCleanups])t();this._waitCleanups.length=0;for(let t of this._mobjects)t.dispose();this._mobjects.clear(),this._renderer.dispose(),this._timeline=null,this._activeDragCount=0,this._draggableHitTests.clear()}}};function Zu(i,t){let e=t[0]-i[0],n=t[1]-i[1],r=t[2]-i[2];return Math.sqrt(e*e+n*n+r*r)}function dg(i,t){let e=Zu(i,t);return e===0?[1,0,0]:[(t[0]-i[0])/e,(t[1]-i[1])/e,(t[2]-i[2])/e]}function fg(i,t){return Math.atan2(t[1]-i[1],t[0]-i[0])}function pg(i,t){return[(i[0]+t[0])/2,(i[1]+t[1])/2,(i[2]+t[2])/2]}function mg(i,t,e){return[i[0]+(t[0]-i[0])*e,i[1]+(t[1]-i[1])*e,i[2]+(t[2]-i[2])*e]}var $u=class i extends Lt{_start;_end;constructor(t={}){super();let{start:e=[0,0,0],end:n=[1,0,0],color:r=gn,strokeWidth:s=3}=t;this._start=[...e],this._end=[...n],this.color=r,this.fillOpacity=0,this.strokeWidth=s,this._generatePoints()}_generatePoints(){let[t,e,n]=this._start,[r,s,o]=this._end,a=r-t,l=s-e,c=o-n,h=[t+a/3,e+l/3,n+c/3],d=[t+2*a/3,e+2*l/3,n+2*c/3];this.setPoints3D([[...this._start],h,d,[...this._end]])}getStart(){let t=this._points3D.length>=4?this._points3D[0]:this._start,e=this._worldMatrix(),n=new w(t[0],t[1],t[2]).applyMatrix4(e);return[n.x,n.y,n.z]}setStart(t){return this._start=[...t],this._generatePoints(),this}getEnd(){let t=this._points3D.length>=4?this._points3D[this._points3D.length-1]:this._end,e=this._worldMatrix(),n=new w(t[0],t[1],t[2]).applyMatrix4(e);return[n.x,n.y,n.z]}setEnd(t){return this._end=[...t],this._generatePoints(),this}getLength(){return Zu(this.getStart(),this.getEnd())}getMidpoint(){return pg(this.getStart(),this.getEnd())}getDirection(){return dg(this.getStart(),this.getEnd())}getAngle(){return fg(this.getStart(),this.getEnd())}pointAlongPath(t){return mg(this.getStart(),this.getEnd(),t)}copy(){this.normalizeTransform();let t=new i({start:this.getStart(),end:this.getEnd(),color:this.color,strokeWidth:this.strokeWidth});return this._copyBaseAttributesInto(t,{copyPosition:!1}),t}};function gg(i){let t=0,e=i.length;for(let n=0;n<e;n++){let r=(n+1)%e;t+=i[n][0]*i[r][1]-i[r][0]*i[n][1]}return t/2}var Ju=class i extends Lt{_vertices;_closed;_holes;constructor(t){super();let{vertices:e,color:n=ql,fillOpacity:r=0,strokeWidth:s=Hm,closed:o=!0,holes:a=[]}=t;if(!e||e.length<2)throw new Error("Polygon requires at least 2 vertices");this._vertices=e.map(l=>[...l]),this._closed=o,this._holes=a.map(l=>l.map(c=>[...c])),this.color=n,this.fillOpacity=r,this.strokeWidth=s,this._generatePoints()}static _buildRingPoints(t,e){let n=[],r=(s,o,a)=>{let l=o[0]-s[0],c=o[1]-s[1],h=o[2]-s[2];a&&n.push([...s]),n.push([s[0]+l/3,s[1]+c/3,s[2]+h/3]),n.push([s[0]+2*l/3,s[1]+2*c/3,s[2]+2*h/3]),n.push([...o])};for(let s=0;s<t.length-1;s++)r(t[s],t[s+1],s===0);return e&&t.length>2&&r(t[t.length-1],t[0],!1),n}_generatePoints(){let t=i._buildRingPoints(this._vertices,this._closed);if(this._holes.length===0||!this._closed){this.setBaseSubpathLengths(void 0),this.setPoints3D(t);return}let e=Math.sign(gg(this._vertices)),n=[...t],r=[t.length];for(let s of this._holes){if(s.length<3)continue;let o=Math.sign(gg(s))===e?[...s].reverse():s,a=i._buildRingPoints(o,!0);n.push(...a),r.push(a.length)}this.setBaseSubpathLengths(r.length>1?r:void 0),this.setPoints3D(n)}getHoles(){return this._holes.map(t=>t.map(e=>[...e]))}getVertices(){return this._vertices.map(t=>[...t])}setVertices(t){if(t.length<2)throw new Error("Polygon requires at least 2 vertices");return this._vertices=t.map(e=>[...e]),this._generatePoints(),this}isClosed(){return this._closed}setClosed(t){return this._closed=t,this._generatePoints(),this}getVertexCount(){return this._vertices.length}getVertex(t){if(t<0||t>=this._vertices.length)throw new Error(`Vertex index ${t} out of bounds`);return[...this._vertices[t]]}setVertex(t,e){if(t<0||t>=this._vertices.length)throw new Error(`Vertex index ${t} out of bounds`);return this._vertices[t]=[...e],this._generatePoints(),this}getCentroid(){if(this._vertices.length===0)return[0,0,0];let t=0,e=0,n=0;for(let r of this._vertices)t+=r[0],e+=r[1],n+=r[2];return[t/this._vertices.length,e/this._vertices.length,n/this._vertices.length]}getSignedArea(){if(this._vertices.length<3||!this._closed)return 0;let t=0,e=this._vertices.length;for(let n=0;n<e;n++){let r=(n+1)%e;t+=this._vertices[n][0]*this._vertices[r][1],t-=this._vertices[r][0]*this._vertices[n][1]}return t/2}getArea(){return Math.abs(this.getSignedArea())}getPerimeter(){if(this._vertices.length<2)return 0;let t=0,e=this._vertices.length;for(let n=0;n<e;n++){let r=this._closed?(n+1)%e:n+1;if(r>=e)break;let s=this._vertices[r][0]-this._vertices[n][0],o=this._vertices[r][1]-this._vertices[n][1],a=this._vertices[r][2]-this._vertices[n][2];t+=Math.sqrt(s*s+o*o+a*a)}return t}copy(){let t=new i({vertices:this._vertices,closed:this._closed,color:this.color,fillOpacity:this.fillOpacity,strokeWidth:this.strokeWidth,holes:this._holes});return this._copyBaseAttributesInto(t,{copyChildren:!1,copyPosition:!1}),t}};function _g(){let i=new ae,t=new Float32Array([-1,-1,0,1,-1,0,1,1,0,-1,1,0]),e=new Uint16Array([0,1,2,0,2,3]);return i.setAttribute("position",new oe(t,3)),i.setIndex(new oe(e,1)),i}var FS=`
uniform float uRadius;
varying vec2 vLocalPos;

void main() {
  vLocalPos = position.xy;
  vec3 scaled = vec3(position.xy * max(uRadius, 0.0), position.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(scaled, 1.0);
}
`,OS=`
uniform vec3 uColor;
uniform float uOpacity;
uniform float uGlowFactor;

varying vec2 vLocalPos;

void main() {
  float r = length(vLocalPos);
  if (r >= 1.0) discard;

  // Signature 3b1b luminous radial falloff:
  // Combines pow(1 - r, glowFactor) with a soft Gaussian halo and smooth edge
  // taper to zero at r = 1.0 so the quad boundary is never visible.
  float t = max(0.0, 1.0 - r);
  float gf = max(uGlowFactor, 0.01);
  float radial = pow(t, gf);
  float halo = exp(-r * r * (1.5 + gf * 1.5)) * smoothstep(1.0, 0.72, r);
  float intensity = clamp(mix(halo, radial, 0.65), 0.0, 1.0);

  // Subtle hot luminous center
  float coreBoost = pow(t, max(gf * 2.5, 2.0)) * 0.35;
  vec3 col = mix(uColor, vec3(1.0), coreBoost);

  float alpha = intensity * uOpacity;
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}
`,NS=`
uniform float uRadius;
varying vec2 vLocalPos;

void main() {
  // Slight quad padding (1.2x) guarantees 1-physical-pixel fwidth AA never clips at r = 1
  vec2 padded = position.xy * 1.2;
  vLocalPos = padded;
  vec3 scaled = vec3(padded * max(uRadius, 0.0), position.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(scaled, 1.0);
}
`,US=`
uniform vec3 uColor;
uniform float uOpacity;
uniform vec3 uStrokeColor;
uniform float uStrokeRatio;

varying vec2 vLocalPos;

void main() {
  float r = length(vLocalPos);
  // Exact 1-physical-pixel analytic AA via screen-space derivative
  float aa = max(fwidth(r), 1e-4);
  float alpha = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  if (alpha < 0.002) discard;

  vec3 col = uColor;
  if (uStrokeRatio > 0.001) {
    float innerEdge = 1.0 - clamp(uStrokeRatio, 0.0, 1.0);
    float ringMix = smoothstep(innerEdge - aa, innerEdge + aa, r);
    col = mix(uColor, uStrokeColor, ringMix);
  }

  gl_FragColor = vec4(col, alpha * uOpacity);
  #include <colorspace_fragment>
}
`,Ku=class i extends en{_radius;_glowFactor;_additive;_geometry=null;_material=null;constructor(t={}){super();let{center:e,point:n,radius:r=.2,color:s=Op,glowFactor:o=2,opacity:a=1,additive:l=!1}=t,c=n??e??[0,0,0];this.position.set(c[0],c[1],c[2]),this.color=s,this._opacity=Math.max(0,Math.min(1,a)),this._radius=Math.max(0,r),this._glowFactor=Math.max(.01,o),this._additive=l}get radius(){return this._radius}set radius(t){this.setRadius(t)}getRadius(){return this._radius}setRadius(t){return this._radius=Math.max(0,t),this._syncUniformsIfReady(),this._markDirty(),this}get glowFactor(){return this._glowFactor}set glowFactor(t){this.setGlowFactor(t)}getGlowFactor(){return this._glowFactor}setGlowFactor(t){return this._glowFactor=Math.max(.01,t),this._syncUniformsIfReady(),this._markDirty(),this}get additive(){return this._additive}setAdditive(t){return this._additive=t,this._syncUniformsIfReady(),this._markDirty(),this}getShaderMaterial(){return this.getThreeObject(),this._material}setColor(t){return super.setColor(t),this._syncUniformsIfReady(),this}setStrokeOpacity(t){return super.setStrokeOpacity(t),this._syncUniformsIfReady(),this}_syncUniformsIfReady(){let t=this._material;t&&(t.uniforms.uColor.value.set(this.color),t.uniforms.uOpacity.value=this._opacity,t.uniforms.uRadius.value=this._radius,t.uniforms.uGlowFactor.value=this._glowFactor,this._blendModeActive||(t.blending=this._additive?Pi:fn))}_createThreeObject(){this._geometry=_g(),this._material=new xe({vertexShader:FS,fragmentShader:OS,uniforms:{uColor:{value:new it(this.color)},uOpacity:{value:this._opacity},uRadius:{value:this._radius},uGlowFactor:{value:this._glowFactor}},transparent:!0,depthWrite:!1,blending:this._additive?Pi:fn,side:Se,forceSinglePass:!0});let t=new Wt(this._geometry,this._material);return t.frustumCulled=!1,t}_syncMaterialToThree(){this._syncUniformsIfReady()}getCenter(){return this._localToWorld([0,0,0])}getBounds(){let t=this._worldMatrix(),e=this._radius,n=[new w(-e,-e,0).applyMatrix4(t),new w(e,-e,0).applyMatrix4(t),new w(e,e,0).applyMatrix4(t),new w(-e,e,0).applyMatrix4(t)],r=1/0,s=-1/0,o=1/0,a=-1/0,l=1/0,c=-1/0;for(let h of n)h.x<r&&(r=h.x),h.x>s&&(s=h.x),h.y<o&&(o=h.y),h.y>a&&(a=h.y),h.z<l&&(l=h.z),h.z>c&&(c=h.z);return{min:{x:r,y:o,z:l},max:{x:s,y:a,z:c}}}normalizeTransform(t=this._ownMatrix()){let e=new w,n=new Gt,r=new w;t.decompose(e,n,r);let s=(Math.abs(r.x)+Math.abs(r.y))*.5;return s>0&&Math.abs(s-1)>1e-9&&(this._radius*=s),this.position.copy(e),this.rotation.set(0,0,0),this.scaleVector.set(1,1,1),this._syncUniformsIfReady(),this._markDirty(),this}copy(){let t=new i({center:[this.position.x,this.position.y,this.position.z],radius:this._radius,color:this.color,glowFactor:this._glowFactor,opacity:this._opacity,additive:this._additive});return this._copyBaseAttributesInto(t,{copyChildren:!1}),t}become(t){return t===this?this:(super.become(t),t instanceof i&&(this._radius=t._radius,this._glowFactor=t._glowFactor,this._additive=t._additive,this._syncUniformsIfReady(),this._markDirty()),this)}dispose(){super.dispose(),this._geometry=null,this._material=null}},Qu=class i extends en{_radius;_strokeRatio;_strokeColor;_geometry=null;_material=null;constructor(t={}){super();let{center:e,point:n,radius:r=km,color:s=gn,opacity:o=1,strokeRatio:a=0,strokeColor:l}=t,c=n??e??[0,0,0];this.position.set(c[0],c[1],c[2]),this.color=s,this._opacity=Math.max(0,Math.min(1,o)),this._radius=Math.max(0,r),this._strokeRatio=Math.max(0,Math.min(1,a)),this._strokeColor=l??s}get radius(){return this._radius}set radius(t){this.setRadius(t)}getRadius(){return this._radius}setRadius(t){return this._radius=Math.max(0,t),this._syncUniformsIfReady(),this._markDirty(),this}get strokeRatio(){return this._strokeRatio}setStrokeRatio(t){return this._strokeRatio=Math.max(0,Math.min(1,t)),this._syncUniformsIfReady(),this._markDirty(),this}get strokeRingColor(){return this._strokeColor}setStrokeRingColor(t){return this._strokeColor=t,this._syncUniformsIfReady(),this._markDirty(),this}getShaderMaterial(){return this.getThreeObject(),this._material}setColor(t){let e=this._strokeColor===this.color;return super.setColor(t),e&&(this._strokeColor=t),this._syncUniformsIfReady(),this}setStrokeOpacity(t){return super.setStrokeOpacity(t),this._syncUniformsIfReady(),this}_syncUniformsIfReady(){let t=this._material;t&&(t.uniforms.uColor.value.set(this.color),t.uniforms.uOpacity.value=this._opacity,t.uniforms.uRadius.value=this._radius,t.uniforms.uStrokeColor.value.set(this._strokeColor),t.uniforms.uStrokeRatio.value=this._strokeRatio,t.depthWrite=this._opacity>=.99)}_createThreeObject(){this._geometry=_g(),this._material=new xe({vertexShader:NS,fragmentShader:US,uniforms:{uColor:{value:new it(this.color)},uOpacity:{value:this._opacity},uRadius:{value:this._radius},uStrokeColor:{value:new it(this._strokeColor)},uStrokeRatio:{value:this._strokeRatio}},transparent:!0,depthWrite:this._opacity>=.99,side:Se,forceSinglePass:!0});let t=new Wt(this._geometry,this._material);return t.frustumCulled=!1,t}_syncMaterialToThree(){this._syncUniformsIfReady()}getCenter(){return this._localToWorld([0,0,0])}getBounds(){let t=this._worldMatrix(),e=this._radius,n=[new w(-e,-e,0).applyMatrix4(t),new w(e,-e,0).applyMatrix4(t),new w(e,e,0).applyMatrix4(t),new w(-e,e,0).applyMatrix4(t)],r=1/0,s=-1/0,o=1/0,a=-1/0,l=1/0,c=-1/0;for(let h of n)h.x<r&&(r=h.x),h.x>s&&(s=h.x),h.y<o&&(o=h.y),h.y>a&&(a=h.y),h.z<l&&(l=h.z),h.z>c&&(c=h.z);return{min:{x:r,y:o,z:l},max:{x:s,y:a,z:c}}}normalizeTransform(t=this._ownMatrix()){let e=new w,n=new Gt,r=new w;t.decompose(e,n,r);let s=(Math.abs(r.x)+Math.abs(r.y))*.5;return s>0&&Math.abs(s-1)>1e-9&&(this._radius*=s),this.position.copy(e),this.rotation.set(0,0,0),this.scaleVector.set(1,1,1),this._syncUniformsIfReady(),this._markDirty(),this}copy(){let t=new i({center:[this.position.x,this.position.y,this.position.z],radius:this._radius,color:this.color,opacity:this._opacity,strokeRatio:this._strokeRatio,strokeColor:this._strokeColor});return this._copyBaseAttributesInto(t,{copyChildren:!1}),t}become(t){return t===this?this:(super.become(t),t instanceof i&&(this._radius=t._radius,this._strokeRatio=t._strokeRatio,this._strokeColor=t._strokeColor,this._syncUniformsIfReady(),this._markDirty()),this)}dispose(){super.dispose(),this._geometry=null,this._material=null}};var PP=["--ew-fg:var(--foreground,#1f1e1c)","--ew-muted:var(--muted-foreground,#6e6b64)","--ew-surface:var(--card,rgba(24,24,27,.024))","--ew-surface-subtle:color-mix(in oklab,var(--foreground,#1f1e1c) 3%,transparent)","--ew-control-bg:color-mix(in oklab,var(--foreground,#1f1e1c) 4.5%,transparent)","--ew-control-active:var(--popover,#ffffff)","--ew-border:var(--border,rgba(24,24,27,.09))","--ew-border-strong:color-mix(in oklab,var(--foreground,#1f1e1c) 18%,transparent)","--ew-halo:var(--card,#ffffff)","--ew-blue:#2563a8","--ew-blue-bg:rgba(37,99,168,.09)","--ew-blue-bd:rgba(37,99,168,.36)","--ew-gold:#b86b14","--ew-gold-bg:rgba(184,107,20,.10)","--ew-gold-bd:rgba(184,107,20,.38)","--ew-peach:#b85b22","--ew-peach-bg:rgba(184,91,34,.09)","--ew-peach-bd:rgba(184,91,34,.35)","--ew-green:#2d7a36","--ew-green-bg:rgba(45,122,54,.09)","--ew-green-bd:rgba(45,122,54,.35)","--ew-rose:#bf365e","--ew-rose-bg:rgba(191,54,94,.09)","--ew-rose-bd:rgba(191,54,94,.36)"].join(";"),IP=["--background:transparent","--foreground:#1f1e1c","--muted-foreground:#6e6b64","--card:#ffffff","--popover:#ffffff","--border:rgba(24,24,27,.11)","--accent:rgba(24,24,27,.06)","--primary:#2563a8","--primary-foreground:#ffffff"].join(";"),LP=["--background:transparent","--foreground:#eceae4","--muted-foreground:#9c988f","--card:#201f1d","--popover:#282725","--border:rgba(255,255,255,.10)","--accent:rgba(255,255,255,.08)","--primary:#89b4fa","--primary-foreground:#161618"].join(";");var xg=Object.freeze({scheme:"dark",isDark:!0,bg:"#201f1d",surface:"#282725",text:"#eceae4",muted:"#9c988f",border:"#363533",grid:"#3c3b38",blue:"#89b4fa",gold:"#e5c158",peach:"#fab387",green:"#a6e3a1",rose:"#f38ba8"}),BS=Object.freeze({scheme:"light",isDark:!1,bg:"#ffffff",surface:"#f7f6f3",text:"#1f1e1c",muted:"#6e6b64",border:"#e3e3e1",grid:"#dcdbd8",blue:"#2563a8",gold:"#b86b14",peach:"#b85b22",green:"#2d7a36",rose:"#bf365e"});function cr(i){return Math.max(0,Math.min(255,Math.round(i)))}function td(i){return cr(i).toString(16).padStart(2,"0")}function wc(i,t,e){return`#${td(i)}${td(t)}${td(e)}`}function lr(i){let t=i.trim().toLowerCase();if(!t||t==="transparent"||t==="none")return{r:0,g:0,b:0,a:0};if(t.startsWith("#")){let n=t.slice(1);if(n.length===3||n.length===4){let r=parseInt(n[0]+n[0],16),s=parseInt(n[1]+n[1],16),o=parseInt(n[2]+n[2],16),a=n.length===4?parseInt(n[3]+n[3],16)/255:1;if(!Number.isNaN(r)&&!Number.isNaN(s)&&!Number.isNaN(o)&&!Number.isNaN(a))return{r,g:s,b:o,a}}else if(n.length===6||n.length===8){let r=parseInt(n.slice(0,2),16),s=parseInt(n.slice(2,4),16),o=parseInt(n.slice(4,6),16),a=n.length===8?parseInt(n.slice(6,8),16)/255:1;if(!Number.isNaN(r)&&!Number.isNaN(s)&&!Number.isNaN(o)&&!Number.isNaN(a))return{r,g:s,b:o,a}}return null}let e=t.match(/^rgba?\(\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/);if(e){let n=c=>c.endsWith("%")?parseFloat(c)/100*255:parseFloat(c),r=c=>c?c.endsWith("%")?parseFloat(c)/100:parseFloat(c):1,s=n(e[1]),o=n(e[2]),a=n(e[3]),l=r(e[4]);if(!Number.isNaN(s)&&!Number.isNaN(o)&&!Number.isNaN(a)&&!Number.isNaN(l))return{r:cr(s),g:cr(o),b:cr(a),a:Math.max(0,Math.min(1,l))}}return null}function yg(i,t){let e=Math.max(0,Math.min(1,i.a));return{r:cr(i.r*e+t.r*(1-e)),g:cr(i.g*e+t.g*(1-e)),b:cr(i.b*e+t.b*(1-e)),a:1}}function Ac(i){let t=e=>{let n=e/255;return n<=.03928?n/12.92:Math.pow((n+.055)/1.055,2.4)};return .2126*t(i.r)+.7152*t(i.g)+.0722*t(i.b)}var ed;function vg(i){if(typeof document>"u")return null;let t=i.trim();if(!t)return null;try{if(ed===void 0){let r=document.createElement("canvas");r.width=1,r.height=1,ed=r.getContext("2d",{willReadFrequently:!0})}let e=ed;if(!e)return null;e.clearRect(0,0,1,1),e.fillStyle="rgba(0, 0, 0, 0)",e.fillStyle=t,e.fillRect(0,0,1,1);let n=e.getImageData(0,0,1,1).data;return{r:n[0],g:n[1],b:n[2],a:n[3]/255}}catch{return null}}function fi(i,t,e){if(!i||!i.trim())return e;let n=lr(t)??{r:32,g:31,b:29,a:1},r=lr(i)??vg(i);if(!r||r.a<=.004)return e;let s=r.a<.996?yg(r,n):r;return wc(s.r,s.g,s.b)}function nd(i){if(!i)return null;for(let t of["data-etude-scheme","data-theme","data-scheme"]){let e=i.getAttribute(t)?.trim().toLowerCase();if(e==="light"||e==="dark")return e}return null}function kS(i){if(typeof window>"u"||typeof document>"u")return null;let t=[],e=i??null;for(;e;)t.push(e),e=e.parentElement;document.body&&!t.includes(document.body)&&t.push(document.body),document.documentElement&&!t.includes(document.documentElement)&&t.push(document.documentElement);for(let n of t){if(!n)continue;let r=window.getComputedStyle(n).backgroundColor,s=lr(r);if(s&&s.a>.15)return s}return null}function HS(i){if(typeof document>"u"||typeof window>"u")return{scheme:"dark",hostBg:null};let t=document.documentElement,e=kS(i),n=nd(i)??nd(t)??nd(document.body);if(n)return{scheme:n,hostBg:e};try{let s=new URLSearchParams(window.location.search).get("theme")?.toLowerCase();if(s==="light"||s==="dark")return{scheme:s,hostBg:e}}catch{}if(i?.classList.contains("light")||t.classList.contains("light"))return{scheme:"light",hostBg:e};if(e){let s=Ac(e);if(s>.5)return{scheme:"light",hostBg:e};if(s<.4)return{scheme:"dark",hostBg:e}}let r=window.getComputedStyle(i??t).colorScheme?.trim().toLowerCase();if(r==="light")return{scheme:"light",hostBg:e};if(r==="dark")return{scheme:"dark",hostBg:e};if(typeof window.matchMedia=="function"){if(window.matchMedia("(prefers-color-scheme: light)").matches)return{scheme:"light",hostBg:e};if(window.matchMedia("(prefers-color-scheme: dark)").matches)return{scheme:"dark",hostBg:e}}return i?.classList.contains("dark")||t.classList.contains("dark")?{scheme:"dark",hostBg:e}:{scheme:"dark",hostBg:e}}function pi(i,t){for(let e of t){let n=i.getPropertyValue(e).trim();if(n)return n}return""}function id(i){if(typeof document>"u"||typeof window>"u")return{...xg};let{scheme:t,hostBg:e}=HS(i),n=t==="dark",r=n?xg:BS,s=i??document.documentElement,o=window.getComputedStyle(s),a=r.bg;if(e&&e.a>.85){let T=Ac(e);(n?T<.45:T>.55)&&(a=wc(e.r,e.g,e.b))}else for(let T of["--background","--ew-halo","--card"]){let C=o.getPropertyValue(T).trim();if(!C)continue;let y=lr(C)??vg(C);if(!y||y.a<=.85)continue;let A=Ac(y);if(n?A<.45:A>.55){a=wc(y.r,y.g,y.b);break}}let l=fi(pi(o,["--ew-text","--ew-fg","--foreground"]),a,r.text),c=lr(l);if(c){let T=Ac(c);(n&&T<.25||!n&&T>.65)&&(l=r.text)}let h=fi(pi(o,["--ew-muted","--muted-foreground"]),a,r.muted),d=fi(pi(o,["--ew-border","--border"]),a,r.border),u=fi(pi(o,["--ew-surface","--popover","--card"]),a,r.surface),f=fi(pi(o,["--ew-blue","--primary"]),a,r.blue),p=fi(pi(o,["--ew-gold"]),a,r.gold),_=fi(pi(o,["--ew-peach"]),a,r.peach),g=fi(pi(o,["--ew-green"]),a,r.green),m=fi(pi(o,["--ew-rose"]),a,r.rose),M=lr(a)??{r:32,g:31,b:29,a:1},S=lr(l)??{r:236,g:234,b:228,a:1},b=yg({r:S.r,g:S.g,b:S.b,a:n?.16:.14},M),E=wc(b.r,b.g,b.b);return{scheme:t,isDark:n,bg:a,surface:u,text:l,muted:h,border:d,grid:E,blue:f,gold:p,peach:_,green:g,rose:m}}function bg(i){return[i.scheme,i.bg,i.text,i.muted,i.border,i.blue,i.gold,i.peach,i.green,i.rose].join("|")}function zS(i,t){if(typeof document>"u"||typeof window>"u")return()=>{};let e=!1,n=bg(id(t)),r=()=>{if(e)return;let c=id(t),h=bg(c);h!==n&&(n=h,i(c))},s=[];if(typeof MutationObserver<"u"){let c=["class","style","data-theme","data-scheme","data-etude-scheme"],h=new MutationObserver(r);if(h.observe(document.documentElement,{attributes:!0,attributeFilter:c}),s.push(h),document.body){let d=new MutationObserver(r);d.observe(document.body,{attributes:!0,attributeFilter:c}),s.push(d)}if(t&&t!==document.documentElement&&t!==document.body){let d=new MutationObserver(r);d.observe(t,{attributes:!0,attributeFilter:c}),s.push(d)}}let o=()=>{r()};window.addEventListener("etude:theme",o);let a=typeof window.matchMedia=="function"?window.matchMedia("(prefers-color-scheme: dark)"):null,l=()=>r();return a&&(typeof a.addEventListener=="function"?a.addEventListener("change",l):typeof a.addListener=="function"&&a.addListener(l)),()=>{if(!e){e=!0;for(let c of s)c.disconnect();window.removeEventListener("etude:theme",o),a&&(typeof a.removeEventListener=="function"?a.removeEventListener("change",l):typeof a.removeListener=="function"&&a.removeListener(l))}}}var kP=[".ew-manim-stage{position:relative;width:100%;display:block;overflow:hidden;padding:0;margin:8px 0;touch-action:none}",".ew-manim-stage>canvas{display:block;width:100%;height:100%}",".ew-frame>.ew-controls:empty,.ew-frame>.ew-props:empty,.ew-frame>.ew-caption:empty{display:none}",".ew-manim-btn-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}",".ew-manim-btn-group{display:inline-flex;flex-wrap:wrap;align-items:center;gap:6px}"].join("");export{Ku as GlowDot,$u as Line,Ju as Polygon,Yu as Scene,Qu as TrueDot,Lt as VMobject,id as readEtudeManimPalette,zS as watchEtudeTheme};
/*! Bundled license information:

three/build/three.core.js:
three/build/three.module.js:
  (**
   * @license
   * Copyright 2010-2026 Three.js Authors
   * SPDX-License-Identifier: MIT
   *)
*/
