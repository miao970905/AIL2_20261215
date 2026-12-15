function renderInsights(group){
  const alerts=group.items.filter(x=>x.flags);
  const reviewed=alerts.filter(x=>x.state==='已复核').length;
  const card=(title,value)=>`<div><span>${title}</span><strong>${value}</strong></div>`;
  $('hero').innerHTML=card(`${label(group.path)} · 有效答卷`,`${group.count} 份`)+
    group.items.slice(0,2).map((x,i)=>card(`低分排序 0${i+1} · ${esc(x.name)}`,x.score)).join('')+
    `<div class="summary"><div class="dial" style="--ratio:${100*alerts.length/group.items.length}%">${alerts.length}/${group.items.length}</div>预警指标</div>`;
  const departments=data.groups.filter(g=>g.path.length===3 && group.path.every((v,i)=>g.path[i]===v))
    .sort((a,b)=>Number(b.risk)-Number(a.risk));
  const max=Math.max(1,Number(departments[0]?.risk||0));
  $('rank').innerHTML=departments.map((g,i)=>`<button class="rank" data-index="${data.groups.indexOf(g)}">
    <span>${i+1}　${label(g.path)} · ${g.count} 份</span>
    <span class="track"><i style="width:${100*g.risk/max}%"></i></span><span>${g.risk} ↗</span></button>`).join('');
  for(const button of $('rank').children){
    button.onclick=()=>{
      $('group').value=button.dataset.index;
      draw();
      $('hero').scrollIntoView({block:'start'});
    };
  }
  $('progress').textContent=`已复核 ${reviewed} / ${alerts.length}`;
  $('threshold').textContent=`低于 ${data.floor} 或下降至少 ${data.drop} 分 · 小样本需访谈核实`;
  $('actions').innerHTML=alerts.map((x,i)=>`<p>
    <b>${label(group.path)} · ${esc(x.name)} ${x.score} ｜${x.flags}</b>
    <br>建议该组织负责人${esc(x.action)}。<br>
    <select aria-label="${esc(x.name)}改善状态" data-item="${i}" ${data.scope?'disabled':''}>
    ${['待处理','推进中','已复核'].map(s=>`<option ${x.state===s?'selected':''}>${s}</option>`).join('')}</select>
    <small>风险贡献 ${x.risk}</small></p>`).join('')||'当前范围未触发预警。';
  for(const el of $('actions').querySelectorAll('select')){
    el.onchange=run(async()=>{
      const item=alerts[el.dataset.item];
      const state=el.value;
      el.value=item.state;
      await api('track',JSON.stringify({key:item.key,state}));
      await refresh(true);
    });
  }
}

function renderBatches(){
  $('storage').textContent=data.saved?'已开启本机存储。':'临时模式，重启后重置。';
  $('download').disabled=!data.groups.length;
  if(data.scope || !data.batches.length)return;
  $('history').innerHTML='<h3>导入审计 · 通过率按批次非空答卷计算</h3>'+data.batches.map(b=>{
    const total=b.accepted+b.issues.length;
    const quality=total?(100*b.accepted/total).toFixed(1)+'%':'—';
    return `<div class="batch"><div class="row"><strong>#${b.id}</strong> ${b.origin} · ${b.time.replace('T',' ')}
      <span>通过 ${b.accepted} / ${total}　${quality}</span>
      ${b.undone?'已撤销':b.accepted?`<button data-undo="${b.id}">撤销该批次</button>`:''}</div>
      ${b.issues.length?`<details><summary>隔离 ${b.issues.length} 份</summary>${b.issues.map(esc).join('<br>')}</details>`:''}</div>`;
  }).join('');
  for(const button of $('history').querySelectorAll('button')){
    button.onclick=run(async()=>{
      if(!confirm(`撤销 #${button.dataset.undo} 的有效答卷？隔离记录不会自动恢复。`))return;
      const result=await api('undo',button.dataset.undo);
      await refresh(true);
      $('message').textContent=result;
    });
  }
}

async function download(){
  const year=$('year').value;
  const response=await fetch(`/export/${year}`,{method:'POST',headers:{'X-Survey':'1'}});
  if(!response.ok)throw Error(await response.json());
  const link=document.createElement('a');
  link.href=URL.createObjectURL(await response.blob());
  link.download=`survey-${year}.xlsx`;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
