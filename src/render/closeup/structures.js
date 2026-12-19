import {ink,milk} from "./common.js";

export function structure(a) {
  const {sp,arch,oval,r,line,poly,e,wave,v}=a;
  const wood="#945239",gold="#ffc652";
  function box(x,y,w,h,c) {
    r(x,y,w,h,ink); r(x+1,y+1,w-2,h-2,c);
  }
  if(arch==="stone") {
    const c=v.ramp;
    poly(c[2],12,66,25,37,55,23,74,35,84,65,55,77,27,75);
    poly(c[5],25,37,55,23,74,35,50,48,21,48);
    poly(c[1],50,48,74,35,84,65,55,77);
    line(c[6],24,46,47,46,65,37);
    for(let i=0;i<12;i++) e(24+i*2,53+i*7%15,1,1,c[3]);
  } else if(arch==="puddle") {
    oval(48,60,40,17,"#68bad0"); e(44,57,32,10,"#9be0df");
    for(let i=0;i<5;i++) r(20+11*i,57+wave(3+i,3),7,1,milk);
    oval(66,52,13,5,"#71a857"); line(ink,66,52,77,54);
    oval(38,37+wave(4,3),4,6,"#61bedc");
  } else if(arch==="nest") {
    oval(48,53,39,32,"#ad7351");
    for(const [x,y] of [[26,49],[59,39],[56,67]]) {
      for(let j=-3;j<=3;j++) line("#533738",44+j,18,46+j,52,x+j,y);
      oval(x,y,13,9,"#503339");
      for(let i=-1;i<=1;i++) oval(x+i*6,y+3,3,4,"#ffe2a2");
    }
  } else if(arch==="hive") {
    for(let i=0;i<6;i++) oval(48,23+i*9,32-(i-3)**2*1.8,12,i%2?gold:"#eca13b");
    oval(48,54,10,10,"#56302b");
    for(let i=0;i<3;i++) oval(32+i*8,76+i%2*4,4,6,gold);
  } else if(sp==="campfire") {
    for(const d of [-1,1]) poly(wood,48-d*27,58,48+d*27,69,48+d*24,79,48-d*26,68);
    poly("#ef632c",30,59,26,36,38,42,49,16+wave(9,5),56,38,68,30,66,57,50,67);
    poly(gold,37,59,46,36+wave(7,4),55,50,59,45,58,60,49,66);
  } else if(sp==="field") {
    for(let j=0;j<3;j++) {
      oval(48,46+15*j,39,8,wood);
      for(let i=0;i<6;i++) {
        const x=18+12*i,y=46+15*j;
        line(ink,x,y,x,y-22);
        for(let k=0;k<3;k++) oval(x+(k%2?3:-3),y-9-k*5,4,5,k===2?gold:"#96b749");
      }
    }
  } else if(sp==="street_lamp"||sp==="power_pole") {
    box(44,18,8,63,wood); box(39,75,18,6,"#676576");
    if(sp==="street_lamp") {
      box(35,21,26,26,gold); box(39,23,18,20,milk);
      poly("#435969",30,21,48,10,66,21); r(47,22,2,24,ink);
    } else for(const y of [20,34]) {
      box(24,y,48,5,wood);
      for(const d of [-1,1]) {
        box(45+d*19,y-6,7,7,"#a6c2c8");
        line(ink,48+d*19,y-4,48+d*32,y+1,48+d*46,y+2);
      }
    }
  } else {
    const high=sp==="apartment",hut=sp==="hut",brick=sp==="brick_house",y=high?17:42;
    box(20,y,56,38+(42-y),brick?"#ce7051":hut?"#c59359":"#f1cb95");
    for(let j=y+3;j<78;j+=6) {
      line("#be815d",21,j,74,j);
      if(brick) for(let i=25;i<70;i+=14) line(wood,i+j%12,j,i+j%12,j+5);
    }
    if(high) box(17,13,62,7,"#596881");
    else {
      box(62,20,9,19,wood);
      poly(hut?gold:brick?"#526382":"#bd4b40",12,44,48,14,84,44);
      for(let i=0;i<5;i++) line(hut?wood:ink,19+i*6,43,48,18+i*5,77-i*6,43);
    }
    for(let j=high?24:50;j<=52;j+=14) for(const x of [25,58]) {
      box(x,j,13,12,gold); r(x+2,j+2,4,4,milk);
      r(x+6,j,1,12,ink); r(x,j+6,13,1,ink);
    }
    box(42,59,12,21,wood); e(50,70,1,1,gold);
    box(36,78,24,4,"#aa9181");
  }
}
