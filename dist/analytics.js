'use strict';
(() => {
  const views={stages:'Стадии',map:'Карта связей',gaps:'Что нужно уточнить',goals:'Покрытие целей блока',delivery:'Варианты поставки'};
  const groupLabels={product:'Продукты',service:'Услуги',microservice:'Микросервисы'};
  const edgeLabels={dependency:'Зависит от',composition:'Входит в'};
  const collator=new Intl.Collator('ru',{numeric:true,sensitivity:'base'});
  const percent=new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1});
  const key=value=>String(value??'').trim().normalize('NFC').toLocaleLowerCase('ru-RU').replace(/\s+/gu,' ');
  const isPlaceholder=value=>/^(?:|[-—–?]+|нет|не указано|не определено|неизвестно|уточнить|н\/д)$/u.test(key(value));
  const canonical=new Map(['SaaS','PaaS','APIaaS','IaaS','Self-hosted','Managed API Gateway'].map(label=>[key(label),label]));
  const sorted=records=>[...records].sort((a,b)=>collator.compare(a.name,b.name)||a.id.localeCompare(b.id));

  function deliveryEntries(value) {
    const parts=[];
    let depth=0, part='';
    for(const char of String(value??'')){
      if(char==='(')depth++;
      if(char===')')depth=Math.max(0,depth-1);
      if(depth===0&&/[\n;,]/u.test(char)){parts.push(part);part='';}
      else part+=char;
    }
    parts.push(part);
    return parts.flatMap(raw=>{
      const source=raw.trim();
      const label=source.split('(')[0].replace(/\s*(?:[—–:]\s*)?\bplan\s*$/iu,'').replace(/\s*[—–:]?\s+план(?:ируется)?\s*$/iu,'').trim();
      if(isPlaceholder(label))return [];
      return [{id:key(label),label:canonical.get(key(label))||label,source,planned:/(?:^|[^\p{L}])(?:план\p{L}*|planned|plan)(?=$|[^\p{L}])/iu.test(source)}];
    });
  }
  function deliveryGroups(products) {
    const groups=new Map();
    const missing=[],plannedOnly=[];
    for(const p of products){
      const entries=deliveryEntries(p.delivery);
      if(!entries.length)missing.push(p);
      else if(entries.every(e=>e.planned))plannedOnly.push(p);
      for(const entry of entries){
        const id=(entry.planned?'planned:':'current:')+entry.id;
        if(!groups.has(id))groups.set(id,{id,label:entry.label,planned:entry.planned,products:new Map()});
        const list=groups.get(id).products;
        list.set(p.id,{product:p,context:p.delivery});
      }
    }
    const compare=(a,b)=>b.products.size-a.products.size||collator.compare(a.label,b.label);
    const toRows=items=>items.sort(compare).map(entry=>({...entry,products:[...entry.products.values()]}));
    return {
      current:toRows([...groups.values()].filter(e=>!e.planned)),
      planned:toRows([...groups.values()].filter(e=>e.planned)),
      missing:[{id:'missing',label:'Не указано',products:missing.map(product=>({product}))},
        {id:'planned-only',label:'Только план',products:plannedOnly.map(product=>({product,context:product.delivery}))}]
    };
  }
  function relationEdges(products) {
    const knownIds=new Set(products.map(p=>p.id));
    return products.flatMap(p=>[
      ...[...new Set(p.dependencies||[])].filter(id=>id!==p.id&&knownIds.has(id)).map(to=>({from:p.id,to,kind:'dependency'})),
      ...(p.parentProductId&&knownIds.has(p.parentProductId)?[{from:p.id,to:p.parentProductId,kind:'composition'}]:[])
    ]);
  }

  function create({esc,stages,types,expectsParent,isStandalone,openProduct}) {
    const state={view:'stages',type:'',archive:false,drill:null,edge:'all',node:'',focusStage:null,search:'',zoom:1,fit:false};
    let root, portfolio;
    const attr=esc;
    const action=(type,value)=>`data-analytics="${type}" data-value="${attr(value)}"`;
    const control=(type,value,label,pressed=false)=>`<button type="button" ${action(type,value)} aria-pressed="${pressed}" class="analytics-switch${pressed?' selected':''}">${esc(label)}</button>`;
    const muted=content=>`<p class="analytics-note">${esc(content)}</p>`;
    const selectOption=(code,label,current)=>`<option value="${attr(code)}"${code===current?' selected':''}>${esc(label)}</option>`;
    const entry=product=>`<button type="button" class="product-name" ${action('open',product.id)}>${esc(product.name)}</button>`;
    const filtered=()=>sorted(portfolio.products.filter(p=>(state.archive||p.stage!=='archived')&&(!state.type||p.type===state.type)));
    function unknownRelations(product,byId) {
      const resolved=new Set((product.dependencies||[]).map(id=>key(byId.get(id)?.name)));
      return [...new Set(String(product.reportedDependencies||'').split(/[\n;]+/u).map(x=>x.trim())
        .filter(x=>!isPlaceholder(x)&&!resolved.has(key(x))))];
    }
    function section(title,description,html) {
      return `<section class="analytics-card"><div class="analytics-card-title"><h2>${esc(title)}</h2>${muted(description)}</div>${html}</section>`;
    }
    function bars(rows,denominator,{id='drill',shares=false}={}) {
      return `<div class="analytics-bars">${rows.map(row=>{
        const count=row.products.length,ratio=denominator?count/denominator:0;
        const tone=['idea','pilot','live','paused','archived','unknown'].includes(row.id)?row.id:'default';
        return `<button class="analytics-bar tone-${tone}" type="button" ${action(id,row.id)} aria-expanded="${state.drill===row.id}">
          <span class="analytics-bar-label">${esc(row.label)}</span>
          <span class="analytics-track" aria-hidden="true"><span style="--share:${ratio*100}%"></span></span>
          <span class="analytics-value"><b>${count}</b>${shares?` <small>${percent.format(ratio)}</small>`:''}</span>
        </button>`;
      }).join('')}</div>`;
    }
    function drill(rows,extras='') {
      const selected=rows.find(row=>row.id===state.drill);
      if(!selected)return '';
      const list=selected.products.length?`<ul class="analytics-records">${selected.products.map(value=>{
        const p=value.product||value;
        return `<li><div>${entry(p)}<small>${esc(types[p.type])}</small></div>${value.context?`<p>${esc(value.context)}</p>`:''}</li>`;
      }).join('')}</ul>`:muted('В этой категории пока нет записей.');
      return `<div class="analytics-drill"><div class="analytics-drill-head"><h3>${esc(selected.label)} · ${selected.products.length}</h3>${selected.products.length?extras:''}</div>${list}</div>`;
    }
    function renderStages(products) {
      const rows=Object.entries(stages).filter(([id])=>id!=='archived'||state.archive)
        .map(([id,label])=>({id,label,products:products.filter(p=>(p.stage||'unknown')===id)}));
      return section('Распределение по стадиям','Нажмите на строку, чтобы увидеть карточки.',
        bars(rows,products.length)+drill(rows,`<button class="btn" ${action('stage-map',state.drill)}>Показать на карте</button>`));
    }
    function renderGaps(products,byId) {
      const rows=[
        {id:'owner',label:'Владелец не указан',products:products.filter(p=>isPlaceholder(p.owner))},
        {id:'stage',label:'Стадия не определена',products:products.filter(p=>!p.stage||p.stage==='unknown')},
        {id:'parent',label:'Принадлежность требует уточнения',products:products.filter(p=>expectsParent(p)&&!p.parentProductId&&!isStandalone(p.reportedParent))
          .map(product=>({product,context:product.reportedParent?`Родитель из источника: ${product.reportedParent}`:'Уточните родителя или подтвердите самостоятельность карточки.'}))},
        {id:'dependencies',label:'Зависимость требует сопоставления',products:products.map(product=>({product,context:unknownRelations(product,byId).join('\n')})).filter(p=>p.context)}
      ];
      return section('Пробелы в данных','Одна карточка может встречаться в нескольких категориях.',bars(rows,products.length)+drill(rows));
    }
    function renderGoals(products) {
      const rows=portfolio.goals.map(goal=>({id:'goal:'+goal.id,label:goal.name,
        products:products.filter(p=>(p.goalIds||[]).includes(goal.id)).map(product=>({product,context:product.contribution||'Описание вклада пока не указано.'}))}));
      rows.push({id:'unlinked',label:'Связь с целью не указана',products:products.filter(p=>!p.goalIds?.length)});
      return section('Покрытие целей блока','Одна карточка может быть связана с несколькими целями.',bars(rows,products.length)+drill(rows));
    }
    function renderDelivery(products) {
      const {current,planned,missing}=deliveryGroups(products);
      const html=(current.length?bars(current,products.length,{shares:true}):muted('Текущие форматы поставки пока не указаны.'))+
        (planned.length?`<h3 class="analytics-kicker">В планах</h3>${bars(planned,products.length,{shares:true})}`:'')+
        `<h3 class="analytics-kicker">Состояние данных</h3>${bars(missing,products.length,{shares:true})}`+
        drill([...current,...planned,...missing]);
      return section('Доля карточек по формату поставки','Доля считается от всех карточек в выбранном срезе. Карточка может входить в несколько форматов, поэтому сумма долей может превышать 100%.',html);
    }
    function layout(nodes) {
      const positions=new Map(), headings=[];
      const width=180,height=66,gap=72,maxRows=8,step=94;
      let x=26,maxCount=1;
      for(const [type,label] of Object.entries(groupLabels)){
        const items=nodes.filter(p=>p.type===type);
        if(!items.length)continue;
        headings.push({x,label});
        for(let i=0;i<items.length;i++){
          const column=Math.floor(i/maxRows);
          positions.set(items[i].id,{x:x+column*(width+gap),y:62+i%maxRows*step,width,height});
        }
        maxCount=Math.max(maxCount,Math.min(items.length,maxRows));
        x+=Math.ceil(items.length/maxRows)*(width+gap)+22;
      }
      return {positions,headings,width:Math.max(260,x-gap+30),height:Math.max(170,maxCount*step+56)};
    }
    function pathFor(edge,positions) {
      const from=positions.get(edge.from), to=positions.get(edge.to);
      const offset=edge.kind==='composition'?11:-11;
      const dy=from.y+from.height/2+offset, ty=to.y+to.height/2+offset;
      if(from.x===to.x){
        const x=from.x+from.width, end=x+34+(edge.kind==='composition'?14:0);
        return `M ${x} ${dy} C ${end} ${dy} ${end} ${ty} ${x+3} ${ty}`;
      }
      const forward=from.x<to.x;
      const x=forward?from.x+from.width:from.x, end=forward?to.x-4:to.x+to.width+4;
      const control=(x+end)/2;
      return `M ${x} ${dy} C ${control} ${dy} ${control} ${ty} ${end} ${ty}`;
    }
    function graphSvg(edges,geometry,focus,keepAll) {
      const palette={dependency:'#347c82',composition:'#7d62b2'};
      return `<svg class="analytics-edges" aria-hidden="true" width="${geometry.width}" height="${geometry.height}">
        <defs>${Object.entries(palette).map(([kind,color])=>`<marker id="analytics-arrow-${kind}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${color}"/></marker>`).join('')}</defs>
        ${edges.map(edge=>`<path d="${pathFor(edge,geometry.positions)}" stroke="${palette[edge.kind]}" ${edge.kind==='composition'?'stroke-dasharray="7 5"':''} stroke-opacity="${keepAll||focus.has(edge.from)&&focus.has(edge.to)?'0.9':'0.18'}" marker-end="url(#analytics-arrow-${edge.kind})"/>`).join('')}</svg>`;
    }
    function inspector(node,edges,byId) {
      if(!node)return `<aside class="analytics-inspector"><h3>Прямые связи</h3>${muted('Выберите карточку на карте или найдите её через поиск.')}</aside>`;
      const list=(title,items,direction)=>`<h4>${title}</h4>${items.length?`<ul>${items.map(edge=>{
        const other=byId.get(edge[direction==='out'?'to':'from']);
        const label=direction==='out'?edgeLabels[edge.kind]:edge.kind==='composition'?'Входит в эту карточку':'Зависит от этой карточки';
        return `<li><small>${label}</small><button class="product-name" type="button" ${action('node',other.id)}>${esc(other.name)}</button></li>`;
      }).join('')}</ul>`:muted('Нет связей в текущем представлении.')}`;
      const unknown=unknownRelations(node,byId);
      const parent=expectsParent(node)&&!node.parentProductId&&!isStandalone(node.reportedParent)?node.reportedParent:'';
      return `<aside class="analytics-inspector"><small>${esc(types[node.type])}</small><h3>${esc(node.name)}</h3>
        <button class="btn" ${action('open',node.id)}>Открыть карточку</button>
        ${list('Исходящие',edges.filter(e=>e.from===node.id),'out')}
        ${list('Входящие',edges.filter(e=>e.to===node.id),'in')}
        ${parent||unknown.length?`<h4>Требует уточнения</h4><ul>${parent?`<li>Входит в ${esc(parent)}</li>`:''}${unknown.map(name=>`<li>Зависит от ${esc(name)}</li>`).join('')}</ul>`:''}</aside>`;
    }
    function renderMap(products,byId) {
      const primary=new Set(products.map(p=>p.id));
      const available=portfolio.products.filter(p=>state.archive||p.stage!=='archived');
      const allowed=relationEdges(available).filter(e=>(state.edge==='all'||e.kind===state.edge)&&(primary.has(e.from)||primary.has(e.to)));
      const ids=new Set(primary);
      for(const edge of allowed){ids.add(edge.from);ids.add(edge.to);}
      const nodes=sorted([...ids].map(id=>byId.get(id)));
      const node=ids.has(state.node)?byId.get(state.node):null;
      const focus=new Set(node?[node.id]:state.focusStage?products.filter(p=>(p.stage||'unknown')===state.focusStage).map(p=>p.id):[]);
      const baseFocus=new Set(focus);
      for(const e of allowed){if(baseFocus.has(e.from)||baseFocus.has(e.to)){focus.add(e.from);focus.add(e.to);}}
      const matches=state.search?nodes.filter(p=>key(p.name).includes(key(state.search))):[];
      const geometry=layout(nodes);
      const zoom=state.zoom;
      return section('Карта связей','Стрелка направлена к объекту зависимости или к родителю.',`
        <div class="analytics-map-controls">
          <div class="analytics-switches" role="group" aria-label="Виды связей">
            ${control('edge','all','Все связи',state.edge==='all')}${control('edge','dependency','Зависимости',state.edge==='dependency')}${control('edge','composition','Состав',state.edge==='composition')}
          </div>
          <label for="analytics-search">Найти на карте</label><input type="search" id="analytics-search" value="${attr(state.search)}" placeholder="Название карточки">
          ${state.search?`<div class="analytics-search-results">${matches.length?matches.map(p=>`<button class="btn compact" ${action('node',p.id)}>${esc(p.name)}</button>`).join(''):muted('Ничего не найдено.')}</div>`:''}
        </div>
        <div class="analytics-map-legend"><span class="dependency-key">Зависит от</span><span class="composition-key">Входит в</span></div>
        ${state.focusStage?`<div class="analytics-focus-stage">Выделена стадия «${esc(stages[state.focusStage])}» <button class="btn compact" ${action('clear','')}>Снять выделение</button></div>`:''}
        ${nodes.length?`<div class="analytics-map-layout">
          <div class="analytics-map-panel">
            <div class="analytics-zoom" role="group" aria-label="Масштаб карты">
              <button class="btn compact" aria-label="Уменьшить" ${action('zoom','out')}>−</button>
              <button class="btn compact" aria-label="Увеличить" ${action('zoom','in')}>+</button>
              <button class="btn compact" ${action('zoom','fit')}>Показать весь граф</button>
            </div>
            <div class="analytics-viewport" tabindex="0" aria-label="Область прокрутки карты">
              <div class="analytics-graph-space" data-width="${geometry.width}" data-height="${geometry.height}" style="width:${geometry.width*zoom}px;height:${geometry.height*zoom}px">
                <div class="analytics-graph" style="width:${geometry.width}px;height:${geometry.height}px;transform:scale(${zoom})">
                ${graphSvg(allowed,geometry,focus,!focus.size)}
                ${geometry.headings.map(group=>`<span class="analytics-lane" style="left:${group.x}px">${esc(group.label)}</span>`).join('')}
                ${nodes.map(p=>{const q=geometry.positions.get(p.id);
                  return `<button type="button" class="analytics-node ${node?.id===p.id?'selected':''} ${!primary.has(p.id)||focus.size&&!focus.has(p.id)?'context':''}" style="left:${q.x}px;top:${q.y}px;width:${q.width}px;height:${q.height}px" ${action('node',p.id)} aria-pressed="${node?.id===p.id}" title="${attr(p.name)}"><strong>${esc(p.name)}</strong><small>${esc(types[p.type])}</small></button>`;
                }).join('')}</div>
              </div>
            </div>
          </div>
          ${inspector(node,allowed,byId)}
        </div>`:muted('В выбранном срезе нет карточек для карты.')}`);
    }
    function update({focusNode=false}={}) {
      const active=document.activeElement;
      const focused=active&&root.contains(active)?{id:active.id,action:active.dataset.analytics,value:active.dataset.value,offset:active.id==='analytics-search'?active.selectionStart:null}:null;
      const viewport=root.querySelector('.analytics-viewport');
      const scroll=viewport?{left:viewport.scrollLeft,top:viewport.scrollTop}:null;
      const products=filtered(),byId=new Map(portfolio.products.map(p=>[p.id,p]));
      const viewsMarkup={
        stages:()=>renderStages(products),map:()=>renderMap(products,byId),
        gaps:()=>renderGaps(products,byId),goals:()=>renderGoals(products),delivery:()=>renderDelivery(products)
      };
      root.innerHTML=`<div class="analytics-toolbar"><div class="analytics-switches" role="group" aria-label="Представление аналитики">
        ${Object.entries(views).map(([id,label])=>control('view',id,label,id===state.view)).join('')}</div>
        <div class="analytics-filters"><label>Тип <select id="analytics-type">${selectOption('','Все типы',state.type)}${Object.entries(types).map(([id,label])=>selectOption(id,label,state.type)).join('')}</select></label>
          <label class="analytics-check"><input id="analytics-archive" type="checkbox" ${state.archive?'checked':''}> Включить архив</label>
        </div></div>
        <p class="analytics-total" role="status"><strong>${products.length}</strong> карточек в выбранном срезе</p>
        <div class="analytics-view">${products.length?viewsMarkup[state.view]():section('В срезе нет карточек','Добавьте карточки в портфель или измените фильтры.','')}</div>`;
      const nextViewport=root.querySelector('.analytics-viewport');
      if(nextViewport){
        const graph=root.querySelector('.analytics-graph-space');
        if(state.fit){
          const ratio=Math.min(1,nextViewport.clientWidth/Number(graph.dataset.width),nextViewport.clientHeight/Number(graph.dataset.height));
          state.zoom=Number.isFinite(ratio)&&ratio>0?ratio:1;
          graph.style.width=`${Number(graph.dataset.width)*state.zoom}px`;
          graph.style.height=`${Number(graph.dataset.height)*state.zoom}px`;
          graph.firstElementChild.style.transform=`scale(${state.zoom})`;
          state.fit=false;
        }
        if(scroll&&!focusNode){nextViewport.scrollLeft=scroll.left;nextViewport.scrollTop=scroll.top;}
      }
      if(focused){
        const replacement=focused.id?root.querySelector('#'+focused.id):[...root.querySelectorAll('[data-analytics]')]
          .find(el=>el.dataset.analytics===focused.action&&el.dataset.value===focused.value);
        replacement?.focus({preventScroll:true});
        if(focused.offset!=null)replacement?.setSelectionRange(focused.offset,focused.offset);
      }
      if(focusNode){
        const selected=root.querySelector('.analytics-node.selected');
        if(selected&&nextViewport){
          const bounds=selected.getBoundingClientRect(), container=nextViewport.getBoundingClientRect();
          nextViewport.scrollLeft+=bounds.left-container.left-(container.width-bounds.width)/2;
          nextViewport.scrollTop+=bounds.top-container.top-(container.height-bounds.height)/2;
        }
      }
    }
    function click(event) {
      const button=event.target.closest('[data-analytics]');
      if(!button||!root.contains(button))return;
      const action=button.dataset.analytics,value=button.dataset.value;
      if(action==='open'){openProduct(value);return;}
      if(action==='view'){state.view=value;state.drill=null;}
      if(action==='drill')state.drill=state.drill===value?null:value;
      if(action==='stage-map'){state.view='map';state.focusStage=value;state.node='';state.search='';state.fit=true;}
      if(action==='edge')state.edge=value;
      if(action==='node'){state.node=value;state.focusStage=null;}
      if(action==='clear'){state.node='';state.focusStage=null;}
      if(action==='zoom'){
        if(value==='fit')state.fit=true;
        else state.zoom=Math.max(0.06,Math.min(2,state.zoom*(value==='in'?1.25:0.8)));
      }
      update({focusNode:action==='node'});
      if(action==='stage-map')root.querySelector('[data-analytics="view"][data-value="map"]')?.focus({preventScroll:true});
    }
    return {
      mount(target,data){
        root=target;portfolio=data;
        root.addEventListener('click',click);
        root.addEventListener('change',event=>{
          if(event.target.id==='analytics-type')state.type=event.target.value;
          else if(event.target.id==='analytics-archive')state.archive=event.target.checked;
          else return;
          state.drill=null;update();
        });
        root.addEventListener('input',event=>{if(event.target.id==='analytics-search'){state.search=event.target.value;update();}});
        update();
      }
    };
  }

  globalThis.PortfolioAnalytics={create,deliveryEntries,deliveryGroups,relationEdges};
})();
