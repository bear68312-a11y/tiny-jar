import { hex, rgb, red, green, blue } from "../../../vendor/pixelfx/src/core/index.js";

export const ink = "#302337", milk = "#fff9df";
export function mix(a,b,k) {
  a=hex(a); b=hex(b);
  return rgb(...[red,green,blue].map(f=>Math.round(f(a)*(1-k)+f(b)*k)));
}

// 統一取整，讓細線、色塊和輪廓一起移動。
export function brushes(p) {
  const R=Math.round;
  const e=(x,y,w,h,c)=>p.ellipse(R(x),R(y),w,h,hex(c));
  const r=(x,y,w,h,c)=>p.rect(R(x),R(y),R(w),R(h),hex(c));
  function line(c,...pts) {
    for(let i=2;i<pts.length;i+=2) p.line(...pts.slice(i-2,i+2).map(R),hex(c));
  }
  function poly(c,...pts) {
    const pairs=[];
    for(let i=0;i<pts.length;i+=2) pairs.push([R(pts[i]),R(pts[i+1])]);
    p.poly(pairs,hex(c));
    line(ink,...pts,...pts.slice(0,2));
  }
  function oval(x,y,w,h,c,edge=ink) {
    e(x,y,w,h,edge);
    e(x,y,w-1,h-1,mix(c,ink,.27));
    e(x-1,y-1,w-2,h-2,c);
    if(w>=6 && h>=5) e(x-w*.38,y-h*.59,w*.23,Math.max(1,h*.1),mix(c,milk,.42));
  }
  return {e,r,line,poly,oval};
}

export function mood(ent,s,world,t) {
  const {state,flags={},seed=0}=ent, b=s.stages?.[ent.stage]?.behavior??s.behavior??{};
  const dead=ent.dead||state==="remains";
  const fear=!dead && (flags.captured||["scared","fleeing","curled"].includes(state));
  const work=["digging","tunneling","building","build","chop"].includes(state);
  const eat=["eating","feeding","foraging","hunting"].includes(state);
  const carry=state==="carry"||flags.carrying||ent.mem?.carrying||state==="returning";
  const night=world?.env?.light<3 && !b.nocturnal && b.night_rest!==false;
  const sleep=!dead&&!fear&&(["sleep","resting","sealed","in_nest","in_hive","sleeping"].includes(state)||
    (night&&!work&&!eat&&!carry&&["idle","waiting","wandering",undefined].includes(state)));
  const sad=state==="unhappy"||flags.sick||flags.breathless||flags.starving||ent.hp<.35||ent.hunger>(b.hungry_at??30)||state==="hungry";
  const phase=dead?0:t+seed%101/29;
  const wave=(speed,n=1)=>dead||sleep?0:Math.round(n*Math.sin(phase*speed));
  const bob=dead?0:Math.round(Math.sin(phase*(sleep?2:4)))+(sad||sleep?3:work?2:0);
  return {ent,seed,time:phase,dead,fear,sleep,sad,eat,work,carry,bob,wave,blink:phase%3.7>3.54};
}

export function face(a,x,y,gap=9,dark=false,lift=0) {
  const {e,r,line,oval,dead,fear,sad,sleep,blink,work,eat,wave,carry,ent}=a;
  const pen=dark?milk:ink;
  for(const d of [-1,1]) {
    const u=x+d*gap,v=y-lift;
    if(dead) {
      line(pen,u-3,v-3,u+3,v+3); line(pen,u-3,v+3,u+3,v-3);
    } else if(sleep||blink&&!fear) {
      line(pen,u-4,v,u-2,v+2,u+2,v+2,u+4,v);
      r(u-2,v+1,5,1,pen);
    } else {
      if(fear||dark) e(u,v,fear?6:4,fear?7:5,milk);
      e(u,v,fear?3:3.3,sad&&!fear?3:4.3,"#211928");
      r(u-1,v-2,2,2,"#ffffff"); r(u+1,v+2,1,1,"#dbac90");
      if(!fear&&(work||sad)) line(pen,u-d*3,v-(work?4:7),u+d*3,v-(work?7:4));
    }
    if(!dead) e(u+d*(ent.sp==='snail'?-2:3),y+5,3,1.5,"#f38d86");
  }
  const m=y+6;
  if(dead||sad&&!eat&&!fear&&!sleep) line(pen,x-3,m+2,x-1,m,x+1,m,x+3,m+2);
  else if(fear||sleep||eat) {
    const h=eat?2+wave(14):2;
    e(x,m+1,sleep?1.6:3,h,pen);
    if(eat&&h>1) r(x-1,m+2,3,1,"#fc8580");
  } else line(pen,x-3,m,x-1,m+2,x+1,m+2,x+3,m);
  if(dead) return;
  if(sleep) {
    for(let i=0;i<2;i++) {
      const u=69+i*9,v=19-i*10+(a.bob-3),n=4+i*2;
      line("#52627b",u,v,u+n,v,u,v+n,u+n,v+n);
    }
  } else if(fear) {
    const u=Math.min(87,x+gap+11),v=y-12+wave(6,2);
    a.poly("#85daef",u,v-6,u-3,v+1,u,v+4,u+3,v+1);
    r(u-1,v,1,2,milk);
  } else if(eat&&(ent.sp==="spider"||ent.sp==="frog"&&a.stage==="adult")) {
    const frog=ent.sp==="frog",u=frog?15+wave(9,5):x,v=frog?m-12:m+6;
    if(frog) {
      for(let i=-1;i<=1;i++) line("#fc8c99",x,m+i+1,x-15,m+i+5,u,v+i);
    } else {
      line(milk,8,82,u,v,86,82);
      line(milk,17,88,u,v,74,88);
    }
    for(const d of [-1,1]) oval(u+d*3,v-4,3,3,"#a3d9df");
    oval(u,v,5,3,"#49405c");
    if(!frog) line(milk,u-3,v-2,u+3,v+2,u-3,v+2,u+3,v-2);
  } else if(carry||work||eat) {
    const v=m+(eat?6:work?12:10)+wave(work?9:5,2),wood=carry==="wood"||["building","build","chop"].includes(ent.state);
    if(work&&wood) {
      a.poly("#bb7f49",x-11,v+3,x+11,v-8,x+13,v-5,x-9,v+6);
      a.poly("#8892a3",x+5,v-10,x+14,v-14,x+19,v-3,x+10,v);
      line(milk,x+11,v-1,x+17,v-4);
    } else if(wood) {
      a.poly("#ad6538",x-12,v-3,x+10,v-6,x+12,v+2,x-10,v+6);
      line("#663b32",x-7,v+2,x+10,v-1);
      oval(x-10,v+1,4,5,"#f3c789");
    } else if(work) {
      oval(x,v,10,6,"#916047"); oval(x+4,v-3,5,4,"#bb8555");
    } else if(ent.sp==="bee"||carry==="honey") {
      oval(x,v,7,7,"#ffb823"); r(x-3,v-4,3,2,milk);
    } else {
      a.poly("#91ca56",x-9,v+3,x-4,v-4,x+10,v-6,x+6,v+2,x,v+5);
      line("#47733d",x-9,v+4,x+6,v-4);
    }
    for(const d of [-1,1]) oval(x+d*8,v+2,3.6,3.6,a.hand||a.v.body?.[1]||"#77606a");
  }
}
