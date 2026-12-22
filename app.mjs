import { COLORS, uid, makeTimers, createSession, elapsed, total, settle, activate, reset, validSession, timeParts } from './timer-engine.mjs';
import { AudioPlayer } from './audio-player.mjs';
import { mountSpeech } from './speech-ui.mjs';
const $ = id => document.getElementById(id);
const KEY = 'switchtime-session-v1', PRESETS_KEY = 'switchtime-presets-v1';
const audio=new AudioPlayer();
document.addEventListener('visibilitychange',()=>{if(document.hidden)audio.hide();});
window.addEventListener('pagehide',()=>audio.hide());
let session = createSession(), presets = [], modalSubmit = null, toastTimeout, wakeLock, wantWake = false, draft, lastPaint = 0;
const builtins = [
  { id:'reading', title:'読解トレーニング', names:['本文を読む','問題を解く'] },
  { id:'study', title:'学習の3ステップ', names:['インプット','演習','振り返り'] },
  { id:'work', title:'作業の4ステップ', names:['調べる','考える','つくる','見直す'] }
];
const escape = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
try { const saved = JSON.parse(localStorage.getItem(KEY)); if (validSession(saved)) session = saved; } catch {}
try { const saved = JSON.parse(localStorage.getItem(PRESETS_KEY)); if (Array.isArray(saved)) presets = saved.filter(p => typeof p.id === 'string' && validSession({title:p.title,timers:p.timers,activeId:null,lastId:null,startedAt:null})); } catch {}
function toast(message) { $('toast').textContent = message; $('toast').classList.add('show'); clearTimeout(toastTimeout); toastTimeout = setTimeout(()=>$('toast').classList.remove('show'),3200); }
function persist() { try { localStorage.setItem(KEY,JSON.stringify(session)); } catch { toast('端末に保存できませんでした。空き容量やブラウザ設定をご確認ください。'); } }
function savePresets() { try { localStorage.setItem(PRESETS_KEY,JSON.stringify(presets)); return true; } catch { toast('保存できませんでした。端末の空き容量をご確認ください。'); return false; } }
function paintTime(node,ms,hours=false) {
  const {main,fraction}=timeParts(ms,hours);
  if(node.firstElementChild.textContent!==main)node.firstElementChild.textContent=main;
  if(node.lastElementChild.textContent!=='.'+fraction)node.lastElementChild.textContent='.'+fraction;
  node.classList.toggle('long-time',main.length>5);
  node.classList.toggle('extended',main.length>8);
}
const play='<path d="M7 4.8a1 1 0 0 1 1.52-.86l12 7.2a1 1 0 0 1 0 1.72l-12 7.2A1 1 0 0 1 7 19.2z"/>';
const pause='<rect x="5" y="4" width="5" height="16" rx="1.3"/><rect x="14" y="4" width="5" height="16" rx="1.3"/>';
const symbol=running=>`<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">${running?pause:play}</svg>`;
const book='<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6v14"/>';
const pencil='<path d="M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M9 15l1-4 9-9 3 3-9 9zM17 4l3 3"/>';
function timerMark(name,index){
  const icon=/読|インプット/.test(name)?book:/解く|演習|書く/.test(name)?pencil:null;
  return icon?`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`:String(index+1).padStart(2,'0');
}
// A seamless pair of curves, repeated horizontally only while measuring.
function waves(index){
  const lines=Array.from({length:13},(_,i)=>{
    const y=30+i*1.45, a=27-i*3.3, b=3+i*2.2;
    const cycle=`c50 ${-a} 90 ${-b} 164 0 s118 ${a} 196 0`;
    return `<path d="M0 ${y} ${cycle} ${cycle}" opacity="${.86-i*.051}"/>`;
  }).join('');
  return `<svg aria-hidden="true" class="waves" viewBox="0 0 720 64" preserveAspectRatio="none"><g transform="${index%2?'translate(720 0) scale(-1 1)':''}">${lines}</g></svg>`;
}
function drawStructure() {
  $('session-title').textContent = session.title;
  const grid=$('timer-grid'),count=session.timers.length;
  grid.className=count>8?'dense':count>4?'compact':count>2?'multi':'pair';
  grid.dataset.count=count;
  grid.style.setProperty('--rows',Math.ceil(count/(count>8?3:2)));
  grid.innerHTML=session.timers.map((t,i)=>{
    const running=t.id===session.activeId;
    return `<button class="timer-card ${t.color}${running?' active':''}" data-timer="${escape(t.id)}" aria-pressed="${running}" aria-label="${escape(t.name)}の計測を${running?'一時停止':'開始・切り替え'}">
      <span class="card-name"><span class="mark">${timerMark(t.name,i)}</span><span>${escape(t.name)}</span></span>
      <span class="card-time" data-time="${escape(t.id)}"><span class="digits"></span><span class="fraction"></span></span>
      <span class="card-action">${symbol(running)}</span>
      ${waves(i)}
    </button>`;
  }).join('');
  const active = session.timers.find(t=>t.id===session.activeId);
  const hasTime = total(session)>0;
  $('status').classList.toggle('running',!!active);
  $('status').lastElementChild.textContent = active ? '計測中' : hasTime ? '一時停止中' : '開始待ち';
  $('pause').innerHTML=symbol(active)+(!active&&!session.lastId?'開始':active?'一時停止':'再開');

  $('reset').disabled = !hasTime && !active;
  drawTimes(Date.now());
}
function drawTimes(now) {
  const sum=total(session,now);
  paintTime($('total-time'),sum,true);
  $('total-time').parentElement.style.setProperty('--second',Math.floor(sum/100)%600/6+'%');
  const nodes=$('timer-grid').children;
  session.timers.forEach((timer,i)=>paintTime(nodes[i].children[1],elapsed(timer,session,now)));
}
function changed() { persist(); drawStructure(); }
$('timer-grid').addEventListener('click',e=>{
  const card=e.target.closest('[data-timer]'); if (!card) return;
  const id=card.dataset.timer;
  if(session.activeId===id) settle(session); else activate(session,id);
  changed(); if (wantWake) requestWake();
});
$('pause').addEventListener('click',()=>{ if(session.activeId) settle(session); else activate(session,session.lastId||session.timers[0].id); changed(); if(wantWake)requestWake(); });
function showModal(title,body,actions,submit) {
  if($('modal').open) $('modal').close();
  $('modal-title').textContent=title; $('modal-body').innerHTML=body; $('modal-actions').innerHTML=actions; modalSubmit=submit;
  $('modal').showModal();
}
const actions=(label='保存する')=>`<button type="button" class="secondary-button" data-close>キャンセル</button><button type="submit" class="pause-button">${label}</button>`;
function confirmAction(title,copy,label,callback) { showModal(title,`<div class="confirm-icon" aria-hidden="true">↺</div><p class="modal-copy">${escape(copy)}</p>`,actions(label),()=>{ $('modal').close();callback(); }); }
$('modal-form').addEventListener('submit',e=>{e.preventDefault(); modalSubmit?.();});
$('modal-close').addEventListener('click',()=>$('modal').close());
$('modal').addEventListener('click',e=>{if(e.target.closest('[data-close]'))$('modal').close();if(e.target===$('modal')){const rect=$('modal').getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)$('modal').close();}});
$('reset').addEventListener('click',()=>confirmAction('時間をリセットしますか？','すべてのタイマーと合計時間が0になり、計測を停止します。名前とプリセットは残ります。','リセットする',()=>{reset(session);changed();toast('すべての時間をリセットしました');}));
function showView(view) { const timer=view==='timer'; $('timer-view').hidden=!timer;$('presets-view').hidden=timer;$('timer-tab').classList.toggle('selected',timer);$('presets-tab').classList.toggle('selected',!timer);$('timer-tab').toggleAttribute('aria-current',timer);$('presets-tab').toggleAttribute('aria-current',!timer);if(timer)$('timer-tab').setAttribute('aria-current','page');else{$('presets-tab').setAttribute('aria-current','page');drawPresets();} }
$('timer-tab').addEventListener('click',()=>showView('timer'));$('presets-tab').addEventListener('click',()=>showView('presets'));
function openEditor(newPreset=false) {
  draft = newPreset ? createSession(['タイマー 1','タイマー 2']) : structuredClone(session);
  if(newPreset)draft.title='新しいプリセット';
  showModal('タイマーを編集',`<label class="field-label" for="edit-title">プリセットの名前</label><input class="text-input" id="edit-title" maxlength="60" required value="${escape(draft.title)}"><div class="edit-list" id="edit-list"></div><button type="button" class="add-timer" id="add-timer">＋ タイマーを追加</button><p class="editor-hint">最大12個。色の丸をタップすると変更できます。<br>編集している間も計測は続きます。</p>`,actions(newPreset?'作成して使う':'変更を保存'),()=>{
    const title=$('edit-title').value.trim(); const inputs=[...document.querySelectorAll('[data-name]')];
    if(!title || inputs.some(i=>!i.value.trim())) {toast('名前を入力してください');return;}
    draft.title=title; inputs.forEach(input=>draft.timers.find(t=>t.id===input.dataset.name).name=input.value.trim());
    const apply=()=>{
      const now=Date.now();
      if(!newPreset) {
        const current=structuredClone(session); settle(current,now);
        draft.timers.forEach(t=>{t.elapsed=current.timers.find(c=>c.id===t.id)?.elapsed||0;});
        draft.activeId=draft.timers.some(t=>t.id===session.activeId)?session.activeId:null;
        draft.lastId=draft.timers.some(t=>t.id===session.lastId)?session.lastId:null;
        draft.startedAt=draft.activeId?now:null;
      }
      if(newPreset){presets.push({id:uid(),title:draft.title,timers:draft.timers.map(t=>({...t,elapsed:0}))});if(!savePresets()){presets.pop();return;}}
      session=draft;
      $('modal').close();changed();showView('timer');toast(newPreset?'プリセットを作成しました':'タイマーを更新しました');
    };
    if(newPreset && (total(session)>0||session.activeId)) confirmAction('新しい計測に切り替えますか？','現在の計測時間をリセットして、新しいプリセットを使用します。','切り替える',apply);
    else if(session.timers.some(t=>!draft.timers.some(d=>d.id===t.id)&&elapsed(t,session)>0)) confirmAction('タイマーを削除しますか？','削除するタイマーの計測時間も消え、合計時間から差し引かれます。','変更を保存',apply);
    else apply();
  });
  drawEditor();
  $('add-timer').addEventListener('click',()=>{captureDraft();if(draft.timers.length>=12)return;draft.timers.push({id:uid(),name:`タイマー ${draft.timers.length+1}`,color:COLORS[draft.timers.length%COLORS.length],elapsed:0});drawEditor();$('edit-list').lastElementChild.querySelector('input').focus();});
}
function captureDraft(){document.querySelectorAll('[data-name]').forEach(input=>{const t=draft.timers.find(t=>t.id===input.dataset.name);if(t)t.name=input.value;});}
function drawEditor(){
  $('edit-list').innerHTML=draft.timers.map((t,i)=>`<div class="edit-row"><button type="button" class="color-select ${t.color}" data-color="${escape(t.id)}" aria-label="${i+1}番目のタイマーの色を変更"></button><input class="text-input" data-name="${escape(t.id)}" maxlength="40" required value="${escape(t.name)}" aria-label="${i+1}番目のタイマー名"><button type="button" class="remove-timer" data-remove="${escape(t.id)}" aria-label="${i+1}番目のタイマーを削除" ${draft.timers.length<=1?'disabled':''}>×</button></div>`).join('');
  $('add-timer').disabled=draft.timers.length>=12;
  $('edit-list').onclick=e=>{const color=e.target.closest('[data-color]'),remove=e.target.closest('[data-remove]');if(!color&&!remove)return;captureDraft();if(color){const t=draft.timers.find(t=>t.id===color.dataset.color);t.color=COLORS[(COLORS.indexOf(t.color)+1)%COLORS.length];}if(remove&&draft.timers.length>1)draft.timers=draft.timers.filter(t=>t.id!==remove.dataset.remove);drawEditor();};
}
$('edit').addEventListener('click',()=>openEditor());$('new-preset').addEventListener('click',()=>openEditor(true));
$('save-preset').addEventListener('click',()=>showModal('プリセットを保存',`<p class="modal-copy" style="margin-bottom:18px">タイマーの名前・色・組み合わせを保存します。計測時間は保存されません。</p><label class="field-label" for="preset-title">プリセットの名前</label><input class="text-input" id="preset-title" maxlength="60" value="${escape(session.title)}" required>`,actions(),()=>{
  const title=$('preset-title').value.trim();if(!title)return;
  const p={id:uid(),title,timers:session.timers.map(t=>({...t,elapsed:0}))};presets.push(p);
  if(savePresets()){$('modal').close();session.title=title;changed();toast('プリセットを保存しました');}else presets.pop();
}));
function presetHtml(p,builtin=false){const timers=builtin?makeTimers(p.names):p.timers;return `<article class="preset"><div class="preset-swatch" aria-hidden="true">${timers.map(t=>`<i class="${t.color}"></i>`).join('')}</div><h3>${escape(p.title)}</h3><div class="preset-names">${timers.map(t=>`<span>${escape(t.name)}</span>`).join('')}</div><div class="preset-actions"><button class="preset-use" data-use="${escape(p.id)}" data-builtin="${builtin}">使う <span aria-hidden="true">↗</span></button>${builtin?`<span class="tiny-label">${timers.length} TIMERS</span>`:`<button class="preset-delete" data-delete="${escape(p.id)}">削除</button>`}</div></article>`;}
function drawPresets(){$('saved-presets').innerHTML=presets.length?presets.map(p=>presetHtml(p)).join(''):'<div class="empty-presets">タイマー画面の「保存」から追加できます。</div>';$('built-in-presets').innerHTML=builtins.map(p=>presetHtml(p,true)).join('');}
$('presets-view').addEventListener('click',e=>{
  const use=e.target.closest('[data-use]'),del=e.target.closest('[data-delete]');
  if(use){const p=use.dataset.builtin==='true'?builtins.find(p=>p.id===use.dataset.use):presets.find(p=>p.id===use.dataset.use);if(!p)return;const apply=()=>{session=createSession();session.title=p.title;session.timers=p.names?makeTimers(p.names):p.timers.map(t=>({...t,id:uid(),elapsed:0}));changed();showView('timer');toast(`${p.title}を読み込みました`);};if(total(session)>0||session.activeId)confirmAction('プリセットを切り替えますか？','現在の計測時間をリセットして、選んだ組み合わせを読み込みます。','切り替える',apply);else apply();}
  if(del){const p=presets.find(p=>p.id===del.dataset.delete);if(!p)return;confirmAction('プリセットを削除しますか？',`「${p.title}」を削除します。現在のタイマーはそのまま使えます。`,'削除する',()=>{const previous=presets;presets=presets.filter(p=>p.id!==del.dataset.delete);if(savePresets()){drawPresets();toast('プリセットを削除しました');}else presets=previous;});}
});
function help(){showModal('使い方',`<div class="help-chips"><span>ワンタップ切り替え</span><span>自動で合計</span><span>オフライン対応</span></div><ol class="help-steps"><li>計測したいカードをタップして開始。</li><li>別のカードをタップすると、前の計測が止まり、次の計測が始まります。</li><li>休憩は「一時停止」。カードをタップするか「再開」で続きから。</li><li>「編集」で名前・色・個数を変更。「保存」で次回も使えます。</li></ol><section class="help-section"><h3>ホーム画面に追加</h3><p class="modal-copy"><strong>iPhone・iPad（Safari）</strong><br>このアプリのURLをSafariで開き、共有ボタン →「ホーム画面に追加」→「追加」。<br><br><strong>Android（Chrome）</strong><br>メニュー ⋮ →「ホーム画面に追加」または「アプリをインストール」。</p></section><section class="help-section"><h3>安心して、集中するために</h3><p class="modal-copy">一度開くと、通信がなくても使えます。計測中にアプリを閉じても時間は進み、次に開いたときに反映されます。休憩前は一時停止してください。<br>「画面を保持」をオンにすると、対応端末では表示中の画面がスリープしにくくなります。</p><div class="storage-note">時間とプリセットは、この端末・ブラウザ内に保存されます。Safariとホーム画面版など、開く場所によって保存領域が異なる場合があります。ブラウザのデータを消すと保存内容も消えます。</div></section>`,`<button type="submit" class="pause-button">わかりました</button>`,()=>$('modal').close());}
$('help').addEventListener('click',help);
async function requestWake(){if(!wantWake||document.visibilityState!=='visible'||!('wakeLock'in navigator)||wakeLock)return;try{wakeLock=await navigator.wakeLock.request('screen');wakeLock.addEventListener('release',()=>{wakeLock=null;});}catch{wantWake=false;$('wake').setAttribute('aria-pressed','false');toast('画面を保持できませんでした。省電力モードなどをご確認ください。');}}
$('wake').addEventListener('click',async()=>{if(!('wakeLock'in navigator)){toast('このブラウザは画面の保持に対応していません');return;}wantWake=!wantWake;$('wake').setAttribute('aria-pressed',String(wantWake));if(wantWake)await requestWake();else if(wakeLock){await wakeLock.release();wakeLock=null;}});
window.addEventListener('storage',e=>{if(e.key===KEY){try{const s=JSON.parse(e.newValue);if(validSession(s)){session=s;drawStructure();toast('別の画面での変更を反映しました');}}catch{}}if(e.key===PRESETS_KEY){try{const p=JSON.parse(e.newValue);if(Array.isArray(p)){presets=p.filter(p=>typeof p.id==='string'&&validSession({title:p.title,timers:p.timers,activeId:null,lastId:null,startedAt:null}));drawPresets();}}catch{}}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){drawStructure();if(wantWake)requestWake();}});
window.addEventListener('pageshow',()=>drawStructure());
function frame(now){if(now-lastPaint>=80 && !document.hidden && !$('timer-view').hidden){drawTimes(Date.now());lastPaint=now;}requestAnimationFrame(frame);}
drawStructure();requestAnimationFrame(frame);
mountSpeech({toast,showModal,actions,audio});
if('serviceWorker'in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));}
