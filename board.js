/* ---- 고객 게시판 : 구글 시트(Apps Script 웹 앱)에서 글을 읽고, 쓰고, 작성자가 비밀번호로 고치거나 지움 ----
   접수 주소는 board.html 의 data-api. 값이 BOARD_ENDPOINT_HERE 인 동안은 '준비 중' 으로만 보입니다.
   고객이 쓴 글은 모두 textContent 로만 화면에 넣습니다(글 속 코드가 실행되지 않게). */
(function(){
  var root=document.getElementById('board'); if(!root) return;
  var API=root.getAttribute('data-api')||'';
  var READY=/^https?:\/\//.test(API);
  var list=document.getElementById('bdList'), more=document.getElementById('bdMore'), note=document.getElementById('bdNote');
  var form=document.getElementById('bdForm'), wbtn=document.getElementById('bdWriteBtn'), msg=document.getElementById('bdMsg');
  var tabs=[].slice.call(root.querySelectorAll('.bd__tabs .faq__tab'));
  var PAGE=10, posts=[], replyName='데일리홈케어', filter='all', shown=PAGE, openId=0, loadedAt=Date.now();

  function el(tag,cls,text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
  function say(box,text,err){ box.hidden=false; box.className=box.id==='bdNote'?'bd__note'+(err?' is-err':''):'inq__msg'+(err?' is-err':''); box.textContent=text; }
  function post(data){
    var body=new URLSearchParams(); Object.keys(data).forEach(function(k){ body.append(k,data[k]); });
    return fetch(API,{method:'POST',headers:{'Accept':'application/json'},body:body})
      .then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); });
  }

  /* ---------- 목록 ---------- */
  function load(keepOpen){
    if(!READY){ list.textContent=''; list.appendChild(el('p','bd__empty','게시판을 준비하고 있습니다. 문의는 카카오톡이나 전화로 남겨 주세요.')); wbtn.disabled=true; return Promise.resolve(); }
    return fetch(API+(API.indexOf('?')<0?'?':'&')+'action=list&_='+Date.now(),{headers:{'Accept':'application/json'}})
      .then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); })
      .then(function(d){
        if(!d||!d.ok) throw new Error('bad');
        posts=d.posts||[]; replyName=d.replyName||replyName;
        if(!keepOpen){ var m=/^#post-(\d+)$/.exec(location.hash); if(m){ openId=+m[1]; var hit=posts.filter(function(p){return p.id===openId})[0]; if(hit){ filter='all'; var i=posts.indexOf(hit); shown=Math.max(PAGE,Math.ceil((i+1)/PAGE)*PAGE); } } }
        render();
      })
      .catch(function(){
        list.textContent='';
        var p=el('p','bd__empty','게시판을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. ');
        var b=el('button','bd__link','다시 불러오기'); b.type='button'; b.addEventListener('click',function(){ list.textContent=''; list.appendChild(el('p','bd__empty','글을 불러오는 중입니다…')); load(); });
        p.appendChild(b); list.appendChild(p);
      });
  }
  function counts(){
    var c={all:posts.length,'후기':0,'불만':0,'문의':0,'기타':0};
    posts.forEach(function(p){ if(c[p.type]!=null) c[p.type]++; });
    tabs.forEach(function(t){ var k=t.getAttribute('data-type'); t.querySelector('[data-n]').textContent=c[k]||0; t.setAttribute('aria-pressed',k===filter?'true':'false'); });
  }
  function render(){
    counts();
    var rows=posts.filter(function(p){ return filter==='all'||p.type===filter; });
    list.textContent='';
    if(!rows.length){ list.appendChild(el('p','bd__empty',filter==='all'?'아직 남겨진 글이 없습니다. 첫 글을 남겨 주세요.':'이 종류의 글이 아직 없습니다.')); more.hidden=true; return; }
    rows.slice(0,shown).forEach(function(p){ list.appendChild(item(p)); });
    more.hidden=rows.length<=shown;
    if(openId){ var o=document.getElementById('post-'+openId); if(o){ toggle(o,true); o.scrollIntoView({block:'center'}); } openId=0; }
  }
  function item(p){
    var art=el('article','bd__post'); art.id='post-'+p.id;
    var head=el('button','bd__head'); head.type='button'; head.setAttribute('aria-expanded','false');
    var badge=el('span','bd__type bd__type--'+({'후기':'r','불만':'c','문의':'q'}[p.type]||'e'),p.type);
    var tt=el('span','bd__title',p.title);
    var meta=el('span','bd__meta'); meta.appendChild(el('span',null,p.name)); meta.appendChild(el('span',null,p.date+(p.edited?' · 수정됨':'')));
    head.appendChild(badge); head.appendChild(tt);
    if(p.reply) head.appendChild(el('span','bd__done','답변 완료'));
    head.appendChild(meta);
    var panel=el('div','bd__panel'); panel.hidden=true; panel.id='post-'+p.id+'-body';
    head.setAttribute('aria-controls',panel.id);
    panel.appendChild(el('p','bd__body',p.body));
    if(p.reply){
      var rp=el('div','bd__reply');
      var rh=el('p','bd__rhead'); rh.appendChild(el('b',null,replyName+' 답변')); if(p.replyDate) rh.appendChild(el('span',null,p.replyDate));
      rp.appendChild(rh); rp.appendChild(el('p','bd__body',p.reply)); panel.appendChild(rp);
    }
    var acts=el('div','bd__own');
    var eb=el('button','bd__link','수정'), db=el('button','bd__link','삭제'); eb.type=db.type='button';
    eb.addEventListener('click',function(){ askPw(p,panel,'edit'); });
    db.addEventListener('click',function(){ askPw(p,panel,'delete'); });
    acts.appendChild(eb); acts.appendChild(db); panel.appendChild(acts);
    head.addEventListener('click',function(){ toggle(art); });
    art.appendChild(head); art.appendChild(panel);
    return art;
  }
  function toggle(art,force){
    var head=art.querySelector('.bd__head'), panel=art.querySelector('.bd__panel');
    var on=force!=null?force:panel.hidden;
    panel.hidden=!on; head.setAttribute('aria-expanded',on?'true':'false'); art.classList.toggle('is-open',on);
  }

  /* ---------- 작성자 확인 → 수정 · 삭제 ---------- */
  function askPw(p,panel,mode){
    var old=panel.querySelector('.bd__pw, .bd__edit'); if(old) old.remove();
    var box=el('form','bd__pw'); box.noValidate=true;
    var id='bdPw'+p.id+mode, lb=el('label','inq__label',mode==='edit'?'글을 고치려면 작성할 때 정한 비밀번호를 입력해 주세요.':'글을 지우려면 작성할 때 정한 비밀번호를 입력해 주세요. 지운 글은 되살릴 수 없습니다.');
    lb.htmlFor=id;
    var row=el('div','bd__pwrow'), inp=el('input','inq__input'); inp.type='password'; inp.id=id; inp.maxLength=20; inp.autocomplete='current-password';
    var ok=el('button','btn btn--fill',mode==='edit'?'확인':'삭제하기'); ok.type='submit';
    var no=el('button','btn btn--line','취소'); no.type='button'; no.addEventListener('click',function(){ box.remove(); });
    var m=el('p','inq__err'); m.hidden=true;
    row.appendChild(inp); row.appendChild(ok); row.appendChild(no);
    box.appendChild(lb); box.appendChild(row); box.appendChild(m);
    box.addEventListener('submit',function(e){
      e.preventDefault();
      if(inp.value.length<4){ m.hidden=false; m.textContent='비밀번호를 입력해 주세요.'; inp.focus(); return; }
      ok.disabled=true;
      post({action:mode==='edit'?'check':'delete',id:p.id,pw:inp.value}).then(function(d){
        if(!d.ok){ m.hidden=false; m.textContent=d.error||'처리하지 못했습니다.'; ok.disabled=false; return; }
        if(mode==='delete'){ say(note,'글을 삭제했습니다.'); note.scrollIntoView({block:'center'}); load(true); return; }
        box.remove(); editForm(p,panel,inp.value,d.post);
      }).catch(function(){ m.hidden=false; m.textContent='연결에 실패했습니다. 잠시 뒤 다시 시도해 주세요.'; ok.disabled=false; });
    });
    panel.appendChild(box); inp.focus();
  }
  function editForm(p,panel,pw,cur){
    var f=el('form','bd__edit'); f.noValidate=true;
    var types=el('div','opts');
    ['후기','불만','문의','기타'].forEach(function(t){
      var l=el('label','opt'), r=el('input'); r.type='radio'; r.name='etype'+p.id; r.value=t; r.checked=t===cur.type;
      l.appendChild(r); l.appendChild(el('span','opt__chip',t)); types.appendChild(l);
    });
    var ti=el('input','inq__input'); ti.type='text'; ti.maxLength=60; ti.value=cur.title; ti.setAttribute('aria-label','제목');
    var bo=el('textarea','inq__input'); bo.rows=7; bo.maxLength=2000; bo.value=cur.body; bo.setAttribute('aria-label','내용');
    var acts=el('div','bd__acts'), sv=el('button','btn btn--fill','고친 내용 저장'), cc=el('button','btn btn--line','취소');
    sv.type='submit'; cc.type='button'; cc.addEventListener('click',function(){ f.remove(); });
    var m=el('p','inq__err'); m.hidden=true;
    acts.appendChild(sv); acts.appendChild(cc);
    f.appendChild(el('p','inq__label','글 고치기')); f.appendChild(types); f.appendChild(ti); f.appendChild(bo); f.appendChild(acts); f.appendChild(m);
    f.addEventListener('submit',function(e){
      e.preventDefault();
      var t=(f.querySelector('input[type=radio]:checked')||{}).value;
      if(ti.value.trim().length<2){ m.hidden=false; m.textContent='제목은 2자 이상 적어 주세요.'; return; }
      if(bo.value.trim().length<5){ m.hidden=false; m.textContent='내용은 5자 이상 적어 주세요.'; return; }
      sv.disabled=true;
      post({action:'edit',id:p.id,pw:pw,type:t,title:ti.value,body:bo.value}).then(function(d){
        if(!d.ok){ m.hidden=false; m.textContent=d.error||'저장하지 못했습니다.'; sv.disabled=false; return; }
        say(note,d.pending?'고친 글에 인터넷 주소가 있어, 확인한 뒤 다시 게시됩니다.':'글을 고쳤습니다.');
        openId=d.pending?0:p.id; load(true);
      }).catch(function(){ m.hidden=false; m.textContent='연결에 실패했습니다. 잠시 뒤 다시 시도해 주세요.'; sv.disabled=false; });
    });
    panel.appendChild(f); ti.focus();
  }

  /* ---------- 글쓰기 ---------- */
  function openForm(on){
    form.hidden=!on; wbtn.setAttribute('aria-expanded',on?'true':'false'); wbtn.textContent=on?'글쓰기 닫기':'글쓰기';
    if(on){ loadedAt=Math.min(loadedAt,Date.now()); form.scrollIntoView({block:'start'}); form.elements.name.focus({preventScroll:true}); }
  }
  wbtn.addEventListener('click',function(){ openForm(form.hidden); });
  document.getElementById('bdCancel').addEventListener('click',function(){ openForm(false); wbtn.focus(); });
  var cnt=document.getElementById('bdCount');
  form.elements.body.addEventListener('input',function(){ cnt.textContent=form.elements.body.value.length.toLocaleString('ko-KR'); });
  form.addEventListener('submit',function(e){
    e.preventDefault();
    var v=function(k){ return (form.elements[k].value||'').trim(); };
    var err='';
    if(!v('name')) err='이름(닉네임)을 적어 주세요.';
    else if(form.elements.pw.value.length<4) err='비밀번호를 4자 이상 정해 주세요.';
    else if(v('title').length<2) err='제목을 2자 이상 적어 주세요.';
    else if(v('body').length<5) err='내용을 5자 이상 적어 주세요.';
    else if(!form.elements.agree.checked) err='개인정보 수집·이용에 동의해 주셔야 글을 남길 수 있습니다.';
    if(err){ say(msg,err,true); return; }
    if(form.elements.website.value) return;                 /* 자동 입력 봇 차단 */
    if(!READY){ say(msg,'게시판 연결 전이라 아직 글을 남길 수 없습니다.',true); return; }
    var btn=form.querySelector('.bd__submit'); btn.disabled=true; btn.textContent='등록하는 중…';
    post({action:'create',type:(form.querySelector('input[name=type]:checked')||{}).value||'기타',name:v('name'),pw:form.elements.pw.value,
          title:v('title'),body:form.elements.body.value,agree:'동의',website:form.elements.website.value,t:loadedAt})
      .then(function(d){
        if(!d.ok) throw new Error(d.error||'');
        form.reset(); cnt.textContent='0'; msg.hidden=true; openForm(false);
        filter='all'; shown=PAGE;
        if(d.pending){ say(note,'글이 접수되었습니다. 인터넷 주소가 들어 있어, 확인한 뒤 게시됩니다.'); load(true); }
        else { say(note,'글이 등록되었습니다. 고치거나 지울 때는 방금 정한 비밀번호가 필요합니다.'); openId=d.id; load(true); }
      })
      .catch(function(x){ say(msg,(x&&x.message&&!/^\d+$/.test(x.message)?x.message:'등록하지 못했습니다. 잠시 뒤 다시 시도해 주세요.'),true); })
      .then(function(){ btn.disabled=false; btn.textContent='등록하기'; });
  });

  tabs.forEach(function(t){ t.addEventListener('click',function(){ filter=t.getAttribute('data-type'); shown=PAGE; render(); }); });
  more.addEventListener('click',function(){ shown+=PAGE; render(); });
  load();
})();
