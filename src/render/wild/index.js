// 只繪製鏡頭涵蓋的世界區段。取景預設一比一，縮放時整張畫面做最近鄰取樣。
import { clearFrame, painterFor, hex } from "../../../vendor/pixelfx/src/core/index.js";
import { gameHour, surfaceVisible, weatherInfo } from "../../sim/index.js";
import { W, H } from "../layout.js";
import { PAL, skyAt } from "../palette.js";
import { blit, spriteInfo } from "../sprites.js";
import { Renderer } from "../renderer.js";

const Y = 532, STEP = 36, START = STEP * 21;
const skyRain = [.72,.82,.94], skyCloud = [.9,.95,1];
const warm = hex("#ff9e33");
const mod = (a,n) => ((a%n)+n)%n;

// 遠山與森林的左右邊界接合，近景的草坡交替鏡像，避免溪岸斷層。
function tile(p,name,y,scroll,mirror=false) {
  const width = spriteInfo(name)?.w;
  if (!width) return;
  const first = Math.floor(scroll/width);
  for (let i=first; i*width<scroll+W; i++) {
    blit(p,name,p.ox+i*width-scroll,y,{flip:mirror && !!(i&1)});
  }
}

function meadowX(x) {
  const pos=mod(x-START+W/2,W*2);
  return pos<W ? pos : W*2-1-pos;
}

function landscape(p,sky,state,left) {
  const d=left-(START-W/2);
  const far=Math.round(d*.12);
  const overcast=state!=="clear";
  const skyName=overcast ? "wild.rain" : sky.night ? "wild.night" : "wild.sky";
  if (!blit(p,skyName,p.ox,0)) p.C.fill(sky.skyT);
  tile(p,"wild.far",100,far);
  if (sky.night) {
    // 暖黃窗格只在遠岸住宅與列車上發光。
    for (let y=317;y<397;y++) for (let u=0;u<W;u++) {
      const i=y*W+u;
      if (p.C[i]===warmWindow) p.add(p.ox+u,y,warm,.47);
    }
  }
  tile(p,"wild.lines",0,Math.round(d*.22));
  tile(p,"wild.forest",100,Math.round(d*.4));
  tile(p,"wild.meadow",512,d,true);
  // 小徑與河岸以相同的世界座標鋪磚，拖動時不會相對滑動。
  for (let x=Math.floor(left/75)*75-75; x<left+W; x+=75) {
    const u=meadowX(x+12);
    const bend=Math.round(8*Math.sin(u/62)+6*Math.cos(u/37));
    blit(p,"wild.path",x,553+bend);
    blit(p,"wild.grass",x+25,595);
    if (x%225) blit(p,"wild.bush",x,498);
  }
  tile(p,"wild.fence",514,d);
  tile(p,"wild.bough",0,Math.round(d*.63),true);
}
const warmWindow=hex("#fff3b0") >>> 0;

export class WildRenderer extends Renderer {
  constructor(canvas, db) {
    super(canvas,db);
    const n=db.wild.cols;
    this.width=n*STEP;
    this.cols={n,w:STEP,left:0,right:this.width,outdoor:true,center:i=>(i+.5)*STEP};
    this.terrain={pud:new Uint8Array(this.width)};
    this.poolY=x=>{
      const u=meadowX(x);
      return Y+38+Math.round(8*Math.sin(u/62)+6*Math.cos(u/37));
    };
    this.groundAt=x=>Y+5+Math.round(3*Math.sin(x/98)+2*Math.cos(x/34));
    this.zoom=1;
    this.center=START;
    this.visible=[];
    this.sampleX=new Int16Array(W);
  }

  pan(dx) {
    const half=W/(2*this.zoom);
    this.center=Math.max(half,Math.min(this.width-half,this.center+dx/this.zoom));
  }

  zoomAt(x,scale) {
    const before=this.zoom;
    this.zoom=Math.max(1,Math.min(3.2,scale));
    this.pan((x-W/2)*(this.zoom/before-1));
  }

  hitTest(x,y) {
    return super.hitTest(this.center+(x-W/2)/this.zoom,Y+(y-Y)/this.zoom);
  }

