// 遊戲內的確認視窗。不用瀏覽器的 confirm()：在 Claude 作品頁、部分 App 內嵌畫面裡 confirm() 會直接回傳 false。
export function askConfirm(text, { ok = "確定", cancel = "取消", danger = false } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "ask";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    const box = document.createElement("div");
    box.className = "askBox";
    const p = document.createElement("p");
    p.textContent = text;
    const row = document.createElement("div");
    row.className = "askRow";
    const no = document.createElement("button");
    no.className = "chip";
    no.textContent = cancel;
    const yes = document.createElement("button");
    yes.className = "chip" + (danger ? " danger" : " primary");
    yes.textContent = ok;
    const done = (v) => { wrap.remove(); resolve(v); };
    no.onclick = () => done(false);
    yes.onclick = () => done(true);
    wrap.onclick = (e) => { if (e.target === wrap) done(false); };
    row.append(no, yes);
    box.append(p, row);
    wrap.append(box);
    (document.getElementById("stage") || document.body).append(wrap);
    yes.focus();
  });
}
