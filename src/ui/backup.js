// 存檔備份：把整個存檔變成一串「存檔碼」，可以複製起來、貼到別的瀏覽器或手機還原。
// 有些瀏覽器（尤其是 iPhone 的 Safari、無痕模式，或遊戲被放在別的網站框框裡時）關掉後會清掉存檔，
// 這時只能靠存檔碼保住進度。

const PREFIX_GZ = "TJ1.", PREFIX_RAW = "TJ0.";

const toB64 = (bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodeSave(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === "function") return PREFIX_GZ + toB64(await pipe(bytes, new CompressionStream("gzip")));
  return PREFIX_RAW + toB64(bytes);
}

export async function decodeSave(code) {
  const text = String(code || "").replace(/\s+/g, "");
  let bytes;
  if (text.startsWith(PREFIX_GZ)) {
    if (typeof DecompressionStream !== "function") throw new Error("這個瀏覽器太舊，讀不了壓縮的存檔碼");
    bytes = await pipe(fromB64(text.slice(4)), new DecompressionStream("gzip"));
  } else if (text.startsWith(PREFIX_RAW)) bytes = fromB64(text.slice(4));
  else throw new Error("這不是瓶中小世界的存檔碼");
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (!data || typeof data !== "object" || !(data.jars || data.jar || data.world)) throw new Error("存檔碼內容不完整");
  return data;
}

/** 瀏覽器能不能存東西（無痕、封鎖網站資料時會失敗） */
export function storageWorks() {
  try {
    const k = "tinyjar.probe";
    localStorage.setItem(k, "1");
    const ok = localStorage.getItem(k) === "1";
    localStorage.removeItem(k);
    return ok;
  } catch {
    return false;
  }
}

/** 在面板裡畫出備份／還原介面。getData()：目前的存檔物件；restore(data)：套用並重新載入 */
export function renderBackup(body, { getData, getError, restore, toast, storageOk }) {
  body.replaceChildren();
  const h = document.createElement("h2");
  h.textContent = "存檔備份";
  const tip = document.createElement("p");
  tip.textContent = storageOk
    ? "進度會自動存在這個瀏覽器裡。不過有些瀏覽器（例如 iPhone 的 Safari、無痕模式）關掉後會清掉存檔，建議偶爾複製一次存檔碼，貼在備忘錄裡。"
    : "⚠ 這個瀏覽器現在不能存檔，關掉就會從頭開始。請在離開前複製存檔碼，下次貼上就能接著玩。";
  if (!storageOk) tip.className = "warnText";

  const out = document.createElement("textarea");
  out.id = "backupOut";
  out.readOnly = true;
  out.rows = 3;
  out.placeholder = "按下面的按鈕產生存檔碼";
  const copy = document.createElement("button");
  copy.className = "chip primary";
  copy.textContent = "產生並複製存檔碼";
  copy.onclick = async () => {
    try {
      out.value = await encodeSave(getData());
    } catch (e) {
      toast("產生存檔碼失敗：" + (e.message || e));
      return;
    }
    try {
      await navigator.clipboard.writeText(out.value);
      toast(`已複製存檔碼（${Math.ceil(out.value.length / 1024)} KB），貼到備忘錄保存`);
    } catch {
      out.focus();
      out.select();
      toast("沒辦法自動複製，請長按上面的文字框，全選後複製");
    }
  };

  const h2 = document.createElement("h3");
  h2.textContent = "還原存檔";
  const inp = document.createElement("textarea");
  inp.id = "backupIn";
  inp.rows = 3;
  inp.placeholder = "把之前複製的存檔碼貼在這裡（TJ1. 開頭）";
  const load = document.createElement("button");
  load.className = "chip danger";
  load.textContent = "用這個存檔碼還原";
  load.onclick = async () => {
    let data;
    try {
      data = await decodeSave(inp.value);
    } catch (e) {
      toast(e.message || "存檔碼讀不出來");
      return;
    }
    restore(data);
  };
  // 存檔碼很長時（超過 1 萬字），貼到聊天軟體常會被截斷：改成下載成檔案再傳
  const file = document.createElement("button");
  file.className = "chip";
  file.textContent = "下載存檔檔案（.txt）";
  file.onclick = async () => {
    try {
      const code = out.value || await encodeSave(getData());
      out.value = code;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
      a.download = "瓶中小世界存檔_" + new Date().toISOString().slice(0, 10) + ".txt";
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast("已下載存檔檔案，可以直接把檔案傳給別人");
    } catch (e) { toast("下載失敗：" + (e.message || e)); }
  };
  body.append(h, tip, out, copy, file, h2, inp, load);
  // 錯誤回報：遊戲出錯時記下的訊息
  const err = getError?.();
  if (err) {
    const h3 = document.createElement("h3");
    h3.textContent = "錯誤訊息";
    const pre = document.createElement("textarea");
    pre.readOnly = true; pre.rows = 4; pre.id = "errorOut";
    pre.value = JSON.stringify(err, null, 1);
    const copyErr = document.createElement("button");
    copyErr.className = "chip";
    copyErr.textContent = "複製錯誤訊息";
    copyErr.onclick = async () => {
      try { await navigator.clipboard.writeText(pre.value); toast("已複製錯誤訊息"); }
      catch { pre.focus(); pre.select(); toast("請長按文字框，全選後複製"); }
    };
    body.append(h3, pre, copyErr);
  }
}
