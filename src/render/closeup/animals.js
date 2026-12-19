import {face,ink,milk,mix} from "./common.js";
import {insect} from "./insects.js";

function spiral(a,x,y,c) {
  let u=x,v=y;
  for(let i=1;i<=76;i++) {
    const h=x+i*.235*Math.cos(i*.17),k=y+i*.235*Math.sin(i*.17);
    a.line(c,u,v,h,k); a.line(c,u,v+1,h,k+1);
    u=h; v=k;
  }
}

function young(a) {
  const {stage,sp,v,oval,e,line,poly,bob,wave}=a,y=48+bob;
  const c=v[stage]?.[1]||({beetle:"#efe3c2",mosquito:"#a39bae",firefly:"#766577"})[sp]||"#e6cb8c";
  if(stage==="egg") {
    oval(48,y+5,19,25,v.egg?.[1]||"#ffeabd");
    for(const [u,k] of [[39,-7],[55,-12],[59,17],[43,22]]) e(u,y+k,3,2,"#dbad77");
    if(sp==="frog") oval(48,y+6,15,14,v.egg[0]);
    face(a,48,y+4,7,sp==="frog");
  } else if(stage==="pupa") {
    line(ink,14,14,77,10); line(ink,48,12,48,24);
    oval(48,y,17,28,c);
    for(let i=0;i<4;i++) line(mix(c,ink,.5),34+i*2,y+8+i*5,48,y+14+i*4,62-i*2,y+8+i*5);
    oval(48,y-6,16,13,mix(c,milk,.3)); face(a,48,y-7,7);
  } else if(stage==="tadpole") {
    poly("#7cb596",44,y,67,y-4,83,y-21+wave(5,5),80,y+2,68,y+12,46,y+14);
    line(ink,45,y+8,66,y+5,79,y-6+wave(5,4));
    oval(36,y+4,22,19,v.egg[0]); face(a,36,y+3,10,true);
  } else {
    for(let i=5;i>=0;i--) {
      const u=33+i*9,k=y+16-i*i*.65+wave(4+i,2);
      oval(u,k,12-i,12-i,c);
      e(u,k-4,2,2,mix(c,ink,.42));
      if(i<4) e(u,k+10,3,2,ink);
    }
    oval(30,y-3,17,16,c); face(a,30,y-3,8,sp==="ladybug"||sp==="firefly");
  }
}

export function animal(a) {
  const {stage,sp,v,ent,oval,e,line,poly,bob,wave}=a;
  if(["egg","larva","grub","pupa","tadpole"].includes(stage)) return young(a);
  const c=v.body?.[1],y=45+bob;
  if(sp==="frog") {
    for(const d of [-1,1]) {
      oval(48+d*21,64,12,12,c);
      for(let i=0;i<3;i++) oval(48+d*(19+5*i),75+i%2,5,3,v.body[2]);
    }
    oval(48,y+13,21,21,c); oval(48,y+15,16,17,v.body[3]);
    for(const d of [-1,1]) {
      oval(48+d*15,y+18,5,13,v.body[2]);
      oval(48+d*14,76,7,4,v.body[2]);
    }
    oval(48,y-2,28,18,v.body[2]);
    e(48,y+6,23,9,v.body[3]);
    for(const d of [-1,1]) {
      oval(48+d*13,y-15,11,11,v.body[2]); e(48+d*13,y-14,8,8,milk);
      e(48+d*3,y-3,1,1,ink);
    }
    face(a,48,y,13,false,14);
  } else if(sp==="snail") {
    oval(59,y+3,25,25,v.shell[2]); spiral(a,59,y+3,v.shell[0]);
    oval(50,70,37,9,c); line(v.body[2],25,74,66,74,79,71);
    oval(30,y+10,16,20,c);
    for(const d of [-1,1]) {
      const u=30+d*10;
      for(let i=-2;i<=2;i++) line(Math.abs(i)===2?ink:c,u,y+1,u,y-15);
      oval(u,y-15,7,8,v.body[2]);
    }
    face(a,30,y,10,false,15);
  } else if(sp==="earthworm") {
    for(let i=12;i>=0;i--) {
      const u=28+i*4.5,k=y+7+15*Math.sin(i*.31)+wave(4+i*.1,2);
      oval(u,k,11-i*.44,11-i*.44,i===3||i===4?v.body[3]:c,v.body[0]);
    }
    oval(28,y-5,17,17,v.body[2]); face(a,28,y-5,8);
  } else if(sp==="pillbug") {
    if(ent.state==="curled"&&!a.dead) {
      oval(48,50,29,29,c);
      for(let i=0;i<10;i++) {
        const t=i*Math.PI/5;
        line(ink,48+15*Math.cos(t),50+15*Math.sin(t),48+28*Math.cos(t+.22),50+28*Math.sin(t+.22));
      }
      oval(48,50,17,16,v.body[2]); face(a,48,49,8);
    } else {
      for(let i=6;i>=0;i--) {
        const u=33+i*7,k=y+6+(i-3)**2;
        line(ink,u,k+9,u+4,74,u,77);
        oval(u,k,11,17-i*.8,i%2?c:v.body[2]);
      }
      line(ink,23,y,15,y-14,9,y-12); line(ink,33,y,36,y-18,42,y-21);
      oval(29,y+6,19,17,c); face(a,29,y+6,9,true);
    }
  } else if(sp==="spider") {
    line("#faffed",48,0,48,y);
    for(const d of [-1,1]) for(let j=0;j<4;j++) {
      const u=48+d*(36-5*j);
      for(let i=0;i<3;i++) line(ink,48,y+i,u,y-13+j*8+i,u+d*5,57+j*7+i);
    }
    oval(48,y-8,22,21,c);
    poly(v.mark,41,y-23,48,y-20,55,y-23,48,y-12);
    oval(48,y+9,24,19,c);
    for(const d of [-1,1]) for(let i=0;i<2;i++) {
      const u=48+d*(6+i*8); e(u,y+1,3,3,ink); e(u-1,y,1,1,milk);
    }
    face(a,48,y+11,10,true);
  } else insect(a);
}
