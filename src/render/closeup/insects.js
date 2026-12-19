import {face,ink,milk,mix} from "./common.js";

function wings(a,x,y) {
  const {sp,v,seed,poly,line,e,wave}=a;
  const butterfly=sp==="butterfly";
  const ramp=v.wing_variants?.[seed%3].ramp||["#7597ab",v.wing||"#d2eff0",milk];
  for(const d of [-1,1]) {
    const u=x+d*(butterfly?41:34),t=y-25+wave(12,3);
    if(butterfly) {
      a.oval(x+d*26,y+10,15,16,ramp[0]);
      e(x+d*28,y+9,10,12,ramp[1]);
      e(x+d*31,y+13,5,5,ramp[2]);
      e(x+d*31,y+13,2,2,ramp[0]);
    }
    poly(ramp[0],x,y+7,u,t+24,u+d*2,t+5,u-d*4,t-3,u-d*16,t,x,y-1);
    poly(ramp[1],x,y+4,u-d*4,t+22,u-d*2,t+6,u-d*6,t+2,u-d*14,t+4);
    line(ramp[0],x,y+5,u-d*5,t+5);
    for(let j=0;j<3;j++) e(u-d*5,t+7+j*6,2,2,ramp[2]);
  }
}

export function insect(a) {
  const {sp,v,ent,oval,line,e,r,poly,wave,bob}=a;
  const ant=sp==="ant",bee=sp==="bee",bug=sp==="ladybug",beetle=sp==="beetle";
  const glow=sp==="firefly",aphid=sp==="aphid",gnat=sp==="mosquito";
  const c=v.body?.[1]||"#756076",x=ant||bug||beetle||glow?37:48,y=42+bob;
  const by=60+bob;
  if(bee||gnat||sp==="butterfly") wings(a,x,by-9);
  for(const d of [-1,1]) for(let j=0;j<3;j++) {
    const u=48+d*(16+j*6),k=gnat?5:0;
    for(let i=0;i<2;i++) line(ink,48,by+i,u,by-6+j*4+i,u+d*(5+k),78-j*2,u+d*(9+k),78-j*2);
  }
  if(ant) {
    oval(69,by-5,17,14,c);
    line(v.body[2],68,by-17,73,by-10,74,by-3,72,by+5);
    oval(54,by,6,6,c); oval(42,by,12,11,c);
  } else if(bug||beetle||glow) {
    if(glow) {
      oval(75,by,12,10,v.glow);
      e(79,by-2,5+wave(5),5,milk);
      line(v.glow,83,by-12,86,by-16);
      line(v.glow,88,by-7,92,by-9);
    }
    const shell=v.shell?.[1]||v.body[2];
    oval(59,by-7,glow?17:23,18,shell);
    line(ink,57,by-24,67,by-16,73,by-5,74,by+3);
    if(bug) for(const [u,k] of [[58,-14],[63,-2],[74,-11],[52,4]]) e(u,by+k,4,4,ink);
    else for(let i=0;i<3;i++) line(mix(shell,ink,.45),54+i*4,by-19,63+i*3,by+3);
    e(57,by-20,4,2,milk);
  } else {
    oval(x,by,gnat?7:aphid?19:14,16,c);
    if(aphid) {
      e(x,by+5,11,7,v.body[2]);
      for(const d of [-1,1]) e(x+13*d,by,2,3,v.body[0]);
    }
    if(gnat) for(let j=0;j<3;j++) r(x-4,by+j*4,9,2,v.body[2]);
    if(bee) {
      r(35,by-2,26,5,ink); r(38,by+8,20,4,ink);
      poly(ink,46,by+15,50,by+15,48,by+19);
    }
    if(aphid) for(const d of [-1,1]) line(ink,x+d*9,by+8,x+d*16,by+12,x+d*18,by+9);
  }
  for(const d of [-1,1]) {
    const u=x+d*(17+wave(4,2)),k=y-27+wave(5*d,2);
    for(let j=0;j<2;j++) line(ink,x+d*8+j,y-12,x+d*10+j,k-3,u+j,k);
    oval(u,k,3,3,bee?"#ce8034":c);
  }
  oval(x,y,gnat?16:20,17,c);
  if(bee) {
    for(let j=-2;j<=2;j++) e(x+j*4,y-14-Math.abs(j%2),3,3,v.body[2]);
  }
  if(beetle) poly(c,x-4,y-14,x-5,y-29,x,y-24,x+5,y-29,x+4,y-14);
  if(sp==="butterfly") for(const d of [-1,1]) {
    e(x+d*14,y-8,2,2,v.wing_variants[a.seed%3].ramp[2]);
    line(ink,x+d*12,y-4,x+d*15,y-6);
  }
  if(ant||beetle) for(const d of [-1,1])
    poly(v.body[2],x+d*10,y+12,x+d*6,y+18+wave(9),x+d*4,y+11);
  if(gnat) {
    line(ink,x-3,y+7,x-25,y+23);
    line(ink,x-4,y+7,x-22,y+19);
  }
  if(ent.flags?.queen||ent.state==="queen")
    poly("#ffd15b",x-8,y-15,x-10,y-23,x-4,y-20,x,y-26,x+4,y-20,x+10,y-23,x+8,y-15);
  face(a,x,y,gnat?7:9,!bee&&!aphid);
}