  draw(world,dt,t) {
    if (this.skyTime!==world.time || this.weather!==world.weather.state) this.wx=weatherInfo(world,this.db);
    const wx=this.wx, rain=wx.state==="rain";
    const left=Math.round(this.center-W/2);
    const frame=this.frame;
    frame.ox=left;
    if (this.skyTime!==world.time || this.weather!==wx.state) {
      this.sky=skyAt(gameHour(world));
      this.ambient=this.sky.amb.map((v,i)=>v*(rain?skyRain[i]:wx.state==="cloudy"?skyCloud[i]:1));
      this.skyTime=world.time;
      this.weather=wx.state;
    }
    const key=wx.state+this.sky.night;
    if (this.bg.ox!==left || this.bgKey!==key) {
      this.bg.ox=left;
      landscape(painterFor(clearFrame(this.bg)),this.sky,wx.state,left);
      this.bgKey=key;
    }
    frame.color.set(this.bg.color);
    frame.light.set(this.bg.light);
    const p=painterFor(frame);
    if (rain || wx.afterRain) {
      for (const col of world.weather.pools??this.db.wild.rain_pools) {
        const x=this.cols.center(col),y=this.poolY(x);
        if (x<left-24 || x>left+W+24) continue;
        blit(p,"prop.puddle",x,y);
        if (rain) {
          const k=mod(t*1.8+x*.13,1), r=Math.round(k*9);
          for (let j=-r;j<=r;j++) {
            const h=Math.round(Math.sqrt(r*r-j*j)*.24);
            p.blendPx(x+j,y-4-h,PAL.white,.95-k*.5);
            p.blendPx(x+j,y-4+h,PAL.white,.95-k*.5);
          }
        }
      }
    }
    // 同一個模擬步驟沿用可見清單；捕捉後立刻更新命中範圍。
    if (this.viewTime!==world.time || this.viewCount!==world.entities.length || this.viewSource!==world || this.viewSeq!==world.logSeq) {
      this.viewTime=world.time;
      this.viewSeq=world.logSeq;
      this.viewCount=world.entities.length;
      this.viewSource=world;
      this.visible.length=0;
      this.nestHits.length=0;
      this.terrain.pud.fill(0);
      for (const e of world.entities) {
        if (!surfaceVisible(world,this.db,e)) continue;
        this.visible.push(e);
        const x=this.cols.center(e.col),y=this.groundAt(x);
        if (e.sp==="ant_nest") this.nestHits.push({uid:e.uid,x,y:y-4,r:10});
        if (e.sp==="puddle") this.terrain.pud.fill(6,x-12,x+13);
      }
      this.view={...world,entities:this.visible};
      this.layerAt=-1;
    }
    for (const h of this.nestHits) blit(p,"prop.ant_nest",h.x,h.y+5);
    this.drawLife(p,frame,this.view,dt,t);
    if (rain) {
      for (let i=0;i<185;i++) {
        const y=Math.floor((i*131+t*(272+i%5*38))%H);
        const x=left+Math.floor(mod(i*79-y*.22-left*.45,W));
        const len=8+i%5*2;
        for (let j=0;j<len;j++) p.blendPx(x-Math.floor(j*.22),y+j,PAL.glass[2],(.12+.25*j/len));
      }
    }
    if (this.zoom>1) this.magnify();
    this.present();
  }

  magnify() {
    // 重用取樣緩衝，不為 48 欄世界配置整幅畫布。
    const f=this.frame;
    this.zoomColor ??= new Uint32Array(W*H);
    this.zoomLight ??= new Uint32Array(W*H);
    for (let x=0;x<W;x++) this.sampleX[x]=Math.floor(W/2+(x-W/2)/this.zoom);
    for (let y=0;y<H;y++) {
      const row=Math.floor(Y+(y-Y)/this.zoom)*W;
      for (let x=0;x<W;x++) {
        const i=row+this.sampleX[x],j=y*W+x;
        this.zoomColor[j]=f.color[i];
        this.zoomLight[j]=f.light[i];
      }
    }
    f.color.set(this.zoomColor);
    f.light.set(this.zoomLight);
  }
}
