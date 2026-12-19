import {ink,mix,milk} from "./common.js";

export function flora(a) {
  const {v,stage,sp,seed,ent,e,oval,line,poly,wave}=a;
  const wilt=stage==="withered"||a.dead?1:Math.max(0,1-(ent.hp??1));
  const tint=c=>mix(c,"#a47141",wilt*.86);
  const ramp=v.leaf||v.ramp||["#315141","#659346","#9ec95b","#dfed99"];
  const [edge,shade,green,light]=ramp.map(tint);
  // 葉片沿主脈兩側展開，失水時葉尖下垂。
  function leaf(x,y,dx,dy,w) {
    const u=x+dx,k=y+dy+wilt*14,m=x+dx*.55,n=y+dy*.59;
    const nx=dy*w/Math.hypot(dx,dy),ny=-dx*w/Math.hypot(dx,dy);
    poly(green,x,y,m+nx,n+ny,u,k,m-nx,n-ny);
    line(light,x,y,m,n,u,k);
    for(const d of [-1,1]) line(shade,m,n,m+dx*.12+d*nx*.65,n+dy*.12+d*ny*.65);
  }
  if(stage==="seed") {
    oval(48,66,12,9,"#b37842"); line("#704732",38,68,49,67,56,61); return;
  }
  if(sp==="mushroom") {
    const pin=stage==="pin",x=48+Math.round(13*wilt),y=pin?58:42+wilt*11;
    const cap=v.cap_variants[seed%2],colors=cap.ramp.map(tint);
    poly(v.stem[1],x-6,y,x+6,y,59,75,50,79,36,76);
    line(v.stem[0],x+4,y,53,74);
    const w=pin?15:31;
    oval(x,y-4,w,pin?12:22,colors[1]);
    if(cap.dots) for(const [dx,dy] of [[-.57,-.31],[.24,-.6],[.61,-.2],[-.12,-.23]])
      e(x+dx*w,y+dy*w,3,2,colors[3]);
    oval(x,y+6,w,8,v.stem[1]);
    for(let i=-7;i<=7;i+=2) line('#997053',x+i*w/10,y+6,x+i*w/14,y+12-Math.abs(i)*.4);
    e(x,y+10,7,3,v.stem[2]);
    if(stage==="spore") for(let i=0;i<12;i++) e(x+(i%2?1:-1)*(11+i),y+15+i+wave(i,3),1,1,milk);
    return;
  }
  if(sp==="moss") {
    for(let i=0;i<22;i++) {
      const x=19+i*17%59,y=54+Math.floor(i/6)*6;
      if(i%4===0) {line(edge,x,y,x+4,y-23); oval(x+5,y-24,4,6,"#bc873b");}
      oval(x,y,10,8,i%2?green:shade,edge); e(x-2,y-4,3,2,light);
    }
    return;
  }
  if(sp==="leaf_litter") {
    for(let i=0;i<7;i++) leaf(46,70-i*3,(i%2?1:-1)*(36-i*3),-6-i*4,10);
    return;
  }
  const h=({sprout:15,sapling:28,young:37,mature:46})[stage]||51;
  if(sp==="grass") {
    for(let i=-4;i<=4;i++) leaf(48+i*2,78,i*6+wave(3,2),-h+Math.abs(i)*3,4);
    return;
  }
  if(sp==="tree"&&h>20) {
    const y=77-h;
    poly(v.bark[2],30,79,41,69,45,y,52,y,55,68,66,79,50,75,45,80,42,76);
    for(const d of [-1,1]) {
      poly(v.bark[2],48,y+20,48+d*21,y+3,48+d*8,y+20,48,y+26);
      line(v.bark[0],48+d*3,y+25,48+d*5,70,48+d*10,75);
    }
    for(const [i,j] of [[-2,1],[2,1],[0,1],[-1,0],[1,0],[0,-1]]) {
      const x=48+i*h*.22,k=y+j*8+4+wilt*Math.abs(i)*4;
      oval(x,k,h*.36,h*.29,j===1?shade:green,edge);
      for(let n=0;n<6;n++) {
        const u=x-9+n*3,v=k-3+n*7%6;
        line(n%2?light:shade,u,v,u+2,v+2,u+4,v-1);
      }
    }
    return;
  }
  const x=48+wave(2,2)+wilt*16,y=78-h+wilt*11;
  for(let i=-2;i<=2;i++) line(i<0?green:edge,48+i,78,48+i,Math.max(55,y+3),x+i,y);
  for(let i=0;i<(h<20?2:h<40?3:4);i++)
    leaf(48+i*wilt*2,73-i*7,(i%2?1:-1)*Math.min(27,6+h*.67),-h*.34,Math.min(8,2+h*.26));
  if(stage==="bud") oval(x,y,9,12,green);
  if(stage==="bloom"||stage==="withered") {
    const [border,c,l]=v.petal_variants[seed%4].ramp.map(tint);
    for(let i=0;i<6;i++) {
      const t=i*Math.PI/3,u=x+13*Math.cos(t),k=y+13*Math.sin(t)+wilt*9;
      oval(u,k,9,9,c,border); e(u-2,k-3,4,3,l);
    }
    oval(x,y,9,9,v.heart[1],v.heart[0]);
    for(let i=0;i<5;i++) e(x+5*Math.sin(i*1.25),y+5*Math.cos(i*1.25),1,1,v.heart[2]);
  }
  if(stage==="seeding") for(let i=0;i<13;i++) {
    const u=x+14*Math.cos(i*.49),k=y+14*Math.sin(i*.49);
    line(shade,x,y,u,k); oval(u,k,4,4,milk,v.seedhead[1]);
  }
}
