'use strict';
(() => {
  const clean = value => String(value ?? '').trim();
  const key = value => clean(value).normalize('NFC').toLocaleLowerCase('ru-RU').replace(/\s+/g,' ');
  const known = value => !!clean(value) && !/^(?:[-—–?]+|уточнить|не определено|неизвестно|н\/д)$/iu.test(clean(value));
  const header = {
    name:/^название$/, type:/^тип$/, catalogId:/^id продукта в едином каталоге$/,
    reportedParent:/^в какой продукт входит$/, owner:/^владелец$/,
    description:/^описание продукта/, value:/^ценность для пользователя$/,
    scenarios:/^ключевые сценарии/, solution:/^как закрываем потребность/,
    delivery:/^варианты поставки/, clients:/^клиенты/, stage:/^стадия$/,
    metrics:/^ключевые метрики/, allocatedPeople:/^аллоцировано/, actualPeople:/^фактически работает/,
    support:/^группа сопровождения/, differentiation:/^альтернативы и пересечения$/,
    reportedDependencies:/^зависимости$/, productGoals:/^цели продукта/,
    reportedBlockGoal:/^цель блока/, tariffStatus:/^тарифная модель есть/,
    tariffDescription:/^как тарифицируется$/
  };
  const stages = {'идея':'idea','пилот':'pilot','эксплуатация':'live','в эксплуатации':'live','приостановлен':'paused','архив':'archived'};
  const types = {'продукт':'product','услуга':'service','микросервис':'microservice','сервис':'service','платформа':'product','компонент':'microservice'};
  const legacyTypes = {platform:'product',component:'microservice'};
  const normalizeType = type => Object.hasOwn(legacyTypes,type)?legacyTypes[type]:type;
  const hasParent = type => ['product','service','microservice'].includes(type);
  const canBelongTo = (child,parent) => hasParent(child)&&(parent==='product'||child==='microservice'&&parent==='service');
  const lookup=(table,label)=>Object.hasOwn(table,key(label))?table[key(label)]:undefined;
  const expectsParent = product => product.type!=='product'||known(product.reportedParent);
  function createsParentCycle(childId,parentId,productsById) {
    const seen=new Set([childId]);
    while(parentId){
      if(seen.has(parentId))return true;
      seen.add(parentId);
      parentId=productsById.get(parentId)?.parentProductId;
    }
    return false;
  }
  const states = {'AS IS':'current','TO BE':'target'};
  const optionalFields = {
    catalogId:'ID Единого каталога', solution:'Как решаем задачу и какой результат получает клиент', delivery:'Варианты поставки',
    clients:'Клиенты — подразделения', support:'Сопровождение', productGoals:'Цели продукта',
    reportedBlockGoal:'Цель блока по данным команды', tariffStatus:'Наличие тарифа по данным команды',
    tariffDescription:'Как тарифицируется', reportedDependencies:'Зависимости от внешних сервисов',
    reportedParent:'Принадлежность по данным команды', reportedStage:'Стадия по данным команды',
    allocationNote:'Исходное описание аллокации', actualPeopleNote:'Исходное описание фактических ресурсов'
  };
  function getColumns(row, definitions) {
    return Object.fromEntries(Object.entries(definitions).map(([id,pattern])=>[id,row.findIndex(v=>pattern.test(key(v)))]));
  }
  function locateHeaders(rows, definitions, required) {
    for(const [index,row] of rows.slice(0,20).entries()){
      if(!row)continue;
      const columns=getColumns(row,definitions);
      if(required.every(id=>columns[id]>=0))return {index,columns,row};
    }
    return null;
  }
  function readRows(rows, layout) {
    return rows.slice(layout.index+1).flatMap((row,index)=>{
      if(!row?.some(value=>clean(value)))return [];
      return [{
        rowNumber:layout.index+index+2,
        values:Object.fromEntries(Object.entries(layout.columns).map(([id,column])=>[id,clean(row[column])])),
        sourceFields:Object.fromEntries(row.flatMap((value,i)=>clean(value)?[[clean(layout.row[i])||`Столбец ${i+1}`,clean(value)]]:[]))
      }];
    });
  }
  function parse(sheets) {
    const products=sheets.get('Продукты')||[];
    const layout=locateHeaders(products,header,['name','type','description']);
    if(!layout||!['catalogId','delivery','allocatedPeople','actualPeople','productGoals'].some(id=>layout.columns[id]>=0))return null;
    const arch=sheets.get('Архитектура')||[];
    const archHeaders={name:/^продукт$/,component:/^компонент$/,system:/^ас$/,subsystem:/^фп$/,reference:/^ссылка на архитектуру$/,note:/^комментарий$/};
    const archLayout=locateHeaders(arch,archHeaders,['name','system','subsystem']);
    if(arch.length&&!archLayout)throw Error('На листе «Архитектура» не найдены заголовки «Продукт», «АС» и «ФП».');
    return {products:readRows(products,layout),architecture:archLayout?readRows(arch,archLayout):[]};
  }
  const isStandalone = value => /^(нет|самостоятельн(?:ый|ая|ое)(?:\s+.+)?)$/u.test(key(value));
  function people(value, allocation) {
    const count=value.replace(',','.');
    if(/^\d+(?:\.\d+)?$/.test(count)&&Number.isFinite(Number(count)))return Number(count);
    // The leading value in this form is explicitly current, the rest is a request.
    const current=allocation&&/^(\d+(?:[.,]\d+)?)\s+текущих\s+(?:пше|чел\.)/iu.exec(value);
    return current&&Number.isFinite(Number(current[1].replace(',','.')))?Number(current[1].replace(',','.')):null;
  }
  function splitState(value) {
    const matches=[...value.matchAll(/(?:^|\n)\s*\*?\s*(AS IS|TO BE)\s*:\s*([^\n]*)/giu)];
    if(matches.length)return Object.fromEntries(matches.map(([,state,value])=>[states[state.toUpperCase()],clean(value)]));
    const inline=/\((AS IS|TO BE)\b/iu.exec(value);
    return {[inline?states[inline[1].toUpperCase()]:'unspecified']:value};
  }
  function architectureKey(record) {
    return JSON.stringify([record.state,record.component,record.system,record.subsystem,record.reference].map(key));
  }
  function architectureCandidates(value) {
    // The billing register spells this known object differently on its two sheets.
    return key(value).replace(/учета потребелний/gu,'учета потреблений');
  }
  function build(workbooks,current,uid) {
    const products=structuredClone(current.products);
    const touched=new Map(), issues=new Set();
    const stats={rows:0,created:0,updated:0,repeats:0,architecture:0,skipped:0};
    function issue(message) {issues.add(message);}
    const equal=(a,b)=>typeof a==='string'&&typeof b==='string'?key(a)===key(b):a===b;
    function fill(product,field,value,label) {
      if(value==null||value==='')return;
      if(product[field]==null||product[field]===''||(field==='stage'&&product[field]==='unknown')||(field==='metrics'&&!known(product[field])&&known(value)))product[field]=value;
      else if(!equal(product[field],value))issue(`${product.name} · ${label}: в ЛК «${product[field]}». Из Excel «${value}».`);
    }
    for(const book of workbooks) {
      for(const {rowNumber,values:v,sourceFields} of book.products){
        stats.rows++;
        const location=`${book.fileName} · Продукты, строка ${rowNumber}`;
        if(!known(v.name)||v.name.length>200){
          stats.skipped++;issue(`${location}: строка пропущена, требуется название до 200 символов.`);continue;
        }
        const named=products.filter(p=>key(p.name)===key(v.name));
        const catalog=known(v.catalogId)?products.filter(p=>key(p.catalogId)===key(v.catalogId)||key(p.id)===key(v.catalogId)):[];
        const matches=[...new Set([...named,...catalog])];
        if(matches.length>1||matches[0]?.catalogId&&known(v.catalogId)&&key(matches[0].catalogId)!==key(v.catalogId)){
          stats.skipped++;issue(`${location}: «${v.name}» — неоднозначное сопоставление по названию или ID каталога.`);continue;
        }
        let product=matches[0];
        if(!product&&!lookup(types,v.type)){
          stats.skipped++;issue(`${location}: «${v.name}» — требуется корректный тип.`);continue;
        }
        if(product){
          if(touched.has(product.id))stats.repeats++;
        }else{
          product={id:uid(),name:v.name,type:lookup(types,v.type),stage:'unknown',dependencies:[],architecture:[]};
          products.push(product);stats.created++;
        }
        if(lookup(types,v.type)&&product.type!==lookup(types,v.type))issue(`${product.name} · тип: в ЛК «${product.type}». Из Excel «${v.type}».`);
        if(!lookup(types,v.type))issue(`${location}: «${product.name}» — тип из файла требует уточнения.`);
        fill(product,'stage',lookup(stages,v.stage),'стадия');
        if(!lookup(stages,v.stage)&&known(v.stage))fill(product,'reportedStage',v.stage,optionalFields.reportedStage);
        for(const field of ['owner','description','value','scenarios','metrics','differentiation']){
          const label={owner:'владелец',description:'назначение',value:'ценность',scenarios:'сценарии',metrics:'метрики',differentiation:'альтернативы'}[field];
          if(known(v[field])||field==='metrics'&&!known(product.metrics))fill(product,field,v[field],label);
        }
        for(const [field,label] of Object.entries(optionalFields)){
          if(known(v[field]))fill(product,field,v[field],label);
        }
        for(const [field,note,label] of [['allocatedPeople','allocationNote','аллоцировано'],['actualPeople','actualPeopleNote','фактически работает']]){
          const count=people(v[field],field==='allocatedPeople');
          fill(product,field,count,label);
          if(known(v[field])&&!/^\d+(?:[.,]\d+)?$/.test(v[field]))fill(product,note,v[field],optionalFields[note]);
        }
        const sources=(product.registrySources||[]).filter(s=>s.file!==book.fileName||s.row!==rowNumber);
        product.registrySources=[...sources,{file:book.fileName,row:rowNumber,fields:sourceFields}];
        touched.set(product.id,product);
      }
    }
    const productsById=new Map(products.map(product=>[product.id,product]));
    const matchByName=name=>products.filter(p=>key(p.name)===key(name));
    for(const product of products) {
      if(!product.registrySources?.length)continue;
      const parents=matchByName(product.reportedParent).filter(p=>p!==product&&canBelongTo(product.type,p.type));
      if(hasParent(product.type)&&!product.parentProductId&&parents.length===1&&!createsParentCycle(product.id,parents[0].id,productsById)){
        product.parentProductId=parents[0].id;
        touched.set(product.id,product);
      }
      if(!touched.has(product.id))continue;
      if(hasParent(product.type)&&!product.parentProductId&&known(product.reportedParent)&&!isStandalone(product.reportedParent)){
        issue(`${product.name} · «${product.reportedParent}»: не удалось установить однозначную принадлежность без цикла.`);
      }
    }
    for(const book of workbooks) {
      for(const {rowNumber,values:v,sourceFields} of book.architecture) {
        const location=`${book.fileName} · Архитектура, строка ${rowNumber}`;
        const names=Object.values(splitState(v.name)).map(architectureCandidates).filter(Boolean);
        const matches=products.filter(p=>names.includes(architectureCandidates(p.name)));
        if(matches.length!==1){
          stats.skipped++;issue(`${location}: «${v.name||'без названия'}» — не удалось однозначно найти карточку.`);continue;
        }
        const product=matches[0];
        const parts=Object.fromEntries(['name','component','system','subsystem','reference'].map(field=>[field,splitState(v[field])]));
        const phaseSet=new Set(Object.values(parts).flatMap(part=>Object.keys(part).filter(phase=>phase!=='unspecified')));
        if(!phaseSet.size)phaseSet.add('unspecified');
        let usable=false;
        for(const state of phaseSet) {
          const read=field=>parts[field][state]||(phaseSet.size===1?parts[field].unspecified:'')||'';
          const reference=read('reference')||(state==='current'&&/^текущ/iu.test(v.reference)?v.reference:'');
          const record={
            id:uid(),state,component:read('component'),system:read('system'),
            subsystem:read('subsystem'),reference,note:v.note,source:location,
            sourceName:read('name')||v.name,sourceFields
          };
          if(!record.component&&!known(record.system)&&!known(record.subsystem)&&!known(record.reference))continue;
          usable=true;
          const existing=(product.architecture||[]).find(a=>architectureKey(a)===architectureKey(record));
          if(!existing){
            product.architecture=[...(product.architecture||[]),record];
            stats.architecture++;
          }
          if(!known(record.system)||!known(record.subsystem))issue(`${product.name} · ${location}: в архитектурной записи не хватает АС или ФП.`);
          touched.set(product.id,product);
        }
        if(!usable){stats.skipped++;issue(`${product.name} · ${location}: в записи нет сведений об АС, ФП, компоненте или документе.`);}
      }
    }
    const missing=new Map();
    for(const p of touched.values()) {
      const checks=[
        ['Владелец',known(p.owner)],['Стадия',p.stage&&p.stage!=='unknown'],
        ['Метрики',known(p.metrics)],['Аллоцировано',p.allocatedPeople!=null],
        ['Фактически работают',p.actualPeople!=null],['Архитектура',p.architecture?.length>0]
      ];
      if(expectsParent(p)&&!p.parentProductId&&!isStandalone(p.reportedParent))checks.push(['Родительский продукт',false]);
      for(const [label,present] of checks){
        if(!present)missing.set(label,[...(missing.get(label)||[]),p.name]);
      }
    }
    stats.updated=touched.size-stats.created;
    return {schemaVersion:1,products:[...touched.values()],goals:[],report:{stats,issues:[...issues],missing:[...missing],names:[...touched.values()].map(product=>product.name)}};
  }
  globalThis.TeamRegister={parse,build,optionalFields,normalizeType,hasParent,canBelongTo,expectsParent,createsParentCycle,isStandalone,resolveType:value=>lookup(types,value)};
})();
