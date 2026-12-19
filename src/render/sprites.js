import { hex } from "../../vendor/pixelfx/src/core/index.js"

const sheets=["critters","people","garden","room","wild","closeup"]
const root=new URL("../../",import.meta.url)
let store=new Map()

async function browserImage(bytes) {
  const url=URL.createObjectURL(new Blob([bytes],{type:"image/png"}))
  try {
    const img=new Image()
    img.src=url
    await img.decode()
    const canvas=document.createElement("canvas")
    canvas.width=img.naturalWidth
    canvas.height=img.naturalHeight
    const ctx=canvas.getContext("2d")
    ctx.drawImage(img,0,0)
    return ctx.getImageData(0,0,canvas.width,canvas.height)
  } finally { URL.revokeObjectURL(url) }
}

// 自訂讀取器接收專案相對路徑，回傳 Response、位元組或 JSON 字串。
// 各張獨立載入，缺圖可沿用舊繪製方式。回傳成功載入的圖名數。
export async function loadSprites(fetchOrRead, onProgress) {
  const node=typeof document==="undefined"
  const decode=node?(await import("../../tools/lib/decode_png.mjs")).decodePng:browserImage
  const read=fetchOrRead??(node?
    async path=>(await import("node:fs/promises")).readFile(new URL(path,root)):
    path=>fetch(new URL(path,root)))
  async function get(file) {
    const result=await read("assets/sprites/"+file)
    if(result?.ok===false) throw Error(file+" "+result.status)
    return result?.arrayBuffer?await result.arrayBuffer():result
  }
  const next=new Map()
  let loaded=0
  await Promise.all(sheets.map(async sheet=>{
    try {
      const raw=await get(sheet+".json")
      const {image,sprites}=raw?.sprites?raw:JSON.parse(typeof raw==="string"?raw:new TextDecoder().decode(raw))
      const atlas=await decode(await get(image))
      const pixels=new Uint32Array(atlas.data.buffer,atlas.data.byteOffset,atlas.data.byteLength/4)
      for(const [name,{frames,fps,ax,ay}] of Object.entries(sprites)){
        const [,,w,h]=frames[0]
        next.set(name,{atlas,pixels,rects:frames,info:Object.freeze({w,h,ax,ay,frames:frames.length,fps})})
      }
    } catch(error) { console.warn("無法載入圖集",sheet,error) }
    finally { onProgress?.(++loaded / sheets.length) }
  }))
  store=next
  return store.size
}
export const hasSprite=name=>store.has(name)
export const spriteInfo=name=>store.get(name)?.info

// swap 對照無號 RGBA 色碼，先替換材質色再套用環境光。
// t 的單位為秒。tint 接受 pixelfx 色碼、十六進位色或環境光 RGB 倍率陣列。
export function blit(p,name,x,y,{t=0,frame,flip=false,alpha=1,tint,swap}={}) {
  const entry=store.get(name)
  if(!entry) return false
  const {info:{w,h,ax,ay,frames,fps},rects,atlas}=entry
  const index=Math.floor(frame??t*fps)
  const [sx,sy]=rects[((index%frames)+frames)%frames]
  const left=Math.round(x)-ax,top=Math.round(y)-ay
  const opacity=Math.min(1,Math.max(0,alpha))
  const x0=Math.max(0,p.ox-left),x1=Math.min(w,p.ox+p.w-left)
  const y0=Math.max(0,p.oy-top),y1=Math.min(h,p.oy+p.h-top)
  if(x0>=x1||y0>=y1) return true
  // 圖集和畫筆共用 RGBA 位元排列。一般幀直接複製實色像素，只混合半透明邊緣。
  if(tint==null && opacity===1 && p.fade===1){
    const pixels=entry.pixels, step=flip?-1:1
    for(let j=y0;j<y1;j++){
      let dst=(top+j-p.oy)*p.w+left+x0-p.ox
      let pos=(sy+j)*atlas.width+sx+(flip?w-1-x0:x0)
      for(let i=x0;i<x1;i++,dst++,pos+=step){
        const src=pixels[pos], c=swap?.get(src)??src, a=c>>>24
        if(a===255) p.C[dst]=c
        else if(a) p.blendPx(left+i,top+j,c,a/255)
      }
    }
    return true
  }
  const rgb=tint==null||Array.isArray(tint)?0:hex(tint)
  const [r,g,b]=Array.isArray(tint)?tint:[(rgb&255)/255,((rgb>>>8)&255)/255,((rgb>>>16)&255)/255]
  const src=entry.pixels
  for(let j=y0;j<y1;j++) for(let i=x0;i<x1;i++){
    const pixel=src[(sy+j)*atlas.width+sx+(flip?w-1-i:i)]
    const c=swap?.get(pixel)??pixel,a=opacity*(c>>>24)/255
    if(!a) continue
    const color=tint==null?c:0xff000000|Math.min(255,Math.max(0,(c&255)*r))|Math.min(255,Math.max(0,((c>>>8)&255)*g))<<8|Math.min(255,Math.max(0,((c>>>16)&255)*b))<<16
    if(a===1) p.put(left+i,top+j,color)
    else p.blendPx(left+i,top+j,color,a)
  }
  return true
}

// 給「拉伸建築」用：取出某一幀在圖集裡的位置和像素，讓呼叫端自己切片、重複或整數倍放大。
export function spriteRect(name,{t=0,frame}={}) {
  const entry=store.get(name)
  if(!entry) return null
  const {info:{w,h,ax,ay,frames,fps},rects,atlas,pixels}=entry
  const index=Math.floor(frame??t*fps)
  const [sx,sy]=rects[((index%frames)+frames)%frames]
  return {w,h,ax,ay,sx,sy,stride:atlas.width,pixels}
}
