import {face,ink,milk,mix} from "./common.js";

export function person(a) {
  const {v,seed,stage,bob,oval,e,r,line,poly,wave}=a;
  const kid=stage==="child",elder=stage==="elder",style=seed%4;
  const skin=v.skin[Math.floor(seed/4)%3],hair=elder?"#ccc2b7":v.hair[Math.floor(seed/12)%5];
  const shirt=["#438e84","#d85950","#6085bc","#efa53b","#a272ab"][Math.floor(seed/60)%5];
  const y=(kid?51:39)+bob,w=kid?18:22,h=kid?16:19,b=kid?10:13;
  a.hand=skin;
  for(const d of [-1,1]) {
    const u=48+d*(b-6);
    r(u-4,67,9,12,ink); r(u-3,67,7,11,"#51506a");
    oval(u+d,79,7,4,"#79433a");
    if(style===1) oval(48+d*w,y-4,8,11,hair);
    if(style===2) oval(48+d*(w-4),y+3,8,19,hair);
    oval(48+d*w,y+3,5,6,skin);
    if(!a.sleep&&!a.dead&&(a.work||a.eat||a.carry)) continue;
    const k=wave(5*d,2);
    oval(48+d*b,y+h+6,6,8,shirt);
    oval(48+d*(b+2),y+h+11+k,5,5,skin);
  }
  poly(shirt,48-b+3,y+9,48+b-3,y+9,48+b,71,48-b,71);
  r(49,60,2,10,mix(shirt,ink,.2));
  for(let i=0;i<2;i++) r(47,63+i*5,2,2,milk);
  oval(48,y+h-1,7,5,milk);
  oval(48,y-4,w+2,h+2,hair);
  oval(48,y,w,h,skin);
  const top=y-h-5;
  poly(hair,48-w,y,46-w,y-10,36,top+2,49,top-2,61,top+2,50+w,y-10,48+w,y,
    61,y-8,56,y-5,58,y-12,style===2?42:48,y-6,46,y-11,36,y-5,37,y-10);
  if(style===3) oval(54,top,10,8,hair);
  if(style===0) poly(hair,44,top+2,39,top-5,50,top,56,top-4,54,top+3);
  for(let i=0;i<3;i++) line(mix(hair,milk,.34),36+i*4,top+8,40+i*4,top+5);
  if(elder) for(const d of [-1,1]) {
    oval(48+d*9,y+2,8,7,"#ffe6c5"); line(ink,46,y+2,50,y+2);
  }
  if(!a.sleep&&!a.dead&&(a.work||a.eat||a.carry)) {
    for(const d of [-1,1]) {
      oval(48+d*b,y+24,6,7,shirt);
      oval(48+d*11,y+21,5,5,skin);
    }
  }
  face(a,48,y+2,kid?8:9);
}
